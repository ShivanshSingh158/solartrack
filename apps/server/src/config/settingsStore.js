const fs = require("fs");
const path = require("path");
const solarTruth = require("@solar-track/core/physics");
const { SETTINGS_FILE } = require("./env");
const { scheduleRemoteWrite } = require("../storage/upstashStore");

const DEFAULT_SETTINGS = {
  billingCycleDay: 1,
  lastCleanedDate: new Date(Date.now() - 14 * 86400000).toISOString(),
  cleaningEvents: [],
  plantDisplayName: null,
  commissioningDateOverride: null,
  plantLocation: {
    name: "Solar Site",
    lat: solarTruth.SOLAR_CONSTANTS.DEFAULT_LAT,
    lon: solarTruth.SOLAR_CONSTANTS.DEFAULT_LON,
  },
  arrayTiltDeg: 26.5,
  arrayAzimuthDeg: 0,
  panelTechPreset: "mono_perc",
  thermalCoeffPerC: 0.0038,
  basePrAtStc: 0.85,
  inverterEfficiency: 0.972,
  tariffPerKwh: solarTruth.SOLAR_CONSTANTS.DEFAULT_TARIFF_INR,
  systemCapacity: solarTruth.SOLAR_CONSTANTS.DEFAULT_CAPACITY_KWP,
  dcCapacityKwp: solarTruth.SOLAR_CONSTANTS.DEFAULT_CAPACITY_KWP,
  acInverterCapacityKw: solarTruth.SOLAR_CONSTANTS.DEFAULT_AC_CAPACITY_KW,
  mountingType: solarTruth.SOLAR_CONSTANTS.DEFAULT_MOUNTING_TYPE,
  roofAlbedo: solarTruth.SOLAR_CONSTANTS.DEFAULT_ALBEDO,
  dcCleanFactor: solarTruth.SOLAR_CONSTANTS.DC_CLEAN_FACTOR,
  useCalibratedTwin: true,
  kSiteOverride: null,
  inverterTareKw: null,
  inverterLinearLoss: null,
  inverterQuadLoss: null,
  physicalEtotalKwh: null,
  physicalEtotalCloudRefKwh: null,
  physicalEtotalSetAtYmd: null,
  physicalEtotalSetAtMin: null,
  physicalEmonthKwh: null,
  physicalEmonthCloudRefKwh: null,
  physicalEmonthYm: null,
  physicalEmonthSetAtYmd: null,
  physicalEmonthSetAtMin: null,
  manualGridOffDates: [],
  systemCost: solarTruth.SOLAR_CONSTANTS.DEFAULT_SYSTEM_COST_INR,
  govtSubsidyInr: 0,
  panelWashCostInr: 0,
  tariffEscalationPct: 0,
  panelDegradationPctYr: 0.55,
  co2KgPerKwh: 0.85,
  tempUnit: "C",
  packetAlertsEnabled: true,
  alertOfflineDelay: true,
  alertMorningYield: true,
  alertUnderperformance: false,
  alertVoltageSpike: true,
  alertSunsetSummary: true,
  alertPreMidnightWifi: true,
  offlineDelayMinutes: 30,
  underperformanceThresholdPct: 82,
  washRecommendPct: 7.0,
  rainResetDailyMm: 5.0,
  weatherCacheTtlMin: 12,
};

function clampNumber(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function isoTimestampToIstYmd(isoStr) {
  if (!isoStr) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(isoStr).trim())) {
    return String(isoStr).trim();
  }
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const pick = (t) => parts.find((p) => p.type === t)?.value || "01";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

function normalizeCleaningEventsList(settingsObj) {
  const byYmd = new Map();
  if (Array.isArray(settingsObj.cleaningEvents)) {
    for (const ev of settingsObj.cleaningEvents) {
      const ymd = isoTimestampToIstYmd(ev?.ymd || ev?.timestampIso);
      if (!ymd) continue;
      byYmd.set(ymd, {
        ymd,
        timestampIso: ev.timestampIso || `${ymd}T07:30:00+05:30`,
        type: "manual",
        ...(ev.note ? { note: String(ev.note) } : {}),
      });
    }
  }
  if (settingsObj.lastCleanedDate) {
    const legacyYmd = isoTimestampToIstYmd(settingsObj.lastCleanedDate);
    if (legacyYmd && !byYmd.has(legacyYmd)) {
      byYmd.set(legacyYmd, {
        ymd: legacyYmd,
        timestampIso: settingsObj.lastCleanedDate,
        type: "manual",
      });
    }
  }
  return Array.from(byYmd.values()).sort((a, b) => a.ymd.localeCompare(b.ymd));
}

const GLOBAL_SETTING_KEYS = new Set([
  "billingCycleDay",
  "tariffPerKwh",
  "tariffEscalationPct",
  "panelDegradationPctYr",
  "co2KgPerKwh",
  "tempUnit",
  "packetAlertsEnabled",
  "alertOfflineDelay",
  "alertMorningYield",
  "alertUnderperformance",
  "alertVoltageSpike",
  "alertSunsetSummary",
  "alertPreMidnightWifi",
  "offlineDelayMinutes",
  "underperformanceThresholdPct",
  "washRecommendPct",
  "rainResetDailyMm",
  "weatherCacheTtlMin",
]);

