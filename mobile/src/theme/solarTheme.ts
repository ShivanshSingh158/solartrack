import { TextStyle } from "react-native";

/** Exact 10 sky/atmosphere modes matching waaree-dashboard web `atmosphereStageData.ts` */
export type EffectiveAtmosphereMode =
  | "sunny"
  | "partly_cloudy"
  | "cloudy"
  | "hazy"
  | "showers"
  | "rainy"
  | "thunderstorm"
  | "snow"
  | "sunset"
  | "night";

/** Includes backward-compatible legacy keys (`morning`, `noon`) mapped to `sunny` */
export type AtmosphereMode = EffectiveAtmosphereMode | "morning" | "noon";

export interface AtmospherePalette {
  mode: EffectiveAtmosphereMode;
  isDark: boolean;
  canvasGradient: readonly [string, string, string];
  orbTopColor: string;
  orbBottomColor: string;
  orbTopHex: string;
  orbTopOpacity: number;
  orbBottomHex: string;
  orbBottomOpacity: number;
  heroGradient: readonly [string, string, string];
  heroGlowColor: string;
  cardBg: string;
  cardBorder: string;
  subSurfaceBg: string;
  inputBg: string;
  chartGridColor: string;
  axisTextColor: string;
  glassBg: string;
  glassBorderTop: string;
  glassBorderBottom: string;
  surfaceSubtle: string;
  hairline: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentColor: string;
  accentSoftBg: string;
  accentGradient: readonly [string, string];
  solarGoldColor: string;
  positiveColor: string;
  warningColor: string;
  dangerColor: string;
  pillText: string;
  shadowColor: string;
}

export interface SkyStageThemeSpec {
  mode: EffectiveAtmosphereMode;
  label: string;
  isDarkStage: boolean;
  stageGradient: readonly [string, string, string];
  badgeText: string;
  kwColor: string;
  primaryColor: string;
  labelColor: string;
  mutedColor: string;
  needleColor: string;
  dotColor: string;
  defaultCondition: string;
  sampleKw: number;
  sampleDni: number;
  sampleTempC: number;
  sampleHumidity: number;
  sampleWind: number;
}

