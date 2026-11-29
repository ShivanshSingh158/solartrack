const { pruneDeadPushTokens } = require("./pushRegistryStore");
const {
  loadAlertState,
  saveAlertState,
  enqueuePendingTickets,
} = require("./alertStateStore");

/**
 * Zero-dependency Push Delivery Client for Expo Push API (FCM v1) + optional Telegram Bot fallback.
 * - Chunks outbound pushes <= 100 per request
 * - Removes `DeviceNotRegistered` tokens immediately and on 15-minute delayed receipt checks
 */

const EXPO_PUSH_SEND_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_PUSH_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
const RECEIPT_DELAY_MS = 15 * 60 * 1000;
const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;

function chunkArray(arr, size = 100) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

function buildExpoHeaders() {
  const headers = {
    Accept: "application/json",
    "Accept-Encoding": "gzip, deflate",
    "Content-Type": "application/json",
  };
  const accessToken = String(process.env.EXPO_ACCESS_TOKEN || "").trim();
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

/**
 * Send push messages to Expo Push Service and collect tickets & immediate dead tokens.
 * @param {Array<object>} messages
 * @param {{ fetchImpl?: typeof fetch }} [options]
 */
async function sendExpoPushMessages(messages, options = {}) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { sentCount: 0, errorCount: 0, tickets: [], deadTokens: [], errors: [] };
  }

  const fetchFn = options.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return {
      sentCount: 0,
      errorCount: messages.length,
      tickets: [],
      deadTokens: [],
      errors: [{ error: "FetchUnavailable", message: "HTTP fetch unavailable on server" }],
    };
  }

  const headers = buildExpoHeaders();
  const chunks = chunkArray(messages, 100);
  const tickets = [];
  const deadTokens = [];
  const errors = [];
  let sentCount = 0;
  let errorCount = 0;

  for (const chunk of chunks) {
    try {
      const res = await fetchFn(EXPO_PUSH_SEND_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(chunk),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || (Array.isArray(json?.errors) && json.errors.length > 0)) {
        const topErr = json?.errors?.[0];
        errors.push({
          error: topErr?.code || `HTTP_${res.status}`,
          message: topErr?.message || `Expo Push returned HTTP ${res.status}`,
        });
      }
      const dataList = Array.isArray(json?.data) ? json.data : [];

      for (let i = 0; i < chunk.length; i++) {
        const msg = chunk[i];
        const ticket = dataList[i];
        if (!ticket) {
          errorCount += 1;
          if (errors.length === 0) {
            errors.push({
              token: msg.to,
              error: `HTTP_${res.status}`,
              message: `No Expo push ticket returned (HTTP ${res.status})`,
            });
          }
          continue;
        }
        if (ticket.status === "ok" && ticket.id) {
          sentCount += 1;
          tickets.push({
            ticketId: ticket.id,
            expoPushToken: msg.to,
            sentAtMs: Date.now(),
          });
        } else {
          errorCount += 1;
          const errCode = ticket.details?.error || "TicketError";
          const errMsg = ticket.message || errCode;
          errors.push({
            token: msg.to,
            error: errCode,
            message: errMsg,
          });
          if (errCode === "DeviceNotRegistered" && msg.to) {
            deadTokens.push(msg.to);
          }
        }
      }
    } catch (err) {
      errorCount += chunk.length;
      errors.push({
        error: "NetworkError",
        message: err?.message || "Expo Push request failed",
      });
      console.warn("[ExpoPush] Send batch warning:", err.message);
    }
  }

  if (deadTokens.length > 0) {
    pruneDeadPushTokens(deadTokens);
  }

  return { sentCount, errorCount, tickets, deadTokens, errors };
}

/**
 * Optional zero-cost Telegram Bot notification mirror (active only when env vars are set).
 */
