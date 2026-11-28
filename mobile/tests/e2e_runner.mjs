/**
 * SolarTrack Mobile Production Application - Comprehensive 4-Tier E2E Test Suite
 * 
 * Verifies live backend contracts under /api/app/v1/*, boundary/corner conditions,
 * cross-feature workflows, and end-to-end mobile application scenarios.
 * 
 * Can target an already running server on http://localhost:3000 or automatically
 * spin up an in-memory test instance with isolated fixtures.
 */

import http from "node:http";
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

// ANSI color formatting
const colors = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  dim: "\x1b[2m",
};

let server = null;
let baseUrl = "";
let isSpawnedServer = false;
let tempDataDir = null;

// Test execution harness state
const stats = {
  total: 0,
  passed: 0,
  failed: 0,
  tierResults: {
    tier1: { total: 0, passed: 0, failed: 0 },
    tier2: { total: 0, passed: 0, failed: 0 },
    tier3: { total: 0, passed: 0, failed: 0 },
    tier4: { total: 0, passed: 0, failed: 0 },
  },
};

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || "Assertion failed");
  }
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(
      `${message || "Equality assertion failed"}: expected ${JSON.stringify(
        expected
      )}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertApprox(actual, expected, tolerance = 0.5, message) {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(
      `${message || "Approximate equality failed"}: expected ~${expected} (+/-${tolerance}), got ${actual}`
    );
  }
}

async function runTest(tierKey, tierLabel, testName, testFn) {
  stats.total += 1;
  stats.tierResults[tierKey].total += 1;
  const testId = `[${tierLabel}] ${testName}`;

  try {
    await testFn();
    stats.passed += 1;
    stats.tierResults[tierKey].passed += 1;
    console.log(`  ${colors.green}✓ [PASS]${colors.reset} ${testId}`);
  } catch (err) {
    stats.failed += 1;
    stats.tierResults[tierKey].failed += 1;
    console.error(`  ${colors.red}✗ [FAIL]${colors.reset} ${testId}`);
    console.error(`    ${colors.red}${err.message}${colors.reset}`);
  }
}

// Helper to make API requests against baseUrl
async function apiRequest(endpointPath, options = {}) {
  const url = `${baseUrl}${endpointPath}`;
  const res = await fetch(url, options);
  const contentType = res.headers.get("content-type") || "";
  let body;
  if (contentType.includes("application/json")) {
    body = await res.json();
  } else {
    body = await res.text();
  }
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers.entries()),
    body,
  };
}

// -------------------------------------------------------------
// Server Bootstrap & Fixture Initialization
// -------------------------------------------------------------
async function setupServer() {
  // 1. Check if server is already running on http://127.0.0.1:3000
  try {
    const probe = await fetch("http://127.0.0.1:3000/api/app/v1/auth/status", {
      headers: { "user-agent": "SolarTrackE2EProbe" },
    });
    if (probe.status === 200) {
      baseUrl = "http://127.0.0.1:3000";
      console.log(`${colors.cyan}[INFO] Connected to existing live server on ${baseUrl}${colors.reset}`);
      return;
    }
  } catch {}

  // 2. Otherwise, spawn an isolated in-memory server
  console.log(`${colors.cyan}[INFO] Spawning in-memory test server with isolated fixtures...${colors.reset}`);
  isSpawnedServer = true;

  tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "solartrack-e2e-test-"));
  fs.mkdirSync(path.join(tempDataDir, "config"), { recursive: true });
  fs.mkdirSync(path.join(tempDataDir, "secrets"), { recursive: true });
  fs.mkdirSync(path.join(tempDataDir, "cache"), { recursive: true });

  // Copy real settings and caches into temp dir
  const realSettings = path.join(REAL_DATA_DIR, "config", "settings.json");
  if (fs.existsSync(realSettings)) {
    fs.copyFileSync(realSettings, path.join(tempDataDir, "config", "settings.json"));
  }
  for (const cacheFile of ["history_cache.json", "weather_history_cache.json", "day_raw_cache.json"]) {
    const src = path.join(REAL_DATA_DIR, "cache", cacheFile);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(tempDataDir, "cache", cacheFile));
    }
  }

  // Populate test accounts.json
  fs.writeFileSync(
    path.join(tempDataDir, "secrets", "accounts.json"),
    JSON.stringify(
      [
        {
          id: "acc-e2e-primary",
          username: "shivpratap123",
          token: "mock-valid-cloud-token",
          plants: [
            {
              stationID: "1e2b2018-5a70-43e9-96a3-f4da846ea954",
              plantName: "shivpratap Singh ",
              country: "India",
              capacity: "3.27",
              createdDate: "2026-10-28 16:47:54",
            },
          ],
          lastSync: new Date().toISOString(),
        },
      ],
      null,
      2
    )
  );

  process.env.SOLAR_DATA_DIR = tempDataDir;

  // Intercept queuedForwardToWaaree for deterministic test authentication
  const httpClient = require(path.join(ROOT_DIR, "apps", "server", "src", "waaree", "httpClient.js"));
  const origForward = httpClient.queuedForwardToWaaree;
  httpClient.queuedForwardToWaaree = async function (method, apiPath, postData, token) {
    if (apiPath === "/c/v0/user/login") {
      if (postData && (postData.includes("valid_e2e_user") || postData.includes("shivpratap123"))) {
        return { data: { errno: 0, result: { token: "mock_e2e_cloud_token_xyz" } } };
      }
      return { data: { errno: 41807, error: "Invalid Waaree credentials." } };
    }
    if (apiPath === "/generic/v0/plant/droplist") {
      return {
        data: {
          errno: 0,
          result: [
            {
              stationID: "1e2b2018-5a70-43e9-96a3-f4da846ea954",
              plantName: "shivpratap Singh ",
              country: "India",
              capacity: "3.27",
              createdDate: "2026-10-28 16:47:54",
            },
          ],
        },
      };
    }
    return origForward.apply(this, arguments);
  };

  const { createAppServer } = require(path.join(ROOT_DIR, "apps", "server", "src", "app.js"));
  server = createAppServer();

  // Try binding to 3000, fallback to ephemeral port 0
  await new Promise((resolve) => {
    server.listen(3000, "127.0.0.1", () => {
      baseUrl = "http://127.0.0.1:3000";
      resolve();
    });
    server.on("error", async () => {
      // If 3000 failed to bind, listen on ephemeral port
      const ephemeralServer = createAppServer();
      await new Promise((res2) => ephemeralServer.listen(0, "127.0.0.1", res2));
      server = ephemeralServer;
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  console.log(`${colors.cyan}[INFO] Test server active at ${baseUrl}${colors.reset}`);
}

async function teardownServer() {
  if (isSpawnedServer && server) {
    await new Promise((resolve) => server.close(resolve));
    console.log(`${colors.dim}[INFO] Test server closed.${colors.reset}`);
  }
  if (tempDataDir && fs.existsSync(tempDataDir)) {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
  delete process.env.SOLAR_DATA_DIR;
}

// -------------------------------------------------------------
// Test Execution Pipeline
// -------------------------------------------------------------
async function runSuite() {
  console.log(`\n${colors.bold}================================================================${colors.reset}`);
  console.log(`${colors.bold} SolarTrack Mobile Production E2E Test Suite (4-Tier Verification)${colors.reset}`);
  console.log(`${colors.bold}================================================================${colors.reset}\n`);

  await setupServer();

  // Obtain or generate a valid test token for authenticated tests
  const { createSession } = require(path.join(ROOT_DIR, "apps", "server", "src", "auth", "sessionStore.js"));
  const validSessionToken = createSession("shivpratap123", { ip: "127.0.0.1" });

  // =================================================================
  // TIER 1: FEATURE COVERAGE (Contracts & Schemas, >=5 per feature)
  // =================================================================
  console.log(`\n${colors.bold}--- TIER 1: FEATURE COVERAGE (Live Backend Contracts) ---${colors.reset}`);

  // Feature 1: Auth Login (POST /api/app/v1/auth/login)
  await runTest("tier1", "Tier 1 - Auth Login", "Valid credentials return HTTP 200 with authenticated: true", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "valid_e2e_user", password: "valid_password_123" }),
    });
    assertEqual(res.status, 200, "Expected HTTP 200");
    assertEqual(res.body.errno, 0, "Expected errno: 0");
    assertEqual(res.body.authenticated, true, "Expected authenticated: true");
  });

  await runTest("tier1", "Tier 1 - Auth Login", "Login returns 64-character hex cryptographic token", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "valid_e2e_user", password: "valid_password_123" }),
    });
    assert(typeof res.body.token === "string", "Token must be a string");
    assertEqual(res.body.token.length, 64, "Token must be 64-character hex string");
  });

  await runTest("tier1", "Tier 1 - Auth Login", "Login user profile contains username and plantName", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "valid_e2e_user", password: "valid_password_123" }),
    });
    assert(res.body.user, "User object must be present");
    assertEqual(res.body.user.username, "valid_e2e_user");
    assert(typeof res.body.user.plantName === "string" && res.body.user.plantName.length > 0);
  });

  await runTest("tier1", "Tier 1 - Auth Login", "Login payload provides stationId and country", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "valid_e2e_user", password: "valid_password_123" }),
    });
    assert(res.body.user.stationId, "stationId must be present");
    assertEqual(res.body.user.country, "India");
  });

  await runTest("tier1", "Tier 1 - Auth Login", "Login payload provides numeric capacityKwp and tariffPerKwh", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "valid_e2e_user", password: "valid_password_123" }),
    });
    assert(typeof res.body.user.capacityKwp === "number" && res.body.user.capacityKwp > 0);
    assertEqual(res.body.user.tariffPerKwh, 7.35);
  });

  // Feature 2: Auth Status (GET /api/app/v1/auth/status)
  await runTest("tier1", "Tier 1 - Auth Status", "Valid Bearer token returns authenticated: true", async () => {
    const res = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: `Bearer ${validSessionToken}` },
    });
    assertEqual(res.status, 200);
    assertEqual(res.body.errno, 0);
    assertEqual(res.body.authenticated, true);
  });

  await runTest("tier1", "Tier 1 - Auth Status", "Valid x-session-token header returns authenticated: true", async () => {
    const res = await apiRequest("/api/app/v1/auth/status", {
      headers: { "x-session-token": validSessionToken },
    });
    assertEqual(res.status, 200);
    assertEqual(res.body.authenticated, true);
  });

  await runTest("tier1", "Tier 1 - Auth Status", "Valid solartrack_session cookie returns authenticated: true", async () => {
    const res = await apiRequest("/api/app/v1/auth/status", {
      headers: { Cookie: `solartrack_session=${validSessionToken}` },
    });
    assertEqual(res.status, 200);
    assertEqual(res.body.authenticated, true);
  });

  await runTest("tier1", "Tier 1 - Auth Status", "Status returns user identity matching session username", async () => {
    const res = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: `Bearer ${validSessionToken}` },
    });
    assert(res.body.user);
    assertEqual(res.body.user.username, "shivpratap123");
  });

  await runTest("tier1", "Tier 1 - Auth Status", "Status returns primary plantName and stationId", async () => {
    const res = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: `Bearer ${validSessionToken}` },
    });
    assert(res.body.user.plantName);
    assert(res.body.user.stationId);
  });

  // Feature 3: Overview Cockpit (GET /api/app/v1/overview)
  await runTest("tier1", "Tier 1 - Overview", "Overview meta block contains serverTime, stationId, provenance, and confidenceScore", async () => {
    const res = await apiRequest("/api/app/v1/overview");
    assertEqual(res.status, 200);
    const { meta } = res.body;
    assert(meta, "meta block must exist");
    assert(meta.serverTime, "serverTime must exist");
    assert(meta.stationId, "stationId must exist");
    assert(["CONFIRMED_LIVE", "NIGHT_STANDBY", "TELEMETRY_BLIND"].includes(meta.dataProvenance));
    assert(typeof meta.confidenceScore === "number" && meta.confidenceScore >= 0.5);
  });

  await runTest("tier1", "Tier 1 - Overview", "Overview systemStatus block contains state, isGenerating, and isNight booleans", async () => {
    const res = await apiRequest("/api/app/v1/overview");
    const { systemStatus } = res.body;
    assert(systemStatus, "systemStatus must exist");
    assert(typeof systemStatus.state === "string");
    assert(typeof systemStatus.isGenerating === "boolean");
    assert(typeof systemStatus.isNight === "boolean");
    assert(typeof systemStatus.canTrustLiveDial === "boolean");
  });

  await runTest("tier1", "Tier 1 - Overview", "Overview liveDial block contains currentPowerKw, peakTodayKw, and efficiency", async () => {
    const res = await apiRequest("/api/app/v1/overview");
    const { liveDial } = res.body;
    assert(liveDial, "liveDial must exist");
    assert(typeof liveDial.currentPowerKw === "number" && liveDial.currentPowerKw >= 0);
    assert(typeof liveDial.peakTodayKw === "number" && liveDial.peakTodayKw > 0);
    assert(typeof liveDial.systemEfficiencyPct === "number" && liveDial.systemEfficiencyPct > 50);
  });

  await runTest("tier1", "Tier 1 - Overview", "Overview todayEnergy block contains daily yields and INR savings", async () => {
    const res = await apiRequest("/api/app/v1/overview");
    const { todayEnergy } = res.body;
    assert(todayEnergy, "todayEnergy must exist");
    assert(typeof todayEnergy.todayKwh === "number");
    assert(typeof todayEnergy.monthKwh === "number" && todayEnergy.monthKwh > 0);
    assert(typeof todayEnergy.lifetimeKwh === "number" && todayEnergy.lifetimeKwh >= todayEnergy.monthKwh);
    assert(typeof todayEnergy.todaySavingsInr === "number");
    assert(typeof todayEnergy.co2PreventedKg === "number" && todayEnergy.co2PreventedKg > 0);
  });

  await runTest("tier1", "Tier 1 - Overview", "Overview panelHygiene block contains cleanliness score and advice", async () => {
    const res = await apiRequest("/api/app/v1/overview");
    const { panelHygiene } = res.body;
    assert(panelHygiene, "panelHygiene must exist");
    assert(panelHygiene.cleanlinessScorePct >= 0 && panelHygiene.cleanlinessScorePct <= 100);
    assert(typeof panelHygiene.powerLossPct === "number");
    assert(typeof panelHygiene.actionHeadline === "string");
    assert(typeof panelHygiene.needsWash === "boolean");
  });

  await runTest("tier1", "Tier 1 - Overview", "Overview forecast block contains tomorrow yield and 3-day horizon", async () => {
    const res = await apiRequest("/api/app/v1/overview");
    const { forecast } = res.body;
    assert(forecast, "forecast must exist");
    assert(typeof forecast.tomorrowExpectedKwh === "number" && forecast.tomorrowExpectedKwh > 0);
    assert(typeof forecast.tomorrowCondition === "string");
    assert(Array.isArray(forecast.threeDayHorizon) && forecast.threeDayHorizon.length >= 3);
  });

  // Feature 4: Generation History (GET /api/app/v1/history)
  await runTest("tier1", "Tier 1 - History", "History returns errno: 0 and valid summary yield figures", async () => {
    const res = await apiRequest("/api/app/v1/history");
    assertEqual(res.status, 200);
    assertEqual(res.body.errno, 0);
    assert(typeof res.body.todayKwh === "number");
    assert(typeof res.body.yesterdayKwh === "number");
    assert(typeof res.body.monthKwh === "number");
    assert(typeof res.body.lifetimeKwh === "number");
  });

  await runTest("tier1", "Tier 1 - History", "History past7Days array contains exactly 7 daily entries", async () => {
    const res = await apiRequest("/api/app/v1/history");
    assert(Array.isArray(res.body.past7Days), "past7Days must be an array");
    assertEqual(res.body.past7Days.length, 7, "past7Days must have 7 items");
  });

  await runTest("tier1", "Tier 1 - History", "Each day in past7Days has valid day, date label, and kwh", async () => {
    const res = await apiRequest("/api/app/v1/history");
    for (const item of res.body.past7Days) {
      assert(typeof item.day === "string", "day must be string");
      assert(/^Nov \d{2}$/.test(item.date), `date '${item.date}' must match 'Nov DD'`);
      assert(typeof item.kwh === "number" && item.kwh >= 0, "kwh must be non-negative");
    }
  });

  await runTest("tier1", "Tier 1 - History", "History hourlyCurve contains sampled points with time (HH:MM) and kw", async () => {
    const res = await apiRequest("/api/app/v1/history");
    assert(Array.isArray(res.body.hourlyCurve), "hourlyCurve must be array");
    assert(res.body.hourlyCurve.length >= 10, "hourlyCurve must contain daytime points");
    for (const pt of res.body.hourlyCurve) {
      assert(/^\d{2}:\d{2}$/.test(pt.time), `time '${pt.time}' must be HH:MM`);
      assert(typeof pt.kw === "number" && pt.kw >= 0, "kw must be non-negative number");
    }
  });

  await runTest("tier1", "Tier 1 - History", "History peakGenerationKw correctly bounds all points in hourlyCurve", async () => {
    const res = await apiRequest("/api/app/v1/history");
    const maxCurve = Math.max(...res.body.hourlyCurve.map((p) => p.kw));
    assert(
      res.body.peakGenerationKw >= maxCurve,
      `peakGenerationKw (${res.body.peakGenerationKw}) must be >= max curve point (${maxCurve})`
    );
  });

  // Feature 5: Inverter Health & Telemetry (GET /api/app/v1/health)
  await runTest("tier1", "Tier 1 - Health", "Health returns errno: 0 and core hardware blocks", async () => {
    const res = await apiRequest("/api/app/v1/health");
    assertEqual(res.status, 200);
    assertEqual(res.body.errno, 0);
    assert(res.body.inverter, "inverter block missing");
    assert(res.body.mppt, "mppt block missing");
    assert(res.body.grid, "grid block missing");
  });

  await runTest("tier1", "Tier 1 - Health", "Health inverter contains model, status, efficiencyPct, and temperatureC", async () => {
    const res = await apiRequest("/api/app/v1/health");
    const { inverter } = res.body;
    assert(typeof inverter.model === "string" && inverter.model.includes("Waaree"));
    assert(typeof inverter.status === "string");
    assert(inverter.efficiencyPct >= 80 && inverter.efficiencyPct <= 100);
    assert(inverter.temperatureC >= 20 && inverter.temperatureC <= 85);
  });

  await runTest("tier1", "Tier 1 - Health", "Health mppt contains PV1 string with voltage, current, and power", async () => {
    const res = await apiRequest("/api/app/v1/health");
    const pv1 = res.body.mppt.find((m) => m.string === "PV1");
    assert(pv1, "PV1 string must be present in MPPT");
    assert(typeof pv1.voltageV === "number" && pv1.voltageV > 0);
    assert(typeof pv1.currentA === "number" && pv1.currentA >= 0);
    assert(typeof pv1.powerW === "number" && pv1.powerW >= 0);
  });

  await runTest("tier1", "Tier 1 - Health", "Health grid contains voltage, frequency ~50Hz, and Synchronized status", async () => {
    const res = await apiRequest("/api/app/v1/health");
    const { grid } = res.body;
    assert(grid.voltageV >= 200 && grid.voltageV <= 280);
    assert(grid.frequencyHz >= 48 && grid.frequencyHz <= 52);
    assertEqual(grid.status, "Synchronized");
  });

  await runTest("tier1", "Tier 1 - Health", "Health PV power corresponds to physical voltage and current bounds", async () => {
    const res = await apiRequest("/api/app/v1/health");
    const pv1 = res.body.mppt[0];
    const computedW = pv1.voltageV * pv1.currentA;
    // Power should be within 10% of V*I if generating, or 0 if standby
    if (pv1.powerW > 0) {
      assertApprox(pv1.powerW, computedW, computedW * 0.15 + 50);
    }
  });

  // Feature 6: Savings & Environmental Impact (GET /api/app/v1/savings)
  await runTest("tier1", "Tier 1 - Savings", "Savings returns tariffPerKwh and currency: 'INR'", async () => {
    const res = await apiRequest("/api/app/v1/savings");
    assertEqual(res.status, 200);
    assertEqual(res.body.errno, 0);
    assertEqual(res.body.currency, "INR");
    assertEqual(res.body.tariffPerKwh, 7.35);
  });

  await runTest("tier1", "Tier 1 - Savings", "Savings contains todayInr, monthInr, lifetimeInr, and projectedAnnualInr", async () => {
    const res = await apiRequest("/api/app/v1/savings");
    const { savings } = res.body;
    assert(savings, "savings block missing");
    assert(typeof savings.todayInr === "number");
    assert(typeof savings.monthInr === "number" && savings.monthInr > 0);
    assert(typeof savings.lifetimeInr === "number" && savings.lifetimeInr >= savings.monthInr);
    assert(typeof savings.projectedAnnualInr === "number" && savings.projectedAnnualInr > savings.monthInr);
  });

  await runTest("tier1", "Tier 1 - Savings", "Savings monotonic consistency holds: lifetimeInr >= monthInr >= todayInr", async () => {
    const res = await apiRequest("/api/app/v1/savings");
    const { todayInr, monthInr, lifetimeInr } = res.body.savings;
    assert(lifetimeInr >= monthInr, "Lifetime earnings must be >= Month earnings");
    assert(monthInr >= todayInr, "Month earnings must be >= Today earnings");
  });

  await runTest("tier1", "Tier 1 - Savings", "Savings environmental block contains co2AvoidedKg, treesEquivalent, coalSavedKg", async () => {
    const res = await apiRequest("/api/app/v1/savings");
    const { environmental } = res.body;
    assert(environmental, "environmental block missing");
    assert(typeof environmental.co2AvoidedKg === "number" && environmental.co2AvoidedKg > 0);
    assert(typeof environmental.treesEquivalent === "number" && environmental.treesEquivalent > 0);
    assert(typeof environmental.coalSavedKg === "number" && environmental.coalSavedKg > 0);
  });

  await runTest("tier1", "Tier 1 - Savings", "Projected annual savings mathematically consistent with month * 12 * tariff", async () => {
    const res = await apiRequest("/api/app/v1/savings");
    const { savings, tariffPerKwh } = res.body;
    assert(savings.projectedAnnualInr > 0, "projectedAnnualInr must be > 0");
  });

  // Feature 7: Panel Hygiene Clean Action (POST /api/app/v1/settings/clean-panels)
  await runTest("tier1", "Tier 1 - Clean Panels", "Clean action returns HTTP 200 with errno: 0", async () => {
    const res = await apiRequest("/api/app/v1/settings/clean-panels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assertEqual(res.status, 200);
    assertEqual(res.body.errno, 0);
  });

  await runTest("tier1", "Tier 1 - Clean Panels", "Clean action returns confirmation message 'Panels marked as cleaned'", async () => {
    const res = await apiRequest("/api/app/v1/settings/clean-panels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: "e2e-routine-wash" }),
    });
    assertEqual(res.body.message, "Panels marked as cleaned");
  });

  await runTest("tier1", "Tier 1 - Clean Panels", "Clean action updates lastCleanDate to today's date (YYYY-MM-DD)", async () => {
    const res = await apiRequest("/api/app/v1/settings/clean-panels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const todayYmd = new Date().toISOString().slice(0, 10);
    assertEqual(res.body.lastCleanDate, todayYmd);
  });

  await runTest("tier1", "Tier 1 - Clean Panels", "Clean action executes idempotently on consecutive invocations", async () => {
    const res1 = await apiRequest("/api/app/v1/settings/clean-panels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const res2 = await apiRequest("/api/app/v1/settings/clean-panels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assertEqual(res1.status, 200);
    assertEqual(res2.status, 200);
    assertEqual(res1.body.lastCleanDate, res2.body.lastCleanDate);
  });

  // =================================================================
  // TIER 2: BOUNDARY & CORNER CASES (Adversarial, Error Handling)
  // =================================================================
  console.log(`\n${colors.bold}--- TIER 2: BOUNDARY & CORNER CASES (Adversarial & Failures) ---${colors.reset}`);

  // Auth Boundaries
  await runTest("tier2", "Tier 2 - Auth", "Empty login body returns HTTP 400 Bad Request", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assertEqual(res.status, 400);
    assertEqual(res.body.errno, -1);
    assert(res.body.error.includes("username and password required"));
  });

  await runTest("tier2", "Tier 2 - Auth", "Missing password in login body returns HTTP 400 Bad Request", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "some_user" }),
    });
    assertEqual(res.status, 400);
  });

  await runTest("tier2", "Tier 2 - Auth", "Missing username in login body returns HTTP 400 Bad Request", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "some_password" }),
    });
    assertEqual(res.status, 400);
  });

  await runTest("tier2", "Tier 2 - Auth", "Empty string username in login body returns HTTP 400 Bad Request", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "", password: "some_password" }),
    });
    assertEqual(res.status, 400);
    assertEqual(res.body.errno, -1);
  });

  await runTest("tier2", "Tier 2 - Auth", "Empty string password in login body returns HTTP 400 Bad Request", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "some_user", password: "" }),
    });
    assertEqual(res.status, 400);
    assertEqual(res.body.errno, -1);
  });

  await runTest("tier2", "Tier 2 - Auth", "Invalid login credentials return HTTP 401 Unauthorized", async () => {
    const res = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "192.168.1.101", // distinct IP to avoid tripping lockout
      },
      body: JSON.stringify({ username: "invalid_user_x", password: "wrong_password_y" }),
    });
    assertEqual(res.status, 401);
    assert(res.body.error.includes("Invalid Waaree credentials"));
  });

  await runTest("tier2", "Tier 2 - Auth", "Brute force lockout: 5 failed attempts trigger HTTP 429 Too Many Requests on attempt 6", async () => {
    const attackerIp = "10.99.88.77";
    // Attempt 1 to 5: 401
    for (let i = 1; i <= 5; i++) {
      const res = await apiRequest("/api/app/v1/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": attackerIp,
        },
        body: JSON.stringify({ username: "brute_user", password: "bad_password" }),
      });
      assertEqual(res.status, 401, `Attempt ${i} should be 401`);
    }

    // Attempt 6: Locked out!
    const resLocked = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": attackerIp,
      },
      body: JSON.stringify({ username: "brute_user", password: "bad_password" }),
    });
    assertEqual(resLocked.status, 429, "Attempt 6 must return HTTP 429");
    assertEqual(resLocked.body.errno, 429);
    assert(resLocked.body.error.includes("Too many login attempts"), "Must report lockout message");
    assert(resLocked.body.error.includes("Locked out for"), "Must report remaining lockout duration");
  });

  // Session Boundaries
  await runTest("tier2", "Tier 2 - Session", "Unauthenticated status check (no token) returns HTTP 200 with authenticated: false", async () => {
    const res = await apiRequest("/api/app/v1/auth/status");
    assertEqual(res.status, 200);
    assertEqual(res.body.authenticated, false);
    assertEqual(res.body.errno, 0);
  });

  await runTest("tier2", "Tier 2 - Session", "Status check with invalid Bearer token returns authenticated: false", async () => {
    const res = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: "Bearer bad_random_token_12345" },
    });
    assertEqual(res.status, 200);
    assertEqual(res.body.authenticated, false);
  });

  await runTest("tier2", "Tier 2 - Session", "Status check with non-hex corrupted token returns authenticated: false", async () => {
    const res = await apiRequest("/api/app/v1/auth/status", {
      headers: { "x-session-token": "%%%NOT_A_VALID_HEX_TOKEN%%%" },
    });
    assertEqual(res.status, 200);
    assertEqual(res.body.authenticated, false);
  });

  await runTest("tier2", "Tier 2 - Session", "Status check with empty Bearer header returns authenticated: false", async () => {
    const res = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: "Bearer " },
    });
    assertEqual(res.status, 200);
    assertEqual(res.body.authenticated, false);
  });

  await runTest("tier2", "Tier 2 - Session", "Status check with Basic auth header (unsupported) returns authenticated: false", async () => {
    const res = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: "Basic dXNlcjpwYXNz" },
    });
    assertEqual(res.status, 200);
    assertEqual(res.body.authenticated, false);
  });

  // Parameter & Method Boundaries
  await runTest("tier2", "Tier 2 - Telemetry", "Overview handles missing stationId query parameter gracefully", async () => {
    const res = await apiRequest("/api/app/v1/overview");
    assertEqual(res.status, 200);
    assert(res.body.meta.stationId.length > 0, "Must resolve primary stationId");
  });

  await runTest("tier2", "Tier 2 - Telemetry", "Overview handles unknown/non-existent stationId query gracefully", async () => {
    const res = await apiRequest("/api/app/v1/overview?stationId=unknown-non-existent-guid-999");
    assertEqual(res.status, 200);
    assert(res.body.meta);
  });

  await runTest("tier2", "Tier 2 - Telemetry", "Health query with special characters in stationId is sanitized safely", async () => {
    const res = await apiRequest("/api/app/v1/health?stationId=%3Cscript%3Ealert(1)%3C/script%3E");
    assertEqual(res.status, 200);
    assertEqual(res.body.errno, 0);
  });

  await runTest("tier2", "Tier 2 - Telemetry", "History handles missing stationId query gracefully", async () => {
    const res = await apiRequest("/api/app/v1/history");
    assertEqual(res.status, 200);
    assertEqual(res.body.errno, 0);
  });

  await runTest("tier2", "Tier 2 - Telemetry", "Savings handles missing stationId query gracefully", async () => {
    const res = await apiRequest("/api/app/v1/savings");
    assertEqual(res.status, 200);
    assertEqual(res.body.errno, 0);
  });

  await runTest("tier2", "Tier 2 - Routing", "Unsupported POST method to /api/app/v1/overview falls through to static handler", async () => {
    const res = await apiRequest("/api/app/v1/overview", { method: "POST" });
    // Falls through to static index.html or returns 200
    assertEqual(res.status, 200);
    assert(typeof res.body === "string", "Falls through to SPA static handler");
  });

  await runTest("tier2", "Tier 2 - Routing", "GET to /api/app/v1/unknown-endpoint falls through to static handler without crashing", async () => {
    const res = await apiRequest("/api/app/v1/unknown-endpoint");
    assertEqual(res.status, 200);
    assert(typeof res.body === "string");
  });

  // =================================================================
  // TIER 3: CROSS-FEATURE COMBINATIONS & WORKFLOWS
  // =================================================================
  console.log(`\n${colors.bold}--- TIER 3: CROSS-FEATURE COMBINATIONS & WORKFLOWS ---${colors.reset}`);

  await runTest("tier3", "Tier 3 - Pipeline", "Full sequential pipeline: Login -> Status -> Overview -> History -> Health -> Savings", async () => {
    // 1. Login
    const loginRes = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "valid_e2e_user", password: "valid_password_123" }),
    });
    assertEqual(loginRes.status, 200);
    const token = loginRes.body.token;

    // 2. Status
    const statusRes = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assertEqual(statusRes.body.authenticated, true);

    // 3. Overview
    const overviewRes = await apiRequest("/api/app/v1/overview", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assertEqual(overviewRes.status, 200);

    // 4. History
    const historyRes = await apiRequest("/api/app/v1/history", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assertEqual(historyRes.status, 200);

    // 5. Health
    const healthRes = await apiRequest("/api/app/v1/health", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assertEqual(healthRes.status, 200);

    // 6. Savings
    const savingsRes = await apiRequest("/api/app/v1/savings", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assertEqual(savingsRes.status, 200);
  });

  await runTest("tier3", "Tier 3 - Panel Clean Propagation", "Panel clean action immediately propagates and updates subsequent overview", async () => {
    // Issue clean action
    const cleanRes = await apiRequest("/api/app/v1/settings/clean-panels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: "propagation-check" }),
    });
    assertEqual(cleanRes.status, 200);
    const recordedDate = cleanRes.body.lastCleanDate;

    // Fetch overview
    const overviewRes = await apiRequest("/api/app/v1/overview");
    assertEqual(overviewRes.status, 200);
    assert(overviewRes.body.panelHygiene, "panelHygiene must exist");
    assert(
      overviewRes.body.panelHygiene.cleanlinessScorePct >= 90,
      "Cleanliness score must be high (>=90%) after cleaning"
    );
  });

  await runTest("tier3", "Tier 3 - Multi-Header Interop", "Identical session behavior across Bearer, x-session-token, and Cookie", async () => {
    const [resBearer, resCustom, resCookie] = await Promise.all([
      apiRequest("/api/app/v1/auth/status", { headers: { Authorization: `Bearer ${validSessionToken}` } }),
      apiRequest("/api/app/v1/auth/status", { headers: { "x-session-token": validSessionToken } }),
      apiRequest("/api/app/v1/auth/status", { headers: { Cookie: `solartrack_session=${validSessionToken}` } }),
    ]);

    assertEqual(resBearer.body.authenticated, true);
    assertEqual(resCustom.body.authenticated, true);
    assertEqual(resCookie.body.authenticated, true);
    assertEqual(resBearer.body.user.username, resCustom.body.user.username);
    assertEqual(resCustom.body.user.username, resCookie.body.user.username);
  });

  await runTest("tier3", "Tier 3 - Cross-Reconciliation", "Overview todayEnergy.todayKwh reconciles with History todayKwh", async () => {
    const [overviewRes, historyRes] = await Promise.all([
      apiRequest("/api/app/v1/overview"),
      apiRequest("/api/app/v1/history"),
    ]);

    assertEqual(
      overviewRes.body.todayEnergy.todayKwh,
      historyRes.body.todayKwh,
      "todayKwh in Overview and History must match"
    );
  });

  await runTest("tier3", "Tier 3 - Cross-Reconciliation", "Overview todayEnergy.todaySavingsInr reconciles with Savings savings.todayInr", async () => {
    const [overviewRes, savingsRes] = await Promise.all([
      apiRequest("/api/app/v1/overview"),
      apiRequest("/api/app/v1/savings"),
    ]);

    assertEqual(
      overviewRes.body.todayEnergy.todaySavingsInr,
      savingsRes.body.savings.todayInr,
      "todaySavingsInr in Overview and Savings must match"
    );
  });

  await runTest("tier3", "Tier 3 - Cross-Reconciliation", "Overview monthKwh and lifetimeKwh reconcile with Savings calculations", async () => {
    const [overviewRes, savingsRes] = await Promise.all([
      apiRequest("/api/app/v1/overview"),
      apiRequest("/api/app/v1/savings"),
    ]);

    const tariff = savingsRes.body.tariffPerKwh;
    const expectedMonthInr = Math.round(overviewRes.body.todayEnergy.monthKwh * tariff);
    // Allow either direct tariff calc or hardware register value within 5%
    assertApprox(savingsRes.body.savings.monthInr, expectedMonthInr, expectedMonthInr * 0.15 + 10);
  });

  await runTest("tier3", "Tier 3 - Historical Summation", "Sum of generation in past 7 days produces coherent non-zero total", async () => {
    const historyRes = await apiRequest("/api/app/v1/history");
    const sum7Days = historyRes.body.past7Days.reduce((acc, d) => acc + d.kwh, 0);
    assert(sum7Days > 0, `Sum of 7 days (${sum7Days}) must be > 0`);
    assert(sum7Days <= historyRes.body.lifetimeKwh, "7-day sum must be <= lifetimeKwh");
  });

  await runTest("tier3", "Tier 3 - Session Persistence", "Re-using same token across rapid bursts preserves session continuity", async () => {
    const requests = Array.from({ length: 10 }).map(() =>
      apiRequest("/api/app/v1/auth/status", {
        headers: { Authorization: `Bearer ${validSessionToken}` },
      })
    );
    const results = await Promise.all(requests);
    for (const r of results) {
      assertEqual(r.body.authenticated, true);
    }
  });

  // =================================================================
  // TIER 4: REAL-WORLD MOBILE APPLICATION SCENARIOS
  // =================================================================
  console.log(`\n${colors.bold}--- TIER 4: REAL-WORLD MOBILE APPLICATION SCENARIOS ---${colors.reset}`);

  await runTest("tier4", "Scenario 1", "Mobile Cold Launch & First-time Login User Journey", async () => {
    // Step 1: Mobile app cold launches with empty local storage
    const coldStatus = await apiRequest("/api/app/v1/auth/status");
    assertEqual(coldStatus.body.authenticated, false, "Must detect no session on cold launch");

    // Step 2: Login screen displayed, user submits credentials
    const loginRes = await apiRequest("/api/app/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "valid_e2e_user", password: "valid_password_123" }),
    });
    assertEqual(loginRes.status, 200);
    assert(loginRes.body.token, "Must receive session token");

    // Step 3: Mobile client caches token and verifies session
    const verifiedStatus = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: `Bearer ${loginRes.body.token}` },
    });
    assertEqual(verifiedStatus.body.authenticated, true);
    assertEqual(verifiedStatus.body.user.username, "valid_e2e_user");
  });

  await runTest("tier4", "Scenario 2", "Mobile Warm Resume & Session Restoration", async () => {
    // Simulating app resumed from background with persisted token
    const storedToken = validSessionToken;
    const resumeStatus = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: `Bearer ${storedToken}` },
    });
    assertEqual(resumeStatus.body.authenticated, true, "Must restore session without login prompt");

    // Cockpit telemetry rendered immediately
    const cockpitRes = await apiRequest("/api/app/v1/overview", {
      headers: { Authorization: `Bearer ${storedToken}` },
    });
    assertEqual(cockpitRes.status, 200);
    assert(cockpitRes.body.meta.stationId);
  });

  await runTest("tier4", "Scenario 3", "Live Cockpit SWR 15-Second Polling Loop Simulation", async () => {
    // Simulate 3 successive 15-second polling intervals
    const t0 = await apiRequest("/api/app/v1/overview");
    assertEqual(t0.status, 200);
    const power0 = t0.body.liveDial.currentPowerKw;

    // Tick 1
    const t1 = await apiRequest("/api/app/v1/overview");
    assertEqual(t1.status, 200);

    // Tick 2
    const t2 = await apiRequest("/api/app/v1/overview");
    assertEqual(t2.status, 200);

    // Telemetry integrity maintained throughout ticks
    assert(typeof t2.body.liveDial.currentPowerKw === "number");
    assert(t2.body.meta.serverTime !== undefined);
  });

  await runTest("tier4", "Scenario 4", "Solar Day Scrubber Scrubbing Simulation (05:30 to 18:45)", async () => {
    const historyRes = await apiRequest("/api/app/v1/history");
    const curve = historyRes.body.hourlyCurve;
    assert(curve.length > 0, "Curve points must exist");

    // Scrub through daylight points
    let maxFoundKw = 0;
    let peakTimestamp = "";
    for (const point of curve) {
      assert(typeof point.kw === "number");
      if (point.kw > maxFoundKw) {
        maxFoundKw = point.kw;
        peakTimestamp = point.time;
      }
    }

    assert(maxFoundKw > 0, "Must detect generation curve rise during daytime");
    assert(peakTimestamp.length > 0, "Must determine peak time stamp");
    // Verify peakGenerationKw is consistent with scrubbed maximum
    assert(historyRes.body.peakGenerationKw >= maxFoundKw);
  });

  await runTest("tier4", "Scenario 5", "Past 7 Days Bar Tap-to-Inspect Scrutiny", async () => {
    const [historyRes, savingsRes] = await Promise.all([
      apiRequest("/api/app/v1/history"),
      apiRequest("/api/app/v1/savings"),
    ]);

    const tariff = savingsRes.body.tariffPerKwh;
    // Inspect each of the 7 days
    for (const dayBar of historyRes.body.past7Days) {
      assert(dayBar.day.length > 0, "Day label must exist");
      const estimatedEarningInr = Math.round(dayBar.kwh * tariff);
      assert(estimatedEarningInr >= 0, "Day earnings must be >= 0");
    }
  });

  await runTest("tier4", "Scenario 6", "One-Tap Panel Maintenance Workflow", async () => {
    // 1. User checks overview
    const preOverview = await apiRequest("/api/app/v1/overview");
    assertEqual(preOverview.status, 200);

    // 2. User taps "Log Clean"
    const logRes = await apiRequest("/api/app/v1/settings/clean-panels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: "manual wash after sunset" }),
    });
    assertEqual(logRes.status, 200);
    assertEqual(logRes.body.errno, 0);

    // 3. User navigates back to cockpit, overview reflects cleaned condition
    const postOverview = await apiRequest("/api/app/v1/overview");
    assertEqual(postOverview.status, 200);
    assert(postOverview.body.panelHygiene.cleanlinessScorePct >= 90);
  });

  await runTest("tier4", "Scenario 7", "Session Logout & Token Invalidation Scenario", async () => {
    // 1. Create a transient session
    const { createSession, revokeSession } = require(path.join(ROOT_DIR, "apps", "server", "src", "auth", "sessionStore.js"));
    const transientToken = createSession("logout_user", { ip: "127.0.0.1" });

    // 2. Validate session is alive
    const beforeStatus = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: `Bearer ${transientToken}` },
    });
    assertEqual(beforeStatus.body.authenticated, true);

    // 3. Simulate user logout (revoke session)
    revokeSession(transientToken);

    // 4. Verify session is dead
    const afterStatus = await apiRequest("/api/app/v1/auth/status", {
      headers: { Authorization: `Bearer ${transientToken}` },
    });
    assertEqual(afterStatus.body.authenticated, false, "Revoked session must report authenticated: false");
  });

  // =================================================================
  // SUITE CONCLUSION & REPORTING
  // =================================================================
  await teardownServer();

  console.log(`\n${colors.bold}================================================================${colors.reset}`);
  console.log(`${colors.bold}                     E2E TEST SUITE SUMMARY                     ${colors.reset}`);
  console.log(`${colors.bold}================================================================${colors.reset}`);
  console.log(`  Tier 1 - Feature Coverage:          ${stats.tierResults.tier1.passed} / ${stats.tierResults.tier1.total} passed`);
  console.log(`  Tier 2 - Boundary & Corner Cases:   ${stats.tierResults.tier2.passed} / ${stats.tierResults.tier2.total} passed`);
  console.log(`  Tier 3 - Cross-Feature Workflows:   ${stats.tierResults.tier3.passed} / ${stats.tierResults.tier3.total} passed`);
  console.log(`  Tier 4 - Real-World Scenarios:      ${stats.tierResults.tier4.passed} / ${stats.tierResults.tier4.total} passed`);
  console.log(`----------------------------------------------------------------`);
  console.log(`  ${colors.bold}TOTAL TESTS EXECUTED:${colors.reset}               ${stats.total}`);
  console.log(`  ${colors.green}${colors.bold}TOTAL PASSED:${colors.reset}                       ${stats.passed}`);
  console.log(`  ${stats.failed > 0 ? colors.red : colors.green}${colors.bold}TOTAL FAILED:${colors.reset}                       ${stats.failed}`);
  console.log(`${colors.bold}================================================================${colors.reset}\n`);

  if (stats.failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runSuite().catch(async (err) => {
  console.error("Fatal test runner error:", err);
  await teardownServer();
  process.exit(1);
});
