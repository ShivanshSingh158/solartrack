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

let tempDataDir = null;
let alertEngine;
let alertStateStore;
let pushRegistryStore;
let expoPushClient;

const YMD = "2026-11-28";

function makeIstClock(hour, minute, ymd = YMD) {
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  const ms = Date.parse(`${ymd}T${hh}:${mm}:00+05:30`);
  return {
    nowMs: ms,
    istClock: {
      ymd,
      hour,
      minute,
      minutesSinceMidnight: hour * 60 + minute,
      clockLabel: `${hh}:${mm}`,
    },
  };
}

function makeSnapshot({
  stationId = "st-1",
  liveKw = 0,
  realTodayKwh = 0,
  expectedKw = 0,
  expectedFullDayKwh = 14.5,
  cloudCover = 10,
  gtiNow = 0,
  sunrise = "06:30",
  sunset = "17:20",
  deviceState = 1,
  lastUpdateDate = `${YMD} 12:00:00`,
  isHardwareLive = true,
  rVolt = 232,
  rFreq = 50.0,
  invTemp = 36,
  boostTemp = 39,
  isoResistance = 6.0,
  elecAgeMs = 0,
  alarms = [],
  activeGridDropAlarm = null,
  upstreamAuthError = false,
  upstreamNetworkError = false,
  nowMs = Date.parse(`${YMD}T12:00:00+05:30`),
} = {}) {
  return {
    errno: 0,
    stationId,
    upstreamAuthError,
    upstreamNetworkError,
    weather: {
      todayForecast: {
        sunrise,
        sunset,
        expectedYieldKwh: expectedFullDayKwh,
      },
      current: {
        cloudCover,
        globalTiltedIrradiance: gtiNow,
      },
    },
    alignment: {
      calcKwNow: expectedKw,
      calcFullDayKwh: expectedFullDayKwh,
    },
    waaree: {
      isHardwareLive,
      inBackoff: false,
      flow: {
        result: {
          status: {
            state: deviceState,
            yieldToday: realTodayKwh,
            lastUpdateDate,
          },
          node: {
            device: { power: { value: liveKw } },
          },
        },
      },
      summary: {
        generationToday: realTodayKwh,
        hardwareTodayKwh: realTodayKwh,
        flowYieldTodayRaw: realTodayKwh,
      },
    },
    realElectrical: {
      timestamp: nowMs - elecAgeMs,
      grid: { r: { volt: rVolt, freqHz: rFreq } },
      temperatures: { invTemp, boostTemp },
      safety: { isoResistance },
    },
    alarms: {
      alarms,
      activeGridDropAlarm,
    },
  };
}

function defaultSettings(overrides = {}) {
  return {
    tariffPerKwh: 7.35,
    offlineDelayMinutes: 30,
    underperformanceThresholdPct: 82,
    alertOfflineDelay: true,
    alertMorningYield: true,
    alertVoltageSpike: true,
    alertUnderperformance: false,
    alertSunsetSummary: true,
    alertPreMidnightWifi: true,
    ...overrides,
  };
}

before(() => {
  tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "solartrack-alert-unit-"));
  process.env.SOLAR_DATA_DIR = tempDataDir;
  alertEngine = require(path.join(ROOT_DIR, "apps", "server", "src", "notifications", "alertEngine.js"));
  alertStateStore = require(path.join(ROOT_DIR, "apps", "server", "src", "notifications", "alertStateStore.js"));
  pushRegistryStore = require(path.join(ROOT_DIR, "apps", "server", "src", "notifications", "pushRegistryStore.js"));
  expoPushClient = require(path.join(ROOT_DIR, "apps", "server", "src", "notifications", "expoPushClient.js"));
});

