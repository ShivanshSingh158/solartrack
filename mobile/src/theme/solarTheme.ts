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
  heroGradient: readonly [string, string, string];
  heroGlowColor: string;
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
  glassBg: "rgba(255, 255, 255, 0.78)",
  glassBorderTop: "rgba(255, 255, 255, 0.96)",
  glassBorderBottom: "rgba(17, 24, 39, 0.08)",
  surfaceSubtle: "rgba(241, 242, 239, 0.90)",
  hairline: "rgba(17, 24, 39, 0.08)",
  textPrimary: "#111827",
  textSecondary: "#4B5563",
  textMuted: "#6B7280",
  accentColor: "#111827",
  accentSoftBg: "rgba(17, 24, 39, 0.07)",
  accentGradient: ["#111827", "#1F2937"] as const,
  solarGoldColor: "#D97706",
  positiveColor: "#059669",
  warningColor: "#D97706",
  dangerColor: "#DC2626",
  pillText: "#FFFFFF",
  shadowColor: "#0F172A",
};

export const APPLE_OFFWHITE_LOGIN_PALETTE: AtmospherePalette = {
  mode: "sunny",
  ...APPLE_SOLAR_LIGHT_BASE,
  canvasGradient: ["#F6F6F3", "#FFFFFF", "#F1F2EE"],
  orbTopColor: "rgba(245, 158, 11, 0.12)",
  orbBottomColor: "rgba(16, 185, 129, 0.06)",
  heroGradient: ["#FFFFFF", "#F8F8F6", "#F2F3EF"],
  heroGlowColor: "rgba(245, 158, 11, 0.18)",
};

export const APPLE_MINT_LOGIN_PALETTE = APPLE_OFFWHITE_LOGIN_PALETTE;

function makePalette(
  mode: EffectiveAtmosphereMode,
  canvasGradient: readonly [string, string, string],
  orbTopColor: string,
  orbBottomColor: string
): AtmospherePalette {
  const sky = SKY_STAGE_THEMES[mode];
  return {
    mode,
    ...APPLE_SOLAR_LIGHT_BASE,
    canvasGradient,
    orbTopColor,
    orbBottomColor,
    heroGradient: sky.stageGradient,
    heroGlowColor: orbTopColor,
  };
}

export const PALETTES: Record<EffectiveAtmosphereMode, AtmospherePalette> = {
  sunny: makePalette("sunny", ["#F7F7F4", "#FFFFFF", "#F1F2EE"], "rgba(245, 158, 11, 0.13)", "rgba(17, 24, 39, 0.04)"),
  partly_cloudy: makePalette("partly_cloudy", ["#F5F7F6", "#FFFFFF", "#EFF3F4"], "rgba(147, 197, 253, 0.16)", "rgba(16, 185, 129, 0.06)"),
  cloudy: makePalette("cloudy", ["#F4F5F7", "#FAFAFB", "#ECEFF2"], "rgba(148, 163, 184, 0.16)", "rgba(17, 24, 39, 0.04)"),
  hazy: makePalette("hazy", ["#F8F5F1", "#FFFBF7", "#F2ECE4"], "rgba(249, 115, 22, 0.12)", "rgba(217, 119, 6, 0.06)"),
  showers: makePalette("showers", ["#F3F6FA", "#F8FAFC", "#EAEFF6"], "rgba(59, 130, 246, 0.12)", "rgba(14, 165, 233, 0.06)"),
  rainy: makePalette("rainy", ["#F1F5FA", "#F8FAFC", "#E6ECF5"], "rgba(37, 99, 235, 0.12)", "rgba(15, 23, 42, 0.05)"),
  thunderstorm: makePalette("thunderstorm", ["#F3F4F6", "#FAFAFC", "#ECEEF2"], "rgba(30, 41, 59, 0.10)", "rgba(250, 204, 21, 0.06)"),
  snow: makePalette("snow", ["#F4F8FB", "#FFFFFF", "#ECF4FA"], "rgba(165, 243, 252, 0.18)", "rgba(56, 189, 248, 0.07)"),
  sunset: makePalette("sunset", ["#F9F5F6", "#FFFDFD", "#F4ECEE"], "rgba(251, 113, 133, 0.12)", "rgba(245, 158, 11, 0.06)"),
  night: makePalette("night", ["#F5F5F7", "#FAFAFB", "#EFEFF2"], "rgba(30, 41, 59, 0.07)", "rgba(245, 158, 11, 0.05)"),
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

export const TABULAR_NUMS: TextStyle = {
  fontVariant: ["tabular-nums"],
};