const STATION_OVERRIDE_KEYS = new Set([
  "plantDisplayName",
  "commissioningDateOverride",
  "financialsConfigured",
  "locationConfigured",
  "tariffConfigured",
  "washConfigured",
  "plantLocation",
  "systemCapacity",
  "dcCapacityKwp",
  "acInverterCapacityKw",
  "arrayTiltDeg",
  "arrayAzimuthDeg",
  "mountingType",
  "panelTechPreset",
  "thermalCoeffPerC",
  "basePrAtStc",
  "inverterEfficiency",
  "roofAlbedo",
  "dcCleanFactor",
  "useCalibratedTwin",
  "kSiteOverride",
  "inverterTareKw",
  "inverterLinearLoss",
  "inverterQuadLoss",
  "tariffPerKwhOverride",
  "systemCost",
  "govtSubsidyInr",
  "panelWashCostInr",
  "cleaningEvents",
  "lastCleanedDate",
  "physicalEtotalKwh",
  "physicalEtotalCloudRefKwh",
  "physicalEtotalSetAtYmd",
  "physicalEtotalSetAtMin",
  "physicalEmonthKwh",
  "physicalEmonthCloudRefKwh",
  "physicalEmonthYm",
  "physicalEmonthSetAtYmd",
  "physicalEmonthSetAtMin",
  "manualGridOffDates",
]);