after(() => {
  if (tempDataDir && fs.existsSync(tempDataDir)) {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
  delete process.env.SOLAR_DATA_DIR;
});

test("Night sleep suppression emits zero false offline or voltage alerts at 23:45 IST", () => {
  const state = alertStateStore.createEmptyAlertState();
  const { nowMs, istClock } = makeIstClock(23, 45);
  const snap = makeSnapshot({
    nowMs,
    deviceState: 0,
    lastUpdateDate: "5 hours ago",
    isHardwareLive: false,
    rVolt: 0,
    expectedKw: 0,
  });

  const res = alertEngine.evaluateAlertsFromState({
    profiles: [{ profileId: "p1", plants: [{ stationId: "st-1", plantName: "Home Solar" }] }],
    snapshotsByStation: new Map([["st-1", snap]]),
    settings: defaultSettings(),
    state,
    istClock,
    nowMs,
  });

  assert.equal(res.alertsByProfile.length, 0);
});

test("Daytime Wi-Fi outage uses 2-tick/3-min hysteresis, ignores grid cuts and cloud errors, and suppresses duplicates", () => {
  const state = alertStateStore.createEmptyAlertState();
  const profiles = [{ profileId: "p1", plants: [{ stationId: "st-1", plantName: "Home Solar" }] }];

  // Tick 1 (11:00 IST): Stale 45m, ONLINE -> SUSPECT (no alert yet)
  const t1 = makeIstClock(11, 0);
  const s1 = makeSnapshot({
    nowMs: t1.nowMs,
    deviceState: 1,
    lastUpdateDate: `${YMD} 10:15:00`,
    expectedKw: 2.1,
    liveKw: 0,
  });
  const r1 = alertEngine.evaluateAlertsFromState({
    profiles,
    snapshotsByStation: new Map([["st-1", s1]]),
    settings: defaultSettings(),
    state,
    istClock: t1.istClock,
    nowMs: t1.nowMs,
  });
  assert.equal(r1.alertsByProfile.length, 0);
  assert.equal(state.stations["st-1"].wifiState, "SUSPECT");

  // Tick 2 (11:04 IST, 4 min later): Confirmed WIFI_OUTAGE
  const t2 = makeIstClock(11, 4);
  const s2 = makeSnapshot({
    nowMs: t2.nowMs,
    deviceState: 1,
    lastUpdateDate: `${YMD} 10:15:00`,
    expectedKw: 2.2,
    liveKw: 0,
  });
  const r2 = alertEngine.evaluateAlertsFromState({
    profiles,
    snapshotsByStation: new Map([["st-1", s2]]),
    settings: defaultSettings(),
    state,
    istClock: t2.istClock,
    nowMs: t2.nowMs,
  });
  assert.equal(r2.alertsByProfile[0]?.alerts.length, 1);
  assert.equal(r2.alertsByProfile[0].alerts[0].type, "WIFI_OUTAGE");
  assert.equal(r2.alertsByProfile[0].alerts[0].screen, "diagnostics");
  assert.equal(state.stations["st-1"].wifiState, "ALERTED");

  // Tick 3 (11:10 IST): Still offline -> no duplicate spam
  const t3 = makeIstClock(11, 10);
  const r3 = alertEngine.evaluateAlertsFromState({
    profiles,
    snapshotsByStation: new Map([["st-1", s2]]),
    settings: defaultSettings(),
    state,
    istClock: t3.istClock,
    nowMs: t3.nowMs,
  });
  assert.equal(r3.alertsByProfile.length, 0);

  // Separate check: Grid cut must NOT raise WIFI_OUTAGE
  const gridState = alertStateStore.createEmptyAlertState();
  for (const min of [0, 5]) {
    const tk = makeIstClock(12, min);
    const sg = makeSnapshot({
      stationId: "st-grid",
      nowMs: tk.nowMs,
      deviceState: 0,
      lastUpdateDate: `${YMD} 11:10:00`,
      expectedKw: 2.3,
      rVolt: 155,
      liveKw: 0,
    });
    const rg = alertEngine.evaluateAlertsFromState({
      profiles: [{ profileId: "p1", plants: [{ stationId: "st-grid", plantName: "Grid Plant" }] }],
      snapshotsByStation: new Map([["st-grid", sg]]),
      settings: defaultSettings(),
      state: gridState,
      istClock: tk.istClock,
      nowMs: tk.nowMs,
    });
    const types = (rg.alertsByProfile[0]?.alerts || []).map((a) => a.type);
    assert.ok(!types.includes("WIFI_OUTAGE"), "Grid power cut must not be mislabeled as Wi-Fi outage");
    if (min === 5) assert.ok(types.includes("GRID_ABNORMALITY"));
  }

  // Separate check: Waaree API network outage must NOT trigger WIFI_OUTAGE
  const netState = alertStateStore.createEmptyAlertState();
  for (const min of [0, 5]) {
    const tn = makeIstClock(13, min);
    const sn = makeSnapshot({
      stationId: "st-net",
      nowMs: tn.nowMs,
      lastUpdateDate: "2 hours ago",
      expectedKw: 2.0,
      upstreamNetworkError: true,
    });
    const rn = alertEngine.evaluateAlertsFromState({
      profiles: [{ profileId: "p1", plants: [{ stationId: "st-net", plantName: "API Down" }] }],
      snapshotsByStation: new Map([["st-net", sn]]),
      settings: defaultSettings(),
      state: netState,
      istClock: tn.istClock,
      nowMs: tn.nowMs,
    });
    assert.equal(rn.alertsByProfile.length, 0);
  }
});

test("Post-sunset real generation fires once after sunset, holds during Wi-Fi outage until reconnect, and consolidates multi-plant fleet", () => {
  const settings = defaultSettings();

  // Case A: Midday -> never fires early
  const stDay = alertStateStore.createEmptyAlertState();
  const tMid = makeIstClock(15, 0);
  const resMid = alertEngine.evaluateAlertsFromState({
    profiles: [{ profileId: "p1", plants: [{ stationId: "s1", plantName: "Home 1" }] }],
    snapshotsByStation: new Map([
      [
        "s1",
        makeSnapshot({
          stationId: "s1",
          nowMs: tMid.nowMs,
          liveKw: 1.4,
          realTodayKwh: 10.5,
          lastUpdateDate: `${YMD} 14:58:00`,
        }),
      ],
    ]),
    settings,
    state: stDay,
    istClock: tMid.istClock,
    nowMs: tMid.nowMs,
  });
  assert.equal(resMid.alertsByProfile.length, 0);

  // Case B: Multi-plant fleet consolidated into 1 notification after sunset+20m (17:45 IST)
  const tDusk = makeIstClock(17, 45);
  const resFleet = alertEngine.evaluateAlertsFromState({
    profiles: [
      {
        profileId: "p1",
        plants: [
          { stationId: "s1", plantName: "Home" },
          { stationId: "s2", plantName: "Studio" },
        ],
      },
    ],
    snapshotsByStation: new Map([
      [
        "s1",
        makeSnapshot({
          stationId: "s1",
          nowMs: tDusk.nowMs,
          liveKw: 0,
          realTodayKwh: 9.2,
          lastUpdateDate: `${YMD} 17:30:00`,
          isHardwareLive: true,
        }),
      ],
      [
        "s2",
        makeSnapshot({
          stationId: "s2",
          nowMs: tDusk.nowMs,
          liveKw: 0,
          realTodayKwh: 6.4,
          lastUpdateDate: `${YMD} 17:30:00`,
          isHardwareLive: true,
        }),
      ],
    ]),
    settings,
    state: stDay,
    istClock: tDusk.istClock,
    nowMs: tDusk.nowMs,
  });
  assert.equal(resFleet.alertsByProfile.length, 1);
  assert.equal(resFleet.alertsByProfile[0].alerts.length, 1);
  const sumAlert = resFleet.alertsByProfile[0].alerts[0];
  assert.equal(sumAlert.type, "POST_SUNSET_REAL_GENERATION");
  assert.equal(sumAlert.screen, "history");
  assert.match(sumAlert.copyEn.body, /15\.60 kWh/);

  // Re-running later the same evening never sends a duplicate summary
  const tNight = makeIstClock(19, 0);
  const resDup = alertEngine.evaluateAlertsFromState({
    profiles: [
      {
        profileId: "p1",
        plants: [
          { stationId: "s1", plantName: "Home" },
          { stationId: "s2", plantName: "Studio" },
        ],
      },
    ],
    snapshotsByStation: new Map([
      [
        "s1",
        makeSnapshot({
          stationId: "s1",
          nowMs: tNight.nowMs,
          realTodayKwh: 9.2,
          lastUpdateDate: `${YMD} 17:30:00`,
          isHardwareLive: true,
        }),
      ],
    ]),
    settings,
    state: stDay,
    istClock: tNight.istClock,
    nowMs: tNight.nowMs,
  });
  assert.equal(resDup.alertsByProfile.length, 0);

  // Case C: Deferred release when Wi-Fi was offline at sunset and reconnects at 21:15 IST
  const stLate = alertStateStore.createEmptyAlertState();
  const t1800 = makeIstClock(18, 0);
  const resHeld = alertEngine.evaluateAlertsFromState({
    profiles: [{ profileId: "p2", plants: [{ stationId: "s-late", plantName: "Roof" }] }],
    snapshotsByStation: new Map([
      [
        "s-late",
        makeSnapshot({
          stationId: "s-late",
          nowMs: t1800.nowMs,
          realTodayKwh: 11.8,
          isHardwareLive: false,
          lastUpdateDate: `${YMD} 12:00:00`,
        }),
      ],
    ]),
    settings,
    state: stLate,
    istClock: t1800.istClock,
    nowMs: t1800.nowMs,
  });
  assert.equal(resHeld.alertsByProfile.length, 0);

  const t2115 = makeIstClock(21, 15);
  const resReleased = alertEngine.evaluateAlertsFromState({
    profiles: [{ profileId: "p2", plants: [{ stationId: "s-late", plantName: "Roof" }] }],
    snapshotsByStation: new Map([
      [
        "s-late",
        makeSnapshot({
          stationId: "s-late",
          nowMs: t2115.nowMs,
          realTodayKwh: 11.8,
          isHardwareLive: true,
          lastUpdateDate: `${YMD} 21:10:00`,
        }),
      ],
    ]),
    settings,
    state: stLate,
    istClock: t2115.istClock,
    nowMs: t2115.nowMs,
  });
  assert.equal(resReleased.alertsByProfile[0]?.alerts[0]?.type, "POST_SUNSET_REAL_GENERATION");
  assert.match(resReleased.alertsByProfile[0].alerts[0].copyEn.body, /11\.80 kWh/);
});

test("Pre-midnight Wi-Fi rescue ignores 0-kWh rainy synced days and fires only when dongle stayed stale", () => {
  const settings = defaultSettings();
  const tLate = makeIstClock(23, 0);

  // Synced today with 0 kWh (heavy monsoon overcast) -> zero alert
  const stRain = alertStateStore.createEmptyAlertState();
  const rainRes = alertEngine.evaluateAlertsFromState({
    profiles: [{ profileId: "p1", plants: [{ stationId: "s1", plantName: "Rain Plant" }] }],
    snapshotsByStation: new Map([
      [
        "s1",
        makeSnapshot({
          stationId: "s1",
          nowMs: tLate.nowMs,
          deviceState: 1,
          lastUpdateDate: `${YMD} 17:40:00`,
          realTodayKwh: 0,
          isHardwareLive: true,
        }),
      ],
    ]),
    settings,
    state: stRain,
    istClock: tLate.istClock,
    nowMs: tLate.nowMs,
  });
  assert.equal(rainRes.alertsByProfile.length, 0);

  // Never synced today -> fires PRE_MIDNIGHT_WIFI_WARN once
  const stStale = alertStateStore.createEmptyAlertState();
  const staleRes = alertEngine.evaluateAlertsFromState({
    profiles: [{ profileId: "p1", plants: [{ stationId: "s1", plantName: "Offline Plant" }] }],
    snapshotsByStation: new Map([
      [
        "s1",
        makeSnapshot({
          stationId: "s1",
          nowMs: tLate.nowMs,
          deviceState: 0,
          lastUpdateDate: "2026-11-27 16:00:00",
          realTodayKwh: 0,
          isHardwareLive: false,
        }),
      ],
    ]),
    settings,
    state: stStale,
    istClock: tLate.istClock,
    nowMs: tLate.nowMs,
  });
  assert.equal(staleRes.alertsByProfile[0]?.alerts[0]?.type, "PRE_MIDNIGHT_WIFI_WARN");
});

test("Inverter faults, voltage spikes, insulation faults, dawn failure, sustained clear-sky underperformance, and auth expiry trigger strictly on confirmed abnormalities", () => {
  const settings = defaultSettings({ alertUnderperformance: true });

  // 1. Hardware fault alarm + voltage spike + low insulation
  const st = alertStateStore.createEmptyAlertState();
  const profiles = [{ profileId: "p1", plants: [{ stationId: "s1", plantName: "Roof" }] }];
  const t1 = makeIstClock(12, 0);
  const t2 = makeIstClock(12, 5);

  const sFault1 = makeSnapshot({
    stationId: "s1",
    nowMs: t1.nowMs,
    rVolt: 276,
    isoResistance: 0.25,
    expectedKw: 2.5,
    liveKw: 1.0,
    lastUpdateDate: `${YMD} 11:59:00`,
    alarms: [{ code: 4002, content: "DC Bus Overvoltage", time: "11:59", isRecent: true, isGridDrop: false }],
  });
  const sFault2 = makeSnapshot({
    stationId: "s1",
    nowMs: t2.nowMs,
    rVolt: 278,
    isoResistance: 0.22,
    expectedKw: 2.5,
    liveKw: 1.0,
    lastUpdateDate: `${YMD} 12:04:00`,
    alarms: [{ code: 4002, content: "DC Bus Overvoltage", time: "11:59", isRecent: true, isGridDrop: false }],
  });

  const out1 = alertEngine.evaluateAlertsFromState({
    profiles,
    snapshotsByStation: new Map([["s1", sFault1]]),
    settings,
    state: st,
    istClock: t1.istClock,
    nowMs: t1.nowMs,
  });
  assert.deepEqual(
    out1.alertsByProfile[0].alerts.map((a) => a.type),
    ["INVERTER_FAULT"]
  );

  const out2 = alertEngine.evaluateAlertsFromState({
    profiles,
    snapshotsByStation: new Map([["s1", sFault2]]),
    settings,
    state: st,
    istClock: t2.istClock,
    nowMs: t2.nowMs,
  });
  const types2 = out2.alertsByProfile[0].alerts.map((a) => a.type).sort();
  assert.deepEqual(types2, ["THERMAL_ISO_FAULT", "VOLTAGE_SPIKE"]);

  // 2. Dawn wake-up failure (bright irradiance >= 200 W/m2 in morning window, 0 W twice)
  const stDawn = alertStateStore.createEmptyAlertState();
  for (const m of [50, 55]) {
    const tk = makeIstClock(7, m);
    const sd = makeSnapshot({
      stationId: "s1",
      nowMs: tk.nowMs,
      gtiNow: 360,
      liveKw: 0,
      realTodayKwh: 0,
      lastUpdateDate: `${YMD} 07:${m}:00`,
    });
    const res = alertEngine.evaluateAlertsFromState({
      profiles,
      snapshotsByStation: new Map([["s1", sd]]),
      settings,
      state: stDawn,
      istClock: tk.istClock,
      nowMs: tk.nowMs,
    });
    if (m === 50) assert.equal(res.alertsByProfile.length, 0);
    if (m === 55) assert.equal(res.alertsByProfile[0]?.alerts[0]?.type, "DAWN_WAKE_FAILURE");
  }

  // 3. Sustained clear-sky underperformance requires 6 ticks (30 min) and skips cloudy days
  const stUnder = alertStateStore.createEmptyAlertState();
  for (let i = 0; i < 6; i++) {
    const tk = makeIstClock(12, i * 5);
    const su = makeSnapshot({
      stationId: "s1",
      nowMs: tk.nowMs,
      cloudCover: 8,
      expectedKw: 2.5,
      liveKw: 1.1,
      lastUpdateDate: `${YMD} 12:${String(i * 5).padStart(2, "0")}:00`,
    });
    const res = alertEngine.evaluateAlertsFromState({
      profiles,
      snapshotsByStation: new Map([["s1", su]]),
      settings,
      state: stUnder,
      istClock: tk.istClock,
      nowMs: tk.nowMs,
    });
    if (i < 5) {
      assert.equal(res.alertsByProfile.length, 0);
    } else {
      assert.equal(res.alertsByProfile[0]?.alerts[0]?.type, "SEVERE_UNDERPERFORMANCE");
    }
  }

  // 4. Upstream auth error guard triggers AUTH_RELOGIN_REQUIRED after 2 ticks
  const stAuth = alertStateStore.createEmptyAlertState();
  for (const m of [0, 5]) {
    const tk = makeIstClock(10, m);
    const sa = makeSnapshot({
      stationId: "s1",
      nowMs: tk.nowMs,
      upstreamAuthError: true,
    });
    const res = alertEngine.evaluateAlertsFromState({
      profiles,
      snapshotsByStation: new Map([["s1", sa]]),
      settings,
      state: stAuth,
      istClock: tk.istClock,
      nowMs: tk.nowMs,
    });
    if (m === 0) assert.equal(res.alertsByProfile.length, 0);
    if (m === 5) assert.equal(res.alertsByProfile[0]?.alerts[0]?.type, "AUTH_RELOGIN_REQUIRED");
  }
});

test("ExpoPushClient prunes DeviceNotRegistered tokens both immediately and via delayed receipt check", async () => {
  pushRegistryStore.upsertPushDevice({
    profileId: "p-rec",
    expoPushToken: "ExponentPushToken[live-token]",
    lang: "en",
  });
  pushRegistryStore.upsertPushDevice({
    profileId: "p-rec",
    expoPushToken: "ExponentPushToken[dead-immediate]",
    lang: "en",
  });
  pushRegistryStore.upsertPushDevice({
    profileId: "p-rec",
    expoPushToken: "ExponentPushToken[dead-receipt]",
    lang: "hi",
  });

  const sendOut = await expoPushClient.sendExpoPushMessages(
    [
      { to: "ExponentPushToken[live-token]", title: "A", body: "B" },
      { to: "ExponentPushToken[dead-immediate]", title: "A", body: "B" },
      { to: "ExponentPushToken[dead-receipt]", title: "A", body: "B" },
    ],
    {
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          data: [
            { status: "ok", id: "tkt-live" },
            { status: "error", details: { error: "DeviceNotRegistered" } },
            { status: "ok", id: "tkt-dead-later" },
          ],
        }),
      }),
    }
  );

  assert.equal(sendOut.sentCount, 2);
  assert.equal(sendOut.errorCount, 1);
  assert.deepEqual(sendOut.deadTokens, ["ExponentPushToken[dead-immediate]"]);
  assert.equal(pushRegistryStore.getActiveDevicesForProfile("p-rec").length, 2);

  // Persist pending tickets and run delayed receipt check 20 min later
  const st = alertStateStore.loadAlertState();
  alertStateStore.enqueuePendingTickets(
    st,
    sendOut.tickets.map((t) => ({ ...t, sentAtMs: Date.now() - 20 * 60 * 1000 }))
  );
  alertStateStore.saveAlertState(st);

  const recOut = await expoPushClient.checkPendingExpoReceipts(Date.now(), {
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        data: {
          "tkt-live": { status: "ok" },
          "tkt-dead-later": { status: "error", details: { error: "DeviceNotRegistered" } },
        },
      }),
    }),
  });

  assert.equal(recOut.checked, 2);
  assert.equal(recOut.pruned, 1);
  const remaining = pushRegistryStore.getActiveDevicesForProfile("p-rec");
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].expoPushToken, "ExponentPushToken[live-token]");
});