export const SKY_STAGE_THEMES: Record<EffectiveAtmosphereMode, SkyStageThemeSpec> = {
  sunny: {
    mode: "sunny",
    label: "Sunny",
    isDarkStage: false,
    stageGradient: ["#FFFDF5", "#FEF3C7", "#F59E0B"],
    badgeText: "Optimal Sun",
    kwColor: "#92400E",
    primaryColor: "#451A03",
    labelColor: "#78350F",
    mutedColor: "#78350F",
    needleColor: "#10B981",
    dotColor: "#10B981",
    defaultCondition: "Sunny · Clear Sky",
    sampleKw: 2.1,
    sampleDni: 680,
    sampleTempC: 28,
    sampleHumidity: 22,
    sampleWind: 6.5,
  },
  partly_cloudy: {
    mode: "partly_cloudy",
    label: "Partly Cloudy",
    isDarkStage: false,
    stageGradient: ["#F0FDF4", "#DCFCE7", "#93C5FD"],
    badgeText: "Optimal Sun",
    kwColor: "#065F46",
    primaryColor: "#022C22",
    labelColor: "#064E3B",
    mutedColor: "#064E3B",
    needleColor: "#059669",
    dotColor: "#10B981",
    defaultCondition: "Partly Cloudy",
    sampleKw: 1.85,
    sampleDni: 520,
    sampleTempC: 26,
    sampleHumidity: 38,
    sampleWind: 8.2,
  },
  cloudy: {
    mode: "cloudy",
    label: "Cloudy",
    isDarkStage: false,
    stageGradient: ["#F8FAFC", "#F1F5F9", "#CBD5E1"],
    badgeText: "Overcast Light",
    kwColor: "#334155",
    primaryColor: "#0F172A",
    labelColor: "#1E293B",
    mutedColor: "#475569",
    needleColor: "#64748B",
    dotColor: "#94A3B8",
    defaultCondition: "Overcast Cloud",
    sampleKw: 0.78,
    sampleDni: 210,
    sampleTempC: 23,
    sampleHumidity: 58,
    sampleWind: 11.2,
  },
  hazy: {
    mode: "hazy",
    label: "Hazy / Smog",
    isDarkStage: false,
    stageGradient: ["#FFF8ED", "#FFEDD5", "#FDBA74"],
    badgeText: "Diffused Sun",
    kwColor: "#C2410C",
    primaryColor: "#431407",
    labelColor: "#7C2D12",
    mutedColor: "#7C2D12",
    needleColor: "#EA580C",
    dotColor: "#EA580C",
    defaultCondition: "Smoky Haze",
    sampleKw: 1.25,
    sampleDni: 385,
    sampleTempC: 28,
    sampleHumidity: 22,
    sampleWind: 6.5,
  },
  showers: {
    mode: "showers",
    label: "Showers",
    isDarkStage: false,
    stageGradient: ["#BAE6FD", "#93C5FD", "#3B82F6"],
    badgeText: "Passing Rain",
    kwColor: "#0369A1",
    primaryColor: "#082F49",
    labelColor: "#0C4A6E",
    mutedColor: "#0C4A6E",
    needleColor: "#0284C7",
    dotColor: "#0EA5E9",
    defaultCondition: "Rain Showers",
    sampleKw: 0.65,
    sampleDni: 180,
    sampleTempC: 24,
    sampleHumidity: 76,
    sampleWind: 12.5,
  },
  rainy: {
    mode: "rainy",
    label: "Monsoon Rain",
    isDarkStage: false,
    stageGradient: ["#93C5FD", "#60A5FA", "#1D4ED8"],
    badgeText: "Monsoon Wash",
    kwColor: "#075985",
    primaryColor: "#082F49",
    labelColor: "#0C4A6E",
    mutedColor: "#0C4A6E",
    needleColor: "#0369A1",
    dotColor: "#0284C7",
    defaultCondition: "Heavy Monsoon",
    sampleKw: 0.25,
    sampleDni: 65,
    sampleTempC: 22,
    sampleHumidity: 88,
    sampleWind: 15,
  },
  thunderstorm: {
    mode: "thunderstorm",
    label: "Thunderstorm",
    isDarkStage: true,
    stageGradient: ["#090D16", "#172033", "#0F172A"],
    badgeText: "Storm Mode",
    kwColor: "#FDE047",
    primaryColor: "#FFFFFF",
    labelColor: "#FDE68A",
    mutedColor: "#CBD5E1",
    needleColor: "#FACC15",
    dotColor: "#FACC15",
    defaultCondition: "Thunderstorm",
    sampleKw: 0.12,
    sampleDni: 35,
    sampleTempC: 21,
    sampleHumidity: 92,
    sampleWind: 22,
  },
  snow: {
    mode: "snow",
    label: "Snowfall",
    isDarkStage: false,
    stageGradient: ["#F8FAFC", "#E0F2FE", "#A5F3FC"],
    badgeText: "Cold Array",
    kwColor: "#0369A1",
    primaryColor: "#082F49",
    labelColor: "#0C4A6E",
    mutedColor: "#0C4A6E",
    needleColor: "#0284C7",
    dotColor: "#06B6D4",
    defaultCondition: "Snowfall",
    sampleKw: 0.35,
    sampleDni: 120,
    sampleTempC: 2,
    sampleHumidity: 82,
    sampleWind: 9.8,
  },
  sunset: {
    mode: "sunset",
    label: "Golden Sunset",
    isDarkStage: false,
    stageGradient: ["#FFF1F2", "#FFE4E6", "#FB7185"],
    badgeText: "Sunset Ramp",
    kwColor: "#BE123C",
    primaryColor: "#4C0519",
    labelColor: "#881337",
    mutedColor: "#881337",
    needleColor: "#E11D48",
    dotColor: "#E11D48",
    defaultCondition: "Golden Sunset",
    sampleKw: 0.38,
    sampleDni: 45,
    sampleTempC: 24,
    sampleHumidity: 32,
    sampleWind: 7.1,
  },
  night: {
    mode: "night",
    label: "Night Standby",
    isDarkStage: true,
    stageGradient: ["#070B14", "#0F172A", "#1E293B"],
    badgeText: "Night Standby",
    kwColor: "#F8FAFC",
    primaryColor: "#FFFFFF",
    labelColor: "#CBD5E1",
    mutedColor: "#94A3B8",
    needleColor: "#64748B",
    dotColor: "#94A3B8",
    defaultCondition: "Clear Night",
    sampleKw: 0,
    sampleDni: 0,
    sampleTempC: 22,
    sampleHumidity: 71,
    sampleWind: 4.5,
  },
};

const APPLE_SOLAR_LIGHT_BASE = {
  isDark: false,
  cardBg: "#FFFFFF",
  cardBorder: "rgba(15, 23, 42, 0.08)",
  subSurfaceBg: "#F8FAFC",
  inputBg: "#FFFFFF",
  chartGridColor: "rgba(15, 23, 42, 0.075)",
  axisTextColor: "#5C6E87",
  glassBg: "#FFFFFF",
  glassBorderTop: "rgba(255, 255, 255, 0.98)",
  glassBorderBottom: "rgba(15, 23, 42, 0.09)",
  surfaceSubtle: "rgba(241, 245, 249, 0.92)",
  hairline: "rgba(15, 23, 42, 0.085)",
  textPrimary: "#0F172A",
  textSecondary: "#334155",
  textMuted: "#52627A",
  accentColor: "#111827",
  accentSoftBg: "rgba(17, 24, 39, 0.07)",
  accentGradient: ["#111827", "#1F2937"] as const,
  solarGoldColor: "#D97706",
  positiveColor: "#047857",
  warningColor: "#B45309",
  dangerColor: "#DC2626",
  pillText: "#FFFFFF",
  shadowColor: "#0F172A",
};

const APPLE_SOLAR_DARK_BASE = {
  isDark: true,
  cardBg: "rgba(17, 27, 46, 0.94)",
  cardBorder: "rgba(148, 163, 184, 0.20)",
  subSurfaceBg: "rgba(30, 41, 59, 0.78)",
  inputBg: "#0D1526",
  chartGridColor: "rgba(255, 255, 255, 0.10)",
  axisTextColor: "#A5B5CA",
  glassBg: "#111B2E",
  glassBorderTop: "rgba(255, 255, 255, 0.16)",
  glassBorderBottom: "rgba(255, 255, 255, 0.07)",
  surfaceSubtle: "rgba(30, 41, 59, 0.78)",
  hairline: "rgba(255, 255, 255, 0.11)",
  textPrimary: "#F8FAFC",
  textSecondary: "#CBD5E1",
  textMuted: "#A5B5CA",
  accentColor: "#0EA5E9",
  accentSoftBg: "rgba(56, 189, 248, 0.16)",
  accentGradient: ["#0EA5E9", "#2563EB"] as const,
  solarGoldColor: "#FBBF24",
  positiveColor: "#34D399",
  warningColor: "#FBBF24",
  dangerColor: "#F87171",
  pillText: "#FFFFFF",
  shadowColor: "#000000",
};

