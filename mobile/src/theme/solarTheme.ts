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
  accentGradient: ["#111827", "#064E3B"] as const,
  canvasGradient: ["#FAF9F4", "#FFFFFF", "#F4F7EF"],
  orbTopColor: "rgba(245, 158, 11, 0.14)",
  orbBottomColor: "rgba(16, 185, 129, 0.08)",
  orbTopHex: "#F59E0B",
  orbTopOpacity: 0.14,
  orbBottomHex: "#10B981",
  orbBottomOpacity: 0.08,
  heroGradient: ["#FFFFFF", "#F8F8F6", "#F2F3EF"],
  heroGlowColor: "rgba(245, 158, 11, 0.16)",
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

export function numericFont(weight: FontWeightRole = "bold"): TextStyle {
  return {
    fontFamily: FONT_FAMILY.en[weight],
    fontWeight: undefined,
    fontVariant: ["tabular-nums"],
  };
}

export const TABULAR_NUMS: TextStyle = {
  fontFamily: FONT_FAMILY.en.bold,
  fontWeight: undefined,
  fontVariant: ["tabular-nums"],
};
