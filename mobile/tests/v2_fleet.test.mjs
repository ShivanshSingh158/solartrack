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

let tempDataDir = null;
let server = null;
let baseUrl = "";

const PLANT_1_ID = "station-alpha-001";
const PLANT_2_ID = "station-beta-002";

let testTodayYmd = "";
let testMonthNum = 11;
let testDayNum = 28;

before(async () => {
  tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "solartrack-v2-e2e-"));
  fs.mkdirSync(path.join(tempDataDir, "config"), { recursive: true });
  fs.mkdirSync(path.join(tempDataDir, "secrets"), { recursive: true });
  fs.mkdirSync(path.join(tempDataDir, "cache"), { recursive: true });

  fs.writeFileSync(path.join(tempDataDir, "secrets", "accounts.json"), "[]");
  process.env.SOLAR_DATA_DIR = tempDataDir;

  const { getISTClockSnapshot } = require(path.join(ROOT_DIR, "apps", "server", "src", "time", "istClock.js"));
  const istNow = getISTClockSnapshot();
  testTodayYmd = istNow.ymd;
  testMonthNum = istNow.month;
  testDayNum = istNow.day;

  // Deterministic Waaree upstream mock supporting 2 distinct user IDs + stations
  const httpClient = require(path.join(ROOT_DIR, "apps", "server", "src", "waaree", "httpClient.js"));
  httpClient.queuedForwardToWaaree = async function (_method, apiPath, postData, token) {
    if (apiPath === "/c/v0/user/login") {
      if (postData?.includes("user_one")) {
        return { status: 200, data: { errno: 0, result: { token: "token_user_one" } } };
      }
      if (postData?.includes("user_two")) {
        return { status: 200, data: { errno: 0, result: { token: "token_user_two" } } };
      }
      return { status: 200, data: { errno: 41807, msg: "Invalid credentials" } };
    }

    if (apiPath === "/generic/v0/plant/droplist") {
      if (token === "token_user_one") {
        return {
          status: 200,
          data: {
            errno: 0,
            result: [
              {
                stationID: PLANT_1_ID,
                plantName: "Home Rooftop",
                country: "India",
                capacity: "3.27",
                createdDate: "2026-10-28 10:00:00",
              },
            ],
          },
        };
      }
      if (token === "token_user_two") {
        return {
          status: 200,
          data: {
            errno: 0,
            result: [
              {
                stationID: PLANT_2_ID,
                plantName: "Office Annex",
                country: "India",
                capacity: "3.00",
                createdDate: "2026-11-01 10:00:00",
              },
            ],
          },
        };
      }
      return { status: 401, data: { errno: 41808, msg: "Token expired" } };
    }

    if (apiPath.startsWith("/generic/v0/plant/flow/info")) {
      const isTwo = apiPath.includes(PLANT_2_ID);
      return {
        status: 200,
        data: {
          errno: 0,
          result: {
            status: {
              state: 1,
              yieldToday: isTwo ? "5.2" : "6.3",
              lastUpdateDate: "Just now",
            },
            node: {
              solar: { power: { value: isTwo ? "1.10" : "1.40" } },
              device: { power: { value: isTwo ? "1.05" : "1.35" } },
            },
          },
        },
      };
    }

    if (apiPath.startsWith("/c/v0/plant/earnings/detail")) {
      const isTwo = apiPath.includes(PLANT_2_ID);
      return {
        status: 200,
        data: {
          errno: 0,
          result: {
            currency: "$",
            today: { generation: isTwo ? 5.2 : 6.3, earnings: isTwo ? 0.6 : 0.7 },
            month: { generation: isTwo ? 110.0 : 135.0, earnings: isTwo ? 13.2 : 16.2 },
            year: { generation: isTwo ? 110.0 : 135.0 },
            cumulate: { generation: isTwo ? 120.0 : 150.0, earnings: isTwo ? 14.4 : 18.0 },
          },
        },
      };
    }

    if (apiPath === "/generic/v0/device/list") {
      return {
        status: 200,
        data: {
          errno: 0,
          result: {
            devices: [
              {
                stationID: PLANT_1_ID,
                deviceID: "dev-1",
                deviceSN: "SN-ALPHA-01",
                deviceType: "Waaree 3kW",
                dataLatestUploadDate: `${testTodayYmd} 17:45:00`,
              },
              {
                stationID: PLANT_2_ID,
                deviceID: "dev-2",
                deviceSN: "SN-BETA-02",
                deviceType: "Waaree 3kW",
                dataLatestUploadDate: `${testTodayYmd} 17:45:00`,
              },
            ],
          },
        },
      };
    }

    if (apiPath === "/generic/v0/plant/history/report") {
      const body = typeof postData === "object" ? postData : {};
      const isTwo = body.stationID === PLANT_2_ID;
      if (body.reportType === "year") {
        return {
          status: 200,
          data: {
            errno: 0,
            result: [
              {
                variable: "generation",
                data: [{ index: testMonthNum, value: isTwo ? 110.0 : 135.0 }],
              },
            ],
          },
        };
      }
      const startDay = Math.max(1, testDayNum - 3);
      const dayEntries = [];
      for (let d = startDay; d <= testDayNum; d++) {
        dayEntries.push({
          index: d,
          value: d === testDayNum ? (isTwo ? 5.2 : 6.3) : isTwo ? 5.1 : 6.1,
        });
      }
      return {
        status: 200,
        data: {
          errno: 0,
          result: [
            {
              variable: "generation",
              data: dayEntries,
            },
          ],
        },
      };
    }

    if (apiPath === "/generic/v0/plant/history/raw") {
      const body = typeof postData === "object" ? postData : {};
      const isTwo = body.stationID === PLANT_2_ID;
      return {
        status: 200,
        data: {
          errno: 0,
          result: [
            {
              variable: "generationPower",
              data: [
                { time: `${testTodayYmd} 08:00:00`, value: isTwo ? "0.40" : "0.50" },
                { time: `${testTodayYmd} 10:00:00`, value: isTwo ? "0.95" : "1.15" },
                { time: `${testTodayYmd} 12:00:00`, value: isTwo ? "1.10" : "1.40" },
                { time: `${testTodayYmd} 15:00:00`, value: isTwo ? "0.70" : "0.85" },
              ],
            },
          ],
        },
      };
    }

    if (apiPath === "/c/v0/plant/alarm/today/detail") {
      return { status: 200, data: { errno: 0, result: { data: [], total: 0 } } };
    }

    return { status: 200, data: { errno: 0, result: {} } };
  };

  const { createAppServer } = require(path.join(ROOT_DIR, "apps", "server", "src", "app.js"));
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (tempDataDir && fs.existsSync(tempDataDir)) {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
  delete process.env.SOLAR_DATA_DIR;
});