export const APPLE_OFFWHITE_LOGIN_PALETTE: AtmospherePalette = {
  mode: "sunny",
  ...APPLE_SOLAR_LIGHT_BASE,
  accentColor: "#2563EB",
  accentSoftBg: "#EFF6FF",
  accentGradient: ["#1E40AF", "#2563EB"] as const,
  canvasGradient: ["#F4F6FA", "#FFFFFF", "#EFF6FF"],
  orbTopColor: "rgba(37, 99, 235, 0.12)",
  orbBottomColor: "rgba(14, 165, 233, 0.08)",
  orbTopHex: "#2563EB",
  orbTopOpacity: 0.12,
  orbBottomHex: "#0EA5E9",
  orbBottomOpacity: 0.08,
  heroGradient: ["#FFFFFF", "#F8FAFC", "#F4F6FA"],
  heroGlowColor: "rgba(37, 99, 235, 0.14)",
};

export const APPLE_MINT_LOGIN_PALETTE = APPLE_OFFWHITE_LOGIN_PALETTE;

type PaletteOverrides = Partial<
  Omit<
    AtmospherePalette,
    "mode" | "canvasGradient" | "orbTopHex" | "orbTopOpacity" | "orbBottomHex" | "orbBottomOpacity"
  >
>;

function makePalette(
  mode: EffectiveAtmosphereMode,
  canvasGradient: readonly [string, string, string],
  orbTopHex: string,
  orbTopOpacity: number,
  orbBottomHex: string,
  orbBottomOpacity: number,
  overrides: PaletteOverrides = {}
): AtmospherePalette {
  const sky = SKY_STAGE_THEMES[mode];
  const base = sky.isDarkStage ? APPLE_SOLAR_DARK_BASE : APPLE_SOLAR_LIGHT_BASE;
  return {
    mode,
    ...base,
    ...overrides,
    canvasGradient,
    orbTopColor: orbTopHex,
    orbBottomColor: orbBottomHex,
    orbTopHex,
    orbTopOpacity,
    orbBottomHex,
    orbBottomOpacity,
    heroGradient: sky.stageGradient,
    heroGlowColor: orbTopHex,
  };
}

export const PALETTES: Record<EffectiveAtmosphereMode, AtmospherePalette> = {
  sunny: makePalette(
    "sunny",
    ["#FAF9F4", "#FFFFFF", "#F3F6EE"],
    "#F59E0B",
    0.15,
    "#10B981",
    0.07,
    {
      cardBg: "rgba(255, 255, 255, 0.96)",
      cardBorder: "rgba(217, 119, 6, 0.10)",
    }
  ),
  partly_cloudy: makePalette(
    "partly_cloudy",
    ["#F1F8FB", "#FFFFFF", "#EDF6F3"],
    "#38BDF8",
    0.17,
    "#10B981",
    0.08,
    {
      cardBg: "rgba(255, 255, 255, 0.94)",
      cardBorder: "rgba(56, 189, 248, 0.12)",
    }
  ),
  cloudy: makePalette(
    "cloudy",
    ["#EDF2F7", "#F6F8FB", "#E4EAF1"],
    "#94A3B8",
    0.20,
    "#64748B",
    0.09,
    {
      cardBg: "rgba(255, 255, 255, 0.92)",
      cardBorder: "rgba(100, 116, 139, 0.14)",
      subSurfaceBg: "#F1F5F9",
    }
  ),
  hazy: makePalette(
    "hazy",
    ["#FAF2E6", "#FDF9F1", "#F2E7D6"],
    "#F97316",
    0.16,
    "#D97706",
    0.09,
    {
      cardBg: "rgba(255, 253, 248, 0.94)",
      cardBorder: "rgba(217, 119, 6, 0.13)",
      subSurfaceBg: "#FAF4EA",
      accentColor: "#9A3412",
      accentGradient: ["#9A3412", "#C2410C"] as const,
    }
  ),
  showers: makePalette(
    "showers",
    ["#E6F1FA", "#F2F7FD", "#DCEAF7"],
    "#38BDF8",
    0.22,
    "#3B82F6",
    0.11,
    {
      cardBg: "rgba(250, 252, 255, 0.90)",
      cardBorder: "rgba(14, 165, 233, 0.14)",
      subSurfaceBg: "rgba(224, 242, 254, 0.55)",
      accentColor: "#0369A1",
      accentGradient: ["#0369A1", "#0284C7"] as const,
    }
  ),
  rainy: makePalette(
    "rainy",
    ["#DCE8F6", "#E8F0FA", "#CFDEF0"],
    "#2563EB",
    0.21,
    "#0EA5E9",
    0.13,
    {
      cardBg: "rgba(248, 251, 255, 0.92)",
      cardBorder: "rgba(30, 58, 138, 0.16)",
      subSurfaceBg: "rgba(219, 234, 254, 0.62)",
      axisTextColor: "#476082",
      hairline: "rgba(30, 58, 138, 0.12)",
      accentColor: "#075985",
      accentGradient: ["#075985", "#0369A1"] as const,
    }
  ),
  thunderstorm: makePalette(
    "thunderstorm",
    ["#090E1A", "#111A2E", "#0B1222"],
    "#6366F1",
    0.20,
    "#FACC15",
    0.09,
    {
      cardBg: "rgba(19, 30, 51, 0.94)",
      cardBorder: "rgba(148, 163, 184, 0.22)",
      subSurfaceBg: "rgba(30, 41, 59, 0.80)",
      accentColor: "#38BDF8",
      accentGradient: ["#0284C7", "#4F46E5"] as const,
    }
  ),
  snow: makePalette(
    "snow",
    ["#EFF8FC", "#F9FDFF", "#E3F2F9"],
    "#7DD3FC",
    0.22,
    "#38BDF8",
    0.09,
    {
      cardBg: "rgba(255, 255, 255, 0.94)",
      cardBorder: "rgba(56, 189, 248, 0.16)",
      accentColor: "#0369A1",
      accentGradient: ["#0369A1", "#0284C7"] as const,
    }
  ),
  sunset: makePalette(
    "sunset",
    ["#FDF0F3", "#FCE5EB", "#F6DAE3"],
    "#FB7185",
    0.25,
    "#F59E0B",
    0.15,
    {
      cardBg: "rgba(255, 250, 251, 0.93)",
      cardBorder: "rgba(190, 18, 60, 0.14)",
      subSurfaceBg: "rgba(255, 228, 230, 0.58)",
      axisTextColor: "#754456",
      hairline: "rgba(159, 18, 57, 0.12)",
      textPrimary: "#241018",
      textSecondary: "#502434",
      textMuted: "#6B3C4E",
      accentColor: "#9F1239",
      accentSoftBg: "rgba(159, 18, 57, 0.09)",
      accentGradient: ["#9F1239", "#BE123C"] as const,
    }
  ),
  night: makePalette(
    "night",
    ["#070B14", "#0D1526", "#101A2D"],
    "#38BDF8",
    0.15,
    "#6366F1",
    0.10
  ),
};

