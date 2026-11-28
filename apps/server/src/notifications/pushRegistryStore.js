const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { scheduleRemoteWrite } = require("../storage/upstashStore");

/**
 * Persistent Mobile Push Token Registry (`data/secrets/push_devices.json` + Upstash).
 * Binds Expo Push Tokens to AppProfile IDs and user language (`en` / `hi`).
 */

function getPushDevicesFile() {
  const dataDir = process.env.SOLAR_DATA_DIR
    ? path.resolve(process.env.SOLAR_DATA_DIR)
    : path.resolve(__dirname, "..", "..", "..", "..", "data");
  return path.join(dataDir, "secrets", "push_devices.json");
}

function isValidExpoPushToken(token) {
  return /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(String(token || "").trim());
}

function hashDeviceToken(token) {
  return crypto.createHash("sha256").update(String(token || "").trim()).digest("hex");
}

function loadStore() {
  const file = getPushDevicesFile();
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (parsed && Array.isArray(parsed.devices)) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn("[PushRegistry] Read warning:", err.message);
  }
  return { devices: [] };
}

function saveStore(store) {
  const file = getPushDevicesFile();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(store, null, 2));
    scheduleRemoteWrite("push_devices", store);
  } catch (err) {
    console.warn("[PushRegistry] Write warning:", err.message);
  }
}

function sanitizeDeviceForClient(device) {
  return {
    deviceKey: device.deviceKey,
    platform: device.platform,
    deviceLabel: device.deviceLabel,
    lang: device.lang,
    enabled: device.enabled,
    context: device.context,
    updatedAt: device.updatedAt,
  };
}

/**
 * Upsert a device's Expo push token and preferences for an authenticated AppProfile.
 */
function upsertPushDevice({
  profileId,
  expoPushToken,
  platform = "android",
  deviceLabel = "SolarTrack Mobile",
  lang = "en",
  enabled = true,
  context = "combined",
}) {
  const cleanToken = String(expoPushToken || "").trim();
  if (!isValidExpoPushToken(cleanToken)) {
    return { ok: false, error: "Invalid Expo push token format." };
  }

  const store = loadStore();
  const deviceKey = hashDeviceToken(cleanToken);
  const now = Date.now();
  const safeLang = lang === "hi" ? "hi" : "en";
  const safePlatform = ["android", "ios", "web"].includes(String(platform).toLowerCase())
    ? String(platform).toLowerCase()
    : "android";

  const record = {
    deviceKey,
    profileId: profileId ? String(profileId) : "default",
    expoPushToken: cleanToken,
    platform: safePlatform,
    deviceLabel: String(deviceLabel || "SolarTrack Mobile").slice(0, 64),
    lang: safeLang,
    enabled: enabled !== false,
    context: String(context || "combined").slice(0, 64),
    createdAt: now,
    updatedAt: now,
  };

  const existingIdx = store.devices.findIndex((d) => d.deviceKey === deviceKey);
  if (existingIdx >= 0) {
    record.createdAt = store.devices[existingIdx].createdAt || now;
    store.devices[existingIdx] = record;
  } else {
    store.devices.unshift(record);
  }

  saveStore(store);
  return { ok: true, device: sanitizeDeviceForClient(record) };
}

/**
 * Disable or remove a device registration on sign-out / toggle off.
 */
function removePushDevice({ expoPushToken, profileId = null }) {
  const cleanToken = String(expoPushToken || "").trim();
  if (!cleanToken) return false;
  const deviceKey = hashDeviceToken(cleanToken);
  const store = loadStore();
  const prevLen = store.devices.length;
  store.devices = store.devices.filter((d) => {
    if (d.deviceKey !== deviceKey) return true;
    if (profileId && d.profileId && d.profileId !== profileId) return true;
    return false;
  });
  if (store.devices.length !== prevLen) {
    saveStore(store);
    return true;
  }
  return false;
}

/**
 * Prune dead tokens returned as `DeviceNotRegistered` by Expo / FCM.
 */
function pruneDeadPushTokens(deadTokens) {
  if (!Array.isArray(deadTokens) || deadTokens.length === 0) return 0;
  const deadKeys = new Set(deadTokens.map(hashDeviceToken));
  const store = loadStore();
  const prevLen = store.devices.length;
  store.devices = store.devices.filter(
    (d) => !deadKeys.has(d.deviceKey) && !deadTokens.includes(d.expoPushToken)
  );
  const removed = prevLen - store.devices.length;
  if (removed > 0) saveStore(store);
  return removed;
}

function listAllPushDevices() {
  return loadStore().devices;
}

function getActiveDevicesForProfile(profileId) {
  const all = loadStore().devices.filter((d) => d.enabled !== false && isValidExpoPushToken(d.expoPushToken));
  if (!profileId || profileId === "default") {
    return all;
  }
  const matched = all.filter((d) => d.profileId === profileId || d.profileId === "default");
  return matched;
}

module.exports = {
  isValidExpoPushToken,
  hashDeviceToken,
  upsertPushDevice,
  removePushDevice,
  pruneDeadPushTokens,
  listAllPushDevices,
  getActiveDevicesForProfile,
  sanitizeDeviceForClient,
};
