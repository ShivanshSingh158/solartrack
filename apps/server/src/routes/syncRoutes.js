const { handleSseStream } = require("../sync/sseBroker");
const { runSimultaneousSync } = require("../sync/syncCoordinator");
const { validateSession, extractSessionToken } = require("../auth/sessionStore");
const { getProfileBySession } = require("../auth/appProfileStore");
const {
  resolveFleetPlants,
  buildV2OverviewPayload,
  buildV2HistoryPayload,
  buildV2HealthPayload,
  buildV2SavingsPayload,
} = require("./mobileFleetAggregator");
const { getActiveIncidentsForProfile } = require("../notifications/alertStateStore");
const { sendJson } = require("./httpUtils");

function resolveOptionalProfile(req) {
  try {
    const token = extractSessionToken(req);
    if (!token) return null;
    const session = validateSession(token);
    if (!session) return null;
    return getProfileBySession(session);
  } catch {
    return null;
  }
}

/**
 * Handle `/api/live/*` and unified `/api/fleet/*` endpoints.
 * @returns {Promise<boolean>}
 */
async function handleSyncRoutes(req, res, reqUrl) {
  if (reqUrl.pathname === "/api/live/sync" && req.method === "GET") {
    const stationId = reqUrl.searchParams.get("stationID") || null;
    const force = reqUrl.searchParams.get("force") === "true";
    const token = req.headers.token || null;
    try {
      const snapshot = await runSimultaneousSync(stationId, {
        force,
        trigger: force ? "manual" : "poll",
        tokenOverride: token,
      });
      sendJson(res, 200, snapshot);
    } catch (err) {
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/live/stream" && req.method === "GET") {
    handleSseStream(req, res, reqUrl, runSimultaneousSync);
    return true;
  }

  if (reqUrl.pathname === "/api/fleet/overview" && req.method === "GET") {
    try {
      const profile = resolveOptionalProfile(req);
      const payload = await buildV2OverviewPayload({
        profile,
        contextParam: reqUrl.searchParams.get("context") || "combined",
        force: reqUrl.searchParams.get("force") === "true",
      });
      sendJson(res, 200, payload);
    } catch (err) {
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/fleet/history" && req.method === "GET") {
    try {
      const profile = resolveOptionalProfile(req);
      const payload = await buildV2HistoryPayload({
        profile,
        contextParam: reqUrl.searchParams.get("context") || "combined",
        mode: reqUrl.searchParams.get("mode") || "day",
        dateParam: reqUrl.searchParams.get("date") || "",
        ymParam: reqUrl.searchParams.get("ym") || "",
        yearParam: reqUrl.searchParams.get("year") || "",
      });
      sendJson(res, 200, payload);
    } catch (err) {
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/fleet/health" && req.method === "GET") {
    try {
      const profile = resolveOptionalProfile(req);
      const payload = await buildV2HealthPayload({
        profile,
        selectedStationId: reqUrl.searchParams.get("stationId") || "",
        contextParam: reqUrl.searchParams.get("context") || "",
      });
      sendJson(res, 200, payload);
    } catch (err) {
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/fleet/savings" && req.method === "GET") {
    try {
      const profile = resolveOptionalProfile(req);
      const payload = await buildV2SavingsPayload({
        profile,
        contextParam: reqUrl.searchParams.get("context") || "combined",
      });
      sendJson(res, 200, payload);
    } catch (err) {
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/fleet/incidents" && req.method === "GET") {
    try {
      const profile = resolveOptionalProfile(req);
      const { plants } = resolveFleetPlants(profile);
      const activeIncidents = getActiveIncidentsForProfile(
        profile?.profileId || null,
        plants.map((p) => p.stationId)
      );
      sendJson(res, 200, { errno: 0, activeIncidents });
    } catch (err) {
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  return false;
}

module.exports = {
  handleSyncRoutes,
};
