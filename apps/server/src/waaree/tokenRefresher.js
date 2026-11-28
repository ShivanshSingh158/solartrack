const { md5, queuedForwardToWaaree } = require("./httpClient");
const { loadAccounts, saveAccounts } = require("./accountsStore");
const {
  findProfileAndAccountForStation,
  getVaultedCredentials,
} = require("../auth/appProfileStore");

const lastAttemptByAccount = new Map();
const REAUTH_COOLDOWN_MS = 60 * 60 * 1000;

/**
 * Silently re-authenticate a Waaree account in the background using AES-256-GCM
 * vaulted credentials when its upstream token expires (`401` / `41808` / `41809`).
 * Rate-limited to once per hour per account so invalid passwords never lock out Waaree.
 */
async function tryAutoRefreshStationToken(stationId) {
  const match = findProfileAndAccountForStation(stationId);
  if (!match || !match.profile || !match.account) {
    return { ok: false, reason: "no_profile_match" };
  }

  const accId = match.account.id;
  const lastAt = lastAttemptByAccount.get(accId) || 0;
  if (Date.now() - lastAt < REAUTH_COOLDOWN_MS) {
    return { ok: false, reason: "cooldown" };
  }

  const creds = getVaultedCredentials(match.profile, accId);
  if (!creds || !creds.username || !creds.password) {
    return { ok: false, reason: "no_vaulted_creds" };
  }

  lastAttemptByAccount.set(accId, Date.now());
  try {
    const postData = `user=${encodeURIComponent(creds.username)}&password=${encodeURIComponent(
      md5(creds.password)
    )}`;
    const loginRes = await queuedForwardToWaaree(
      "POST",
      "/c/v0/user/login",
      postData,
      "",
      "en",
      { priority: "high" }
    );
    const newToken = loginRes?.data?.errno === 0 ? loginRes?.data?.result?.token : null;
    if (!newToken) {
      return { ok: false, reason: "invalid_credentials" };
    }

    const accounts = loadAccounts();
    const idx = accounts.findIndex((a) => a.id === accId);
    if (idx >= 0) {
      accounts[idx] = {
        ...accounts[idx],
        token: newToken,
        lastSync: new Date().toISOString(),
      };
      saveAccounts(accounts);
    }
    return { ok: true, token: newToken };
  } catch (err) {
    return { ok: false, reason: err?.message || "network_error" };
  }
}

module.exports = {
  tryAutoRefreshStationToken,
};