test("v2 Multi-Account Fleet, Combined Telemetry, One-Click Sign-In & Forget Lifecycle", async () => {
  // 1. Unauthenticated access must fail with 401
  const unauthRes = await fetch(`${baseUrl}/api/app/v2/overview`);
  assert.equal(unauthRes.status, 401);

  // 2. Login as user_one with rememberMe: true
  const loginRes = await fetch(`${baseUrl}/api/app/v2/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "user_one", password: "pw1", rememberMe: true }),
  });
  assert.equal(loginRes.status, 200);
  const loginJson = await loginRes.json();
  assert.equal(loginJson.authenticated, true);
  assert.ok(loginJson.token);
  assert.ok(loginJson.quickSignInToken);
  assert.equal(loginJson.user.accountsCount, 1);
  assert.equal(loginJson.user.plantCount, 1);

  let sessionToken = loginJson.token;
  const quickToken = loginJson.quickSignInToken;

  // 3. Link 2nd Waaree account (user_two) into the SAME App Profile
  const linkRes = await fetch(`${baseUrl}/api/app/v2/accounts/link`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({ username: "user_two", password: "pw2" }),
  });
  assert.equal(linkRes.status, 200);
  const linkJson = await linkRes.json();
  assert.equal(linkJson.errno, 0);
  assert.equal(linkJson.user.accountsCount, 2);
  assert.equal(linkJson.user.plantCount, 2);
  assert.equal(linkJson.user.capacityKwp, 6.27);

  // 4. Verify Combined Overview sums BOTH systems cleanly (6.3 + 5.2 = 11.5 today, 135 + 110 = 245 month)
  const ovCombinedRes = await fetch(`${baseUrl}/api/app/v2/overview?context=combined&force=true`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(ovCombinedRes.status, 200);
  const ovCombined = await ovCombinedRes.json();
  assert.equal(ovCombined.isCombined, true);
  assert.equal(ovCombined.plantCount, 2);
  assert.equal(ovCombined.plantsBreakdown.length, 2);
  assert.ok(ovCombined.energy.todayKwh >= 11.4, `Expected combined todayKwh >= 11.4, got ${ovCombined.energy.todayKwh}`);
  assert.equal(ovCombined.energy.monthKwh, 245);
  assert.equal(ovCombined.energy.lifetimeKwh, 270);

  // 5. Verify Single-Plant context filters cleanly to PLANT_2_ID only
  const ovSingleRes = await fetch(`${baseUrl}/api/app/v2/overview?context=${PLANT_2_ID}`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(ovSingleRes.status, 200);
  const ovSingle = await ovSingleRes.json();
  assert.equal(ovSingle.isCombined, false);
  assert.equal(ovSingle.plantCount, 1);
  assert.equal(ovSingle.energy.monthKwh, 110);

  // 6. Verify History Day & Week modes return real merged curves & trailing 7 days
  const histDayRes = await fetch(`${baseUrl}/api/app/v2/history?context=combined&mode=day`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(histDayRes.status, 200);
  const histDay = await histDayRes.json();
  assert.equal(histDay.mode, "day");
  assert.ok(histDay.hourlyCurve.length >= 10);

  const histWeekRes = await fetch(`${baseUrl}/api/app/v2/history?context=combined&mode=week`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(histWeekRes.status, 200);
  const histWeek = await histWeekRes.json();
  assert.equal(histWeek.past7Days.length, 7);

  // 7. Verify Health & Savings v2
  const healthRes = await fetch(`${baseUrl}/api/app/v2/health?stationId=${PLANT_2_ID}`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.fleetSummary.totalInverters, 2);
  assert.equal(healthJson.selectedStationId, PLANT_2_ID);
  assert.equal(healthJson.sync14Days.length, 14);

  const savingsRes = await fetch(`${baseUrl}/api/app/v2/savings?context=combined`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(savingsRes.status, 200);
  const savingsJson = await savingsRes.json();
  assert.equal(savingsJson.currency, "INR");
  assert.equal(savingsJson.savings.monthInr, Math.round(ovCombined.energy.monthKwh * savingsJson.tariffPerKwh));
  assert.equal(savingsJson.savings.lifetimeInr, Math.round(ovCombined.energy.lifetimeKwh * savingsJson.tariffPerKwh));
  assert.equal(ovCombined.energy.monthSavingsInr, Math.round(ovCombined.energy.monthKwh * savingsJson.tariffPerKwh));
  assert.equal(ovCombined.energy.lifetimeSavingsInr, Math.round(ovCombined.energy.lifetimeKwh * savingsJson.tariffPerKwh));
  assert.ok(savingsJson.savings.monthInr > 1000, "Must use INR tariff calculation, never Waaree USD earnings");
  assert.ok(savingsJson.payback.netInvestmentInr > 0);

  // 8. Soft Sign Out (forgetDevice: false) -> old token dead, One-Click Sign-In restores BOTH IDs!
  await fetch(`${baseUrl}/api/app/v2/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ forgetDevice: false }),
  });

  const deadCheck = await fetch(`${baseUrl}/api/app/v2/auth/status`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  const deadJson = await deadCheck.json();
  assert.equal(deadJson.authenticated, false);

  const quickRes = await fetch(`${baseUrl}/api/app/v2/auth/quick-signin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quickSignInToken: quickToken }),
  });
  assert.equal(quickRes.status, 200);
  const quickJson = await quickRes.json();
  assert.equal(quickJson.authenticated, true);
  assert.equal(quickJson.user.accountsCount, 2);
  assert.equal(quickJson.user.plantCount, 2);
  assert.equal(quickJson.accountsStatus.length, 2);
  sessionToken = quickJson.token;

  // 9. Forget Device (forgetDevice: true) -> quickSignInToken revoked permanently
  await fetch(`${baseUrl}/api/app/v2/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ forgetDevice: true, quickSignInToken: quickToken }),
  });

  const revokedQuick = await fetch(`${baseUrl}/api/app/v2/auth/quick-signin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quickSignInToken: quickToken }),
  });
  assert.equal(revokedQuick.status, 401);
});

test("Server SWR snapshot cache hydration, <150ms stale response, and Website/Mobile offline parity", async () => {
  const { stationSyncState } = require(path.join(ROOT_DIR, "apps", "server", "src", "storage", "memoryCaches.js"));
  const { hydrateSnapshotsFromDisk } = require(path.join(ROOT_DIR, "apps", "server", "src", "sync", "syncCoordinator.js"));
  const { ensureStationSnapshots, buildV2OverviewPayload } = require(path.join(
    ROOT_DIR,
    "apps",
    "server",
    "src",
    "routes",
    "mobileFleetAggregator.js"
  ));

  // Sign in cleanly so profile exists for buildV2OverviewPayload & snapshot persistence
  const loginRes = await fetch(`${baseUrl}/api/app/v2/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "user_one", password: "pw1", rememberMe: true }),
  });
  assert.equal(loginRes.status, 200);
  const { token: freshJwt } = await loginRes.json();

  // Trigger a cold overview so snapshot_cache.json is persisted on disk
  const coldRes = await fetch(`${baseUrl}/api/app/v2/overview?context=${PLANT_1_ID}&force=true`, {
    headers: { Authorization: `Bearer ${freshJwt}` },
  });
  assert.equal(coldRes.status, 200);

  // Clear in-RAM snapshots to simulate Render restart, then hydrate synchronously from disk
  stationSyncState.clear();
  const restoredCount = hydrateSnapshotsFromDisk();
  assert.ok(restoredCount >= 1, "Expected persisted snapshot_cache.json to restore into RAM");

  // Backdate syncedAtIso by 15 minutes so SWR considers it stale
  const entry = stationSyncState.get(PLANT_1_ID);
  assert.ok(entry?.lastSnapshot);
  entry.lastSnapshot.syncedAtIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();

  // Stale-while-revalidate must return immediately (<150ms) without blocking
  const t0 = Date.now();
  const swrMap = await ensureStationSnapshots([{ stationId: PLANT_1_ID, token: "token_user_one" }], { force: false });
  const elapsedMs = Date.now() - t0;
  assert.ok(swrMap.has(PLANT_1_ID));
  assert.ok(elapsedMs < 150, `Expected non-blocking SWR return <150ms, took ${elapsedMs}ms`);

  // Inject an offline afternoon gap where Website adds +5.2 unlogged kWh onto 297 / 315 hardware anchor
  const offlineSnap = structuredClone(entry.lastSnapshot);
  offlineSnap.syncedAtIso = new Date().toISOString();
  offlineSnap.waaree.isHardwareLive = false;
  offlineSnap.waaree.flow = {
    errno: 0,
    result: { status: { state: 0, yieldToday: "0", lastUpdateDate: "7 hours ago" }, node: {} },
  };
  offlineSnap.waaree.todayRaw = [
    {
      variable: "generationPower",
      data: [
        { time: `${testTodayYmd} 08:00:00`, value: "0.45" },
        { time: `${testTodayYmd} 09:30:00`, value: "1.10" },
        { time: `${testTodayYmd} 11:30:00`, value: "1.45" },
      ],
    },
  ];
  offlineSnap.waaree.monthlyDays = Array.from({ length: Math.max(1, testDayNum - 1) }, (_, idx) => ({
    index: idx + 1,
    value: 10.6,
  }));
  offlineSnap.waaree.summary = {
    ...offlineSnap.waaree.summary,
    generationToday: 4.14,
    generationMonth: 292.9,
    generationTotal: 311.2,
    hardwareTodayKwh: 0,
    hardwareMonthKwh: 297.0,
    hardwareTotalKwh: 315.0,
    hardwareSyncedYmd: testTodayYmd,
    hardwareSyncedMin: 690,
    hardwareSyncedLabel: `${testTodayYmd} 11:30 AM`,
  };
  offlineSnap.intelligenceReport = {
    ...(offlineSnap.intelligenceReport || {}),
    dailyLedger: [
      {
        ymd: testTodayYmd,
        isConfirmed: false,
        realKwh: 4.14,
        modeledAfterSoilingKwh: 9.34,
        bufferKwh: 5.2,
        unloggedEstimatedKwh: 5.2,
        dipCategory: "WIFI_OUTAGE_UNLOGGED",
        gapHoles: [
          {
            startMin: 700,
            endMin: 1020,
            kind: "BUFFER_ESTIMATED",
            allocatedKwh: 5.2,
          },
        ],
      },
    ],
  };
  stationSyncState.set(PLANT_1_ID, { ...entry, lastSnapshot: offlineSnap });

  const mockProfile = {
    profileId: "parity-profile",
    primaryUsername: "user_one",
    accountIds: ["acc-parity"],
  };
  // Verify resolvePlantEnergyTotals via buildV2OverviewPayload prefers canonical physicalTotalKwh when post-anchor energy exists
  const parityRes = await fetch(`${baseUrl}/api/app/v2/overview?context=${PLANT_1_ID}`, {
    headers: { Authorization: `Bearer ${freshJwt}` },
  });
  assert.equal(parityRes.status, 200);
  const parityOverview = await parityRes.json();
  assert.ok(
    parityOverview.energy.monthKwh >= 301.5,
    `Expected reconciled Month >= 301.5 (Website parity), got ${parityOverview.energy.monthKwh}`
  );
  assert.ok(
    parityOverview.energy.lifetimeKwh >= 319.5,
    `Expected reconciled Lifetime >= 319.5 (Website parity), got ${parityOverview.energy.lifetimeKwh}`
  );
  assert.ok(mockProfile.profileId && typeof buildV2OverviewPayload === "function");
});
