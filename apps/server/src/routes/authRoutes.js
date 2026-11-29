const crypto = require("crypto");
const fs = require("fs");
const {
  checkLoginRateLimit,
  recordLoginAttempt,
  createSession,
  validateSession,
  revokeSession,
  extractSessionToken,
} = require("../auth/sessionStore");
const {
  createOrUpdateProfileForLogin,
  linkAccountToProfile,
  unlinkAccountFromProfile,
  verifyQuickSignInToken,
  revokeQuickSignInToken,
  getProfileBySession,
  resolveAccountsForProfile,
  getVaultedCredentials,
} = require("../auth/appProfileStore");
const { getPrimaryStationAndToken } = require("../waaree/accountsStore");
const path = require("path");
const { TOKEN_FILE } = require("../config/env");
const { loadAccounts, saveAccounts } = require("../waaree/accountsStore");
const { md5, queuedForwardToWaaree, isTokenExpiredResponse, sleep } = require("../waaree/httpClient");
const { broadcastFleetUpdated, broadcastSettingsUpdated } = require("../sync/sseBroker");
const { runSimultaneousSync } = require("../sync/syncCoordinator");
const {
  loadSettings,
  saveSettings,
  getStationSettings,
  applyScopedSettingsUpdate,
} = require("../config/settingsStore");
const { intelligenceCache } = require("../storage/memoryCaches");
const { sendJson, readJsonBody } = require("./httpUtils");

/**
 * Authenticate a Waaree cloud user, fetch their plant droplist, and upsert into accounts.json.
 * Deduplicates both by username and by stationID to prevent duplicate plant entries.
 */
