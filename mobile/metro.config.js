// metro.config.js — Fixes Windows junction paths, EMFILE cache crashes, and enables Hermes inlineRequires
const { getDefaultConfig } = require("expo/metro-config");
const fs = require("fs");

// Protect callback-based fs calls across Metro (resolver, file-map, assets) on Windows
try {
  const gracefulFs = require("graceful-fs");
  gracefulFs.gracefulify(fs);
} catch {
  // Optional fallback if graceful-fs is unavailable
}

const TRANSIENT_FS_ERRORS = new Set(["EMFILE", "ENFILE", "EBUSY", "EAGAIN"]);
const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Wraps Metro's BinaryFileStore (which uses raw unqueued node:fs.promises calls)
 * with a strict concurrency semaphore and EMFILE backoff so Windows never runs
 * out of file descriptors during parallel bundle reads/writes.
 */
function wrapEmfileSafeCacheStore(store, maxConcurrent = 24) {
  if (!store || typeof store.get !== "function" || typeof store.set !== "function") {
    return store;
  }

  let active = 0;
  const waiters = [];

  const acquire = () => {
    if (active < maxConcurrent) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      waiters.push(resolve);
    });
  };

  const release = () => {
    active = Math.max(0, active - 1);
    const next = waiters.shift();
    if (next) {
      active += 1;
      next();
    }
  };

  const runQueued = async (fn, fallbackOnExhausted) => {
    await acquire();
    try {
      for (let attempt = 0; attempt < 8; attempt++) {
        try {
          return await fn();
        } catch (err) {
          const code = err && typeof err === "object" ? err.code : undefined;
          if (!TRANSIENT_FS_ERRORS.has(code)) {
            throw err;
          }
          if (attempt === 7) {
            return fallbackOnExhausted();
          }
          await sleepMs(15 * (attempt + 1) + Math.floor(Math.random() * 15));
        }
      }
      return fallbackOnExhausted();
    } finally {
      release();
    }
  };

  const origGet = store.get.bind(store);
  const origSet = store.set.bind(store);
  const origClear = typeof store.clear === "function" ? store.clear.bind(store) : undefined;
  const origPrepare = typeof store.prepare === "function" ? store.prepare.bind(store) : undefined;

  return {
    name: store.name || store.constructor?.name || "EmfileSafeBinaryFileStore",
    ...(origPrepare ? { prepare: () => origPrepare() } : {}),
    get: (key) => runQueued(() => origGet(key), () => null),
    set: (key, value) => runQueued(() => origSet(key, value), () => undefined),
    clear: () => {
      if (origClear) return origClear();
    },
  };
}

const config = getDefaultConfig(__dirname);

// Resolve the real path if this directory is a junction/symlink
// so Metro can always find modules regardless of how it was started
const realDir = fs.realpathSync(__dirname);
if (realDir !== __dirname) {
  config.watchFolders = [realDir, ...(config.watchFolders || [])];
  config.resolver = config.resolver || {};
  config.resolver.extraNodeModules = {
    ...(config.resolver.extraNodeModules || {}),
  };
}

// Ensure Metro always uses the real path as the project root
config.projectRoot = realDir;

// Cap Windows worker fan-out to reduce file-handle contention
if (process.platform === "win32") {
  config.maxWorkers = Math.min(config.maxWorkers || 4, 4);
}

// Throttle BinaryFileStore disk I/O so node:fs.promises never hits EMFILE on Windows
if (Array.isArray(config.cacheStores)) {
  config.cacheStores = config.cacheStores.map((store) => wrapEmfileSafeCacheStore(store, 24));
}

// Enable Hermes inlineRequires so heavy tabs, modals, and PDF engines parse strictly on demand
config.transformer = {
  ...(config.transformer || {}),
  getTransformOptions: async () => ({
    transform: {
      experimentalImportSupport: false,
      inlineRequires: true,
    },
  }),
};

module.exports = config;