function sanitizeStationFields(merged = {}, fallbackSource = DEFAULT_SETTINGS, rawOriginal = null) {
  const loc = merged.plantLocation && typeof merged.plantLocation === "object" ? merged.plantLocation : {};
  const fallbackLoc = fallbackSource.plantLocation || DEFAULT_SETTINGS.plantLocation;
  const lat = clampNumber(loc.lat, -90, 90, fallbackLoc.lat);
  const lon = clampNumber(loc.lon, -180, 180, fallbackLoc.lon);

  const rawDisplay = typeof merged.plantDisplayName === "string" ? merged.plantDisplayName.trim() : "";
  const rawComm = typeof merged.commissioningDateOverride === "string" ? merged.commissioningDateOverride.trim() : "";
  const rawEtotalYmd = typeof merged.physicalEtotalSetAtYmd === "string" ? merged.physicalEtotalSetAtYmd.trim() : "";
  const rawEmonthYm = typeof merged.physicalEmonthYm === "string" ? merged.physicalEmonthYm.trim() : "";
  const rawEmonthYmd = typeof merged.physicalEmonthSetAtYmd === "string" ? merged.physicalEmonthSetAtYmd.trim() : "";
  const validTech = ["mono_perc", "topcon", "hjt", "poly", "custom"].includes(merged.panelTechPreset)
    ? merged.panelTechPreset
    : fallbackSource.panelTechPreset || "mono_perc";
  const resolvedSysCap = parseFloat(
    clampNumber(merged.systemCapacity, 0.1, 1000, fallbackSource.systemCapacity ?? DEFAULT_SETTINGS.systemCapacity).toFixed(2)
  );
  const resolvedDcCap = parseFloat(
    clampNumber(merged.dcCapacityKwp ?? resolvedSysCap, 0.1, 1000, resolvedSysCap).toFixed(2)
  );
  const resolvedAcCap = parseFloat(
    clampNumber(merged.acInverterCapacityKw ?? resolvedSysCap, 0.1, 1000, resolvedSysCap).toFixed(2)
  );
  const parseOptNum = (val, min, max, decimals) => {
    if (val === null || val === undefined || val === "") return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return parseFloat(Math.min(max, Math.max(min, n)).toFixed(decimals));
  };
  const parsedEtotal = parseOptNum(merged.physicalEtotalKwh, 0, 10000000, 2);
  const validEtotal = parsedEtotal !== null && parsedEtotal > 0 ? parsedEtotal : null;
  const parsedEmonth = parseOptNum(merged.physicalEmonthKwh, 0, 1000000, 2);
  const validEmonth = parsedEmonth !== null && parsedEmonth > 0 ? parsedEmonth : null;
  const normalizedManualGridOff = Array.from(
    new Set(
      (Array.isArray(merged.manualGridOffDates) ? merged.manualGridOffDates : [])
        .map((d) => String(d || "").trim())
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    )
  ).sort();

  const out = {
    lastCleanedDate: merged.lastCleanedDate || null,
    cleaningEvents: normalizeCleaningEventsList(merged),
    plantDisplayName: rawDisplay ? rawDisplay.slice(0, 64) : null,
    commissioningDateOverride: /^\d{4}-\d{2}-\d{2}$/.test(rawComm) ? rawComm : null,
    plantLocation: {
      name: typeof loc.name === "string" && loc.name.trim() ? loc.name.trim().slice(0, 80) : fallbackLoc.name,
      lat,
      lon,
    },
    arrayTiltDeg: parseFloat(clampNumber(merged.arrayTiltDeg, 0, 60, fallbackSource.arrayTiltDeg ?? DEFAULT_SETTINGS.arrayTiltDeg).toFixed(1)),
    arrayAzimuthDeg: Math.round(clampNumber(merged.arrayAzimuthDeg, -180, 180, fallbackSource.arrayAzimuthDeg ?? DEFAULT_SETTINGS.arrayAzimuthDeg)),
    panelTechPreset: validTech,
    thermalCoeffPerC: parseFloat(clampNumber(merged.thermalCoeffPerC, 0.001, 0.008, fallbackSource.thermalCoeffPerC ?? DEFAULT_SETTINGS.thermalCoeffPerC).toFixed(4)),
    basePrAtStc: parseFloat(clampNumber(merged.basePrAtStc, 0.65, 0.96, fallbackSource.basePrAtStc ?? DEFAULT_SETTINGS.basePrAtStc).toFixed(3)),
    inverterEfficiency: parseFloat(clampNumber(merged.inverterEfficiency, 0.8, 0.995, fallbackSource.inverterEfficiency ?? DEFAULT_SETTINGS.inverterEfficiency).toFixed(3)),
    systemCapacity: resolvedDcCap,
    dcCapacityKwp: resolvedDcCap,
    acInverterCapacityKw: resolvedAcCap,
    mountingType: merged.mountingType === "flush_rcc" ? "flush_rcc" : "open_rack",
    roofAlbedo: parseFloat(clampNumber(merged.roofAlbedo, 0.05, 0.8, fallbackSource.roofAlbedo ?? DEFAULT_SETTINGS.roofAlbedo).toFixed(2)),
    dcCleanFactor: parseFloat(clampNumber(merged.dcCleanFactor, 0.75, 1.0, fallbackSource.dcCleanFactor ?? DEFAULT_SETTINGS.dcCleanFactor).toFixed(3)),
    useCalibratedTwin: merged.useCalibratedTwin !== false,
    kSiteOverride: parseOptNum(
      merged.kSiteOverride,
      solarTruth.SOLAR_CONSTANTS.KSITE_MIN,
      solarTruth.SOLAR_CONSTANTS.KSITE_MAX,
      3
    ),
    inverterTareKw: parseOptNum(merged.inverterTareKw, 0.005, 0.5, 4),
    inverterLinearLoss: parseOptNum(merged.inverterLinearLoss, 0, 0.15, 4),
    inverterQuadLoss: parseOptNum(merged.inverterQuadLoss, 0, 0.15, 4),
    physicalEtotalKwh: validEtotal,
    physicalEtotalCloudRefKwh: validEtotal !== null ? parseOptNum(merged.physicalEtotalCloudRefKwh, 0, 10000000, 2) : null,
    physicalEtotalSetAtYmd: validEtotal !== null && /^\d{4}-\d{2}-\d{2}$/.test(rawEtotalYmd) ? rawEtotalYmd : null,
    physicalEtotalSetAtMin: validEtotal !== null ? parseOptNum(merged.physicalEtotalSetAtMin, 0, 1440, 0) : null,
    physicalEmonthKwh: validEmonth,
    physicalEmonthCloudRefKwh: validEmonth !== null ? parseOptNum(merged.physicalEmonthCloudRefKwh, 0, 1000000, 2) : null,
    physicalEmonthYm: validEmonth !== null && /^\d{4}-\d{2}$/.test(rawEmonthYm) ? rawEmonthYm : null,
    physicalEmonthSetAtYmd: validEmonth !== null && /^\d{4}-\d{2}-\d{2}$/.test(rawEmonthYmd) ? rawEmonthYmd : null,
    physicalEmonthSetAtMin: validEmonth !== null ? parseOptNum(merged.physicalEmonthSetAtMin, 0, 1440, 0) : null,
    manualGridOffDates: normalizedManualGridOff,
    tariffPerKwhOverride: parseOptNum(merged.tariffPerKwhOverride, 0.5, 40, 2),
    systemCost:
      rawOriginal &&
      rawOriginal !== merged &&
      rawOriginal.financialsConfigured === false &&
      rawOriginal.systemCost == null
        ? null
        : rawOriginal &&
            rawOriginal._isStationEntry === true &&
            rawOriginal.financialsConfigured !== true &&
            (rawOriginal.systemCost == null || Number(rawOriginal.systemCost) <= 0)
          ? null
          : Math.round(
              clampNumber(merged.systemCost, 1000, 100000000, fallbackSource.systemCost ?? DEFAULT_SETTINGS.systemCost)
            ),
    govtSubsidyInr: Math.round(clampNumber(merged.govtSubsidyInr, 0, 50000000, fallbackSource.govtSubsidyInr ?? DEFAULT_SETTINGS.govtSubsidyInr)),
    panelWashCostInr: Math.round(clampNumber(merged.panelWashCostInr, 0, 50000, fallbackSource.panelWashCostInr ?? DEFAULT_SETTINGS.panelWashCostInr)),
    financialsConfigured:
      rawOriginal && rawOriginal._isStationEntry === true
        ? rawOriginal.financialsConfigured !== false &&
          (rawOriginal.financialsConfigured === true ||
            (rawOriginal.systemCost != null && Number(rawOriginal.systemCost) > 0))
        : merged.financialsConfigured !== false,
    locationConfigured:
      rawOriginal && rawOriginal._isStationEntry === true
        ? rawOriginal.locationConfigured === true ||
          (rawOriginal.locationConfigured !== false &&
            rawOriginal.plantLocation != null &&
            typeof rawOriginal.plantLocation === "object" &&
            Number.isFinite(Number(rawOriginal.plantLocation.lat)))
        : merged.locationConfigured !== false,
    tariffConfigured:
      rawOriginal && rawOriginal._isStationEntry === true
        ? rawOriginal.tariffConfigured === true ||
          (rawOriginal.tariffConfigured !== false &&
            rawOriginal.tariffPerKwhOverride != null &&
            Number(rawOriginal.tariffPerKwhOverride) > 0)
        : merged.tariffConfigured !== false,
    washConfigured:
      rawOriginal && rawOriginal._isStationEntry === true
        ? rawOriginal.washConfigured === true ||
          (rawOriginal.washConfigured !== false &&
            ((Array.isArray(rawOriginal.cleaningEvents) && rawOriginal.cleaningEvents.length > 0) ||
              Boolean(rawOriginal.lastCleanedDate)))
        : merged.washConfigured !== false,
  };

  if (out.cleaningEvents.length > 0) {
    const latest = out.cleaningEvents[out.cleaningEvents.length - 1];
    out.lastCleanedDate = latest.timestampIso || `${latest.ymd}T07:30:00+05:30`;
  } else {
    out.lastCleanedDate = rawOriginal?.lastCleanedDate === null ? null : merged.lastCleanedDate || null;
  }
  return out;
}