export function normalizeAtmosphereMode(mode?: AtmosphereMode | string | null): EffectiveAtmosphereMode {
  if (!mode) return "sunny";
  if (mode === "morning" || mode === "noon") return "sunny";
  if (mode in PALETTES) return mode as EffectiveAtmosphereMode;
  return "sunny";
}

export function getAtmospherePalette(mode: AtmosphereMode = "sunny"): AtmospherePalette {
  const norm = normalizeAtmosphereMode(mode);
  return PALETTES[norm] || PALETTES.sunny;
}

export interface HomeStageThemeSpec {
  mode: EffectiveAtmosphereMode;
  isDarkBody: boolean;
  isLightSky: boolean;
  stageGradient: readonly [string, string, string];
  mistSolid: string;
  mistMid: string;
  mistFade: string;
  pillScrolledBg: string;
  glowHex: string;
  glowOpacity: number;
  heroKwColor: string;
  heroUnitColor: string;
  heroPrimaryInk: string;
  heroMutedInk: string;
  arcTrackStroke: string;
  innerRingStroke: string;
  tickColor: string;
  arcSweepGrad: readonly [string, string, string];
  needleColor: string;
  tipColor: string;
  statusChipBg: string;
  statusChipBorder: string;
  pillIconColor: string;
  skyPillBg: string;
  skyPillBorder: string;
  skyPillInk: string;
  skyPillMutedInk: string;
  segTrackBg: string;
  segTrackBorder: string;
  segActiveBg: string;
  segActiveInk: string;
  segInactiveInk: string;
  noticeWarnBg: string;
  noticeWarnBorder: string;
  noticeWarnInk: string;
  noticeWarnDot: string;
  noticeWarnChevron: string;
  noticeWarnBadgeBg: string;
  noticeCritBg: string;
  noticeCritBorder: string;
  noticeCritInk: string;
  noticeCritIcon: string;
  bodyBg: string;
  bodyFade: string;
  cardBg: string;
  subCardBg: string;
  cardBorder: string;
  hairline: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  positiveInk: string;
  ctaGradient: readonly [string, string];
  ctaShadowHex: string;
  chipBg: string;
  chipBorder: string;
  chipInk: string;
}

const HOME_LIGHT_SURFACE = {
  isDarkBody: false,
  bodyBg: "#F4F6FA",
  bodyFade: "rgba(244, 246, 250, 0)",
  cardBg: "#FFFFFF",
  subCardBg: "#F8FAFC",
  cardBorder: "rgba(15, 23, 42, 0.06)",
  hairline: "rgba(15, 23, 42, 0.07)",
  textPrimary: "#0F172A",
  textSecondary: "#334155",
  textMuted: "#64748B",
  positiveInk: "#059669",
  ctaGradient: ["#1E40AF", "#2563EB"] as const,
  ctaShadowHex: "#2563EB",
  chipBg: "#EFF6FF",
  chipBorder: "#BFDBFE",
  chipInk: "#1D4ED8",
} as const;

