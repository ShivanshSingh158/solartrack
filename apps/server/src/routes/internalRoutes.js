const crypto = require("crypto");
const { getISTDateParts } = require("../time/istClock");
const { loadAccounts, getPrimaryStationAndToken } = require("../waaree/accountsStore");
const { runSimultaneousSync } = require("../sync/syncCoordinator");
const { evaluateAndDispatchFleetAlerts } = require("../notifications/alertEngine");
const { sendJson } = require("./httpUtils");

let tickInFlight = null;

function timingSafeSecretMatch(provided, expected) {
  const a = Buffer.from(String(provided || ""), "utf8");
  const b = Buffer.from(String(expected || ""), "utf8");
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function extractCronSecret(req) {
  const auth = String(req.headers["authorization"] || "");
  if (auth.startsWith("Bearer ")) {
    return auth.slice(7).trim();
  }
  if (req.headers["x-cron-secret"]) {
    return String(req.headers["x-cron-secret"]).trim();
  }
  return "";
}

function collectFleetStationIds() {
  const ids = new Set();
  for (const acc of loadAccounts()) {
    for (const p of Array.isArray(acc.plants) ? acc.plants : []) {
      const sid = p?.stationID || p?.id;
      if (sid) ids.add(sid);
    }
  }
  const primary = getPrimaryStationAndToken();
  if (primary.stationId) ids.add(primary.stationId);
  return Array.from(ids);
}

async function executeScheduledAlertTick() {
  if (tickInFlight) return tickInFlight;

  tickInFlight = (async () => {
    const stationIds = collectFleetStationIds();
    const snapshots = new Map();
    for (const sid of stationIds) {
      try {
        const snap = await runSimultaneousSync(sid, { force: false, trigger: "cron_tick" });
        if (snap && snap.errno === 0) {
          snapshots.set(sid, snap);
        }
      } catch (err) {
        console.warn(`[CronTick] Sync failed for ${sid}:`, err.message);
      }
    }
    const alertResult = await evaluateAndDispatchFleetAlerts({
      snapshotsByStation: snapshots.size > 0 ? snapshots : null,
    });
    return {
      ok: true,
      stationsSynced: snapshots.size,
      ...alertResult,
    };
  })().finally(() => {
    tickInFlight = null;
  });

  return tickInFlight;
}

/**
 * Handle `/api/internal/alerts/tick` called by external free schedulers (Cloudflare Worker / cron-job.org).
 * Immediately replies `202 Accepted` by default so 30s external cron timeouts never trigger on cold wake.
 */
async function handleInternalRoutes(req, res, reqUrl) {
  if (reqUrl.pathname !== "/api/internal/alerts/tick") {
    return false;
  }
  if (req.method !== "POST" && req.method !== "GET") {
    sendJson(res, 405, { errno: 405, error: "Method not allowed" });
    return true;
  }

  const expectedSecret = String(process.env.CRON_SECRET || "").trim();
  if (!expectedSecret) {
    sendJson(res, 503, { errno: 503, error: "CRON_SECRET is not configured on server." });
    return true;
  }

  const provided = extractCronSecret(req);
  if (!timingSafeSecretMatch(provided, expectedSecret)) {
    sendJson(res, 401, { errno: 401, error: "Unauthorized cron tick." });
    return true;
  }

  const waitForCompletion = reqUrl.searchParams.get("wait") === "1" || process.env.VERCEL === "1";
  const ist = getISTDateParts();

  if (waitForCompletion) {
    try {
      const result = await executeScheduledAlertTick();
      sendJson(res, 200, { errno: 0, istTime: ist.clockLabel, ...result });
    } catch (err) {
      sendJson(res, 500, { errno: -1, error: err.message });
    }
    return true;
  }

  setImmediate(() => {
    executeScheduledAlertTick().catch((err) =>
      console.warn("[CronTick] Async execution warning:", err.message)
    );
  });

  sendJson(res, 202, {
    errno: 0,
    accepted: true,
    istTime: ist.clockLabel,
    message: "Fleet sync & notification check scheduled.",
  });
  return true;
}

module.exports = {
  handleInternalRoutes,
  executeScheduledAlertTick,
};
