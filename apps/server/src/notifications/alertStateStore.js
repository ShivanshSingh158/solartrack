const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("../config/env");
const { scheduleRemoteWrite } = require("../storage/upstashStore");

/**
 * Persistent Alert State Machine Store (`data/cache/alert_state.json` + Upstash).
 * Preserves outage hysteresis, daily sunset summary idempotency, seen alarm keys,
 * Expo push receipt tracking, and recent alert history across Render restarts.
 */

const MAX_HISTORY_ITEMS = 60;
const MAX_PENDING_TICKETS = 200;

function getAlertStateFile() {
  return path.join(DATA_DIR, "cache", "alert_state.json");
}

function createEmptyAlertState() {
  return {
    version: 1,
    lastAutoTickMs: 0,
    lastAutoTickIso: null,
    lastPushError: null,
    stations: {},
    profiles: {},
    activeIncidents: {},
    pendingTickets: [],
    history: [],
  };
}

function createDefaultStationState() {
  return {
    wifiState: "ONLINE", // ONLINE | SUSPECT | ALERTED
    wifiSuspectSinceMs: 0,
    wifiAlertedAtMs: 0,
    wifiOutageYmd: null,
    wifiHealthyStreak: 0,
    wifiAwaitingRestore: false,
    lastWifiRestoredAtMs: 0,
    preMidnightWarnYmd: null,
    faultStreak: 0,
    lastFaultAlertAtMs: 0,
    gridStreak: 0,
    gridHealthyStreak: 0,
    gridActive: false,
    lastGridAlertAtMs: 0,
    lastGridRestoredAtMs: 0,
    voltageStreak: 0,
    lastVoltageAlertAtMs: 0,
    thermalStreak: 0,
    lastThermalAlertAtMs: 0,
    morningZeroStreak: 0,
    morningAlertSentYmd: null,
    underperfStreak: 0,
    underperfSentYmd: null,
    authFailStreak: 0,
    lastAuthAlertAtMs: 0,
    washAlertSentYmd: null,
    seenAlarmKeys: [],
  };
}

function createDefaultProfileState() {
  return {
    sunsetSummarySentYmd: null,
    sunsetSummarySentKwh: 0,
  };
}

function loadAlertState() {
  const file = getAlertStateFile();
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (parsed && typeof parsed === "object") {
        return {
          version: 1,
          lastAutoTickMs: Number(parsed.lastAutoTickMs) || 0,
          lastAutoTickIso: parsed.lastAutoTickIso || null,
          lastPushError: parsed.lastPushError || null,
          stations: parsed.stations && typeof parsed.stations === "object" ? parsed.stations : {},
          profiles: parsed.profiles && typeof parsed.profiles === "object" ? parsed.profiles : {},
          activeIncidents:
            parsed.activeIncidents && typeof parsed.activeIncidents === "object"
              ? parsed.activeIncidents
              : {},
          pendingTickets: Array.isArray(parsed.pendingTickets) ? parsed.pendingTickets : [],
          history: Array.isArray(parsed.history) ? parsed.history : [],
        };
      }
    }
  } catch (err) {
    console.warn("[AlertState] Read warning:", err.message);
  }
  return createEmptyAlertState();
}

function saveAlertState(state) {
  const file = getAlertStateFile();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state, null, 2));
    scheduleRemoteWrite("alert_state", state);
  } catch (err) {
    console.warn("[AlertState] Write warning:", err.message);
  }
}

function ensureStationState(state, stationId) {
  if (!state.stations[stationId]) {
    state.stations[stationId] = createDefaultStationState();
  } else {
    state.stations[stationId] = {
      ...createDefaultStationState(),
      ...state.stations[stationId],
    };
  }
  return state.stations[stationId];
}

function ensureProfileState(state, profileId) {
  const key = profileId || "default";
  if (!state.profiles[key]) {
    state.profiles[key] = createDefaultProfileState();
  } else {
    state.profiles[key] = {
      ...createDefaultProfileState(),
      ...state.profiles[key],
    };
  }
  return state.profiles[key];
}

