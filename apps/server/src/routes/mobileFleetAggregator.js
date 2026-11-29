const fs = require("fs");
const solarTruth = require("@solar-track/core/physics");
const {
  buildPhysicsModelForDate,
  buildSystemHealthReport,
  simulateMonthlyPaybackHorizon,
  computeDiscomCycleBreakdown,
  reconcilePeriodCashPnl,
  parseRawTelemetry,
} = require("@solar-track/core/analytics");
const {
  reconstructConfirmedGapCurve,
  lookupBridgedGapAtMinute,
} = require("@solar-track/core/intelligence");
const { buildCanonicalSolarSnapshot } = require("@solar-track/core/snapshot");
const {
  DAY_RAW_CACHE_FILE,
  DEVICE_LIST_CACHE_TTL_MS,
} = require("../config/env");
const {
  loadSettings,
  computeStationSetupStatus,
  getStationSettings,
  buildPhysicsArgsFromSettings,
} = require("../config/settingsStore");
const { loadHistoryCache, loadJsonFileSafe } = require("../storage/jsonFileStore");
const { stationSyncState, isBackoffActive } = require("../storage/memoryCaches");
const { getActiveIncidentsForProfile } = require("../notifications/alertStateStore");
const {
  IST_MONTH_SHORT,
  getISTClockSnapshot,
  shiftISTYmd,
  parseClockMins,
} = require("../time/istClock");
const {
  fetchWaareeMonthReportInternal,
  fetchWaareeYearReportInternal,
  fetchWaareeRawDayInternal,
  fetchWaareeDeviceListInternal,
  fetchWaareeAlarmsToday,
  extractMonthlyDays,
} = require("../waaree/endpoints");
const {
  getCachedDeviceRealAll,
  fetchDeviceRealAllWebSocket,
} = require("../waaree/deviceRealWebSocket");
const { fetchOpenMeteoDay } = require("../weather/historicalBackfill");
const { computeLiveAlignment } = require("../sync/alignment");
const { runSimultaneousSync } = require("../sync/syncCoordinator");
const { resolveAccountsForProfile } = require("../auth/appProfileStore");

const round2 = (v) => (Number.isFinite(Number(v)) ? parseFloat(Number(v).toFixed(2)) : 0);
const round1 = (v) => (Number.isFinite(Number(v)) ? parseFloat(Number(v).toFixed(1)) : 0);

function formatMinute12h(totalMin) {
  const m = Math.max(0, Math.min(1439, Math.round(totalMin)));
  const hh24 = Math.floor(m / 60);
  const mm = m % 60;
  const ampm = hh24 >= 12 ? "PM" : "AM";
  const hh12 = hh24 % 12 || 12;
  return `${hh12}:${String(mm).padStart(2, "0")} ${ampm}`;
}

