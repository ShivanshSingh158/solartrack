const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const {
  ACCOUNTS_FILE,
  SECRETS_DIR,
  PUSH_DEVICES_FILE,
  SETTINGS_FILE,
  CACHE_FILE,
  WEATHER_HISTORY_CACHE_FILE,
  DAY_RAW_CACHE_FILE,
  SNAPSHOT_CACHE_FILE,
  ALERT_STATE_FILE,
} = require("../config/env");

const KEY_PREFIX = "solartrack:v1:";
const DEBOUNCE_MS = 180;
const pendingTimers = new Map();
const pendingPayloads = new Map();
const lastWrittenHashes = new Map();

function getUpstashConfig() {
  const url = String(process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/+$/, "");
  const token = String(process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  const isolatedTestDir = Boolean(process.env.SOLAR_DATA_DIR);
  const disabled = process.env.SOLAR_DISABLE_UPSTASH === "1";
  const enabled = Boolean(url && token && !isolatedTestDir && !disabled && typeof fetch === "function");
  return { url, token, enabled };
}

function isUpstashEnabled() {
  return getUpstashConfig().enabled;
}

function getManagedFiles() {
  return [
    { key: "accounts", filePath: ACCOUNTS_FILE },
    { key: "app_profiles", filePath: path.join(SECRETS_DIR, "app_profiles.json") },
    { key: "push_devices", filePath: PUSH_DEVICES_FILE },
    { key: "sessions", filePath: path.join(SECRETS_DIR, "sessions.json") },
    { key: "settings", filePath: SETTINGS_FILE },
    { key: "history_cache", filePath: CACHE_FILE },
    { key: "day_raw_cache", filePath: DAY_RAW_CACHE_FILE },
    { key: "weather_history_cache", filePath: WEATHER_HISTORY_CACHE_FILE },
    { key: "snapshot_cache", filePath: SNAPSHOT_CACHE_FILE },
    { key: "alert_state", filePath: ALERT_STATE_FILE },
  ];
}

function resolveKeyForFilePath(filePath) {
  if (!filePath) return null;
  const resolved = path.resolve(filePath);
  const found = getManagedFiles().find((item) => path.resolve(item.filePath) === resolved);
  return found ? found.key : null;
}

async function upstashCommand(commandArgs) {
  const { url, token, enabled } = getUpstashConfig();
  if (!enabled) return null;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commandArgs),
  });
  if (!res.ok) {
    throw new Error(`Upstash HTTP ${res.status}`);
  }
  return res.json();
}

async function upstashPipeline(commands) {
  const { url, token, enabled } = getUpstashConfig();
  if (!enabled || !Array.isArray(commands) || commands.length === 0) return [];
  const res = await fetch(`${url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commands),
  });
  if (!res.ok) {
    throw new Error(`Upstash pipeline HTTP ${res.status}`);
  }
  return res.json();
}

async function writeRemoteNow(keyName, data) {
  try {
    const serialized = JSON.stringify(data);
    const hash = crypto.createHash("sha256").update(serialized).digest("hex");
    if (lastWrittenHashes.get(keyName) === hash) {
      return;
    }
    await upstashCommand(["SET", `${KEY_PREFIX}${keyName}`, serialized]);
    lastWrittenHashes.set(keyName, hash);
  } catch (err) {
    console.warn(`[Upstash] Remote save warning (${keyName}):`, err.message);
  }
}

/**
 * Coalesces rapid writes for the same logical key into a single non-blocking Upstash SET call.
 */
function scheduleRemoteWrite(keyName, data) {
  if (!keyName || !isUpstashEnabled()) return;
  pendingPayloads.set(keyName, data);
  if (pendingTimers.has(keyName)) {
    clearTimeout(pendingTimers.get(keyName));
  }
  const timer = setTimeout(() => {
    pendingTimers.delete(keyName);
    const payload = pendingPayloads.get(keyName);
    pendingPayloads.delete(keyName);
    if (payload !== undefined) {
      void writeRemoteNow(keyName, payload);
    }
  }, DEBOUNCE_MS);
  if (typeof timer.unref === "function") timer.unref();
  pendingTimers.set(keyName, timer);
}

/** Flush any debounced Upstash writes immediately (required before serverless invocations exit). */
async function flushPendingRemoteWrites() {
  if (!isUpstashEnabled() || pendingPayloads.size === 0) return;
  const entries = Array.from(pendingPayloads.entries());
  pendingPayloads.clear();
  for (const timer of pendingTimers.values()) {
    clearTimeout(timer);
  }
  pendingTimers.clear();
  await Promise.allSettled(entries.map(([k, v]) => writeRemoteNow(k, v)));
}

/**
 * Hydrates local disk files from Upstash once at server startup so deployments/restarts
 * never lose accounts, encrypted 1-Click profiles, sessions, settings, or solar history.
 */
async function hydrateStateFromUpstash() {
  if (!isUpstashEnabled()) {
    return { enabled: false, restored: 0, seeded: 0 };
  }
  const entries = getManagedFiles();
  try {
    const commands = entries.map((e) => ["GET", `${KEY_PREFIX}${e.key}`]);
    const results = await upstashPipeline(commands);
    let restored = 0;
    let seeded = 0;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const rawRemote = results?.[i]?.result;
      if (typeof rawRemote === "string" && rawRemote.trim()) {
        try {
          const parsed = JSON.parse(rawRemote);
          if (parsed !== null && typeof parsed === "object") {
            fs.mkdirSync(path.dirname(entry.filePath), { recursive: true });
            fs.writeFileSync(entry.filePath, JSON.stringify(parsed, null, 2));
            lastWrittenHashes.set(
              entry.key,
              crypto.createHash("sha256").update(JSON.stringify(parsed)).digest("hex")
            );
            restored += 1;
            continue;
          }
        } catch (err) {
          console.warn(`[Upstash] Parse warning (${entry.key}):`, err.message);
        }
      }

      if (fs.existsSync(entry.filePath)) {
        try {
          const localParsed = JSON.parse(fs.readFileSync(entry.filePath, "utf8"));
          await writeRemoteNow(entry.key, localParsed);
          seeded += 1;
        } catch {}
      }
    }

    console.log(`[Upstash] Startup state synced (restored=${restored}, seeded=${seeded})`);
    return { enabled: true, restored, seeded };
  } catch (err) {
    console.warn("[Upstash] Boot hydration skipped (using local disk fallback):", err.message);
    return { enabled: true, restored: 0, seeded: 0, error: err.message };
  }
}

module.exports = {
  isUpstashEnabled,
  resolveKeyForFilePath,
  scheduleRemoteWrite,
  flushPendingRemoteWrites,
  hydrateStateFromUpstash,
};