function appendAlertHistory(state, entry) {
  if (!Array.isArray(state.history)) state.history = [];
  state.history.unshift({
    id: entry.id || `alrt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: entry.type,
    severity: entry.severity || "info",
    profileId: entry.profileId || "default",
    stationId: entry.stationId || null,
    title: entry.title,
    body: entry.body,
    ymd: entry.ymd || null,
    createdAtIso: entry.createdAtIso || new Date().toISOString(),
    createdAtMs: entry.createdAtMs || Date.now(),
    deliveredDevices: Number(entry.deliveredDevices) || 0,
    deliveryStatus: entry.deliveryStatus || "sent",
    receiptStatus:
      entry.receiptStatus || (entry.deliveryStatus === "sent" ? "pending" : entry.deliveryStatus || "none"),
    ticketIds: Array.isArray(entry.ticketIds) ? entry.ticketIds : [],
    errorMessage: entry.errorMessage || null,
  });
  if (state.history.length > MAX_HISTORY_ITEMS) {
    state.history = state.history.slice(0, MAX_HISTORY_ITEMS);
  }
}

function upsertActiveIncident(state, incident) {
  if (!state.activeIncidents || typeof state.activeIncidents !== "object") {
    state.activeIncidents = {};
  }
  const id = String(incident?.incidentId || "").trim();
  if (!id) return null;
  const existing = state.activeIncidents[id];
  const now = Number(incident.nowMs) || Date.now();
  const next = {
    incidentId: id,
    profileId: incident.profileId || "default",
    stationId: incident.stationId || null,
    plantName: incident.plantName || "Solar Plant",
    type: incident.type || "ALERT",
    severity: incident.severity || "warning",
    screen: incident.screen || "cockpit",
    titleEn: incident.titleEn || "",
    bodyEn: incident.bodyEn || "",
    titleHi: incident.titleHi || "",
    bodyHi: incident.bodyHi || "",
    openedAtMs: existing?.openedAtMs || now,
    openedAtIso: existing?.openedAtIso || new Date(now).toISOString(),
    updatedAtMs: now,
    updatedAtIso: new Date(now).toISOString(),
    status: "ACTIVE",
  };
  state.activeIncidents[id] = next;
  return next;
}

function resolveActiveIncident(state, incidentId, { nowMs = Date.now(), reasonEn = "", reasonHi = "" } = {}) {
  if (!state.activeIncidents || typeof state.activeIncidents !== "object") {
    return null;
  }
  const existing = state.activeIncidents[incidentId];
  if (!existing) return null;
  delete state.activeIncidents[incidentId];
  return {
    ...existing,
    status: "RESOLVED",
    resolvedAtMs: nowMs,
    resolvedAtIso: new Date(nowMs).toISOString(),
    durationMs: Math.max(0, nowMs - (existing.openedAtMs || nowMs)),
    reasonEn,
    reasonHi,
  };
}

function getActiveIncidentsForProfile(profileId = null, stationIds = null) {
  const state = loadAlertState();
  const list = Object.values(state.activeIncidents || {});
  const allowedSet = Array.isArray(stationIds) && stationIds.length > 0 ? new Set(stationIds) : null;
  return list
    .filter((item) => {
      if (profileId && item.profileId && item.profileId !== profileId && item.profileId !== "default") {
        return false;
      }
      if (allowedSet && item.stationId && !allowedSet.has(item.stationId)) {
        return false;
      }
      return Boolean((item.titleEn || item.title || item.titleHi || "").trim());
    })
    .map((item) => ({
      ...item,
      title: item.title || item.titleEn || item.titleHi || "",
      body: item.body || item.bodyEn || item.bodyHi || "",
    }))
    .sort((a, b) => (b.openedAtMs || 0) - (a.openedAtMs || 0));
}

function getAlertHistoryForProfile(profileId = null, limit = 30) {
  const state = loadAlertState();
  const safeLimit = Math.max(1, Math.min(MAX_HISTORY_ITEMS, Number(limit) || 30));
  return state.history
    .filter((item) => !profileId || item.profileId === profileId || item.profileId === "default")
    .slice(0, safeLimit);
}

function enqueuePendingTickets(state, tickets) {
  if (!Array.isArray(tickets) || tickets.length === 0) return;
  if (!Array.isArray(state.pendingTickets)) state.pendingTickets = [];
  for (const t of tickets) {
    if (t?.ticketId && t?.expoPushToken) {
      state.pendingTickets.push({
        ticketId: t.ticketId,
        expoPushToken: t.expoPushToken,
        sentAtMs: t.sentAtMs || Date.now(),
      });
    }
  }
  if (state.pendingTickets.length > MAX_PENDING_TICKETS) {
    state.pendingTickets = state.pendingTickets.slice(-MAX_PENDING_TICKETS);
  }
}

module.exports = {
  createEmptyAlertState,
  createDefaultStationState,
  createDefaultProfileState,
  loadAlertState,
  saveAlertState,
  ensureStationState,
  ensureProfileState,
  upsertActiveIncident,
  resolveActiveIncident,
  getActiveIncidentsForProfile,
  appendAlertHistory,
  getAlertHistoryForProfile,
  enqueuePendingTickets,
};