function computeStationSetupStatus(stationSettings, isPrimary = false) {
  const s = stationSettings && typeof stationSettings === "object" ? stationSettings : {};
  const financialsConfigured =
    typeof s.financialsConfigured === "boolean"
      ? s.financialsConfigured
      : isPrimary
      ? true
      : s.systemCost != null && Number(s.systemCost) > 0;
  const locationConfigured =
    typeof s.locationConfigured === "boolean"
      ? s.locationConfigured
      : isPrimary
      ? true
      : Boolean(s.plantLocation && s.plantLocation.name && s.plantLocation.name !== "Solar Site");
  const tariffConfigured =
    typeof s.tariffConfigured === "boolean"
      ? s.tariffConfigured
      : isPrimary
      ? true
      : s.tariffPerKwhOverride != null && Number(s.tariffPerKwhOverride) > 0;
  const washConfigured =
    typeof s.washConfigured === "boolean"
      ? s.washConfigured
      : (Array.isArray(s.cleaningEvents) && s.cleaningEvents.length > 0) || Boolean(s.lastCleanedDate);
  const pendingFields = [];
  if (!financialsConfigured) pendingFields.push("System Cost & Subsidy");
  if (!locationConfigured) pendingFields.push("Location");
  if (!tariffConfigured) pendingFields.push("Electricity Rate");
  if (!washConfigured) pendingFields.push("First Wash Date");
  return {
    financialsConfigured,
    locationConfigured,
    tariffConfigured,
    washConfigured,
    isFullyConfigured: financialsConfigured && locationConfigured,
    pendingFields,
  };
}