const HOME_STAGE_LIGHT_CHROME = {
  isLightSky: true,
  glowOpacity: 0.22,
  segTrackBg: "rgba(15, 23, 42, 0.07)",
  segTrackBorder: "rgba(15, 23, 42, 0.06)",
  segActiveBg: "#FFFFFF",
  segActiveInk: "#0F172A",
  skyPillBg: "rgba(255, 255, 255, 0.86)",
  skyPillInk: "#0F172A",
  skyPillMutedInk: "#334155",
  noticeWarnBg: "rgba(255, 251, 235, 0.90)",
  noticeWarnBorder: "rgba(217, 119, 6, 0.28)",
  noticeWarnInk: "#92400E",
  noticeWarnDot: "#D97706",
  noticeWarnChevron: "#B45309",
  noticeWarnBadgeBg: "rgba(217, 119, 6, 0.14)",
  noticeCritBg: "rgba(254, 242, 242, 0.92)",
  noticeCritBorder: "rgba(220, 38, 38, 0.26)",
  noticeCritInk: "#991B1B",
  noticeCritIcon: "#DC2626",
} as const;

const HOME_STAGE_DARK_CHROME = {
  isLightSky: false,
  glowOpacity: 0.24,
  segTrackBg: "rgba(255, 255, 255, 0.16)",
  segTrackBorder: "rgba(255, 255, 255, 0.24)",
  segActiveBg: "#FFFFFF",
  segActiveInk: "#0F172A",
  segInactiveInk: "rgba(255, 255, 255, 0.88)",
  skyPillBg: "rgba(255, 255, 255, 0.14)",
  skyPillBorder: "rgba(255, 255, 255, 0.22)",
  skyPillInk: "#FFFFFF",
  skyPillMutedInk: "rgba(255, 255, 255, 0.88)",
  noticeWarnBg: "rgba(245, 158, 11, 0.20)",
  noticeWarnBorder: "rgba(253, 224, 71, 0.35)",
  noticeWarnInk: "#FEF3C7",
  noticeWarnDot: "#FDE047",
  noticeWarnChevron: "#FEF3C7",
  noticeWarnBadgeBg: "rgba(255, 255, 255, 0.20)",
  noticeCritBg: "rgba(239, 68, 68, 0.24)",
  noticeCritBorder: "rgba(252, 165, 165, 0.40)",
  noticeCritInk: "#FEE2E2",
  noticeCritIcon: "#FECACA",
} as const;

/**
 * Fixed Home-matching light sheet + Cobalt primary accent palette used across all
 * non-Home tabs (History, Check, Savings, Settings) and shared modals/shell so only
 * Home's top weather stage changes with live weather & night mode.
 */
export const FIXED_LIGHT_TAB_PALETTE: AtmospherePalette = {
  mode: "sunny",
  isDark: false,
  canvasGradient: ["#F4F6FA", "#F4F6FA", "#F4F6FA"],
  orbTopColor: "rgba(37, 99, 235, 0.04)",
  orbBottomColor: "rgba(37, 99, 235, 0.02)",
  orbTopHex: "#2563EB",
  orbTopOpacity: 0,
  orbBottomHex: "#2563EB",
  orbBottomOpacity: 0,
  heroGradient: ["#1E40AF", "#2563EB", "#38BDF8"],
  heroGlowColor: "#2563EB",
  cardBg: "#FFFFFF",
  cardBorder: "rgba(15, 23, 42, 0.06)",
  subSurfaceBg: "#F8FAFC",
  inputBg: "#FFFFFF",
  chartGridColor: "rgba(15, 23, 42, 0.075)",
  axisTextColor: "#64748B",
  glassBg: "#FFFFFF",
  glassBorderTop: "rgba(255, 255, 255, 0.98)",
  glassBorderBottom: "rgba(15, 23, 42, 0.08)",
  surfaceSubtle: "#F1F5F9",
  hairline: "rgba(15, 23, 42, 0.08)",
  textPrimary: "#0F172A",
  textSecondary: "#334155",
  textMuted: "#64748B",
  accentColor: "#2563EB",
  accentSoftBg: "#EFF6FF",
  accentGradient: ["#1E40AF", "#2563EB"] as const,
  solarGoldColor: "#D97706",
  positiveColor: "#059669",
  warningColor: "#D97706",
  dangerColor: "#DC2626",
  pillText: "#FFFFFF",
  shadowColor: "#0F172A",
};

/**
 * Only the Top Hero Sky Stage transitions automatically with live weather & day/night mode
 * (website-synced sunlit pastel skies during daytime, midnight slate/storm at night & storms);
 * lower cards and action buttons always stay on a clean, consistent high-contrast light sheet.
 */