async function authenticateAndUpsertAccount({
  username,
  password,
  saveTokenFile = false,
  insertAtStart = false,
}) {
  const passwordHash = md5(password);
  const postData = `user=${encodeURIComponent(username)}&password=${encodeURIComponent(
    passwordHash
  )}`;

  const result = await queuedForwardToWaaree(
    "POST",
    "/c/v0/user/login",
    postData,
    "",
    "en",
    { priority: "high" }
  );
  let accObj = null;
  if (result.data && result.data.errno === 0 && result.data.result && result.data.result.token) {
    const token = result.data.result.token;
    if (saveTokenFile) {
      try {
        fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
        fs.writeFileSync(TOKEN_FILE, token);
      } catch {}
    }

    const dropRes = await queuedForwardToWaaree(
      "GET",
      "/generic/v0/plant/droplist",
      null,
      token,
      "en",
      { priority: "high" }
    );
    let plants = [];
    if (dropRes.data && dropRes.data.result) {
      plants = Array.isArray(dropRes.data.result)
        ? dropRes.data.result
        : dropRes.data.result.plants || [];
    }

    const accounts = loadAccounts();
    const newStationIds = new Set(plants.map((p) => p.stationID || p.id).filter(Boolean));

    // Match existing account by username OR matching stationID to avoid duplicates
    const existingIdx = accounts.findIndex(
      (a) =>
        a.username.toLowerCase() === username.toLowerCase() ||
        (Array.isArray(a.plants) && a.plants.some((p) => newStationIds.has(p.stationID)))
    );

    accObj = {
      id: existingIdx >= 0 ? accounts[existingIdx].id : `acc-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      username,
      token,
      plants: plants.map((p) => ({
        stationID: p.stationID || p.id,
        plantName: p.plantName || "Solar Station",
        country: p.country || "India",
        capacity: String(p.capacity || "3.00"),
        createdDate: p.createdDate || "",
      })),
      lastSync: new Date().toISOString(),
    };

    if (existingIdx >= 0) {
      accounts[existingIdx] = accObj;
    } else if (insertAtStart) {
      accounts.unshift(accObj);
    } else {
      accounts.push(accObj);
    }
    saveAccounts(accounts);
  }
  return { result, accObj };
}

/**
 * Validate every linked Waaree account in an AppProfile and refresh expired tokens
 * using AES-256-GCM vaulted credentials so 1-Click Sign-In restores all IDs at once.
 */
async function refreshLinkedAccountsForProfile(profile) {
  const linkedAccounts = resolveAccountsForProfile(profile);
  const accountsStatus = [];
  for (let i = 0; i < linkedAccounts.length; i++) {
    const acc = linkedAccounts[i];
    if (i > 0) await sleep(200);
    let status = "active";
    try {
      const ping = await queuedForwardToWaaree("GET", "/generic/v0/plant/droplist", null, acc.token || "");
      if (isTokenExpiredResponse(ping.status, ping.data)) {
        const creds = getVaultedCredentials(profile, acc.id);
        if (creds) {
          const refreshed = await authenticateAndUpsertAccount({
            username: creds.username,
            password: creds.password,
            saveTokenFile: i === 0,
            insertAtStart: false,
          });
          status = refreshed?.accObj ? "refreshed" : "needs_reauth";
        } else {
          status = "needs_reauth";
        }
      }
    } catch {
      status = "cached";
    }
    accountsStatus.push({ accountId: acc.id, username: acc.username, status });
  }
  return { linkedAccounts, accountsStatus };
}

/**
 * Handle `/api/auth/*` and `/api/accounts*` routes.
 * @returns {Promise<boolean>}
 */
async function handleAuthRoutes(req, res, reqUrl) {
  if (reqUrl.pathname === "/api/auth/status" && req.method === "GET") {
    const sessionToken = extractSessionToken(req);
    const session = validateSession(sessionToken);
    const accounts = loadAccounts();
    const primary = getPrimaryStationAndToken();

    if (session) {
      const profile = getProfileBySession(session);
      const profileAccounts = resolveAccountsForProfile(profile);
      const allPlants = profileAccounts.flatMap((a) => a.plants || []);
      sendJson(res, 200, {
        errno: 0,
        authenticated: true,
        user: {
          profileId: profile?.profileId || null,
          username: session.username,
          displayName: profile?.displayName || session.username,
          plantName:
            allPlants.length > 1
              ? `Combined Fleet (${allPlants.length})`
              : primary?.plantName || "Rooftop Solar Plant",
          stationID: primary?.stationId || "",
          accountsCount: profileAccounts.length || accounts.length,
          plantCount: allPlants.length,
        },
      });
      return true;
    }

    sendJson(res, 200, {
      errno: 0,
      authenticated: false,
      hasConfiguredAccount: accounts.length > 0,
    });
    return true;
  }

  if (reqUrl.pathname === "/api/auth/login" && req.method === "POST") {
    const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "127.0.0.1";
    const rateCheck = checkLoginRateLimit(ip);
    if (!rateCheck.allowed) {
      sendJson(res, 429, {
        errno: 429,
        error: `Account temporarily locked out due to multiple failed attempts. Try again in ${rateCheck.remainingSec}s.`,
      });
      return true;
    }

    try {
      const body = await readJsonBody(req);
      const username = String(body?.username || "").trim();
      const password = String(body?.password || "").trim();
      const rememberMe = body?.rememberMe !== false;

      if (!username || !password) {
        sendJson(res, 400, { errno: -1, error: "Waaree username and password required" });
        return true;
      }

      const { result, accObj } = await authenticateAndUpsertAccount({
        username,
        password,
        saveTokenFile: true,
        insertAtStart: true,
      });

      if (accObj && result.data && result.data.errno === 0) {
        recordLoginAttempt(ip, true);
        const { profile, quickSignInToken } = createOrUpdateProfileForLogin({
          username: accObj.username,
          password,
          accountId: accObj.id,
          displayName: accObj.plants?.[0]?.plantName?.trim() || accObj.username,
          rememberMe,
          deviceLabel: String(req.headers["user-agent"] || "SolarTrack Web").slice(0, 64),
        });
        const profileAccounts = resolveAccountsForProfile(profile);
        const allPlants = profileAccounts.flatMap((a) => a.plants || []);

        const sessionToken = createSession(username, {
          ip,
          userAgent: req.headers["user-agent"],
          profileId: profile.profileId,
        });
        res.setHeader(
          "Set-Cookie",
          `solartrack_session=${sessionToken}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800`
        );
        sendJson(res, 200, {
          errno: 0,
          authenticated: true,
          sessionToken,
          quickSignInToken,
          user: {
            profileId: profile.profileId,
            username: accObj.username,
            displayName: profile.displayName || accObj.username,
            plantName:
              allPlants.length > 1
                ? `Combined Fleet (${allPlants.length})`
                : accObj.plants?.[0]?.plantName || "Rooftop Solar Plant",
            stationID: accObj.plants?.[0]?.stationID || "",
            accountsCount: profileAccounts.length,
            plantCount: allPlants.length,
          },
        });
      } else {
        recordLoginAttempt(ip, false);
        sendJson(res, 401, {
          errno: result.data ? result.data.errno : -1,
          error: "Invalid username or password. Check your digital.waaree.com credentials.",
        });
      }
    } catch (err) {
      recordLoginAttempt(ip, false);
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/auth/quick-signin" && req.method === "POST") {
    const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "127.0.0.1";
    try {
      const body = await readJsonBody(req);
      const quickSignInToken = String(body?.quickSignInToken || "").trim();
      const verified = verifyQuickSignInToken(quickSignInToken);
      if (!verified) {
        sendJson(res, 401, {
          errno: 401,
          authenticated: false,
          error: "Saved sign-in token expired or cleared. Please sign in with your password.",
        });
        return true;
      }

      const { profile } = verified;
      const { linkedAccounts, accountsStatus } = await refreshLinkedAccountsForProfile(profile);
      if (linkedAccounts.length === 0) {
        sendJson(res, 401, {
          errno: 401,
          authenticated: false,
          error: "No Waaree accounts linked to this saved profile.",
        });
        return true;
      }

      const sessionToken = createSession(profile.primaryUsername, {
        ip,
        userAgent: req.headers["user-agent"] || "SolarTrackWeb/2.0",
        profileId: profile.profileId,
      });
      res.setHeader(
        "Set-Cookie",
        `solartrack_session=${sessionToken}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800`
      );

      const allPlants = linkedAccounts.flatMap((a) => a.plants || []);
      const primary = allPlants[0] || null;

      sendJson(res, 200, {
        errno: 0,
        authenticated: true,
        sessionToken,
        user: {
          profileId: profile.profileId,
          username: profile.primaryUsername,
          displayName: profile.displayName || profile.primaryUsername,
          plantName:
            allPlants.length > 1
              ? `Combined Fleet (${allPlants.length})`
              : primary?.plantName || "Rooftop Solar Plant",
          stationID: primary?.stationID || "",
          accountsCount: linkedAccounts.length,
          plantCount: allPlants.length,
        },
        accountsStatus,
      });
    } catch (err) {
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/auth/logout" && req.method === "POST") {
    const sessionToken = extractSessionToken(req);
    if (sessionToken) {
      revokeSession(sessionToken);
    }
    try {
      const body = await readJsonBody(req);
      if (body?.forgetDevice && body?.quickSignInToken) {
        revokeQuickSignInToken(String(body.quickSignInToken));
      }
    } catch {}
    res.setHeader(
      "Set-Cookie",
      `solartrack_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`
    );
    sendJson(res, 200, {
      errno: 0,
      authenticated: false,
      message: "Logged out successfully",
    });
    return true;
  }

  if (reqUrl.pathname === "/api/login" && req.method === "POST") {
    try {
      const { username, password } = await readJsonBody(req);
      if (!username || !password) {
        sendJson(res, 400, { errno: -1, error: "Username and password required" });
        return true;
      }
      const { result } = await authenticateAndUpsertAccount({
        username,
        password,
        saveTokenFile: true,
      });
      sendJson(res, 200, result.data || { errno: -1, error: "No response from cloud" });
    } catch (err) {
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  if (
    (reqUrl.pathname === "/api/accounts/list" || reqUrl.pathname === "/api/accounts") &&
    req.method === "GET"
  ) {
    const settings = loadSettings();
    const accountsRaw = loadAccounts();
    const fleetPlants = accountsRaw.flatMap((acc) =>
      (acc.plants || []).map((pl) => ({
        stationId: pl.stationID || pl.id,
        plantName: pl.plantName,
        capacityKwp: parseFloat(pl.capacity) || 3.0,
        createdDate: pl.createdDate || "",
      }))
    );
    const safeAccounts = accountsRaw.map((a) => ({
      id: a.id,
      username: a.username,
      plants: (Array.isArray(a.plants) ? a.plants : []).map((pl) => {
        const sid = pl.stationID || pl.id;
        const idx = fleetPlants.findIndex((fp) => fp.stationId === sid);
        const stSett = getStationSettings(settings, sid, { ...pl, isSecondary: idx > 0 }, fleetPlants);
        return {
          ...pl,
          setupStatus: stSett?.setupStatus || null,
        };
      }),
      lastSync: a.lastSync,
    }));
    sendJson(res, 200, { errno: 0, accounts: safeAccounts });
    return true;
  }

  if (
    reqUrl.pathname === "/api/accounts/test-connection" &&
    (req.method === "GET" || req.method === "POST")
  ) {
    const t0 = Date.now();
    const accounts = loadAccounts();
    if (accounts.length === 0) {
      sendJson(res, 200, {
        errno: -1,
        success: false,
        latencyMs: 0,
        message: "No Waaree accounts configured.",
      });
      return true;
    }
    const acc = accounts[0];
    const pingRes = await queuedForwardToWaaree(
      "GET",
      "/generic/v0/plant/droplist",
      null,
      acc.token || ""
    );
    const latencyMs = Date.now() - t0;
    const ok = pingRes.status === 200 && pingRes.data && pingRes.data.errno === 0;
    sendJson(res, 200, {
      errno: ok ? 0 : pingRes.data?.errno || -1,
      success: ok,
      status: pingRes.status,
      latencyMs,
      message: ok
        ? `Connected to Waaree Cloud (${latencyMs}ms latency · Session Token Active)`
        : `Upstream error: HTTP ${pingRes.status} (${pingRes.data?.msg || "Check credentials"})`,
      upstreamHost: "digital.waaree.com",
    });
    return true;
  }

  if (reqUrl.pathname === "/api/accounts/add" && req.method === "POST") {
    try {
      const { username, password } = await readJsonBody(req);
      if (!username || !password) {
        sendJson(res, 400, { errno: -1, error: "Username and password required" });
        return true;
      }
      const { result, accObj } = await authenticateAndUpsertAccount({
        username,
        password,
        saveTokenFile: false,
        insertAtStart: false,
      });
      if (accObj) {
        const session = validateSession(extractSessionToken(req));
        const profile = getProfileBySession(session);
        const updatedProfile = linkAccountToProfile({
          profileId: profile?.profileId,
          username: accObj.username,
          password,
          accountId: accObj.id,
          rememberMe: true,
        });
        const profileAccounts = resolveAccountsForProfile(updatedProfile);
        const allPlants = profileAccounts.flatMap((a) => a.plants || []);
        for (const p of accObj.plants || []) {
          if (p.stationID) {
            setImmediate(() => {
              runSimultaneousSync(p.stationID, { force: true, trigger: "account_added" }).catch(() => {});
            });
          }
        }
        broadcastFleetUpdated({ reason: "account_added", accountsCount: profileAccounts.length });
        sendJson(res, 200, {
          errno: 0,
          message: "Account connected successfully",
          account: {
            id: accObj.id,
            username: accObj.username,
            plants: accObj.plants,
            lastSync: accObj.lastSync,
          },
          user: {
            profileId: updatedProfile?.profileId || null,
            username: updatedProfile?.primaryUsername || accObj.username,
            displayName: updatedProfile?.displayName || accObj.username,
            plantName:
              allPlants.length > 1
                ? `Combined Fleet (${allPlants.length})`
                : allPlants[0]?.plantName || "Rooftop Solar Plant",
            stationID: allPlants[0]?.stationID || "",
            accountsCount: profileAccounts.length,
            plantCount: allPlants.length,
          },
        });
      } else {
        sendJson(res, 401, {
          errno: result.data ? result.data.errno : -1,
          error: "Authentication failed. Check credentials.",
        });
      }
    } catch (err) {
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/accounts/rename" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const stationId = String(body?.stationId || "").trim();
      const plantName = String(body?.plantName || "").trim();
      if (!stationId || !plantName) {
        sendJson(res, 400, { errno: -1, error: "stationId and plantName are required" });
        return true;
      }
      const accounts = loadAccounts();
      const fleetPlants = accounts.flatMap((a) =>
        (a.plants || []).map((p) => ({
          stationId: p.stationID || p.id,
          plantName: p.plantName,
          capacityKwp: parseFloat(p.capacity) || 3.0,
          createdDate: p.createdDate || "",
        }))
      );
      const primarySid = fleetPlants[0]?.stationId || null;
      const updated = applyScopedSettingsUpdate(
        loadSettings(),
        { plantDisplayName: plantName },
        { stationId, primaryStationId: primarySid, fleetPlants }
      );
      saveSettings(updated);
      intelligenceCache.clear();
      broadcastSettingsUpdated(updated, { stationId });
      broadcastFleetUpdated({ reason: "plant_renamed", stationId, plantName });
      sendJson(res, 200, { errno: 0, stationId, plantName, settings: updated });
    } catch (err) {
      sendJson(res, 400, { errno: -1, error: err.message });
    }
    return true;
  }

  if (reqUrl.pathname.startsWith("/api/accounts/") && req.method === "DELETE") {
    const accId = reqUrl.pathname.replace("/api/accounts/", "");
    const session = validateSession(extractSessionToken(req));
    const profile = getProfileBySession(session);
    unlinkAccountFromProfile({ profileId: profile?.profileId, accountId: accId });
    const accounts = loadAccounts().filter((a) => a.id !== accId);
    saveAccounts(accounts);
    broadcastFleetUpdated({ reason: "account_removed", accountId: accId, accountsCount: accounts.length });
    sendJson(res, 200, { errno: 0, message: "Account removed" });
    return true;
  }

  return false;
}

module.exports = {
  handleAuthRoutes,
  authenticateAndUpsertAccount,
  refreshLinkedAccountsForProfile,
};