function normalizeSettings(raw = {}) {
  const merged = {
    ...DEFAULT_SETTINGS,
    ...(raw && typeof raw === "object" ? raw : {}),
  };
  const stationFields = sanitizeStationFields(merged, DEFAULT_SETTINGS, raw);
  const rawStations = raw && typeof raw.stations === "object" && raw.stations ? raw.stations : {};
  const stations = {};
  for (const [sid, rawSt] of Object.entries(rawStations)) {
    const cleanSid = String(sid || "").trim();
    if (!cleanSid || !rawSt || typeof rawSt !== "object") continue;
    const stMerged = {
      ...DEFAULT_SETTINGS,
      plantLocation: stationFields.plantLocation,
      arrayTiltDeg: stationFields.arrayTiltDeg,
      arrayAzimuthDeg: stationFields.arrayAzimuthDeg,
      panelTechPreset: stationFields.panelTechPreset,
      thermalCoeffPerC: stationFields.thermalCoeffPerC,
      basePrAtStc: stationFields.basePrAtStc,
      inverterEfficiency: stationFields.inverterEfficiency,
      mountingType: stationFields.mountingType,
      roofAlbedo: stationFields.roofAlbedo,
      dcCleanFactor: stationFields.dcCleanFactor,
      lastCleanedDate: null,
      cleaningEvents: [],
      ...rawSt,
    };
    stations[cleanSid] = sanitizeStationFields(stMerged, DEFAULT_SETTINGS, { ...rawSt, _isStationEntry: true });
  }

  return {
    billingCycleDay: Math.round(clampNumber(merged.billingCycleDay, 1, 28, DEFAULT_SETTINGS.billingCycleDay)),
    ...stationFields,
    tariffPerKwh: parseFloat(clampNumber(merged.tariffPerKwh, 0.5, 40, DEFAULT_SETTINGS.tariffPerKwh).toFixed(2)),
    tariffEscalationPct: parseFloat(clampNumber(merged.tariffEscalationPct, 0, 20, DEFAULT_SETTINGS.tariffEscalationPct).toFixed(1)),
    panelDegradationPctYr: parseFloat(clampNumber(merged.panelDegradationPctYr, 0, 3.0, DEFAULT_SETTINGS.panelDegradationPctYr).toFixed(2)),
    co2KgPerKwh: parseFloat(clampNumber(merged.co2KgPerKwh, 0.2, 1.5, DEFAULT_SETTINGS.co2KgPerKwh).toFixed(2)),
    tempUnit: merged.tempUnit === "F" ? "F" : "C",
    packetAlertsEnabled: Boolean(merged.packetAlertsEnabled),
    alertOfflineDelay: Boolean(merged.alertOfflineDelay),
    alertMorningYield: Boolean(merged.alertMorningYield),
    alertUnderperformance: Boolean(merged.alertUnderperformance),
    alertVoltageSpike: Boolean(merged.alertVoltageSpike),
    alertSunsetSummary: merged.alertSunsetSummary !== false,
    alertPreMidnightWifi: merged.alertPreMidnightWifi !== false,
    offlineDelayMinutes: Math.round(clampNumber(merged.offlineDelayMinutes, 5, 240, DEFAULT_SETTINGS.offlineDelayMinutes)),
    underperformanceThresholdPct: Math.round(clampNumber(merged.underperformanceThresholdPct, 50, 99, DEFAULT_SETTINGS.underperformanceThresholdPct)),
    washRecommendPct: parseFloat(clampNumber(merged.washRecommendPct, 1, 25, DEFAULT_SETTINGS.washRecommendPct).toFixed(1)),
    rainResetDailyMm: parseFloat(clampNumber(merged.rainResetDailyMm, 0.5, 30, DEFAULT_SETTINGS.rainResetDailyMm).toFixed(1)),
    weatherCacheTtlMin: Math.round(clampNumber(merged.weatherCacheTtlMin, 5, 60, DEFAULT_SETTINGS.weatherCacheTtlMin)),
    stations,
  };
}

