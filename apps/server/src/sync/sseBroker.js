const { sseSubscribers, stationSyncState } = require("../storage/memoryCaches");
const { loadAccounts, getPrimaryStationAndToken } = require("../waaree/accountsStore");

/**
 * Push an SSE named event to every active subscriber registered for a station.
 */
function broadcastSseEvent(stationId, eventName, payload) {
  const subs = sseSubscribers.get(stationId);
  if (!subs || subs.size === 0) return;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const clientRes of Array.from(subs)) {
    try {
      clientRes.write(serialized);
    } catch {
      subs.delete(clientRes);
    }
  }
}

/**
 * Broadcast an event once per unique connected SSE socket across all stations.
 */
function broadcastAllSseClients(eventName, payload) {
  const seenClients = new Set();
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const subs of sseSubscribers.values()) {
    for (const clientRes of Array.from(subs)) {
      if (seenClients.has(clientRes)) continue;
      seenClients.add(clientRes);
      try {
        clientRes.write(serialized);
      } catch {
        subs.delete(clientRes);
      }
    }
  }
}

/**
 * Broadcast `settings_updated` across all connected SSE clients (deduplicated per socket).
 */
function broadcastSettingsUpdated(settings, extra = {}) {
  broadcastAllSseClients("settings_updated", { settings, ...extra });
}

function broadcastFleetUpdated(extra = {}) {
  broadcastAllSseClients("fleet_updated", { atIso: new Date().toISOString(), ...extra });
}

function broadcastIncidentEvent(eventName, payload) {
  broadcastAllSseClients(eventName, payload);
}

/**
 * Handle `GET /api/live/stream` Server-Sent Events connection lifecycle,
 * immediately emitting the latest cached snapshot (or triggering an async sync).
 */
function handleSseStream(req, res, reqUrl, onConnectSync, stationIdsOverride = null) {
  const overrideIds = Array.isArray(stationIdsOverride)
    ? [...new Set(stationIdsOverride.map((s) => String(s || "").trim()).filter(Boolean))]
    : [];

  let targetStationIds = overrideIds;
  if (targetStationIds.length === 0) {
    const contextParam = reqUrl.searchParams.get("context") || "";
    const requestedStationId = reqUrl.searchParams.get("stationID") || "";
    if (contextParam === "combined" || requestedStationId === "combined") {
      const fleetIds = [];
      for (const acc of loadAccounts()) {
        for (const p of Array.isArray(acc.plants) ? acc.plants : []) {
          const sid = p?.stationID || p?.id;
          if (sid) fleetIds.push(sid);
        }
      }
      targetStationIds = [...new Set(fleetIds)];
    }
    if (targetStationIds.length === 0) {
      const { stationId } = getPrimaryStationAndToken(
        requestedStationId && requestedStationId !== "combined" ? requestedStationId : null
      );
      if (stationId) targetStationIds = [stationId];
    }
  }

  if (targetStationIds.length === 0) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ errno: -1, error: "stationID not found" }));
    return;
  }

  const isServerless = process.env.VERCEL === "1";
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: isServerless ? "close" : "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(`retry: ${isServerless ? 30000 : 5000}\n\n`);

  for (const sid of targetStationIds) {
    if (!isServerless) {
      if (!sseSubscribers.has(sid)) {
        sseSubscribers.set(sid, new Set());
      }
      sseSubscribers.get(sid).add(res);
    }

    const existing = stationSyncState.get(sid)?.lastSnapshot;
    if (existing) {
      res.write(`event: sync_snapshot\ndata: ${JSON.stringify(existing)}\n\n`);
    } else if (!isServerless && typeof onConnectSync === "function") {
      onConnectSync(sid, { force: false, trigger: "sse_connect" }).catch(() => {});
    }
  }

  // On Vercel serverless, send cached snapshot immediately and close cleanly instead of pinning execution time.
  if (isServerless) {
    res.end();
    return;
  }

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
    }
  }, 25000);

  req.on("close", () => {
    clearInterval(heartbeat);
    for (const sid of targetStationIds) {
      const set = sseSubscribers.get(sid);
      if (set) {
        set.delete(res);
        if (set.size === 0) sseSubscribers.delete(sid);
      }
    }
  });
}

module.exports = {
  broadcastSseEvent,
  broadcastAllSseClients,
  broadcastSettingsUpdated,
  broadcastFleetUpdated,
  broadcastIncidentEvent,
  handleSseStream,
};
