import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeModules, Platform } from "react-native";
import { SavedQuickProfile, secureVault } from "./secureVault";
import type { AtmosphereMode } from "../theme/solarTheme";

export const DEFAULT_LOCAL_URL =
  Platform.OS === "android" ? "http://10.0.2.2:3000/api/app/v2" : "http://localhost:3000/api/app/v2";
export const DEFAULT_REMOTE_URL = "https://solartrack-two.vercel.app/api/app/v2";

function detectMetroLanOrigin(): string | null {
  try {
    const scriptURL: string | undefined = NativeModules?.SourceCode?.scriptURL;
    if (!scriptURL) return null;
    const m = scriptURL.match(/^https?:\/\/([^/:]+)(?::\d+)?\//i);
    const host = m?.[1];
    if (!host || host === "localhost" || host === "127.0.0.1") return null;
    return `http://${host}:3000`;
  } catch {
    return null;
  }
}

function getOriginFromApiUrl(url: string): string {
  return url
    .replace(/\/api\/app\/v[12]\/?$/i, "")
    .replace(/\/api\/?$/i, "")
    .replace(/\/+$/, "");
}

function normalizeV2BaseUrl(url: string): string {
  const origin = getOriginFromApiUrl(url.trim());
  return `${origin}/api/app/v2`;
}

const getInitialBaseUrl = (): string => {
  if (typeof process !== "undefined" && process.env) {
    if (process.env.EXPO_PUBLIC_API_BASE_URL) {
      return normalizeV2BaseUrl(process.env.EXPO_PUBLIC_API_BASE_URL);
    }
    if (process.env.API_BASE_URL) {
      return normalizeV2BaseUrl(process.env.API_BASE_URL);
    }
  }
  return DEFAULT_REMOTE_URL;
};

export let API_BASE_URL = getInitialBaseUrl();

const STORAGE_KEYS = {
  USER: "@solartrack_user_profile_v2",
  BASE_URL: "@solartrack_base_url_v2",
  CONTEXT: "@solartrack_active_context_v2",
  SWR_PREFIX: "@solartrack_swr_v3_",
};

export interface StationSetupStatus {
  financialsConfigured: boolean;
  locationConfigured: boolean;
  tariffConfigured: boolean;
  washConfigured: boolean;
  isFullyConfigured: boolean;
  pendingFields: string[];
}

export interface LinkedPlantInfo {
  stationId: string;
  plantName: string;
  capacityKwp: number;
  country?: string;
  accountId?: string;
  username?: string;
  setupStatus?: StationSetupStatus | null;
}

export interface LinkedAccountInfo {
  id: string;
  username: string;
  lastSync: string | null;
  plants: Array<{
    stationId: string;
    plantName: string;
    capacityKwp: number;
    country: string;
    createdDate: string;
  }>;
}

export interface UserProfile {
  profileId?: string | null;
  username: string;
  displayName?: string;
  plantName: string;
  stationId: string;
  capacityKwp?: number;
  country?: string;
  tariffPerKwh?: number;
  location?: string;
  accountsCount?: number;
  plantCount?: number;
  accounts?: LinkedAccountInfo[];
  plants?: LinkedPlantInfo[];
}

export interface ActiveIncident {
  incidentId: string;
  type: string;
  stationId: string;
  plantName: string;
  severity: "info" | "warning" | "critical";
  title?: string;
  body?: string;
  titleEn?: string;
  titleHi?: string;
  bodyEn?: string;
  bodyHi?: string;
  openedAtMs?: number;
  openedAtIso?: string;
}

export interface PlantBreakdownItem {
  stationId: string;
  plantName: string;
  username: string;
  capacityKwp: number;
  tariffPerKwh?: number;
  usingDefaultTariff?: boolean;
  washConfigured?: boolean;
  locationName?: string | null;
  setupStatus?: StationSetupStatus | null;
  liveKw: number;
  hardwareLiveKw?: number;
  expectedNowKw?: number;
  performanceRatioPct?: number;
  todayKwh: number;
  specificYieldToday?: number;
  monthKwh: number;
  lifetimeKwh: number;
  todaySavingsInr?: number;
  cleanlinessScorePct?: number;
  powerLossPct?: number;
  needsWash?: boolean;
  daysSinceClean?: number | null;
  isOnline: boolean;
  dataState?: string;
  statusLabel?: string;
  lastUpdateDate: string;
  upstreamAuthError?: boolean;
  hasGridCut?: boolean;
}

export interface OverviewWeatherHud {
  tempC: number | null;
  condition: string;
  conditionType: string;
  weatherCode?: number | null;
  usAqi: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  sunStrengthWm2: number | null;
  cloudCoverPct: number | null;
}

export interface OverviewAlertBanner {
  type: "grid_cut" | "offline" | "partial_offline" | "auth_expired" | string;
  code: number;
  headline: string;
  detail: string;
  timeLabel: string;
  stationIds?: string[];
}

export interface ThreeDayForecastItem {
  ymd?: string;
  date: string;
  expectedKwh: number;
  condition: string;
  conditionType?: string;
  rainProbPct?: number;
  rainMm?: number;
  tempMin?: number | null;
  tempMax?: number | null;
}

export interface OverviewPayload {
  errno?: number;
  context: string;
  isCombined: boolean;
  plantCount: number;
  fleetPlantCount: number;
  accountsCount: number;
  onlineCount: number;
  alertBanner?: OverviewAlertBanner | null;
  meta: {
    serverTime: string;
    syncedAtIso: string | null;
    stationId: string;
    plantName: string;
    primaryUsername?: string;
    capacityKwp: number;
    dataState: "LIVE" | "ESTIMATED" | "CACHED" | "UNAVAILABLE";
    isStale: boolean;
    location: string;
    locationConfigured?: boolean;
    lastUpdateDate: string;
    sunriseLabel: string;
    sunsetLabel: string;
    atmosphereMode: AtmosphereMode;
  };
  systemStatus: {
    state: string;
    stateLabel: string;
    isGenerating: boolean;
    isNight: boolean;
  };
  liveDial: {
    currentPowerKw: number;
    peakTodayKw: number;
    peakTodayTime: string;
    expectedPowerNowKw: number;
    performanceRatioPct: number;
  };
  energy: {
    todayKwh: number;
    yesterdayKwh: number;
    monthKwh: number;
    lifetimeKwh: number;
    todaySavingsInr: number;
    monthSavingsInr: number;
    lifetimeSavingsInr: number;
    co2PreventedKg: number;
    tariffPerKwh: number;
  };
  heavyLoadWindow: {
    active: boolean;
    upcoming: boolean;
    startLabel: string;
    endLabel: string;
    appliancesText: string;
  };
  panelHygiene: {
    cleanlinessScorePct: number;
    powerLossPct: number;
    weeklyLossInr?: number;
    daysSinceClean: number | null;
    lastCleanLabel: string;
    washConfigured?: boolean;
    actionState?: string;
    actionHeadline: string;
    needsWash: boolean;
    rainHold?: {
      ymd?: string;
      shortLabel: string;
      rainMm: number;
      probPct: number;
    } | null;
  };
  forecast: {
    tomorrowExpectedKwh: number;
    tomorrowCondition: string;
    threeDayHorizon: ThreeDayForecastItem[];
  };
  weather?: OverviewWeatherHud | null;
  plantsBreakdown: PlantBreakdownItem[];
  washTargets?: Array<{
    stationId: string;
    plantName: string;
    cleanlinessScorePct: number;
    powerLossPct: number;
    needsWash: boolean;
    daysSinceClean: number | null;
    washConfigured?: boolean;
  }>;
  fleetSetup?: {
    configuredFinancialCount: number;
    totalPlantsCount: number;
    isPartialFinancialSetup: boolean;
    allConfigured: boolean;
    pendingSetupPlants: Array<{ stationId: string; plantName: string; missing: string[] }>;
  };
  activeIncidents?: ActiveIncident[];
}

export interface HistoryCurvePoint {
  minute: number;
  time: string;
  actualKw: number | null;
  estimatedKw?: number | null;
  source?: "real" | "estimated" | "eeprom_bridge" | "grid_off" | "offline" | "future";
  dcKw?: number | null;
  prevDayKw?: number | null;
  expectedKw: number;
  perPlant?: Record<string, number>;
}

export interface HistoryAttribution {
  daysCount: number;
  weatherLossKwh: number;
  dustFogLossKwh: number;
  outageLossKwh: number;
  cloudRainDays: number;
  fogHazeDays: number;
  optimalDays: number;
  capturePct: number | null;
}

export interface HistoryOutageZone {
  startMin: number;
  endMin: number;
  kwh: number;
  kind: "estimated" | "eeprom_bridge" | string;
  isMorningPreConnect?: boolean;
}

export interface HistoryPayload {
  errno: number;
  context: string;
  isCombined: boolean;
  mode: "day" | "week" | "month" | "year";
  selectedYmd: string;
  selectedYm: string;
  selectedYear: number;
  todayKwh: number;
  yesterdayKwh: number;
  monthKwh: number;
  lifetimeKwh: number;
  daySummary: {
    actualKwh: number;
    cloudKwh?: number;
    bufferKwh?: number;
    hasEstimatedBuffer?: boolean;
    dataStatus?: "real" | "mixed" | "estimated" | "grid_off" | string;
    expectedKwh: number;
    expectedSoFarKwh?: number;
    isTodayDaylight?: boolean;
    matchPct: number | null;
    peakKw: number;
    peakTime: string;
    sunriseLabel: string;
    sunsetLabel: string;
    prevDayYmd?: string;
    prevDayKwh?: number;
    hasDcCurve?: boolean;
    hasPrevDayCurve?: boolean;
    dayGaps?: Array<{ startMin: number; endMin: number; durationMin: number; kwh?: number; kind?: string }>;
    outageZones?: HistoryOutageZone[];
  };
  attribution?: HistoryAttribution | null;
  hourlyCurve: HistoryCurvePoint[];
  past7Days: Array<{
    ymd: string;
    day: string;
    date: string;
    kwh: number;
    realKwh?: number;
    bufferKwh?: number;
    expectedKwh?: number;
    dataStatus?: "real" | "mixed" | "estimated" | "grid_off" | string;
    perPlant?: Record<string, { kwh: number; realKwh?: number; bufferKwh?: number; expectedKwh?: number }>;
  }>;
  monthDays: Array<{
    day: number;
    ymd: string;
    label: string;
    kwh: number;
    realKwh?: number;
    bufferKwh?: number;
    totalWithBufferKwh?: number;
    expectedKwh?: number;
    dataStatus?: "real" | "mixed" | "estimated" | "grid_off" | string;
    perPlant?: Record<string, { kwh: number; realKwh?: number; bufferKwh?: number; expectedKwh?: number }>;
  }>;
  yearMonths: Array<{
    month: number;
    label: string;
    kwh: number;
    perPlant?: Record<string, { kwh: number }>;
  }>;
  plantDaySummaries?: Record<string, any>;
  compareSummary?: Array<{
    stationId: string;
    plantName: string;
    capacityKwp: number;
    totalKwh: number;
    expectedKwh: number;
    matchPct: number | null;
    peakKw: number | null;
    peakTime: string | null;
    specificYield: number;
    sharePct: number;
    dataStatus?: string;
  }> | null;
  fleetPlantCount?: number;
  plants: Array<{ stationId: string; plantName: string; capacityKwp?: number }>;
}

export interface HealthPlantRecord {
  stationId: string;
  plantName: string;
  username?: string;
  capacityKwp: number;
  isOnline: boolean;
  todayKwh?: number;
  specificYieldToday?: number;
  statusLabel?: string;
  inverter: HealthPayload["inverter"];
  mppt: HealthPayload["mppt"];
  grid: HealthPayload["grid"];
  thermalSafety?: HealthPayload["thermalSafety"];
  registerSync?: HealthPayload["registerSync"];
  alarms: HealthPayload["alarms"];
  sync14Days: HealthPayload["sync14Days"];
}

export interface HealthPayload {
  errno: number;
  context?: string;
  isCombined?: boolean;
  fleetSummary: {
    totalInverters: number;
    onlineCount: number;
    avgEfficiencyPct?: number | null;
    totalAcKw?: number;
    activeAlarmCount?: number;
    statusLabel: string;
  };
  plantsList: Array<{
    stationId: string;
    plantName: string;
    username: string;
    capacityKwp: number;
    isOnline: boolean;
  }>;
  selectedStationId: string;
  inverter: {
    model: string;
    deviceSN: string;
    status: string;
    efficiencyPct: number | null;
    temperatureC: number | null;
    cellTempC?: number | null;
    loggerDeliveryPct?: number | null;
    lastPacketLabel: string;
  } | null;
  mppt: Array<{
    string: string;
    voltageV: number;
    currentA: number;
    powerW: number;
  }>;
  grid: {
    voltageV: number | null;
    currentA?: number | null;
    powerKw?: number | null;
    frequencyHz: number | null;
    phaseCount?: number;
    status: string;
  } | null;
  thermalSafety?: {
    ambientTempC: number | null;
    cellTempC?: number | null;
    boostTempC: number | null;
    conversionLossWatts: number | null;
    isoResistanceMohm: number | null;
    isoStatus: string;
  } | null;
  registerSync: {
    hardwareMonthKwh: number | null;
    hardwareTotalKwh: number | null;
    cloudBaseMonthKwh: number | null;
    recoveredGapKwh: number;
    lastUploadLabel: string;
  } | null;
  alarms: Array<{
    code: number;
    content: string;
    time: string;
    isGridDrop: boolean;
    isRecent: boolean;
  }>;
  sync14Days: Array<{
    ymd: string;
    shortLabel: string;
    kwh: number;
    status: "complete" | "recovered" | "offline" | "pending";
  }>;
  plantsHealth?: HealthPlantRecord[];
  combinedAlarms?: Array<{
    stationId: string;
    plantName: string;
    code: number;
    content: string;
    time: string;
    isGridDrop: boolean;
    isRecent: boolean;
  }>;
}

export interface SavingsPayload {
  errno: number;
  context: string;
  isCombined: boolean;
  tariffPerKwh: number;
  currency: string;
  savings: {
    todayInr: number;
    monthInr: number;
    lifetimeInr: number;
    projectedAnnualInr: number;
  };
  monthlyPnl?: {
    daysCount: number;
    idealPotentialInr: number;
    earnedInr: number;
    weatherLossInr: number;
    dustLossInr: number;
    pendingSyncInr: number;
  } | null;
  payback: {
    setupRequired?: boolean;
    partialSetup?: boolean;
    configuredPlantsCount?: number;
    totalPlantsCount?: number;
    configuredSystemsLabel?: string;
    pendingFinancialPlants?: Array<{ stationId: string; plantName: string }>;
    excludedUnconfiguredLifetimeInr?: number;
    systemCost: number | null;
    govtSubsidyInr: number | null;
    netInvestmentInr: number | null;
    panelWashCostInr?: number;
    tariffEscalationPct?: number;
    recoveredInr: number;
    recoveredPct: number | null;
    remainingInr: number | null;
    estimatedYears: number | null;
    lcoeInrPerKwh?: number | null;
    netProfit10YrInr?: number | null;
  };
  discomCycle: {
    billingCycleDay: number;
    cycleStartYmd: string;
    cycleEndYmd: string;
    cycleKwh: number;
    confirmedUnitsKwh?: number;
    pendingUnitsKwh?: number;
    cycleSavingsInr: number;
  };
  environmental: {
    co2AvoidedKg: number;
    treesEquivalent: number;
    coalSavedKg: number;
  };
  hasMixedTariffs?: boolean;
  usingDefaultTariff?: boolean;
  plantsContribution?: Array<{
    stationId: string;
    plantName: string;
    capacityKwp: number;
    tariffPerKwh: number;
    usingDefaultTariff?: boolean;
    financialsConfigured?: boolean;
    locationConfigured?: boolean;
    tariffConfigured?: boolean;
    setupStatus?: StationSetupStatus;
    todayKwh: number;
    todayInr: number;
    monthKwh: number;
    monthInr: number;
    lifetimeKwh: number;
    lifetimeInr: number;
    sharePct: number;
    systemCost: number | null;
    govtSubsidyInr: number | null;
    estimatedYears: number | null;
    lcoeInrPerKwh: number | null;
    netProfit10YrInr: number | null;
  }>;
}

export interface AppSettingsPayload {
  plantDisplayName: string | null;
  plantLocation: { name: string; lat: number; lon: number };
  dcCapacityKwp: number;
  acInverterCapacityKw: number;
  arrayTiltDeg?: number;
  arrayAzimuthDeg?: number;
  mountingType?: "open_rack" | "flush_rcc";
  panelTechPreset?: "mono_perc" | "topcon" | "hjt" | "poly" | "custom";
  tariffPerKwh: number;
  tariffPerKwhOverride?: number | null;
  billingCycleDay: number;
  systemCost: number | null;
  govtSubsidyInr: number;
  financialsConfigured?: boolean;
  locationConfigured?: boolean;
  tariffConfigured?: boolean;
  washConfigured?: boolean;
  setupStatus?: StationSetupStatus;
  panelWashCostInr?: number;
  tariffEscalationPct?: number;
  co2KgPerKwh?: number;
  washRecommendPct: number;
  rainResetDailyMm?: number;
  offlineDelayMinutes: number;
  underperformanceThresholdPct?: number;
  alertUnderperformance?: boolean;
  alertOfflineDelay: boolean;
  alertMorningYield: boolean;
  alertVoltageSpike: boolean;
  alertSunsetSummary?: boolean;
  alertPreMidnightWifi?: boolean;
  lastCleanedDate: string | null;
  cleaningEvents: Array<{ ymd: string; timestampIso: string; note?: string }>;
  stations?: Record<string, any>;
}

export interface AlertHistoryEntry {
  id: string;
  type: string;
  severity: "info" | "warning" | "critical";
  profileId: string;
  stationId?: string | null;
  title: string;
  body: string;
  ymd?: string | null;
  createdAtIso: string;
  createdAtMs: number;
  deliveredDevices: number;
  deliveryStatus: string;
  receiptStatus?: string;
  errorMessage?: string | null;
}

export interface NotificationHistoryResponse {
  history: AlertHistoryEntry[];
  activeIncidents?: ActiveIncident[];
  activeDevicesCount: number;
  lastAutoTickIso?: string | null;
  lastPushError?: { atIso: string; error: string; message: string } | null;
  devices?: Array<{ deviceLabel: string; platform: string; lang: string; updatedAt?: string | null }>;
}

export interface TestPushResponse {
  errno: number;
  scheduled?: boolean;
  delaySec?: number;
  sentCount?: number;
  errorCount?: number;
  targetedDevices?: number;
  telegramSent?: boolean;
  activeDevicesCount?: number;
  errors?: Array<{ token?: string; error?: string; message?: string }>;
  error?: string;
}

function toQuickProfileSummary(user: UserProfile): SavedQuickProfile {
  return {
    profileId: user.profileId || null,
    displayName: user.displayName || user.plantName || user.username,
    primaryUsername: user.username,
    plantCount: user.plantCount || user.plants?.length || 1,
    capacityKwp: user.capacityKwp || 3.0,
    linkedUsernames: (user.accounts || []).map((a) => a.username),
    savedAtIso: new Date().toISOString(),
  };
}

interface ParsedJsonResult<T = any> {
  ok: boolean;
  isHtml: boolean;
  status: number;
  data: T | null;
  rawText: string;
}

function getIstParts(): { ymd: string; ym: string; year: number; month: number; day: number; minuteOfDay: number } {
  try {
    const now = new Date();
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const pick = (t: string) => fmt.find((p) => p.type === t)?.value || "0";
    const year = parseInt(pick("year"), 10);
    const month = parseInt(pick("month"), 10);
    const day = parseInt(pick("day"), 10);
    const hour = parseInt(pick("hour"), 10) % 24;
    const min = parseInt(pick("minute"), 10);
    return {
      ymd: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      ym: `${year}-${String(month).padStart(2, "0")}`,
      year,
      month,
      day,
      minuteOfDay: hour * 60 + min,
    };
  } catch {
    const now = new Date();
    return {
      ymd: now.toISOString().slice(0, 10),
      ym: now.toISOString().slice(0, 7),
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
      minuteOfDay: now.getHours() * 60 + now.getMinutes(),
    };
  }
}

function formatTime12hFromIso(isoOrTime: string | null | undefined, fallback = "6:30 AM"): string {
  if (!isoOrTime) return fallback;
  const m = String(isoOrTime).match(/(\d{2}):(\d{2})/);
  if (!m) return fallback;
  const h = parseInt(m[1], 10);
  const min = m[2];
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${min} ${ampm}`;
}

function resolveAtmosphereMode(params: {
  isNight: boolean;
  condition: string;
  minuteOfDay: number;
  sunriseMin?: number;
  sunsetMin?: number;
  weatherCode?: number | null;
  usAqi?: number | null;
  cloudCover?: number | null;
  liveKw?: number;
}): AtmosphereMode {
  const {
    isNight,
    condition,
    minuteOfDay,
    sunriseMin = 384,
    sunsetMin = 1040,
    weatherCode = 0,
    usAqi = 0,
    cloudCover = 0,
    liveKw = 0,
  } = params;

  const srGate = Math.max(240, sunriseMin - 5);
  const ssGate = Math.min(1320, sunsetMin + 15);
  if (isNight || (liveKw <= 0.05 && (minuteOfDay < srGate || minuteOfDay >= ssGate))) {
    return "night";
  }
  if (minuteOfDay >= ssGate - 40 && minuteOfDay < ssGate) {
    return "sunset";
  }

  const wCode = Number(weatherCode ?? 0);
  const aqi = Number(usAqi ?? 0);
  const cloud = Number(cloudCover ?? 0);
  const cond = String(condition || "").toLowerCase();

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
  if (wCode === 45 || wCode === 48 || aqi > 180 || cond.includes("haze") || cond.includes("smoke") || cond.includes("dust") || cond.includes("fog")) {
    return "hazy";
  }
  if (wCode === 3 || cond.includes("overcast") || (cloud > 60 && wCode < 50)) {
    return "cloudy";
  }
  if (wCode === 1 || wCode === 2 || cond.includes("partly") || cond.includes("cloud")) {
    return "partly_cloudy";
  }
  return "sunny";
}

function parseMinutesFrom12h(label: string, fallback: number): number {
  const m = String(label || "").match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return fallback;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const isPm = m[3].toUpperCase() === "PM";
  if (isPm && h < 12) h += 12;
  if (!isPm && h === 12) h = 0;
  return h * 60 + min;
}

const SWR_TS_KEY = "solartrack_swr_ts_v3";

class SolarApiClient {
  private token: string | null = null;
  private baseUrl: string = API_BASE_URL;
  private memCache: Record<string, any> = {};
  private swrUpdatedAt: Record<string, number> = {};
  private swrTsFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private protocolByOrigin: Record<string, "v2" | "v1"> = {};
  private inFlightGets = new Map<string, Promise<any>>();
  private sessionExpiredListeners = new Set<() => void>();
  private silentReauthPromise: Promise<{
    user: UserProfile | null;
    transientError: boolean;
    expired: boolean;
  }> | null = null;

  subscribeSessionExpired(listener: () => void): () => void {
    this.sessionExpiredListeners.add(listener);
    return () => {
      this.sessionExpiredListeners.delete(listener);
    };
  }

  private notifySessionExpired(): void {
    for (const listener of Array.from(this.sessionExpiredListeners)) {
      try {
        listener();
      } catch {}
    }
  }

  private coalesce<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inFlightGets.get(key);
    if (existing) return existing as Promise<T>;
    const task = fn().finally(() => {
      if (this.inFlightGets.get(key) === task) {
        this.inFlightGets.delete(key);
      }
    });
    this.inFlightGets.set(key, task);
    return task;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  getOrigin(): string {
    return getOriginFromApiUrl(this.baseUrl);
  }

  getDisplayHost(): string {
    return this.getOrigin().replace(/^https?:\/\//i, "");
  }

  setBaseUrl(url: string): void {
    this.baseUrl = normalizeV2BaseUrl(url);
    API_BASE_URL = this.baseUrl;
    AsyncStorage.setItem(STORAGE_KEYS.BASE_URL, this.baseUrl).catch(() => {});
  }

  resetToCloudUrl(): void {
    this.setBaseUrl(DEFAULT_REMOTE_URL);
  }

  getToken(): string | null {
    return this.token;
  }

  private v1UntilByOrigin: Record<string, number> = {};

  private getProtocol(): "v2" | "v1" {
    const origin = this.getOrigin();
    const mode = this.protocolByOrigin[origin] || "v2";
    if (mode === "v1") {
      const until = this.v1UntilByOrigin[origin] || 0;
      if (Date.now() >= until) {
        delete this.protocolByOrigin[origin];
        delete this.v1UntilByOrigin[origin];
        return "v2";
      }
    }
    return mode;
  }

  private setProtocol(mode: "v2" | "v1"): void {
    const origin = this.getOrigin();
    if (mode === "v1") {
      this.protocolByOrigin[origin] = "v1";
      this.v1UntilByOrigin[origin] = Date.now() + 30_000;
      return;
    }
    this.protocolByOrigin[origin] = "v2";
    delete this.v1UntilByOrigin[origin];
  }

  private isLegacyV1ServerResponse(res: Response, parsed: ParsedJsonResult<any>): boolean {
    return (
      res.status === 404 ||
      res.status === 405 ||
      res.status === 501 ||
      (parsed.isHtml && res.status >= 200 && res.status < 400)
    );
  }

  async init(): Promise<string | null> {
    try {
      const [storedUrl, storedToken] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.BASE_URL),
        secureVault.getAccessToken(),
      ]);
      if (storedUrl) {
        const normalized = normalizeV2BaseUrl(storedUrl);
        // Auto-migrate retired suspended Render host to live Vercel backend
        if (normalized.includes("solartrack-j9wx.onrender.com")) {
          this.baseUrl = DEFAULT_REMOTE_URL;
          AsyncStorage.setItem(STORAGE_KEYS.BASE_URL, this.baseUrl).catch(() => {});
        } else if (normalized.includes("10.0.2.2") || normalized.includes("localhost")) {
          // Never trap physical devices on emulator-only 10.0.2.2
          if (typeof __DEV__ !== "undefined" && __DEV__) {
            const alive = await this.quickHealthProbe(getOriginFromApiUrl(normalized));
            this.baseUrl = alive ? normalized : DEFAULT_REMOTE_URL;
          } else {
            this.baseUrl = DEFAULT_REMOTE_URL;
          }
        } else {
          this.baseUrl = normalized;
        }
      } else {
        const lanOrigin = typeof __DEV__ !== "undefined" && __DEV__ ? detectMetroLanOrigin() : null;
        if (lanOrigin && (await this.quickHealthProbe(lanOrigin))) {
          this.baseUrl = `${lanOrigin}/api/app/v2`;
        } else {
          this.baseUrl = DEFAULT_REMOTE_URL;
        }
      }
      API_BASE_URL = this.baseUrl;
      this.token = storedToken;
      return this.token;
    } catch {
      this.baseUrl = DEFAULT_REMOTE_URL;
      API_BASE_URL = this.baseUrl;
      return null;
    }
  }

  private async quickHealthProbe(origin: string): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 900);
    try {
      const res = await fetch(`${origin}/api/healthz`, { signal: controller.signal });
      clearTimeout(timer);
      return res.ok;
    } catch {
      clearTimeout(timer);
      return false;
    }
  }

  async getSavedUser(): Promise<UserProfile | null> {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEYS.USER);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  async getSavedContext(): Promise<string> {
    try {
      return (await AsyncStorage.getItem(STORAGE_KEYS.CONTEXT)) || "combined";
    } catch {
      return "combined";
    }
  }

  async saveContext(ctx: string): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.CONTEXT, ctx).catch(() => {});
  }

  readMemCache<T>(key: string): T | null {
    return (this.memCache[key] as T) || null;
  }

  readSwrUpdatedAt(key: string): number | null {
    const ts = this.swrUpdatedAt[key];
    return typeof ts === "number" && ts > 0 ? ts : null;
  }

  /**
   * Preloads all cached SWR responses & sync timestamps from AsyncStorage into RAM
   * before splash hides so Frame #1 shows last-synced solar values with zero empty screens.
   */
  async preloadSwrCache(): Promise<void> {
    try {
      const allKeys = await AsyncStorage.getAllKeys();
      const legacyKeys = allKeys.filter(
        (k) => k.startsWith("@solartrack_swr_v2_") || k === "solartrack_swr_ts_v1"
      );
      if (legacyKeys.length > 0) {
        AsyncStorage.multiRemove(legacyKeys).catch(() => {});
      }
      const targetKeys = allKeys.filter((k) => k.startsWith(STORAGE_KEYS.SWR_PREFIX));
      const keysToFetch = Array.from(new Set([...targetKeys, SWR_TS_KEY]));
      if (keysToFetch.length === 0) return;

      const pairs = await AsyncStorage.multiGet(keysToFetch);
      for (const [storageKey, raw] of pairs) {
        if (!raw) continue;
        if (storageKey === SWR_TS_KEY) {
          try {
            const tsMap = JSON.parse(raw);
            if (tsMap && typeof tsMap === "object") {
              this.swrUpdatedAt = { ...tsMap, ...this.swrUpdatedAt };
            }
          } catch {}
          continue;
        }
        const logicalKey = storageKey.slice(STORAGE_KEYS.SWR_PREFIX.length);
        if (!logicalKey || this.memCache[logicalKey]) continue;
        try {
          this.memCache[logicalKey] = JSON.parse(raw);
        } catch {}
      }
    } catch {}
  }

  private scheduleSwrTsFlush(): void {
    if (this.swrTsFlushTimer) return;
    this.swrTsFlushTimer = setTimeout(() => {
      this.swrTsFlushTimer = null;
      AsyncStorage.setItem(SWR_TS_KEY, JSON.stringify(this.swrUpdatedAt)).catch(() => {});
    }, 850);
  }

  async writeSwrCache<T>(key: string, payload: T): Promise<void> {
    const now = Date.now();
    this.memCache[key] = payload;
    this.swrUpdatedAt[key] = now;
    this.scheduleSwrTsFlush();
    void AsyncStorage.setItem(`${STORAGE_KEYS.SWR_PREFIX}${key}`, JSON.stringify(payload)).catch(() => {});
  }

  async readSwrCache<T>(key: string): Promise<T | null> {
    if (this.memCache[key]) return this.memCache[key] as T;
    try {
      const raw = await AsyncStorage.getItem(`${STORAGE_KEYS.SWR_PREFIX}${key}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as T;
      this.memCache[key] = parsed;
      return parsed;
    } catch {
      return null;
    }
  }

  async clearHistorySwrCache(): Promise<void> {
    for (const k of Object.keys(this.memCache)) {
      if (k.startsWith("history_")) {
        delete this.memCache[k];
        delete this.swrUpdatedAt[k];
      }
    }
    try {
      const keys = await AsyncStorage.getAllKeys();
      const targetKeys = keys.filter((k) => k.startsWith(`${STORAGE_KEYS.SWR_PREFIX}history_`));
      if (targetKeys.length > 0) await AsyncStorage.multiRemove(targetKeys);
    } catch {}
  }

  async clearTelemetrySwrCache(): Promise<void> {
    for (const k of Object.keys(this.memCache)) {
      if (
        k.startsWith("overview_") ||
        k.startsWith("history_") ||
        k.startsWith("health_") ||
        k.startsWith("savings_")
      ) {
        delete this.memCache[k];
        delete this.swrUpdatedAt[k];
      }
    }
    try {
      const keys = await AsyncStorage.getAllKeys();
      const targetKeys = keys.filter(
        (k) =>
          k.startsWith(`${STORAGE_KEYS.SWR_PREFIX}overview_`) ||
          k.startsWith(`${STORAGE_KEYS.SWR_PREFIX}history_`) ||
          k.startsWith(`${STORAGE_KEYS.SWR_PREFIX}health_`) ||
          k.startsWith(`${STORAGE_KEYS.SWR_PREFIX}savings_`)
      );
      if (targetKeys.length > 0) await AsyncStorage.multiRemove(targetKeys);
    } catch {}
  }

  async clearSwrCache(): Promise<void> {
    this.memCache = {};
    this.swrUpdatedAt = {};
    try {
      const keys = await AsyncStorage.getAllKeys();
      const swrKeys = keys.filter((k) => k.startsWith(STORAGE_KEYS.SWR_PREFIX) || k === SWR_TS_KEY);
      if (swrKeys.length > 0) await AsyncStorage.multiRemove(swrKeys);
    } catch {}
  }

  invalidateTelemetryTimestamps(): void {
    for (const k of Object.keys(this.swrUpdatedAt)) {
      if (
        k.startsWith("overview_") ||
        k.startsWith("history_") ||
        k.startsWith("health_") ||
        k.startsWith("savings_")
      ) {
        this.swrUpdatedAt[k] = 0;
      }
    }
    this.scheduleSwrTsFlush();
  }

  invalidateSettingsTimestamp(): void {
    this.swrUpdatedAt["settings"] = 0;
    this.scheduleSwrTsFlush();
  }

  private withRefreshedAuthHeaders(headers?: HeadersInit): HeadersInit {
    const next: Record<string, string> = {};
    if (headers instanceof Headers) {
      headers.forEach((value, key) => {
        next[key] = value;
      });
    } else if (Array.isArray(headers)) {
      for (const [k, v] of headers) next[k] = v;
    } else if (headers) {
      Object.assign(next, headers);
    }
    if (this.token) {
      next["Authorization"] = `Bearer ${this.token}`;
      next["x-session-token"] = this.token;
    }
    return next;
  }

  private async fetchOrigin(
    path: string,
    options: RequestInit = {},
    timeoutMs = 22000,
    reauthRetried = false
  ): Promise<Response> {
    const doFetch = async (origin: string, ms: number): Promise<Response> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ms);
      try {
        const res = await fetch(`${origin}${path}`, {
          ...options,
          signal: controller.signal,
        });
        clearTimeout(timer);
        return res;
      } catch (err) {
        clearTimeout(timer);
        throw err;
      }
    };

    const handleUnauthorizedIfNeeded = async (res: Response): Promise<Response> => {
      if (res.status === 401 && !reauthRetried && !path.includes("/auth/") && this.token) {
        const reauth = await this.trySilentQuickReauthCoalesced();
        if (reauth.user && this.token) {
          return this.fetchOrigin(
            path,
            { ...options, headers: this.withRefreshedAuthHeaders(options.headers) },
            timeoutMs,
            true
          );
        }
        if (reauth.expired) {
          this.notifySessionExpired();
        }
      }
      return res;
    };

    const currentOrigin = this.getOrigin();
    const isLocal =
      currentOrigin.includes("localhost") ||
      currentOrigin.includes("127.0.0.1") ||
      currentOrigin.includes("10.0.2.2") ||
      /^http:\/\/(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(currentOrigin);
    const isIdempotentGet = !options.method || options.method.toUpperCase() === "GET";

    try {
      let res = await doFetch(currentOrigin, isLocal ? 2500 : timeoutMs);
      if (isIdempotentGet && !isLocal && (res.status === 502 || res.status === 503 || res.status === 504)) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        res = await doFetch(currentOrigin, timeoutMs);
      }
      return await handleUnauthorizedIfNeeded(res);
    } catch (err) {
      const remoteOrigin = getOriginFromApiUrl(DEFAULT_REMOTE_URL);
      if (currentOrigin !== remoteOrigin) {
        const res = await doFetch(remoteOrigin, timeoutMs);
        this.setBaseUrl(DEFAULT_REMOTE_URL);
        return await handleUnauthorizedIfNeeded(res);
      }
      if (isIdempotentGet && !isLocal) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        const res = await doFetch(currentOrigin, timeoutMs);
        return await handleUnauthorizedIfNeeded(res);
      }
      throw err;
    }
  }

  private async parseJsonSafe<T = any>(res: Response): Promise<ParsedJsonResult<T>> {
    const rawText = await res.text().catch(() => "");
    const trimmed = rawText.trim();
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!trimmed) {
      return { ok: false, isHtml: false, status: res.status, data: null, rawText };
    }
    if (trimmed.startsWith("<") || ct.includes("text/html")) {
      return { ok: false, isHtml: true, status: res.status, data: null, rawText };
    }
    try {
      return { ok: true, isHtml: false, status: res.status, data: JSON.parse(trimmed) as T, rawText };
    } catch {
      return { ok: false, isHtml: false, status: res.status, data: null, rawText };
    }
  }

  private async requestJson<T = any>(
    v2Path: string,
    v1FallbackPath: string | null,
    options: RequestInit = {}
  ): Promise<{ modeUsed: "v2" | "v1"; parsed: ParsedJsonResult<T> }> {
    if (this.getProtocol() === "v1" && v1FallbackPath) {
      const res = await this.fetchOrigin(v1FallbackPath, options);
      return { modeUsed: "v1", parsed: await this.parseJsonSafe<T>(res) };
    }

    const v2Res = await this.fetchOrigin(`/api/app/v2${v2Path}`, options);
    const v2Parsed = await this.parseJsonSafe<T>(v2Res);

    if (this.isLegacyV1ServerResponse(v2Res, v2Parsed) && v1FallbackPath) {
      this.setProtocol("v1");
      const v1Res = await this.fetchOrigin(v1FallbackPath, options);
      return { modeUsed: "v1", parsed: await this.parseJsonSafe<T>(v1Res) };
    }

    if (v2Parsed.ok) {
      this.setProtocol("v2");
    }
    return { modeUsed: "v2", parsed: v2Parsed };
  }

  private getHeaders(): HeadersInit {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
      headers["x-session-token"] = this.token;
    }
    return headers;
  }

  private async enrichV1UserProfile(baseUser: Partial<UserProfile>): Promise<UserProfile> {
    const [accRes, setRes] = await Promise.all([
      this.fetchOrigin(`/api/accounts/list`, { headers: this.getHeaders() })
        .then((r) => this.parseJsonSafe(r))
        .catch(() => null),
      this.fetchOrigin(`/api/settings`, { headers: this.getHeaders() })
        .then((r) => this.parseJsonSafe(r))
        .catch(() => null),
    ]);

    const rawAccounts: any[] = Array.isArray(accRes?.data?.accounts) ? accRes!.data.accounts : [];
    const accounts: LinkedAccountInfo[] = rawAccounts.map((a) => ({
      id: a.id,
      username: a.username,
      lastSync: a.lastSync || null,
      plants: (Array.isArray(a.plants) ? a.plants : []).map((p: any) => ({
        stationId: p.stationID || p.id || "",
        plantName: String(p.plantName || "Solar Plant").trim(),
        capacityKwp: parseFloat(p.capacity || "3.0") || 3.0,
        country: p.country || "India",
        createdDate: p.createdDate || "",
      })),
    }));

    const seen = new Set<string>();
    const plants: LinkedPlantInfo[] = [];
    for (const a of accounts) {
      for (const p of a.plants) {
        if (!p.stationId || seen.has(p.stationId)) continue;
        seen.add(p.stationId);
        plants.push({
          stationId: p.stationId,
          plantName: p.plantName,
          capacityKwp: p.capacityKwp,
          accountId: a.id,
          username: a.username,
        });
      }
    }

    const primary = plants[0] || null;
    const totalCap = plants.reduce((s, p) => s + (p.capacityKwp || 3.0), 0);
    const tariff = Number(setRes?.data?.settings?.tariffPerKwh) || Number(baseUser.tariffPerKwh) || 7.35;

    return {
      profileId: baseUser.profileId || "v1-local-profile",
      username: baseUser.username || accounts[0]?.username || "Solar User",
      displayName: primary?.plantName || baseUser.plantName || baseUser.username || "Solar User",
      plantName:
        plants.length > 1
          ? `Combined Fleet (${plants.length})`
          : primary?.plantName || baseUser.plantName || "Rooftop Solar Plant",
      stationId: primary?.stationId || baseUser.stationId || "",
      capacityKwp: parseFloat((totalCap || baseUser.capacityKwp || 3.27).toFixed(2)),
      country: primary?.country || baseUser.country || "India",
      tariffPerKwh: tariff,
      accountsCount: accounts.length || 1,
      plantCount: plants.length || 1,
      accounts,
      plants,
    };
  }

  async login(
    username: string,
    password: string,
    rememberMe = true
  ): Promise<{ ok: boolean; user?: UserProfile; error?: string }> {
    const cleanUser = username.trim();
    const cleanPass = password.trim();
    try {
      const { modeUsed, parsed } = await this.requestJson(
        `/auth/login`,
        `/api/app/v1/auth/login`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: cleanUser,
            password: cleanPass,
            rememberMe,
            deviceLabel: `${Platform.OS} SolarTrack App`,
          }),
        }
      );

      if (parsed.isHtml) {
        return {
          ok: false,
          error: "Server returned an unexpected HTML page. Verify server URL or wait for Render wake-up.",
        };
      }

      const data = parsed.data;
      if (!data) {
        return {
          ok: false,
          error: `Server returned status ${parsed.status} without JSON response.`,
        };
      }

      if (parsed.status >= 200 && parsed.status < 300 && data.authenticated && data.token) {
        this.token = data.token;
        await secureVault.saveAccessToken(data.token);

        let userObj: UserProfile = data.user || {
          username: cleanUser,
          plantName: "Solar Plant",
          stationId: "",
        };

        if (modeUsed === "v1") {
          userObj = await this.enrichV1UserProfile(userObj);
        }

        await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userObj));
        if (rememberMe) {
          if (data.quickSignInToken) {
            await secureVault.saveQuickSignIn(data.quickSignInToken, toQuickProfileSummary(userObj));
            await secureVault.clearV1Credential();
          } else {
            await secureVault.saveV1Credential(cleanUser, cleanPass);
            await secureVault.saveQuickSignIn("v1_vault", toQuickProfileSummary(userObj));
          }
        } else {
          await secureVault.clearQuickSignIn();
        }
        return { ok: true, user: userObj };
      }

      return { ok: false, error: data.error || "Invalid Waaree username or password." };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Could not reach SolarTrack server." };
    }
  }

  async quickSignIn(): Promise<{ ok: boolean; user?: UserProfile; error?: string }> {
    const saved = await secureVault.getQuickSignIn();
    if (!saved) {
      return { ok: false, error: "No saved sign-in found on this device." };
    }

    const bioEnabled = await secureVault.isBiometricsEnabled();
    if (bioEnabled) {
      const passed = await secureVault.promptBiometricAuth("Sign in to SolarTrack");
      if (!passed) return { ok: false, error: "Authentication cancelled." };
    }

    if (saved.token === "v1_vault") {
      const cred = await secureVault.getV1Credential();
      if (!cred) {
        await secureVault.clearQuickSignIn();
        return { ok: false, error: "Saved credentials expired. Please enter password." };
      }
      return this.login(cred.username, cred.password, true);
    }

    try {
      const res = await this.fetchOrigin(`/api/app/v2/auth/quick-signin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quickSignInToken: saved.token }),
      });
      const parsed = await this.parseJsonSafe(res);

      if (this.isLegacyV1ServerResponse(res, parsed)) {
        this.setProtocol("v1");
        const cred = await secureVault.getV1Credential();
        if (cred) return this.login(cred.username, cred.password, true);
        return { ok: false, error: "Please enter your password once to refresh One-Click Sign-In." };
      }

      const data = parsed.data;
      if (res.ok && data?.authenticated && data?.token && data?.user) {
        this.token = data.token;
        await secureVault.saveAccessToken(data.token);
        await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(data.user));
        await secureVault.updateSavedProfileSummary(toQuickProfileSummary(data.user));
        return { ok: true, user: data.user };
      }
      if (res.status === 401) {
        await secureVault.clearQuickSignIn();
      }
      return { ok: false, error: data?.error || "Saved sign-in expired. Please enter password." };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Network unavailable for Quick Sign-In." };
    }
  }

  async logout(forgetDevice = false): Promise<void> {
    const saved = forgetDevice ? await secureVault.getQuickSignIn() : null;
    try {
      await this.requestJson(
        `/auth/logout`,
        `/api/auth/logout`,
        {
          method: "POST",
          headers: this.getHeaders(),
          body: JSON.stringify({
            forgetDevice,
            quickSignInToken: saved?.token && saved.token !== "v1_vault" ? saved.token : null,
          }),
        }
      );
    } catch {}

    this.token = null;
    await secureVault.clearAccessToken();
    await AsyncStorage.removeItem(STORAGE_KEYS.USER).catch(() => {});
    if (forgetDevice) {
      await secureVault.clearQuickSignIn();
      await this.clearSwrCache();
    }
  }

  async getStatus(): Promise<{ authenticated: boolean; networkError?: boolean; user?: UserProfile }> {
    if (!this.token) return { authenticated: false, networkError: false };
    try {
      const { modeUsed, parsed } = await this.requestJson(
        `/auth/status`,
        `/api/app/v1/auth/status`,
        { headers: this.getHeaders() }
      );
      if (!parsed.ok || !parsed.data || parsed.status >= 500) {
        return { authenticated: false, networkError: true };
      }
      const data = parsed.data;
      if (data.authenticated && data.user) {
        let userObj: UserProfile = data.user;
        if (modeUsed === "v1") {
          userObj = await this.enrichV1UserProfile(userObj);
        }
        await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userObj)).catch(() => {});
        await secureVault.updateSavedProfileSummary(toQuickProfileSummary(userObj));
        return { authenticated: true, networkError: false, user: userObj };
      }
      return { authenticated: !!data.authenticated, networkError: false, user: data.user };
    } catch {
      return { authenticated: false, networkError: true };
    }
  }

  /**
   * Silently restores a bearer session using saved 1-Click token when session expired
   * (no biometric prompt or UI interruption during cold start or active-session auto-heal).
   */
  private async trySilentQuickReauthInternal(): Promise<{
    user: UserProfile | null;
    transientError: boolean;
    expired: boolean;
  }> {
    try {
      const bioEnabled = await secureVault.isBiometricsEnabled();
      if (bioEnabled) {
        return { user: null, transientError: false, expired: true };
      }
      const saved = await secureVault.getQuickSignIn();
      if (!saved || !saved.token) {
        return { user: null, transientError: false, expired: true };
      }

      if (saved.token === "v1_vault") {
        const cred = await secureVault.getV1Credential();
        if (!cred) {
          return { user: null, transientError: false, expired: true };
        }
        const v1Res = await this.login(cred.username, cred.password, true);
        if (v1Res.ok && v1Res.user) {
          return { user: v1Res.user, transientError: false, expired: false };
        }
        const errLower = (v1Res.error || "").toLowerCase();
        const isCredentialReject =
          errLower.includes("invalid") || errLower.includes("password") || errLower.includes("expired");
        return {
          user: null,
          transientError: !isCredentialReject,
          expired: isCredentialReject,
        };
      }

      const res = await this.fetchOrigin(`/api/app/v2/auth/quick-signin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quickSignInToken: saved.token }),
      });
      const parsed = await this.parseJsonSafe(res);
      const data = parsed.data;
      if (res.ok && data?.authenticated && data?.token && data?.user) {
        this.token = data.token;
        await secureVault.saveAccessToken(data.token);
        await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(data.user));
        await secureVault.updateSavedProfileSummary(toQuickProfileSummary(data.user));
        return { user: data.user, transientError: false, expired: false };
      }
      if (res.status === 401) {
        await secureVault.clearQuickSignIn().catch(() => {});
        return { user: null, transientError: false, expired: true };
      }
      return { user: null, transientError: true, expired: false };
    } catch {
      return { user: null, transientError: true, expired: false };
    }
  }

  private trySilentQuickReauthCoalesced(): Promise<{
    user: UserProfile | null;
    transientError: boolean;
    expired: boolean;
  }> {
    if (!this.silentReauthPromise) {
      this.silentReauthPromise = this.trySilentQuickReauthInternal().finally(() => {
        this.silentReauthPromise = null;
      });
    }
    return this.silentReauthPromise;
  }

  async trySilentQuickReauth(): Promise<UserProfile | null> {
    const res = await this.trySilentQuickReauthCoalesced();
    return res.user;
  }

  async linkAccount(
    username: string,
    password: string
  ): Promise<{ ok: boolean; user?: UserProfile; message?: string; error?: string }> {
    try {
      const { modeUsed, parsed } = await this.requestJson(
        `/accounts/link`,
        `/api/accounts/add`,
        {
          method: "POST",
          headers: this.getHeaders(),
          body: JSON.stringify({ username: username.trim(), password: password.trim(), rememberMe: true }),
        }
      );
      const data = parsed.data;
      if (!parsed.ok || !data) {
        return { ok: false, error: "Could not link Waaree account." };
      }
      if (modeUsed === "v2" && parsed.status < 300 && data.errno === 0 && data.user) {
        await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(data.user)).catch(() => {});
        await secureVault.updateSavedProfileSummary(toQuickProfileSummary(data.user));
        return { ok: true, user: data.user, message: data.message };
      }
      if (modeUsed === "v1" && parsed.status < 300 && data.errno === 0) {
        const currentSaved = await this.getSavedUser();
        const updatedUser = await this.enrichV1UserProfile(currentSaved || { username });
        await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(updatedUser)).catch(() => {});
        await secureVault.updateSavedProfileSummary(toQuickProfileSummary(updatedUser));
        return { ok: true, user: updatedUser, message: data.message || "Account connected" };
      }
      return { ok: false, error: data.error || "Could not verify Waaree credentials." };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Network error linking account." };
    }
  }

  async unlinkAccount(accountId: string): Promise<{ ok: boolean; user?: UserProfile; error?: string }> {
    try {
      const { modeUsed, parsed } = await this.requestJson(
        `/accounts/${encodeURIComponent(accountId)}`,
        `/api/accounts/${encodeURIComponent(accountId)}`,
        {
          method: "DELETE",
          headers: this.getHeaders(),
        }
      );
      const data = parsed.data;
      if (modeUsed === "v2" && parsed.ok && parsed.status < 300 && data?.errno === 0 && data.user) {
        await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(data.user)).catch(() => {});
        await secureVault.updateSavedProfileSummary(toQuickProfileSummary(data.user));
        return { ok: true, user: data.user };
      }
      if (modeUsed === "v1" && parsed.ok && data?.errno === 0) {
        const currentSaved = await this.getSavedUser();
        const updatedUser = await this.enrichV1UserProfile(currentSaved || {});
        await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(updatedUser)).catch(() => {});
        await secureVault.updateSavedProfileSummary(toQuickProfileSummary(updatedUser));
        return { ok: true, user: updatedUser };
      }
      return { ok: false, error: data?.error || "Could not remove account." };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Network error." };
    }
  }

  async renamePlant(
    stationId: string,
    plantName: string
  ): Promise<{ ok: boolean; user?: UserProfile; error?: string }> {
    try {
      const { parsed } = await this.requestJson(`/accounts/rename`, `/api/accounts/rename`, {
        method: "POST",
        headers: this.getHeaders(),
        body: JSON.stringify({ stationId, plantName }),
      });
      if (parsed.ok && parsed.data?.errno === 0) {
        if (parsed.data.user) {
          await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(parsed.data.user)).catch(() => {});
          await secureVault.updateSavedProfileSummary(toQuickProfileSummary(parsed.data.user));
        }
        return { ok: true, user: parsed.data.user };
      }
      return { ok: false, error: parsed.data?.error || "Could not rename solar system." };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Network error renaming system." };
    }
  }

  async testConnections(): Promise<{
    allOk: boolean;
    results: Array<{ accountId: string; username: string; ok: boolean; latencyMs: number; message: string }>;
  } | null> {
    try {
      const { modeUsed, parsed } = await this.requestJson(
        `/accounts/test-connection`,
        `/api/accounts/test-connection`,
        {
          method: "POST",
          headers: this.getHeaders(),
        }
      );
      if (!parsed.ok || !parsed.data) return null;
      if (modeUsed === "v2") return parsed.data;
      return {
        allOk: !!parsed.data.success,
        results: [
          {
            accountId: "primary",
            username: "Primary Waaree ID",
            ok: !!parsed.data.success,
            latencyMs: parsed.data.latencyMs || 0,
            message: parsed.data.message || "Connected",
          },
        ],
      };
    } catch {
      return null;
    }
  }

  async getOverview(context = "combined", force = false): Promise<OverviewPayload | null> {
    return this.coalesce(`ov:${this.getOrigin()}:${context}:${force ? "1" : "0"}`, async () => {
    try {
      const q = `?context=${encodeURIComponent(context)}${force ? "&force=true" : ""}`;
      if (this.getProtocol() !== "v1") {
        const res = await this.fetchOrigin(`/api/app/v2/overview${q}`, { headers: this.getHeaders() });
        const parsed = await this.parseJsonSafe<OverviewPayload>(res);
        if (parsed.ok && res.ok && parsed.data?.meta) {
          this.setProtocol("v2");
          if (
            parsed.data.meta.dataState === "ESTIMATED" &&
            !parsed.data.systemStatus?.isNight &&
            parsed.data.liveDial &&
            parsed.data.liveDial.currentPowerKw <= 0.01 &&
            parsed.data.liveDial.expectedPowerNowKw > 0.01
          ) {
            parsed.data.liveDial.currentPowerKw = parsed.data.liveDial.expectedPowerNowKw;
          }
          const ev = parsed.data.energy;
          if (ev) {
            const tr = Number(ev.tariffPerKwh) || 7.35;
            ev.todaySavingsInr = Math.round((Number(ev.todayKwh) || 0) * tr);
            ev.monthSavingsInr = Math.round((Number(ev.monthKwh) || 0) * tr);
            ev.lifetimeSavingsInr = Math.round((Number(ev.lifetimeKwh) || 0) * tr);
          }
          await this.writeSwrCache(`overview_${context}`, parsed.data);
          return parsed.data;
        }
        if (!this.isLegacyV1ServerResponse(res, parsed)) return null;
        this.setProtocol("v1");
      }

      // v1 Fallback -> adapts Render /api/app/v1/overview + /api/solar-intelligence + /api/weather/solar + /api/settings
      const stationQuery = context && context !== "combined" ? `?stationId=${encodeURIComponent(context)}` : "";
      const [ovRes, intelRes, wxRes, setRes, combinedRes] = await Promise.all([
        this.fetchOrigin(`/api/app/v1/overview${stationQuery}`, { headers: this.getHeaders() })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        this.fetchOrigin(`/api/solar-intelligence${stationQuery}`, { headers: this.getHeaders() })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        this.fetchOrigin(`/api/weather/solar`, { headers: this.getHeaders() })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        this.fetchOrigin(`/api/settings`, { headers: this.getHeaders() })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        context === "combined"
          ? this.fetchOrigin(`/api/combined/summary`, { headers: this.getHeaders() })
              .then((r) => this.parseJsonSafe(r))
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const raw = ovRes?.data;
      if (!raw?.meta) return null;

      const ist = getIstParts();
      const intelReport = intelRes?.data?.report || null;
      const wxCurrent = wxRes?.data?.current || null;
      const wxToday = wxRes?.data?.todayForecast || null;
      const dailyList: any[] = Array.isArray(intelReport?.dailyLedger)
        ? intelReport.dailyLedger
        : Array.isArray(intelReport?.daily)
        ? intelReport.daily
        : [];
      const todayDaily = dailyList[dailyList.length - 1] || null;
      const sunriseLabel = formatTime12hFromIso(wxToday?.sunrise || todayDaily?.sunrise, "6:35 AM");
      const sunsetLabel = formatTime12hFromIso(wxToday?.sunset || todayDaily?.sunset, "5:16 PM");
      const condText = wxToday?.condition || raw.forecast?.tomorrowCondition || "Clear Sky";
      const isNight = !!raw.systemStatus?.isNight;

      const hwWindowRaw: string = raw.forecast?.heavyLoadWindow || "";
      const [hwStart, hwEnd] = hwWindowRaw.split(/[–-]/).map((s) => s.trim());
      const startLabel = intelReport?.tomorrowOutlook?.peakWindowStart || hwStart || "09:22 AM";
      const endLabel = intelReport?.tomorrowOutlook?.peakWindowEnd || hwEnd || "02:32 PM";
      const startMin = parseMinutesFrom12h(startLabel, 562);
      const endMin = parseMinutesFrom12h(endLabel, 872);

      const tariff = Number(setRes?.data?.settings?.tariffPerKwh) || 7.35;
      const combinedSummary = combinedRes?.data?.result;
      const combinedPlants: any[] = Array.isArray(combinedSummary?.plants) ? combinedSummary.plants : [];
      const isMultiCombined = context === "combined" && combinedPlants.length > 1;

      const todayKwh = isMultiCombined
        ? Number(combinedSummary.yieldToday ?? raw.todayEnergy?.todayKwh ?? 0)
        : Number(raw.todayEnergy?.todayKwh ?? 0);
      const monthKwh = isMultiCombined
        ? Number(combinedSummary.hardwareMonthKwh ?? combinedSummary.yieldMonth ?? raw.todayEnergy?.monthKwh ?? 0)
        : Number(raw.todayEnergy?.monthKwh ?? 0);
      const lifetimeKwh = isMultiCombined
        ? Number(combinedSummary.hardwareTotalKwh ?? combinedSummary.yieldLifetime ?? raw.todayEnergy?.lifetimeKwh ?? 0)
        : Number(raw.todayEnergy?.lifetimeKwh ?? 0);

      const liveKwResolved = isMultiCombined
        ? Number(combinedSummary.liveSolarPower ?? raw.liveDial?.currentPowerKw ?? 0)
        : Number(raw.liveDial?.currentPowerKw ?? 0);
      const sunriseMin = parseMinutesFrom12h(sunriseLabel, 384);
      const sunsetMin = parseMinutesFrom12h(sunsetLabel, 1040);
      const v1AtmosphereMode = resolveAtmosphereMode({
        isNight,
        condition: condText,
        minuteOfDay: ist.minuteOfDay,
        sunriseMin,
        sunsetMin,
        weatherCode: wxCurrent?.weatherCode ?? null,
        usAqi: wxCurrent?.usAqi ?? wxToday?.usAqi ?? null,
        cloudCover: wxCurrent?.cloudCover ?? null,
        liveKw: liveKwResolved,
      });

      const futureHorizon = Array.isArray(intelReport?.extendedForecast)
        ? intelReport.extendedForecast
            .filter((f: any) => !f?.ymd || f.ymd > ist.ymd)
            .slice(0, 3)
            .map((f: any) => ({
              ymd: f.ymd || "",
              date: f.shortLabel || f.ymd || "",
              expectedKwh: parseFloat((Number(f.asIsExpectedKwh) || 0).toFixed(1)),
              condition: f.condition || "Clear Sky",
              conditionType: f.conditionType || "sunny",
              rainProbPct: Math.round(Number(f.rainProbPct ?? 0)),
              rainMm: parseFloat((Number(f.rainMm ?? 0)).toFixed(1)),
              tempMin: f.tempMin != null ? Math.round(f.tempMin) : null,
              tempMax: f.tempMax != null ? Math.round(f.tempMax) : null,
            }))
        : Array.isArray(raw.forecast?.threeDayHorizon)
        ? raw.forecast.threeDayHorizon
        : [];

      const soilingLossPct = Number(intelReport?.soiling?.surfaceLossPct ?? raw.panelHygiene?.powerLossPct ?? 4);
      const isMidDayOffline =
        !isNight &&
        ist.minuteOfDay > sunriseMin + 35 &&
        ist.minuteOfDay < sunsetMin - 30 &&
        !raw.systemStatus?.isGenerating &&
        liveKwResolved <= 0.02;

      const adapted: OverviewPayload = {
        errno: 0,
        context,
        isCombined: isMultiCombined,
        plantCount: isMultiCombined ? combinedPlants.length : 1,
        fleetPlantCount: combinedPlants.length || 1,
        accountsCount: 1,
        onlineCount: isNight ? 0 : isMultiCombined ? combinedPlants.length : raw.systemStatus?.isGenerating ? 1 : 0,
        alertBanner: isMidDayOffline
          ? {
              type: "offline",
              code: 0,
              headline: "Inverter Offline",
              detail: "Daylight expected, but live telemetry packets are currently paused.",
              timeLabel: raw.meta.lastUpdateDate || "Offline",
            }
          : null,
        meta: {
          serverTime: raw.meta.serverTime || new Date().toISOString(),
          syncedAtIso: raw.meta.serverTime || new Date().toISOString(),
          stationId: raw.meta.stationId || "",
          plantName: isMultiCombined
            ? `Combined Fleet (${combinedPlants.length})`
            : setRes?.data?.settings?.plantDisplayName || raw.meta.plantName || "Solar Station",
          primaryUsername: combinedPlants[0]?.ownerUsername || "",
          capacityKwp: isMultiCombined
            ? Number(combinedSummary.totalCapacity || raw.meta.capacityKwp || 3.27)
            : Number(setRes?.data?.settings?.dcCapacityKwp || raw.meta.capacityKwp || 3.27),
          dataState: raw.systemStatus?.isGenerating
            ? "LIVE"
            : isNight
            ? raw.meta.isStale
              ? "CACHED"
              : "LIVE"
            : liveKwResolved <= 0.02
            ? "ESTIMATED"
            : "LIVE",
          isStale: !!raw.meta.isStale,
          location: setRes?.data?.settings?.plantLocation?.name || raw.meta.location || "",
          lastUpdateDate: raw.meta.lastUpdateDate || "Synced",
          sunriseLabel,
          sunsetLabel,
          atmosphereMode: v1AtmosphereMode,
        },
        systemStatus: {
          state: raw.systemStatus?.state || "LIVE",
          stateLabel: raw.systemStatus?.stateLabel || "Generating Solar Power",
          isGenerating: !!raw.systemStatus?.isGenerating,
          isNight,
        },
        liveDial: {
          currentPowerKw:
            !isNight && liveKwResolved <= 0.02 && Number(raw.liveDial?.expectedPowerNowKw ?? 0) > 0.01
              ? Number(raw.liveDial?.expectedPowerNowKw)
              : liveKwResolved,
          peakTodayKw: Number(raw.liveDial?.peakTodayKw ?? 0),
          peakTodayTime: raw.liveDial?.peakTodayTime || "--",
          expectedPowerNowKw: Number(raw.liveDial?.expectedPowerNowKw ?? 0),
          performanceRatioPct: Number(raw.liveDial?.performanceRatioPct ?? 0),
        },
        energy: {
          todayKwh,
          yesterdayKwh: Number(raw.todayEnergy?.yesterdayKwh ?? 0),
          monthKwh,
          lifetimeKwh,
          todaySavingsInr: Math.round(todayKwh * tariff),
          monthSavingsInr: Math.round(monthKwh * tariff),
          lifetimeSavingsInr: Math.round(lifetimeKwh * tariff),
          co2PreventedKg: parseFloat((lifetimeKwh * 0.85).toFixed(1)),
          tariffPerKwh: tariff,
        },
        heavyLoadWindow: {
          active: !isNight && ist.minuteOfDay >= startMin && ist.minuteOfDay <= endMin,
          upcoming: !isNight && ist.minuteOfDay < startMin,
          startLabel,
          endLabel,
          appliancesText: "Water pump, washing machine, EV charger & AC run best on solar.",
        },
        panelHygiene: {
          cleanlinessScorePct: Number(raw.panelHygiene?.cleanlinessScorePct ?? 94),
          powerLossPct: soilingLossPct,
          weeklyLossInr: Number(intelReport?.soiling?.recoverableInrPerWeek ?? raw.panelHygiene?.weeklySavingsPotentialInr ?? 0),
          daysSinceClean: intelReport?.soiling?.lastClean?.daysAgo ?? null,
          lastCleanLabel: intelReport?.soiling?.lastClean?.shortLabel || "Auto weather check",
          actionState: intelReport?.soiling?.actionState || "CLEAN",
          actionHeadline: raw.panelHygiene?.actionAdvice || raw.panelHygiene?.actionHeadline || "Panels clean.",
          needsWash: !!raw.panelHygiene?.needsWash,
          rainHold: intelReport?.soiling?.incomingRainHold
            ? {
                ymd: intelReport.soiling.incomingRainHold.ymd || "",
                shortLabel: intelReport.soiling.incomingRainHold.shortLabel || "Soon",
                rainMm: Number(intelReport.soiling.incomingRainHold.rainMm ?? 0),
                probPct: Math.round(Number(intelReport.soiling.incomingRainHold.probPct ?? 0)),
              }
            : null,
        },
        forecast: {
          tomorrowExpectedKwh: Number(raw.forecast?.tomorrowExpectedKwh ?? 0),
          tomorrowCondition: condText,
          threeDayHorizon: futureHorizon,
        },
        weather: wxCurrent
          ? {
              tempC: wxCurrent.temperature ?? null,
              condition: wxToday?.condition || (isNight ? "Clear Night" : condText),
              conditionType: v1AtmosphereMode,
              weatherCode: wxCurrent.weatherCode ?? null,
              usAqi: wxCurrent.usAqi ?? wxToday?.usAqi ?? null,
              humidityPct: wxCurrent.humidity ?? null,
              windKmh: wxCurrent.windSpeed ?? null,
              sunStrengthWm2: Math.round(
                Number(wxCurrent.globalTiltedIrradiance ?? wxCurrent.shortwaveRadiation ?? 0)
              ),
              cloudCoverPct: wxCurrent.cloudCover ?? null,
            }
          : null,
        plantsBreakdown: combinedPlants.map((p) => ({
          stationId: p.stationID || "",
          plantName: String(p.plantName || "Solar Station").trim(),
          username: p.ownerUsername || "",
          capacityKwp: Number(p.capacity || 3.0),
          liveKw: Number(p.liveSolarPower || 0),
          todayKwh: Number(p.yieldToday || 0),
          monthKwh: Number(p.hardwareMonthKwh ?? p.monthYield ?? 0),
          lifetimeKwh: Number(p.hardwareTotalKwh ?? p.lifetimeYield ?? 0),
          isOnline: !isNight,
          lastUpdateDate: p.lastUpdateDate || "Synced",
        })),
      };

      await this.writeSwrCache(`overview_${context}`, adapted);
      return adapted;
    } catch {
      return null;
    }
    });
  }

  async getHistory(
    context = "combined",
    opts: { mode?: "day" | "week" | "month" | "year"; date?: string; ym?: string; year?: number } = {}
  ): Promise<HistoryPayload | null> {
    const modeKey = opts.mode || "day";
    const coalesceKey = `hist:${this.getOrigin()}:${context}:${modeKey}:${opts.date || ""}:${opts.ym || ""}:${opts.year || ""}`;
    return this.coalesce(coalesceKey, async () => {
    try {
      const mode = opts.mode || "day";
      const ist = getIstParts();
      const selectedYmd = opts.date || ist.ymd;
      const selectedYm = opts.ym || selectedYmd.slice(0, 7);
      const selectedYear = opts.year || parseInt(selectedYm.slice(0, 4), 10) || ist.year;

      if (this.getProtocol() !== "v1") {
        const params = new URLSearchParams({ context, mode });
        if (opts.date) params.set("date", opts.date);
        if (opts.ym) params.set("ym", opts.ym);
        if (opts.year) params.set("year", String(opts.year));

        const res = await this.fetchOrigin(`/api/app/v2/history?${params.toString()}`, {
          headers: this.getHeaders(),
        });
        const parsed = await this.parseJsonSafe<HistoryPayload>(res);
        if (parsed.ok && res.ok && parsed.data) {
          this.setProtocol("v2");
          const subKey =
            mode === "day" || mode === "week"
              ? selectedYmd
              : mode === "month"
              ? selectedYm
              : String(selectedYear);
          const cacheKey = `history_${context}_${mode}_${subKey}`;
          const lastWeekYmd =
            mode === "week"
              ? parsed.data.past7Days?.[parsed.data.past7Days.length - 1]?.ymd
              : selectedYmd;
          if (mode !== "week" || !lastWeekYmd || lastWeekYmd === selectedYmd) {
            await this.writeSwrCache(cacheKey, parsed.data);
          }
          return parsed.data;
        }
        if (!this.isLegacyV1ServerResponse(res, parsed)) return null;
        this.setProtocol("v1");
      }

      // v1 Compatibility Mode -> builds true 5-minute curves & trailing 7-day / month / year charts
      const savedUser = await this.getSavedUser();
      const stationId =
        context && context !== "combined"
          ? context
          : savedUser?.stationId || "";
      const [yDt, mDt, dDt] = selectedYmd.split("-").map((n) => parseInt(n, 10));
      const prevDt = new Date(Date.UTC(yDt, mDt - 1, dDt - 1, 12, 0, 0));
      const prevDayYmd = `${prevDt.getUTCFullYear()}-${String(prevDt.getUTCMonth() + 1).padStart(2, "0")}-${String(
        prevDt.getUTCDate()
      ).padStart(2, "0")}`;

      const [intelRes, ovRes, rawRes, prevRawRes, histReportRes] = await Promise.all([
        this.fetchOrigin(`/api/solar-intelligence`, { headers: this.getHeaders() })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        this.fetchOrigin(`/api/app/v1/overview${stationId ? `?stationId=${encodeURIComponent(stationId)}` : ""}`, {
          headers: this.getHeaders(),
        })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        mode === "day" && stationId
          ? this.fetchOrigin(`/api/plant/raw`, {
              method: "POST",
              headers: this.getHeaders(),
              body: JSON.stringify({
                stationID: stationId,
                timespan: "day",
                beginDate: selectedYmd,
                variables: ["generationPower", "pvPower"],
              }),
            })
              .then((r) => this.parseJsonSafe(r))
              .catch(() => null)
          : Promise.resolve(null),
        mode === "day" && stationId
          ? this.fetchOrigin(`/api/plant/raw`, {
              method: "POST",
              headers: this.getHeaders(),
              body: JSON.stringify({
                stationID: stationId,
                timespan: "day",
                beginDate: prevDayYmd,
                variables: ["generationPower"],
              }),
            })
              .then((r) => this.parseJsonSafe(r))
              .catch(() => null)
          : Promise.resolve(null),
        (mode === "month" || mode === "year") && stationId
          ? this.fetchOrigin(`/api/plant/history`, {
              method: "POST",
              headers: this.getHeaders(),
              body: JSON.stringify({
                stationID: stationId,
                reportType: mode === "year" ? "year" : "month",
                queryDate:
                  mode === "year"
                    ? { year: selectedYear }
                    : {
                        year: parseInt(selectedYm.slice(0, 4), 10) || ist.year,
                        month: parseInt(selectedYm.slice(5, 7), 10) || ist.month,
                      },
                variables: ["generation"],
              }),
            })
              .then((r) => this.parseJsonSafe(r))
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const intel = intelRes?.data?.report;
      const daily: any[] = Array.isArray(intel?.dailyLedger)
        ? intel.dailyLedger
        : Array.isArray(intel?.daily)
        ? intel.daily
        : [];
      const dayMatch = daily.find((d) => d.ymd === selectedYmd) || daily[daily.length - 1] || null;
      const prevMatch = daily.find((d) => d.ymd === prevDayYmd) || null;

      let effectiveRawRes = rawRes;
      const resolvedSid = stationId || intelRes?.data?.stationId || ovRes?.data?.meta?.stationId || "";
      if (!effectiveRawRes && mode === "day" && resolvedSid) {
        effectiveRawRes = await this.fetchOrigin(`/api/plant/raw`, {
          method: "POST",
          headers: this.getHeaders(),
          body: JSON.stringify({
            stationID: resolvedSid,
            timespan: "day",
            beginDate: selectedYmd,
            variables: ["generationPower", "pvPower"],
          }),
        })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null);
      }

      const rawArr = Array.isArray(effectiveRawRes?.data?.result) ? effectiveRawRes.data.result : [];
      const genSeries = rawArr.find((v: any) => v.variable === "generationPower")?.data || [];
      const dcSeries = rawArr.find((v: any) => v.variable === "pvPower")?.data || [];
      const prevRawArr = Array.isArray(prevRawRes?.data?.result) ? prevRawRes.data.result : [];
      const prevSeries = prevRawArr.find((v: any) => v.variable === "generationPower")?.data || [];

      const actualMap = new Map<number, number>();
      const dcMap = new Map<number, number>();
      const prevMap = new Map<number, number>();
      let peakKw = 0;
      let peakTime = "--";
      let hasDcCurve = false;
      let hasPrevDayCurve = false;
      const sampleMinutes: number[] = [];

      for (const pt of genSeries) {
        const m = String(pt?.time || "").match(/(\d{2}):(\d{2})/);
        if (!m) continue;
        const minute = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
        const bucket = Math.round(minute / 5) * 5;
        const val = Math.max(0, parseFloat(pt.value) || 0);
        actualMap.set(bucket, val);
        sampleMinutes.push(bucket);
        if (val > peakKw) {
          peakKw = val;
          peakTime = formatTime12hFromIso(`${m[1]}:${m[2]}`, "--");
        }
      }
      for (const pt of dcSeries) {
        const m = String(pt?.time || "").match(/(\d{2}):(\d{2})/);
        if (!m) continue;
        const bucket = Math.round((parseInt(m[1], 10) * 60 + parseInt(m[2], 10)) / 5) * 5;
        const val = Math.max(0, parseFloat(pt.value) || 0);
        dcMap.set(bucket, val);
        if (val > 0.01) hasDcCurve = true;
      }
      for (const pt of prevSeries) {
        const m = String(pt?.time || "").match(/(\d{2}):(\d{2})/);
        if (!m) continue;
        const bucket = Math.round((parseInt(m[1], 10) * 60 + parseInt(m[2], 10)) / 5) * 5;
        const val = Math.max(0, parseFloat(pt.value) || 0);
        prevMap.set(bucket, val);
        if (val > 0.01) hasPrevDayCurve = true;
      }

      const sortedSamples = Array.from(new Set(sampleMinutes)).sort((a, b) => a - b);
      const dayGaps: Array<{ startMin: number; endMin: number; durationMin: number }> = [];
      for (let i = 1; i < sortedSamples.length; i++) {
        const diff = sortedSamples[i] - sortedSamples[i - 1];
        if (diff > 16 && sortedSamples[i] > 390 && sortedSamples[i - 1] < 1050) {
          dayGaps.push({ startMin: sortedSamples[i - 1], endMin: sortedSamples[i], durationMin: diff });
        }
      }

      const expectedDailyKwh = Number(dayMatch?.modeledAfterSoilingKwh ?? dayMatch?.weatherCleanKwh ?? 12.0);
      const startMin = 355;
      const endMin = 1090;
      const spanMin = endMin - startMin;
      const areaUnits = (spanMin / 60) * 0.5;
      const peakExpectedKw = Math.max(0.5, expectedDailyKwh / areaUnits);

      const hourlyCurve: HistoryCurvePoint[] = [];
      for (let m = startMin; m <= endMin; m += 5) {
        const phase = ((m - startMin) / spanMin) * Math.PI;
        const expKw = parseFloat((peakExpectedKw * Math.sin(phase)).toFixed(2));
        const hh = String(Math.floor(m / 60)).padStart(2, "0");
        const mm = String(m % 60).padStart(2, "0");
        const isFutureToday = selectedYmd === ist.ymd && m > ist.minuteOfDay + 5;
        const actVal = isFutureToday ? null : actualMap.has(m) ? actualMap.get(m)! : null;
        const dcVal = isFutureToday ? null : dcMap.has(m) ? dcMap.get(m)! : null;
        const prevVal = prevMap.has(m) ? prevMap.get(m)! : null;
        hourlyCurve.push({
          minute: m,
          time: `${hh}:${mm}`,
          actualKw: actVal !== null ? parseFloat(actVal.toFixed(2)) : null,
          dcKw: dcVal !== null ? parseFloat(dcVal.toFixed(2)) : null,
          prevDayKw: prevVal !== null ? parseFloat(prevVal.toFixed(2)) : null,
          expectedKw: expKw,
        });
      }

      const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const weekEndYmd = selectedYmd;
      const [wy, wm, wd] = weekEndYmd.split("-").map((n) => parseInt(n, 10));
      const weekStartDt = new Date(Date.UTC(wy, wm - 1, wd - 6, 12, 0, 0));
      const weekStartYmd = `${weekStartDt.getUTCFullYear()}-${String(weekStartDt.getUTCMonth() + 1).padStart(
        2,
        "0"
      )}-${String(weekStartDt.getUTCDate()).padStart(2, "0")}`;
      const filteredWeek = daily.filter((d) => d.ymd >= weekStartYmd && d.ymd <= weekEndYmd);
      const last7 = filteredWeek.length > 0 ? filteredWeek.slice(-7) : daily.slice(-7);
      const todayEnergy = ovRes?.data?.todayEnergy;
      const past7Days = last7.map((d) => {
        const dt = new Date(`${d.ymd}T12:00:00Z`);
        const isToday = d.ymd === ist.ymd;
        return {
          ymd: d.ymd,
          day: isToday ? "Today" : dayNames[dt.getUTCDay()],
          date: d.shortLabel || d.ymd.slice(5),
          kwh: parseFloat((isToday && todayEnergy?.todayKwh != null ? Number(todayEnergy.todayKwh) : Number(d.realKwh || 0)).toFixed(1)),
        };
      });

      const reportGen = Array.isArray(histReportRes?.data?.result)
        ? histReportRes.data.result.find((v: any) => v.variable === "generation")?.data || []
        : [];
      const monthDays =
        mode === "month"
          ? reportGen.map((d: any) => ({
              day: Number(d.index),
              ymd: `${selectedYm}-${String(d.index).padStart(2, "0")}`,
              label: String(d.index),
              kwh: parseFloat((Number(d.value) || 0).toFixed(1)),
            }))
          : [];
      const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const yearMonths =
        mode === "year"
          ? monthNames.map((label, idx) => {
              const rec = reportGen.find((m: any) => Number(m.index) === idx + 1);
              return { month: idx + 1, label, kwh: parseFloat((Number(rec?.value) || 0).toFixed(1)) };
            })
          : [];

      const actualDayKwh = Number(dayMatch?.realKwh ?? (selectedYmd === ist.ymd ? todayEnergy?.todayKwh : 0) ?? 0);
      const matchPct =
        expectedDailyKwh > 0 && actualDayKwh > 0
          ? Math.round((actualDayKwh / expectedDailyKwh) * 100)
          : null;

      const filterLedger = daily.filter((d: any) => {
        if (mode === "day") return d.ymd === selectedYmd;
        if (mode === "week") return last7.some((w) => w.ymd === d.ymd);
        if (mode === "month") return String(d.ymd || "").startsWith(selectedYm);
        return String(d.ymd || "").startsWith(String(selectedYear));
      });
      let wLoss = 0;
      let dLoss = 0;
      let oLoss = 0;
      let optDays = 0;
      let cldDays = 0;
      let fogDays = 0;
      for (const d of filterLedger) {
        const ideal = Number(d.idealClearSkyKwh) || 0;
        const wClean = Number(d.weatherCleanKwh ?? d.modeledAfterSoilingKwh ?? ideal) || 0;
        const model = Number(d.modeledAfterSoilingKwh) || 0;
        const real = Number(d.realKwh) || 0;
        wLoss += Math.max(0, ideal - wClean);
        dLoss += Math.max(0, wClean - model);
        if (!d.isConfirmed || d.dipCategory === "OUTAGE_GAP" || d.dipCategory === "PENDING_SYNC" || d.dipCategory === "WIFI_OUTAGE_UNLOGGED") {
          oLoss += Math.max(0, model - real);
        } else if (d.dipCategory === "CLOUD_RAIN") cldDays += 1;
        else if (d.dipCategory === "FOG_HAZE" || d.dipCategory === "SOILING_DRIFT") fogDays += 1;
        else if (d.dipCategory === "OPTIMAL") optDays += 1;
      }

      const payload: HistoryPayload = {
        errno: 0,
        context,
        isCombined: false,
        mode,
        selectedYmd,
        selectedYm,
        selectedYear,
        todayKwh: Number(todayEnergy?.todayKwh ?? 0),
        yesterdayKwh: Number(todayEnergy?.yesterdayKwh ?? 0),
        monthKwh: Number(todayEnergy?.monthKwh ?? 0),
        lifetimeKwh: Number(todayEnergy?.lifetimeKwh ?? 0),
        daySummary: {
          actualKwh: parseFloat(actualDayKwh.toFixed(1)),
          expectedKwh: parseFloat(expectedDailyKwh.toFixed(1)),
          matchPct,
          peakKw: parseFloat(peakKw.toFixed(2)),
          peakTime,
          sunriseLabel: formatTime12hFromIso(dayMatch?.sunrise, "6:35 AM"),
          sunsetLabel: formatTime12hFromIso(dayMatch?.sunset, "5:16 PM"),
          prevDayYmd,
          prevDayKwh: parseFloat((Number(prevMatch?.realKwh ?? todayEnergy?.yesterdayKwh) || 0).toFixed(1)),
          hasDcCurve,
          hasPrevDayCurve,
          dayGaps,
        },
        attribution: {
          daysCount: filterLedger.length,
          weatherLossKwh: parseFloat(wLoss.toFixed(1)),
          dustFogLossKwh: parseFloat(dLoss.toFixed(1)),
          outageLossKwh: parseFloat(oLoss.toFixed(1)),
          cloudRainDays: cldDays,
          fogHazeDays: fogDays,
          optimalDays: optDays,
          capturePct: matchPct,
        },
        hourlyCurve,
        past7Days,
        monthDays,
        yearMonths,
        plants: savedUser?.plants?.map((p) => ({ stationId: p.stationId, plantName: p.plantName })) || [],
      };

      const subKey =
        mode === "day" || mode === "week"
          ? selectedYmd
          : mode === "month"
          ? selectedYm
          : String(selectedYear);
      const cacheKey = `history_${context}_${mode}_${subKey}`;
      await this.writeSwrCache(cacheKey, payload);
      return payload;
    } catch {
      return null;
    }
    });
  }

  async getHealth(stationId?: string, context = ""): Promise<HealthPayload | null> {
    const cacheTag = context === "combined" ? "combined" : stationId || "primary";
    return this.coalesce(`hlth:${this.getOrigin()}:${cacheTag}`, async () => {
    try {
      const params: string[] = [];
      if (stationId) params.push(`stationId=${encodeURIComponent(stationId)}`);
      if (context) params.push(`context=${encodeURIComponent(context)}`);
      const q = params.length > 0 ? `?${params.join("&")}` : "";
      if (this.getProtocol() !== "v1") {
        const res = await this.fetchOrigin(`/api/app/v2/health${q}`, { headers: this.getHeaders() });
        const parsed = await this.parseJsonSafe<HealthPayload>(res);
        if (parsed.ok && res.ok && parsed.data) {
          this.setProtocol("v2");
          await this.writeSwrCache(`health_${cacheTag}`, parsed.data);
          return parsed.data;
        }
        if (!this.isLegacyV1ServerResponse(res, parsed)) return null;
        this.setProtocol("v1");
      }

      const savedUser = await this.getSavedUser();
      const targetSid = stationId || savedUser?.stationId || "";
      const [hRes, devRes, alarmRes, intelRes, ovRes] = await Promise.all([
        this.fetchOrigin(`/api/app/v1/health${q}`, { headers: this.getHeaders() })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        this.fetchOrigin(`/api/device/real-all${targetSid ? `?stationID=${encodeURIComponent(targetSid)}` : ""}`, {
          headers: this.getHeaders(),
        })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        this.fetchOrigin(`/api/plant/alarms${targetSid ? `?stationID=${encodeURIComponent(targetSid)}` : ""}`, {
          headers: this.getHeaders(),
        })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        this.fetchOrigin(`/api/solar-intelligence`, { headers: this.getHeaders() })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        this.fetchOrigin(`/api/app/v1/overview${targetSid ? `?stationId=${encodeURIComponent(targetSid)}` : ""}`, {
          headers: this.getHeaders(),
        })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
      ]);

      const h = hRes?.data;
      if (!h?.inverter) return null;

      const modbus = devRes?.data?.result || {};
      const alarmList: any[] = Array.isArray(alarmRes?.data?.result?.data) ? alarmRes.data.result.data : [];
      const daily: any[] = Array.isArray(intelRes?.data?.report?.dailyLedger)
        ? intelRes.data.report.dailyLedger
        : Array.isArray(intelRes?.data?.report?.daily)
        ? intelRes.data.report.daily
        : [];
      const te = ovRes?.data?.todayEnergy;

      const mpptList = Array.isArray(h.mppt) ? [...h.mppt] : [];
      if (modbus?.dc?.pv2 && !modbus.dc.pv2.isUnwired && !mpptList.some((m: any) => m.string === "PV2")) {
        mpptList.push({
          string: "PV2",
          voltageV: Number(modbus.dc.pv2.volt ?? 0),
          currentA: Number(modbus.dc.pv2.current ?? 0),
          powerW: Math.round((Number(modbus.dc.pv2.powerKw) || 0) * 1000),
        });
      }

      const payload: HealthPayload = {
        errno: 0,
        fleetSummary: {
          totalInverters: savedUser?.plants?.length || 1,
          onlineCount: h.inverter.status === "Normal Generating" ? 1 : 0,
          statusLabel: h.inverter.status || "Standby",
        },
        plantsList: (savedUser?.plants || []).map((p) => ({
          stationId: p.stationId,
          plantName: p.plantName,
          username: p.username || savedUser?.username || "",
          capacityKwp: p.capacityKwp,
          isOnline: h.inverter.status === "Normal Generating",
        })),
        selectedStationId: targetSid,
        inverter: {
          model: h.inverter.model || "Waaree Inverter",
          deviceSN: modbus.deviceSN || "",
          status: h.inverter.status || "Standby",
          efficiencyPct: h.inverter.efficiencyPct ?? modbus?.efficiency?.etaPct ?? null,
          temperatureC: h.inverter.temperatureC ?? modbus?.temperatures?.invTemp ?? null,
          lastPacketLabel: ovRes?.data?.meta?.lastUpdateDate || "Live",
        },
        mppt: mpptList,
        grid: h.grid
          ? {
              ...h.grid,
              currentA: modbus?.grid?.r?.current ?? null,
              powerKw: modbus?.grid?.totalAcKw ?? modbus?.grid?.r?.powerKw ?? null,
              phaseCount: modbus?.grid?.phaseCount ?? 1,
            }
          : null,
        thermalSafety: {
          ambientTempC: modbus?.temperatures?.ambientTemp ?? null,
          boostTempC: modbus?.temperatures?.boostTemp ?? null,
          conversionLossWatts: modbus?.efficiency?.conversionLossWatts ?? null,
          isoResistanceMohm: modbus?.safety?.isoResistance ?? null,
          isoStatus: modbus?.safety?.isoResistance != null ? "Protected" : "Monitoring",
        },
        registerSync: te
          ? {
              hardwareMonthKwh: te.monthKwh ?? null,
              hardwareTotalKwh: te.lifetimeKwh ?? null,
              cloudBaseMonthKwh: te.monthCloudBaseKwh ?? null,
              recoveredGapKwh:
                te.monthKwh != null && te.monthCloudBaseKwh != null
                  ? parseFloat(Math.max(0, te.monthKwh - te.monthCloudBaseKwh).toFixed(1))
                  : 0,
              lastUploadLabel: ovRes?.data?.meta?.lastUpdateDate || "Synced",
            }
          : null,
        alarms: alarmList.slice(0, 10).map((a) => ({
          code: Number(a.alarmCode || a.code || 0),
          content: String(a.alarmContent || a.content || "Inverter notice"),
          time: String(a.alarmTime || a.time || ""),
          isGridDrop: Number(a.alarmCode) === 3009,
          isRecent: true,
        })),
        sync14Days: daily.slice(-14).map((d) => ({
          ymd: d.ymd,
          shortLabel: d.shortLabel || d.ymd.slice(5),
          kwh: parseFloat((Number(d.realKwh) || 0).toFixed(1)),
          status: d.eepromConfirmedPreKwh > 0 || d.unloggedEstimatedKwh > 0 ? "recovered" : d.realKwh > 0 ? "complete" : "offline",
        })),
      };

      await this.writeSwrCache(`health_${stationId || "primary"}`, payload);
      return payload;
    } catch {
      return null;
    }
    });
  }

  async getSavings(context = "combined"): Promise<SavingsPayload | null> {
    return this.coalesce(`sav:${this.getOrigin()}:${context}`, async () => {
    try {
      if (this.getProtocol() !== "v1") {
        const res = await this.fetchOrigin(`/api/app/v2/savings?context=${encodeURIComponent(context)}`, {
          headers: this.getHeaders(),
        });
        const parsed = await this.parseJsonSafe<SavingsPayload>(res);
        if (parsed.ok && res.ok && parsed.data) {
          this.setProtocol("v2");
          const ov =
            this.readMemCache<OverviewPayload>(`overview_${context}`) ||
            (await this.readSwrCache<OverviewPayload>(`overview_${context}`));
          if (ov?.energy) {
            const tr = Number(parsed.data.tariffPerKwh || ov.energy.tariffPerKwh) || 7.35;
            const mInr = Math.round((Number(ov.energy.monthKwh) || 0) * tr);
            const lInr = Math.round((Number(ov.energy.lifetimeKwh) || 0) * tr);
            parsed.data.savings.todayInr = Math.round((Number(ov.energy.todayKwh) || 0) * tr);
            if (ov.energy.monthKwh > 0) parsed.data.savings.monthInr = mInr;
            if (ov.energy.lifetimeKwh > 0) {
              parsed.data.savings.lifetimeInr = lInr;
              if (parsed.data.payback) {
                const netInv = Math.max(1000, Number(parsed.data.payback.netInvestmentInr) || 185000);
                parsed.data.payback.recoveredInr = lInr;
                parsed.data.payback.remainingInr = Math.max(0, netInv - lInr);
                parsed.data.payback.recoveredPct = parseFloat(
                  Math.min(100, (lInr / netInv) * 100).toFixed(1)
                );
              }
            }
          }
          parsed.data.currency = "INR";
          await this.writeSwrCache(`savings_${context}`, parsed.data);
          return parsed.data;
        }
        if (!this.isLegacyV1ServerResponse(res, parsed)) return null;
        this.setProtocol("v1");
      }

      const q = context && context !== "combined" ? `?stationId=${encodeURIComponent(context)}` : "";
      const [savRes, setRes, intelRes] = await Promise.all([
        this.fetchOrigin(`/api/app/v1/savings${q}`, { headers: this.getHeaders() }).then((r) =>
          this.parseJsonSafe(r)
        ),
        this.fetchOrigin(`/api/settings`, { headers: this.getHeaders() })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
        this.fetchOrigin(`/api/solar-intelligence${q}`, { headers: this.getHeaders() })
          .then((r) => this.parseJsonSafe(r))
          .catch(() => null),
      ]);

      const raw = savRes?.data;
      if (!raw?.savings) return null;
      const s = setRes?.data?.settings || {};
      const systemCost = Number(s.systemCost) || 185000;
      const subsidy = Number(s.govtSubsidyInr) || 0;
      const netInv = Math.max(0, systemCost - subsidy);
      const ov =
        this.readMemCache<OverviewPayload>(`overview_${context}`) ||
        (await this.readSwrCache<OverviewPayload>(`overview_${context}`));
      const rawLifetimeInr = Number(raw.savings.lifetimeInr) || 0;
      const rawMonthInr = Number(raw.savings.monthInr) || 0;
      const tariff = Number(s.tariffPerKwh ?? raw.tariffPerKwh) || 7.35;
      const lifetimeInr =
        ov?.energy?.lifetimeKwh && ov.energy.lifetimeKwh > 0
          ? Math.round(ov.energy.lifetimeKwh * tariff)
          : rawLifetimeInr;
      const monthInr =
        ov?.energy?.monthKwh && ov.energy.monthKwh > 0
          ? Math.round(ov.energy.monthKwh * tariff)
          : rawMonthInr;
      const todayInr =
        ov?.energy?.todayKwh != null
          ? Math.round(ov.energy.todayKwh * tariff)
          : Number(raw.savings.todayInr) || 0;
      const remainingInr = Math.max(0, netInv - lifetimeInr);
      const recoveredPct = netInv > 0 ? parseFloat(Math.min(100, (lifetimeInr / netInv) * 100).toFixed(1)) : 0;
      const annual = Number(raw.savings.projectedAnnualInr) || 1;

      const ist = getIstParts();
      const billingDay = Number(s.billingCycleDay) || 1;
      const cycleStartYmd = `${ist.ym}-${String(billingDay).padStart(2, "0")}`;
      const cycleEndYmd = `${ist.ym}-28`;

      const ledger: any[] = Array.isArray(intelRes?.data?.report?.dailyLedger) ? intelRes.data.report.dailyLedger : [];
      let pnlWeather = 0;
      let pnlDust = 0;
      let pnlEarned = 0;
      let pnlIdeal = 0;
      let pnlDays = 0;
      for (const d of ledger) {
        if (!String(d.ymd || "").startsWith(ist.ym) || d.ymd > ist.ymd) continue;
        pnlDays += 1;
        const ideal = Number(d.idealClearSkyKwh) || 0;
        const wClean = Number(d.weatherCleanKwh ?? d.modeledAfterSoilingKwh ?? ideal) || 0;
        const model = Number(d.modeledAfterSoilingKwh) || 0;
        pnlIdeal += ideal;
        if (d.isConfirmed) pnlEarned += Number(d.realKwh) || 0;
        pnlWeather += Math.max(0, ideal - wClean);
        pnlDust += Math.max(0, wClean - model);
      }

      const payload: SavingsPayload = {
        errno: 0,
        context,
        isCombined: false,
        tariffPerKwh: tariff,
        currency: "INR",
        savings: {
          todayInr,
          monthInr,
          lifetimeInr,
          projectedAnnualInr: Number(raw.savings.projectedAnnualInr) || Math.round((ov?.energy?.monthKwh || monthInr / tariff) * 12 * tariff),
        },
        monthlyPnl: {
          daysCount: pnlDays,
          idealPotentialInr: Math.round(pnlIdeal * tariff),
          earnedInr: Math.round(pnlEarned * tariff) || monthInr,
          weatherLossInr: Math.round(pnlWeather * tariff),
          dustLossInr: Math.round(pnlDust * tariff),
          pendingSyncInr: 0,
        },
        payback: {
          systemCost,
          govtSubsidyInr: subsidy,
          netInvestmentInr: netInv,
          recoveredInr: lifetimeInr,
          recoveredPct,
          remainingInr,
          estimatedYears: annual > 0 ? parseFloat((remainingInr / annual).toFixed(1)) : null,
        },
        discomCycle: {
          billingCycleDay: billingDay,
          cycleStartYmd,
          cycleEndYmd,
          cycleKwh: parseFloat((monthInr / tariff).toFixed(1)),
          cycleSavingsInr: monthInr,
        },
        environmental: raw.environmental || { co2AvoidedKg: 0, treesEquivalent: 0, coalSavedKg: 0 },
      };

      await this.writeSwrCache(`savings_${context}`, payload);
      return payload;
    } catch {
      return null;
    }
    });
  }

  async getSettings(stationId?: string): Promise<AppSettingsPayload | null> {
    const scopeKey = stationId && stationId !== "combined" ? stationId : "global";
    return this.coalesce(`settings:${this.getOrigin()}:${scopeKey}`, async () => {
    try {
      const qs =
        stationId && stationId !== "combined" ? `?stationId=${encodeURIComponent(stationId)}` : "";
      const { parsed } = await this.requestJson(`/settings${qs}`, `/api/settings${qs}`, {
        headers: this.getHeaders(),
      });
      const rawSettings = parsed.ok ? parsed.data?.settings || null : null;
      const effSettings = parsed.ok ? parsed.data?.effectiveSettings || null : null;
      const resolved =
        effSettings && rawSettings
          ? { ...rawSettings, ...effSettings, stations: rawSettings.stations }
          : effSettings || rawSettings;
      if (resolved) {
        await this.writeSwrCache(scopeKey === "global" ? "settings" : `settings_${scopeKey}`, resolved);
      }
      return resolved;
    } catch {
      return null;
    }
    });
  }

  /**
   * Background-warms primary tab modules in gentle 2-request waves so Home renders first,
   * budget phones stay smooth, and Render/Cloudflare rate limits aren't tripped.
   */
  async prefetchAllModules(context = "combined", stationId?: string, extraContexts: string[] = []): Promise<void> {
    await Promise.allSettled([
      this.getHistory(context, { mode: "day" }),
      this.getHistory(context, { mode: "week" }),
    ]);

    await new Promise((r) => setTimeout(r, 260));

    await Promise.allSettled([
      this.getHealth(stationId || (context !== "combined" ? context : undefined)),
      this.getSavings(context),
    ]);

    await new Promise((r) => setTimeout(r, 260));

    await Promise.allSettled([
      this.getSettings(),
      this.getHistory(context, { mode: "month" }),
    ]);

    const firstSibling = Array.from(new Set(extraContexts)).find((ctx) => ctx && ctx !== context);
    if (firstSibling) {
      await new Promise((r) => setTimeout(r, 420));
      await this.getOverview(firstSibling, false).catch(() => {});
    }
  }

  async updateSettings(
    partial: Partial<AppSettingsPayload>,
    stationId?: string
  ): Promise<AppSettingsPayload | null> {
    try {
      const bodyPayload =
        stationId && stationId !== "combined" ? { ...partial, stationId } : partial;
      const { parsed } = await this.requestJson(`/settings`, `/api/settings`, {
        method: "POST",
        headers: this.getHeaders(),
        body: JSON.stringify(bodyPayload),
      });
      const rawUpdated = parsed.ok ? parsed.data?.settings || null : null;
      const effUpdated = parsed.ok ? parsed.data?.effectiveSettings || null : null;
      const resolved =
        stationId && stationId !== "combined" && effUpdated && rawUpdated
          ? { ...rawUpdated, ...effUpdated, stations: rawUpdated.stations }
          : rawUpdated;
      if (resolved) {
        await this.writeSwrCache("settings", rawUpdated || resolved);
        if (stationId && stationId !== "combined") {
          await this.writeSwrCache(`settings_${stationId}`, resolved);
        }
      }
      return resolved;
    } catch {
      return null;
    }
  }

  async lookupLocation(
    query?: string,
    coords?: { lat: number; lon: number }
  ): Promise<{ name: string; lat: number; lon: number } | null> {
    try {
      const qs = coords
        ? `?lat=${encodeURIComponent(String(coords.lat))}&lon=${encodeURIComponent(String(coords.lon))}`
        : query
        ? `?q=${encodeURIComponent(query.trim())}`
        : "";
      const { parsed } = await this.requestJson(`/location/lookup${qs}`, `/api/location/lookup${qs}`, {
        headers: this.getHeaders(),
      });
      const loc = parsed.ok ? parsed.data?.location || null : null;
      if (loc && typeof loc.lat === "number" && typeof loc.lon === "number") {
        return {
          name: String(loc.name || loc.city || "Rooftop Solar"),
          lat: parseFloat(loc.lat.toFixed(6)),
          lon: parseFloat(loc.lon.toFixed(6)),
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  async cleanPanels(
    dateYmd?: string,
    note?: string,
    action: "add" | "remove" = "add",
    stationId?: string
  ): Promise<boolean> {
    try {
      const { parsed } = await this.requestJson(
        `/settings/clean-panels`,
        `/api/settings/clean-panels`,
        {
          method: "POST",
          headers: this.getHeaders(),
          body: JSON.stringify({
            ...(dateYmd ? { dateYmd } : {}),
            ...(note ? { note } : {}),
            ...(stationId ? { stationId } : {}),
            action,
          }),
        }
      );
      if (parsed.ok && parsed.status < 300) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async registerPushToken(payload: {
    expoPushToken: string;
    platform?: string;
    deviceLabel?: string;
    lang?: "en" | "hi";
    enabled?: boolean;
    context?: string;
  }): Promise<boolean> {
    try {
      if (!this.token || !payload.expoPushToken) return false;
      const { parsed } = await this.requestJson(`/notifications/register`, null, {
        method: "POST",
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
      });
      return Boolean(parsed.ok && parsed.data?.errno === 0);
    } catch {
      return false;
    }
  }

  async unregisterPushToken(expoPushToken: string): Promise<boolean> {
    try {
      if (!this.token || !expoPushToken) return false;
      const { parsed } = await this.requestJson(`/notifications/unregister`, null, {
        method: "POST",
        headers: this.getHeaders(),
        body: JSON.stringify({ expoPushToken }),
      });
      return Boolean(parsed.ok && parsed.data?.errno === 0);
    } catch {
      return false;
    }
  }

  async getNotificationHistory(limit = 20): Promise<NotificationHistoryResponse | null> {
    try {
      if (!this.token) return null;
      const { parsed } = await this.requestJson(`/notifications/history?limit=${limit}`, null, {
        headers: this.getHeaders(),
      });
      if (!parsed.ok || parsed.data?.errno !== 0) return null;
      return {
        history: Array.isArray(parsed.data?.history) ? parsed.data.history : [],
        activeIncidents: Array.isArray(parsed.data?.activeIncidents)
          ? parsed.data.activeIncidents
          : [],
        activeDevicesCount: Number(parsed.data?.activeDevicesCount) || 0,
        lastAutoTickIso: parsed.data?.lastAutoTickIso || null,
        lastPushError: parsed.data?.lastPushError || null,
        devices: Array.isArray(parsed.data?.devices) ? parsed.data.devices : [],
      };
    } catch {
      return null;
    }
  }

  async sendServerTestNotification(payload?: {
    expoPushToken?: string;
    platform?: string;
    deviceLabel?: string;
    lang?: "en" | "hi";
    context?: string;
    delaySec?: number;
  }): Promise<TestPushResponse | null> {
    try {
      if (!this.token) return null;
      const { parsed } = await this.requestJson(`/notifications/test`, null, {
        method: "POST",
        headers: this.getHeaders(),
        body: JSON.stringify(payload || {}),
      });
      return parsed.ok ? parsed.data : null;
    } catch {
      return null;
    }
  }

  /**
   * Opens a foreground-only incremental SSE listener on `/api/app/v2/stream` using
   * React Native's native XHR progressive chunks (zero extra native deps).
   */
  subscribeV2Stream(
    context: string,
    handlers: {
      onSnapshot?: (snap: any) => void;
      onSettingsUpdated?: (data: any) => void;
      onDayRollover?: (data: any) => void;
      onIncidentOpened?: (inc: ActiveIncident) => void;
      onIncidentResolved?: (inc: { incidentId?: string; stationId?: string; type?: string }) => void;
      onFleetUpdated?: (data: any) => void;
    }
  ): () => void {
    let closed = false;
    let xhr: XMLHttpRequest | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      if (closed || !this.token || !this.baseUrl || this.baseUrl.endsWith("/api/app/v1")) return;
      const streamUrl = `${this.baseUrl}/stream?context=${encodeURIComponent(context || "combined")}`;
      let cursor = 0;
      let buffer = "";
      let ended = false;

      const req = new XMLHttpRequest();
      xhr = req;
      req.open("GET", streamUrl, true);
      req.setRequestHeader("Authorization", `Bearer ${this.token}`);
      req.setRequestHeader("Accept", "text/event-stream");

      const parseFrames = (chunk: string) => {
        if (!chunk) return;
        buffer += chunk.replace(/\r\n/g, "\n");
        let sepIdx = buffer.indexOf("\n\n");
        while (sepIdx !== -1) {
          const frame = buffer.slice(0, sepIdx);
          buffer = buffer.slice(sepIdx + 2);
          sepIdx = buffer.indexOf("\n\n");
          const trimmed = frame.trim();
          if (!trimmed) continue;
          if (trimmed.startsWith(":")) {
            attempt = 0;
            continue;
          }

          let eventName = "message";
          const dataLines: string[] = [];
          for (const line of frame.split("\n")) {
            if (line.startsWith("event:")) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) continue;
          try {
            const payload = JSON.parse(dataLines.join("\n"));
            attempt = 0;
            if (eventName === "sync_snapshot" || eventName === "waaree_new_data") {
              handlers.onSnapshot?.(payload);
            } else if (eventName === "settings_updated") {
              handlers.onSettingsUpdated?.(payload);
            } else if (eventName === "day_rollover") {
              handlers.onDayRollover?.(payload);
            } else if (eventName === "incident_opened") {
              handlers.onIncidentOpened?.(payload);
            } else if (eventName === "incident_resolved") {
              handlers.onIncidentResolved?.(payload);
            } else if (eventName === "fleet_updated") {
              handlers.onFleetUpdated?.(payload);
            }
          } catch {}
        }
      };

      req.onprogress = () => {
        if (closed) return;
        const txt = req.responseText || "";
        if (txt.length > cursor) {
          const delta = txt.slice(cursor);
          cursor = txt.length;
          parseFrames(delta);
        }
      };

      const scheduleReconnect = () => {
        if (closed || ended) return;
        ended = true;
        xhr = null;
        if (req.status === 401) {
          void this.trySilentQuickReauthCoalesced().then((reauth) => {
            if (closed) return;
            if (reauth.user) {
              attempt = 0;
              retryTimer = setTimeout(connect, 900);
              return;
            }
            if (reauth.expired) {
              this.notifySessionExpired();
              return;
            }
            attempt = Math.min(attempt + 1, 4);
            const delayMs = Math.min(30000, 3000 * Math.pow(2, attempt - 1));
            retryTimer = setTimeout(connect, delayMs);
          });
          return;
        }
        attempt = Math.min(attempt + 1, 4);
        const delayMs = Math.min(30000, 3000 * Math.pow(2, attempt - 1));
        retryTimer = setTimeout(connect, delayMs);
      };

      req.onerror = scheduleReconnect;
      req.onloadend = scheduleReconnect;
      try {
        req.send();
      } catch {
        scheduleReconnect();
      }
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      try {
        xhr?.abort();
      } catch {}
      xhr = null;
    };
  }
}

export const solarClient = new SolarApiClient();