function getStationSettings(settingsInput, stationId = null, plantMeta = null, fleetPlants = []) {
  const base =
    settingsInput && typeof settingsInput === "object" && settingsInput.stations !== undefined
      ? settingsInput
      : normalizeSettings(settingsInput || {});
  const cleanSid = typeof stationId === "string" && stationId.trim() && stationId !== "combined"
    ? stationId.trim()
    : null;
  if (!cleanSid) return base;

  const isPrimary =
    plantMeta?.isPrimary === true
      ? true
      : plantMeta?.isSecondary === true
      ? false
      : Array.isArray(fleetPlants) && fleetPlants.length > 0 && fleetPlants[0]?.stationId
      ? fleetPlants[0].stationId === cleanSid
      : true;

  const explicit = base.stations && base.stations[cleanSid] ? base.stations[cleanSid] : null;
  if (explicit) {
    const effTariff =
      explicit.tariffPerKwhOverride != null && Number(explicit.tariffPerKwhOverride) > 0
        ? Number(explicit.tariffPerKwhOverride)
        : base.tariffPerKwh;
    const resolvedCap =
      explicit.dcCapacityKwp > 0
        ? explicit.dcCapacityKwp
        : parseFloat(plantMeta?.capacityKwp ?? plantMeta?.capacity) || base.dcCapacityKwp || 3.0;
    const mergedEff = {
      ...base,
      ...explicit,
      systemCapacity: explicit.dcCapacityKwp ? explicit.systemCapacity : resolvedCap,
      dcCapacityKwp: resolvedCap,
      acInverterCapacityKw: explicit.acInverterCapacityKw || resolvedCap,
      tariffPerKwh: effTariff,
      // When primary station only had partial overrides (like plantDisplayName/cleaningEvents),
      // keep global root financials/location unless explicitly marked unconfigured.
      systemCost:
        isPrimary && !explicit.financialsConfigured && explicit.financialsConfigured !== false
          ? base.systemCost
          : explicit.financialsConfigured
            ? explicit.systemCost
            : null,
      govtSubsidyInr:
        isPrimary && !explicit.financialsConfigured && explicit.financialsConfigured !== false
          ? base.govtSubsidyInr
          : explicit.financialsConfigured
            ? explicit.govtSubsidyInr
            : 0,
      financialsConfigured:
        isPrimary && explicit.financialsConfigured !== false ? true : Boolean(explicit.financialsConfigured),
      locationConfigured:
        isPrimary && explicit.locationConfigured !== false ? true : Boolean(explicit.locationConfigured),
      tariffConfigured:
        isPrimary && explicit.tariffConfigured !== false
          ? true
          : Boolean(explicit.tariffConfigured || (explicit.tariffPerKwhOverride != null && Number(explicit.tariffPerKwhOverride) > 0)),
      washConfigured: Boolean(
        explicit.washConfigured || (Array.isArray(explicit.cleaningEvents) && explicit.cleaningEvents.length > 0) || explicit.lastCleanedDate
      ),
    };
    mergedEff.setupStatus = computeStationSetupStatus(mergedEff, isPrimary);
    return mergedEff;
  }

  if (isPrimary) {
    const plantCap = parseFloat(plantMeta?.capacityKwp ?? plantMeta?.capacity) || 0;
    const resolvedCap =
      plantCap > 0 && Math.abs((base.dcCapacityKwp || 3.0) - DEFAULT_SETTINGS.dcCapacityKwp) < 0.01
        ? plantCap
        : base.dcCapacityKwp || plantCap || 3.0;
    const mergedPrimary = {
      ...base,
      systemCapacity: resolvedCap,
      dcCapacityKwp: resolvedCap,
      acInverterCapacityKw:
        base.acInverterCapacityKw && Math.abs(base.acInverterCapacityKw - DEFAULT_SETTINGS.acInverterCapacityKw) >= 0.01
          ? base.acInverterCapacityKw
          : resolvedCap,
      financialsConfigured: true,
      locationConfigured: true,
      tariffConfigured: true,
      washConfigured: Boolean((Array.isArray(base.cleaningEvents) && base.cleaningEvents.length > 0) || base.lastCleanedDate),
    };
    mergedPrimary.setupStatus = computeStationSetupStatus(mergedPrimary, true);
    return mergedPrimary;
  }

  const plantCap = parseFloat(plantMeta?.capacityKwp ?? plantMeta?.capacity) || 3.0;
  const created =
    typeof plantMeta?.createdDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(plantMeta.createdDate)
      ? plantMeta.createdDate.slice(0, 10)
      : null;
  const fallbackStation = sanitizeStationFields(
    {
      ...DEFAULT_SETTINGS,
      plantLocation: base.plantLocation,
      arrayTiltDeg: base.arrayTiltDeg,
      arrayAzimuthDeg: base.arrayAzimuthDeg,
      panelTechPreset: base.panelTechPreset,
      thermalCoeffPerC: base.thermalCoeffPerC,
      basePrAtStc: base.basePrAtStc,
      inverterEfficiency: base.inverterEfficiency,
      mountingType: base.mountingType,
      roofAlbedo: base.roofAlbedo,
      dcCleanFactor: base.dcCleanFactor,
      plantDisplayName: plantMeta?.plantName || null,
      commissioningDateOverride: created,
      systemCapacity: plantCap,
      dcCapacityKwp: plantCap,
      acInverterCapacityKw: plantCap,
      systemCost: null,
      govtSubsidyInr: 0,
      panelWashCostInr: 0,
      cleaningEvents: [],
      lastCleanedDate: null,
      manualGridOffDates: [],
      financialsConfigured: false,
      locationConfigured: false,
      tariffConfigured: false,
      washConfigured: false,
    },
    base,
    { lastCleanedDate: null, financialsConfigured: false, _isStationEntry: true }
  );

  const mergedSecondary = {
    ...base,
    ...fallbackStation,
    systemCost: null,
    govtSubsidyInr: 0,
    financialsConfigured: false,
    locationConfigured: false,
    tariffConfigured: false,
    washConfigured: false,
  };
  mergedSecondary.setupStatus = computeStationSetupStatus(mergedSecondary, false);
  return mergedSecondary;
}

