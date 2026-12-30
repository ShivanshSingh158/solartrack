const fs = require("fs");
const path = require("path");

process.env.VERCEL = process.env.VERCEL || "1";
const signerDir = path.join(__dirname, "signer");
if (fs.existsSync(signerDir)) {
  process.env.SOLAR_SIGNER_DIR = signerDir;
}

const { DATA_DIR } = require("../../server/src/config/env");
const {
  reloadSessionsFromDisk,
  extractSessionToken,
  hasSessionInMemory,
} = require("../../server/src/auth/sessionStore");
const {
  hydrateStateFromUpstash,
  flushPendingRemoteWrites,
} = require("../../server/src/storage/upstashStore");
const { ensureDefaultAccount } = require("../../server/src/waaree/accountsStore");
const { initWasmSigner } = require("../../server/src/waaree/signer/waareeSigner");
const { hydrateSnapshotsFromDisk } = require("../../server/src/sync/syncCoordinator");
const { createRequestHandler } = require("../../server/src/app");

const SEED_DIR = path.join(__dirname, "seed-data");
const REHYDRATE_TTL_MS = 10 * 1000;

let seedCopied = false;
let lastHydrateAt = 0;
let hydrateInFlight = null;
let wasmInitStarted = false;
let handler = null;

function copySeedIfMissing(subPath) {
  const src = path.join(SEED_DIR, subPath);
  const dst = path.join(DATA_DIR, subPath);
  if (!fs.existsSync(src) || fs.existsSync(dst)) return;
  try {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  } catch (err) {
    console.warn("[VercelAPI] Seed copy skipped:", subPath, err.message);
  }
}

function ensureSeedFiles() {
  if (seedCopied) return;
  seedCopied = true;
  if (!fs.existsSync(SEED_DIR)) return;
  for (const rel of [
    "config/settings.json",
    "config/settings.example.json",
    "cache/history_cache.json",
    "cache/day_raw_cache.json",
    "cache/weather_history_cache.json",
  ]) {
    copySeedIfMissing(rel);
  }
}

async function ensureReady(req) {
  ensureSeedFiles();
  const now = Date.now();
  const bearerToken = req ? extractSessionToken(req) : null;
  const unknownSessionToken = Boolean(bearerToken && !hasSessionInMemory(bearerToken));
  if (!lastHydrateAt || now - lastHydrateAt > REHYDRATE_TTL_MS || unknownSessionToken) {
    if (!hydrateInFlight) {
      hydrateInFlight = (async () => {
        try {
          await hydrateStateFromUpstash();
          reloadSessionsFromDisk();
          ensureDefaultAccount();
          hydrateSnapshotsFromDisk();
          lastHydrateAt = Date.now();
        } finally {
          hydrateInFlight = null;
        }
      })();
    }
    await hydrateInFlight;
  }
  if (!wasmInitStarted) {
    wasmInitStarted = true;
    await initWasmSigner().catch((err) =>
      console.warn("[VercelAPI] WASM signer fallback:", err.message)
    );
  }
  if (!handler) {
    handler = createRequestHandler();
  }
}

module.exports = async function vercelSolarTrackHandler(req, res) {
  try {
    await ensureReady(req);
    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      res.once("finish", done);
      res.once("close", done);
      Promise.resolve(handler(req, res)).catch((err) => {
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ errno: -1, error: err?.message || "Internal server error" }));
        } else if (!res.writableEnded) {
          res.end();
        }
        done();
      });
    });
    await flushPendingRemoteWrites();
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ errno: -1, error: err?.message || "Bootstrap failed" }));
    } else if (!res.writableEnded) {
      res.end();
    }
  }
};
