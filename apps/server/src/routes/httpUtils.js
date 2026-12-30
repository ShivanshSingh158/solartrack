const crypto = require("crypto");
const zlib = require("zlib");

const GZIP_MIN_BYTES = 1024;

function acceptsGzip(req) {
  const enc = req?.headers?.["accept-encoding"];
  return typeof enc === "string" && /\bgzip\b/i.test(enc);
}

function makeWeakEtag(buf) {
  const hash = crypto.createHash("sha1").update(buf).digest("base64url").slice(0, 16);
  return `W/"${buf.length.toString(16)}-${hash}"`;
}

function matchesIfNoneMatch(req, etag) {
  const header = req?.headers?.["if-none-match"];
  if (!header || !etag) return false;
  if (header.trim() === "*") return true;
  return header
    .split(",")
    .map((part) => part.trim())
    .some((candidate) => candidate === etag || candidate === etag.replace(/^W\//, "") || `W/${candidate}` === etag);
}

function appendVary(res, value) {
  const existing = res.getHeader("Vary");
  if (!existing) {
    res.setHeader("Vary", value);
    return;
  }
  const parts = String(existing)
    .split(",")
    .map((s) => s.trim().toLowerCase());
  if (!parts.includes(value.toLowerCase())) {
    res.setHeader("Vary", `${existing}, ${value}`);
  }
}

/**
 * Write a JSON response with automatic gzip compression (>= 1 KB), optional weak ETag / 304
 * revalidation for GET requests, and safe Cache-Control defaults.
 * @param {import("http").ServerResponse} res
 * @param {number} statusCode
 * @param {unknown} payload
 * @param {{ cacheControl?: string, etag?: boolean, compress?: boolean }} [options]
 */
function sendJson(res, statusCode, payload, options = {}) {
  const req = res.req || null;
  const method = String(req?.method || "GET").toUpperCase();
  const isGetOrHead = method === "GET" || method === "HEAD";
  const rawBuf = Buffer.from(JSON.stringify(payload), "utf8");

  appendVary(res, "Accept-Encoding");

  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": options.cacheControl || "no-store, no-cache, must-revalidate",
  };

  const shouldEtag = statusCode === 200 && isGetOrHead && (options.etag === true || (options.etag !== false && rawBuf.length >= GZIP_MIN_BYTES));
  if (shouldEtag) {
    const etag = makeWeakEtag(rawBuf);
    headers.ETag = etag;
    if (matchesIfNoneMatch(req, etag)) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
  }

  const shouldGzip =
    options.compress !== false &&
    statusCode !== 204 &&
    statusCode !== 304 &&
    rawBuf.length >= GZIP_MIN_BYTES &&
    acceptsGzip(req);

  const bodyBuf = shouldGzip ? zlib.gzipSync(rawBuf, { level: 6 }) : rawBuf;
  if (shouldGzip) {
    headers["Content-Encoding"] = "gzip";
  }
  headers["Content-Length"] = String(bodyBuf.length);

  res.writeHead(statusCode, headers);
  res.end(method === "HEAD" ? undefined : bodyBuf);
}

/**
 * Buffer and parse a JSON HTTP request body. Returns `{}` on empty body and throws
 * on malformed JSON.
 * @param {import("http").IncomingMessage} req
 * @returns {Promise<object>}
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      if (!body || !body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

module.exports = {
  GZIP_MIN_BYTES,
  acceptsGzip,
  makeWeakEtag,
  matchesIfNoneMatch,
  appendVary,
  sendJson,
  readJsonBody,
};