function applyScopedSettingsUpdate(
  currentInput,
  payload = {},
  { stationId = null, primaryStationId = null, fleetPlants = [] } = {}
) {
  const current = normalizeSettings(currentInput || {});
  const body = payload && typeof payload === "object" ? { ...payload } : {};
  if (body.dcCapacityKwp !== undefined && body.systemCapacity === undefined) {
    body.systemCapacity = body.dcCapacityKwp;
  } else if (body.systemCapacity !== undefined && body.dcCapacityKwp === undefined) {
    body.dcCapacityKwp = body.systemCapacity;
  }

  const resolvedPrimaryId =
    primaryStationId || (Array.isArray(fleetPlants) && fleetPlants[0]?.stationId) || null;
  const targetSid =
    typeof stationId === "string" && stationId.trim() && stationId.trim() !== "combined"
      ? stationId.trim()
      : null;

  const globalPatch = {};
  const stationPatch = {};
  for (const [k, v] of Object.entries(body)) {
    if (k === "stationId" || k === "stations") continue;
    // When scoped to an individual station, writing `tariffPerKwh` updates that
    // station's tariffPerKwhOverride instead of clobbering the global/other-plant rate.
    if (targetSid && k === "tariffPerKwh" && body.tariffPerKwhOverride === undefined) {
      stationPatch.tariffPerKwhOverride = v;
      continue;
    }
    if (STATION_OVERRIDE_KEYS.has(k)) {
      stationPatch[k] = v;
    } else if (GLOBAL_SETTING_KEYS.has(k)) {
      globalPatch[k] = v;
    }
  }

  const nextRaw = {
    ...current,
    ...globalPatch,
    stations: { ...(current.stations || {}) },
  };

  if (body.stations && typeof body.stations === "object") {
    for (const [sid, stObj] of Object.entries(body.stations)) {
      const clean = String(sid || "").trim();
      if (!clean || !stObj || typeof stObj !== "object") continue;
      const meta = (fleetPlants || []).find((p) => p.stationId === clean) || null;
      const prevSt = getStationSettings(nextRaw, clean, meta, fleetPlants);
      nextRaw.stations[clean] = { ...prevSt, ...stObj };
    }
  }

  if (targetSid && Object.keys(stationPatch).length > 0) {
    const meta = (fleetPlants || []).find((p) => p.stationId === targetSid) || null;
    const isTargetPrimary = !resolvedPrimaryId || resolvedPrimaryId === targetSid;
    const existingEntry = nextRaw.stations?.[targetSid] || null;
    const prevSt = getStationSettings(
      nextRaw,
      targetSid,
      { ...(meta || {}), isPrimary: isTargetPrimary, isSecondary: !isTargetPrimary },
      fleetPlants
    );
    const nextPatch = { ...stationPatch };
    if (
      (nextPatch.systemCost != null && Number(nextPatch.systemCost) > 0) ||
      (nextPatch.govtSubsidyInr != null && prevSt.systemCost != null)
    ) {
      if (nextPatch.financialsConfigured !== false) {
        nextPatch.financialsConfigured = true;
      }
    }
    if (nextPatch.plantLocation != null) {
      nextPatch.locationConfigured = true;
    }
    if (nextPatch.tariffPerKwhOverride !== undefined) {
      nextPatch.tariffConfigured = nextPatch.tariffPerKwhOverride != null && Number(nextPatch.tariffPerKwhOverride) > 0;
    }
    if (
      (Array.isArray(nextPatch.cleaningEvents) && nextPatch.cleaningEvents.length > 0) ||
      Boolean(nextPatch.lastCleanedDate)
    ) {
      nextPatch.washConfigured = true;
    }
    // Preserve unconfigured status on newly added secondary plants unless explicitly saved
    const mergedEntry = existingEntry
      ? { ...existingEntry, ...nextPatch }
      : {
          ...prevSt,
          ...nextPatch,
          financialsConfigured:
            nextPatch.financialsConfigured ?? (isTargetPrimary ? prevSt.financialsConfigured : false),
          locationConfigured:
            nextPatch.locationConfigured ?? (isTargetPrimary ? prevSt.locationConfigured : false),
          tariffConfigured:
            nextPatch.tariffConfigured ?? (isTargetPrimary ? prevSt.tariffConfigured : false),
          washConfigured: nextPatch.washConfigured ?? prevSt.washConfigured ?? false,
        };
    if (mergedEntry.financialsConfigured === false && nextPatch.systemCost == null) {
      mergedEntry.systemCost = null;
    }
    if (mergedEntry.locationConfigured === false && nextPatch.plantLocation == null && !existingEntry?.locationConfigured) {
      delete mergedEntry.plantLocation;
    }
    nextRaw.stations[targetSid] = mergedEntry;
    if (isTargetPrimary) {
      const rootMirror = { ...nextPatch };
      delete rootMirror.tariffPerKwhOverride;
      delete rootMirror.financialsConfigured;
      delete rootMirror.locationConfigured;
      delete rootMirror.tariffConfigured;
      delete rootMirror.washConfigured;
      Object.assign(nextRaw, rootMirror);
    }
  } else if (!targetSid && Object.keys(stationPatch).length > 0) {
    Object.assign(nextRaw, stationPatch);
    if (resolvedPrimaryId && (fleetPlants?.length || 0) <= 1) {
      const prevPrimary = getStationSettings(nextRaw, resolvedPrimaryId, fleetPlants[0] || null, fleetPlants);
      nextRaw.stations[resolvedPrimaryId] = { ...prevPrimary, ...stationPatch };
    }
  }

  return normalizeSettings(nextRaw);
}

function applyStationWashUpdate(
  currentInput,
  {
    stationId = "combined",
    dateYmd,
    action = "add",
    note = null,
    fleetPlants = [],
    primaryStationId = null,
  } = {}
) {
  const current = normalizeSettings(currentInput || {});
  const resolvedPrimary =
    primaryStationId || (Array.isArray(fleetPlants) && fleetPlants[0]?.stationId) || null;
  const targetIds =
    stationId && stationId !== "combined"
      ? [String(stationId).trim()]
      : Array.isArray(fleetPlants) && fleetPlants.length > 0
      ? fleetPlants.map((p) => p.stationId).filter(Boolean)
      : resolvedPrimary
      ? [resolvedPrimary]
      : [];

  const next = {
    ...current,
    stations: { ...(current.stations || {}) },
  };
  const nowIso = new Date().toISOString();

  const mutateEvents = (existingEvents) => {
    let events = Array.isArray(existingEvents) ? [...existingEvents] : [];
    events = events.filter((ev) => ev.ymd !== dateYmd);
    if (action !== "remove") {
      const tsIso = dateYmd === nowIso.slice(0, 10) ? nowIso : `${dateYmd}T07:30:00+05:30`;
      events.push({
        ymd: dateYmd,
        timestampIso: tsIso,
        type: "manual",
        ...(note ? { note: String(note) } : {}),
      });
    }
    events.sort((a, b) => a.ymd.localeCompare(b.ymd));
    const lastCleanedDate =
      events.length > 0
        ? events[events.length - 1].timestampIso || `${events[events.length - 1].ymd}T07:30:00+05:30`
        : null;
    return { cleaningEvents: events, lastCleanedDate };
  };

  if (targetIds.length === 0) {
    const updated = mutateEvents(next.cleaningEvents);
    next.cleaningEvents = updated.cleaningEvents;
    next.lastCleanedDate = updated.lastCleanedDate;
    return normalizeSettings(next);
  }

  for (const sid of targetIds) {
    const meta = (fleetPlants || []).find((p) => p.stationId === sid) || null;
    const prevSt = getStationSettings(next, sid, meta, fleetPlants);
    const updated = mutateEvents(prevSt.cleaningEvents);
    next.stations[sid] = {
      ...prevSt,
      ...updated,
      washConfigured: updated.cleaningEvents.length > 0,
    };
    if (!resolvedPrimary || sid === resolvedPrimary) {
      next.cleaningEvents = updated.cleaningEvents;
      next.lastCleanedDate = updated.lastCleanedDate;
    }
  }

  return normalizeSettings(next);
}

