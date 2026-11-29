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

const PLANT_1_ID = "st-alpha-001";
const PLANT_2_ID = "st-beta-002";

let tempDataDir = null;
let server = null;
let baseUrl = "";
let sessionToken = "";
let profileId = "";
let testTodayYmd = "";
let testMonthNum = 11;
let testDayNum = 28;
let origGlobalFetch = null;
const capturedPushBatches = [];

before(async () => {
  tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "solartrack-dual-id-"));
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

  // Deterministic Open-Meteo + Expo Push intercept (allow localhost server calls through)
  origGlobalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.startsWith("https://exp.host/")) {
      const batch = JSON.parse(String(init?.body || "[]"));
      capturedPushBatches.push(batch);
      return new Response(
        JSON.stringify({
          data: batch.map((_, idx) => ({ status: "ok", id: `ticket-dual-${idx}` })),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (urlStr.includes("open-meteo.com")) {
      const todayHourIso = `${testTodayYmd}T12:00`;
      return new Response(
        JSON.stringify({
          current: {
            cloud_cover: 15,
            temperature_2m: 29,
            wind_speed_10m: 8,
            weather_code: 0,
            global_tilted_irradiance: 760,
          },
          hourly: {
            time: [todayHourIso],
            cloud_cover: [15],
            shortwave_radiation: [740],
            global_tilted_irradiance: [760],
            direct_normal_irradiance: [650],
            diffuse_radiation: [110],
            temperature_2m: [29],
            precipitation: [0],
            weather_code: [0],
          },
          daily: {
            time: [testTodayYmd],
            sunrise: [`${testTodayYmd}T06:25`],
            sunset: [`${testTodayYmd}T17:35`],
            weather_code: [0],
            cloud_cover_mean: [15],
            precipitation_sum: [0],
            shortwave_radiation_sum: [19.5],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return origGlobalFetch(url, init);
  };

  // Deterministic 2-ID Waaree upstream mock
  const httpClient = require(path.join(ROOT_DIR, "apps", "server", "src", "waaree", "httpClient.js"));
  httpClient.queuedForwardToWaaree = async function (_method, apiPath, postData, token) {
    if (apiPath === "/c/v0/user/login") {
      if (String(postData || "").includes("solar_user_a")) {
        return { status: 200, data: { errno: 0, result: { token: "tok_a" } } };
      }
      if (String(postData || "").includes("solar_user_b")) {
        return { status: 200, data: { errno: 0, result: { token: "tok_b" } } };
      }
      return { status: 200, data: { errno: 41807, msg: "Invalid credentials" } };
    }

    if (apiPath === "/generic/v0/plant/droplist") {
      if (token === "tok_a") {
        return {
          status: 200,
          data: {
            errno: 0,
            result: [
              {
                stationID: PLANT_1_ID,
                plantName: "Alpha Roof",
                country: "India",
                capacity: "3.27",
                createdDate: "2026-10-01 08:00:00",
              },
            ],
          },
        };
      }
      if (token === "tok_b") {
        return {
          status: 200,
          data: {
            errno: 0,
            result: [
              {
                stationID: PLANT_2_ID,
                plantName: "Beta Annex",
                country: "India",
                capacity: "5.00",
                createdDate: "2026-10-15 08:00:00",
              },
            ],
          },
        };
      }
      return { status: 401, data: { errno: 41808, msg: "Expired" } };
    }

    if (apiPath.startsWith("/generic/v0/plant/flow/info")) {
      const isB = apiPath.includes(PLANT_2_ID);
      return {
        status: 200,
        data: {
          errno: 0,
          result: {
            status: {
              state: 1,
              yieldToday: isB ? "14.0" : "9.0",
              lastUpdateDate: `${testTodayYmd} 12:15:00`,
            },
            node: {
              solar: { power: { value: isB ? "3.40" : "2.10" } },
              device: { power: { value: isB ? "3.30" : "2.05" } },
            },
          },
        },
      };
    }

    if (apiPath.startsWith("/c/v0/plant/earnings/detail")) {
      const isB = apiPath.includes(PLANT_2_ID);
      return {
        status: 200,
        data: {
          errno: 0,
          result: {
            currency: "$",
            today: { generation: isB ? 14.0 : 9.0, earnings: isB ? 1.5 : 1.0 },
            month: { generation: isB ? 310.0 : 195.0, earnings: isB ? 34 : 21 },
            year: { generation: isB ? 310.0 : 195.0 },
            cumulate: { generation: isB ? 820.0 : 540.0, earnings: isB ? 90 : 58 },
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
                deviceID: "dev-a",
                deviceSN: "SN-ALPHA-01",
                deviceType: "Waaree 3.3kW",
                dataLatestUploadDate: `${testTodayYmd} 12:15:00`,
              },
              {
                stationID: PLANT_2_ID,
                deviceID: "dev-b",
                deviceSN: "SN-BETA-02",
                deviceType: "Waaree 5kW",
                dataLatestUploadDate: `${testTodayYmd} 12:15:00`,
              },
            ],
          },
        },
      };
    }

    if (apiPath === "/generic/v0/plant/history/report") {
      const body = typeof postData === "object" ? postData : {};
      const isB = body.stationID === PLANT_2_ID;
      if (body.reportType === "year") {
        return {
          status: 200,
          data: {
            errno: 0,
            result: [
              {
                variable: "generation",
                data: [
                  { index: Math.max(1, testMonthNum - 1), value: isB ? 280.0 : 175.0 },
                  { index: testMonthNum, value: isB ? 310.0 : 195.0 },
                ],
              },
            ],
          },
        };
      }
      const startDay = Math.max(1, testDayNum - 6);
      const dayEntries = [];
      for (let d = startDay; d <= testDayNum; d++) {
        dayEntries.push({
          index: d,
          value: d === testDayNum ? (isB ? 14.0 : 9.0) : isB ? 13.2 : 8.4,
        });
      }
      return {
        status: 200,
        data: {
          errno: 0,
          result: [{ variable: "generation", data: dayEntries }],
        },
      };
    }

    if (apiPath === "/generic/v0/plant/history/raw") {
      const body = typeof postData === "object" ? postData : {};
      const isB = body.stationID === PLANT_2_ID;
      return {
        status: 200,
        data: {
          errno: 0,
          result: [
            {
              variable: "generationPower",
              data: [
                { time: `${testTodayYmd} 08:00:00`, value: isB ? "1.10" : "0.70" },
                { time: `${testTodayYmd} 10:00:00`, value: isB ? "2.60" : "1.65" },
                { time: `${testTodayYmd} 12:00:00`, value: isB ? "3.40" : "2.10" },
                { time: `${testTodayYmd} 15:00:00`, value: isB ? "1.90" : "1.15" },
              ],
            },
          ],
        },
      };
    }

    if (apiPath === "/c/v0/plant/alarm/today/detail") {
      const body = typeof postData === "object" ? postData : {};
      if (body.stationID === PLANT_1_ID) {
        return {
          status: 200,
          data: {
            errno: 0,
            result: {
              total: 1,
              data: [
                {
                  alarmCode: 3009,
                  alarmContent: "AC Grid Undervoltage",
                  alarmTime: `${testTodayYmd} 11:30:00`,
                },
              ],
            },
          },
        };
      }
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
  if (origGlobalFetch) {
    globalThis.fetch = origGlobalFetch;
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (tempDataDir && fs.existsSync(tempDataDir)) {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
  delete process.env.SOLAR_DATA_DIR;
});

test("Dual-ID setup, per-station settings isolation, 5-module Fleet APIs, rename, and Come-&-Go incident auto-dismiss", async () => {
  // 1. Login user A ONLY -> Verify Single-ID behavior works cleanly across all 5 modules
  const loginRes = await fetch(`${baseUrl}/api/app/v2/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "solar_user_a", password: "pwA", rememberMe: true }),
  });
  assert.equal(loginRes.status, 200);
  const loginJson = await loginRes.json();
  sessionToken = loginJson.token;
  profileId = loginJson.user?.profileId || "";
  assert.ok(sessionToken);

  // Configure ID 1 cleanly first
  const updateP1 = await fetch(`${baseUrl}/api/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      stationId: PLANT_1_ID,
      tariffPerKwh: 8.5,
      systemCost: 185000,
      govtSubsidyInr: 78000,
      systemCapacity: 3.27,
      lastCleanedDate: "2026-11-20",
      cleaningEvents: [{ ymd: "2026-11-20", timestampIso: "2026-11-20T09:00:00Z", type: "manual" }],
    }),
  });
  assert.equal(updateP1.status, 200);

  const [singleIdOv, singleIdHist, singleIdHlth, singleIdSav] = await Promise.all([
    fetch(`${baseUrl}/api/fleet/overview?context=combined&force=true`).then((r) => r.json()),
    fetch(`${baseUrl}/api/fleet/history?context=combined&mode=week`).then((r) => r.json()),
    fetch(`${baseUrl}/api/fleet/health?context=combined`).then((r) => r.json()),
    fetch(`${baseUrl}/api/fleet/savings?context=combined`).then((r) => r.json()),
  ]);
  assert.equal(singleIdOv.isCombined, false);
  assert.equal(singleIdOv.plantCount, 1);
  assert.equal(singleIdOv.plantsBreakdown.length, 1);
  assert.equal(singleIdHist.isCombined, false);
  assert.equal(singleIdHlth.isCombined, false);
  assert.equal(singleIdSav.payback.setupRequired, false);
  assert.equal(singleIdSav.payback.systemCost, 185000);
  assert.equal(singleIdSav.payback.govtSubsidyInr, 78000);

  // 2. Link brand-new ID 2 (solar_user_b) WITHOUT configuring ID 2 yet
  // Verify ID 2 does NOT unknowingly inherit ID 1's cost, subsidy, location, or wash date
  const linkRes = await fetch(`${baseUrl}/api/app/v2/accounts/link`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ username: "solar_user_b", password: "pwB" }),
  });
  assert.equal(linkRes.status, 200);
  const linkJson = await linkRes.json();
  assert.equal(linkJson.user.plantCount, 2);

  const unconfP2Settings = await (await fetch(`${baseUrl}/api/settings?stationId=${PLANT_2_ID}`)).json();
  assert.equal(unconfP2Settings.effectiveSettings.systemCost, null, "Unconfigured ID 2 must NOT invent scaledCost");
  assert.equal(unconfP2Settings.effectiveSettings.setupStatus?.financialsConfigured, false);
  assert.equal(unconfP2Settings.effectiveSettings.setupStatus?.locationConfigured, false);
  assert.equal(unconfP2Settings.effectiveSettings.setupStatus?.washConfigured, false);

  // View ID 2 alone: real energy INR savings using global default rate, but Payback shows Setup Required (no fake cost!)
  const [unconfP2Ov, unconfP2Sav, partialCombSav] = await Promise.all([
    fetch(`${baseUrl}/api/fleet/overview?context=${PLANT_2_ID}&force=true`).then((r) => r.json()),
    fetch(`${baseUrl}/api/fleet/savings?context=${PLANT_2_ID}`).then((r) => r.json()),
    fetch(`${baseUrl}/api/fleet/savings?context=combined`).then((r) => r.json()),
  ]);
  assert.equal(unconfP2Ov.meta.location, "Location Not Set");
  assert.equal(unconfP2Ov.panelHygiene.washConfigured, false);
  assert.equal(unconfP2Ov.panelHygiene.needsWash, false);
  assert.equal(unconfP2Sav.payback.setupRequired, true);
  assert.equal(unconfP2Sav.payback.systemCost, null);
  assert.equal(unconfP2Sav.payback.estimatedYears, null);
  assert.ok(unconfP2Sav.savings.lifetimeInr > 0, "Expected real electricity INR from default rate on unconfigured ID 2");
  assert.equal(unconfP2Sav.usingDefaultTariff, true);

  // View Combined while ID 1 is Set and ID 2 is Not Set:
  // Generation INR sums BOTH IDs, while Payback ROI covers ONLY Configured ID 1 (1/2 Set) cleanly!
  assert.equal(partialCombSav.payback.partialSetup, true);
  assert.equal(partialCombSav.payback.configuredPlantsCount, 1);
  assert.equal(partialCombSav.payback.totalPlantsCount, 2);
  assert.equal(partialCombSav.payback.systemCost, 185000);
  assert.equal(partialCombSav.payback.govtSubsidyInr, 78000);
  assert.ok(partialCombSav.payback.excludedUnconfiguredLifetimeInr > 0);
  assert.ok(partialCombSav.savings.lifetimeInr > partialCombSav.payback.recoveredInr);

  // Setting ONLY global default rate together updates unconfigured ID 2 without overwriting ID 1 override or faking ID 2 cost
  const globalRateUpd = await fetch(`${baseUrl}/api/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tariffPerKwh: 9.0 }),
  });
  assert.equal(globalRateUpd.status, 200);
  const [afterGlobalP1, afterGlobalP2] = await Promise.all([
    fetch(`${baseUrl}/api/settings?stationId=${PLANT_1_ID}`).then((r) => r.json()),
    fetch(`${baseUrl}/api/settings?stationId=${PLANT_2_ID}`).then((r) => r.json()),
  ]);
  assert.equal(afterGlobalP1.effectiveSettings.tariffPerKwh, 8.5, "ID 1 custom rate must survive global update");
  assert.equal(afterGlobalP2.effectiveSettings.tariffPerKwh, 9.0, "Unconfigured ID 2 inherits new global default rate");
  assert.equal(afterGlobalP2.effectiveSettings.systemCost, null, "Global update must NOT fake ID 2 cost");

  // Setting ONLY Location on ID 2 keeps financialsConfigured: false until Cost is explicitly set
  const locOnlyP2 = await fetch(`${baseUrl}/api/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      stationId: PLANT_2_ID,
      plantLocation: { name: "Jaipur Annex", lat: 26.9124, lon: 75.7873 },
    }),
  });
  assert.equal(locOnlyP2.status, 200);
  const afterLocOnlyP2 = await (await fetch(`${baseUrl}/api/settings?stationId=${PLANT_2_ID}`)).json();
  assert.equal(afterLocOnlyP2.effectiveSettings.setupStatus?.locationConfigured, true);
  assert.equal(afterLocOnlyP2.effectiveSettings.setupStatus?.financialsConfigured, false);
  assert.equal(afterLocOnlyP2.effectiveSettings.systemCost, null);

  // 3. Now explicitly configure ID 2's Cost, Subsidy, Tariff, Capacity & Wash Date -> unlocks full 2x2 Payback!

  const updateP2 = await fetch(`${baseUrl}/api/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      stationId: PLANT_2_ID,
      tariffPerKwh: 10.0,
      systemCost: 260000,
      govtSubsidyInr: 78000,
      systemCapacity: 5.0,
      lastCleanedDate: "2026-11-01",
      cleaningEvents: [{ ymd: "2026-11-01", timestampIso: "2026-11-01T09:00:00Z", type: "manual" }],
      plantLocation: { name: "Jaipur Annex", lat: 26.9124, lon: 75.7873 },
      arrayTiltDeg: 26,
      arrayAzimuthDeg: 180,
    }),
  });
  assert.equal(updateP2.status, 200);

  const [getP1Res, getP2Res] = await Promise.all([
    fetch(`${baseUrl}/api/settings?stationId=${PLANT_1_ID}`),
    fetch(`${baseUrl}/api/settings?stationId=${PLANT_2_ID}`),
  ]);
  const [getP1, getP2] = await Promise.all([getP1Res.json(), getP2Res.json()]);
  assert.equal(getP1.effectiveSettings.tariffPerKwh, 8.5);
  assert.equal(getP1.effectiveSettings.systemCost, 185000);
  assert.ok(String(getP1.effectiveSettings.lastCleanedDate || "").startsWith("2026-11-20"));
  assert.equal(getP2.effectiveSettings.tariffPerKwh, 10.0);
  assert.equal(getP2.effectiveSettings.systemCost, 260000);
  assert.ok(String(getP2.effectiveSettings.lastCleanedDate || "").startsWith("2026-11-01"));
  assert.equal(getP2.effectiveSettings.plantLocation.name, "Jaipur Annex");

  // 3. Module 1 (Overview) — Website /api/fleet/overview & Mobile /api/app/v2/overview
  const [webOvRes, mobOvRes, singleOvRes] = await Promise.all([
    fetch(`${baseUrl}/api/fleet/overview?context=combined&force=true`),
    fetch(`${baseUrl}/api/app/v2/overview?context=combined&force=true`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    }),
    fetch(`${baseUrl}/api/fleet/overview?context=${PLANT_2_ID}`),
  ]);
  assert.equal(webOvRes.status, 200);
  assert.equal(mobOvRes.status, 200);
  assert.equal(singleOvRes.status, 200);
  const [webOv, mobOv, singleOv] = await Promise.all([webOvRes.json(), mobOvRes.json(), singleOvRes.json()]);
  assert.equal(webOv.isCombined, true);
  assert.equal(webOv.plantCount, 2);
  assert.equal(webOv.plantsBreakdown.length, 2);
  assert.ok(mobOv.energy.todayKwh >= 22.9, `Expected combined todayKwh >= 22.9, got ${mobOv.energy.todayKwh}`);
  assert.ok(mobOv.plantsBreakdown.every((p) => typeof p.specificYieldToday === "number" && p.specificYieldToday > 0));
  assert.ok(mobOv.plantsBreakdown.every((p) => typeof p.cleanlinessScorePct === "number"));
  assert.equal(singleOv.isCombined, false);
  assert.equal(singleOv.plantCount, 1);

  // 4. Module 2 (History) — Day, Week, Month, Year + perPlant & 2-by-2 compareSummary
  const [histDayRes, histWeekRes, histMonthRes, histYearRes, histSingleRes] = await Promise.all([
    fetch(`${baseUrl}/api/fleet/history?context=combined&mode=day`),
    fetch(`${baseUrl}/api/fleet/history?context=combined&mode=week`),
    fetch(`${baseUrl}/api/fleet/history?context=combined&mode=month`),
    fetch(`${baseUrl}/api/fleet/history?context=combined&mode=year`),
    fetch(`${baseUrl}/api/fleet/history?context=${PLANT_1_ID}&mode=week`),
  ]);
  const [histDay, histWeek, histMonth, histYear, histSingle] = await Promise.all([
    histDayRes.json(),
    histWeekRes.json(),
    histMonthRes.json(),
    histYearRes.json(),
    histSingleRes.json(),
  ]);
  assert.equal(histDay.isCombined, true);
  assert.ok(histDay.hourlyCurve.length >= 10, `Expected hourlyCurve >= 10, got ${histDay.hourlyCurve?.length}`);
  assert.ok(
    histDay.hourlyCurve.some((pt) => pt.perPlant?.[PLANT_1_ID] && pt.perPlant?.[PLANT_2_ID]),
    "Expected hourlyCurve slots with perPlant entries for both IDs"
  );
  assert.equal(histWeek.past7Days.length, 7);
  assert.ok(
    Array.isArray(histWeek.compareSummary) && histWeek.compareSummary.length === 2,
    `Expected 2-plant compareSummary on week mode, got ${JSON.stringify(histWeek.compareSummary)}`
  );
  const shareSum = histWeek.compareSummary.reduce((s, row) => s + Number(row.sharePct || 0), 0);
  assert.ok(shareSum >= 98 && shareSum <= 102, `Expected sharePct sum ~100, got ${shareSum}`);
  assert.ok(
    Array.isArray(histMonth.monthDays) && histMonth.monthDays.length > 0,
    `Expected monthDays > 0, got ${histMonth.monthDays?.length}`
  );
  assert.ok(
    Array.isArray(histYear.yearMonths) && histYear.yearMonths.length >= 2 && histYear.yearMonths.length <= 12,
    `Expected yearMonths in [2..12], got ${histYear.yearMonths?.length}`
  );
  assert.ok(
    histYear.yearMonths.some((m) => m.perPlant?.[PLANT_1_ID] && m.perPlant?.[PLANT_2_ID]),
    "Expected yearMonths perPlant attribution for both IDs"
  );
  assert.equal(histSingle.isCombined, false);

  // 5. Module 3 (Health) — Combined 2-by-2 & Single selection
  const [webHlthRes, mobHlthRes] = await Promise.all([
    fetch(`${baseUrl}/api/fleet/health?context=combined`),
    fetch(`${baseUrl}/api/app/v2/health?context=combined`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    }),
  ]);
  assert.equal(webHlthRes.status, 200);
  assert.equal(mobHlthRes.status, 200);
  const [webHlth, mobHlth] = await Promise.all([webHlthRes.json(), mobHlthRes.json()]);
  assert.equal(webHlth.isCombined, true);
  assert.equal(webHlth.plantsHealth.length, 2);
  assert.equal(mobHlth.plantsHealth.length, 2);
  const sns = mobHlth.plantsHealth.map((p) => p.inverter?.deviceSN).sort();
  assert.deepEqual(sns, ["SN-ALPHA-01", "SN-BETA-02"]);
  assert.ok(Array.isArray(mobHlth.combinedAlarms) && mobHlth.combinedAlarms.some((a) => a.stationId === PLANT_1_ID));

  // 6. Module 4 (Savings) — Combined financial KPIs + per-plant INR & share split
  const savRes = await fetch(`${baseUrl}/api/fleet/savings?context=combined`);
  assert.equal(savRes.status, 200);
  const sav = await savRes.json();
  assert.equal(sav.currency, "INR");
  assert.equal(sav.plantsContribution.length, 2);
  assert.ok(sav.payback.lcoeInrPerKwh != null && sav.payback.lcoeInrPerKwh > 0);
  assert.ok(sav.payback.netProfit10YrInr != null);
  assert.ok(sav.payback.estimatedYears != null && sav.payback.estimatedYears > 0);
  const tariffsSeen = sav.plantsContribution.map((p) => p.tariffPerKwh).sort((a, b) => a - b);
  assert.deepEqual(tariffsSeen, [8.5, 10]);

  // 7. Station Rename via Website & Mobile endpoints
  const renMobRes = await fetch(`${baseUrl}/api/app/v2/accounts/rename`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ stationId: PLANT_2_ID, plantName: "Office Roof 5kW" }),
  });
  assert.equal(renMobRes.status, 200);

  const renWebRes = await fetch(`${baseUrl}/api/accounts/rename`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stationId: PLANT_1_ID, plantName: "Home North Roof" }),
  });
  assert.equal(renWebRes.status, 200);

  const postRenOv = await (await fetch(`${baseUrl}/api/fleet/overview?context=combined`)).json();
  const names = postRenOv.plantsBreakdown.map((p) => p.plantName).sort();
  assert.deepEqual(names, ["Home North Roof", "Office Roof 5kW"]);

  // 8. Self-Resolving "Come & Go" Incident Lifecycle & Expo DISMISS Push Dispatch
  const regPushRes = await fetch(`${baseUrl}/api/app/v2/notifications/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({
      expoPushToken: "ExponentPushToken[dual-id-pixel]",
      platform: "android",
      deviceLabel: "Dual Pixel",
      lang: "en",
      enabled: true,
    }),
  });
  assert.equal(regPushRes.status, 200);

  const alertStateStore = require(path.join(ROOT_DIR, "apps", "server", "src", "notifications", "alertStateStore.js"));
  const alertEngine = require(path.join(ROOT_DIR, "apps", "server", "src", "notifications", "alertEngine.js"));

  const st = alertStateStore.loadAlertState();
  const openedAtMs = Date.now();
  alertStateStore.upsertActiveIncident(st, {
    incidentId: `grid_cut:${PLANT_1_ID}`,
    profileId,
    stationId: PLANT_1_ID,
    plantName: "Home North Roof",
    type: "GRID_CUT",
    severity: "critical",
    titleEn: "Grid Cut Detected",
    bodyEn: "No AC grid power on Home North Roof",
    openedAtMs,
  });
  alertStateStore.upsertActiveIncident(st, {
    incidentId: `panel_wash:${PLANT_2_ID}`,
    profileId,
    stationId: PLANT_2_ID,
    plantName: "Office Roof 5kW",
    type: "PANEL_WASH",
    severity: "warning",
    titleEn: "Panels Need Wash",
    bodyEn: "Dust loss detected on Office Roof 5kW",
    openedAtMs,
  });
  alertStateStore.saveAlertState(st);

  // Confirm active incidents surface across fleet overview, fleet incidents, and mobile notification history
  const [incRes, histPushRes] = await Promise.all([
    fetch(`${baseUrl}/api/fleet/incidents`),
    fetch(`${baseUrl}/api/app/v2/notifications/history`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    }),
  ]);
  const [incJson, histPushJson] = await Promise.all([incRes.json(), histPushRes.json()]);
  const initialIncList = incJson.activeIncidents || incJson.incidents || [];
  assert.ok(initialIncList.some((i) => i.incidentId === `grid_cut:${PLANT_1_ID}`), "Missing grid_cut incident");
  assert.ok(initialIncList.some((i) => i.incidentId === `panel_wash:${PLANT_2_ID}`), "Missing panel_wash incident");
  assert.equal(histPushJson.activeIncidents.length, 2);

  // Wash Plant 2 -> auto-resolves panel_wash:PLANT_2_ID and sends DISMISS push frame
  capturedPushBatches.length = 0;
  const washRes = await fetch(`${baseUrl}/api/settings/clean-panels`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "add", dateYmd: testTodayYmd, stationId: PLANT_2_ID }),
  });
  assert.equal(washRes.status, 200);

  // Give fire-and-forget resolveAndDismissIncidents a brief tick to finish outbound push POST
  await new Promise((r) => setTimeout(r, 40));

  const postWashInc = await (await fetch(`${baseUrl}/api/fleet/incidents`)).json();
  const postWashList = postWashInc.activeIncidents || postWashInc.incidents || [];
  assert.equal(
    postWashList.some((i) => i.incidentId === `panel_wash:${PLANT_2_ID}`),
    false,
    "panel_wash incident must auto-resolve after panel wash"
  );
  assert.equal(
    postWashList.some((i) => i.incidentId === `grid_cut:${PLANT_1_ID}`),
    true,
    "Unrelated plant grid_cut incident must stay active"
  );
  const washDismissSent = capturedPushBatches
    .flat()
    .some((msg) => msg?.data?.action === "DISMISS" && msg?.data?.incidentId === `panel_wash:${PLANT_2_ID}`);
  assert.ok(washDismissSent, "Expected outbound Expo DISMISS push payload for washed plant");

  // Resolve grid outage -> grid_cut:PLANT_1_ID disappears everywhere + DISMISS push sent
  capturedPushBatches.length = 0;
  await alertEngine.resolveAndDismissIncidents({
    incidentIds: [`grid_cut:${PLANT_1_ID}`],
    profileId,
    reasonEn: "Grid power restored",
    reasonHi: "ग्रिड बिजली वापस आ गई",
  });

  const finalIncJson = await (await fetch(`${baseUrl}/api/fleet/incidents`)).json();
  const finalIncList = finalIncJson.activeIncidents || finalIncJson.incidents || [];
  assert.equal(finalIncList.length, 0);
  const gridDismissSent = capturedPushBatches
    .flat()
    .some((msg) => msg?.data?.action === "DISMISS" && msg?.data?.incidentId === `grid_cut:${PLANT_1_ID}`);
  assert.ok(gridDismissSent, "Expected outbound Expo DISMISS push payload for resolved grid outage");
});
