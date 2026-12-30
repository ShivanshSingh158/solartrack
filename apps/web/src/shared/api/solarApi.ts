import type {
  Account,
  CombinedSummary,
  SinglePlantSummary,
  LiveFlowData,
  RawSeries,
  MergedTimePoint,
  HistoryReportSeries,
  DashboardInitResponse,
  DayComparisonResponse,
  SolarIntelligenceResponse,
  DeviceRealAllData,
  PlantAlarmsPayload,
  StationSetupStatus,
} from '@solar-track/core';

const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

/** Prefix relative `/api/...` paths with `VITE_API_BASE_URL` when hosted separately on Vercel. */
export function apiUrl(path: string): string {
  if (!API_BASE_URL || /^https?:\/\//i.test(path)) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export interface FleetActiveIncident {
  incidentId: string;
  type: string;
  stationId: string;
  plantName: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
  openedAtMs?: number;
  openedAtIso?: string;
}

export interface FleetPlantOverviewBreakdown {
  stationId: string;
  plantName: string;
  username?: string;
  capacityKwp: number;
  tariffPerKwh?: number;
  usingDefaultTariff?: boolean;
  washConfigured?: boolean;
  locationName?: string | null;
  setupStatus?: StationSetupStatus;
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

export interface FleetOverviewPayload {
  errno: number;
  context: string;
  isCombined: boolean;
  plantCount: number;
  fleetPlantCount?: number;
  accountsCount: number;
  onlineCount: number;
  alertBanner: {
    type: string;
    code?: number;
    headline: string;
    detail: string;
    timeLabel?: string;
    stationIds?: string[];
  } | null;
  meta: {
    serverTime: string;
    syncedAtIso?: string | null;
    stationId: string;
    plantName: string;
    capacityKwp: number;
    dataState: string;
    location: string;
    locationConfigured?: boolean;
    lastUpdateDate: string;
  };
  energy: {
    todayKwh: number;
    yesterdayKwh: number;
    monthKwh: number;
    lifetimeKwh: number;
    todaySavingsInr: number;
    monthSavingsInr: number;
    lifetimeSavingsInr: number;
    tariffPerKwh: number;
  };
  panelHygiene: {
    cleanlinessScorePct: number;
    powerLossPct: number;
    weeklyLossInr: number;
    daysSinceClean: number | null;
    lastCleanLabel: string;
    washConfigured?: boolean;
    needsWash: boolean;
  };
  plantsBreakdown: FleetPlantOverviewBreakdown[];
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
  activeIncidents?: FleetActiveIncident[];
}

export interface FleetHistoryCompareRow {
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
}

export interface FleetHistoryPayload {
  errno: number;
  context: string;
  isCombined: boolean;
  mode: 'day' | 'week' | 'month' | 'year';
  selectedYmd: string;
  selectedYm: string;
  selectedYear: number;
  hourlyCurve: Array<{
    minute: number;
    time: string;
    actualKw: number | null;
    estimatedKw: number | null;
    expectedKw: number;
    perPlant?: Record<string, number>;
  }>;
  past7Days: Array<{
    ymd: string;
    day: string;
    date: string;
    kwh: number;
    expectedKwh: number;
    perPlant?: Record<string, { kwh: number; realKwh?: number; bufferKwh?: number; expectedKwh?: number }>;
  }>;
  monthDays: Array<{
    day: number;
    ymd: string;
    label: string;
    kwh: number;
    totalWithBufferKwh?: number;
    expectedKwh: number;
    perPlant?: Record<string, { kwh: number; realKwh?: number; bufferKwh?: number; expectedKwh?: number }>;
  }>;
  yearMonths: Array<{
    month: number;
    label: string;
    kwh: number;
    perPlant?: Record<string, { kwh: number }>;
  }>;
  plantDaySummaries?: Record<string, any>;
  compareSummary?: FleetHistoryCompareRow[] | null;
  fleetPlantCount?: number;
  plants: Array<{ stationId: string; plantName: string; capacityKwp?: number }>;
}

export interface FleetHealthPlantRecord {
  stationId: string;
  plantName: string;
  username?: string;
  capacityKwp: number;
  isOnline: boolean;
  todayKwh?: number;
  specificYieldToday?: number;
  statusLabel?: string;
  inverter: {
    model: string;
    deviceSN: string;
    status: string;
    efficiencyPct: number | null;
    temperatureC: number | null;
    cellTempC?: number | null;
    loggerDeliveryPct?: number | null;
    lastPacketLabel: string;
  };
  mppt: Array<{ string: string; voltageV: number; currentA: number; powerW: number }>;
  grid: {
    voltageV: number | null;
    currentA: number | null;
    powerKw: number | null;
    frequencyHz: number | null;
    phaseCount: number;
    status: string;
  };
  thermalSafety?: {
    ambientTempC: number | null;
    cellTempC: number | null;
    isoResistanceMohm: number | null;
    isoStatus: string;
  };
  alarms: Array<{ time?: string; code?: number; content?: string; isResolved?: boolean }>;
  sync14Days: Array<{ ymd: string; shortLabel: string; kwh: number; status: string }>;
}

export interface FleetHealthPayload {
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
  plantsList: Array<{ stationId: string; plantName: string; capacityKwp: number; isOnline: boolean }>;
  selectedStationId: string;
  plantsHealth?: FleetHealthPlantRecord[];
  combinedAlarms?: Array<{ stationId: string; plantName: string; time?: string; code?: number; content?: string; isResolved?: boolean }>;
}

export interface FleetSavingsPayload {
  errno: number;
  context: string;
  isCombined: boolean;
  hasMixedTariffs?: boolean;
  usingDefaultTariff?: boolean;
  tariffPerKwh: number;
  savings: { todayInr: number; monthInr: number; lifetimeInr: number; projectedAnnualInr: number };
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
    panelWashCostInr: number;
    recoveredInr: number;
    recoveredPct: number | null;
    remainingInr: number | null;
    estimatedYears: number | null;
    lcoeInrPerKwh?: number | null;
    netProfit10YrInr?: number | null;
  };
  discomCycle: {
    cycleKwh: number;
    cycleSavingsInr: number;
    cycleStartYmd: string;
    cycleEndYmd: string;
  };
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

export const ApiService = {
  // Init & Capabilities
  async getDashboardInit(): Promise<DashboardInitResponse | null> {
    try {
      const res = await fetch(apiUrl('/api/dashboard/init'));
      return await res.json();
    } catch {
      return null;
    }
  },

  // Accounts
  async getAccounts(): Promise<Account[]> {
    const res = await fetch(apiUrl('/api/accounts/list'));
    const data = await res.json();
    return data.accounts || [];
  },

  async addAccount(username: string, password: string): Promise<{
    errno: number;
    error?: string;
    account?: Account;
    user?: {
      profileId?: string | null;
      username?: string;
      displayName?: string;
      plantName?: string;
      stationID?: string;
      accountsCount?: number;
      plantCount?: number;
    };
  }> {
    const res = await fetch(apiUrl('/api/accounts/add'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    return res.json();
  },

  async removeAccount(id: string): Promise<void> {
    await fetch(apiUrl(`/api/accounts/${id}`), { method: 'DELETE' });
  },

  async renamePlant(stationId: string, plantName: string): Promise<{ errno: number; stationId?: string; plantName?: string; settings?: any; error?: string }> {
    const res = await fetch(apiUrl('/api/accounts/rename'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stationId, plantName }),
    });
    return res.json();
  },

  async testCloudConnection(): Promise<{ errno: number; success: boolean; latencyMs: number; message: string }> {
    try {
      const res = await fetch(apiUrl('/api/accounts/test-connection'));
      return await res.json();
    } catch (err: any) {
      return { errno: -1, success: false, latencyMs: 0, message: err?.message || 'Network request failed' };
    }
  },

  // Fleet & Combined
  async getCombinedSummary(): Promise<CombinedSummary | null> {
    const res = await fetch(apiUrl('/api/combined/summary'));
    const data = await res.json();
    return data.result || null;
  },

  async getCombinedRaw(beginDate: { year: number; month: number; day: number }): Promise<MergedTimePoint[]> {
    const res = await fetch(apiUrl('/api/combined/raw'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timespan: 'day',
        beginDate: { ...beginDate, hour: 0, minute: 0, second: 0 },
      }),
    });
    const data = await res.json();
    return (data.result && data.result.merged) || [];
  },

  // Individual Plant
  async getPlantDetail(stationId: string): Promise<SinglePlantSummary | null> {
    const res = await fetch(apiUrl(`/api/plant/detail?stationID=${encodeURIComponent(stationId)}`));
    const data = await res.json();
    return data.result || null;
  },

  async getPlantFlow(stationId: string): Promise<LiveFlowData | null> {
    const res = await fetch(apiUrl(`/api/flow?stationID=${encodeURIComponent(stationId)}`));
    const data = await res.json();
    return data.result || null;
  },

  async getPlantRaw(
    stationId: string,
    beginDate: { year: number; month: number; day: number }
  ): Promise<RawSeries[]> {
    const res = await fetch(apiUrl('/api/plant/raw'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stationID: stationId,
        timespan: 'day',
        beginDate: { ...beginDate, hour: 0, minute: 0, second: 0 },
        variables: ['generationPower', 'pvPower', 'feedinPower', 'loadsPower', 'gridConsumptionPower'],
      }),
    });
    const data = await res.json();
    return data.result || [];
  },

  async getPlantHistory(
    stationId: string,
    reportType: 'month' | 'year',
    queryDate: { year: number; month?: number }
  ): Promise<HistoryReportSeries[]> {
    const res = await fetch(apiUrl('/api/plant/history'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stationID: stationId,
        reportType,
        queryDate,
        variables: ['generation', 'feedin', 'gridConsumption', 'loads'],
      }),
    });
    const data = await res.json();
    return data.result || [];
  },

  // Settings & Persistent Config
  async getSettings(stationId?: string): Promise<any | null> {
    try {
      const qs = stationId && stationId !== 'combined' ? `?stationId=${encodeURIComponent(stationId)}` : '';
      const res = await fetch(apiUrl(`/api/settings${qs}`));
      const data = await res.json();
      if (stationId && stationId !== 'combined' && data.effectiveSettings) {
        return { ...(data.settings || {}), ...data.effectiveSettings, stations: data.settings?.stations };
      }
      return data.settings || null;
    } catch {
      return null;
    }
  },

  async updateSettings(partial: any, stationId?: string): Promise<any | null> {
    try {
      const payload = stationId && stationId !== 'combined' ? { ...partial, stationId } : partial;
      const res = await fetch(apiUrl('/api/settings'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      return data.settings || null;
    } catch {
      return null;
    }
  },

  async resetSettings(options?: { preserveLocation?: boolean; preserveCleaning?: boolean }): Promise<any | null> {
    try {
      const res = await fetch(apiUrl('/api/settings/reset'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options || {}),
      });
      const data = await res.json();
      return data.settings || null;
    } catch {
      return null;
    }
  },

  async getProxyStatus(): Promise<any | null> {
    try {
      const res = await fetch(apiUrl('/api/proxy/status'));
      return await res.json();
    } catch {
      return null;
    }
  },

  async getAnnualSolarBaseline(capacity?: number, force = false): Promise<any | null> {
    try {
      const params = new URLSearchParams();
      if (capacity) params.set('capacity', String(capacity));
      if (force) params.set('force', 'true');
      const q = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(apiUrl(`/api/annual-solar-baseline${q}`));
      return await res.json();
    } catch {
      return null;
    }
  },

  async refreshBackendCaches(): Promise<any | null> {
    try {
      const res = await fetch(apiUrl('/api/cache/refresh'), { method: 'POST' });
      return await res.json();
    } catch {
      return null;
    }
  },

  async markPanelsCleaned(
    dateYmd?: string,
    note?: string,
    action: 'add' | 'remove' = 'add',
    stationId?: string
  ): Promise<{
    lastCleanedDate: string | null;
    cleanedYmd?: string;
    stationId?: string;
    cleaningEvents?: Array<{ ymd: string; timestampIso: string; type: 'manual'; note?: string }>;
  } | null> {
    try {
      const res = await fetch(apiUrl('/api/settings/clean-panels'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dateYmd, note, action, stationId }),
      });
      const data = await res.json();
      if (data.errno !== 0) return null;
      return {
        lastCleanedDate: data.lastCleanedDate || null,
        cleanedYmd: data.cleanedYmd,
        stationId: data.stationId,
        cleaningEvents: data.cleaningEvents,
      };
    } catch {
      return null;
    }
  },

  // Unified Fleet (1-by-1 & 2-by-2 Comparison + Live Incidents)
  async getFleetOverview(context = 'combined', force = false): Promise<FleetOverviewPayload | null> {
    try {
      const params = new URLSearchParams({ context });
      if (force) params.set('force', 'true');
      const res = await fetch(apiUrl(`/api/fleet/overview?${params.toString()}`));
      const data = await res.json();
      return data?.errno === 0 ? data : null;
    } catch {
      return null;
    }
  },

  async getFleetHistory(params: {
    context?: string;
    mode: 'day' | 'week' | 'month' | 'year';
    date?: string;
    ym?: string;
    year?: number;
  }): Promise<FleetHistoryPayload | null> {
    try {
      const qs = new URLSearchParams({
        context: params.context || 'combined',
        mode: params.mode,
      });
      if (params.date) qs.set('date', params.date);
      if (params.ym) qs.set('ym', params.ym);
      if (params.year) qs.set('year', String(params.year));
      const res = await fetch(apiUrl(`/api/fleet/history?${qs.toString()}`));
      const data = await res.json();
      return data?.errno === 0 ? data : null;
    } catch {
      return null;
    }
  },

  async getFleetHealth(stationId?: string, context = 'combined'): Promise<FleetHealthPayload | null> {
    try {
      const qs = new URLSearchParams({ context });
      if (stationId && stationId !== 'combined') qs.set('stationId', stationId);
      const res = await fetch(apiUrl(`/api/fleet/health?${qs.toString()}`));
      const data = await res.json();
      return data?.errno === 0 ? data : null;
    } catch {
      return null;
    }
  },

  async getFleetSavings(context = 'combined'): Promise<FleetSavingsPayload | null> {
    try {
      const qs = new URLSearchParams({ context });
      const res = await fetch(apiUrl(`/api/fleet/savings?${qs.toString()}`));
      const data = await res.json();
      return data?.errno === 0 ? data : null;
    } catch {
      return null;
    }
  },

  async getFleetIncidents(): Promise<FleetActiveIncident[]> {
    try {
      const res = await fetch(apiUrl('/api/fleet/incidents'));
      const data = await res.json();
      return Array.isArray(data?.activeIncidents) ? data.activeIncidents : [];
    } catch {
      return [];
    }
  },

  async getSolarIntelligence(stationID?: string, force = false): Promise<SolarIntelligenceResponse | null> {
    try {
      const params = new URLSearchParams();
      if (stationID) params.set('stationID', stationID);
      if (force) params.set('force', 'true');
      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(apiUrl(`/api/solar-intelligence${query}`));
      const data = await res.json();
      return data?.errno === 0 && data?.report ? data : null;
    } catch {
      return null;
    }
  },

  // Open-Meteo Satellite Solar Weather & Forecast
  async getSolarWeather(lat?: number, lon?: number, force = false): Promise<any | null> {
    try {
      const params = new URLSearchParams();
      if (lat && lon) {
        params.set('lat', String(lat));
        params.set('lon', String(lon));
      }
      if (force) params.set('force', 'true');
      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(apiUrl(`/api/weather/solar${query}`));
      return await res.json();
    } catch {
      return null;
    }
  },

  // Simultaneous Weather + Waaree Telemetry Sync
  async getLiveSync(stationID?: string, force = false): Promise<any | null> {
    try {
      const params = new URLSearchParams();
      if (stationID) params.set('stationID', stationID);
      if (force) params.set('force', 'true');
      const res = await fetch(apiUrl(`/api/live/sync?${params.toString()}`));
      return await res.json();
    } catch {
      return null;
    }
  },

  // Location Lookup (Auto-Reverse Geocode Coordinates or Search City)
  async lookupLocation(query: string): Promise<any | null> {
    try {
      const res = await fetch(apiUrl(`/api/location/lookup?q=${encodeURIComponent(query)}`));
      const data = await res.json();
      return data.location || null;
    } catch {
      return null;
    }
  },

  async reverseGeocode(lat: number, lon: number): Promise<any | null> {
    try {
      const res = await fetch(apiUrl(`/api/location/lookup?lat=${lat}&lon=${lon}`));
      const data = await res.json();
      return data.location || null;
    } catch {
      return null;
    }
  },

  // Historical Date Comparison + Calendar Month Availability
  async getDayComparison(
    stationID?: string,
    dateYmd?: string,
    options?: { calendarMonth?: string; calendarOnly?: boolean; force?: boolean }
  ): Promise<DayComparisonResponse | null> {
    try {
      const params = new URLSearchParams();
      if (stationID) params.set('stationID', stationID);
      if (dateYmd) params.set('date', dateYmd);
      if (options?.calendarMonth) params.set('calendarMonth', options.calendarMonth);
      if (options?.calendarOnly) params.set('calendarOnly', 'true');
      if (options?.force) params.set('force', 'true');
      const res = await fetch(apiUrl(`/api/day-comparison?${params.toString()}`));
      return await res.json();
    } catch {
      return null;
    }
  },

  // Live Multi-String Hardware Modbus Telemetry
  async getDeviceRealAll(stationId?: string): Promise<DeviceRealAllData | null> {
    try {
      const url = stationId ? `/api/device/real-all?stationID=${encodeURIComponent(stationId)}` : '/api/device/real-all';
      const res = await fetch(apiUrl(url));
      const data = await res.json();
      return (data && data.errno === 0 && data.result) || null;
    } catch {
      return null;
    }
  },

  // Official Inverter Hardware Alarms
  async getPlantAlarms(stationId?: string): Promise<PlantAlarmsPayload | null> {
    try {
      const url = stationId ? `/api/plant/alarms?stationID=${encodeURIComponent(stationId)}` : '/api/plant/alarms';
      const res = await fetch(apiUrl(url));
      const data = await res.json();
      return (data && data.errno === 0 && data.result) || null;
    } catch {
      return null;
    }
  },

  // High-Security Auth & Session Lifecycle
  async getAuthStatus(): Promise<{
    errno: number;
    authenticated: boolean;
    user?: {
      profileId?: string | null;
      username: string;
      displayName?: string;
      plantName: string;
      stationID: string;
      accountsCount: number;
      plantCount?: number;
    };
    hasConfiguredAccount?: boolean;
  }> {
    try {
      const res = await fetch(apiUrl('/api/auth/status'));
      return await res.json();
    } catch {
      return { errno: -1, authenticated: false };
    }
  },

  async login(payload: { username: string; password: string; rememberMe?: boolean }): Promise<{
    errno: number;
    authenticated: boolean;
    sessionToken?: string;
    quickSignInToken?: string | null;
    user?: {
      profileId?: string | null;
      username: string;
      displayName?: string;
      plantName: string;
      stationID: string;
      accountsCount?: number;
      plantCount?: number;
    };
    error?: string;
  }> {
    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return await res.json();
    } catch (err: any) {
      return { errno: -1, authenticated: false, error: err?.message || 'Login request failed' };
    }
  },

  async quickSignIn(quickSignInToken: string): Promise<{
    errno: number;
    authenticated: boolean;
    sessionToken?: string;
    user?: {
      profileId?: string | null;
      username: string;
      displayName?: string;
      plantName: string;
      stationID: string;
      accountsCount?: number;
      plantCount?: number;
    };
    error?: string;
  }> {
    try {
      const res = await fetch(apiUrl('/api/auth/quick-signin'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quickSignInToken }),
      });
      return await res.json();
    } catch (err: any) {
      return { errno: -1, authenticated: false, error: err?.message || '1-Click Sign-In failed' };
    }
  },

  async logout(options?: {
    forgetDevice?: boolean;
    quickSignInToken?: string;
  }): Promise<{ errno: number; authenticated: boolean; message?: string }> {
    try {
      const res = await fetch(apiUrl('/api/auth/logout'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options || {}),
      });
      return await res.json();
    } catch {
      return { errno: 0, authenticated: false };
    }
  },
};