function buildPhysicsArgsFromSettings(settings, fallbackCap = solarTruth.SOLAR_CONSTANTS.DEFAULT_CAPACITY_KWP) {
  const dcCapacityKwp = clampNumber(settings?.dcCapacityKwp ?? settings?.systemCapacity, 0.1, 1000, fallbackCap);
  const acInverterCapacityKw = clampNumber(
    settings?.acInverterCapacityKw ?? settings?.systemCapacity,
    0.1,
    1000,
    fallbackCap
  );
  return {
    dcCapacityKwp: parseFloat(dcCapacityKwp.toFixed(2)),
    acInverterCapacityKw: parseFloat(acInverterCapacityKw.toFixed(2)),
    arrayTiltDeg: clampNumber(settings?.arrayTiltDeg, 0, 60, 26.5),
    arrayAzimuthDeg: Math.round(clampNumber(settings?.arrayAzimuthDeg, -180, 180, 0)),
    mountingType: settings?.mountingType === "flush_rcc" ? "flush_rcc" : "open_rack",
    roofAlbedo: clampNumber(settings?.roofAlbedo, 0.05, 0.8, solarTruth.SOLAR_CONSTANTS.DEFAULT_ALBEDO),
    dcCleanFactor: clampNumber(settings?.dcCleanFactor, 0.75, 1.0, solarTruth.SOLAR_CONSTANTS.DC_CLEAN_FACTOR),
    thermalCoeffPerC: clampNumber(settings?.thermalCoeffPerC, 0.001, 0.008, 0.0038),
    basePrAtStc: clampNumber(settings?.basePrAtStc, 0.65, 0.96, 0.85),
    inverterEfficiency: clampNumber(settings?.inverterEfficiency, 0.8, 0.995, 0.972),
    useCalibratedTwin: settings?.useCalibratedTwin !== false,
    kSiteOverride:
      settings?.kSiteOverride != null && Number.isFinite(Number(settings.kSiteOverride))
        ? clampNumber(settings.kSiteOverride, solarTruth.SOLAR_CONSTANTS.KSITE_MIN, solarTruth.SOLAR_CONSTANTS.KSITE_MAX, 1.0)
        : null,
    inverterTareKw:
      settings?.inverterTareKw != null && Number.isFinite(Number(settings.inverterTareKw))
        ? clampNumber(settings.inverterTareKw, 0.005, 0.5, solarTruth.SOLAR_CONSTANTS.DEFAULT_INV_TARE_KW)
        : null,
    inverterLinearLoss:
      settings?.inverterLinearLoss != null && Number.isFinite(Number(settings.inverterLinearLoss))
        ? clampNumber(settings.inverterLinearLoss, 0, 0.15, solarTruth.SOLAR_CONSTANTS.DEFAULT_INV_LINEAR_LOSS)
        : null,
    inverterQuadLoss:
      settings?.inverterQuadLoss != null && Number.isFinite(Number(settings.inverterQuadLoss))
        ? clampNumber(settings.inverterQuadLoss, 0, 0.15, solarTruth.SOLAR_CONSTANTS.DEFAULT_INV_QUAD_LOSS)
        : null,
  };
}

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      return normalizeSettings(JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")));
    }
  } catch (e) {
    console.error("[Settings] Error reading settings.json:", e.message);
  }
  return normalizeSettings(DEFAULT_SETTINGS);
}

function saveSettings(settings) {
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
    scheduleRemoteWrite("settings", settings);
  } catch (e) {
    console.error("[Settings] Error writing settings.json:", e.message);
  }
}

module.exports = {
  DEFAULT_SETTINGS,
  GLOBAL_SETTING_KEYS,
  STATION_OVERRIDE_KEYS,
  clampNumber,
  isoTimestampToIstYmd,
  normalizeCleaningEventsList,
  normalizeSettings,
  computeStationSetupStatus,
  getStationSettings,
  applyScopedSettingsUpdate,
  applyStationWashUpdate,
  buildPhysicsArgsFromSettings,
  loadSettings,
  saveSettings,
};
