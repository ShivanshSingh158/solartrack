const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("../config/env");
const { scheduleRemoteWrite } = require("../storage/upstashStore");

/**
 * Persistent File-Backed Session Store & Brute-Force Rate Limiter.
 * Provides cryptographically random 256-bit session tokens, rolling expiration,
 * disk persistence across server restarts, and adaptive IP rate-limiting.
 */

const activeSessions = new Map();
const loginAttempts = new Map();
let loadedForDir = null;

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days rolling mobile session
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

function getSessionsFilePath() {
  return path.join(DATA_DIR, "secrets", "sessions.json");
}

function reloadSessionsFromDisk() {
  loadedForDir = null;
  ensureLoaded();
}

function hasSessionInMemory(token) {
  ensureLoaded();
  if (!token || typeof token !== "string") return false;
  const s = activeSessions.get(token);
  return Boolean(s && s.expiresAt > Date.now());
}

function ensureLoaded() {
  const filePath = getSessionsFilePath();
  if (loadedForDir === filePath) return;
  loadedForDir = filePath;
  activeSessions.clear();
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const now = Date.now();
      if (Array.isArray(parsed)) {
        for (const s of parsed) {
          if (s && s.token && s.expiresAt > now) {
            activeSessions.set(s.token, s);
          }
        }
      }
    }
  } catch (err) {
    console.warn("[SessionStore] Load warning:", err.message);
  }
}

function persistSessions() {
  const filePath = getSessionsFilePath();
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const now = Date.now();
    const valid = Array.from(activeSessions.values()).filter((s) => s.expiresAt > now);
    fs.writeFileSync(filePath, JSON.stringify(valid, null, 2));
    scheduleRemoteWrite("sessions", valid);
  } catch (err) {
    console.warn("[SessionStore] Persist warning:", err.message);
  }
}

/**
 * Check if an IP address is currently locked out from login attempts.
 * @param {string} ip
 * @returns {{ allowed: boolean, remainingSec?: number }}
 */
function checkLoginRateLimit(ip) {
  const safeIp = String(ip || "unknown");
  const record = loginAttempts.get(safeIp);
  if (!record) return { allowed: true };

  const now = Date.now();
  if (record.lockedUntil && now < record.lockedUntil) {
    const remainingSec = Math.ceil((record.lockedUntil - now) / 1000);
    return { allowed: false, remainingSec };
  }

  if (record.firstAttempt && now - record.firstAttempt > LOCKOUT_WINDOW_MS) {
    loginAttempts.delete(safeIp);
    return { allowed: true };
  }

  return { allowed: true };
}

/**
 * Record a login attempt for brute-force tracking.
 * @param {string} ip
 * @param {boolean} success
 */
function recordLoginAttempt(ip, success) {
  const safeIp = String(ip || "unknown");
  const now = Date.now();

  if (success) {
    loginAttempts.delete(safeIp);
    return;
  }

  const record = loginAttempts.get(safeIp) || { count: 0, firstAttempt: now, lockedUntil: 0 };
  record.count += 1;

  if (record.count >= MAX_LOGIN_ATTEMPTS) {
    record.lockedUntil = now + LOCKOUT_WINDOW_MS;
    console.warn(
      `[Security Guard] IP ${safeIp} locked out for 5 minutes due to ${record.count} failed login attempts.`
    );
  }

  loginAttempts.set(safeIp, record);
}

/**
 * Generate and register a new cryptographically secure session.
 * @param {string} username
 * @param {object} [metadata]
 * @returns {string} Session token
 */
function createSession(username, metadata = {}) {
  ensureLoaded();
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  const ttl = Number(metadata.ttlMs) > 0 ? Number(metadata.ttlMs) : SESSION_TTL_MS;
  const session = {
    token,
    username: String(username || "User"),
    profileId: metadata.profileId ? String(metadata.profileId) : null,
    createdAt: now,
    expiresAt: now + ttl,
    ip: metadata.ip || "unknown",
    userAgent: metadata.userAgent || "unknown",
  };

  activeSessions.set(token, session);
  persistSessions();
  return token;
}

/**
 * Validate an active session token and extend rolling TTL when close to expiry.
 * @param {string} token
 * @returns {object|null}
 */
function validateSession(token) {
  ensureLoaded();
  if (!token || typeof token !== "string") return null;
  const session = activeSessions.get(token);
  if (!session) return null;

  const now = Date.now();
  if (now > session.expiresAt) {
    activeSessions.delete(token);
    persistSessions();
    return null;
  }

  // Rolling extension if < 3 days remaining
  if (session.expiresAt - now < 3 * 24 * 60 * 60 * 1000) {
    session.expiresAt = now + SESSION_TTL_MS;
    persistSessions();
  }

  return session;
}

/**
 * Revoke and destroy a session.
 * @param {string} token
 * @returns {boolean}
 */
function revokeSession(token) {
  ensureLoaded();
  if (!token || typeof token !== "string") return false;
  const existed = activeSessions.delete(token);
  if (existed) persistSessions();
  return existed;
}

/**
 * Revoke all active sessions.
 */
function revokeAllSessions() {
  ensureLoaded();
  activeSessions.clear();
  persistSessions();
}

/**
 * Extract session token from incoming HTTP request.
 * Checks Authorization header (Bearer), x-session-token header, or cookie.
 * @param {import('http').IncomingMessage} req
 * @returns {string|null}
 */
function extractSessionToken(req) {
  const authHeader = req.headers["authorization"] || "";
  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }

  if (req.headers["x-session-token"]) {
    return String(req.headers["x-session-token"]).trim();
  }

  const cookieHeader = req.headers["cookie"] || "";
  const match = cookieHeader.match(/solartrack_session=([a-f0-9]{64})/i);
  if (match) {
    return match[1];
  }

  return null;
}

module.exports = {
  checkLoginRateLimit,
  recordLoginAttempt,
  createSession,
  validateSession,
  revokeSession,
  revokeAllSessions,
  extractSessionToken,
  reloadSessionsFromDisk,
  hasSessionInMemory,
};
