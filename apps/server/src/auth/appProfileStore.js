const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { loadAccounts } = require("../waaree/accountsStore");
const { scheduleRemoteWrite } = require("../storage/upstashStore");

/**
 * Persistent App Profile & Encrypted Multi-Account Vault Store.
 * Links one App Login Profile to 1..N Waaree Cloud accounts so multiple rooftop systems
 * can be combined in one app and re-authenticated together via One-Click Sign-In.
 */

function getSecretsDir() {
  const dataDir = process.env.SOLAR_DATA_DIR
    ? path.resolve(process.env.SOLAR_DATA_DIR)
    : path.resolve(__dirname, "..", "..", "..", "..", "data");
  return path.join(dataDir, "secrets");
}

function getProfilesFile() {
  return path.join(getSecretsDir(), "app_profiles.json");
}

function getVaultKeyFile() {
  return path.join(getSecretsDir(), ".vault_key");
}

let warnedMissingVaultSecret = false;

function getOrCreateVaultKey() {
  if (process.env.SOLAR_VAULT_SECRET && String(process.env.SOLAR_VAULT_SECRET).trim()) {
    return crypto
      .createHash("sha256")
      .update(String(process.env.SOLAR_VAULT_SECRET).trim())
      .digest();
  }
  if (
    !warnedMissingVaultSecret &&
    process.env.UPSTASH_REDIS_REST_URL &&
    process.env.UPSTASH_REDIS_REST_TOKEN
  ) {
    warnedMissingVaultSecret = true;
    console.warn(
      "[AppProfileStore] SOLAR_VAULT_SECRET env var not set; vaulted credentials may not survive ephemeral container restarts."
    );
  }
  const keyFile = getVaultKeyFile();
  try {
    if (fs.existsSync(keyFile)) {
      const hex = fs.readFileSync(keyFile, "utf8").trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        return Buffer.from(hex, "hex");
      }
    }
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    const key = crypto.randomBytes(32);
    fs.writeFileSync(keyFile, key.toString("hex"), { mode: 0o600 });
    return key;
  } catch {
    return crypto.createHash("sha256").update("solartrack-local-vault").digest();
  }
}

function encryptSecret(plaintext) {
  if (!plaintext) return null;
  const key = getOrCreateVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

function decryptSecret(payload) {
  if (!payload || typeof payload !== "string") return null;
  const parts = payload.split(":");
  if (parts.length !== 3) return null;
  try {
    const key = getOrCreateVaultKey();
    const iv = Buffer.from(parts[0], "hex");
    const tag = Buffer.from(parts[1], "hex");
    const data = Buffer.from(parts[2], "hex");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

function hashToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
}

function loadStore() {
  const file = getProfilesFile();
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (parsed && Array.isArray(parsed.profiles)) return parsed;
    }
  } catch (err) {
    console.warn("[AppProfileStore] Read warning:", err.message);
  }
  return { profiles: [] };
}

function saveStore(store) {
  const file = getProfilesFile();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(store, null, 2));
    scheduleRemoteWrite("app_profiles", store);
  } catch (err) {
    console.warn("[AppProfileStore] Write warning:", err.message);
  }
}

/**
 * Create or update an App Profile when a user signs in with a Waaree account.
 * Also links any existing accounts already registered in accounts.json if first setup.
 */