test("Night, stale Wi-Fi outage, and grid-cut state=3 never trigger false INVERTER_FAULT; confirmed daytime state=3 does", () => {
  const settings = defaultSettings();
  const state = alertStateStore.createEmptyAlertState();
  const profiles = [{ profileId: "p-fault", plants: [{ stationId: "st-fault", plantName: "Rooftop" }] }];

  // 1. Pre-sunrise 05:56 AM with deviceState: 3 -> must NOT fire INVERTER_FAULT
  const c1 = makeIstClock(5, 56, "2026-11-29");
  const preDawnSnap = makeSnapshot({
    stationId: "st-fault",
    lastUpdateDate: "2026-11-29 05:55:00",
    deviceState: 3,
    liveKw: 0,
    realTodayKwh: 0,
    nowMs: c1.nowMs,
  });
  const nightRes = alertEngine.evaluateAlertsFromState({
    profiles,
    snapshotsByStation: new Map([["st-fault", preDawnSnap]]),
    settings,
    state,
    istClock: c1.istClock,
    nowMs: c1.nowMs,
  });
  assert.deepEqual(nightRes.alertsByProfile, []);

  // 2. Daytime Wi-Fi outage (stale packet 65 min old, deviceState: 3) -> must NOT fire INVERTER_FAULT
  const c2 = makeIstClock(11, 25, "2026-11-29");
  const staleSnap = makeSnapshot({
    stationId: "st-fault",
    lastUpdateDate: "2026-11-29 10:20:00",
    deviceState: 3,
    liveKw: 0,
    realTodayKwh: 3.2,
    nowMs: c2.nowMs,
  });
  const staleRes = alertEngine.evaluateAlertsFromState({
    profiles,
    snapshotsByStation: new Map([["st-fault", staleSnap]]),
    settings,
    state,
    istClock: c2.istClock,
    nowMs: c2.nowMs,
  });
  const staleTypes = staleRes.alertsByProfile.flatMap((g) => g.alerts.map((a) => a.type));
  assert.ok(!staleTypes.includes("INVERTER_FAULT"));

  // 3. Confirmed fresh daytime state=3 (live packet <= 5 min, no power, no grid cut) for 3 ticks -> fires INVERTER_FAULT
  const faultTypes = [];
  for (let i = 0; i < 3; i++) {
    const min = 10 + i * 5;
    const c3 = makeIstClock(12, min, "2026-11-29");
    const freshFaultSnap = makeSnapshot({
      stationId: "st-fault",
      lastUpdateDate: `2026-11-29 12:${String(min).padStart(2, "0")}:00`,
      deviceState: 3,
      liveKw: 0,
      realTodayKwh: 3.2,
      rVolt: 232,
      nowMs: c3.nowMs,
    });
    const r = alertEngine.evaluateAlertsFromState({
      profiles,
      snapshotsByStation: new Map([["st-fault", freshFaultSnap]]),
      settings,
      state,
      istClock: c3.istClock,
      nowMs: c3.nowMs,
    });
    if (r.alertsByProfile.length > 0) {
      faultTypes.push(...r.alertsByProfile.flatMap((g) => g.alerts.map((a) => a.type)));
    }
  }
  assert.ok(faultTypes.includes("INVERTER_FAULT"));
});

