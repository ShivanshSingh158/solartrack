/**
 * Real-Time Website API vs Mobile v2 API 5-Tab Parity Audit
 *
 * Connects to the user's real live account (`shivpratap123` by default, or
 * `SOLARTRACK_USERNAME` / `/api/accounts/list` on `SOLARTRACK_WEB_URL`),
 * fetches live Website telemetry, computes all 5 Website tabs using the exact
 * `@solar-track/core` builders used by the React web app, queries all 5 Mobile
 * `/api/app/v2/*` tab endpoints on the same live state, and reports every
 * matching and mismatched number in real time.
 */

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const REAL_DATA_DIR = path.join(ROOT_DIR, "data");
const WEB_BASE = (process.env.SOLARTRACK_WEB_URL || "https://solartrack-j9wx.onrender.com").replace(/\/+$/, "");
const PREFERRED_USERNAME = (process.env.SOLARTRACK_USERNAME || "shivpratap123").trim().toLowerCase();

const core = require("@solar-track/core");
const { buildCanonicalSolarSnapshot, buildPhysicsModelForDate, buildSystemHealthReport, simulateMonthlyPaybackHorizon, computeDiscomCycleBreakdown, reconcilePeriodCashPnl, getIstClockParts, shiftYmdDays } = core;

let tempDataDir = null;
let server = null;
let localBaseUrl = "";
let sessionToken = "";
let stationId = "";
let username = "";
let webState = null;
let webSnapshot = null;

const comparisonRows = [];

function recordComparison(tab, field, websiteVal, mobileVal, { tolerance = 0.05, kind = "number", note = "" } = {}) {
  let matched = false;
  let deltaText = "--";

  if (kind === "string") {
    const wStr = String(websiteVal ?? "").trim();
    const mStr = String(mobileVal ?? "").trim();
    matched = wStr.toLowerCase() === mStr.toLowerCase();
    deltaText = matched ? "exact" : `"${wStr}" vs "${mStr}"`;
  } else if (kind === "bool") {
    matched = Boolean(websiteVal) === Boolean(mobileVal);
    deltaText = matched ? "exact" : `${Boolean(websiteVal)} vs ${Boolean(mobileVal)}`;
  } else {
    const wNum = Number(websiteVal);
    const mNum = Number(mobileVal);
    if ((websiteVal == null && mobileVal == null) || (Number.isNaN(wNum) && Number.isNaN(mNum))) {
      matched = true;
      deltaText = "both null";
    } else if (websiteVal == null || mobileVal == null || !Number.isFinite(wNum) || !Number.isFinite(mNum)) {
      matched = false;
      deltaText = `${String(websiteVal)} vs ${String(mobileVal)}`;
    } else {
      const diff = +(mNum - wNum).toFixed(3);
      matched = Math.abs(diff) <= tolerance;
      deltaText = diff === 0 ? "0" : `${diff > 0 ? "+" : ""}${diff}`;
    }
  }

  comparisonRows.push({
    tab,
    field,
    status: matched ? "MATCH" : "DIFF",
    websiteVal,
    mobileVal,
    deltaText,
    note,
  });
  return matched;
}

async function fetchJsonSafe(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function readJsonIfExists(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, "utf8"));
    }
  } catch {}
  return fallback;
}

function pickUserAccount(remoteAccounts, localAccounts) {
  const merged = [...(Array.isArray(remoteAccounts) ? remoteAccounts : []), ...(Array.isArray(localAccounts) ? localAccounts : [])];
  const byUser = merged.filter((a) => String(a?.username || "").trim().toLowerCase() === PREFERRED_USERNAME);
  const pickedRemote = (remoteAccounts || []).find((a) => String(a?.username || "").trim().toLowerCase() === PREFERRED_USERNAME) || remoteAccounts?.[0] || null;
  const pickedLocal = (localAccounts || []).find((a) => String(a?.username || "").trim().toLowerCase() === PREFERRED_USERNAME) || null;
  const baseAcc = pickedLocal || pickedRemote || byUser[0] || {
    id: "acc-live-user",
    username: "shivpratap123",
    token: "",
    plants: [
      {
        stationID: "1e2b2018-5a70-43e9-96a3-f4da846ea954",
        plantName: "shivpratap Singh",
        country: "India",
        capacity: "3.00",
        createdDate: "2026-10-28 16:47:54",
      },
    ],
  };

  // Prefer remote plant list if available, preserving local token (never printed)
  const plants =
    Array.isArray(pickedRemote?.plants) && pickedRemote.plants.length > 0
      ? pickedRemote.plants
      : baseAcc.plants || [];
  return {
    id: baseAcc.id || "acc-live-user",
    username: pickedRemote?.username || baseAcc.username || "shivpratap123",
    token: pickedLocal?.token || baseAcc.token || "offline-test-token",
    plants,
  };
}

function seriesDaysToMap(historySeries) {
  const gen = Array.isArray(historySeries) ? historySeries.find((s) => s.variable === "generation") : null;
  return Array.isArray(gen?.data)
    ? gen.data.map((d) => ({ index: Number(d.index), value: Number(d.value) || 0 }))
    : [];
}