function createOrUpdateProfileForLogin({
  username,
  password,
  accountId,
  displayName,
  rememberMe = true,
  deviceLabel = "Mobile Device",
}) {
  const store = loadStore();
  const cleanUser = String(username || "").trim();
  let profile = store.profiles.find(
    (p) =>
      p.primaryUsername?.toLowerCase() === cleanUser.toLowerCase() ||
      (Array.isArray(p.linkedAccountIds) && p.linkedAccountIds.includes(accountId))
  );

  if (!profile) {
    const existingAccountIds = loadAccounts().map((a) => a.id).filter(Boolean);
    const mergedIds = Array.from(new Set([accountId, ...existingAccountIds].filter(Boolean)));
    profile = {
      profileId: `prof-${crypto.randomBytes(8).toString("hex")}`,
      primaryUsername: cleanUser,
      displayName: displayName || cleanUser,
      linkedAccountIds: mergedIds,
      vaultedCredentials: {},
      quickSignInTokens: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    store.profiles.unshift(profile);
  } else {
    if (!Array.isArray(profile.linkedAccountIds)) profile.linkedAccountIds = [];
    if (accountId && !profile.linkedAccountIds.includes(accountId)) {
      profile.linkedAccountIds.unshift(accountId);
    }
    if (displayName) profile.displayName = displayName;
    profile.updatedAt = new Date().toISOString();
  }

  if (!profile.vaultedCredentials) profile.vaultedCredentials = {};
  if (!profile.quickSignInTokens) profile.quickSignInTokens = {};

  if (rememberMe && accountId && password) {
    profile.vaultedCredentials[accountId] = {
      username: cleanUser,
      encryptedPassword: encryptSecret(password),
      updatedAt: new Date().toISOString(),
    };
  }

  let quickSignInToken = null;
  if (rememberMe) {
    quickSignInToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(quickSignInToken);
    profile.quickSignInTokens[tokenHash] = {
      deviceLabel,
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    };
  }

  saveStore(store);
  return { profile, quickSignInToken };
}

/**
 * Link an additional Waaree user ID to an existing App Profile so both systems combine.
 */
function linkAccountToProfile({ profileId, username, password, accountId, rememberMe = true }) {
  const store = loadStore();
  let profile = store.profiles.find((p) => p.profileId === profileId);
  if (!profile && store.profiles.length > 0) {
    profile = store.profiles[0];
  }
  if (!profile) {
    return createOrUpdateProfileForLogin({ username, password, accountId, rememberMe }).profile;
  }

  if (!Array.isArray(profile.linkedAccountIds)) profile.linkedAccountIds = [];
  if (accountId && !profile.linkedAccountIds.includes(accountId)) {
    profile.linkedAccountIds.push(accountId);
  }
  if (!profile.vaultedCredentials) profile.vaultedCredentials = {};
  if (rememberMe && accountId && password) {
    profile.vaultedCredentials[accountId] = {
      username: String(username || "").trim(),
      encryptedPassword: encryptSecret(password),
      updatedAt: new Date().toISOString(),
    };
  }
  profile.updatedAt = new Date().toISOString();
  saveStore(store);
  return profile;
}

/**
 * Detach an account from an App Profile and wipe its vaulted credential.
 */
function unlinkAccountFromProfile({ profileId, accountId }) {
  const store = loadStore();
  const profile = profileId
    ? store.profiles.find((p) => p.profileId === profileId)
    : store.profiles[0];
  if (!profile) return null;

  profile.linkedAccountIds = (profile.linkedAccountIds || []).filter((id) => id !== accountId);
  if (profile.vaultedCredentials && accountId) {
    delete profile.vaultedCredentials[accountId];
  }
  profile.updatedAt = new Date().toISOString();
  saveStore(store);
  return profile;
}

/**
 * Validate a device One-Click Quick Sign-In token.
 */
function verifyQuickSignInToken(rawToken) {
  if (!rawToken || typeof rawToken !== "string") return null;
  const tokenHash = hashToken(rawToken);
  const store = loadStore();
  for (const profile of store.profiles) {
    const entry = profile.quickSignInTokens?.[tokenHash];
    if (entry) {
      entry.lastUsedAt = Date.now();
      saveStore(store);
      return { profile, tokenHash };
    }
  }
  return null;
}

/**
 * Revoke a device Quick Sign-In token ("Forget Device").
 * If no quickSignInTokens remain on the profile, also purge vaulted credentials.
 */
function revokeQuickSignInToken(rawToken) {
  if (!rawToken || typeof rawToken !== "string") return false;
  const tokenHash = hashToken(rawToken);
  const store = loadStore();
  let changed = false;
  for (const profile of store.profiles) {
    if (profile.quickSignInTokens?.[tokenHash]) {
      delete profile.quickSignInTokens[tokenHash];
      if (Object.keys(profile.quickSignInTokens).length === 0) {
        profile.vaultedCredentials = {};
      }
      changed = true;
    }
  }
  if (changed) saveStore(store);
  return changed;
}

function getProfileBySession(session) {
  const store = loadStore();
  if (session?.profileId) {
    const byId = store.profiles.find((p) => p.profileId === session.profileId);
    if (byId) return byId;
  }
  if (session?.username) {
    const byUser = store.profiles.find(
      (p) => p.primaryUsername?.toLowerCase() === String(session.username).toLowerCase()
    );
    if (byUser) return byUser;
  }
  return store.profiles[0] || null;
}

/**
 * Return all accounts & flattened plants belonging to a profile (or all configured accounts).
 */
function resolveAccountsForProfile(profile) {
  const allAccounts = loadAccounts();
  if (!profile || !Array.isArray(profile.linkedAccountIds) || profile.linkedAccountIds.length === 0) {
    return allAccounts;
  }
  const idSet = new Set(profile.linkedAccountIds);
  const matched = allAccounts.filter((a) => idSet.has(a.id));
  return matched.length > 0 ? matched : allAccounts;
}

function getVaultedCredentials(profile, accountId) {
  const entry = profile?.vaultedCredentials?.[accountId];
  if (!entry || !entry.encryptedPassword) return null;
  const password = decryptSecret(entry.encryptedPassword);
  if (!password) return null;
  return { username: entry.username, password };
}

function listAllProfiles() {
  return loadStore().profiles;
}

/**
 * Find the owning AppProfile & Waaree account entry for a given stationId
 * (used by background sync for silent credential refresh & fleet alert consolidation).
 */
function findProfileAndAccountForStation(stationId) {
  if (!stationId) return null;
  const allAccounts = loadAccounts();
  const owningAccount = allAccounts.find(
    (a) => Array.isArray(a.plants) && a.plants.some((p) => (p.stationID || p.id) === stationId)
  );
  if (!owningAccount) return null;
  const profiles = listAllProfiles();
  const profile =
    profiles.find(
      (p) => Array.isArray(p.linkedAccountIds) && p.linkedAccountIds.includes(owningAccount.id)
    ) ||
    profiles[0] ||
    null;
  return { profile, account: owningAccount };
}

module.exports = {
  createOrUpdateProfileForLogin,
  linkAccountToProfile,
  unlinkAccountFromProfile,
  verifyQuickSignInToken,
  revokeQuickSignInToken,
  getProfileBySession,
  resolveAccountsForProfile,
  getVaultedCredentials,
  listAllProfiles,
  findProfileAndAccountForStation,
};
