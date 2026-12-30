const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { PUBLIC_DIR } = require("./config/env");
const { loadAccounts } = require("./waaree/accountsStore");
const { isUpstashEnabled } = require("./storage/upstashStore");
const { getISTDateParts } = require("./time/istClock");
const {
  GZIP_MIN_BYTES,
  acceptsGzip,
  makeWeakEtag,
  matchesIfNoneMatch,
  appendVary,
} = require("./routes/httpUtils");
const { handleAuthRoutes } = require("./routes/authRoutes");
const { handlePlantRoutes } = require("./routes/plantRoutes");
const { handleSettingsRoutes } = require("./routes/settingsRoutes");
const { handleWeatherRoutes } = require("./routes/weatherRoutes");
const { handleSyncRoutes } = require("./routes/syncRoutes");
const { handleMobileApiRoutes } = require("./routes/mobileApiRoutes");
const { handleInternalRoutes } = require("./routes/internalRoutes");

const CONTENT_TYPES = {
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

const COMPRESSIBLE_EXTS = new Set([".js", ".css", ".json", ".svg", ".html", ".ico", ".txt"]);

/**
 * Resolve and stream static built SPA assets with immutable caching for hashed `/assets/*`,
 * weak ETag / 304 validation, built-in gzip compression, and no-store strictly on `index.html`.
 */
function serveStaticAsset(req, res, pathname) {
  const safeSubPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const publicRoot = path.resolve(PUBLIC_DIR);
  let filePath = path.resolve(publicRoot, safeSubPath);
  if (!filePath.startsWith(publicRoot)) {
    filePath = path.join(publicRoot, "index.html");
  }

  let usedFallback = false;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    if (pathname.startsWith("/assets/") && pathname.endsWith(".js")) {
      const assetsDir = path.join(publicRoot, "assets");
      const jsFiles = fs.existsSync(assetsDir)
        ? fs.readdirSync(assetsDir).filter((f) => f.endsWith(".js"))
        : [];
      if (jsFiles.length > 0) {
        filePath = path.join(assetsDir, jsFiles[0]);
        usedFallback = true;
      }
    } else if (pathname.startsWith("/assets/") && pathname.endsWith(".css")) {
      const assetsDir = path.join(publicRoot, "assets");
      const cssFiles = fs.existsSync(assetsDir)
        ? fs.readdirSync(assetsDir).filter((f) => f.endsWith(".css"))
        : [];
      if (cssFiles.length > 0) {
        filePath = path.join(assetsDir, cssFiles[0]);
        usedFallback = true;
      }
    } else {
      filePath = path.join(publicRoot, "index.html");
      usedFallback = true;
    }
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500);
      res.end("Internal Server Error");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = CONTENT_TYPES[ext] || "text/html; charset=utf-8";
    const isHashedAsset =
      !usedFallback &&
      pathname.startsWith("/assets/") &&
      filePath !== path.join(publicRoot, "index.html");

    const isIndexHtml = ext === ".html" || filePath === path.join(publicRoot, "index.html");
    const headers = { "Content-Type": contentType };

    if (isHashedAsset) {
      headers["Cache-Control"] = "public, max-age=31536000, immutable";
    } else if (isIndexHtml) {
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.setHeader("Surrogate-Control", "no-store");
      headers["Cache-Control"] =
        "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0";
    } else {
      headers["Cache-Control"] = "public, max-age=86400";
    }

    if (!isIndexHtml) {
      const etag = makeWeakEtag(content);
      headers.ETag = etag;
      if (matchesIfNoneMatch(req, etag)) {
        res.writeHead(304, headers);
        res.end();
        return;
      }
    }

    const canGzip =
      COMPRESSIBLE_EXTS.has(ext) && content.length >= GZIP_MIN_BYTES && acceptsGzip(req);
    appendVary(res, "Accept-Encoding");
    const bodyBuf = canGzip ? zlib.gzipSync(content, { level: 6 }) : content;
    if (canGzip) {
      headers["Content-Encoding"] = "gzip";
    }
    headers["Content-Length"] = String(bodyBuf.length);

    res.writeHead(200, headers);
    res.end(String(req.method || "GET").toUpperCase() === "HEAD" ? undefined : bodyBuf);
  });
}

/**
 * Create the stateless HTTP request handler (without binding a port or starting timers).
 */
function createRequestHandler() {
  const routeHandlers = [
    handleMobileApiRoutes,
    handleAuthRoutes,
    handlePlantRoutes,
    handleSettingsRoutes,
    handleWeatherRoutes,
    handleSyncRoutes,
    handleInternalRoutes,
  ];

  return async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS, DELETE");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, token, Authorization, x-session-token, x-cron-secret, If-None-Match"
    );
    res.setHeader("Access-Control-Expose-Headers", "ETag, Content-Encoding");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-XSS-Protection", "1; mode=block");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (reqUrl.pathname === "/robots.txt" && (req.method === "GET" || req.method === "HEAD")) {
      const robots = Buffer.from("User-agent: *\nDisallow: /\n", "utf8");
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=86400",
        "Content-Length": String(robots.length),
      });
      res.end(req.method === "HEAD" ? undefined : robots);
      return;
    }

    if (
      (reqUrl.pathname === "/api/healthz" || reqUrl.pathname === "/healthz") &&
      (req.method === "GET" || req.method === "HEAD")
    ) {
      if (req.method === "HEAD") {
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store, no-cache, must-revalidate",
          "Content-Length": "0",
        });
        res.end();
        return;
      }
      const payload = Buffer.from(
        JSON.stringify({
          ok: true,
          status: "ok",
          uptimeSec: Math.round(process.uptime()),
          upstash: isUpstashEnabled(),
          accounts: loadAccounts().length,
          istTime: getISTDateParts().clockLabel,
        }),
        "utf8"
      );
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": String(payload.length),
      });
      res.end(payload);
      return;
    }

    try {
      for (const handler of routeHandlers) {
        if (await handler(req, res, reqUrl)) {
          return;
        }
      }
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ errno: -1, error: err?.message || "Internal server error" }));
      } else if (!res.writableEnded) {
        res.end();
      }
      return;
    }

    serveStaticAsset(req, res, reqUrl.pathname);
  };
}

/**
 * Construct an `http.Server` instance wired to all API routes and SPA static serving.
 */
function createAppServer() {
  return http.createServer(createRequestHandler());
}

module.exports = {
  createRequestHandler,
  createAppServer,
};