function formatHm(totalMin) {
  const m = Math.max(0, Math.min(1439, Math.round(totalMin)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function parsePointMinutes(timeStr) {
  const m = String(timeStr || "").match(/(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*(am|pm))?/i);
  if (!m) return null;
  let hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const mer = m[3]?.toLowerCase();
  if (mer === "pm" && hh < 12) hh += 12;
  if (mer === "am" && hh === 12) hh = 0;
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return hh * 60 + mm;
}

/**
 * Flatten all plants belonging to an AppProfile's linked accounts.
 */
function resolveFleetPlants(profile) {
  const accounts = resolveAccountsForProfile(profile);
  const settings = loadSettings();
  const seen = new Set();
  const plants = [];
  for (const acc of accounts) {
    const accPlants = Array.isArray(acc.plants) ? acc.plants : [];
    for (const p of accPlants) {
      const sid = p?.stationID || p?.id;
      if (!sid || seen.has(sid)) continue;
      seen.add(sid);
      const customName = settings?.stations?.[sid]?.plantDisplayName;
      plants.push({
        stationId: sid,
        plantName: (customName || p.plantName || "Solar Station").trim(),
        rawPlantName: (p.plantName || "Solar Station").trim(),
        capacityKwp: parseFloat(p.capacity || "3.0") || 3.0,
        country: p.country || "India",
        createdDate: p.createdDate || "",
        accountId: acc.id,
        username: acc.username,
        token: acc.token || "",
      });
    }
  }
  return { accounts, plants };
}

/**
 * Narrow fleet plants down to either combined list or a specific station.
 */
function resolveContextPlants(fleetPlants, contextParam) {
  if (!Array.isArray(fleetPlants) || fleetPlants.length === 0) {
    return { targetPlants: [], isCombined: false, resolvedContext: "combined" };
  }
  const ctx = String(contextParam || "").trim();
  if (!ctx || ctx === "combined" || ctx === "all") {
    return {
      targetPlants: fleetPlants,
      isCombined: fleetPlants.length > 1,
      resolvedContext: fleetPlants.length > 1 ? "combined" : fleetPlants[0].stationId,
    };
  }
  const match = fleetPlants.find((p) => p.stationId === ctx);
  if (match) {
    return { targetPlants: [match], isCombined: false, resolvedContext: match.stationId };
  }
  return {
    targetPlants: fleetPlants,
    isCombined: fleetPlants.length > 1,
    resolvedContext: fleetPlants.length > 1 ? "combined" : fleetPlants[0].stationId,
  };
}

/**
 * Compute canonical Web-equivalent solar telemetry snapshot for one station.
 */
function isSecondaryFleetPlant(plant, fleetPlants) {
  return (
    Array.isArray(fleetPlants) &&
    fleetPlants.length > 1 &&
    fleetPlants[0]?.stationId &&
    plant?.stationId &&
    fleetPlants[0].stationId !== plant.stationId
  );
}

function resolvePlantDcCapacityKwp(plant, settings, fleetPlants) {
  const isSecondary = isSecondaryFleetPlant(plant, fleetPlants);
  const stationSettings = getStationSettings(
    settings,
    plant?.stationId,
    { ...plant, isSecondary },
    fleetPlants
  );
  if (Number(stationSettings?.dcCapacityKwp) > 0) {
    return Number(stationSettings.dcCapacityKwp);
  }
  return plant?.capacityKwp || Number(settings?.dcCapacityKwp) || 3.0;
}

function resolveScopedPlantSettings(plant, settings, { usePlantCapacityOverride = false, fleetPlants = [] } = {}) {
  const isSecondary = usePlantCapacityOverride || isSecondaryFleetPlant(plant, fleetPlants);
  const baseStation = getStationSettings(
    settings,
    plant?.stationId,
    { ...plant, isSecondary },
    fleetPlants
  );
  return { ...baseStation, isSecondary };
}

function computePlantCanonicalSummary(plant, snap, settings, options = {}) {
  if (!snap) return null;
  const w = snap.waaree || {};
  const sum = w.summary || {};
  try {
    const scoped = resolveScopedPlantSettings(plant, settings, options);
    const hasExplicitStationCap = Boolean(settings?.stations?.[plant?.stationId]?.dcCapacityKwp);
    const plantCap =
      plant?.capacityKwp || Number(sum.capacity) || Number(scoped?.dcCapacityKwp) || 3.0;
    const effectiveDcCap =
      options.usePlantCapacityOverride && !hasExplicitStationCap
        ? plantCap
        : Number(scoped?.dcCapacityKwp) || plantCap;
    const effectiveSettings = {
      ...scoped,
      dcCapacityKwp: effectiveDcCap,
      acInverterCapacityKw:
        options.usePlantCapacityOverride && !hasExplicitStationCap
          ? plantCap
          : Number(scoped?.acInverterCapacityKw) || effectiveDcCap,
      systemCapacity: effectiveDcCap,
      plantDisplayName: scoped?.plantDisplayName || plant?.plantName || settings?.plantDisplayName,
    };
    const summaryCap = effectiveSettings.dcCapacityKwp;
    return buildCanonicalSolarSnapshot({
      settings: effectiveSettings,
      weatherData: snap.weather || null,
      summaryData: {
        ...sum,
        capacity: String(summaryCap),
      },
      flowData: w.flow || null,
      monthDays: w.monthlyDays || [],
      prevMonthDays: w.prevMonthDays || [],
      todayRaw: w.todayRaw || [],
      yesterdayRaw: w.yesterdayRaw || [],
      lastSyncedDay: w.lastSyncedDay || null,
      intelligenceReport: snap.intelligenceReport || null,
      realElectrical: snap.realElectrical || null,
      alarms: w.alarms || null,
      commissioningYmd:
        effectiveSettings.commissioningDateOverride ||
        (plant?.createdDate ? String(plant.createdDate).slice(0, 10) : undefined),
    });
  } catch {
    return null;
  }
}

function resolvePlantEnergyTotals(plant, snap, settings, canonicalArg = null, options = {}) {
  const w = snap?.waaree || {};
  const sum = w.summary || {};
  const flowStatus = w.flow?.result?.status || {};
  const canonical = canonicalArg ?? computePlantCanonicalSummary(plant, snap, settings, options);
  const canonicalTodayKwh = Number(canonical?.today?.displayKwh ?? 0);
  const todayKwh = round2(
    Math.max(
      Number(sum.generationToday ?? 0),
      Number(sum.hardwareTodayKwh ?? 0),
      Number(sum.flowYieldTodayRaw ?? 0),
      parseFloat(flowStatus.yieldToday || "0") || 0,
      Number.isFinite(canonicalTodayKwh) ? canonicalTodayKwh : 0
    )
  );
  const yesterdayKwh = round2(canonical?.yesterday?.displayKwh ?? sum.generationYesterday ?? 0);
  const hwMonth = sum.hardwareMonthKwh ?? sum.generationMonth ?? null;
  const canMonth = Number(canonical?.month?.physicalTotalKwh);
  const monthKwh = round1(
    canonical?.month?.isEmonthAnchored && Number.isFinite(canMonth)
      ? canMonth
      : Math.max(Number(hwMonth ?? 0), Number.isFinite(canMonth) ? canMonth : 0)
  );
  const hwTotal = sum.hardwareTotalKwh ?? sum.generationTotal ?? null;
  const canTotal = Number(canonical?.lifetime?.physicalTotalKwh ?? canonical?.lifetime?.confirmedKwh);
  const lifetimeKwh = round1(
    canonical?.lifetime?.isEtotalAnchored && Number.isFinite(canTotal)
      ? canTotal
      : Math.max(Number(hwTotal ?? 0), Number.isFinite(canTotal) ? canTotal : 0)
  );
  return { canonical, todayKwh, yesterdayKwh, monthKwh, lifetimeKwh };
}

/**
 * Ensure snapshots exist immediately via Stale-While-Revalidate: returns existing snapshots in ~0ms
 * and refreshes stale entries asynchronously in the background, only blocking on cold empty stations or `force`.
 */
async function ensureStationSnapshots(plants, { force = false } = {}) {
  const snapshots = new Map();
  const nowMs = Date.now();
  const istClock = getISTClockSnapshot();
  const isNight = istClock.minutesSinceMidnight < 340 || istClock.minutesSinceMidnight > 1110;
  const freshWindowMs = isNight ? 5 * 60 * 1000 : 60 * 1000;
  const blockingTasks = [];

  for (const p of plants) {
    const entry = stationSyncState.get(p.stationId);
    const hasSnap = Boolean(entry?.lastSnapshot);
    const syncedAtMs = entry?.lastSnapshot?.syncedAtIso
      ? Date.parse(entry.lastSnapshot.syncedAtIso)
      : 0;
    const ageMs = syncedAtMs > 0 ? nowMs - syncedAtMs : Infinity;

    if (hasSnap && !force) {
      snapshots.set(p.stationId, entry.lastSnapshot);
      if (ageMs > freshWindowMs) {
        runSimultaneousSync(p.stationId, {
          force: false,
          trigger: "mobile_swr",
          tokenOverride: p.token || null,
        }).catch(() => {});
      }
      continue;
    }

    blockingTasks.push(
      (async () => {
        try {
          const snap = await runSimultaneousSync(p.stationId, {
            force,
            trigger: force ? "mobile_pull" : "mobile_hydrate",
            tokenOverride: p.token || null,
          });
          if (snap && snap.errno === 0) {
            snapshots.set(p.stationId, snap);
            return;
          }
        } catch {
          // Fall through to cached state
        }
        const fallbackEntry = stationSyncState.get(p.stationId);
        if (fallbackEntry?.lastSnapshot) {
          snapshots.set(p.stationId, fallbackEntry.lastSnapshot);
        }
      })()
    );
  }

  if (blockingTasks.length > 0) {
    await Promise.allSettled(blockingTasks);
  }
  return snapshots;
}

function resolveAtmosphereMode({ weather, istClock, isNight, sunriseMin = 384, sunsetMin = 1040, liveKw = 0 }) {
  const istMins = Number(istClock?.minutesSinceMidnight ?? 720);
  const srGate = Math.max(240, sunriseMin - 5);
  const ssGate = Math.min(1320, sunsetMin + 15);
  if (isNight || (liveKw <= 0.05 && (istMins < srGate || istMins >= ssGate))) {
    return "night";
  }
  if (istMins >= ssGate - 40 && istMins < ssGate) {
    return "sunset";
  }

  const wCode = Number(weather?.current?.weatherCode ?? weather?.todayForecast?.weatherCode ?? 0);
  const usAqi = Number(weather?.current?.usAqi ?? weather?.todayForecast?.usAqi ?? 0);
  const cloudCover = Number(weather?.current?.cloudCover ?? weather?.todayForecast?.cloudCover ?? 0);
  const cond = String(weather?.todayForecast?.condition || weather?.current?.condition || "").toLowerCase();

  if (wCode === 95 || wCode === 96 || wCode === 99 || cond.includes("thunder") || cond.includes("hail")) {
    return "thunderstorm";
  }
  if ((wCode >= 71 && wCode <= 77) || wCode === 85 || wCode === 86 || cond.includes("snow") || cond.includes("blizzard")) {
    return "snow";
  }
  if (wCode === 63 || wCode === 65 || wCode === 82 || cond.includes("heavy rain") || cond.includes("downpour")) {
    return "rainy";
  }
  if ((wCode >= 51 && wCode <= 61) || wCode === 80 || wCode === 81 || cond.includes("drizzle") || cond.includes("shower") || cond.includes("rain")) {
    return "showers";
  }
  if (wCode === 45 || wCode === 48 || usAqi > 180 || cond.includes("haze") || cond.includes("smoke") || cond.includes("dust") || cond.includes("fog")) {
    return "hazy";
  }
  if (wCode === 3 || cond.includes("overcast") || (cloudCover > 60 && wCode < 50)) {
    return "cloudy";
  }
  if (wCode === 1 || wCode === 2 || cond.includes("partly") || cond.includes("cloud")) {
    return "partly_cloudy";
  }
  return "sunny";
}

/**
 * Build merged or single-plant Overview payload for /api/app/v2/overview (zero hardcoded mocks).
 */
async function buildV2OverviewPayload({ profile, contextParam, force = false }) {
  const settings = loadSettings();
  const istClock = getISTClockSnapshot();
  const { accounts, plants: fleetPlants } = resolveFleetPlants(profile);
  const { targetPlants, isCombined, resolvedContext } = resolveContextPlants(fleetPlants, contextParam);

  const snapshots = await ensureStationSnapshots(targetPlants, { force });
  const tariff = Number(settings.tariffPerKwh) || 7.35;

  let totalCapacityKwp = 0;
  let totalLiveKw = 0;
  let totalHardwareLiveKw = 0;
  let totalExpectedNowKw = 0;
  let totalTodayKwh = 0;
  let totalYesterdayKwh = 0;
  let totalMonthKwh = 0;
  let totalLifetimeKwh = 0;
  let totalTodaySavingsInr = 0;
  let totalMonthSavingsInr = 0;
  let totalLifetimeSavingsInr = 0;
  let totalTomorrowKwh = 0;
  let weightedPeakKw = 0;
  let peakTimeLabel = "";
  let weightedCleanSum = 0;
  let weightedLossSum = 0;
  let cleanCapWeight = 0;
  let onlineCount = 0;
  let anyLiveHardware = false;
  let anySnapshot = false;
  let primaryWeather = null;
  let primarySoiling = null;
  let primaryTomorrow = null;
  let primaryExtended = [];
  let latestUpdateDate = "";
  let latestSyncedAtIso = "";

  const plantsBreakdown = [];

  for (const p of targetPlants) {
    const snap = snapshots.get(p.stationId) || null;
    const cap = p.capacityKwp || Number(settings.dcCapacityKwp) || 3.0;
    totalCapacityKwp += cap;

    if (!snap) {
      const noSnapSecondary = isSecondaryFleetPlant(p, fleetPlants);
      const noSnapSett = resolveScopedPlantSettings(p, settings, {
        usePlantCapacityOverride: noSnapSecondary,
        fleetPlants,
      });
      const noSnapSetup = noSnapSett.setupStatus || computeStationSetupStatus(noSnapSett, !noSnapSecondary);
      plantsBreakdown.push({
        stationId: p.stationId,
        plantName: p.plantName,
        username: p.username,
        capacityKwp: round2(cap),
        tariffPerKwh: Number(noSnapSett.tariffPerKwh) || tariff,
        usingDefaultTariff: !noSnapSetup.tariffConfigured,
        liveKw: 0,
        hardwareLiveKw: 0,
        expectedNowKw: 0,
        performanceRatioPct: 0,
        todayKwh: 0,
        specificYieldToday: 0,
        monthKwh: 0,
        lifetimeKwh: 0,
        todaySavingsInr: 0,
        cleanlinessScorePct: 100,
        powerLossPct: 0,
        needsWash: false,
        daysSinceClean: null,
        washConfigured: noSnapSetup.washConfigured,
        locationName: noSnapSetup.locationConfigured ? noSnapSett.plantLocation?.name || null : null,
        setupStatus: noSnapSetup,
        isOnline: false,
        dataState: "UNAVAILABLE",
        statusLabel: "Waiting for sync",
        lastUpdateDate: "Waiting for sync",
        upstreamAuthError: false,
        activeGridDropAlarm: null,
      });
      continue;
    }

    anySnapshot = true;
    if (!primaryWeather && snap.weather) primaryWeather = snap.weather;
    if (!primarySoiling && snap.intelligenceReport?.soiling) primarySoiling = snap.intelligenceReport.soiling;
    if (!primaryTomorrow && snap.intelligenceReport?.tomorrowOutlook) {
      primaryTomorrow = snap.intelligenceReport.tomorrowOutlook;
    }
    if (primaryExtended.length === 0 && Array.isArray(snap.intelligenceReport?.extendedForecast)) {
      primaryExtended = snap.intelligenceReport.extendedForecast;
    }
    if (snap.syncedAtIso && (!latestSyncedAtIso || snap.syncedAtIso > latestSyncedAtIso)) {
      latestSyncedAtIso = snap.syncedAtIso;
    }

    const w = snap.waaree || {};
    const sum = w.summary || {};
    const flowStatus = w.flow?.result?.status || {};
    const solarFlowVal = parseFloat(w.flow?.result?.node?.solar?.power?.value || "0") || 0;
    const deviceFlowVal = parseFloat(w.flow?.result?.node?.device?.power?.value || "0") || 0;
    const modbus = snap.realElectrical || null;
    const isSecondary = isSecondaryFleetPlant(p, fleetPlants);
    const plantSett = resolveScopedPlantSettings(p, settings, {
      usePlantCapacityOverride: isSecondary,
      fleetPlants,
    });
    const plantTariff = Number(plantSett.tariffPerKwh) || tariff;
    const canonical = computePlantCanonicalSummary(p, snap, settings, {
      usePlantCapacityOverride: isSecondary,
      fleetPlants,
    });
    const effectiveCap = canonical?.config?.dcCapacityKwp ?? resolvePlantDcCapacityKwp(p, settings, fleetPlants);
    if (effectiveCap !== cap) {
      totalCapacityKwp = round2(totalCapacityKwp + (effectiveCap - cap));
    }

    const hardwareLiveKw = round2(
      modbus?.grid?.totalAcKw != null && modbus.grid.totalAcKw > 0
        ? modbus.grid.totalAcKw
        : solarFlowVal > 0
        ? solarFlowVal
        : deviceFlowVal > 0
        ? deviceFlowVal
        : sum.livePowerKw ?? canonical?.truth?.safeGenerationKw ?? 0
    );

    const isOnline = Boolean(w.isHardwareLive || canonical?.truth?.isOnline);
    if (isOnline) {
      onlineCount += 1;
      anyLiveHardware = true;
    }

    const alarmData = w.alarms || {};
    const gridCutCandidate = alarmData.activeGridDropAlarm || null;

    const plantSunriseMin =
      canonical?.sun?.sunriseMin ?? parseClockMins(snap.weather?.todayForecast?.sunrise, 384);
    const plantSunsetMin =
      canonical?.sun?.sunsetMin ?? parseClockMins(snap.weather?.todayForecast?.sunset, 1040);
    const plantIsNight =
      canonical?.sun?.isNight ??
      (istClock.minutesSinceMidnight < plantSunriseMin - 10 ||
        istClock.minutesSinceMidnight > plantSunsetMin + 15);

    // Live satellite physics alignment at the current IST minute (prefer canonical Web twin)
    const canonicalSoilingPct = Number(
      canonical?.soiling?.surfaceLossPct ?? snap.intelligenceReport?.soiling?.surfaceLossPct ?? 0
    );
    const liveAlign =
      canonical?.today?.expectedKwNow != null
        ? null
        : computeLiveAlignment(
            snap.weather || primaryWeather,
            hardwareLiveKw,
            effectiveCap,
            istClock,
            canonicalSoilingPct,
            plantSett
          );
    const rawExpectedNowKw = Number(
      canonical?.today?.expectedKwNow ??
        canonical?.todayPhysics?.current?.kwNow ??
        liveAlign?.calcKwNow ??
        snap.alignment?.calcKwNow ??
        0
    );
    const rawExpectedCumKwh = Number(
      canonical?.today?.expectedSoFarKwh ??
        canonical?.todayPhysics?.current?.cumKwh ??
        liveAlign?.calcCumKwhNow ??
        snap.alignment?.calcCumKwhNow ??
        0
    );
    const estKwNow =
      !plantIsNight && !gridCutCandidate ? round2(Math.max(0, rawExpectedNowKw)) : 0;
    const estCumKwhNow =
      !gridCutCandidate && istClock.minutesSinceMidnight >= plantSunriseMin
        ? round2(Math.max(0, rawExpectedCumKwh))
        : 0;

    const useSatelliteEstimate = !isOnline && !plantIsNight && !gridCutCandidate && hardwareLiveKw <= 0.02;
    const liveKw = useSatelliteEstimate ? estKwNow : hardwareLiveKw;

    const totals = resolvePlantEnergyTotals(p, snap, settings, canonical, {
      usePlantCapacityOverride: isSecondary,
      fleetPlants,
    });
    const rawTodayKwh = totals.todayKwh;
    const todayKwh =
      useSatelliteEstimate && rawTodayKwh <= 0
        ? estCumKwhNow
        : rawTodayKwh;
    const yesterdayKwh = totals.yesterdayKwh;
    const monthKwh = totals.monthKwh;
    const lifetimeKwh = totals.lifetimeKwh;

    totalHardwareLiveKw += hardwareLiveKw;
    totalLiveKw += liveKw;
    totalExpectedNowKw += Math.max(0, rawExpectedNowKw);
    totalTodayKwh += todayKwh;
    totalYesterdayKwh += yesterdayKwh;
    totalMonthKwh += monthKwh;
    totalLifetimeKwh += lifetimeKwh;

    const plantTodaySavingsInr = Math.round(todayKwh * plantTariff);
    totalTodaySavingsInr += plantTodaySavingsInr;
    // Always compute INR rupees from verified kWh × INR tariff (ignore Waaree portal USD/currency fields)
    totalMonthSavingsInr += Math.round(monthKwh * plantTariff);
    totalLifetimeSavingsInr += Math.round(lifetimeKwh * plantTariff);

    const tmrwKwh = Number(
      snap.intelligenceReport?.tomorrowOutlook?.asIsExpectedKwh ??
        snap.weather?.tomorrowForecast?.expectedYieldKwh ??
        0
    );
    totalTomorrowKwh += tmrwKwh;

    const plantPeak = Number(
      canonical?.hero?.peakKw ??
        canonical?.todayPhysics?.model?.peakKw ??
        snap.intelligenceReport?.tomorrowOutlook?.peakKw ??
        snap.alignment?.peakKwToday ??
        0
    );
    weightedPeakKw += plantPeak;
    if (!peakTimeLabel) {
      peakTimeLabel =
        canonical?.hero?.peakTimeText ||
        canonical?.todayPhysics?.model?.peakTimeText ||
        snap.intelligenceReport?.tomorrowOutlook?.peakTimeLabel ||
        null;
    }

    const lossPct = canonicalSoilingPct;
    const cleanScore = Math.max(0, Math.min(100, Math.round(100 - lossPct)));
    const washThresholdPct = Number(plantSett.washRecommendPct ?? settings.washRecommendPct ?? 7);
    const plantSoiling = canonical?.soiling ?? snap.intelligenceReport?.soiling;
    weightedCleanSum += cleanScore * effectiveCap;
    weightedLossSum += lossPct * effectiveCap;
    cleanCapWeight += effectiveCap;

    const upd = flowStatus.lastUpdateDate || sum.lastUpdateDate || "";
    if (upd && !latestUpdateDate) latestUpdateDate = upd;

    const plantExpectedNowKw = plantIsNight ? 0 : round2(Math.max(0, rawExpectedNowKw));
    const plantPrPct =
      isOnline && !plantIsNight && rawExpectedNowKw > 0.05
        ? Math.min(130, Math.round((hardwareLiveKw / rawExpectedNowKw) * 100))
        : 0;
    const plantDataState =
      isOnline || plantIsNight
        ? isBackoffActive()
          ? "CACHED"
          : "LIVE"
        : useSatelliteEstimate
        ? "ESTIMATED"
        : "OFFLINE";
    const plantStatusLabel = gridCutCandidate
      ? "Grid Power Cut"
      : isOnline && !plantIsNight && hardwareLiveKw > 0.02
      ? "Generating Solar Power"
      : plantIsNight
      ? "Night Standby"
      : useSatelliteEstimate
      ? "Estimated (Logger Offline)"
      : "Standby / Offline";

    const setupStatus = plantSett.setupStatus || computeStationSetupStatus(plantSett, !isSecondary);
    plantsBreakdown.push({
      stationId: p.stationId,
      plantName: p.plantName,
      username: p.username,
      capacityKwp: round2(effectiveCap),
      tariffPerKwh: plantTariff,
      usingDefaultTariff: !setupStatus.tariffConfigured,
      liveKw,
      hardwareLiveKw,
      expectedNowKw: plantExpectedNowKw,
      performanceRatioPct: plantPrPct,
      todayKwh,
      specificYieldToday: effectiveCap > 0 ? round2(todayKwh / effectiveCap) : 0,
      monthKwh,
      lifetimeKwh,
      todaySavingsInr: plantTodaySavingsInr,
      cleanlinessScorePct: cleanScore,
      powerLossPct: round1(lossPct),
      needsWash: setupStatus.washConfigured ? lossPct >= washThresholdPct : false,
      daysSinceClean: setupStatus.washConfigured ? (plantSoiling?.lastClean?.daysAgo ?? null) : null,
      washConfigured: setupStatus.washConfigured,
      locationName: setupStatus.locationConfigured ? plantSett.plantLocation?.name || null : null,
      setupStatus,
      isOnline,
      dataState: plantDataState,
      statusLabel: plantStatusLabel,
      lastUpdateDate: upd || "Synced",
      upstreamAuthError: Boolean(w.summary?.errno === 41808 || snap?.errno === 41808),
      activeGridDropAlarm: gridCutCandidate,
    });
  }

  const sunriseMin = parseClockMins(primaryWeather?.todayForecast?.sunrise, 384);
  const sunsetMin = parseClockMins(primaryWeather?.todayForecast?.sunset, 1040);
  const isNight = istClock.minutesSinceMidnight < sunriseMin - 10 || istClock.minutesSinceMidnight > sunsetMin + 15;
  const isGenerating = !isNight && totalHardwareLiveKw > 0.03;
  const atmosphereMode = resolveAtmosphereMode({
    weather: primaryWeather,
    istClock,
    isNight,
    sunriseMin,
    sunsetMin,
    liveKw: totalLiveKw,
  });

  const dataState = !anySnapshot
    ? "UNAVAILABLE"
    : anyLiveHardware || isNight
    ? isBackoffActive()
      ? "CACHED"
      : "LIVE"
    : "ESTIMATED";

  // Heavy load solar window state
  const winStartStr = primaryTomorrow?.peakWindowStart || "09:30 AM";
  const winEndStr = primaryTomorrow?.peakWindowEnd || "02:45 PM";
  const winStartMin = parsePointMinutes(winStartStr) ?? 9 * 60 + 30;
  const winEndMin = parsePointMinutes(winEndStr) ?? 14 * 60 + 45;
  const nowMin = istClock.minutesSinceMidnight;
  const heavyActive = !isNight && nowMin >= winStartMin && nowMin <= winEndMin;
  const heavyUpcoming = !isNight && nowMin < winStartMin;

  const avgCleanScore = cleanCapWeight > 0 ? Math.round(weightedCleanSum / cleanCapWeight) : 100;
  const powerLossPct =
    cleanCapWeight > 0
      ? round1(Math.max(0, weightedLossSum / cleanCapWeight))
      : round1(Math.max(0, 100 - avgCleanScore));
  const daysSinceClean = primarySoiling?.lastClean?.daysAgo ?? null;
  const lastCleanLabel = primarySoiling?.lastClean?.shortLabel
    ? `${primarySoiling.lastClean.shortLabel} (${daysSinceClean ?? 0}d ago)`
    : daysSinceClean != null
    ? `${daysSinceClean} days ago`
    : "Not recorded";

  const weeklyLossInr =
    primarySoiling?.recoverableInrPerWeek != null
      ? Math.round(primarySoiling.recoverableInrPerWeek)
      : Math.round((powerLossPct / 100) * totalCapacityKwp * 4.2 * 7 * tariff);
  const rainHold = primarySoiling?.incomingRainHold
    ? {
        ymd: primarySoiling.incomingRainHold.ymd || "",
        shortLabel: primarySoiling.incomingRainHold.shortLabel || "Soon",
        rainMm: round1(primarySoiling.incomingRainHold.rainMm ?? 0),
        probPct: Math.round(primarySoiling.incomingRainHold.probPct ?? 0),
      }
    : null;

  // Active grid power cut, partial/full offline, or account session issue banner
  const gridCutPlants = plantsBreakdown.filter((p) => p.activeGridDropAlarm);
  const activeGridAlarm = gridCutPlants[0]?.activeGridDropAlarm || null;
  const isMidDay = !isNight && nowMin > sunriseMin + 35 && nowMin < sunsetMin - 30;
  const offlineMidDayPlants = isMidDay
    ? plantsBreakdown.filter(
        (p) =>
          p.dataState !== "UNAVAILABLE" &&
          !p.isOnline &&
          p.hardwareLiveKw <= 0.02 &&
          !p.activeGridDropAlarm
      )
    : [];
  const authErrorPlants = plantsBreakdown.filter((p) => p.upstreamAuthError);

  const alertBanner = activeGridAlarm
    ? {
        type: "grid_cut",
        code: Number(activeGridAlarm.code || 3009),
        headline:
          gridCutPlants.length > 1 || targetPlants.length > 1
            ? `Grid Power Cut: ${gridCutPlants.map((p) => p.plantName).join(", ")}`
            : `Grid Power Cut Detected (Code ${activeGridAlarm.code || 3009})`,
        detail:
          activeGridAlarm.content ||
          "Inverter isolated safely from the utility grid during outage.",
        timeLabel: activeGridAlarm.time || latestUpdateDate || "Recent",
        stationIds: gridCutPlants.map((p) => p.stationId),
      }
    : offlineMidDayPlants.length > 0 && anySnapshot
    ? {
        type: onlineCount > 0 ? "partial_offline" : "offline",
        code: 0,
        headline:
          onlineCount > 0 && targetPlants.length > 1
            ? `${offlineMidDayPlants.map((p) => p.plantName).join(", ")} Offline (${onlineCount}/${targetPlants.length} Online)`
            : "Inverter Offline",
        detail:
          onlineCount > 0 && targetPlants.length > 1
            ? `${offlineMidDayPlants.map((p) => p.plantName).join(", ")} stopped sending packets while other systems remain online.`
            : "Sunlight window active but live telemetry packets paused. Check Wi-Fi logger.",
        timeLabel: latestUpdateDate || "Offline",
        stationIds: offlineMidDayPlants.map((p) => p.stationId),
      }
    : authErrorPlants.length > 0
    ? {
        type: "auth_expired",
        code: 41808,
        headline: `Reconnect ${authErrorPlants.map((p) => p.plantName).join(", ")}`,
        detail: "Waaree login session expired for this station. Open Settings to reconnect.",
        timeLabel: latestUpdateDate || "Session Expired",
        stationIds: authErrorPlants.map((p) => p.stationId),
      }
    : null;

  const activeIncidents = getActiveIncidentsForProfile(
    profile?.profileId || null,
    targetPlants.map((p) => p.stationId)
  );
  const washTargets = plantsBreakdown.map((p) => ({
    stationId: p.stationId,
    plantName: p.plantName,
    cleanlinessScorePct: p.cleanlinessScorePct,
    powerLossPct: p.powerLossPct,
    needsWash: p.needsWash,
    daysSinceClean: p.daysSinceClean,
    washConfigured: Boolean(p.washConfigured),
  }));

  const configuredFinancialCount = plantsBreakdown.filter((p) => p.setupStatus?.financialsConfigured).length;
  const pendingSetupPlants = plantsBreakdown
    .filter((p) => !p.setupStatus?.isFullyConfigured)
    .map((p) => ({
      stationId: p.stationId,
      plantName: p.plantName,
      missing: p.setupStatus?.pendingFields || [],
    }));
  const fleetSetup = {
    configuredFinancialCount,
    totalPlantsCount: plantsBreakdown.length,
    isPartialFinancialSetup: configuredFinancialCount > 0 && configuredFinancialCount < plantsBreakdown.length,
    allConfigured: pendingSetupPlants.length === 0,
    pendingSetupPlants,
  };

  const plantDisplayTitle = isCombined
    ? `Combined Fleet (${targetPlants.length})`
    : settings.plantDisplayName || targetPlants[0]?.plantName || profile?.displayName || "Solar Plant";

  const futureForecastDays = primaryExtended.filter((d) => d.ymd > istClock.ymd);
  const horizonSource = futureForecastDays.length > 0 ? futureForecastDays : primaryExtended.slice(1, 4);
  const scaleFactor =
    isCombined && totalCapacityKwp > 0 && targetPlants[0]?.capacityKwp > 0
      ? totalCapacityKwp / targetPlants[0].capacityKwp
      : isCombined
      ? Math.max(1, targetPlants.length)
      : 1;
  const horizon = horizonSource.slice(0, 3).map((d) => ({
    ymd: d.ymd || "",
    date: d.shortLabel || d.ymd,
    expectedKwh: round1(Number(d.asIsExpectedKwh || 0) * scaleFactor),
    condition: d.condition || "Clear Sky",
    conditionType: d.conditionType || "sunny",
    rainProbPct: Math.round(d.rainProbPct ?? 0),
    rainMm: round1(d.rainMm ?? 0),
    tempMin: d.tempMin != null ? Math.round(d.tempMin) : null,
    tempMax: d.tempMax != null ? Math.round(d.tempMax) : null,
  }));

  return {
    errno: 0,
    context: resolvedContext,
    isCombined,
    plantCount: targetPlants.length,
    fleetPlantCount: fleetPlants.length,
    accountsCount: accounts.length,
    onlineCount,
    alertBanner,
    meta: {
      serverTime: new Date().toISOString(),
      syncedAtIso: latestSyncedAtIso || null,
      stationId: resolvedContext,
      plantName: plantDisplayTitle,
      primaryUsername: targetPlants[0]?.username || accounts[0]?.username || profile?.primaryUsername || "",
      capacityKwp: round2(totalCapacityKwp),
      dataState,
      isStale: !anySnapshot || isBackoffActive(),
      location:
        !isCombined && plantsBreakdown[0]
          ? plantsBreakdown[0].locationName || "Location Not Set"
          : settings?.plantLocation?.name || "Rooftop Solar",
      locationConfigured:
        !isCombined && plantsBreakdown[0] ? Boolean(plantsBreakdown[0].setupStatus?.locationConfigured) : true,
      lastUpdateDate: latestUpdateDate || (anySnapshot ? "Synced" : "Connecting..."),
      sunriseLabel: formatMinute12h(sunriseMin),
      sunsetLabel: formatMinute12h(sunsetMin),
      atmosphereMode,
    },
    systemStatus: {
      state: dataState,
      stateLabel: isNight
        ? "Night Standby"
        : isGenerating
        ? "Generating Solar Power"
        : dataState === "UNAVAILABLE"
        ? "Connecting to Inverter"
        : "Standby",
      isGenerating,
      isNight,
    },
    liveDial: {
      currentPowerKw: isNight ? 0 : round2(totalLiveKw),
      peakTodayKw: round2(weightedPeakKw),
      peakTodayTime: peakTimeLabel || "12:00 PM",
      expectedPowerNowKw: isNight ? 0 : round2(totalExpectedNowKw),
      performanceRatioPct:
        anyLiveHardware && totalExpectedNowKw > 0.05 && !isNight
          ? Math.min(130, Math.round((totalHardwareLiveKw / totalExpectedNowKw) * 100))
          : 0,
    },
    energy: {
      todayKwh: round2(totalTodayKwh),
      yesterdayKwh: round1(totalYesterdayKwh),
      monthKwh: round1(totalMonthKwh),
      lifetimeKwh: round1(totalLifetimeKwh),
      todaySavingsInr: totalTodaySavingsInr,
      monthSavingsInr: totalMonthSavingsInr,
      lifetimeSavingsInr: totalLifetimeSavingsInr,
      co2PreventedKg: round1(totalLifetimeKwh * (Number(settings.co2KgPerKwh) || 0.85)),
      tariffPerKwh: tariff,
    },
    heavyLoadWindow: {
      active: heavyActive,
      upcoming: heavyUpcoming,
      startLabel: winStartStr.replace(/^0/, ""),
      endLabel: winEndStr.replace(/^0/, ""),
      appliancesText: "Water pump, washing machine, and AC run free on solar right now.",
    },
    panelHygiene: {
      cleanlinessScorePct: avgCleanScore,
      powerLossPct,
      weeklyLossInr,
      daysSinceClean:
        !isCombined && plantsBreakdown[0] && !plantsBreakdown[0].washConfigured ? null : daysSinceClean,
      lastCleanLabel:
        !isCombined && plantsBreakdown[0] && !plantsBreakdown[0].washConfigured
          ? "First wash not logged"
          : lastCleanLabel,
      washConfigured:
        !isCombined && plantsBreakdown[0] ? Boolean(plantsBreakdown[0].washConfigured) : plantsBreakdown.some((p) => p.washConfigured),
      actionState:
        !isCombined && plantsBreakdown[0] && !plantsBreakdown[0].washConfigured
          ? "CLEAN"
          : primarySoiling?.actionState || "CLEAN",
      actionHeadline:
        !isCombined && plantsBreakdown[0] && !plantsBreakdown[0].washConfigured
          ? "Log your first panel wash date to track dust loss."
          : primarySoiling?.actionHeadline ||
            (powerLossPct >= (settings.washRecommendPct ?? 7)
              ? "Washing recommended soon to recover output."
              : "Panels are generating cleanly."),
      needsWash:
        !isCombined && plantsBreakdown[0] && !plantsBreakdown[0].washConfigured
          ? false
          : powerLossPct >= (settings.washRecommendPct ?? 7),
      rainHold,
    },
    forecast: {
      tomorrowExpectedKwh: round1(totalTomorrowKwh),
      tomorrowCondition: primaryTomorrow?.condition || primaryWeather?.tomorrowForecast?.condition || "Clear Sky",
      threeDayHorizon: horizon,
    },
    weather: primaryWeather?.current
      ? {
          tempC: primaryWeather.current.temperature ?? null,
          condition: primaryWeather.todayForecast?.condition || (isNight ? "Clear Night" : "Clear Sky"),
          conditionType: atmosphereMode,
          weatherCode: primaryWeather.current.weatherCode ?? null,
          usAqi: primaryWeather.current.usAqi ?? primaryWeather.todayForecast?.usAqi ?? null,
          humidityPct: primaryWeather.current.humidity ?? null,
          windKmh: primaryWeather.current.windSpeed ?? null,
          sunStrengthWm2: Math.round(
            Number(primaryWeather.current.globalTiltedIrradiance ?? primaryWeather.current.shortwaveRadiation ?? 0)
          ),
          cloudCoverPct: primaryWeather.current.cloudCover ?? null,
        }
      : null,
    plantsBreakdown: plantsBreakdown.map(({ activeGridDropAlarm, ...rest }) => ({
      ...rest,
      hasGridCut: Boolean(activeGridDropAlarm),
    })),
    washTargets,
    fleetSetup,
    activeIncidents,
  };
}

/**
 * Resolve raw 5-minute points for one station on a given IST YYYY-MM-DD.
 */
async function resolveRawDayForStation(plant, targetYmd, istClock) {
  const snap = stationSyncState.get(plant.stationId)?.lastSnapshot || null;
  if (targetYmd === istClock.ymd && Array.isArray(snap?.waaree?.todayRaw) && snap.waaree.todayRaw.length > 0) {
    return snap.waaree.todayRaw;
  }
  if (
    targetYmd === istClock.yesterdayYmd &&
    Array.isArray(snap?.waaree?.yesterdayRaw) &&
    snap.waaree.yesterdayRaw.length > 0
  ) {
    return snap.waaree.yesterdayRaw;
  }
  if (
    snap?.waaree?.lastSyncedDay?.ymd === targetYmd &&
    Array.isArray(snap.waaree.lastSyncedDay.raw) &&
    snap.waaree.lastSyncedDay.raw.length > 0
  ) {
    return snap.waaree.lastSyncedDay.raw;
  }

  const diskRaw = loadJsonFileSafe(DAY_RAW_CACHE_FILE, {});
  const cached = diskRaw[`${plant.stationId}_${targetYmd}`];
  if (Array.isArray(cached) && cached.length > 0) return cached;

  if (plant.token && !isBackoffActive()) {
    const [y, m, d] = targetYmd.split("-").map((n) => parseInt(n, 10));
    return await fetchWaareeRawDayInternal(
      plant.stationId,
      { year: y, month: m, day: d },
      targetYmd,
      plant.token,
      targetYmd < istClock.ymd
    ).catch(() => []);
  }
  return [];
}

/**
 * Resolve daily yield map `{ dayIndex: kwh }` for a station in a given year/month.
 */
async function resolveMonthDaysForStation(plant, year, month, istClock) {
  const snap = stationSyncState.get(plant.stationId)?.lastSnapshot || null;
  if (
    year === istClock.year &&
    month === istClock.month &&
    Array.isArray(snap?.waaree?.monthlyDays) &&
    snap.waaree.monthlyDays.length > 0
  ) {
    return snap.waaree.monthlyDays;
  }
  const histCache = loadHistoryCache();
  const cached = histCache[`${plant.stationId}_month_${year}_${month}`];
  if (Array.isArray(cached) && cached.length > 0) {
    return extractMonthlyDays(cached);
  }
  if (plant.token && !isBackoffActive()) {
    const res = await fetchWaareeMonthReportInternal(plant.stationId, year, month, plant.token, false).catch(() => []);
    return extractMonthlyDays(res);
  }
  return [];
}

function shiftYmdStr(ymd, deltaDays) {
  const [y, m, d] = String(ymd).split("-").map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate()
  ).padStart(2, "0")}`;
}

function summarizeAttribution(snapshots, targetPlants, filterFn) {
  let idealKwh = 0;
  let weatherCleanKwh = 0;
  let modeledKwh = 0;
  let deliveredKwh = 0;
  let confirmedModelSum = 0;
  let outageGapKwh = 0;
  let cloudRainDays = 0;
  let fogHazeDays = 0;
  let optimalDays = 0;
  let daysCount = 0;

  for (const p of targetPlants) {
    const ledger = snapshots.get(p.stationId)?.intelligenceReport?.dailyLedger;
    if (!Array.isArray(ledger)) continue;
    for (const d of ledger) {
      if (!filterFn(d)) continue;
      daysCount += 1;
      const ideal = Number(d.idealClearSkyKwh) || 0;
      const wClean = Number(d.weatherCleanKwh ?? d.modeledAfterSoilingKwh ?? ideal) || 0;
      const model = Number(d.modeledAfterSoilingKwh) || 0;
      const real = Number(d.realKwh) || 0;
      idealKwh += ideal;
      weatherCleanKwh += wClean;
      modeledKwh += model;
      if (d.isConfirmed) {
        deliveredKwh += real;
        confirmedModelSum += model;
      }
      if (!d.isConfirmed || d.dipCategory === "OUTAGE_GAP" || d.dipCategory === "PENDING_SYNC" || d.dipCategory === "WIFI_OUTAGE_UNLOGGED") {
        outageGapKwh += Math.max(0, model - real);
      } else if (d.dipCategory === "CLOUD_RAIN") {
        cloudRainDays += 1;
      } else if (d.dipCategory === "FOG_HAZE" || d.dipCategory === "SOILING_DRIFT") {
        fogHazeDays += 1;
      } else if (d.dipCategory === "OPTIMAL") {
        optimalDays += 1;
      }
    }
  }

  return {
    daysCount,
    weatherLossKwh: round1(Math.max(0, idealKwh - weatherCleanKwh)),
    dustFogLossKwh: round1(Math.max(0, weatherCleanKwh - modeledKwh)),
    outageLossKwh: round1(Math.max(0, outageGapKwh)),
    cloudRainDays,
    fogHazeDays,
    optimalDays,
    capturePct: confirmedModelSum > 0.2 ? Math.min(130, Math.round((deliveredKwh / confirmedModelSum) * 100)) : null,
  };
}

/**
 * Build real History payload for `day` | `week` | `month` | `year` across fleet or single station.
 * Uses true 5-minute intraday telemetry (`generationPower` + DC `pvPower`) + previous day curve + attribution.
 */
async function buildV2HistoryPayload({ profile, contextParam, mode = "day", dateParam, ymParam, yearParam }) {
  const settings = loadSettings();
  const istClock = getISTClockSnapshot();
  const { plants: fleetPlants } = resolveFleetPlants(profile);
  const { targetPlants, isCombined, resolvedContext } = resolveContextPlants(fleetPlants, contextParam);
  const snapshots = await ensureStationSnapshots(targetPlants, { force: false });

  const safeMode = ["day", "week", "month", "year"].includes(mode) ? mode : "day";

  let summaryTodayKwh = 0;
  let summaryYesterdayKwh = 0;
  let summaryMonthKwh = 0;
  let summaryLifetimeKwh = 0;
  const canonicalByStation = new Map();
  const plantTodayById = new Map();
  const plantMonthById = new Map();

  for (const p of targetPlants) {
    const snap = snapshots.get(p.stationId);
    const isSecondary = isSecondaryFleetPlant(p, fleetPlants);
    const totals = resolvePlantEnergyTotals(p, snap, settings, null, {
      usePlantCapacityOverride: isSecondary,
      fleetPlants,
    });
    canonicalByStation.set(p.stationId, totals.canonical);
    plantTodayById.set(p.stationId, totals.todayKwh);
    plantMonthById.set(p.stationId, totals.monthKwh);
    summaryTodayKwh += totals.todayKwh;
    summaryYesterdayKwh += totals.yesterdayKwh;
    summaryMonthKwh += totals.monthKwh;
    summaryLifetimeKwh += totals.lifetimeKwh;
  }

  // 1. DAY MODE: True 5-minute curve (`generationPower`) + DC input (`pvPower`) + Previous Day + Expected curve
  let selectedYmd = /^\d{4}-\d{2}-\d{2}$/.test(String(dateParam || "")) ? dateParam : istClock.ymd;
  if (selectedYmd > istClock.ymd) selectedYmd = istClock.ymd;
  const prevDayYmd = shiftYmdStr(selectedYmd, -1);

  let hourlyCurve = [];
  let plantDaySummaries = {};
  let expectedDayKwh = 0;
  let expectedSoFarKwh = 0;
  let isTodayDaylight = false;
  let actualDayKwh = 0;
  let cloudDayKwh = 0;
  let bufferDayKwh = 0;
  let hasEstimatedBuffer = false;
  let dayDataStatus = "real";
  let prevDayKwh = 0;
  let peakKw = 0;
  let peakTime = "--";
  let sunriseLabel = "06:24 AM";
  let sunsetLabel = "05:30 PM";
  let hasDcCurve = false;
  let hasPrevDayCurve = false;
  let dayGaps = [];
  let outageZones = [];
  let daySunriseMin = 360;
  let daySunsetMin = 1080;

  if (safeMode === "day") {
    const weatherByCoordCache = new Map();
    const plantModels = await Promise.all(
      targetPlants.map(async (p) => {
        const canonical = canonicalByStation.get(p.stationId) || null;
        const snap = snapshots.get(p.stationId) || null;
        const isSecondary = isSecondaryFleetPlant(p, fleetPlants);
        const plantSett = resolveScopedPlantSettings(p, settings, {
          usePlantCapacityOverride: isSecondary,
          fleetPlants,
        });
        const effectiveCap =
          canonical?.config?.dcCapacityKwp ?? resolvePlantDcCapacityKwp(p, settings, fleetPlants);
        const overrides =
          canonical?.config?.physicsOverrides || buildPhysicsArgsFromSettings(plantSett, effectiveCap);
        const lat = parseFloat(
          canonical?.config?.lat ?? plantSett.plantLocation?.lat ?? solarTruth.SOLAR_CONSTANTS.DEFAULT_LAT
        );
        const lon = parseFloat(
          canonical?.config?.lon ?? plantSett.plantLocation?.lon ?? solarTruth.SOLAR_CONSTANTS.DEFAULT_LON
        );
        const dailyLedger = Array.isArray(snap?.intelligenceReport?.dailyLedger)
          ? snap.intelligenceReport.dailyLedger
          : [];
        const ledgerRow = dailyLedger.find((d) => d.ymd === selectedYmd) || null;
        const surfaceLossPct =
          selectedYmd === istClock.ymd
            ? Number(canonical?.soiling?.surfaceLossPct ?? snap?.intelligenceReport?.soiling?.surfaceLossPct ?? 0)
            : Number(ledgerRow?.particleSurfaceLossPct ?? canonical?.soiling?.surfaceLossPct ?? 0);

        // Exact match with Website PerformanceTab: reuse canonical.todayPhysics.model for Today when available
        if (selectedYmd === istClock.ymd && canonical?.todayPhysics?.model) {
          return {
            plant: p,
            canonical,
            model: canonical.todayPhysics.model,
            effectiveCap,
            acCapacityKw: Number(overrides?.acInverterCapacityKw ?? effectiveCap),
            surfaceLossPct,
            ledgerRow,
          };
        }

        const tiltKey = Number(overrides.arrayTiltDeg ?? 26.5).toFixed(1);
        const azKey = Math.round(Number(overrides.arrayAzimuthDeg ?? 0));
        const wxKey = `${lat.toFixed(4)}_${lon.toFixed(4)}_${selectedYmd}_${tiltKey}_${azKey}`;
        let wxPromise = weatherByCoordCache.get(wxKey);
        if (!wxPromise) {
          wxPromise = fetchOpenMeteoDay(lat, lon, selectedYmd, false, Number(tiltKey), azKey).catch(() => null);
          weatherByCoordCache.set(wxKey, wxPromise);
        }
        const rawDayWeather = await wxPromise;
        const dayWeather =
          rawDayWeather && ledgerRow
            ? {
                ...rawDayWeather,
                hourlyAod:
                  Array.isArray(rawDayWeather.hourlyAod) && rawDayWeather.hourlyAod.length >= 24
                    ? rawDayWeather.hourlyAod
                    : ledgerRow.aodAvg != null
                    ? Array(24).fill(Number(ledgerRow.aodAvg))
                    : rawDayWeather.hourlyAod || [],
                hourlyPm10:
                  Array.isArray(rawDayWeather.hourlyPm10) && rawDayWeather.hourlyPm10.length >= 24
                    ? rawDayWeather.hourlyPm10
                    : ledgerRow.pm10Avg != null
                    ? Array(24).fill(Number(ledgerRow.pm10Avg))
                    : rawDayWeather.hourlyPm10 || [],
              }
            : rawDayWeather;

        try {
          const model = buildPhysicsModelForDate({
            ymd: selectedYmd,
            todayYmd: istClock.ymd,
            lat,
            lon,
            capacityKwp: effectiveCap,
            dcCapacityKwp: overrides.dcCapacityKwp || effectiveCap,
            acInverterCapacityKw: overrides.acInverterCapacityKw || effectiveCap,
            arrayTiltDeg: overrides.arrayTiltDeg,
            arrayAzimuthDeg: overrides.arrayAzimuthDeg,
            gtiReferenceAzimuthDeg:
              overrides.gtiReferenceAzimuthDeg ?? dayWeather?.gtiFetchedAzimuthDeg ?? overrides.arrayAzimuthDeg,
            mountingType: overrides.mountingType,
            roofAlbedo: overrides.roofAlbedo,
            dcCleanFactor: overrides.dcCleanFactor,
            thermalCoeffPerC: overrides.thermalCoeffPerC,
            basePrAtStc: overrides.basePrAtStc,
            inverterEfficiency: overrides.inverterEfficiency,
            kSite: overrides.kSite,
            inverterLossCoeffs: overrides.inverterLossCoeffs,
            hourlyShadeFactors: overrides.hourlyShadeFactors,
            canonicalTodayModel: canonical?.todayPhysics?.model || null,
            weatherData: snap?.weather || null,
            histWeather: dayWeather,
            surfaceLossPct,
          });
          return {
            plant: p,
            canonical,
            model,
            effectiveCap,
            acCapacityKw: Number(overrides?.acInverterCapacityKw ?? effectiveCap),
            surfaceLossPct,
            ledgerRow,
          };
        } catch {
          return {
            plant: p,
            canonical,
            model: null,
            effectiveCap,
            acCapacityKw: Number(overrides?.acInverterCapacityKw ?? effectiveCap),
            surfaceLossPct,
            ledgerRow,
          };
        }
      })
    );

    const validItems = plantModels.filter((x) => x.model);
    if (validItems.length > 0) {
      expectedDayKwh = round1(validItems.reduce((s, x) => s + (Number(x.model.targetDailyModelKwh) || 0), 0));
      daySunriseMin = Math.min(...validItems.map((x) => x.model.sunriseMin ?? 360));
      daySunsetMin = Math.max(...validItems.map((x) => x.model.sunsetMin ?? 1080));
      sunriseLabel = validItems[0].model.sunriseText || sunriseLabel;
      sunsetLabel = validItems[0].model.sunsetText || sunsetLabel;
      isTodayDaylight =
        selectedYmd === istClock.ymd &&
        istClock.minutesSinceMidnight >= daySunriseMin &&
        istClock.minutesSinceMidnight <= daySunsetMin;
      if (selectedYmd === istClock.ymd) {
        expectedSoFarKwh = round2(
          validItems.reduce(
            (s, x) =>
              s +
              Number(
                x.canonical?.today?.expectedSoFarKwh ??
                  x.model.lookupAtMinute(istClock.minutesSinceMidnight)?.cumKwh ??
                  0
              ),
            0
          )
        );
      } else {
        expectedSoFarKwh = expectedDayKwh;
      }
    }

    const [sy, sm, sd] = selectedYmd.split("-").map((n) => parseInt(n, 10));
    const [py, pm, pd] = prevDayYmd.split("-").map((n) => parseInt(n, 10));
    const isSelectedToday = selectedYmd === istClock.ymd;
    const [plantRawList, prevRawList, selectedDaysArr, prevDaysArr] = await Promise.all([
      Promise.all(
        targetPlants.map(async (p) => ({
          plant: p,
          raw: await resolveRawDayForStation(p, selectedYmd, istClock),
        }))
      ),
      Promise.all(
        targetPlants.map(async (p) => ({
          plant: p,
          raw: await resolveRawDayForStation(p, prevDayYmd, istClock),
        }))
      ),
      isSelectedToday
        ? Promise.resolve([])
        : Promise.all(targetPlants.map((p) => resolveMonthDaysForStation(p, sy, sm, istClock))),
      isSelectedToday
        ? Promise.resolve([])
        : Promise.all(targetPlants.map((p) => resolveMonthDaysForStation(p, py, pm, istClock))),
    ]);

    const startMin = Math.max(300, Math.floor((daySunriseMin - 10) / 5) * 5);
    const endMin = Math.min(1170, Math.ceil((daySunsetMin + 10) / 5) * 5);

    const bucketMap = new Map();
    const ensureBucket = (slot) => {
      if (!bucketMap.has(slot)) {
        const expectedKw =
          validItems.length > 0
            ? round2(validItems.reduce((s, x) => s + (Number(x.model.lookupAtMinute(slot)?.kw) || 0), 0))
            : 0;
        bucketMap.set(slot, {
          minute: slot,
          time: formatHm(slot),
          actualKw: null,
          estimatedKw: null,
          source: "offline",
          dcKw: null,
          prevDayKw: null,
          expectedKw,
          perPlant: {},
        });
      }
      return bucketMap.get(slot);
    };

    for (let m = startMin; m <= endMin; m += 5) {
      ensureBucket(m);
    }

    const activeSampleMinutes = new Set();
    const rawByStation = new Map();

    for (const { plant, raw } of plantRawList) {
      rawByStation.set(plant.stationId, raw);
      const genSeries = Array.isArray(raw)
        ? raw.find((s) => s.variable === "generationPower") || raw.find((s) => s.variable === "pvPower")
        : null;
      const pvSeries = Array.isArray(raw) ? raw.find((s) => s.variable === "pvPower") : null;

      const pts = Array.isArray(genSeries?.data) ? genSeries.data : [];
      for (const pt of pts) {
        const min = parsePointMinutes(pt?.time);
        if (min === null || min < startMin || min > endMin) continue;
        const slot = Math.round(min / 5) * 5;
        const val = Math.max(0, parseFloat(pt?.value) || 0);
        const b = ensureBucket(slot);
        b.perPlant[plant.stationId] = round2(val);
        b.actualKw = round2((b.actualKw ?? 0) + val);
        activeSampleMinutes.add(slot);
      }

      const pvPts = Array.isArray(pvSeries?.data) ? pvSeries.data : [];
      for (const pt of pvPts) {
        const min = parsePointMinutes(pt?.time);
        if (min === null || min < startMin || min > endMin) continue;
        const slot = Math.round(min / 5) * 5;
        const val = Math.max(0, parseFloat(pt?.value) || 0);
        const b = ensureBucket(slot);
        b.dcKw = round2((b.dcKw ?? 0) + val);
        if (val > 0.01) hasDcCurve = true;
      }
    }

    for (const { raw } of prevRawList) {
      const prevSeries = Array.isArray(raw)
        ? raw.find((s) => s.variable === "generationPower") || raw.find((s) => s.variable === "pvPower")
        : null;
      const pts = Array.isArray(prevSeries?.data) ? prevSeries.data : [];
      for (const pt of pts) {
        const min = parsePointMinutes(pt?.time);
        if (min === null || min < startMin || min > endMin) continue;
        const slot = Math.round(min / 5) * 5;
        const val = Math.max(0, parseFloat(pt?.value) || 0);
        const b = ensureBucket(slot);
        b.prevDayKw = round2((b.prevDayKw ?? 0) + val);
        if (val > 0.01) hasPrevDayCurve = true;
      }
    }

    // Reconstruct confirmed outage buffer & bridged curve identically to Website SolarComparisonChart
    const gapModels = [];
    const manualGridOffDatesSetting = Array.isArray(settings.manualGridOffDates) ? settings.manualGridOffDates : [];
    let allManualGridOff = targetPlants.length > 0;

    for (let idx = 0; idx < targetPlants.length; idx++) {
      const p = targetPlants[idx];
      const item = plantModels[idx];
      const canonical = item?.canonical || canonicalByStation.get(p.stationId) || null;
      const model = item?.model || null;
      const raw = rawByStation.get(p.stationId) || [];
      const manualList = Array.isArray(canonical?.manualGridOffDates)
        ? canonical.manualGridOffDates
        : manualGridOffDatesSetting;
      const isManualGridOff = manualList.includes(selectedYmd) || Boolean(item?.ledgerRow?.isManualGridOff);
      if (!isManualGridOff) allManualGridOff = false;

      let plantCloudKwh = 0;
      const isTodayConfirmed = isSelectedToday ? Boolean(canonical?.today?.isConfirmed) : true;
      if (isSelectedToday) {
        if (canonical?.today && typeof canonical.today.cloudKwh === "number") {
          plantCloudKwh = isTodayConfirmed ? canonical.today.cloudKwh : 0;
        } else {
          plantCloudKwh = Number(canonical?.today?.displayKwh || 0);
        }
      } else {
        const dayRows = selectedDaysArr[idx] || [];
        const fromMonth = Number(dayRows.find((d) => d.index === sd)?.value) || 0;
        const fromCanonicalYest =
          selectedYmd === istClock.yesterdayYmd && canonical?.yesterday?.isConfirmed
            ? Number(canonical.yesterday.displayKwh || 0)
            : 0;
        const fromSnapYest =
          selectedYmd === istClock.yesterdayYmd
            ? Number(snapshots.get(p.stationId)?.waaree?.summary?.generationYesterday || 0)
            : 0;
        const fromLedger =
          item?.ledgerRow?.isConfirmed && Number(item?.ledgerRow?.realKwh || 0) > 0
            ? Number(item.ledgerRow.realKwh)
            : 0;
        plantCloudKwh = Math.max(fromMonth, fromCanonicalYest, fromSnapYest, fromLedger);
      }

      const reconciledMap = canonical?.reconciledBufferByYmd || {};
      const hasExplicitReconciled = Object.prototype.hasOwnProperty.call(reconciledMap, selectedYmd);
      const targetBufferOverrideKwh = isManualGridOff
        ? 0
        : hasExplicitReconciled
        ? Number(reconciledMap[selectedYmd]) || 0
        : isSelectedToday
        ? Number(canonical?.today?.bufferKwh ?? 0)
        : null;
      const isWifiOfflineFullDay = Boolean(
        isSelectedToday &&
          !isTodayConfirmed &&
          plantCloudKwh <= 0.05 &&
          !isManualGridOff &&
          (Boolean(canonical?.today?.isEstimated) ||
            isTodayDaylight ||
            (targetBufferOverrideKwh || 0) > 0.05)
      );

      let gapRecovery = null;
      if (model && (!isSelectedToday || isTodayDaylight || plantCloudKwh > 0.05 || (targetBufferOverrideKwh || 0) > 0.05 || istClock.minutesSinceMidnight > daySunriseMin)) {
        const parsed = parseRawTelemetry(
          Array.isArray(raw) ? raw : [],
          model.sunriseMin ?? daySunriseMin,
          model.sunsetMin ?? daySunsetMin
        );
        try {
          gapRecovery = reconstructConfirmedGapCurve({
            parsed,
            physicsModel: model,
            eepromKwh: plantCloudKwh,
            acCapacityKw: item?.acCapacityKw || p.capacityKwp || 3.0,
            surfaceLossPct: item?.surfaceLossPct || 0,
            ymd: selectedYmd,
            todayYmd: istClock.ymd,
            commissioningYmd: p.createdDate || "2026-10-28",
            nowMinutesIst: istClock.minutesSinceMidnight,
            isManualGridOff,
            isWifiOfflineFullDay,
            targetBufferOverrideKwh,
          });
        } catch {
          gapRecovery = null;
        }
      }

      const plantBufferKwh = isManualGridOff
        ? 0
        : isSelectedToday
        ? Number(canonical?.today?.bufferKwh ?? gapRecovery?.bufferedKwh ?? 0)
        : Math.max(
            0,
            hasExplicitReconciled
              ? Number(reconciledMap[selectedYmd]) || 0
              : Number(gapRecovery?.bufferedKwh ?? 0)
          );

      cloudDayKwh += plantCloudKwh;
      bufferDayKwh += plantBufferKwh;
      gapModels.push({
        stationId: p.stationId,
        gapRecovery,
        isManualGridOff,
        plantBufferKwh,
      });
    }

    cloudDayKwh = round2(cloudDayKwh);
    bufferDayKwh = round2(bufferDayKwh);
    hasEstimatedBuffer = bufferDayKwh > 0.05;

    hourlyCurve = Array.from(bucketMap.values()).sort((a, b) => a.minute - b.minute);

    // Mask future points when viewing today & tag Real / Estimated / Future
    const cutoffMin = isSelectedToday ? istClock.minutesSinceMidnight + 5 : 24 * 60 + 60;
    const isTodayFullOfflineEst =
      isSelectedToday &&
      isTodayDaylight &&
      !allManualGridOff &&
      cloudDayKwh <= 0.05 &&
      (hasEstimatedBuffer || gapModels.some((gm) => gm.gapRecovery?.hasBridgedGaps));
    const avgGapScale = (() => {
      const kVals = gapModels
        .map((gm) => gm.gapRecovery?.bridgedSegments?.[0]?.kGapApplied)
        .filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0);
      if (kVals.length === 0) return 1.0;
      return kVals.reduce((s, v) => s + v, 0) / kVals.length;
    })();

    for (const pt of hourlyCurve) {
      if (isSelectedToday && pt.minute > cutoffMin) {
        pt.actualKw = null;
        pt.dcKw = null;
        pt.estimatedKw = null;
        pt.source = "future";
        continue;
      }

      let bridgedSum = 0;
      let hasBridgedAtSlot = false;
      let hasEepromBridge = false;
      for (const gm of gapModels) {
        if (!gm.gapRecovery?.hasBridgedGaps) continue;
        const hit = lookupBridgedGapAtMinute(gm.gapRecovery, pt.minute);
        if (hit) {
          hasBridgedAtSlot = true;
          if (hit.kind === "EEPROM_CONFIRMED") hasEepromBridge = true;
          const plantReal = pt.perPlant?.[gm.stationId];
          const bridgedKw = typeof plantReal === "number" ? plantReal : hit.kw;
          if (typeof plantReal !== "number" && bridgedKw > 0) {
            pt.perPlant[gm.stationId] = round2(bridgedKw);
          }
          bridgedSum += bridgedKw;
        } else if (typeof pt.perPlant?.[gm.stationId] === "number") {
          bridgedSum += pt.perPlant[gm.stationId];
        } else if (
          isTodayFullOfflineEst &&
          pt.minute >= daySunriseMin &&
          pt.minute <= istClock.minutesSinceMidnight + 2
        ) {
          const modelItem = plantModels.find((x) => x.plant.stationId === gm.stationId);
          const mKw = Number(modelItem?.model?.lookupAtMinute(pt.minute)?.kw ?? 0);
          if (mKw > 0) {
            pt.perPlant[gm.stationId] = round2(Math.max(0, mKw * avgGapScale));
          }
        }
      }

      if (pt.actualKw !== null) {
        pt.source = "real";
        // Seamless junction on boundary timestamps where estimated segment meets real dot
        pt.estimatedKw = hasBridgedAtSlot ? round2(pt.actualKw) : null;
      } else if (hasBridgedAtSlot) {
        pt.estimatedKw = round2(bridgedSum);
        pt.source = hasEepromBridge ? "eeprom_bridge" : "estimated";
      } else if (isTodayFullOfflineEst && pt.minute >= daySunriseMin && pt.minute <= istClock.minutesSinceMidnight + 2) {
        // Bridge the final <=10 min seam up to `now` so the dashed curve meets the live Sun beacon seamlessly
        pt.estimatedKw = round2(Math.max(0, pt.expectedKw * avgGapScale));
        pt.source = "estimated";
      } else if (allManualGridOff) {
        pt.estimatedKw = null;
        pt.source = "grid_off";
      } else {
        pt.estimatedKw = null;
        pt.source = "offline";
      }
    }

    // Build per-station Day Summary breakdown for 1-by-1 & 2-by-2 comparison
    for (let idx = 0; idx < targetPlants.length; idx++) {
      const p = targetPlants[idx];
      const gm = gapModels[idx];
      const item = plantModels[idx];
      const snap = snapshots.get(p.stationId);
      const canonical = item?.canonical || canonicalByStation.get(p.stationId) || null;
      const cap = item?.effectiveCap ?? p.capacityKwp ?? 3.0;
      const pCloud = isSelectedToday
        ? Boolean(canonical?.today?.isConfirmed)
          ? Number(canonical?.today?.cloudKwh ?? 0)
          : 0
        : Math.max(
            Number(selectedDaysArr[idx]?.find((d) => d.index === sd)?.value || 0),
            selectedYmd === istClock.yesterdayYmd && canonical?.yesterday?.isConfirmed
              ? Number(canonical.yesterday.displayKwh || 0)
              : 0,
            Number(item?.ledgerRow?.isConfirmed ? item.ledgerRow.realKwh : 0)
          );
      const pBuf = Number(gm?.plantBufferKwh ?? 0);
      let pActual = round2(pCloud + pBuf);
      if (isSelectedToday) {
        pActual = round2(Math.max(plantTodayById.get(p.stationId) || 0, pActual));
      }
      const pExpectedDay = round1(Number(item?.model?.targetDailyModelKwh ?? 0));
      const pExpectedSoFar = isSelectedToday
        ? round2(
            Number(
              canonical?.today?.expectedSoFarKwh ??
                item?.model?.lookupAtMinute(istClock.minutesSinceMidnight)?.cumKwh ??
                0
            )
          )
        : pExpectedDay;
      let pPeakKw = 0;
      let pPeakTime = "--";
      for (const pt of hourlyCurve) {
        const val = pt.perPlant?.[p.stationId];
        if (typeof val === "number" && val > pPeakKw) {
          pPeakKw = val;
          pPeakTime = formatMinute12h(pt.minute);
        }
      }
      const pDenom = isSelectedToday && isTodayDaylight && pExpectedSoFar > 0.1 ? pExpectedSoFar : pExpectedDay;
      const pMatch = pDenom > 0.1 && pActual > 0 ? Math.min(130, Math.round((pActual / pDenom) * 100)) : null;
      plantDaySummaries[p.stationId] = {
        stationId: p.stationId,
        plantName: p.plantName,
        capacityKwp: round2(cap),
        actualKwh: pActual,
        cloudKwh: round2(pCloud),
        bufferKwh: round2(pBuf),
        expectedKwh: pExpectedDay,
        expectedSoFarKwh: round1(pExpectedSoFar),
        peakKw: round2(pPeakKw),
        peakTime: pPeakTime,
        matchPct: pMatch,
        specificYield: cap > 0 ? round2(pActual / cap) : 0,
        dataStatus: gm?.isManualGridOff && pCloud <= 0.05 ? "grid_off" : pBuf > 0.05 ? (pCloud > 0.05 ? "mixed" : "estimated") : "real",
        isOnline: Boolean(snap?.waaree?.isHardwareLive),
      };
    }

    // Build Website-matched outage buffer zones (morning pre-connect, midday dropouts, evening tail)
    const rawZones = [];
    for (const gm of gapModels) {
      const segs = gm.gapRecovery?.bridgedSegments || [];
      for (const seg of segs) {
        if (seg.endMin <= seg.startMin + 5) continue;
        rawZones.push({
          startMin: Math.round(seg.startMin),
          endMin: Math.round(seg.endMin),
          kwh: round2(seg.recoveredKwh),
          kind: seg.kind === "EEPROM_CONFIRMED" ? "eeprom_bridge" : "estimated",
          isMorningPreConnect: Boolean(seg.isMorningPreConnect),
        });
      }
    }
    rawZones.sort((a, b) => a.startMin - b.startMin);
    for (const z of rawZones) {
      const prevZ = outageZones[outageZones.length - 1];
      if (prevZ && z.startMin <= prevZ.endMin + 5 && z.kind === prevZ.kind) {
        prevZ.endMin = Math.max(prevZ.endMin, z.endMin);
        prevZ.kwh = round2(prevZ.kwh + z.kwh);
      } else {
        outageZones.push({ ...z });
      }
    }
    if (isTodayFullOfflineEst && istClock.minutesSinceMidnight > daySunriseMin + 5) {
      const visualEnd = Math.min(daySunsetMin, istClock.minutesSinceMidnight);
      if (outageZones.length > 0) {
        const lastZ = outageZones[outageZones.length - 1];
        if (lastZ.kind === "estimated" && lastZ.endMin < visualEnd) {
          lastZ.endMin = visualEnd;
        }
      } else {
        outageZones.push({
          startMin: Math.round(daySunriseMin),
          endMin: Math.round(visualEnd),
          kwh: round2(bufferDayKwh > 0.05 ? bufferDayKwh : actualDayKwh),
          kind: "estimated",
          isMorningPreConnect: true,
        });
      }
    }

    // Preserve `dayGaps` (outage zones if present, else interior raw sample gaps)
    if (outageZones.length > 0) {
      dayGaps = outageZones.map((z) => ({
        startMin: z.startMin,
        endMin: z.endMin,
        durationMin: z.endMin - z.startMin,
        kwh: z.kwh,
        kind: z.kind,
      }));
    } else {
      const sortedSamples = Array.from(activeSampleMinutes).sort((a, b) => a - b);
      const sunriseCut = daySunriseMin + 15;
      const sunsetCut = daySunsetMin - 15;
      for (let i = 1; i < sortedSamples.length; i++) {
        const prevM = sortedSamples[i - 1];
        const currM = sortedSamples[i];
        const diff = currM - prevM;
        if (diff > 16 && currM > sunriseCut && prevM < sunsetCut) {
          dayGaps.push({ startMin: prevM, endMin: currM, durationMin: diff });
        }
      }
    }

    for (const pt of hourlyCurve) {
      if (pt.actualKw !== null && pt.actualKw > peakKw) {
        peakKw = pt.actualKw;
        peakTime = formatMinute12h(pt.minute);
      }
    }
    if (peakKw <= 0.01 && hasEstimatedBuffer) {
      for (const pt of hourlyCurve) {
        if (pt.estimatedKw !== null && pt.estimatedKw > peakKw) {
          peakKw = pt.estimatedKw;
          peakTime = `${formatMinute12h(pt.minute)} (Est)`;
        }
      }
    }

    if (isSelectedToday) {
      actualDayKwh = round2(Math.max(summaryTodayKwh, cloudDayKwh + bufferDayKwh));
      if (cloudDayKwh <= 0.05 && actualDayKwh > 0.05 && !allManualGridOff && bufferDayKwh <= 0.05) {
        bufferDayKwh = actualDayKwh;
        hasEstimatedBuffer = true;
      }
      prevDayKwh = round1(summaryYesterdayKwh);
    } else {
      actualDayKwh = round2(cloudDayKwh + bufferDayKwh);
      prevDayKwh = round1(
        prevDaysArr.reduce((acc, list) => acc + (Number(list.find((d) => d.index === pd)?.value) || 0), 0)
      );
    }

    if (allManualGridOff && cloudDayKwh <= 0.05) {
      dayDataStatus = "grid_off";
    } else if (hasEstimatedBuffer && cloudDayKwh > 0.05) {
      dayDataStatus = "mixed";
    } else if (hasEstimatedBuffer) {
      dayDataStatus = "estimated";
    } else {
      dayDataStatus = "real";
    }
  }

  // Shared per-day reconciled breakdown helper (reused by both Week and Month views without mutating Month raw cloud `kwh`)
  const manualGridOffSetting = Array.isArray(settings.manualGridOffDates) ? settings.manualGridOffDates : [];
  const computeDayReconciledBreakdown = (ymd, dayNum, plantLists) => {
    let realKwh = 0;
    let bufferKwh = 0;
    let expectedKwh = 0;
    let totalPerPlantSum = 0;
    let anyManualGridOff = targetPlants.length > 0;
    const perPlant = {};

    for (let idx = 0; idx < targetPlants.length; idx++) {
      const p = targetPlants[idx];
      const canonical = canonicalByStation.get(p.stationId) || null;
      const snap = snapshots.get(p.stationId) || null;
      const ledger = Array.isArray(snap?.intelligenceReport?.dailyLedger)
        ? snap.intelligenceReport.dailyLedger
        : [];
      const entry = ledger.find((row) => row.ymd === ymd) || null;
      const manualList = Array.isArray(canonical?.manualGridOffDates)
        ? canonical.manualGridOffDates
        : manualGridOffSetting;
      const isManualGridOff = manualList.includes(ymd) || Boolean(entry?.isManualGridOff);
      if (!isManualGridOff) anyManualGridOff = false;

      let pReal = 0;
      if (ymd === istClock.ymd) {
        pReal = Number(canonical?.today?.cloudKwh ?? 0);
        if (pReal <= 0 && (plantTodayById.get(p.stationId) || 0) > 0) {
          pReal = Math.max(0, (plantTodayById.get(p.stationId) || 0) - Number(canonical?.today?.bufferKwh ?? 0));
        }
      } else {
        const list = plantLists[idx] || [];
        pReal = Number(list.find((x) => x.index === dayNum)?.value) || 0;
      }

      const pBuf =
        isManualGridOff || ymd > istClock.ymd
          ? 0
          : Math.max(
              0,
              Number(
                canonical?.reconciledBufferByYmd?.[ymd] ??
                  (ymd === istClock.ymd ? canonical?.today?.bufferKwh : 0)
              ) || 0
            );

      const pExp =
        ymd === istClock.ymd
          ? Number(canonical?.today?.fullDayTargetKwh ?? entry?.modeledAfterSoilingKwh ?? 0)
          : Number(entry?.modeledAfterSoilingKwh ?? 0);

      const pTotal =
        ymd === istClock.ymd
          ? Math.max(pReal + pBuf, Number(plantTodayById.get(p.stationId) || 0))
          : pReal + pBuf;

      perPlant[p.stationId] = {
        kwh: round1(pTotal),
        realKwh: round1(pReal),
        bufferKwh: round1(pBuf),
        expectedKwh: round1(pExp),
      };

      realKwh += pReal;
      bufferKwh += pBuf;
      expectedKwh += pExp;
      totalPerPlantSum += pTotal;
    }

    const rReal = round1(realKwh);
    const rBuf = round1(bufferKwh);
    const totalKwh =
      ymd === istClock.ymd && summaryTodayKwh > totalPerPlantSum
        ? round1(summaryTodayKwh)
        : round1(totalPerPlantSum);
    const dataStatus =
      anyManualGridOff && rReal <= 0.05
        ? "grid_off"
        : rBuf > 0.05 && rReal > 0.05
        ? "mixed"
        : rBuf > 0.05
        ? "estimated"
        : "real";

    return {
      realKwh: rReal,
      bufferKwh: rBuf,
      totalKwh,
      expectedKwh: round1(expectedKwh),
      dataStatus,
      perPlant,
    };
  };

  // 2. WEEK MODE: Real 7 IST days ending on selected date (`dateParam` or today)
  const past7Days = [];
  const weekEndYmd = safeMode === "week" ? selectedYmd : istClock.ymd;
  if (safeMode === "week" || safeMode === "day") {
    const neededMonths = new Set();
    const dates7 = [];
    for (let offset = -6; offset <= 0; offset++) {
      const ymd = shiftYmdStr(weekEndYmd, offset);
      const [yNum, mNum, dNum] = ymd.split("-").map((n) => parseInt(n, 10));
      dates7.push({
        ymd,
        year: yNum,
        month: mNum,
        day: dNum,
        shortLabel: `${IST_MONTH_SHORT[mNum - 1] || ""} ${String(dNum).padStart(2, "0")}`,
      });
      neededMonths.add(`${yNum}-${mNum}`);
    }
    const monthLookup = new Map();
    await Promise.all(
      Array.from(neededMonths).map(async (ymKey) => {
        const [yStr, mStr] = ymKey.split("-");
        const perPlant = await Promise.all(
          targetPlants.map((p) => resolveMonthDaysForStation(p, Number(yStr), Number(mStr), istClock))
        );
        monthLookup.set(ymKey, perPlant);
      })
    );
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    for (const d of dates7) {
      const dt = new Date(Date.UTC(d.year, d.month - 1, d.day, 12, 0, 0));
      const dayLabel = d.ymd === istClock.ymd ? "Today" : dayNames[dt.getUTCDay()];
      const plantLists = monthLookup.get(`${d.year}-${d.month}`) || [];
      const breakdown = computeDayReconciledBreakdown(d.ymd, d.day, plantLists);

      past7Days.push({
        ymd: d.ymd,
        day: dayLabel,
        date: d.shortLabel,
        kwh: breakdown.totalKwh,
        realKwh: breakdown.realKwh,
        bufferKwh: breakdown.bufferKwh,
        expectedKwh: breakdown.expectedKwh,
        dataStatus: breakdown.dataStatus,
        perPlant: breakdown.perPlant,
      });
    }
  }

  // 3. MONTH MODE
  let monthDays = [];
  const targetYm = /^\d{4}-\d{2}$/.test(String(ymParam || "")) ? ymParam : istClock.ym;
  if (safeMode === "month") {
    const [my, mm] = targetYm.split("-").map((n) => parseInt(n, 10));
    const daysCount = new Date(Date.UTC(my, mm, 0)).getUTCDate();
    const perPlantMonth = await Promise.all(
      targetPlants.map((p) => resolveMonthDaysForStation(p, my, mm, istClock))
    );
    for (let dNum = 1; dNum <= daysCount; dNum++) {
      const ymd = `${my}-${String(mm).padStart(2, "0")}-${String(dNum).padStart(2, "0")}`;
      if (ymd > istClock.ymd) break;
      let val = perPlantMonth.reduce(
        (acc, list) => acc + (Number(list.find((x) => x.index === dNum)?.value) || 0),
        0
      );
      if (ymd === istClock.ymd && summaryTodayKwh > val) {
        val = summaryTodayKwh;
      }
      const breakdown = computeDayReconciledBreakdown(ymd, dNum, perPlantMonth);
      monthDays.push({
        day: dNum,
        ymd,
        label: `${IST_MONTH_SHORT[mm - 1]} ${dNum}`,
        kwh: round1(val),
        realKwh: breakdown.realKwh,
        bufferKwh: breakdown.bufferKwh,
        totalWithBufferKwh: breakdown.totalKwh,
        expectedKwh: breakdown.expectedKwh,
        dataStatus: breakdown.dataStatus,
        perPlant: breakdown.perPlant,
      });
    }
  }

  // 4. YEAR MODE
  let yearMonths = [];
  const targetYear = Number(yearParam) > 2018 ? Number(yearParam) : istClock.year;
  if (safeMode === "year") {
    const histCache = loadHistoryCache();
    const perPlantYear = await Promise.all(
      targetPlants.map(async (p) => {
        const cached = histCache[`${p.stationId}_year_months_${targetYear}`];
        if (Array.isArray(cached) && cached.length > 0) return cached;
        if (p.token && !isBackoffActive()) {
          const series = await fetchWaareeYearReportInternal(p.stationId, targetYear, p.token).catch(() => []);
          const gen = series.find((v) => v.variable === "generation");
          if (Array.isArray(gen?.data)) {
            return gen.data.map((d) => ({ index: Number(d.index), value: Number(d.value) || 0 }));
          }
        }
        return [];
      })
    );
    for (let m = 1; m <= 12; m++) {
      if (targetYear === istClock.year && m > istClock.month) break;
      const perPlant = {};
      let val = 0;
      targetPlants.forEach((p, idx) => {
        let pVal = Number(perPlantYear[idx]?.find((x) => Number(x.index) === m)?.value) || 0;
        const mFloor = plantMonthById.get(p.stationId) || 0;
        if (targetYear === istClock.year && m === istClock.month && mFloor > pVal) {
          pVal = mFloor;
        }
        perPlant[p.stationId] = { kwh: round1(pVal) };
        val += pVal;
      });
      if (targetYear === istClock.year && m === istClock.month && summaryMonthKwh > val) {
        val = summaryMonthKwh;
      }
      yearMonths.push({
        month: m,
        label: IST_MONTH_SHORT[m - 1],
        kwh: round1(val),
        perPlant,
      });
    }
  }

  // Build fleet 2-by-2 comparison summary when comparing 2+ plants across any timeframe
  let compareSummary = null;
  if (fleetPlants.length >= 2 && targetPlants.length >= 2) {
    const totalPeriodKwh =
      safeMode === "day"
        ? Math.max(0.01, actualDayKwh)
        : safeMode === "week"
        ? Math.max(0.01, past7Days.reduce((s, d) => s + (d.kwh || 0), 0))
        : safeMode === "month"
        ? Math.max(0.01, monthDays.reduce((s, d) => s + (d.totalWithBufferKwh ?? d.kwh ?? 0), 0))
        : Math.max(0.01, yearMonths.reduce((s, m) => s + (m.kwh || 0), 0));

    compareSummary = targetPlants.map((p) => {
      const cap =
        canonicalByStation.get(p.stationId)?.config?.dcCapacityKwp ??
        resolvePlantDcCapacityKwp(p, settings, fleetPlants);
      if (safeMode === "day") {
        const ds = plantDaySummaries[p.stationId] || {};
        const pKwh = Number(ds.actualKwh ?? 0);
        return {
          stationId: p.stationId,
          plantName: p.plantName,
          capacityKwp: round2(cap),
          totalKwh: round2(pKwh),
          expectedKwh: round1(Number(ds.expectedKwh ?? 0)),
          matchPct: ds.matchPct ?? null,
          peakKw: round2(Number(ds.peakKw ?? 0)),
          peakTime: ds.peakTime || "--",
          specificYield: cap > 0 ? round2(pKwh / cap) : 0,
          sharePct: totalPeriodKwh > 0.05 ? Math.round((pKwh / totalPeriodKwh) * 100) : 0,
          dataStatus: ds.dataStatus || "real",
        };
      }
      const rows = safeMode === "week" ? past7Days : safeMode === "month" ? monthDays : yearMonths;
      let sumKwh = 0;
      let sumExp = 0;
      for (const row of rows) {
        const cell = row?.perPlant?.[p.stationId];
        sumKwh += Number(cell?.kwh ?? 0);
        sumExp += Number(cell?.expectedKwh ?? 0);
      }
      const pMatch = sumExp > 0.1 && sumKwh > 0 ? Math.min(130, Math.round((sumKwh / sumExp) * 100)) : null;
      return {
        stationId: p.stationId,
        plantName: p.plantName,
        capacityKwp: round2(cap),
        totalKwh: round1(sumKwh),
        expectedKwh: round1(sumExp),
        matchPct: pMatch,
        peakKw: null,
        peakTime: null,
        specificYield: cap > 0 ? round2(sumKwh / cap) : 0,
        sharePct: totalPeriodKwh > 0.05 ? Math.round((sumKwh / totalPeriodKwh) * 100) : 0,
        dataStatus: "real",
      };
    });
  }

  const scoreDenominatorKwh =
    selectedYmd === istClock.ymd && isTodayDaylight && expectedSoFarKwh > 0.1
      ? expectedSoFarKwh
      : expectedDayKwh;
  const matchPct =
    scoreDenominatorKwh > 0.1 && actualDayKwh > 0
      ? Math.min(130, Math.round((actualDayKwh / scoreDenominatorKwh) * 100))
      : null;

  const weekStartYmd = shiftYmdStr(weekEndYmd, -6);
  const attribution =
    safeMode === "day"
      ? summarizeAttribution(snapshots, targetPlants, (d) => d.ymd === selectedYmd)
      : safeMode === "week"
      ? summarizeAttribution(snapshots, targetPlants, (d) => d.ymd >= weekStartYmd && d.ymd <= weekEndYmd)
      : safeMode === "month"
      ? summarizeAttribution(snapshots, targetPlants, (d) => String(d.ymd).startsWith(targetYm))
      : summarizeAttribution(snapshots, targetPlants, (d) => String(d.ymd).startsWith(String(targetYear)));

  return {
    errno: 0,
    context: resolvedContext,
    isCombined,
    mode: safeMode,
    selectedYmd,
    selectedYm: targetYm,
    selectedYear: targetYear,
    todayKwh: round2(summaryTodayKwh),
    yesterdayKwh: round1(summaryYesterdayKwh),
    monthKwh: round1(summaryMonthKwh),
    lifetimeKwh: round1(summaryLifetimeKwh),
    daySummary: {
      actualKwh: actualDayKwh,
      cloudKwh: cloudDayKwh,
      bufferKwh: bufferDayKwh,
      hasEstimatedBuffer,
      dataStatus: dayDataStatus,
      expectedKwh: expectedDayKwh,
      expectedSoFarKwh,
      isTodayDaylight,
      matchPct,
      peakKw: round2(peakKw),
      peakTime,
      sunriseLabel,
      sunsetLabel,
      prevDayYmd,
      prevDayKwh,
      hasDcCurve,
      hasPrevDayCurve,
      dayGaps,
      outageZones,
    },
    attribution,
    hourlyCurve,
    past7Days,
    monthDays,
    yearMonths,
    plantDaySummaries: Object.keys(plantDaySummaries).length > 0 ? plantDaySummaries : undefined,
    compareSummary,
    fleetPlantCount: fleetPlants.length,
    plants: targetPlants.map((p) => ({
      stationId: p.stationId,
      plantName: p.plantName,
      capacityKwp: round2(
        canonicalByStation.get(p.stationId)?.config?.dcCapacityKwp ??
          resolvePlantDcCapacityKwp(p, settings, fleetPlants)
      ),
    })),
  };
}

/**
 * Build real System Health payload with per-inverter selector, MPPT, Grid, Alarms, and 14-day sync log.
 */
/**
 * Build single-plant real System Health record (inverter, MPPT, Grid, Thermal/Safety, Alarms, 14-day sync log).
 */
async function buildSinglePlantHealthRecord(activePlant, snap, healthSettings, fleetPlants, istClock) {
  const w = snap?.waaree || {};
  const sum = w.summary || {};

  // Try live WebSocket / cached electrical channels for this specific plant
  const isStandbyWindow = istClock.minutesSinceMidnight < 370 || istClock.minutesSinceMidnight > 1080;
  let elec = w.realElectrical || getCachedDeviceRealAll(w.realElectrical?.deviceID || null);
  let devInfo = null;
  if (activePlant.token && !isBackoffActive()) {
    try {
      const devOut = await fetchWaareeDeviceListInternal(
        activePlant.stationId,
        activePlant.token,
        false,
        DEVICE_LIST_CACHE_TTL_MS
      );
      devInfo = devOut.device;
      if (devInfo?.deviceID && !elec && !isStandbyWindow && w.isHardwareLive) {
        elec = await fetchDeviceRealAllWebSocket(devInfo.deviceID, activePlant.token, 30000, 2200);
      }
    } catch {}
  }

  let alarms = Array.isArray(w.alarms?.alarms) ? w.alarms.alarms : [];
  if (!w.alarms && alarms.length === 0 && activePlant.token && !isBackoffActive()) {
    try {
      const al = await fetchWaareeAlarmsToday(activePlant.stationId, activePlant.token, devInfo?.deviceSN || "");
      alarms = Array.isArray(al?.alarms) ? al.alarms : [];
    } catch {}
  }

  const isNight = istClock.minutesSinceMidnight < 370 || istClock.minutesSinceMidnight > 1080;
  const pv1V = elec?.dc?.pv1?.volt ?? null;
  const pv1I = elec?.dc?.pv1?.current ?? null;
  const pv1Kw = elec?.dc?.pv1?.powerKw ?? null;
  const gridV = elec?.grid?.r?.volt ?? null;
  const gridI = elec?.grid?.r?.current ?? null;
  const gridHz = elec?.grid?.r?.freqHz ?? null;
  const acKw = elec?.grid?.totalAcKw ?? elec?.grid?.r?.powerKw ?? null;
  const phaseCount = elec?.grid?.phaseCount ?? 1;
  const invTemp = elec?.temperatures?.invTemp ?? null;
  const ambientTemp = elec?.temperatures?.ambientTemp ?? null;
  const boostTemp = elec?.temperatures?.boostTemp ?? null;
  const etaPct = elec?.efficiency?.etaPct ?? null;
  const conversionLossWatts = elec?.efficiency?.conversionLossWatts ?? null;
  const isoResistance = elec?.safety?.isoResistance ?? null;

  const mppt = [];
  if (pv1V != null || pv1I != null || pv1Kw != null) {
    mppt.push({
      string: "PV1",
      voltageV: round1(pv1V ?? 0),
      currentA: round1(pv1I ?? 0),
      powerW: Math.round((pv1Kw ?? 0) * 1000),
    });
  }
  for (const [key, label] of [
    ["pv2", "PV2"],
    ["pv3", "PV3"],
    ["pv4", "PV4"],
  ]) {
    const ch = elec?.dc?.[key];
    if (!ch) continue;
    const hasActivity = (ch.volt ?? 0) > 0.5 || (ch.powerKw ?? 0) > 0.01 || (ch.current ?? 0) > 0.05;
    if (!ch.isUnwired || hasActivity) {
      mppt.push({
        string: label,
        voltageV: round1(ch.volt ?? 0),
        currentA: round1(ch.current ?? 0),
        powerW: Math.round((ch.powerKw ?? 0) * 1000),
      });
    }
  }

  const hwMonth = sum.hardwareMonthKwh != null ? round1(sum.hardwareMonthKwh) : null;
  const cloudMonth = sum.generationMonth != null ? round1(sum.generationMonth) : null;
  const recoveredGapKwh =
    hwMonth != null && cloudMonth != null && hwMonth > cloudMonth
      ? round1(hwMonth - cloudMonth)
      : 0;

  const ledger = Array.isArray(snap?.intelligenceReport?.dailyLedger)
    ? snap.intelligenceReport.dailyLedger
    : [];
  const isSecondaryHealthPlant = isSecondaryFleetPlant(activePlant, fleetPlants);
  const plantSett = resolveScopedPlantSettings(activePlant, healthSettings, {
    usePlantCapacityOverride: isSecondaryHealthPlant,
    fleetPlants,
  });
  const healthCanonical = computePlantCanonicalSummary(activePlant, snap, healthSettings, {
    usePlantCapacityOverride: isSecondaryHealthPlant,
    fleetPlants,
  });
  const effectiveCap =
    healthCanonical?.config?.dcCapacityKwp ??
    resolvePlantDcCapacityKwp(activePlant, healthSettings, fleetPlants);
  let webHealthReport = null;
  if (healthCanonical) {
    try {
      webHealthReport = buildSystemHealthReport({
        canonicalSnapshot: healthCanonical,
        todayRaw: w.todayRaw || [],
        yesterdayRaw: w.yesterdayRaw || [],
        lastSyncedRaw: w.lastSyncedDay?.raw || null,
        liveFlow: w.flow || null,
        weatherData: snap?.weather || null,
        intelligenceReport: snap?.intelligenceReport || null,
        settings: plantSett,
      });
    } catch {}
  }
  const resolvedEtaPct =
    webHealthReport?.conversion?.weightedEtaPct ??
    webHealthReport?.conversion?.liveEtaPct ??
    etaPct;
  const resolvedHeatLossWatts =
    conversionLossWatts != null
      ? Math.round(conversionLossWatts)
      : webHealthReport?.conversion?.avgHeatLossWatts != null
      ? Math.round(webHealthReport.conversion.avgHeatLossWatts)
      : null;
  const resolvedCellTempC =
    webHealthReport?.thermalStress?.cellTempC ??
    healthCanonical?.thermalAndElectrical?.cellTempC ??
    null;
  const resolvedAmbientTempC =
    ambientTemp ?? snap?.weather?.current?.temperature ?? null;
  const loggerDeliveryPct = webHealthReport?.logger?.rawDeliveryPct ?? null;
  const healthTotals = resolvePlantEnergyTotals(
    activePlant,
    snap,
    healthSettings,
    healthCanonical,
    { usePlantCapacityOverride: isSecondaryHealthPlant, fleetPlants }
  );
  const healthTodayKwh = healthTotals.todayKwh;
  const sync14Days = [];
  for (let offset = -13; offset <= 0; offset++) {
    const d = shiftISTYmd(offset);
    const entry = ledger.find((x) => x.ymd === d.ymd);
    let kwh = entry?.realKwh ?? null;
    if (d.ymd === istClock.ymd && healthTodayKwh > (Number(kwh) || 0)) {
      kwh = healthTodayKwh;
    }
    const status =
      d.ymd === istClock.ymd && !w.isHardwareLive && !isNight
        ? "pending"
        : entry?.isConfirmed
        ? entry.dipCategory === "GRID_OUTAGE" || entry.wifiGapRecovered
          ? "recovered"
          : "complete"
        : kwh != null && kwh > 0
        ? "complete"
        : "offline";
    sync14Days.push({
      ymd: d.ymd,
      shortLabel: d.shortLabel,
      kwh: kwh != null ? round1(kwh) : 0,
      status,
    });
  }

  const invStatus = w.isHardwareLive
    ? "Generating"
    : isNight
    ? "Night Standby"
    : acKw && acKw > 0.05
    ? "Generating"
    : "Standby / Offline";

  const healthSecondary = isSecondaryFleetPlant(activePlant, fleetPlants);
  const healthSett = resolveScopedPlantSettings(activePlant, healthSettings, {
    usePlantCapacityOverride: healthSecondary,
    fleetPlants,
  });
  const healthSetup = healthSett.setupStatus || computeStationSetupStatus(healthSett, !healthSecondary);

  return {
    stationId: activePlant.stationId,
    plantName: activePlant.plantName,
    username: activePlant.username,
    capacityKwp: round2(effectiveCap),
    isOnline: Boolean(w.isHardwareLive),
    todayKwh: round2(healthTodayKwh),
    specificYieldToday: effectiveCap > 0 ? round2(healthTodayKwh / effectiveCap) : 0,
    statusLabel: w.alarms?.activeGridDropAlarm ? "Grid Cut" : invStatus,
    locationConfigured: healthSetup.locationConfigured,
    setupStatus: healthSetup,
    inverter: {
      model: devInfo?.deviceType || `Waaree ${round1(effectiveCap)} kW Inverter`,
      deviceSN: devInfo?.deviceSN || "",
      status: invStatus,
      efficiencyPct: resolvedEtaPct != null ? round1(resolvedEtaPct) : null,
      temperatureC:
        invTemp != null ? round1(invTemp) : resolvedCellTempC != null ? round1(resolvedCellTempC) : null,
      cellTempC: resolvedCellTempC != null ? round1(resolvedCellTempC) : null,
      loggerDeliveryPct: loggerDeliveryPct != null ? Math.round(loggerDeliveryPct) : null,
      lastPacketLabel: sum.lastUpdateDate || "Not synced",
    },
    mppt,
    grid: {
      voltageV: gridV != null ? round1(gridV) : null,
      currentA: gridI != null ? round1(gridI) : null,
      powerKw: acKw != null ? round2(acKw) : null,
      frequencyHz: gridHz != null ? round2(gridHz) : null,
      phaseCount,
      status: gridV != null && gridV > 160 ? "Synchronized" : isNight ? "Night Idle" : "Waiting",
    },
    thermalSafety: {
      ambientTempC: resolvedAmbientTempC != null ? round1(resolvedAmbientTempC) : null,
      cellTempC: resolvedCellTempC != null ? round1(resolvedCellTempC) : null,
      boostTempC: boostTemp != null ? round1(boostTemp) : null,
      conversionLossWatts: resolvedHeatLossWatts,
      isoResistanceMohm: isoResistance != null ? round2(isoResistance) : null,
      isoStatus:
        isoResistance == null
          ? isNight
            ? "Night Idle"
            : "Monitoring"
          : Number(isoResistance) >= 0.5
          ? "Protected"
          : "Check Isolation",
    },
    registerSync: {
      hardwareMonthKwh: hwMonth,
      hardwareTotalKwh: sum.hardwareTotalKwh != null ? round1(sum.hardwareTotalKwh) : null,
      cloudBaseMonthKwh: cloudMonth,
      recoveredGapKwh,
      lastUploadLabel: sum.hardwareSyncedLabel || sum.lastUpdateDate || "Synced",
    },
    alarms: alarms.slice(0, 10),
    sync14Days,
  };
}

/**
 * Build real System Health payload with per-inverter selector, 2-by-2 fleet health comparison,
 * MPPT, Grid, Alarms, and 14-day sync log.
 */
async function buildV2HealthPayload({ profile, selectedStationId, contextParam = "" }) {
  const istClock = getISTClockSnapshot();
  const healthSettings = loadSettings();
  const { plants: fleetPlants } = resolveFleetPlants(profile);
  const snapshots = await ensureStationSnapshots(fleetPlants, { force: false });

  if (fleetPlants.length === 0) {
    return {
      errno: 0,
      context: "combined",
      isCombined: false,
      fleetSummary: {
        totalInverters: 0,
        onlineCount: 0,
        avgEfficiencyPct: null,
        totalAcKw: 0,
        activeAlarmCount: 0,
        statusLabel: "No Inverter Linked",
      },
      plantsList: [],
      selectedStationId: "",
      inverter: null,
      mppt: [],
      grid: null,
      thermalSafety: null,
      registerSync: null,
      alarms: [],
      sync14Days: [],
      plantsHealth: [],
      combinedAlarms: [],
    };
  }

  const records = await Promise.all(
    fleetPlants.map((p) =>
      buildSinglePlantHealthRecord(p, snapshots.get(p.stationId) || null, healthSettings, fleetPlants, istClock)
    )
  );

  const plantsList = records.map((r) => ({
    stationId: r.stationId,
    plantName: r.plantName,
    username: r.username,
    capacityKwp: r.capacityKwp,
    isOnline: r.isOnline,
  }));

  const isCombined =
    fleetPlants.length > 1 &&
    (contextParam === "combined" || !selectedStationId || selectedStationId === "combined");
  const activeRecord = records.find((r) => r.stationId === selectedStationId) || records[0];
  const onlineCount = records.filter((r) => r.isOnline).length;
  const isNight = istClock.minutesSinceMidnight < 370 || istClock.minutesSinceMidnight > 1080;

  const etaValues = records
    .map((r) => r.inverter?.efficiencyPct)
    .filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0);
  const avgEfficiencyPct =
    etaValues.length > 0 ? round1(etaValues.reduce((s, v) => s + v, 0) / etaValues.length) : null;
  const totalAcKw = round2(records.reduce((s, r) => s + (Number(r.grid?.powerKw) || 0), 0));

  const combinedAlarms = records
    .flatMap((r) =>
      (Array.isArray(r.alarms) ? r.alarms : []).map((al) => ({
        ...al,
        stationId: r.stationId,
        plantName: r.plantName,
      }))
    )
    .slice(0, 20);

  return {
    errno: 0,
    context: isCombined ? "combined" : activeRecord.stationId,
    isCombined,
    fleetSummary: {
      totalInverters: records.length,
      onlineCount,
      avgEfficiencyPct,
      totalAcKw,
      activeAlarmCount: combinedAlarms.filter((a) => !a.isResolved).length,
      statusLabel: isNight
        ? "Night Standby"
        : onlineCount === records.length
        ? "All Systems Normal"
        : `${onlineCount}/${records.length} Online`,
    },
    plantsList,
    selectedStationId: activeRecord.stationId,
    inverter: activeRecord.inverter,
    mppt: activeRecord.mppt,
    grid: activeRecord.grid,
    thermalSafety: activeRecord.thermalSafety,
    registerSync: activeRecord.registerSync,
    alarms: activeRecord.alarms,
    sync14Days: activeRecord.sync14Days,
    plantsHealth: records,
    combinedAlarms,
  };
}

/**
 * Build real Savings, ROI Payback, DISCOM Billing Cycle, and Environmental payload.
 */
async function buildV2SavingsPayload({ profile, contextParam }) {
  const settings = loadSettings();
  const istClock = getISTClockSnapshot();
  const { plants: fleetPlants } = resolveFleetPlants(profile);
  const { targetPlants, isCombined, resolvedContext } = resolveContextPlants(fleetPlants, contextParam);
  const snapshots = await ensureStationSnapshots(targetPlants, { force: false });

  const defaultTariff = Number(settings.tariffPerKwh) || 7.35;
  const tariffEscalationPct = Number(settings.tariffEscalationPct) || 0;
  const billingCycleDay = Math.max(1, Math.min(28, Number(settings.billingCycleDay) || 1));

  let todayKwh = 0;
  let monthKwh = 0;
  let lifetimeKwh = 0;
  let todayInr = 0;
  let monthInr = 0;
  let lifetimeInr = 0;
  let totalCap = 0;
  let totalSystemCost = 0;
  let totalGovtSubsidyInr = 0;
  let totalPanelWashCostInr = 0;

  const plantSummaries = [];
  for (const p of targetPlants) {
    const isSecondary = isSecondaryFleetPlant(p, fleetPlants);
    const snap = snapshots.get(p.stationId);
    const plantSett = resolveScopedPlantSettings(p, settings, {
      usePlantCapacityOverride: isSecondary,
      fleetPlants,
    });
    const setupStatus = plantSett.setupStatus || computeStationSetupStatus(plantSett, !isSecondary);
    const financialsConfigured =
      setupStatus.financialsConfigured !== false &&
      plantSett.systemCost != null &&
      Number(plantSett.systemCost) > 0;
    const plantTariff = Number(plantSett.tariffPerKwh) || defaultTariff;
    const plantSysCost = financialsConfigured ? Math.max(1000, Number(plantSett.systemCost)) : null;
    const plantSub = financialsConfigured ? Math.max(0, Number(plantSett.govtSubsidyInr) || 0) : 0;
    const plantWash = Math.max(0, Number(plantSett.panelWashCostInr) || 0);

    const totals = resolvePlantEnergyTotals(p, snap, settings, null, {
      usePlantCapacityOverride: isSecondary,
      fleetPlants,
    });
    const cap = totals.canonical?.config?.dcCapacityKwp ?? resolvePlantDcCapacityKwp(p, settings, fleetPlants);
    totalCap += cap;
    todayKwh += totals.todayKwh;
    monthKwh += totals.monthKwh;
    lifetimeKwh += totals.lifetimeKwh;
    const pTodayInr = Math.round(totals.todayKwh * plantTariff);
    const pMonthInr = Math.round(totals.monthKwh * plantTariff);
    const pLifetimeInr = Math.round(totals.lifetimeKwh * plantTariff);
    todayInr += pTodayInr;
    monthInr += pMonthInr;
    lifetimeInr += pLifetimeInr;
    if (financialsConfigured && plantSysCost != null) {
      totalSystemCost += plantSysCost;
      totalGovtSubsidyInr += plantSub;
      totalPanelWashCostInr += plantWash;
    }

    plantSummaries.push({
      plant: p,
      cap,
      snap,
      totals,
      plantTariff,
      plantSysCost,
      plantSub: financialsConfigured ? plantSub : null,
      plantWash,
      financialsConfigured,
      setupStatus,
      todayInr: pTodayInr,
      monthInr: pMonthInr,
      lifetimeInr: pLifetimeInr,
    });
  }

  const configuredSummaries = plantSummaries.filter((ps) => ps.financialsConfigured);
  const hasConfiguredFinances = configuredSummaries.length > 0;
  const isPartialFinancialSetup =
    configuredSummaries.length > 0 && configuredSummaries.length < plantSummaries.length;
  const systemCost = hasConfiguredFinances ? Math.round(totalSystemCost) : null;
  const govtSubsidyInr = hasConfiguredFinances ? Math.round(totalGovtSubsidyInr) : null;
  const panelWashCostInr = hasConfiguredFinances
    ? Math.round(totalPanelWashCostInr)
    : Number(settings.panelWashCostInr) || 0;
  const tariff = lifetimeKwh > 0.1 ? round2(lifetimeInr / lifetimeKwh) : plantSummaries[0]?.plantTariff || defaultTariff;
  const distinctTariffs = new Set(plantSummaries.map((x) => round2(x.plantTariff)));
  const hasMixedTariffs = distinctTariffs.size > 1;
  const usingDefaultTariff =
    plantSummaries.length === 1 && plantSummaries[0]?.setupStatus?.tariffConfigured === false;
  const netInvestmentInr =
    hasConfiguredFinances && systemCost != null
      ? Math.max(1000, systemCost - (govtSubsidyInr || 0))
      : null;
  const daysElapsedInMonth = Math.max(1, istClock.day);
  const avgDailyKwh = monthKwh > 0 ? monthKwh / daysElapsedInMonth : totalCap * 3.8;
  let projectedAnnualInr = Math.round(avgDailyKwh * 365 * tariff);

  const configuredLifetimeKwh = configuredSummaries.reduce((s, x) => s + x.totals.lifetimeKwh, 0);
  const configuredLifetimeInr = configuredSummaries.reduce((s, x) => s + x.lifetimeInr, 0);
  const excludedUnconfiguredLifetimeInr = Math.max(0, lifetimeInr - configuredLifetimeInr);
  const configuredMonthKwh = configuredSummaries.reduce((s, x) => s + x.totals.monthKwh, 0);
  const configuredCap = configuredSummaries.reduce((s, x) => s + x.cap, 0);
  const configuredAvgDailyKwh =
    configuredMonthKwh > 0 ? configuredMonthKwh / daysElapsedInMonth : configuredCap * 3.8;
  const configuredTariff =
    configuredLifetimeKwh > 0.1
      ? configuredLifetimeInr / configuredLifetimeKwh
      : configuredSummaries[0]?.plantTariff || tariff;
  const configuredProjectedAnnualInr = Math.round(configuredAvgDailyKwh * 365 * configuredTariff);

  let recoveredPct =
    hasConfiguredFinances && netInvestmentInr != null
      ? round1(Math.min(100, (configuredLifetimeInr / netInvestmentInr) * 100))
      : null;
  let remainingInr =
    hasConfiguredFinances && netInvestmentInr != null
      ? Math.max(0, netInvestmentInr - configuredLifetimeInr)
      : null;
  let estimatedYears =
    hasConfiguredFinances && remainingInr != null && configuredProjectedAnnualInr > 0
      ? round1(remainingInr / configuredProjectedAnnualInr)
      : null;
  let lcoeInrPerKwh = null;
  let netProfit10YrInr = null;

  // Canonical Website DISCOM Cycle + Seasonal Payback Horizon (exact Website parity)
  const pad2 = (n) => String(n).padStart(2, "0");
  let cycleYear = istClock.year;
  let cycleMonth = istClock.month;
  if (istClock.day < billingCycleDay) {
    cycleMonth -= 1;
    if (cycleMonth < 1) {
      cycleMonth = 12;
      cycleYear -= 1;
    }
  }
  const cycleStartYmd = `${cycleYear}-${pad2(cycleMonth)}-${pad2(billingCycleDay)}`;
  let nextM = cycleMonth + 1;
  let nextY = cycleYear;
  if (nextM > 12) {
    nextM = 1;
    nextY += 1;
  }
  const cycleEndYmd = `${nextY}-${pad2(nextM)}-${pad2(billingCycleDay)}`;

  let canonicalAnnualProjSum = 0;
  let canonicalAnnualCount = 0;
  let canonicalDiscomKwh = 0;
  let canonicalDiscomSavingsInr = 0;
  let canonicalDiscomPendingKwh = 0;
  let canonicalDiscomConfirmedKwh = 0;
  let canonicalDiscomUsed = false;
  let canonicalCo2Kg = 0;
  let canonicalCoalKg = 0;
  let canonicalTrees = 0;
  let canonicalEnvCount = 0;
  const plantPaybacks = [];

  for (const ps of plantSummaries) {
    const can = ps.totals.canonical;
    if (!can) continue;

    if (ps.financialsConfigured && ps.plantSysCost != null) {
      try {
        const pb = simulateMonthlyPaybackHorizon({
          canonicalSnapshot: can,
          intelligenceReport: ps.snap?.intelligenceReport || null,
          annualBaseline: ps.snap?.weather?.annualBaseline || null,
          weatherData: ps.snap?.weather || null,
          tariffOverride: ps.plantTariff,
          systemCostOverride: ps.plantSysCost,
          subsidyInr: ps.plantSub || 0,
          washCostInr: ps.plantWash,
          tariffEscalationPct,
        });
        if (pb && Number.isFinite(pb.year1ProjectedInr)) {
          canonicalAnnualProjSum += pb.year1ProjectedInr;
          canonicalAnnualCount += 1;
          ps.payback = pb;
          plantPaybacks.push({ pb, can, ps });
        }
      } catch {}
    } else if (ps.plantTariff > 0) {
      // Unconfigured station still contributes expected annual electricity value (INR) without faking capex ROI
      const estYearYieldKwh = Number(can.tomorrow?.asIsExpectedKwh || ps.cap * 4.0) * 320;
      canonicalAnnualProjSum += Math.round(estYearYieldKwh * ps.plantTariff);
      canonicalAnnualCount += 1;
    }

    try {
      const discom = computeDiscomCycleBreakdown(can, ps.snap?.intelligenceReport || null, ps.plantTariff);
      if (discom) {
        const kwhVal = Number(discom.accruedPlusPendingKwh) || 0;
        canonicalDiscomKwh += kwhVal;
        canonicalDiscomSavingsInr += Math.round(kwhVal * ps.plantTariff);
        canonicalDiscomPendingKwh += Number(discom.pendingUnitsKwh) || 0;
        canonicalDiscomConfirmedKwh += Number(discom.confirmedUnitsKwh) || 0;
        canonicalDiscomUsed = true;
      }
    } catch {}

    const env = can.environmental?.lifetimePhysical || can.environmental?.lifetime;
    if (env && Number.isFinite(env.co2KgNum)) {
      canonicalCo2Kg += env.co2KgNum;
      canonicalCoalKg += Number(env.coalKgNum) || 0;
      canonicalTrees += Number(env.trees) || 0;
      canonicalEnvCount += 1;
    }
  }

  if (canonicalAnnualCount > 0) {
    projectedAnnualInr = Math.round(canonicalAnnualProjSum);
  }
  if (hasConfiguredFinances && configuredSummaries.length === 1 && plantPaybacks.length === 1) {
    const singlePlantPayback = plantPaybacks[0].pb;
    const singleCfg = plantPaybacks[0].ps;
    const hasGap =
      singlePlantPayback.unloggedSavedInr > 0 ||
      singleCfg?.totals?.canonical?.lifetime?.isEtotalAnchored;
    recoveredPct = round1(hasGap ? singlePlantPayback.physicalPaidOffPct : singlePlantPayback.paidOffPct);
    remainingInr = Math.max(0, (netInvestmentInr || 0) - singleCfg.lifetimeInr);
    estimatedYears = singlePlantPayback.breakevenYears ?? estimatedYears;
    lcoeInrPerKwh = singlePlantPayback.lcoeAllInInrPerKwh ?? null;
    netProfit10YrInr = singlePlantPayback.netProfit10YrInr ?? null;
  } else if (hasConfiguredFinances && plantPaybacks.length > 0 && netInvestmentInr != null) {
    const startSavedTotal = plantPaybacks.reduce(
      (s, { can, pb }) => s + (can.lifetime.isEtotalAnchored ? pb.physicalSavedInr : pb.confirmedSavedInr),
      0
    );
    recoveredPct = round1(Math.min(100, (startSavedTotal / netInvestmentInr) * 100));
    remainingInr = Math.max(0, netInvestmentInr - startSavedTotal);
    netProfit10YrInr = Math.round(
      plantPaybacks.reduce((s, { pb }) => s + (Number(pb.netProfit10YrInr) || 0), 0)
    );

    if (startSavedTotal >= netInvestmentInr) {
      estimatedYears = 0;
    } else {
      const seriesLen = plantPaybacks[0].pb.monthlySeries?.length || 0;
      let hitIdx = null;
      for (let m = 0; m < seriesLen; m++) {
        const cumNet = plantPaybacks.reduce(
          (s, { pb }) => s + (Number(pb.monthlySeries?.[m]?.cumulativeNetInr) || 0),
          0
        );
        if (cumNet >= netInvestmentInr) {
          hitIdx = m;
          break;
        }
      }
      estimatedYears =
        hitIdx !== null
          ? round1(Math.max(0.1, (hitIdx + 0.5) / 12))
          : configuredProjectedAnnualInr > 0
          ? round1(remainingInr / configuredProjectedAnnualInr)
          : null;
    }

    let fleet25YrYieldKwh = 0;
    let fleet25YrWashInr = 0;
    for (const { pb, can } of plantPaybacks) {
      const baseYield = can.lifetime.isEtotalAnchored ? can.lifetime.physicalTotalKwh : can.lifetime.confirmedKwh;
      fleet25YrYieldKwh += Number(baseYield) || 0;
      for (const pt of pb.monthlySeries || []) {
        fleet25YrYieldKwh += Number(pt.monthYieldKwh) || 0;
        fleet25YrWashInr += Number(pt.washCostInr) || 0;
      }
    }
    lcoeInrPerKwh =
      fleet25YrYieldKwh > 10 ? round2((netInvestmentInr + fleet25YrWashInr) / fleet25YrYieldKwh) : null;
  } else if (hasConfiguredFinances && remainingInr != null && configuredProjectedAnnualInr > 0) {
    estimatedYears = round1(remainingInr / configuredProjectedAnnualInr);
  }

  let cycleKwh = canonicalDiscomUsed ? canonicalDiscomKwh : 0;
  let cycleSavingsInr = canonicalDiscomUsed ? canonicalDiscomSavingsInr : 0;
  if (!canonicalDiscomUsed) {
    for (const ps of plantSummaries) {
      const p = ps.plant;
      let pCycleKwh = 0;
      const curDays = await resolveMonthDaysForStation(p, istClock.year, istClock.month, istClock);
      for (const d of curDays) {
        const ymd = `${istClock.year}-${pad2(istClock.month)}-${pad2(d.index)}`;
        if (ymd >= cycleStartYmd && ymd <= istClock.ymd) {
          pCycleKwh += Number(d.value) || 0;
        }
      }
      if (cycleMonth !== istClock.month) {
        const prevDays = await resolveMonthDaysForStation(p, cycleYear, cycleMonth, istClock);
        for (const d of prevDays) {
          const ymd = `${cycleYear}-${pad2(cycleMonth)}-${pad2(d.index)}`;
          if (ymd >= cycleStartYmd && ymd <= istClock.ymd) {
            pCycleKwh += Number(d.value) || 0;
          }
        }
      }
      cycleKwh += pCycleKwh;
      cycleSavingsInr += Math.round(pCycleKwh * ps.plantTariff);
    }
    if (cycleKwh === 0 && monthKwh > 0 && billingCycleDay === 1) {
      cycleKwh = monthKwh;
      cycleSavingsInr = monthInr;
    }
  }

  const co2Factor = Number(settings.co2KgPerKwh) || 0.85;
  const co2AvoidedKg = canonicalEnvCount > 0 ? Math.round(canonicalCo2Kg) : Math.round(lifetimeKwh * co2Factor);
  const treesEquivalent = canonicalEnvCount > 0 ? canonicalTrees : Math.max(0, Math.floor(co2AvoidedKg / 22));
  const coalSavedKg = canonicalEnvCount > 0 ? Math.round(canonicalCoalKg) : Math.round(lifetimeKwh * 0.4);

  // Month Cash P&L Attribution (Earned vs Weather Loss vs Dust Loss vs Pending Sync)
  let pnlIdealInr = 0;
  let pnlEarnedInr = 0;
  let pnlWeatherInr = 0;
  let pnlSoilInr = 0;
  let pnlPendingInr = 0;
  let pnlDays = 0;
  for (const ps of plantSummaries) {
    const ledger = ps.snap?.intelligenceReport?.dailyLedger;
    if (!Array.isArray(ledger)) continue;
    for (const d of ledger) {
      if (!String(d.ymd || "").startsWith(istClock.ym) || d.ymd > istClock.ymd) continue;
      pnlDays += 1;
      const bufVal = Number(d.bufferKwh ?? d.unloggedEstimatedKwh ?? 0);
      const potential = Math.max(
        Number(d.idealClearSkyKwh) || 0,
        (Number(d.realKwh) || 0) + bufVal,
        Number(d.modeledAfterSoilingKwh) || 0,
        0
      );
      let earned = 0;
      let weather = 0;
      let soil = 0;
      let pendingOutage = 0;
      if (d.isConfirmed && d.realKwh !== null) {
        earned = Number(d.realKwh) || 0;
        const shortfall = Math.max(0, potential - earned);
        if (shortfall > 0.001) {
          const wRaw = Math.max(0, (Number(d.idealClearSkyKwh) || 0) - (Number(d.weatherCleanKwh) || 0));
          const sRaw = Math.max(0, (Number(d.weatherCleanKwh) || 0) - (Number(d.modeledAfterSoilingKwh) || 0));
          const oRaw =
            bufVal >= 0.15
              ? bufVal
              : d.dipCategory === "OUTAGE_GAP"
              ? Math.max(0, (Number(d.modeledAfterSoilingKwh) || 0) - earned)
              : 0;
          const wSum = wRaw + sRaw + oRaw;
          if (wSum > 0.001) {
            weather = shortfall * (wRaw / wSum);
            soil = shortfall * (sRaw / wSum);
            pendingOutage = shortfall * (oRaw / wSum);
          } else {
            weather = shortfall;
          }
        }
      } else {
        const wRaw = Math.max(0, (Number(d.idealClearSkyKwh) || 0) - (Number(d.weatherCleanKwh) || 0));
        const sRaw = Math.max(0, (Number(d.weatherCleanKwh) || 0) - (Number(d.modeledAfterSoilingKwh) || 0));
        weather = Math.min(potential, wRaw);
        soil = Math.min(Math.max(0, potential - weather), sRaw);
        pendingOutage = Math.max(0, potential - weather - soil);
      }
      pnlIdealInr += potential * ps.plantTariff;
      pnlEarnedInr += earned * ps.plantTariff;
      pnlWeatherInr += weather * ps.plantTariff;
      pnlSoilInr += soil * ps.plantTariff;
      pnlPendingInr += pendingOutage * ps.plantTariff;
    }
  }

  const plantsContribution = plantSummaries.map((ps) => ({
    stationId: ps.plant.stationId,
    plantName: ps.plant.plantName,
    capacityKwp: round2(ps.cap),
    tariffPerKwh: ps.plantTariff,
    usingDefaultTariff: !ps.setupStatus?.tariffConfigured,
    financialsConfigured: ps.financialsConfigured,
    locationConfigured: Boolean(ps.setupStatus?.locationConfigured),
    tariffConfigured: Boolean(ps.setupStatus?.tariffConfigured),
    setupStatus: ps.setupStatus,
    todayKwh: round2(ps.totals.todayKwh),
    todayInr: ps.todayInr,
    monthKwh: round1(ps.totals.monthKwh),
    monthInr: ps.monthInr,
    lifetimeKwh: round1(ps.totals.lifetimeKwh),
    lifetimeInr: ps.lifetimeInr,
    sharePct:
      lifetimeInr > 0
        ? Math.round((ps.lifetimeInr / lifetimeInr) * 100)
        : Math.round(100 / Math.max(1, plantSummaries.length)),
    systemCost: ps.plantSysCost,
    govtSubsidyInr: ps.plantSub,
    estimatedYears: ps.payback?.breakevenYears ?? null,
    lcoeInrPerKwh: ps.payback?.lcoeAllInInrPerKwh ?? null,
    netProfit10YrInr: ps.payback?.netProfit10YrInr ?? null,
  }));

  return {
    errno: 0,
    context: resolvedContext,
    isCombined,
    hasMixedTariffs,
    usingDefaultTariff,
    tariffPerKwh: tariff,
    currency: "INR",
    savings: {
      todayInr,
      monthInr,
      lifetimeInr,
      projectedAnnualInr,
    },
    monthlyPnl: {
      daysCount: pnlDays,
      idealPotentialInr: Math.round(pnlIdealInr),
      earnedInr: Math.round(pnlEarnedInr) || monthInr,
      weatherLossInr: Math.round(pnlWeatherInr),
      dustLossInr: Math.round(pnlSoilInr),
      pendingSyncInr: Math.round(pnlPendingInr),
    },
    payback: {
      setupRequired: !hasConfiguredFinances,
      partialSetup: isPartialFinancialSetup,
      configuredPlantsCount: configuredSummaries.length,
      totalPlantsCount: plantSummaries.length,
      configuredSystemsLabel: configuredSummaries.map((x) => x.plant.plantName).join(", "),
      pendingFinancialPlants: plantSummaries
        .filter((x) => !x.financialsConfigured)
        .map((x) => ({ stationId: x.plant.stationId, plantName: x.plant.plantName })),
      excludedUnconfiguredLifetimeInr,
      systemCost,
      govtSubsidyInr,
      netInvestmentInr,
      panelWashCostInr,
      tariffEscalationPct,
      recoveredInr: hasConfiguredFinances ? configuredLifetimeInr : lifetimeInr,
      recoveredPct,
      remainingInr,
      estimatedYears,
      lcoeInrPerKwh,
      netProfit10YrInr,
    },
    discomCycle: {
      billingCycleDay,
      cycleStartYmd,
      cycleEndYmd,
      cycleKwh: round1(cycleKwh),
      confirmedUnitsKwh: canonicalDiscomUsed ? round1(canonicalDiscomConfirmedKwh) : round1(cycleKwh),
      pendingUnitsKwh: canonicalDiscomUsed ? round1(canonicalDiscomPendingKwh) : 0,
      cycleSavingsInr: Math.round(cycleSavingsInr),
    },
    environmental: {
      co2AvoidedKg,
      treesEquivalent,
      coalSavedKg,
    },
    plantsContribution,
  };
}

module.exports = {
  resolveFleetPlants,
  resolveContextPlants,
  ensureStationSnapshots,
  buildV2OverviewPayload,
  buildV2HistoryPayload,
  buildV2HealthPayload,
  buildV2SavingsPayload,
};