test("Wi-Fi restored and Grid restored notifications fire cleanly after confirmed outages without spam", () => {
  const settings = defaultSettings();
  const state = alertStateStore.createEmptyAlertState();
  const profiles = [{ profileId: "p1", plants: [{ stationId: "st-rec", plantName: "Roof Solar" }] }];

  // 1. Trigger WIFI_OUTAGE across 2 suspect ticks (11:00 -> 11:04 IST)
  for (const min of [0, 4]) {
    const tk = makeIstClock(11, min);
    alertEngine.evaluateAlertsFromState({
      profiles,
      snapshotsByStation: new Map([
        [
          "st-rec",
          makeSnapshot({
            stationId: "st-rec",
            nowMs: tk.nowMs,
            deviceState: 1,
            lastUpdateDate: `${YMD} 10:15:00`,
            expectedKw: 2.1,
            liveKw: 0,
            realTodayKwh: 4.1,
          }),
        ],
      ]),
      settings,
      state,
      istClock: tk.istClock,
      nowMs: tk.nowMs,
    });
  }
  assert.equal(state.stations["st-rec"].wifiAwaitingRestore, true);

  // Tick at 11:46: First healthy reading -> waits for 2-tick hysteresis
  const rTick1 = makeIstClock(11, 46);
  const resW1 = alertEngine.evaluateAlertsFromState({
    profiles,
    snapshotsByStation: new Map([
      [
        "st-rec",
        makeSnapshot({
          stationId: "st-rec",
          nowMs: rTick1.nowMs,
          deviceState: 1,
          lastUpdateDate: `${YMD} 11:45:00`,
          expectedKw: 2.2,
          liveKw: 1.95,
          realTodayKwh: 5.8,
        }),
      ],
    ]),
    settings,
    state,
    istClock: rTick1.istClock,
    nowMs: rTick1.nowMs,
  });
  assert.equal(resW1.alertsByProfile.length, 0);

  // Tick at 11:50: Second healthy reading -> emits WIFI_RESTORED once with duration & synced kWh
  const rTick2 = makeIstClock(11, 50);
  const resW2 = alertEngine.evaluateAlertsFromState({
    profiles,
    snapshotsByStation: new Map([
      [
        "st-rec",
        makeSnapshot({
          stationId: "st-rec",
          nowMs: rTick2.nowMs,
          deviceState: 1,
          lastUpdateDate: `${YMD} 11:49:00`,
          expectedKw: 2.2,
          liveKw: 2.05,
          realTodayKwh: 6.2,
        }),
      ],
    ]),
    settings,
    state,
    istClock: rTick2.istClock,
    nowMs: rTick2.nowMs,
  });
  const wifiAlert = resW2.alertsByProfile[0]?.alerts?.[0];
  assert.equal(wifiAlert?.type, "WIFI_RESTORED");
  assert.match(wifiAlert?.copyEn.body || "", /46 min/);
  assert.match(wifiAlert?.copyEn.body || "", /6\.20 kWh synced/);
  assert.equal(state.stations["st-rec"].wifiAwaitingRestore, false);

  // Next healthy tick (11:55): zero duplicate WIFI_RESTORED
  const rTick3 = makeIstClock(11, 55);
  const resW3 = alertEngine.evaluateAlertsFromState({
    profiles,
    snapshotsByStation: new Map([
      [
        "st-rec",
        makeSnapshot({
          stationId: "st-rec",
          nowMs: rTick3.nowMs,
          deviceState: 1,
          lastUpdateDate: `${YMD} 11:54:00`,
          expectedKw: 2.2,
          liveKw: 2.1,
          realTodayKwh: 6.5,
        }),
      ],
    ]),
    settings,
    state,
    istClock: rTick3.istClock,
    nowMs: rTick3.nowMs,
  });
  assert.equal(resW3.alertsByProfile.length, 0);

  // 2. Trigger GRID_ABNORMALITY then restore grid power
  for (const min of [10, 15]) {
    const gk = makeIstClock(13, min);
    alertEngine.evaluateAlertsFromState({
      profiles,
      snapshotsByStation: new Map([
        [
          "st-rec",
          makeSnapshot({
            stationId: "st-rec",
            nowMs: gk.nowMs,
            deviceState: 1,
            lastUpdateDate: `${YMD} 13:${min}:00`,
            expectedKw: 2.3,
            rVolt: 145,
            liveKw: 0,
            realTodayKwh: 8.1,
          }),
        ],
      ]),
      settings,
      state,
      istClock: gk.istClock,
      nowMs: gk.nowMs,
    });
  }
  assert.equal(state.stations["st-rec"].gridActive, true);

  let gridRestoredAlert = null;
  for (const min of [30, 35, 40]) {
    const rk = makeIstClock(13, min);
    const out = alertEngine.evaluateAlertsFromState({
      profiles,
      snapshotsByStation: new Map([
        [
          "st-rec",
          makeSnapshot({
            stationId: "st-rec",
            nowMs: rk.nowMs,
            deviceState: 1,
            lastUpdateDate: `${YMD} 13:${min}:00`,
            expectedKw: 2.3,
            rVolt: 234,
            liveKw: 1.88,
            realTodayKwh: 8.5,
          }),
        ],
      ]),
      settings,
      state,
      istClock: rk.istClock,
      nowMs: rk.nowMs,
    });
    const hit = (out.alertsByProfile[0]?.alerts || []).find((a) => a.type === "GRID_RESTORED");
    if (hit) {
      assert.equal(gridRestoredAlert, null, "GRID_RESTORED must fire only once");
      gridRestoredAlert = hit;
    }
  }
  assert.ok(gridRestoredAlert, "Expected GRID_RESTORED notification");
  assert.match(gridRestoredAlert.copyEn.body, /234V/);
  assert.match(gridRestoredAlert.copyEn.body, /1\.88 kW/);
});