export const HOME_STAGE_THEMES: Record<EffectiveAtmosphereMode, HomeStageThemeSpec> = {
  sunny: {
    mode: "sunny",
    ...HOME_LIGHT_SURFACE,
    ...HOME_STAGE_LIGHT_CHROME,
    stageGradient: ["#FFFDF5", "#FEF3C7", "#FDE68A"],
    mistSolid: "#FFFDF5",
    mistMid: "rgba(255, 253, 245, 0.94)",
    mistFade: "rgba(254, 243, 199, 0)",
    pillScrolledBg: "rgba(255, 253, 245, 0.92)",
    glowHex: "#F59E0B",
    heroKwColor: "#92400E",
    heroUnitColor: "#78350F",
    heroPrimaryInk: "#451A03",
    heroMutedInk: "#78350F",
    arcTrackStroke: "rgba(120, 53, 15, 0.13)",
    innerRingStroke: "rgba(120, 53, 15, 0.10)",
    tickColor: "#78350F",
    arcSweepGrad: ["#F59E0B", "#D97706", "#B45309"],
    needleColor: "#451A03",
    tipColor: "#D97706",
    statusChipBg: "rgba(255, 255, 255, 0.68)",
    statusChipBorder: "rgba(146, 64, 14, 0.12)",
    pillIconColor: "#D97706",
    skyPillBorder: "rgba(146, 64, 14, 0.12)",
    segInactiveInk: "#78350F",
  },
  partly_cloudy: {
    mode: "partly_cloudy",
    ...HOME_LIGHT_SURFACE,
    ...HOME_STAGE_LIGHT_CHROME,
    stageGradient: ["#F0FDF4", "#DCFCE7", "#BAE6FD"],
    mistSolid: "#F0FDF4",
    mistMid: "rgba(240, 253, 244, 0.94)",
    mistFade: "rgba(220, 252, 231, 0)",
    pillScrolledBg: "rgba(240, 253, 244, 0.92)",
    glowHex: "#38BDF8",
    heroKwColor: "#065F46",
    heroUnitColor: "#064E3B",
    heroPrimaryInk: "#022C22",
    heroMutedInk: "#064E3B",
    arcTrackStroke: "rgba(6, 78, 59, 0.13)",
    innerRingStroke: "rgba(6, 78, 59, 0.10)",
    tickColor: "#064E3B",
    arcSweepGrad: ["#10B981", "#059669", "#047857"],
    needleColor: "#022C22",
    tipColor: "#059669",
    statusChipBg: "rgba(255, 255, 255, 0.70)",
    statusChipBorder: "rgba(6, 95, 70, 0.12)",
    pillIconColor: "#059669",
    skyPillBorder: "rgba(6, 95, 70, 0.12)",
    segInactiveInk: "#064E3B",
  },
  cloudy: {
    mode: "cloudy",
    ...HOME_LIGHT_SURFACE,
    ...HOME_STAGE_LIGHT_CHROME,
    stageGradient: ["#F8FAFC", "#EEF2F6", "#CBD5E1"],
    mistSolid: "#F8FAFC",
    mistMid: "rgba(248, 250, 252, 0.94)",
    mistFade: "rgba(238, 242, 246, 0)",
    pillScrolledBg: "rgba(248, 250, 252, 0.92)",
    glowHex: "#94A3B8",
    heroKwColor: "#1E293B",
    heroUnitColor: "#475569",
    heroPrimaryInk: "#0F172A",
    heroMutedInk: "#475569",
    arcTrackStroke: "rgba(15, 23, 42, 0.12)",
    innerRingStroke: "rgba(15, 23, 42, 0.09)",
    tickColor: "#475569",
    arcSweepGrad: ["#64748B", "#475569", "#334155"],
    needleColor: "#0F172A",
    tipColor: "#475569",
    statusChipBg: "rgba(255, 255, 255, 0.72)",
    statusChipBorder: "rgba(15, 23, 42, 0.10)",
    pillIconColor: "#475569",
    skyPillBg: "rgba(255, 255, 255, 0.88)",
    skyPillBorder: "rgba(15, 23, 42, 0.10)",
    segInactiveInk: "#475569",
  },
  hazy: {
    mode: "hazy",
    ...HOME_LIGHT_SURFACE,
    ...HOME_STAGE_LIGHT_CHROME,
    stageGradient: ["#FFF8ED", "#FFEDD5", "#FDBA74"],
    mistSolid: "#FFF8ED",
    mistMid: "rgba(255, 248, 237, 0.94)",
    mistFade: "rgba(255, 237, 213, 0)",
    pillScrolledBg: "rgba(255, 248, 237, 0.92)",
    glowHex: "#FB923C",
    heroKwColor: "#C2410C",
    heroUnitColor: "#7C2D12",
    heroPrimaryInk: "#431407",
    heroMutedInk: "#7C2D12",
    arcTrackStroke: "rgba(124, 45, 18, 0.13)",
    innerRingStroke: "rgba(124, 45, 18, 0.10)",
    tickColor: "#7C2D12",
    arcSweepGrad: ["#FB923C", "#EA580C", "#C2410C"],
    needleColor: "#431407",
    tipColor: "#EA580C",
    statusChipBg: "rgba(255, 255, 255, 0.72)",
    statusChipBorder: "rgba(194, 65, 12, 0.12)",
    pillIconColor: "#EA580C",
    skyPillBorder: "rgba(194, 65, 12, 0.12)",
    segInactiveInk: "#7C2D12",
  },
  showers: {
    mode: "showers",
    ...HOME_LIGHT_SURFACE,
    ...HOME_STAGE_LIGHT_CHROME,
    stageGradient: ["#E0F2FE", "#BAE6FD", "#7DD3FC"],
    mistSolid: "#E0F2FE",
    mistMid: "rgba(224, 242, 254, 0.94)",
    mistFade: "rgba(186, 230, 253, 0)",
    pillScrolledBg: "rgba(224, 242, 254, 0.92)",
    glowHex: "#38BDF8",
    heroKwColor: "#0369A1",
    heroUnitColor: "#0C4A6E",
    heroPrimaryInk: "#082F49",
    heroMutedInk: "#0C4A6E",
    arcTrackStroke: "rgba(8, 47, 73, 0.13)",
    innerRingStroke: "rgba(8, 47, 73, 0.10)",
    tickColor: "#0C4A6E",
    arcSweepGrad: ["#38BDF8", "#0284C7", "#0369A1"],
    needleColor: "#082F49",
    tipColor: "#0284C7",
    statusChipBg: "rgba(255, 255, 255, 0.70)",
    statusChipBorder: "rgba(3, 105, 161, 0.14)",
    pillIconColor: "#0284C7",
    skyPillBorder: "rgba(3, 105, 161, 0.14)",
    segInactiveInk: "#0C4A6E",
  },
  rainy: {
    mode: "rainy",
    ...HOME_LIGHT_SURFACE,
    ...HOME_STAGE_LIGHT_CHROME,
    stageGradient: ["#DBEAFE", "#93C5FD", "#60A5FA"],
    mistSolid: "#DBEAFE",
    mistMid: "rgba(219, 234, 254, 0.94)",
    mistFade: "rgba(147, 197, 253, 0)",
    pillScrolledBg: "rgba(219, 234, 254, 0.92)",
    glowHex: "#3B82F6",
    heroKwColor: "#1D4ED8",
    heroUnitColor: "#1E3A8A",
    heroPrimaryInk: "#082F49",
    heroMutedInk: "#1E3A8A",
    arcTrackStroke: "rgba(30, 58, 138, 0.14)",
    innerRingStroke: "rgba(30, 58, 138, 0.10)",
    tickColor: "#1E3A8A",
    arcSweepGrad: ["#60A5FA", "#2563EB", "#1D4ED8"],
    needleColor: "#082F49",
    tipColor: "#1D4ED8",
    statusChipBg: "rgba(255, 255, 255, 0.74)",
    statusChipBorder: "rgba(29, 78, 216, 0.14)",
    pillIconColor: "#1D4ED8",
    skyPillBg: "rgba(255, 255, 255, 0.88)",
    skyPillBorder: "rgba(29, 78, 216, 0.14)",
    segInactiveInk: "#1E3A8A",
  },
  snow: {
    mode: "snow",
    ...HOME_LIGHT_SURFACE,
    ...HOME_STAGE_LIGHT_CHROME,
    stageGradient: ["#F8FAFC", "#E0F2FE", "#A5F3FC"],
    mistSolid: "#F8FAFC",
    mistMid: "rgba(248, 250, 252, 0.94)",
    mistFade: "rgba(224, 242, 254, 0)",
    pillScrolledBg: "rgba(248, 250, 252, 0.92)",
    glowHex: "#06B6D4",
    heroKwColor: "#0369A1",
    heroUnitColor: "#164E63",
    heroPrimaryInk: "#082F49",
    heroMutedInk: "#164E63",
    arcTrackStroke: "rgba(22, 78, 99, 0.13)",
    innerRingStroke: "rgba(22, 78, 99, 0.10)",
    tickColor: "#164E63",
    arcSweepGrad: ["#22D3EE", "#0284C7", "#0369A1"],
    needleColor: "#082F49",
    tipColor: "#0284C7",
    statusChipBg: "rgba(255, 255, 255, 0.74)",
    statusChipBorder: "rgba(3, 105, 161, 0.12)",
    pillIconColor: "#0284C7",
    skyPillBg: "rgba(255, 255, 255, 0.88)",
    skyPillBorder: "rgba(3, 105, 161, 0.12)",
    segInactiveInk: "#164E63",
  },
  sunset: {
    mode: "sunset",
    ...HOME_LIGHT_SURFACE,
    ...HOME_STAGE_LIGHT_CHROME,
    stageGradient: ["#FFF1F2", "#FFE4E6", "#FDA4AF"],
    mistSolid: "#FFF1F2",
    mistMid: "rgba(255, 241, 242, 0.94)",
    mistFade: "rgba(255, 228, 230, 0)",
    pillScrolledBg: "rgba(255, 241, 242, 0.92)",
    glowHex: "#FB7185",
    heroKwColor: "#BE123C",
    heroUnitColor: "#881337",
    heroPrimaryInk: "#4C0519",
    heroMutedInk: "#881337",
    arcTrackStroke: "rgba(136, 19, 55, 0.13)",
    innerRingStroke: "rgba(136, 19, 55, 0.10)",
    tickColor: "#881337",
    arcSweepGrad: ["#FB7185", "#E11D48", "#BE123C"],
    needleColor: "#4C0519",
    tipColor: "#E11D48",
    statusChipBg: "rgba(255, 255, 255, 0.72)",
    statusChipBorder: "rgba(190, 18, 60, 0.12)",
    pillIconColor: "#E11D48",
    skyPillBorder: "rgba(190, 18, 60, 0.12)",
    segInactiveInk: "#881337",
  },
  thunderstorm: {
    mode: "thunderstorm",
    ...HOME_LIGHT_SURFACE,
    ...HOME_STAGE_DARK_CHROME,
    stageGradient: ["#090D16", "#172033", "#1E293B"],
    mistSolid: "#090D16",
    mistMid: "rgba(9, 13, 22, 0.94)",
    mistFade: "rgba(23, 32, 51, 0)",
    pillScrolledBg: "rgba(9, 13, 22, 0.92)",
    glowHex: "#FACC15",
    heroKwColor: "#FDE047",
    heroUnitColor: "#CBD5E1",
    heroPrimaryInk: "#FFFFFF",
    heroMutedInk: "#CBD5E1",
    arcTrackStroke: "rgba(255, 255, 255, 0.16)",
    innerRingStroke: "rgba(255, 255, 255, 0.12)",
    tickColor: "#FFFFFF",
    arcSweepGrad: ["#EAB308", "#FACC15", "#FDE047"],
    needleColor: "#FFFFFF",
    tipColor: "#FFFFFF",
    statusChipBg: "rgba(255, 255, 255, 0.14)",
    statusChipBorder: "rgba(255, 255, 255, 0.22)",
    pillIconColor: "#FACC15",
  },
  night: {
    mode: "night",
    ...HOME_LIGHT_SURFACE,
    ...HOME_STAGE_DARK_CHROME,
    stageGradient: ["#070B14", "#0F172A", "#1E293B"],
    mistSolid: "#070B14",
    mistMid: "rgba(7, 11, 20, 0.94)",
    mistFade: "rgba(15, 23, 42, 0)",
    pillScrolledBg: "rgba(7, 11, 20, 0.92)",
    glowHex: "#38BDF8",
    heroKwColor: "#FFFFFF",
    heroUnitColor: "#94A3B8",
    heroPrimaryInk: "#FFFFFF",
    heroMutedInk: "#94A3B8",
    arcTrackStroke: "rgba(255, 255, 255, 0.15)",
    innerRingStroke: "rgba(255, 255, 255, 0.11)",
    tickColor: "#FFFFFF",
    arcSweepGrad: ["#94A3B8", "#CBD5E1", "#E2E8F0"],
    needleColor: "#FFFFFF",
    tipColor: "#FFFFFF",
    statusChipBg: "rgba(255, 255, 255, 0.12)",
    statusChipBorder: "rgba(255, 255, 255, 0.22)",
    pillIconColor: "#C7D2FE",
  },
};