async function sendOptionalTelegramAlert(title, body, options = {}) {
  const botToken = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = String(process.env.TELEGRAM_CHAT_ID || "").trim();
  if (!botToken || !chatId) return false;

  const fetchFn = options.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== "function") return false;

  try {
    const text = `☀️ *${String(title).replace(/[*_`[\]]/g, "")}*\n${String(body)}`;
    const res = await fetchFn(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "Markdown",
        disable_web_page_preview: true,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Verify Expo push receipts >= 15 minutes after send and prune `DeviceNotRegistered` tokens.
 */
async function checkPendingExpoReceipts(nowMs = Date.now(), options = {}) {
  const state = loadAlertState();
  const allTickets = Array.isArray(state.pendingTickets) ? state.pendingTickets : [];
  if (allTickets.length === 0) return { checked: 0, pruned: 0 };

  const validWindow = allTickets.filter((t) => nowMs - (t.sentAtMs || 0) < RECEIPT_TTL_MS);
  const due = validWindow.filter((t) => nowMs - (t.sentAtMs || 0) >= RECEIPT_DELAY_MS);
  const remaining = validWindow.filter((t) => nowMs - (t.sentAtMs || 0) < RECEIPT_DELAY_MS);

  if (due.length === 0) {
    if (validWindow.length !== allTickets.length) {
      state.pendingTickets = validWindow;
      saveAlertState(state);
    }
    return { checked: 0, pruned: 0 };
  }

  const fetchFn = options.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return { checked: 0, pruned: 0 };
  }

  const headers = buildExpoHeaders();
  const deadTokens = [];
  const tokenByTicket = new Map(due.map((t) => [t.ticketId, t.expoPushToken]));

  for (const chunk of chunkArray(due.map((t) => t.ticketId), 100)) {
    try {
      const res = await fetchFn(EXPO_PUSH_RECEIPTS_URL, {
        method: "POST",
        headers,
        body: JSON.stringify({ ids: chunk }),
      });
      const json = await res.json().catch(() => null);
      const receipts = json?.data && typeof json.data === "object" ? json.data : {};
      for (const [ticketId, receipt] of Object.entries(receipts)) {
        const matchedHistories = Array.isArray(state.history)
          ? state.history.filter(
              (h) => Array.isArray(h.ticketIds) && h.ticketIds.includes(ticketId)
            )
          : [];
        if (receipt?.status === "ok") {
          for (const h of matchedHistories) {
            if (h.receiptStatus !== "failed") {
              h.receiptStatus = "delivered";
            }
          }
        } else if (receipt?.status === "error") {
          const errCode = receipt?.details?.error || "ReceiptError";
          const errMsg = receipt?.message || errCode;
          state.lastPushError = {
            atIso: new Date(nowMs).toISOString(),
            error: errCode,
            message: errMsg,
          };
          for (const h of matchedHistories) {
            h.receiptStatus = "failed";
            h.errorMessage = errMsg;
          }
          if (errCode === "DeviceNotRegistered") {
            const tok = tokenByTicket.get(ticketId);
            if (tok) deadTokens.push(tok);
          }
        }
      }
    } catch (err) {
      console.warn("[ExpoPush] Receipt check warning:", err.message);
    }
  }

  const pruned = deadTokens.length > 0 ? pruneDeadPushTokens(deadTokens) : 0;
  state.pendingTickets = remaining;
  saveAlertState(state);
  return { checked: due.length, pruned };
}

/**
 * Dispatch an alert object to registered Expo push devices (localized per device `lang`)
 * and persist ticket IDs for later receipt verification.
 */
async function dispatchAlertNotifications({
  alert,
  devices,
  alertStateRef = null,
  fetchImpl = null,
}) {
  const messages = [];
  for (const dev of devices || []) {
    if (!dev?.expoPushToken || dev.enabled === false) continue;
    const isHi = dev.lang === "hi";
    const copy = isHi && alert.copyHi ? alert.copyHi : alert.copyEn;
    messages.push({
      to: dev.expoPushToken,
      sound: "default",
      title: copy.title,
      body: copy.body,
      priority: alert.priority === "high" ? "high" : "default",
      channelId: alert.channelId || "solar-alerts",
      ...(alert.incidentId ? { collapseId: alert.incidentId } : {}),
      data: {
        type: alert.type,
        severity: alert.severity,
        screen: alert.screen || "cockpit",
        stationId: alert.stationId || undefined,
        ymd: alert.ymd || undefined,
        incidentId: alert.incidentId || undefined,
        dismissIncidentId: alert.dismissIncidentId || undefined,
        action: alert.incidentAction || "OPEN",
      },
    });
  }

  const pushOutcome = await sendExpoPushMessages(messages, { fetchImpl });
  const enCopy = alert.copyEn;
  const telegramSent = await sendOptionalTelegramAlert(enCopy.title, enCopy.body, { fetchImpl });

  if (alertStateRef) {
    if (pushOutcome.tickets.length > 0) {
      enqueuePendingTickets(alertStateRef, pushOutcome.tickets);
    }
    if (pushOutcome.errors.length > 0) {
      const firstErr = pushOutcome.errors[0];
      alertStateRef.lastPushError = {
        atIso: new Date().toISOString(),
        error: firstErr.error || "PushError",
        message: firstErr.message || "Push delivery failed",
      };
    } else if (pushOutcome.sentCount > 0) {
      alertStateRef.lastPushError = null;
    }
  }

  return {
    targetedDevices: messages.length,
    sentCount: pushOutcome.sentCount,
    errorCount: pushOutcome.errorCount,
    telegramSent,
    ticketIds: pushOutcome.tickets.map((t) => t.ticketId),
    errors: pushOutcome.errors,
  };
}

async function sendIncidentDismissNotifications({
  resolvedIncidents = [],
  devices = [],
  fetchImpl = null,
}) {
  if (!Array.isArray(resolvedIncidents) || resolvedIncidents.length === 0) return { sentCount: 0 };
  const messages = [];
  for (const dev of devices || []) {
    if (!dev?.expoPushToken || dev.enabled === false) continue;
    for (const inc of resolvedIncidents) {
      if (!inc?.incidentId) continue;
      messages.push({
        to: dev.expoPushToken,
        priority: "normal",
        _contentAvailable: true,
        data: {
          type: "INCIDENT_RESOLVED",
          action: "DISMISS",
          incidentId: inc.incidentId,
          stationId: inc.stationId || undefined,
          resolvedAtIso: inc.resolvedAtIso || new Date().toISOString(),
        },
      });
    }
  }
  if (messages.length === 0) return { sentCount: 0 };
  const outcome = await sendExpoPushMessages(messages, { fetchImpl });
  return { sentCount: outcome.sentCount };
}

module.exports = {
  EXPO_PUSH_SEND_URL,
  EXPO_PUSH_RECEIPTS_URL,
  sendExpoPushMessages,
  sendOptionalTelegramAlert,
  checkPendingExpoReceipts,
  dispatchAlertNotifications,
  sendIncidentDismissNotifications,
};