before(async () => {
  // 1. Fetch live Website API state for user's real account
  const [remoteAccountsRes, remoteSettingsRes] = await Promise.all([
    fetchJsonSafe(`${WEB_BASE}/api/accounts/list`),
    fetchJsonSafe(`${WEB_BASE}/api/settings`),
  ]);

  const localAccounts = readJsonIfExists(path.join(REAL_DATA_DIR, "secrets", "accounts.json"), []);
  const localSettings = readJsonIfExists(path.join(REAL_DATA_DIR, "config", "settings.json"), {});

  const userAccount = pickUserAccount(remoteAccountsRes?.accounts, localAccounts);
  const primaryPlant = userAccount.plants?.[0];
  stationId = primaryPlant?.stationID || "1e2b2018-5a70-43e9-96a3-f4da846ea954";
  username = userAccount.username;
  const settings = remoteSettingsRes?.settings || localSettings;

  const istNow = getIstClockParts();
  const prevMonthNum = istNow.month === 1 ? 12 : istNow.month - 1;
  const prevMonthYear = istNow.month === 1 ? istNow.year - 1 : istNow.year;

  const [liveSyncRes, intelRes, weatherRes, realAllRes, monthHistRes, prevMonthHistRes, yearHistRes, nov25DcRes] = await Promise.all([
    fetchJsonSafe(`${WEB_BASE}/api/live/sync?stationID=${encodeURIComponent(stationId)}`),
    fetchJsonSafe(`${WEB_BASE}/api/solar-intelligence?stationID=${encodeURIComponent(stationId)}`),
    fetchJsonSafe(`${WEB_BASE}/api/weather/solar`),
    fetchJsonSafe(`${WEB_BASE}/api/device/real-all?stationID=${encodeURIComponent(stationId)}`),
    fetchJsonSafe(`${WEB_BASE}/api/plant/history`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stationID: stationId,
        reportType: "month",
        queryDate: { year: istNow.year, month: istNow.month },
        variables: ["generation"],
      }),
    }),
    fetchJsonSafe(`${WEB_BASE}/api/plant/history`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stationID: stationId,
        reportType: "month",
        queryDate: { year: prevMonthYear, month: prevMonthNum },
        variables: ["generation"],
      }),
    }),
    fetchJsonSafe(`${WEB_BASE}/api/plant/history`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stationID: stationId,
        reportType: "year",
        queryDate: { year: istNow.year },
        variables: ["generation"],
      }),
    }),
    fetchJsonSafe(`${WEB_BASE}/api/day-comparison?stationID=${encodeURIComponent(stationId)}&date=2026-11-25`),
  ]);

  // Fallback to local caches if live Render API is unreachable
  const localHistoryCache = readJsonIfExists(path.join(REAL_DATA_DIR, "cache", "history_cache.json"), {});
  const localDayRawCache = readJsonIfExists(path.join(REAL_DATA_DIR, "cache", "day_raw_cache.json"), {});
  const localWeatherHist = readJsonIfExists(path.join(REAL_DATA_DIR, "cache", "weather_history_cache.json"), {});

  const monthDaysFromApi = seriesDaysToMap(monthHistRes?.result);
  const prevMonthDaysFromApi = seriesDaysToMap(prevMonthHistRes?.result);
  const yearMonthsFromApi = seriesDaysToMap(yearHistRes?.result);

  const monthDays =
    liveSyncRes?.waaree?.monthlyDays?.length > 0
      ? liveSyncRes.waaree.monthlyDays
      : monthDaysFromApi.length > 0
      ? monthDaysFromApi
      : localHistoryCache[`${stationId}_month_days_${istNow.year}_${istNow.month}`] || [];
  const prevMonthDays =
    liveSyncRes?.waaree?.prevMonthDays?.length > 0
      ? liveSyncRes.waaree.prevMonthDays
      : prevMonthDaysFromApi.length > 0
      ? prevMonthDaysFromApi
      : localHistoryCache[`${stationId}_month_days_${prevMonthYear}_${prevMonthNum}`] || [];
  const yearMonths =
    liveSyncRes?.waaree?.yearMonths?.length > 0
      ? liveSyncRes.waaree.yearMonths
      : yearMonthsFromApi.length > 0
      ? yearMonthsFromApi
      : localHistoryCache[`${stationId}_year_months_${istNow.year}`] || [];

  const summaryData = liveSyncRes?.waaree?.summary || {
    capacity: primaryPlant?.capacity || "3.00",
    generationToday: 0,
    generationYesterday: 0,
    generationMonth: 0,
    generationTotal: 0,
  };
  const flowData = liveSyncRes?.waaree?.flow || null;
  const todayRaw = liveSyncRes?.waaree?.todayRaw || localDayRawCache[`${stationId}_${istNow.ymd}`] || [];
  const yesterdayYmd = shiftYmdDays(istNow.ymd, -1);
  const yesterdayRaw = liveSyncRes?.waaree?.yesterdayRaw || localDayRawCache[`${stationId}_${yesterdayYmd}`] || [];
  const lastSyncedDay = liveSyncRes?.waaree?.lastSyncedDay || null;
  const weatherData = weatherRes?.available ? weatherRes : liveSyncRes?.weather || null;
  const intelligenceReport = intelRes?.report || liveSyncRes?.intelligenceReport || null;
  const realElectrical =
    realAllRes?.errno === 0 && realAllRes.result
      ? realAllRes.result
      : liveSyncRes?.waaree?.realElectrical || liveSyncRes?.realElectrical || null;
  const alarms = liveSyncRes?.waaree?.alarms || liveSyncRes?.alarms || null;

  webState = {
    sourceUrl: liveSyncRes ? WEB_BASE : "local-cache-fallback",
    settings,
    userAccount,
    primaryPlant,
    istNow,
    yesterdayYmd,
    summaryData,
    flowData,
    monthDays,
    prevMonthDays,
    yearMonths,
    todayRaw,
    yesterdayRaw,
    lastSyncedDay,
    weatherData,
    intelligenceReport,
    realElectrical,
    alarms,
    nov25Dc: nov25DcRes,
  };

  // Build exact Website CanonicalSolarSnapshot (mirrors apps/web/src/app/hooks/useLiveTelemetry.ts)
  const snapshotNow = new Date(
    Date.UTC(istNow.year, istNow.month - 1, istNow.day, istNow.hours, istNow.minutes, istNow.seconds) - 330 * 60_000
  );
  const commissioningYmd =
    settings?.commissioningDateOverride && /^\d{4}-\d{2}-\d{2}$/.test(settings.commissioningDateOverride)
      ? settings.commissioningDateOverride
      : primaryPlant?.createdDate
      ? String(primaryPlant.createdDate).slice(0, 10)
      : "2026-10-28";

  webSnapshot = buildCanonicalSolarSnapshot({
    now: snapshotNow,
    settings,
    summaryData,
    flowData,
    monthDays,
    prevMonthDays,
    todayRaw,
    yesterdayRaw,
    lastSyncedDay,
    weatherData,
    intelligenceReport,
    realElectrical,
    alarms,
    commissioningYmd,
  });

  // 2. Spin up isolated in-process server loaded with the EXACT synced live Website state & user's real ID
  tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "solartrack-parity-"));
  fs.mkdirSync(path.join(tempDataDir, "config"), { recursive: true });
  fs.mkdirSync(path.join(tempDataDir, "secrets"), { recursive: true });
  fs.mkdirSync(path.join(tempDataDir, "cache"), { recursive: true });

  fs.writeFileSync(path.join(tempDataDir, "config", "settings.json"), JSON.stringify(settings, null, 2));
  fs.writeFileSync(path.join(tempDataDir, "secrets", "accounts.json"), JSON.stringify([userAccount], null, 2));

  const mergedHistCache = {
    ...localHistoryCache,
    [`${stationId}_month_days_${istNow.year}_${istNow.month}`]: monthDays,
    [`${stationId}_month_days_${prevMonthYear}_${prevMonthNum}`]: prevMonthDays,
    [`${stationId}_year_months_${istNow.year}`]: yearMonths,
  };
  fs.writeFileSync(path.join(tempDataDir, "cache", "history_cache.json"), JSON.stringify(mergedHistCache, null, 2));
  fs.writeFileSync(
    path.join(tempDataDir, "cache", "day_raw_cache.json"),
    JSON.stringify(
      {
        ...localDayRawCache,
        [`${stationId}_${istNow.ymd}`]: todayRaw,
        [`${stationId}_${yesterdayYmd}`]: yesterdayRaw,
      },
      null,
      2
    )
  );
  const latKey = Number(settings?.plantLocation?.lat ?? 26.4499).toFixed(4);
  const lonKey = Number(settings?.plantLocation?.lon ?? 80.3319).toFixed(4);
  const seededWeatherHist = { ...localWeatherHist };
  if (nov25DcRes?.weather) {
    seededWeatherHist[`${latKey}_${lonKey}_2026-11-25`] = nov25DcRes.weather;
  }
  fs.writeFileSync(path.join(tempDataDir, "cache", "weather_history_cache.json"), JSON.stringify(seededWeatherHist, null, 2));

  process.env.SOLAR_DATA_DIR = tempDataDir;

  // Prime in-memory caches so local mobile endpoints inspect the identical live Website snapshot
  const memCaches = require(path.join(ROOT_DIR, "apps", "server", "src", "storage", "memoryCaches.js"));
  const freshSnap = liveSyncRes
    ? {
        ...liveSyncRes,
        syncedAtIso: new Date().toISOString(),
        weather: weatherData,
        intelligenceReport,
        realElectrical,
        waaree: {
          ...liveSyncRes.waaree,
          summary: summaryData,
          flow: flowData,
          monthlyDays: monthDays,
          prevMonthDays,
          yearMonths,
          todayRaw,
          yesterdayRaw,
          lastSyncedDay,
          realElectrical,
          alarms,
        },
      }
    : {
        errno: 0,
        stationId,
        syncedAtIso: new Date().toISOString(),
        syncedAtIstLabel: istNow.clock12hText,
        istClock: istNow,
        weather: weatherData,
        intelligenceReport,
        realElectrical,
        waaree: {
          isHardwareLive: Boolean(realElectrical),
          summary: summaryData,
          flow: flowData,
          monthlyDays: monthDays,
          prevMonthDays,
          yearMonths,
          todayRaw,
          yesterdayRaw,
          lastSyncedDay,
          realElectrical,
          alarms,
        },
      };

  memCaches.stationSyncState.set(stationId, {
    lastSnapshot: freshSnap,
    lastSyncedAtIso: freshSnap.syncedAtIso,
  });
  if (flowData) memCaches.setCachedFlow(stationId, flowData);

  // Also prevent live outbound backoff if user's local account token differs from Render's
  memCaches.deviceListMemoryCache.set(stationId, {
    timestamp: Date.now(),
    data: { errno: 0, result: { records: [] } },
    device: {
      deviceSN: realElectrical?.deviceSN || "",
      deviceType: `Waaree ${summaryData?.capacity || "3.00"} kW`,
      generationTotal: summaryData?.hardwareTotalKwh ?? summaryData?.generationTotal,
      generationToday: summaryData?.hardwareTodayKwh ?? summaryData?.generationToday,
      dataLatestUploadDate: summaryData?.lastUpdateDate || "",
    },
  });

  // Prevent uncached Waaree remote lookups from firing 401 when local token is stale
  const httpClient = require(path.join(ROOT_DIR, "apps", "server", "src", "waaree", "httpClient.js"));
  httpClient.queuedForwardToWaaree = async (_method, apiPath) => {
    if (apiPath.includes("/device/list")) {
      return {
        status: 200,
        data: {
          errno: 0,
          result: {
            records: [
              {
                deviceID: realElectrical?.deviceID || "inv-live",
                deviceSN: realElectrical?.deviceSN || "",
                deviceType: `Waaree ${summaryData?.capacity || "3.00"} kW`,
                generationTotal: summaryData?.hardwareTotalKwh ?? summaryData?.generationTotal,
                generationToday: summaryData?.hardwareTodayKwh ?? summaryData?.generationToday,
                dataLatestUploadDate: summaryData?.lastUpdateDate || "",
              },
            ],
          },
        },
      };
    }
    if (apiPath.includes("/alarm/")) {
      return { status: 200, data: { errno: 0, result: { records: alarms?.alarms || [] } } };
    }
    return { status: 200, data: { errno: 0, result: [] } };
  };

  // Mint v2 authenticated session for user's real account profile
  const { createOrUpdateProfileForLogin } = require(path.join(ROOT_DIR, "apps", "server", "src", "auth", "appProfileStore.js"));
  const { createSession } = require(path.join(ROOT_DIR, "apps", "server", "src", "auth", "sessionStore.js"));
  const { profile } = createOrUpdateProfileForLogin({
    account: userAccount,
    username: userAccount.username,
    password: "",
    rememberMe: false,
  });
  sessionToken = createSession({
    profileId: profile.profileId,
    username: profile.primaryUsername,
    stationId,
    deviceLabel: "Parity-Audit-5Tab",
  });

  const { createAppServer } = require(path.join(ROOT_DIR, "apps", "server", "src", "app.js"));
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  localBaseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  // Print clean 5-Tab comparison report
  const diffs = comparisonRows.filter((r) => r.status === "DIFF");
  console.log(`\n==================== WEBSITE vs MOBILE 5-TAB PARITY (${username} | ${stationId}) ====================`);
  console.log(`Source: ${webState?.sourceUrl || "unknown"} | Total checks: ${comparisonRows.length} | Matches: ${comparisonRows.length - diffs.length} | Diffs: ${diffs.length}`);
  for (const row of comparisonRows) {
    const icon = row.status === "MATCH" ? "OK  " : "DIFF";
    console.log(
      `  [${icon}] [${row.tab}] ${row.field}: Web=${JSON.stringify(row.websiteVal)} | Mobile=${JSON.stringify(row.mobileVal)} | delta=${row.deltaText}${row.note ? ` (${row.note})` : ""}`
    );
  }
  console.log("=======================================================================================================\n");

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (tempDataDir && fs.existsSync(tempDataDir)) {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
  delete process.env.SOLAR_DATA_DIR;
});