export function getHomeStageTheme(mode: AtmosphereMode = "sunny"): HomeStageThemeSpec {
  const norm = normalizeAtmosphereMode(mode);
  return HOME_STAGE_THEMES[norm] || HOME_STAGE_THEMES.sunny;
}

export const FONT_FAMILY = {
  en: {
    regular: "PlusJakartaSans_400Regular",
    medium: "PlusJakartaSans_500Medium",
    semibold: "PlusJakartaSans_600SemiBold",
    bold: "PlusJakartaSans_700Bold",
    extrabold: "PlusJakartaSans_800ExtraBold",
  },
  hi: {
    regular: "NotoSansDevanagari_400Regular",
    medium: "NotoSansDevanagari_500Medium",
    semibold: "NotoSansDevanagari_600SemiBold",
    bold: "NotoSansDevanagari_700Bold",
    extrabold: "NotoSansDevanagari_700Bold",
  },
} as const;

export type FontWeightRole = "regular" | "medium" | "semibold" | "bold" | "extrabold";

/**
 * Returns crisp font face with Devanagari-safe tracking (`letterSpacing: 0` in Hindi)
 * and clears `fontWeight` so Android never synthetic double-bolds custom `.ttf` faces.
 */
export function fontRole(lang: "en" | "hi", weight: FontWeightRole = "regular"): TextStyle {
  const family = FONT_FAMILY[lang]?.[weight] || FONT_FAMILY.en[weight];
  return lang === "hi"
    ? { fontFamily: family, fontWeight: undefined, letterSpacing: 0 }
    : { fontFamily: family, fontWeight: undefined };
}

