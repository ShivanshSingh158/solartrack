/**
 * Live Website API -> Mobile Client 5-Tab Sync & Drift Comparator
 *
 * Pulls real live Website data from `SOLARTRACK_WEB_URL` (default Render) for the
 * user's real account (`shivpratap123`), runs the exact Mobile client transforms
 * (`solarClient.ts` + screen display formulas across Home, History, Check, Savings,
 * Settings), compares both live Render `/api/app/v1/*` AND updated `/api/app/v2/*`
 * payloads against the Website canonical engine, and prints every remaining difference.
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
const MOBILE_DIR = path.resolve(__dirname, "..");
const ROOT_DIR = path.resolve(MOBILE_DIR, "..");
const REAL_DATA_DIR = path.join(ROOT_DIR, "data");
const WEB_BASE = (process.env.SOLARTRACK_WEB_URL || "https://solartrack-j9wx.onrender.com").replace(/\/+$/, "");
const PREFERRED_USERNAME = (process.env.SOLARTRACK_USERNAME || "shivpratap123").trim().toLowerCase();

const core = require(path.join(ROOT_DIR, "packages", "solar-core", "src", "index.ts"));
const {
  buildCanonicalSolarSnapshot,
  buildSystemHealthReport,
  simulateMonthlyPaybackHorizon,
  computeDiscomCycleBreakdown,
  getIstClockParts,
  shiftYmdDays,
} = core;

let tempDir = null;
let server = null;
let v2LocalBase = "";
let v2Token = "";
let stationId = "";
let username = "";
let remoteV1 = {};
let v2Payloads = {};
let webCanonical = null;
let webPayback = null;
let webDiscom = null;
let webHealth = null;
let webSettings = null;
let webLiveSync = null;

const syncDiffs = [];

function compareMetric(group, metric, webVal, mobileVal, tol = 0.05) {
  const wNum = Number(webVal);
  const mNum = Number(mobileVal);
  let equal = false;
  let delta = "--";

  if (webVal == null && mobileVal == null) {
    equal = true;
    delta = "both null";
  } else if (Number.isFinite(wNum) && Number.isFinite(mNum)) {
    const d = +(mNum - wNum).toFixed(3);
    equal = Math.abs(d) <= tol;
    delta = d === 0 ? "0" : `${d > 0 ? "+" : ""}${d}`;
  } else {
    equal = String(webVal ?? "").trim().toLowerCase() === String(mobileVal ?? "").trim().toLowerCase();
    delta = equal ? "exact" : `${webVal} -> ${mobileVal}`;
  }
  syncDiffs.push({ group, metric, equal, webVal, mobileVal, delta });
  return equal;
}

async function getJson(url, opts = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, { ...opts, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function readJsonSafe(p, fb) {
  try {
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {}
  return fb;
}

// Mirrors mobile/src/screens/CockpitScreen.tsx formatCompactKwh
function mobileFormatCompactKwh(val, exactToday = false) {
  if (!Number.isFinite(val) || val <= 0) return exactToday ? "0.0" : "0";
  if (exactToday) return val < 10 ? val.toFixed(2) : val.toFixed(1);
  if (val >= 100) return String(Math.round(val));
  return val.toFixed(1);
}

// Mirrors mobile/src/api/solarClient.ts v2 post-processing for Overview & Savings
function applySolarClientOverviewTransforms(payload) {
  const clone = JSON.parse(JSON.stringify(payload));
  if (
    clone.meta?.dataState === "ESTIMATED" &&
    !clone.systemStatus?.isNight &&
    clone.liveDial &&
    clone.liveDial.currentPowerKw <= 0.01 &&
    clone.liveDial.expectedPowerNowKw > 0.01
  ) {
    clone.liveDial.currentPowerKw = clone.liveDial.expectedPowerNowKw;
  }
  if (clone.energy) {
    const tr = Number(clone.energy.tariffPerKwh) || 7.35;
    clone.energy.todaySavingsInr = Math.round((Number(clone.energy.todayKwh) || 0) * tr);
    clone.energy.monthSavingsInr = Math.round((Number(clone.energy.monthKwh) || 0) * tr);
    clone.energy.lifetimeSavingsInr = Math.round((Number(clone.energy.lifetimeKwh) || 0) * tr);
  }
  return clone;
}

function applySolarClientSavingsTransforms(savingsPayload, overviewPayload) {
  const clone = JSON.parse(JSON.stringify(savingsPayload));
  if (overviewPayload?.energy) {
    const tr = Number(clone.tariffPerKwh || overviewPayload.energy.tariffPerKwh) || 7.35;
    const mInr = Math.round((Number(overviewPayload.energy.monthKwh) || 0) * tr);
    const lInr = Math.round((Number(overviewPayload.energy.lifetimeKwh) || 0) * tr);
    clone.savings.todayInr = Math.round((Number(overviewPayload.energy.todayKwh) || 0) * tr);
    if (overviewPayload.energy.monthKwh > 0) clone.savings.monthInr = mInr;
    if (overviewPayload.energy.lifetimeKwh > 0) {
      clone.savings.lifetimeInr = lInr;
      if (clone.payback) {
        const netInv = Math.max(1000, Number(clone.payback.netInvestmentInr) || 185000);
        clone.payback.recoveredInr = lInr;
        clone.payback.remainingInr = Math.max(0, netInv - lInr);
        clone.payback.recoveredPct = parseFloat(Math.min(100, (lInr / netInv) * 100).toFixed(1));
      }
    }
  }
  return clone;
}

before(async () => {
  const [accRes, setRes] = await Promise.all([
    getJson(`${WEB_BASE}/api/accounts/list`),
    getJson(`${WEB_BASE}/api/settings`),
  ]);

  const localAccs = readJsonSafe(path.join(REAL_DATA_DIR, "secrets", "accounts.json"), []);
  const remoteAcc =
    (accRes?.accounts || []).find((a) => String(a?.username || "").trim().toLowerCase() === PREFERRED_USERNAME) ||
    accRes?.accounts?.[0] ||
    null;
  const localAcc = localAccs.find((a) => String(a?.username || "").trim().toLowerCase() === PREFERRED_USERNAME) || null;

  const activeAccount = {
    id: localAcc?.id || remoteAcc?.id || "acc-live",
    username: remoteAcc?.username || localAcc?.username || "shivpratap123",
    token: localAcc?.token || "offline-test-token",
    plants: remoteAcc?.plants?.length ? remoteAcc.plants : localAcc?.plants || [],
  };

  username = activeAccount.username;
  stationId = activeAccount.plants?.[0]?.stationID || "1e2b2018-5a70-43e9-96a3-f4da846ea954";
  webSettings = setRes?.settings || readJsonSafe(path.join(REAL_DATA_DIR, "config", "settings.json"), {});

  const ist = getIstClockParts();
  const [liveSync, intelRes, wxRes, realAllRes, rOv1, rHist1, rHealth1, rSav1] = await Promise.all([
    getJson(`${WEB_BASE}/api/live/sync?stationID=${encodeURIComponent(stationId)}`),
    getJson(`${WEB_BASE}/api/solar-intelligence?stationID=${encodeURIComponent(stationId)}`),
    getJson(`${WEB_BASE}/api/weather/solar`),
    getJson(`${WEB_BASE}/api/device/real-all?stationID=${encodeURIComponent(stationId)}`),
    getJson(`${WEB_BASE}/api/app/v1/overview?stationId=${encodeURIComponent(stationId)}`),
    getJson(`${WEB_BASE}/api/app/v1/history?stationId=${encodeURIComponent(stationId)}`),
    getJson(`${WEB_BASE}/api/app/v1/health?stationId=${encodeURIComponent(stationId)}`),
    getJson(`${WEB_BASE}/api/app/v1/savings?stationId=${encodeURIComponent(stationId)}`),
  ]);

  webLiveSync = liveSync;
  remoteV1 = { overview: rOv1, history: rHist1, health: rHealth1, savings: rSav1 };

  const histCache = readJsonSafe(path.join(REAL_DATA_DIR, "cache", "history_cache.json"), {});
  const rawCache = readJsonSafe(path.join(REAL_DATA_DIR, "cache", "day_raw_cache.json"), {});
  const wxHist = readJsonSafe(path.join(REAL_DATA_DIR, "cache", "weather_history_cache.json"), {});

  const prevM = ist.month === 1 ? 12 : ist.month - 1;
  const prevY = ist.month === 1 ? ist.year - 1 : ist.year;
  const summaryData = liveSync?.waaree?.summary || { capacity: "3.00" };
  const flowData = liveSync?.waaree?.flow || null;
  const monthDays = liveSync?.waaree?.monthlyDays || histCache[`${stationId}_month_days_${ist.year}_${ist.month}`] || [];
  const prevMonthDays = liveSync?.waaree?.prevMonthDays || histCache[`${stationId}_month_days_${prevY}_${prevM}`] || [];
  const yearMonths = liveSync?.waaree?.yearMonths || histCache[`${stationId}_year_months_${ist.year}`] || [];
  const todayRaw = liveSync?.waaree?.todayRaw || rawCache[`${stationId}_${ist.ymd}`] || [];
  const yesterdayRaw = liveSync?.waaree?.yesterdayRaw || rawCache[`${stationId}_${shiftYmdDays(ist.ymd, -1)}`] || [];
  const weatherData = wxRes?.available ? wxRes : liveSync?.weather || null;
  const intelligenceReport = intelRes?.report || liveSync?.intelligenceReport || null;
  const realElectrical =
    realAllRes?.errno === 0 && realAllRes.result
      ? realAllRes.result
      : liveSync?.waaree?.realElectrical || liveSync?.realElectrical || null;

  const snapNow = new Date(
    Date.UTC(ist.year, ist.month - 1, ist.day, ist.hours, ist.minutes, ist.seconds) - 330 * 60_000
  );
  webCanonical = buildCanonicalSolarSnapshot({
    now: snapNow,
    settings: webSettings,
    summaryData,
    flowData,
    monthDays,
    prevMonthDays,
    todayRaw,
    yesterdayRaw,
    lastSyncedDay: liveSync?.waaree?.lastSyncedDay || null,
    weatherData,
    intelligenceReport,
    realElectrical,
    alarms: liveSync?.waaree?.alarms || null,
    commissioningYmd: activeAccount.plants?.[0]?.createdDate?.slice(0, 10) || "2026-10-28",
  });

  webHealth = buildSystemHealthReport({
    canonicalSnapshot: webCanonical,
    todayRaw,
    yesterdayRaw,
    lastSyncedRaw: liveSync?.waaree?.lastSyncedDay?.raw || null,
    liveFlow: flowData,
    weatherData,
    intelligenceReport,
    settings: webSettings,
  });

  webPayback = simulateMonthlyPaybackHorizon({
    canonicalSnapshot: webCanonical,
    intelligenceReport,
    annualBaseline: weatherData?.annualBaseline,
    weatherData,
    tariffOverride: webCanonical.config.tariffPerKwh,
    systemCostOverride: webCanonical.config.systemCost,
    subsidyInr: webSettings?.govtSubsidyInr ?? 0,
    washCostInr: webSettings?.panelWashCostInr ?? 0,
    tariffEscalationPct: webSettings?.tariffEscalationPct ?? 0,
  });

  webDiscom = computeDiscomCycleBreakdown(webCanonical, intelligenceReport);

  // Boot isolated local v2 server seeded with exact live Website snapshot
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "solartrack-mob-sync-"));
  fs.mkdirSync(path.join(tempDir, "config"), { recursive: true });
  fs.mkdirSync(path.join(tempDir, "secrets"), { recursive: true });
  fs.mkdirSync(path.join(tempDir, "cache"), { recursive: true });

  fs.writeFileSync(path.join(tempDir, "config", "settings.json"), JSON.stringify(webSettings, null, 2));
  fs.writeFileSync(path.join(tempDir, "secrets", "accounts.json"), JSON.stringify([activeAccount], null, 2));
  fs.writeFileSync(
    path.join(tempDir, "cache", "history_cache.json"),
    JSON.stringify(
      {
        ...histCache,
        [`${stationId}_month_days_${ist.year}_${ist.month}`]: monthDays,
        [`${stationId}_month_days_${prevY}_${prevM}`]: prevMonthDays,
        [`${stationId}_year_months_${ist.year}`]: yearMonths,
      },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(tempDir, "cache", "day_raw_cache.json"),
    JSON.stringify({ ...rawCache, [`${stationId}_${ist.ymd}`]: todayRaw, [`${stationId}_${shiftYmdDays(ist.ymd, -1)}`]: yesterdayRaw }, null, 2)
  );
  fs.writeFileSync(path.join(tempDir, "cache", "weather_history_cache.json"), JSON.stringify(wxHist, null, 2));

  process.env.SOLAR_DATA_DIR = tempDir;

  const memCaches = require(path.join(ROOT_DIR, "apps", "server", "src", "storage", "memoryCaches.js"));
  memCaches.stationSyncState.set(stationId, {
    lastSnapshot: liveSync
      ? {
          ...liveSync,
          syncedAtIso: new Date().toISOString(),
          weather: weatherData,
          intelligenceReport,
          realElectrical,
          waaree: { ...liveSync.waaree, summary: summaryData, flow: flowData, monthlyDays: monthDays, prevMonthDays, yearMonths, todayRaw, yesterdayRaw, realElectrical },
        }
      : {
          errno: 0,
          stationId,
          syncedAtIso: new Date().toISOString(),
          weather: weatherData,
          intelligenceReport,
          realElectrical,
          waaree: { summary: summaryData, flow: flowData, monthlyDays: monthDays, prevMonthDays, yearMonths, todayRaw, yesterdayRaw, realElectrical },
        },
    lastSyncedAtIso: new Date().toISOString(),
  });
  if (flowData) memCaches.setCachedFlow(stationId, flowData);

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
      return { status: 200, data: { errno: 0, result: { records: liveSync?.waaree?.alarms?.alarms || [] } } };
    }
    return { status: 200, data: { errno: 0, result: [] } };
  };

  const { createOrUpdateProfileForLogin } = require(path.join(ROOT_DIR, "apps", "server", "src", "auth", "appProfileStore.js"));
  const { createSession } = require(path.join(ROOT_DIR, "apps", "server", "src", "auth", "sessionStore.js"));
  const { profile } = createOrUpdateProfileForLogin({ account: activeAccount, username, password: "", rememberMe: false });
  v2Token = createSession({ profileId: profile.profileId, username, stationId, deviceLabel: "Mobile-Client-Sync-Test" });

  const { createAppServer } = require(path.join(ROOT_DIR, "apps", "server", "src", "app.js"));
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  v2LocalBase = `http://127.0.0.1:${addr.port}`;

  const authHeaders = { Authorization: `Bearer ${v2Token}` };
  const [ov2, hist2, health2, sav2, set2] = await Promise.all([
    getJson(`${v2LocalBase}/api/app/v2/overview?context=${encodeURIComponent(stationId)}`, { headers: authHeaders }),
    getJson(`${v2LocalBase}/api/app/v2/history?context=${encodeURIComponent(stationId)}&mode=day&date=${ist.ymd}`, { headers: authHeaders }),
    getJson(`${v2LocalBase}/api/app/v2/health?stationId=${encodeURIComponent(stationId)}`, { headers: authHeaders }),
    getJson(`${v2LocalBase}/api/app/v2/savings?context=${encodeURIComponent(stationId)}`, { headers: authHeaders }),
    getJson(`${v2LocalBase}/api/app/v2/settings`, { headers: authHeaders }),
  ]);

  const ovClient = applySolarClientOverviewTransforms(ov2);
  const savClient = applySolarClientSavingsTransforms(sav2, ovClient);
  v2Payloads = { overview: ovClient, history: hist2, health: health2, savings: savClient, settings: set2?.settings };
});

after(async () => {
  const diffs = syncDiffs.filter((d) => !d.equal);
  console.log(`\n==================== MOBILE CLIENT SYNC AUDIT (Account: ${username}) ====================`);
  console.log(`Live Website Sync: ${webLiveSync ? "ONLINE (" + WEB_BASE + ")" : "OFFLINE CACHE"} | Checks: ${syncDiffs.length} | Diffs: ${diffs.length}`);
  for (const d of syncDiffs) {
    console.log(`  [${d.equal ? "OK  " : "DIFF"}] (${d.group}) ${d.metric}: Web=${d.webVal} vs Mobile=${d.mobileVal} [${d.delta}]`);
  }
  console.log("======================================================================================\n");

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  delete process.env.SOLAR_DATA_DIR;
});

test("Mobile client v2 transforms keep Home, History, Savings, and Settings aligned with Website", () => {
  // Tab 1: Home / Overview screen values
  assert.ok(compareMetric("Tab1-MobileV2", "Home Display kW", webCanonical.hero.displayedKw.toFixed(2), v2Payloads.overview.liveDial.currentPowerKw.toFixed(2), 0.1));
  assert.ok(compareMetric("Tab1-MobileV2", "Home Expected kW", webCanonical.hero.isNight ? 0 : webCanonical.today.expectedKwNow.toFixed(2), v2Payloads.overview.liveDial.expectedPowerNowKw.toFixed(2), 0.05));
  assert.ok(compareMetric("Tab1-MobileV2", "Home Today kWh (formatted)", mobileFormatCompactKwh(webCanonical.today.displayKwh, true), mobileFormatCompactKwh(v2Payloads.overview.energy.todayKwh, true)));
  assert.ok(compareMetric("Tab1-MobileV2", "Home Month kWh (formatted)", mobileFormatCompactKwh(webCanonical.month.physicalTotalKwh), mobileFormatCompactKwh(v2Payloads.overview.energy.monthKwh)));
  assert.ok(compareMetric("Tab1-MobileV2", "Home Lifetime kWh (formatted)", mobileFormatCompactKwh(webCanonical.lifetime.physicalTotalKwh), mobileFormatCompactKwh(v2Payloads.overview.energy.lifetimeKwh)));

  // Tab 2: History screen Day metrics
  assert.ok(compareMetric("Tab2-MobileV2", "History Today kWh", webCanonical.today.displayKwh.toFixed(1), v2Payloads.history.daySummary.actualKwh.toFixed(1), 0.1));
  assert.ok(compareMetric("Tab2-MobileV2", "History Expected Day kWh", webCanonical.todayPhysics.model.targetDailyModelKwh.toFixed(1), v2Payloads.history.daySummary.expectedKwh.toFixed(1), 0.1));
  assert.ok(compareMetric("Tab2-MobileV2", "History Expected So Far kWh", webCanonical.today.expectedSoFarKwh.toFixed(2), v2Payloads.history.daySummary.expectedSoFarKwh.toFixed(2), 0.1));

  // Tab 3: Check / Health
  const webEta = webHealth.conversion.weightedEtaPct ?? webHealth.conversion.liveEtaPct;
  compareMetric("Tab3-MobileV2", "Check Efficiency %", webEta, v2Payloads.health.inverter?.efficiencyPct ?? null, 0.5);
  compareMetric("Tab3-MobileV2", "Check 14-day Today kWh", webCanonical.today.displayKwh.toFixed(1), v2Payloads.health.sync14Days?.[13]?.kwh?.toFixed?.(1) ?? 0, 0.2);

  // Tab 4: Savings screen
  compareMetric("Tab4-MobileV2", "Savings Today INR", Math.round(webCanonical.today.displayKwh * webCanonical.config.tariffPerKwh), v2Payloads.savings.savings.todayInr, 2);
  compareMetric("Tab4-MobileV2", "Savings Lifetime INR", Math.round(webCanonical.lifetime.physicalTotalKwh * webCanonical.config.tariffPerKwh), v2Payloads.savings.savings.lifetimeInr, 5);
  compareMetric("Tab4-MobileV2", "Savings Annual Projected INR", Math.round(webPayback.year1ProjectedInr), v2Payloads.savings.savings.projectedAnnualInr, 50);
  compareMetric("Tab4-MobileV2", "Savings DISCOM Cycle kWh", webDiscom.accruedPlusPendingKwh.toFixed(1), v2Payloads.savings.discomCycle.cycleKwh.toFixed(1), 0.5);

  // Tab 5: Settings screen
  assert.ok(compareMetric("Tab5-MobileV2", "Settings DC Capacity", webSettings.dcCapacityKwp, v2Payloads.settings.dcCapacityKwp, 0.01));
  assert.ok(compareMetric("Tab5-MobileV2", "Settings Tariff INR", webSettings.tariffPerKwh, v2Payloads.settings.tariffPerKwh, 0.01));
});

test("Audit live Render /api/app/v1/* endpoints AND local canonical /api/app/v1/* parity vs Website", async () => {
  const [lv1Ov, lv1Hist, lv1Health, lv1Sav] = await Promise.all([
    getJson(`${v2LocalBase}/api/app/v1/overview?stationId=${encodeURIComponent(stationId)}`),
    getJson(`${v2LocalBase}/api/app/v1/history?stationId=${encodeURIComponent(stationId)}`),
    getJson(`${v2LocalBase}/api/app/v1/health?stationId=${encodeURIComponent(stationId)}`),
    getJson(`${v2LocalBase}/api/app/v1/savings?stationId=${encodeURIComponent(stationId)}`),
  ]);

  assert.ok(compareMetric("Local-v1-Synced", "Overview capacityKwp", webCanonical.config.dcCapacityKwp, lv1Ov?.meta?.capacityKwp, 0.01));
  assert.ok(compareMetric("Local-v1-Synced", "Overview todayKwh", webCanonical.today.displayKwh, lv1Ov?.todayEnergy?.todayKwh, 0.05));
  assert.ok(compareMetric("Local-v1-Synced", "Overview powerLossPct", +webCanonical.soiling.surfaceLossPct.toFixed(1), lv1Ov?.panelHygiene?.powerLossPct, 0.05));
  assert.ok(compareMetric("Local-v1-Synced", "History todayKwh", webCanonical.today.displayKwh.toFixed(1), lv1Hist?.todayKwh?.toFixed?.(1) ?? lv1Hist?.todayKwh, 0.1));
  assert.ok(compareMetric("Local-v1-Synced", "Health efficiencyPct", webHealth.conversion.weightedEtaPct ?? webHealth.conversion.liveEtaPct, lv1Health?.inverter?.efficiencyPct, 0.1));
  assert.ok(compareMetric("Local-v1-Synced", "Savings todayInr", Math.round(webCanonical.today.displayKwh * webCanonical.config.tariffPerKwh), lv1Sav?.savings?.todayInr, 1));
  assert.ok(compareMetric("Local-v1-Synced", "Savings annualProjectedInr", Math.round(webPayback.year1ProjectedInr), lv1Sav?.savings?.projectedAnnualInr, 10));
  assert.ok(compareMetric("Local-v1-Synced", "Savings treesEquivalent", webCanonical.environmental.lifetimePhysical.trees, lv1Sav?.environmental?.treesEquivalent, 0));

  if (!remoteV1.overview) {
    console.log("  [SKIP] Render live v1 endpoints unreachable in current environment.");
    return;
  }
  compareMetric("Live-Render-v1", "Overview capacityKwp", webCanonical.config.dcCapacityKwp, remoteV1.overview.meta?.capacityKwp, 0.05);
  compareMetric("Live-Render-v1", "Overview liveKw", webCanonical.hero.displayedKw, remoteV1.overview.liveDial?.currentPowerKw, 0.1);
  compareMetric("Live-Render-v1", "Overview todayKwh", webCanonical.today.displayKwh, remoteV1.overview.todayEnergy?.todayKwh, 0.1);
  if (remoteV1.savings) {
    compareMetric("Live-Render-v1", "Savings todayInr", Math.round(webCanonical.today.displayKwh * webCanonical.config.tariffPerKwh), remoteV1.savings.todayInr ?? remoteV1.savings.savings?.todayInr, 5);
  }
});