async function fetchMobile(endpoint) {
  const res = await fetch(`${localBaseUrl}${endpoint}`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(res.status, 200, `${endpoint} should return HTTP 200`);
  return res.json();
}

test("Tab 1 (Overview vs Home) matches live Website canonical values", async () => {
  const ov = await fetchMobile(`/api/app/v2/overview?context=${encodeURIComponent(stationId)}`);

  assert.ok(recordComparison("1-Overview", "capacityKwp", +webSnapshot.config.dcCapacityKwp.toFixed(2), ov.meta.capacityKwp, { tolerance: 0.05 }));
  assert.ok(recordComparison("1-Overview", "isNight", webSnapshot.hero.isNight, ov.systemStatus.isNight, { kind: "bool" }));
  assert.ok(recordComparison("1-Overview", "livePowerKw", +webSnapshot.hero.displayedKw.toFixed(2), ov.liveDial.currentPowerKw, { tolerance: 0.1 }));
  assert.ok(recordComparison("1-Overview", "expectedPowerNowKw", webSnapshot.hero.isNight ? 0 : +webSnapshot.today.expectedKwNow.toFixed(2), ov.liveDial.expectedPowerNowKw, { tolerance: 0.05 }));
  assert.ok(recordComparison("1-Overview", "peakTodayKw", +webSnapshot.hero.peakKw.toFixed(2), ov.liveDial.peakTodayKw, { tolerance: 0.05 }));
  assert.ok(recordComparison("1-Overview", "todayKwh", +webSnapshot.today.displayKwh.toFixed(2), ov.energy.todayKwh, { tolerance: 0.1 }));
  assert.ok(recordComparison("1-Overview", "yesterdayKwh", +webSnapshot.yesterday.displayKwh.toFixed(1), ov.energy.yesterdayKwh, { tolerance: 0.1 }));
  assert.ok(recordComparison("1-Overview", "monthKwh", +webSnapshot.month.physicalTotalKwh.toFixed(1), ov.energy.monthKwh, { tolerance: 0.2 }));
  assert.ok(recordComparison("1-Overview", "lifetimeKwh", +webSnapshot.lifetime.physicalTotalKwh.toFixed(1), ov.energy.lifetimeKwh, { tolerance: 0.2 }));
  assert.ok(
    recordComparison("1-Overview", "co2PreventedKg", +webSnapshot.environmental.lifetimePhysical.co2KgNum.toFixed(1), ov.energy.co2PreventedKg, { tolerance: 0.5 })
  );
  assert.ok(
    recordComparison("1-Overview", "cleanlinessScorePct", Math.round(100 - webSnapshot.soiling.surfaceLossPct), ov.panelHygiene.cleanlinessScorePct, { tolerance: 1 })
  );
  assert.ok(
    recordComparison("1-Overview", "powerLossPct", +webSnapshot.soiling.surfaceLossPct.toFixed(1), ov.panelHygiene.powerLossPct, { tolerance: 0.2 })
  );
  assert.ok(
    recordComparison("1-Overview", "tomorrowExpectedKwh", +webSnapshot.tomorrow.expectedKwh.toFixed(1), ov.forecast.tomorrowExpectedKwh, { tolerance: 0.2 })
  );
});

test("Tab 2 (Generation History: Day, Yesterday, 7 Days, Month, Year) matches Website PerformanceTab", async () => {
  const [histToday, histYesterday, histWeek, histMonth, histYear] = await Promise.all([
    fetchMobile(`/api/app/v2/history?context=${encodeURIComponent(stationId)}&mode=day&date=${webState.istNow.ymd}`),
    fetchMobile(`/api/app/v2/history?context=${encodeURIComponent(stationId)}&mode=day&date=${webState.yesterdayYmd}`),
    fetchMobile(`/api/app/v2/history?context=${encodeURIComponent(stationId)}&mode=week&date=${webState.istNow.ymd}`),
    fetchMobile(`/api/app/v2/history?context=${encodeURIComponent(stationId)}&mode=month&ym=${webState.istNow.ym}`),
    fetchMobile(`/api/app/v2/history?context=${encodeURIComponent(stationId)}&mode=year&year=${webState.istNow.year}`),
  ]);

  // Day (Today)
  const webFullDayTarget = +webSnapshot.todayPhysics.model.targetDailyModelKwh.toFixed(1);
  const webExpectedSoFar = +webSnapshot.today.expectedSoFarKwh.toFixed(2);
  const webDayGoalPct =
    webSnapshot.sun.isDaylightWindow && webExpectedSoFar > 0.1 && webSnapshot.today.displayKwh > 0
      ? Math.min(130, Math.round((webSnapshot.today.displayKwh / webExpectedSoFar) * 100))
      : webFullDayTarget > 0.1 && webSnapshot.today.displayKwh > 0
      ? Math.min(130, Math.round((webSnapshot.today.displayKwh / webFullDayTarget) * 100))
      : null;

  assert.ok(recordComparison("2-History-Day", "actualKwh", +webSnapshot.today.displayKwh.toFixed(2), histToday.daySummary.actualKwh, { tolerance: 0.1 }));
  assert.ok(recordComparison("2-History-Day", "expectedKwh (full day)", webFullDayTarget, histToday.daySummary.expectedKwh, { tolerance: 0.1 }));
  assert.ok(recordComparison("2-History-Day", "expectedSoFarKwh", webExpectedSoFar, histToday.daySummary.expectedSoFarKwh, { tolerance: 0.1 }));
  assert.ok(recordComparison("2-History-Day", "matchPct (DAY SCORE)", webDayGoalPct, histToday.daySummary.matchPct, { tolerance: 2 }));

  // Check Latest 5-min curve expectedKw vs Website model lookupAtMinute
  const actualPoints = (histToday.hourlyCurve || []).filter((p) => p.actualKw != null);
  const latestPt = actualPoints[actualPoints.length - 1] || histToday.hourlyCurve?.[Math.floor((histToday.hourlyCurve?.length || 0) / 2)];
  if (latestPt) {
    const webExpectedAtSlot = +webSnapshot.todayPhysics.model.lookupAtMinute(latestPt.minute).kw.toFixed(2);
    assert.ok(
      recordComparison("2-History-Day", `expectedKw@${latestPt.time}`, webExpectedAtSlot, latestPt.expectedKw, { tolerance: 0.02 })
    );
  }

  // Yesterday parity check
  const dailyLedger = Array.isArray(webState.intelligenceReport?.dailyLedger) ? webState.intelligenceReport.dailyLedger : [];
  const yestLedger = dailyLedger.find((d) => d.ymd === webState.yesterdayYmd);
  const yestHistWeather = readJsonIfExists(path.join(tempDataDir, "cache", "weather_history_cache.json"), {})[
    `${webSnapshot.config.lat.toFixed(4)}_${webSnapshot.config.lon.toFixed(4)}_${webState.yesterdayYmd}`
  ];
  const yestModel = buildPhysicsModelForDate({
    ymd: webState.yesterdayYmd,
    todayYmd: webState.istNow.ymd,
    lat: webSnapshot.config.lat,
    lon: webSnapshot.config.lon,
    capacityKwp: webSnapshot.config.dcCapacityKwp,
    ...webSnapshot.config.physicsOverrides,
    canonicalTodayModel: webSnapshot.todayPhysics.model,
    weatherData: webState.weatherData,
    histWeather: yestHistWeather || null,
    surfaceLossPct: Number(yestLedger?.particleSurfaceLossPct ?? webSnapshot.soiling.surfaceLossPct ?? 0),
  });
  const webYestModelKwh = +yestModel.targetDailyModelKwh.toFixed(1);
  const webYestBufKwh = +(webSnapshot.reconciledBufferByYmd?.[webState.yesterdayYmd] ?? 0);
  const webYestTotalWithBuf = +(webSnapshot.yesterday.displayKwh + webYestBufKwh).toFixed(2);
  assert.ok(recordComparison("2-History-Yesterday", "actualKwh", webYestTotalWithBuf, histYesterday.daySummary.actualKwh, { tolerance: 0.2 }));
  recordComparison("2-History-Yesterday", "expectedKwh", webYestModelKwh, histYesterday.daySummary.expectedKwh, { tolerance: 0.3 });
  if (webYestBufKwh > 0.05) {
    assert.ok(recordComparison("2-History-Yesterday", "bufferKwh", +webYestBufKwh.toFixed(2), +(histYesterday.daySummary.bufferKwh ?? 0).toFixed(2), { tolerance: 0.2 }));
    assert.ok((histYesterday.daySummary.outageZones || []).length > 0, "Buffered outage day must emit outageZones for Website-matched shading");
  }

  // Shaded past-day parity check (2026-11-25 against Website /api/day-comparison)
  if (webState.nov25Dc?.weather) {
    const hist25 = await fetchMobile(`/api/app/v2/history?context=${encodeURIComponent(stationId)}&mode=day&date=2026-11-25`);
    const led25 = dailyLedger.find((d) => d.ymd === "2026-11-25");
    const m25 = buildPhysicsModelForDate({
      ymd: "2026-11-25",
      todayYmd: webState.istNow.ymd,
      lat: webSnapshot.config.lat,
      lon: webSnapshot.config.lon,
      capacityKwp: webSnapshot.config.dcCapacityKwp,
      ...webSnapshot.config.physicsOverrides,
      canonicalTodayModel: webSnapshot.todayPhysics.model,
      weatherData: webState.weatherData,
      histWeather: webState.nov25Dc.weather,
      surfaceLossPct: Number(led25?.particleSurfaceLossPct ?? webSnapshot.soiling.surfaceLossPct ?? 0),
    });
    const pt0800 = (hist25.hourlyCurve || []).find((p) => p.minute === 480);
    const pt1200 = (hist25.hourlyCurve || []).find((p) => p.minute === 720);
    const pt1600 = (hist25.hourlyCurve || []).find((p) => p.minute === 960);
    const webActual25 = Number(webState.nov25Dc?.waaree?.eepromKwh ?? led25?.realKwh ?? 10.6);
    const webScore25 = Math.round((webActual25 / m25.targetDailyModelKwh) * 100);
    assert.ok(recordComparison("2-History-Nov25", "actualKwh", +webActual25.toFixed(1), hist25.daySummary.actualKwh, { tolerance: 0.1 }));
    assert.ok(recordComparison("2-History-Nov25", "expectedKwh", +m25.targetDailyModelKwh.toFixed(1), hist25.daySummary.expectedKwh, { tolerance: 0.1 }));
    assert.ok(recordComparison("2-History-Nov25", "matchPct (DAY SCORE)", webScore25, hist25.daySummary.matchPct, { tolerance: 1 }));
    if (pt0800) assert.ok(recordComparison("2-History-Nov25", "expectedKw@08:00", +m25.lookupAtMinute(480).kw.toFixed(2), pt0800.expectedKw, { tolerance: 0.02 }));
    if (pt1200) assert.ok(recordComparison("2-History-Nov25", "expectedKw@12:00", +m25.lookupAtMinute(720).kw.toFixed(2), pt1200.expectedKw, { tolerance: 0.02 }));
    if (pt1600) assert.ok(recordComparison("2-History-Nov25", "expectedKw@16:00", +m25.lookupAtMinute(960).kw.toFixed(2), pt1600.expectedKw, { tolerance: 0.02 }));
  }

  // 7 Days parity (matches Website PerformanceTab cloud + reconciled outage buffer)
  const webMonthMap = new Map(webState.monthDays.map((d) => [Number(d.index), Number(d.value) || 0]));
  const webPrevMap = new Map(webState.prevMonthDays.map((d) => [Number(d.index), Number(d.value) || 0]));
  const web7Dates = [];
  for (let off = -6; off <= 0; off++) {
    const ymd = shiftYmdDays(webState.istNow.ymd, off);
    const ym = ymd.slice(0, 7);
    const day = Number(ymd.slice(8, 10));
    const baseKwh =
      ymd === webState.istNow.ymd
        ? +webSnapshot.today.displayKwh.toFixed(1)
        : ym === webState.istNow.ym
        ? +(webMonthMap.get(day) || 0)
        : +(webPrevMap.get(day) || 0);
    const dayBuf =
      ymd === webState.istNow.ymd
        ? 0
        : +(webSnapshot.reconciledBufferByYmd?.[ymd] ?? 0);
    const kwh = +(baseKwh + dayBuf).toFixed(1);
    web7Dates.push({ ymd, kwh });
  }
  const web7Total = +web7Dates.reduce((s, x) => s + x.kwh, 0).toFixed(1);
  const mob7Total = +(histWeek.past7Days || []).reduce((s, x) => s + (Number(x.kwh) || 0), 0).toFixed(1);
  assert.ok(recordComparison("2-History-Week", "past7DaysSumKwh", web7Total, mob7Total, { tolerance: 0.3 }));

  // Month & Year parity
  const webMonthBarsTotal = +webState.monthDays
    .filter((d) => Number(d.index) <= webState.istNow.day)
    .reduce((s, d) => {
      if (Number(d.index) === webState.istNow.day && webSnapshot.today.displayKwh > (Number(d.value) || 0)) {
        return s + webSnapshot.today.displayKwh;
      }
      return s + (Number(d.value) || 0);
    }, 0)
    .toFixed(1);
  const mobMonthBarsTotal = +(histMonth.monthDays || []).reduce((s, d) => s + (Number(d.kwh) || 0), 0).toFixed(1);
  assert.ok(recordComparison("2-History-Month", "monthDaysSumKwh", webMonthBarsTotal, mobMonthBarsTotal, { tolerance: 0.3 }));

  const webYearSum = +webState.yearMonths
    .map((m) =>
      Number(m.index) === webState.istNow.month && webSnapshot.month.physicalTotalKwh > (Number(m.value) || 0)
        ? webSnapshot.month.physicalTotalKwh
        : Number(m.value) || 0
    )
    .reduce((s, v) => s + v, 0)
    .toFixed(1);
  const mobYearSum = +(histYear.yearMonths || []).reduce((s, m) => s + (Number(m.kwh) || 0), 0).toFixed(1);
  recordComparison("2-History-Year", "yearMonthsSumKwh", webYearSum, mobYearSum, { tolerance: 0.5 });
});

test("Tab 3 (System Health vs Check) audits live efficiency, temperature, registers, and 14-day sync log", async () => {
  const health = await fetchMobile(`/api/app/v2/health?stationId=${encodeURIComponent(stationId)}`);
  const webHealth = buildSystemHealthReport({
    canonicalSnapshot: webSnapshot,
    todayRaw: webState.todayRaw,
    yesterdayRaw: webState.yesterdayRaw,
    lastSyncedRaw: webState.lastSyncedDay?.raw || null,
    liveFlow: webState.flowData,
    weatherData: webState.weatherData,
    intelligenceReport: webState.intelligenceReport,
    settings: webState.settings,
  });

  const webEta = webHealth.conversion.weightedEtaPct ?? webHealth.conversion.liveEtaPct;
  assert.ok(recordComparison("3-Health", "inverterEfficiencyPct", webEta, health.inverter?.efficiencyPct ?? null, { tolerance: 0.5 }));
  recordComparison(
    "3-Health",
    "hardwareMonthKwh",
    webState.summaryData?.hardwareMonthKwh ?? null,
    health.registerSync?.hardwareMonthKwh ?? null,
    { tolerance: 0.2 }
  );
  recordComparison(
    "3-Health",
    "cloudBaseMonthKwh",
    webState.summaryData?.generationMonth != null ? +Number(webState.summaryData.generationMonth).toFixed(1) : null,
    health.registerSync?.cloudBaseMonthKwh ?? null,
    { tolerance: 0.2 }
  );
  recordComparison(
    "3-Health",
    "hardwareTotalKwh",
    webState.summaryData?.hardwareTotalKwh ?? null,
    health.registerSync?.hardwareTotalKwh ?? null,
    { tolerance: 0.2 }
  );
  assert.equal(health.sync14Days?.length, 14);
  const mobTodaySync = health.sync14Days[health.sync14Days.length - 1];
  assert.ok(
    recordComparison("3-Health", "sync14Days.todayKwh", +webSnapshot.today.displayKwh.toFixed(1), mobTodaySync?.kwh ?? 0, {
      tolerance: 0.2,
    })
  );
});

test("Tab 4 (Savings & Credits vs Savings) audits INR savings, ROI payback, DISCOM cycle, P&L, and CO2", async () => {
  const savings = await fetchMobile(`/api/app/v2/savings?context=${encodeURIComponent(stationId)}`);

  const payback = simulateMonthlyPaybackHorizon({
    canonicalSnapshot: webSnapshot,
    intelligenceReport: webState.intelligenceReport,
    annualBaseline: webState.weatherData?.annualBaseline,
    weatherData: webState.weatherData,
    tariffOverride: webSnapshot.config.tariffPerKwh,
    systemCostOverride: webSnapshot.config.systemCost,
    subsidyInr: webState.settings?.govtSubsidyInr ?? 0,
    washCostInr: webState.settings?.panelWashCostInr ?? 0,
    tariffEscalationPct: webState.settings?.tariffEscalationPct ?? 0,
  });
  const discom = computeDiscomCycleBreakdown(webSnapshot, webState.intelligenceReport);
  const monthLedger = (webState.intelligenceReport?.dailyLedger || []).filter(
    (d) => String(d.ymd || "").startsWith(webState.istNow.ym) && d.ymd <= webState.istNow.ymd
  );
  const pnl = reconcilePeriodCashPnl(monthLedger, webSnapshot.config.tariffPerKwh, webState.istNow.ymd);

  const hasGap = payback.unloggedSavedInr > 0 || webSnapshot.lifetime.isEtotalAnchored;
  const webRecoveredInr = hasGap ? payback.physicalSavedInr : payback.confirmedSavedInr;
  const webRecoveredPct = hasGap ? payback.physicalPaidOffPct : payback.paidOffPct;

  assert.ok(recordComparison("4-Savings", "todayInr", Math.round(webSnapshot.today.displayKwh * webSnapshot.config.tariffPerKwh), savings.savings.todayInr, { tolerance: 2 }));
  assert.ok(recordComparison("4-Savings", "monthInr", Math.round(webSnapshot.month.physicalTotalKwh * webSnapshot.config.tariffPerKwh), savings.savings.monthInr, { tolerance: 5 }));
  assert.ok(recordComparison("4-Savings", "lifetimeInr", Math.round(webSnapshot.lifetime.physicalTotalKwh * webSnapshot.config.tariffPerKwh), savings.savings.lifetimeInr, { tolerance: 5 }));

  assert.ok(recordComparison("4-Savings", "projectedAnnualInr", Math.round(payback.year1ProjectedInr), savings.savings.projectedAnnualInr, { tolerance: 25 }));
  assert.ok(recordComparison("4-Savings", "recoveredInr", Math.round(webRecoveredInr), savings.payback.recoveredInr, { tolerance: 10 }));
  assert.ok(recordComparison("4-Savings", "recoveredPct", +webRecoveredPct.toFixed(1), savings.payback.recoveredPct, { tolerance: 0.2 }));
  assert.ok(recordComparison("4-Savings", "estimatedYears", payback.breakevenYears ?? null, savings.payback.estimatedYears ?? null, { tolerance: 0.2 }));
  assert.ok(recordComparison("4-Savings", "discomCycle.cycleKwh", +discom.accruedPlusPendingKwh.toFixed(1), savings.discomCycle.cycleKwh, { tolerance: 0.5 }));
  assert.ok(recordComparison("4-Savings", "monthlyPnl.earnedInr", Math.round(pnl.earnedInr), savings.monthlyPnl.earnedInr, { tolerance: 15 }));
  assert.ok(recordComparison("4-Savings", "co2AvoidedKg", Math.round(webSnapshot.environmental.lifetimePhysical.co2KgNum), savings.environmental.co2AvoidedKg, { tolerance: 2 }));
  assert.ok(recordComparison("4-Savings", "treesEquivalent", webSnapshot.environmental.lifetimePhysical.trees, savings.environmental.treesEquivalent, { tolerance: 1 }));
  assert.ok(recordComparison("4-Savings", "coalSavedKg", Math.round(webSnapshot.environmental.lifetimePhysical.coalKgNum), savings.environmental.coalSavedKg, { tolerance: 2 }));
});

test("Tab 5 (Settings vs Mobile Settings) matches system config parameters identically", async () => {
  const mobSettingsRes = await fetchMobile(`/api/app/v2/settings`);
  const ms = mobSettingsRes.settings;
  const ws = webState.settings;

  assert.ok(recordComparison("5-Settings", "dcCapacityKwp", Number(ws.dcCapacityKwp), Number(ms.dcCapacityKwp), { tolerance: 0.01 }));
  assert.ok(recordComparison("5-Settings", "acInverterCapacityKw", Number(ws.acInverterCapacityKw), Number(ms.acInverterCapacityKw), { tolerance: 0.01 }));
  assert.ok(recordComparison("5-Settings", "arrayTiltDeg", Number(ws.arrayTiltDeg), Number(ms.arrayTiltDeg), { tolerance: 0.1 }));
  assert.ok(recordComparison("5-Settings", "arrayAzimuthDeg", Number(ws.arrayAzimuthDeg), Number(ms.arrayAzimuthDeg), { tolerance: 1 }));
  assert.ok(recordComparison("5-Settings", "tariffPerKwh", Number(ws.tariffPerKwh), Number(ms.tariffPerKwh), { tolerance: 0.01 }));
  assert.ok(recordComparison("5-Settings", "systemCost", Number(ws.systemCost), Number(ms.systemCost), { tolerance: 1 }));
  assert.ok(recordComparison("5-Settings", "govtSubsidyInr", Number(ws.govtSubsidyInr), Number(ms.govtSubsidyInr), { tolerance: 1 }));
  assert.ok(recordComparison("5-Settings", "billingCycleDay", Number(ws.billingCycleDay), Number(ms.billingCycleDay), { tolerance: 0 }));
  assert.ok(recordComparison("5-Settings", "washRecommendPct", Number(ws.washRecommendPct), Number(ms.washRecommendPct), { tolerance: 0.1 }));
  assert.ok(recordComparison("5-Settings", "locationName", ws.plantLocation?.name, ms.plantLocation?.name, { kind: "string" }));

  // Verify Settings Edit -> Save -> Readback roundtrip reflects edited saving options immediately
  const editRes = await fetch(`${localBaseUrl}/api/app/v2/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ tariffPerKwh: 8.5, panelWashCostInr: 450, tariffEscalationPct: 3.5 }),
  });
  assert.equal(editRes.status, 200);
  const editedJson = await editRes.json();
  assert.equal(editedJson.settings.tariffPerKwh, 8.5);
  assert.equal(editedJson.settings.panelWashCostInr, 450);
  assert.equal(editedJson.settings.tariffEscalationPct, 3.5);

  const rereadRes = await fetchMobile(`/api/app/v2/settings`);
  assert.equal(rereadRes.settings.tariffPerKwh, 8.5);
  assert.equal(rereadRes.settings.panelWashCostInr, 450);
  assert.equal(rereadRes.settings.tariffEscalationPct, 3.5);

  const updatedSavings = await fetchMobile(`/api/app/v2/savings?context=${encodeURIComponent(stationId)}`);
  assert.equal(updatedSavings.tariffPerKwh, 8.5);
  assert.equal(updatedSavings.payback.panelWashCostInr, 450);
  assert.equal(updatedSavings.payback.tariffEscalationPct, 3.5);
});
