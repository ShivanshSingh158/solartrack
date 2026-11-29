/**
 * Plant configuration, physics calibration overrides, and persisted user settings contracts.
 */

export type MountingType = 'open_rack' | 'flush_rcc';
export type TemperatureUnit = 'C' | 'F';
export type PanelTechPresetId = 'mono_perc' | 'topcon' | 'hjt' | 'poly' | 'custom';

export interface InverterLossCoeffs {
  tareKw: number;
  linearLoss: number;
  quadLoss: number;
  cutoffKw: number;
  referenceAcKw?: number;
}

export interface DashboardCapabilities {
  hasSmartMeter: boolean;
  hasWeatherSensor: boolean;
  hasBattery: boolean;
}

export interface DashboardInitResponse {
  errno: number;
  capabilities: DashboardCapabilities;
  defaultTariff: number;
  systemCapacity: number;
  currency: string;
  timezone: string;
}

export interface StationSetupStatus {
  financialsConfigured: boolean;
  locationConfigured: boolean;
  tariffConfigured: boolean;
  washConfigured: boolean;
  isFullyConfigured: boolean;
  pendingFields: string[];
}

export interface StationSpecificSettings {
  plantDisplayName?: string | null;
  commissioningDateOverride?: string | null;
  financialsConfigured?: boolean;
  locationConfigured?: boolean;
  tariffConfigured?: boolean;
  washConfigured?: boolean;
  plantLocation?: { name: string; lat: number; lon: number };
  dcCapacityKwp?: number;
  acInverterCapacityKw?: number;
  systemCapacity?: number;
  arrayTiltDeg?: number;
  arrayAzimuthDeg?: number;
  mountingType?: MountingType;
  panelTechPreset?: PanelTechPresetId;
  thermalCoeffPerC?: number;
  basePrAtStc?: number;
  inverterEfficiency?: number;
  roofAlbedo?: number;
  dcCleanFactor?: number;
  useCalibratedTwin?: boolean;
  kSiteOverride?: number | null;
  inverterTareKw?: number | null;
  inverterLinearLoss?: number | null;
  inverterQuadLoss?: number | null;
  tariffPerKwhOverride?: number | null;
  systemCost?: number | null;
  govtSubsidyInr?: number;
  panelWashCostInr?: number;
  cleaningEvents?: Array<{ ymd: string; timestampIso?: string; type?: string; note?: string }>;
  lastCleanedDate?: string | null;
  physicalEtotalKwh?: number | null;
  physicalEtotalCloudRefKwh?: number | null;
  physicalEtotalSetAtYmd?: string | null;
  physicalEtotalSetAtMin?: number | null;
  physicalEmonthKwh?: number | null;
  physicalEmonthCloudRefKwh?: number | null;
  physicalEmonthYm?: string | null;
  physicalEmonthSetAtYmd?: string | null;
  physicalEmonthSetAtMin?: number | null;
  manualGridOffDates?: string[];
}

export interface PersistedAppSettings {
  billingCycleDay: number;
  lastCleanedDate?: string | null;
  cleaningEvents?: Array<{ ymd: string; timestampIso?: string; type?: string; note?: string }>;
  plantLocation?: { name: string; lat: number; lon: number };
  plantDisplayName?: string | null;
  commissioningDateOverride?: string | null;
  financialsConfigured?: boolean;
  locationConfigured?: boolean;
  tariffConfigured?: boolean;
  washConfigured?: boolean;
  setupStatus?: StationSetupStatus;
  tariffPerKwh: number;
  systemCapacity: number;
  dcCapacityKwp?: number;
  acInverterCapacityKw?: number;
  mountingType?: MountingType;
  roofAlbedo?: number;
  dcCleanFactor?: number;
  useCalibratedTwin?: boolean;
  kSiteOverride?: number | null;
  inverterTareKw?: number | null;
  inverterLinearLoss?: number | null;
  inverterQuadLoss?: number | null;
  physicalEtotalKwh?: number | null;
  physicalEtotalCloudRefKwh?: number | null;
  physicalEtotalSetAtYmd?: string | null;
  physicalEtotalSetAtMin?: number | null;
  physicalEmonthKwh?: number | null;
  physicalEmonthCloudRefKwh?: number | null;
  physicalEmonthYm?: string | null;
  physicalEmonthSetAtYmd?: string | null;
  physicalEmonthSetAtMin?: number | null;
  manualGridOffDates?: string[];
  systemCost: number;
  govtSubsidyInr?: number;
  panelWashCostInr?: number;
  tariffPerKwhOverride?: number | null;
  tariffEscalationPct?: number;
  arrayTiltDeg?: number;
  arrayAzimuthDeg?: number;
  panelTechPreset?: PanelTechPresetId;
  thermalCoeffPerC?: number;
  basePrAtStc?: number;
  inverterEfficiency?: number;
  panelDegradationPctYr?: number;
  co2KgPerKwh?: number;
  tempUnit: TemperatureUnit;
  packetAlertsEnabled: boolean;
  alertOfflineDelay: boolean;
  offlineDelayMinutes?: number;
  alertMorningYield: boolean;
  alertUnderperformance: boolean;
  underperformanceThresholdPct?: number;
  alertVoltageSpike: boolean;
  alertSunsetSummary?: boolean;
  alertPreMidnightWifi?: boolean;
  washRecommendPct?: number;
  rainResetDailyMm?: number;
  weatherCacheTtlMin?: number;
  stations?: Record<string, StationSpecificSettings>;
}

export interface CanonicalSettingsInput {
  tariffPerKwh: number;
  systemCost: number;
  systemCapacity: number;
  dcCapacityKwp?: number;
  acInverterCapacityKw?: number;
  mountingType?: MountingType;
  roofAlbedo?: number;
  dcCleanFactor?: number;
  useCalibratedTwin?: boolean;
  kSiteOverride?: number | null;
  inverterTareKw?: number | null;
  inverterLinearLoss?: number | null;
  inverterQuadLoss?: number | null;
  physicalEtotalKwh?: number | null;
  physicalEtotalCloudRefKwh?: number | null;
  physicalEtotalSetAtYmd?: string | null;
  physicalEtotalSetAtMin?: number | null;
  physicalEmonthKwh?: number | null;
  physicalEmonthCloudRefKwh?: number | null;
  physicalEmonthYm?: string | null;
  physicalEmonthSetAtYmd?: string | null;
  physicalEmonthSetAtMin?: number | null;
  manualGridOffDates?: string[];
  billingCycleDay: number;
  tempUnit?: TemperatureUnit;
  plantLocation?: { name?: string; lat?: number; lon?: number };
  plantDisplayName?: string | null;
  commissioningDateOverride?: string | null;
  arrayTiltDeg?: number;
  arrayAzimuthDeg?: number;
  panelTechPreset?: PanelTechPresetId;
  thermalCoeffPerC?: number;
  basePrAtStc?: number;
  inverterEfficiency?: number;
  panelDegradationPctYr?: number;
  co2KgPerKwh?: number;
  washRecommendPct?: number;
  rainResetDailyMm?: number;
  offlineDelayMinutes?: number;
  underperformanceThresholdPct?: number;
  weatherCacheTtlMin?: number;
}