/**
 * Pure tabular numerals style for numeric readouts (English figures).
 * Never sets `fontFamily` on mixed-language prose so Hindi Devanagari labels
 * stay in `NotoSansDevanagari` inside `SolarText`.
 */
export function numericFont(weight: FontWeightRole = "bold"): TextStyle {
  return {
    fontFamily: FONT_FAMILY.en[weight],
    fontWeight: undefined,
    fontVariant: ["tabular-nums"],
  };
}

export const TABULAR_NUMS: TextStyle = {
  fontVariant: ["tabular-nums"],
};

export const UX_RADII = {
  outer: 24,
  inner: 16,
  inset: 14,
  pill: 9999,
} as const;

export const UX_SPACE = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  screenGutter: 18,
  minTouch: 44,
  headerRowHeight: 40,
} as const;

/** Unified safe-area top padding so [EN | हिंदी] sits at the exact same Y coordinate across all 5 tabs */
export function getTabTopPadding(topInset: number): number {
  return Math.max(topInset + 10, 22);
}

/** Unified 5-role visual typography hierarchy (DesignCourse / Refactoring UI / Mizko) */
export const UX_TYPE = {
  display: { fontSize: 38, lineHeight: 42, fontWeight: "700" as const, letterSpacing: -1.0 },
  title: { fontSize: 28, lineHeight: 33, fontWeight: "700" as const, letterSpacing: -0.65 },
  cardVal: { fontSize: 18, lineHeight: 23, fontWeight: "600" as const, letterSpacing: -0.3 },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: "500" as const, letterSpacing: -0.15 },
  caption: { fontSize: 12.5, lineHeight: 17, fontWeight: "400" as const, letterSpacing: 0 },
  eyebrow: { fontSize: 12, lineHeight: 16, fontWeight: "600" as const, letterSpacing: 0.1 },
} as const;

export const UX_DOCK_DARK = {
  bg: "rgba(15, 23, 42, 0.84)",
  border: "rgba(255, 255, 255, 0.12)",
  divider: "rgba(255, 255, 255, 0.14)",
  label: "#94A3B8",
  value: "#FFFFFF",
  unit: "#CBD5E1",
  positive: "#6EE7B7",
} as const;
