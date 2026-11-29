import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  View,
  StyleSheet,
  Animated,
  Easing,
  LayoutChangeEvent,
  Platform,
  useWindowDimensions,
} from "react-native";
import { Text } from "./SolarText";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import Svg, {
  Circle,
  Defs,
  Ellipse,
  LinearGradient as SvgGrad,
  Path,
  Polygon,
  RadialGradient,
  Stop,
  Line,
} from "react-native-svg";
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Moon,
  Snowflake,
  Sun,
} from "lucide-react-native";
import { OverviewWeatherHud } from "../api/solarClient";
import {
  AtmosphereMode,
  AtmospherePalette,
  EffectiveAtmosphereMode,
  SKY_STAGE_THEMES,
  TABULAR_NUMS,
  normalizeAtmosphereMode,
} from "../theme/solarTheme";
import { RollingNumber } from "./RollingNumber";
import { SkeletonBox } from "./SkeletonBox";
import { useAppLanguage } from "../context/LanguageContext";
import { useIsTabActive } from "../context/TabActiveContext";
import { useSolarSyncStatus } from "../context/SolarAppContext";
import { SKY_LABELS_BY_LANG, localizeWeatherCondition } from "../i18n/solarCopy";
import { formatDateTimeIST } from "../utils/indianFormat";

interface TachometerGaugeProps {
  currentKw: number;
  peakKw: number;
  peakTimeLabel: string;
  expectedKwNow?: number;
  performanceRatioPct?: number;
  maxCapacityKwp: number;
  isGenerating: boolean;
  isNight: boolean;
  dataState: "LIVE" | "ESTIMATED" | "CACHED" | "UNAVAILABLE";
  isCombined: boolean;
  plantCount: number;
  palette: AtmospherePalette;
  atmosphereMode?: AtmosphereMode;
  sunriseLabel?: string;
  sunsetLabel?: string;
  lastUpdateDate?: string;
  weather?: OverviewWeatherHud | null;
  loading?: boolean;
  isPreview?: boolean;
  active?: boolean;
}

const NIGHT_STARS = [
  { x: "7%", y: "13%", s: 2.2, p: 0, c: "#FFFDF7" },
  { x: "14%", y: "32%", s: 1.5, p: 1, c: "#BAE6FD" },
  { x: "22%", y: "10%", s: 2.6, p: 2, c: "#FEF08A" },
  { x: "29%", y: "25%", s: 1.5, p: 0, c: "#FFFFFF" },
  { x: "37%", y: "15%", s: 2.0, p: 1, c: "#FDE68A" },
  { x: "45%", y: "36%", s: 2.4, p: 2, c: "#E0F2FE" },
  { x: "52%", y: "11%", s: 1.8, p: 0, c: "#FFFFFF" },
  { x: "60%", y: "27%", s: 1.5, p: 1, c: "#FDE68A" },
  { x: "68%", y: "9%", s: 2.3, p: 2, c: "#FEF08A" },
  { x: "76%", y: "21%", s: 1.6, p: 0, c: "#BAE6FD" },
  { x: "84%", y: "13%", s: 2.4, p: 1, c: "#FFFFFF" },
  { x: "92%", y: "34%", s: 1.8, p: 2, c: "#FEF08A" },
  { x: "11%", y: "51%", s: 1.4, p: 1, c: "#E0F2FE" },
  { x: "26%", y: "44%", s: 1.7, p: 2, c: "#FFFDF7" },
  { x: "41%", y: "54%", s: 1.5, p: 0, c: "#FDE68A" },
  { x: "57%", y: "45%", s: 2.0, p: 1, c: "#FFFFFF" },
  { x: "73%", y: "49%", s: 1.4, p: 2, c: "#BAE6FD" },
  { x: "89%", y: "46%", s: 1.6, p: 0, c: "#FEF08A" },
];

const RAIN_DROPS = [
  { x: "8%", y: "6%", l: 16, p: 0 },
  { x: "16%", y: "22%", l: 20, p: 1 },
  { x: "24%", y: "10%", l: 15, p: 0 },
  { x: "32%", y: "28%", l: 22, p: 1 },
  { x: "41%", y: "4%", l: 18, p: 0 },
  { x: "49%", y: "18%", l: 21, p: 1 },
  { x: "57%", y: "8%", l: 17, p: 0 },
  { x: "65%", y: "24%", l: 19, p: 1 },
  { x: "74%", y: "12%", l: 16, p: 0 },
  { x: "82%", y: "20%", l: 22, p: 1 },
  { x: "90%", y: "7%", l: 17, p: 0 },
];

const SNOW_FLAKES = [
  { x: "10%", s: 3.5, p: 0 },
  { x: "20%", s: 4.5, p: 1 },
  { x: "31%", s: 3.0, p: 0 },
  { x: "43%", s: 5.0, p: 1 },
  { x: "54%", s: 3.8, p: 0 },
  { x: "66%", s: 4.2, p: 1 },
  { x: "77%", s: 3.2, p: 0 },
  { x: "88%", s: 4.6, p: 1 },
];

const DUST_MOTES = [
  { x: "14%", y: "20%", s: 3.2, p: 0 },
  { x: "28%", y: "38%", s: 2.4, p: 1 },
  { x: "44%", y: "18%", s: 3.5, p: 0 },
  { x: "58%", y: "34%", s: 2.6, p: 1 },
  { x: "72%", y: "24%", s: 3.0, p: 0 },
  { x: "86%", y: "40%", s: 2.2, p: 1 },
];

const TachometerLoopController: React.FC<{
  active: boolean;
  isNightStage: boolean;
  isRainMode: boolean;
  isSnowMode: boolean;
  mode: EffectiveAtmosphereMode;
  rotateAnim: Animated.Value;
  driftAnim: Animated.Value;
  dotPulse: Animated.Value;
  twinkleA: Animated.Value;
  twinkleB: Animated.Value;
  shootAnim: Animated.Value;
  fallA: Animated.Value;
  fallB: Animated.Value;
  lightningAnim: Animated.Value;
}> = React.memo(
  ({
    active,
    isNightStage,
    isRainMode,
    isSnowMode,
    mode,
    rotateAnim,
    driftAnim,
    dotPulse,
    twinkleA,
    twinkleB,
    shootAnim,
    fallA,
    fallB,
    lightningAnim,
  }) => {
    const isTabActive = useIsTabActive();
    const loopsActive = active && isTabActive;

    useEffect(() => {
      if (!loopsActive) {
        return;
      }

      rotateAnim.setValue(0);
      const spin = Animated.loop(
        Animated.timing(rotateAnim, {
          toValue: 1,
          duration: 24000,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      );
      spin.start();

      const drift = Animated.loop(
        Animated.sequence([
          Animated.timing(driftAnim, {
            toValue: 1,
            duration: 6000,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(driftAnim, {
            toValue: 0,
            duration: 6000,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      );
      drift.start();

      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(dotPulse, {
            toValue: 0.4,
            duration: 1200,
            useNativeDriver: true,
          }),
          Animated.timing(dotPulse, {
            toValue: 1,
            duration: 1200,
            useNativeDriver: true,
          }),
        ])
      );
      pulse.start();

      let twA: Animated.CompositeAnimation | null = null;
      let twB: Animated.CompositeAnimation | null = null;
      let shoot: Animated.CompositeAnimation | null = null;
      let fallLoopA: Animated.CompositeAnimation | null = null;
      let fallLoopB: Animated.CompositeAnimation | null = null;
      let thunderLoop: Animated.CompositeAnimation | null = null;

      if (isNightStage) {
        twA = Animated.loop(
          Animated.sequence([
            Animated.timing(twinkleA, { toValue: 1, duration: 1500, useNativeDriver: true }),
            Animated.timing(twinkleA, { toValue: 0.2, duration: 1500, useNativeDriver: true }),
          ])
        );
        twB = Animated.loop(
          Animated.sequence([
            Animated.timing(twinkleB, { toValue: 0.25, duration: 1900, useNativeDriver: true }),
            Animated.timing(twinkleB, { toValue: 1, duration: 1900, useNativeDriver: true }),
          ])
        );
        shoot = Animated.loop(
          Animated.sequence([
            Animated.delay(4500),
            Animated.timing(shootAnim, {
              toValue: 1,
              duration: 900,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.timing(shootAnim, { toValue: 0, duration: 0, useNativeDriver: true }),
            Animated.delay(2600),
          ])
        );
        twA.start();
        twB.start();
        shoot.start();
      }

      if (isRainMode || isSnowMode) {
        fallA.setValue(0);
        fallB.setValue(0.5);
        const durA = isSnowMode ? 3800 : 1050;
        const durB = isSnowMode ? 4600 : 1350;
        fallLoopA = Animated.loop(
          Animated.timing(fallA, {
            toValue: 1,
            duration: durA,
            easing: Easing.linear,
            useNativeDriver: true,
          })
        );
        fallLoopB = Animated.loop(
          Animated.timing(fallB, {
            toValue: 1,
            duration: durB,
            easing: Easing.linear,
            useNativeDriver: true,
          })
        );
        fallLoopA.start();
        fallLoopB.start();
      }

      if (mode === "thunderstorm") {
        thunderLoop = Animated.loop(
          Animated.sequence([
            Animated.delay(3400),
            Animated.timing(lightningAnim, { toValue: 1, duration: 90, useNativeDriver: true }),
            Animated.timing(lightningAnim, { toValue: 0, duration: 160, useNativeDriver: true }),
            Animated.timing(lightningAnim, { toValue: 0.75, duration: 70, useNativeDriver: true }),
            Animated.timing(lightningAnim, { toValue: 0, duration: 240, useNativeDriver: true }),
            Animated.delay(2200),
          ])
        );
        thunderLoop.start();
      }

      return () => {
        spin.stop();
        drift.stop();
        pulse.stop();
        twA?.stop();
        twB?.stop();
        shoot?.stop();
        fallLoopA?.stop();
        fallLoopB?.stop();
        thunderLoop?.stop();
      };
    }, [
      loopsActive,
      isNightStage,
      isRainMode,
      isSnowMode,
      mode,
      rotateAnim,
      driftAnim,
      dotPulse,
      twinkleA,
      twinkleB,
      shootAnim,
      fallA,
      fallB,
      lightningAnim,
    ]);

    return null;
  }
);

interface TachometerSyncHeaderProps {
  isNightStage: boolean;
  isPreview: boolean;
  skyLabel: string;
  skyDotColor: string;
  labelColor: string;
  mutedColor: string;
  isDarkTheme: boolean;
  dataState: "LIVE" | "ESTIMATED" | "CACHED" | "UNAVAILABLE";
  isCombined: boolean;
  plantCount: number;
  plantsLabel: string;
  lastUpdateDate?: string;
  dotPulse: Animated.Value;
}

const TachometerSyncHeader = React.memo<TachometerSyncHeaderProps>(
  ({
    isNightStage,
    isPreview,
    skyLabel,
    skyDotColor,
    labelColor,
    mutedColor,
    isDarkTheme,
    dataState,
    isCombined,
    plantCount,
    plantsLabel,
    lastUpdateDate,
    dotPulse,
  }) => {
    const { lang, copy } = useAppLanguage();
    const { isSyncing, isOffline, isDeviceOffline, lastSyncedAtMs } = useSolarSyncStatus();

    const statusLabelTop = isPreview
      ? skyLabel
      : isDeviceOffline
      ? dataState === "ESTIMATED" && !isNightStage
        ? lang === "hi" ? "ऑफलाइन · अनुमान" : "Offline · Estimated"
        : copy.common.offlineSaved
      : isOffline
      ? isSyncing
        ? copy.common.updating
        : copy.common.reconnecting
      : isNightStage
      ? skyLabel
      : dataState === "LIVE"
      ? lang === "hi" ? "ताज़ा पावर" : "Live Power"
      : dataState === "ESTIMATED"
      ? lang === "hi" ? "मशीन ऑफलाइन · अनुमान" : "Offline · Estimated"
      : dataState === "CACHED"
      ? isSyncing
        ? copy.common.updating
        : copy.common.offlineSaved
      : isSyncing
      ? copy.common.updating
      : lang === "hi" ? "सोलर पावर" : "Solar Power";

    const topDotColor = isPreview
      ? skyDotColor
      : isOffline || isDeviceOffline || dataState === "ESTIMATED" || dataState === "CACHED"
      ? "#D97706"
      : isNightStage
      ? "#94A3B8"
      : dataState === "LIVE"
      ? isDarkTheme
        ? "#34D399"
        : "#10B981"
      : skyDotColor;

    const cleanLastUpdate = (lastUpdateDate || "").trim();
    const isFreshRelativeLabel = /^(just now|अभी)$/i.test(cleanLastUpdate);
    const isStaleSync =
      lastSyncedAtMs != null && (isOffline || Date.now() - lastSyncedAtMs > 180_000);

    const timeText = isPreview
      ? cleanLastUpdate || copy.common.connecting
      : !cleanLastUpdate
      ? lastSyncedAtMs
        ? `${copy.common.savedDataPrefix} ${formatDateTimeIST(lastSyncedAtMs)}`
        : isDeviceOffline
        ? copy.common.offlineSaved
        : isOffline
        ? copy.common.reconnecting
        : copy.common.connecting
      : isStaleSync && isFreshRelativeLabel && lastSyncedAtMs
      ? `${copy.common.savedDataPrefix} ${formatDateTimeIST(lastSyncedAtMs)}`
      : cleanLastUpdate;

    return (
      <View style={styles.topRow}>
        <View style={styles.statusRow}>
          <Animated.View
            style={[
              styles.statusDot,
              {
                backgroundColor: topDotColor,
                opacity: isNightStage || isDeviceOffline ? 0.85 : dotPulse,
              },
            ]}
          />
          <Text style={[styles.statusText, { color: labelColor }]}>{statusLabelTop}</Text>
        </View>

        <Text style={[styles.syncTimeText, { color: mutedColor }]} numberOfLines={1}>
          {isCombined ? `${plantCount} ${plantsLabel} · ` : ""}
          {timeText}
        </Text>
      </View>
    );
  }
);

export const TachometerGauge: React.FC<TachometerGaugeProps> = React.memo(
  ({
    currentKw,
    peakKw,
    peakTimeLabel,
    expectedKwNow = 0,
    performanceRatioPct = 0,
    maxCapacityKwp,
    isGenerating: _isGenerating,
    isNight,
    dataState,
    isCombined,
    plantCount,
    palette,
    atmosphereMode,
    sunriseLabel = "6:35 AM",
    sunsetLabel = "5:25 PM",
    lastUpdateDate,
    weather,
    loading = false,
    isPreview = false,
    active = true,
  }) => {
    const mode: EffectiveAtmosphereMode = normalizeAtmosphereMode(
      atmosphereMode || (isNight ? "night" : palette.mode)
    );
    const sky = SKY_STAGE_THEMES[mode];
    const isNightStage = mode === "night";
    const isDarkTheme = sky.isDarkStage; // Both `night` and `thunderstorm` use dark frosted HUD
    const isRainMode = mode === "rainy" || mode === "showers" || mode === "thunderstorm";
    const isSnowMode = mode === "snow";
    const isHazyMode = mode === "hazy";
    const hasClouds =
      mode === "partly_cloudy" ||
      mode === "cloudy" ||
      mode === "showers" ||
      mode === "rainy" ||
      mode === "thunderstorm";

    // Preview mode lets user inspect daytime sky scenes with sample physics even at night;
    // Live Auto mode prefers hardware reading, or displays calibrated Satellite Estimate when offline in daytime.
    const effectiveKw = isPreview
      ? sky.sampleKw
      : isNightStage
      ? 0
      : currentKw > 0.01
      ? currentKw
      : dataState === "ESTIMATED" && expectedKwNow > 0.01
      ? expectedKwNow
      : 0;
    const isEstimatedActive =
      !isNightStage && !isPreview && dataState === "ESTIMATED" && effectiveKw > 0.01;
    const effectiveTemp = isPreview && isNight && !isNightStage ? sky.sampleTempC : weather?.tempC;
    const effectiveHumidity =
      isPreview && isNight && !isNightStage ? sky.sampleHumidity : weather?.humidityPct;
    const effectiveWind =
      isPreview && isNight && !isNightStage ? sky.sampleWind : weather?.windKmh;
    const effectiveSunStrength = isNightStage
      ? 0
      : isPreview && isNight
      ? sky.sampleDni
      : weather?.sunStrengthWm2;
    const { lang, copy } = useAppLanguage();
    const { width: winWidth } = useWindowDimensions();
    const narrowScreen = winWidth < 365;
    const gCopy = copy.gauge;
    const skyText = SKY_LABELS_BY_LANG[lang][mode];
    const rawCondLower = String(weather?.condition || "").toLowerCase();
    const effectiveCondition = isPreview
      ? skyText.defaultCondition
      : mode === "hazy" && (!rawCondLower || rawCondLower.includes("clear") || rawCondLower.includes("sunny"))
      ? skyText.defaultCondition
      : localizeWeatherCondition(weather?.condition, lang) || skyText.defaultCondition;

    const cap = Math.max(0.5, maxCapacityKwp || 3);
    const ratio = isNightStage ? 0 : Math.min(1, Math.max(0, effectiveKw / cap));
    const markerPct = Math.max(2, Math.min(97, Math.round(ratio * 100)));
    const [trackWidth, setTrackWidth] = useState(0);
    const markerAnim = useRef(new Animated.Value(markerPct / 100)).current;

    useEffect(() => {
      Animated.spring(markerAnim, {
        toValue: markerPct / 100,
        stiffness: 210,
        damping: 24,
        mass: 0.9,
        useNativeDriver: true,
      }).start();
    }, [markerPct, markerAnim]);

    const handleTrackLayout = useCallback((e: LayoutChangeEvent) => {
      const w = e.nativeEvent.layout.width;
      if (w > 0) setTrackWidth(w);
    }, []);

    // Native UI-thread animations across all 10 modes
    const rotateAnim = useRef(new Animated.Value(0)).current;
    const driftAnim = useRef(new Animated.Value(0)).current;
    const twinkleA = useRef(new Animated.Value(0.3)).current;
    const twinkleB = useRef(new Animated.Value(0.85)).current;
    const shootAnim = useRef(new Animated.Value(0)).current;
    const dotPulse = useRef(new Animated.Value(1)).current;
    const fallA = useRef(new Animated.Value(0)).current;
    const fallB = useRef(new Animated.Value(0.5)).current;
    const lightningAnim = useRef(new Animated.Value(0)).current;

    const sunSpinDeg = rotateAnim.interpolate({
      inputRange: [0, 1],
      outputRange: ["0deg", "360deg"],
    });
    const cloudShiftX = driftAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [-8, 10],
    });
    const cloudShiftSlowX = driftAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [6, -6],
    });
    const hazeFade = driftAnim.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [0.32, 0.72, 0.32],
    });
    const shootTranslateX = shootAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [-28, 34],
    });
    const shootTranslateY = shootAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [-14, 18],
    });
    const shootOpacity = shootAnim.interpolate({
      inputRange: [0, 0.15, 0.75, 1],
      outputRange: [0, 1, 0.9, 0],
    });
    const dropYA = fallA.interpolate({ inputRange: [0, 1], outputRange: [-20, 140] });
    const dropYB = fallB.interpolate({ inputRange: [0, 1], outputRange: [-30, 145] });
    const ambientFlashOpacity = lightningAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [0, 0.28],
    });

    const aqiBadgeColors = (() => {
      const aqi = weather?.usAqi;
      if (aqi == null) {
        return {
          dot: "#94A3B8",
          text: isDarkTheme ? "#CBD5E1" : "#475569",
          bg: isDarkTheme ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.055)",
        };
      }
      if (aqi <= 80) {
        return {
          dot: "#10B981",
          text: isDarkTheme ? "#6EE7B7" : "#065F46",
          bg: isDarkTheme ? "rgba(16,185,129,0.16)" : "rgba(16,185,129,0.12)",
        };
      }
      if (aqi <= 160) {
        return {
          dot: "#D97706",
          text: isDarkTheme ? "#FCD34D" : "#92400E",
          bg: isDarkTheme ? "rgba(245,158,11,0.14)" : "rgba(245,158,11,0.12)",
        };
      }
      return {
        dot: "#D97706",
        text: isDarkTheme ? "#FDA4AF" : "#475569",
        bg: isDarkTheme ? "rgba(255,255,255,0.10)" : "rgba(15,23,42,0.06)",
      };
    })();

    return (
      <LinearGradient
        colors={sky.stageGradient}
        locations={[0, 0.52, 1]}
        start={{ x: 0.05, y: 0 }}
        end={{ x: 0.95, y: 1 }}
        style={[
          styles.stageCard,
          {
            borderColor: isDarkTheme ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.94)",
            shadowColor: palette.shadowColor,
          },
        ]}
      >
        <TachometerLoopController
          active={active}
          isNightStage={isNightStage}
          isRainMode={isRainMode}
          isSnowMode={isSnowMode}
          mode={mode}
          rotateAnim={rotateAnim}
          driftAnim={driftAnim}
          dotPulse={dotPulse}
          twinkleA={twinkleA}
          twinkleB={twinkleB}
          shootAnim={shootAnim}
          fallA={fallA}
          fallB={fallB}
          lightningAnim={lightningAnim}
        />
        {/* Ambient Thunderstorm Lightning Card Flash Overlay */}
        {mode === "thunderstorm" && (
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: "#FFFFFF", opacity: ambientFlashOpacity },
            ]}
          />
        )}

        {/* Ambient Layer 1: Night Multi-Color Starfield & Shooting Star */}
        {isNightStage && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {NIGHT_STARS.map((st, idx) => (
              <Animated.View
                key={idx}
                style={[
                  styles.starDot,
                  {
                    left: st.x as any,
                    top: st.y as any,
                    width: st.s,
                    height: st.s,
                    borderRadius: st.s,
                    backgroundColor: st.c,
                    opacity: st.p === 0 ? twinkleA : st.p === 1 ? twinkleB : 0.72,
                  },
                ]}
              />
            ))}
            <Animated.View
              style={[
                styles.shootingStarWrap,
                {
                  opacity: shootOpacity,
                  transform: [
                    { translateX: shootTranslateX },
                    { translateY: shootTranslateY },
                    { rotate: "28deg" },
                  ],
                },
              ]}
            >
              <LinearGradient
                colors={["rgba(255,255,255,0)", "#FFFFFF"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.shootingTail}
              />
              <View style={styles.shootingHead} />
            </Animated.View>
          </View>
        )}

        {/* Ambient Layer 2: Multi-Layer Drifting Background Clouds (Partly Cloudy / Cloudy / Rain / Storm) */}
        {hasClouds && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Animated.View
              style={[
                styles.bgCloudWrapTop,
                { transform: [{ translateX: cloudShiftSlowX }], opacity: mode === "partly_cloudy" ? 0.35 : 0.52 },
              ]}
            >
              <Svg width={150} height={54} viewBox="0 0 180 65">
                <Path
                  d="M22 52 H148 C160 52 168 44 168 35 C168 25 160 19 150 19 C145 9 132 4 118 6 C106 2 88 4 78 13 C66 10 52 14 45 24 C32 23 20 31 18 41 C16 48 18 52 22 52 Z"
                  fill={mode === "thunderstorm" ? "#334155" : isRainMode ? "#94A3B8" : "#FFFFFF"}
                />
              </Svg>
            </Animated.View>
          </View>
        )}

        {/* Ambient Layer 3: Rain Streaks Curtain (Showers / Rainy / Thunderstorm) */}
        {isRainMode && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {RAIN_DROPS.map((d, idx) => (
              <Animated.View
                key={idx}
                style={[
                  styles.rainStreak,
                  {
                    left: d.x as any,
                    top: d.y as any,
                    height: d.l,
                    backgroundColor: mode === "thunderstorm" ? "#BAE6FD" : "#FFFFFF",
                    opacity: mode === "showers" ? 0.55 : 0.72,
                    transform: [
                      { translateY: d.p === 0 ? dropYA : dropYB },
                      { rotate: "14deg" },
                    ],
                  },
                ]}
              />
            ))}
          </View>
        )}

        {/* Ambient Layer 4: Drifting Snow Particles (Snow mode) */}
        {isSnowMode && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {SNOW_FLAKES.map((sf, idx) => (
              <Animated.View
                key={idx}
                style={[
                  styles.snowParticle,
                  {
                    left: sf.x as any,
                    width: sf.s,
                    height: sf.s,
                    borderRadius: sf.s,
                    transform: [
                      { translateY: sf.p === 0 ? dropYA : dropYB },
                      { translateX: sf.p === 0 ? cloudShiftX : cloudShiftSlowX },
                    ],
                  },
                ]}
              />
            ))}
          </View>
        )}

        {/* Ambient Layer 5: Floating Dust Motes (Hazy mode) */}
        {isHazyMode && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {DUST_MOTES.map((dm, idx) => (
              <Animated.View
                key={idx}
                style={[
                  styles.dustMote,
                  {
                    left: dm.x as any,
                    top: dm.y as any,
                    width: dm.s,
                    height: dm.s,
                    borderRadius: dm.s,
                    opacity: hazeFade,
                    transform: [{ translateX: dm.p === 0 ? cloudShiftX : cloudShiftSlowX }],
                  },
                ]}
              />
            ))}
          </View>
        )}

        {/* Rooftop City Skyline Silhouette */}
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.skylineWrap}
        >
          <Svg width="100%" height={42} viewBox="0 0 1000 55" preserveAspectRatio="none">
            <Path
              d="M0 55 L0 42 L25 42 L25 32 L50 32 L50 42 L68 42 L68 20 L85 20 L85 16 L100 16 L100 20 L118 20 L118 42 L150 42 L150 30 L175 30 L185 14 L195 30 L220 30 L220 42 L255 42 L255 24 L290 24 L290 42 L330 42 L330 18 L345 12 L360 18 L360 42 L405 42 L405 28 L440 28 L440 42 L485 42 L485 22 L515 22 L515 35 L545 35 L545 42 L580 42 L580 15 L605 15 L605 25 L625 25 L625 42 L670 42 L670 28 L715 28 L715 42 L765 42 L765 20 L785 8 L805 20 L805 42 L845 42 L845 26 L880 26 L880 42 L915 42 L915 22 L955 22 L955 42 L1000 42 L1000 55 Z"
              fill={isDarkTheme ? "#E2E8F0" : "#0F172A"}
              opacity={isDarkTheme ? 0.08 : 0.07}
            />
          </Svg>
        </View>

        {/* Top Bar: Live Status & Last Updated */}
        <TachometerSyncHeader
          isNightStage={isNightStage}
          isPreview={isPreview}
          skyLabel={skyText.label}
          skyDotColor={sky.dotColor}
          labelColor={sky.labelColor}
          mutedColor={sky.mutedColor}
          isDarkTheme={isDarkTheme}
          dataState={dataState}
          isCombined={isCombined}
          plantCount={plantCount}
          plantsLabel={gCopy.plantsLabel}
          lastUpdateDate={lastUpdateDate}
          dotPulse={dotPulse}
        />

        {/* Main Hero Row: kW Readout Left + All 10 Animated Sky Artworks Right */}
        <View style={styles.heroSplit}>
          <View style={styles.heroLeft}>
            {loading && !isPreview ? (
              <SkeletonBox
                width={154}
                height={42}
                borderRadius={12}
                isDark={isDarkTheme}
                style={{ marginVertical: 4 }}
              />
            ) : (
              <View style={styles.kwLine}>
                <RollingNumber
                  prefix={isEstimatedActive ? "~" : ""}
                  value={effectiveKw.toFixed(2)}
                  style={[
                    styles.heroKw,
                    narrowScreen && { fontSize: 35, lineHeight: 40 },
                    { color: isDarkTheme ? "#FFFFFF" : "#0F172A" },
                  ]}
                  suffix=" kW"
                  suffixStyle={[styles.heroUnit, { color: isDarkTheme ? "#CBD5E1" : "#52627A" }]}
                />
              </View>
            )}

            <View style={styles.subMetaRow}>
              <Text
                style={[styles.subMetaText, TABULAR_NUMS, { color: isDarkTheme ? "#E2E8F0" : "#334155" }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                {skyText.label} ·{" "}
                {isNightStage
                  ? `${gCopy.sunRises} ${sunriseLabel}`
                  : isPreview
                  ? `${gCopy.estPeak} ~${sky.sampleKw.toFixed(1)} kW`
                  : `${gCopy.peakTodayPrefix} ${peakKw.toFixed(2)} kW`}
              </Text>
              {!isNightStage && !isPreview ? (
                <Text
                  style={[styles.subMetaSecondary, TABULAR_NUMS, { color: isDarkTheme ? "#CBD5E1" : "#475569" }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                >
                  {gCopy.setsWord} {sunsetLabel}
                </Text>
              ) : null}
              {!isNightStage && !isPreview && expectedKwNow > 0.05 && performanceRatioPct > 0 ? (
                <Text
                  style={[
                    styles.skyModelCheckText,
                    TABULAR_NUMS,
                    {
                      color:
                        performanceRatioPct >= 85
                          ? isDarkTheme
                            ? "#6EE7B7"
                            : "#047857"
                          : isDarkTheme
                          ? "#FDE68A"
                          : "#92400E",
                    },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                >
                  {gCopy.ofExpectedPrefix} {performanceRatioPct}% {gCopy.ofExpectedMid}
                  {expectedKwNow.toFixed(1)} {gCopy.ofExpectedEnd}
                </Text>
              ) : null}
            </View>
          </View>

          {/* Animated Celestial Artwork Switcher across ALL 10 Modes */}
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.artworkBox, narrowScreen && { width: 72, height: 68 }]}
          >
            {mode === "night" && (
              <View style={styles.artworkInner}>
                <Svg width={82} height={74} viewBox="0 0 88 80">
                  <Defs>
                    <RadialGradient id="moonGlow" cx="48%" cy="42%" r="50%">
                      <Stop offset="0%" stopColor="#FEF08A" stopOpacity="0.34" />
                      <Stop offset="100%" stopColor="#FEF08A" stopOpacity="0" />
                    </RadialGradient>
                  </Defs>
                  <Circle cx="44" cy="30" r="28" fill="url(#moonGlow)" />
                  <Path
                    d="M44 12 A22 22 0 1 0 70 50 A18 18 0 1 1 44 12 Z"
                    fill="#FEF08A"
                  />
                  <Ellipse cx="34" cy="34" rx="2.5" ry="2" fill="#D97706" opacity="0.28" />
                  <Ellipse cx="41" cy="46" rx="2" ry="1.5" fill="#D97706" opacity="0.25" />
                </Svg>
                <Animated.View style={[styles.cloudOverlay, { transform: [{ translateX: cloudShiftX }] }]}>
                  <Svg width={66} height={36} viewBox="0 0 66 36">
                    <Path
                      d="M16 30 H50 C56 30 60 26 60 21 C60 16 56 13 51 13 C49 7 43 4 37 4 C29 4 23 9 22 15 C16 15 10 19 10 24 C10 28 13 30 16 30 Z"
                      fill="#1E293B"
                      stroke="rgba(254, 240, 138, 0.35)"
                      strokeWidth="1"
                    />
                  </Svg>
                </Animated.View>
              </View>
            )}

            {mode === "sunny" && (
              <View style={styles.artworkInner}>
                <Animated.View style={{ transform: [{ rotate: sunSpinDeg }] }}>
                  <Svg width={84} height={84} viewBox="0 0 100 100">
                    <Defs>
                      <RadialGradient id="sunHalo" cx="50%" cy="50%" r="50%">
                        <Stop offset="0%" stopColor="#FFFBEB" stopOpacity="0.7" />
                        <Stop offset="60%" stopColor="#F59E0B" stopOpacity="0.25" />
                        <Stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
                      </RadialGradient>
                    </Defs>
                    <Circle cx="50" cy="50" r="46" fill="url(#sunHalo)" />
                    {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
                      const a1 = ((deg - 5) * Math.PI) / 180;
                      const a2 = ((deg + 5) * Math.PI) / 180;
                      const x1 = 50 + Math.cos(a1) * 44;
                      const y1 = 50 + Math.sin(a1) * 44;
                      const x2 = 50 + Math.cos(a2) * 44;
                      const y2 = 50 + Math.sin(a2) * 44;
                      return (
                        <Polygon
                          key={deg}
                          points={`50,50 ${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`}
                          fill="#FEF08A"
                          opacity="0.35"
                        />
                      );
                    })}
                    {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
                      const r = (deg * Math.PI) / 180;
                      return (
                        <Line
                          key={`t_${deg}`}
                          x1={50 + Math.cos(r) * 23}
                          y1={50 + Math.sin(r) * 23}
                          x2={50 + Math.cos(r) * 30}
                          y2={50 + Math.sin(r) * 30}
                          stroke="#D97706"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                        />
                      );
                    })}
                    <Circle cx="50" cy="50" r="18" fill="#F59E0B" />
                    <Path d="M40 43 A14 14 0 0 1 56 36" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
                  </Svg>
                </Animated.View>
                <Animated.View style={[styles.cloudOverlay, { transform: [{ translateX: cloudShiftX }], opacity: 0.9 }]}>
                  <Svg width={56} height={30} viewBox="0 0 66 36">
                    <Path
                      d="M14 30 H52 C57 30 61 26 61 21 C61 16 57 13 52 13 C50 7 43 4 37 4 C29 4 23 9 22 15 C15 15 10 19 10 24 C10 28 12 30 14 30 Z"
                      fill="#FFFFFF"
                      stroke="#FEF08A"
                      strokeWidth="1.2"
                    />
                  </Svg>
                </Animated.View>
              </View>
            )}

            {(mode === "partly_cloudy" || mode === "cloudy") && (
              <View style={styles.artworkInner}>
                <Svg width={84} height={74} viewBox="0 0 84 74">
                  <Circle
                    cx="32"
                    cy="24"
                    r={mode === "partly_cloudy" ? 16 : 13}
                    fill="#F59E0B"
                    opacity={mode === "partly_cloudy" ? 0.95 : 0.65}
                  />
                </Svg>
                <Animated.View style={[styles.cloudOverlay, { transform: [{ translateX: cloudShiftX }] }]}>
                  <Svg width={78} height={46} viewBox="0 0 80 48">
                    <Path
                      d="M16 40 H62 C70 40 76 34 76 27 C76 20 70 15 63 15 C59 7 50 3 41 4 C31 4 24 11 22 20 C14 20 8 25 8 32 C8 37 12 40 16 40 Z"
                      fill="#FFFFFF"
                      stroke={mode === "partly_cloudy" ? "#FEF08A" : "#CBD5E1"}
                      strokeWidth="1.4"
                    />
                  </Svg>
                </Animated.View>
              </View>
            )}

            {mode === "hazy" && (
              <View style={styles.artworkInner}>
                <Svg width={80} height={72} viewBox="0 0 80 72">
                  <Circle cx="40" cy="30" r="26" fill="#FDBA74" opacity="0.45" />
                  <Circle cx="40" cy="30" r="17" fill="#EA580C" opacity="0.88" />
                </Svg>
                <Animated.View style={[styles.cloudOverlay, { transform: [{ translateX: cloudShiftX }], opacity: hazeFade }]}>
                  <Svg width={76} height={36} viewBox="0 0 76 36">
                    <Path d="M8 10 H62 M16 20 H70 M10 30 H58" stroke="#EA580C" strokeWidth="3.5" strokeLinecap="round" opacity="0.55" />
                  </Svg>
                </Animated.View>
              </View>
            )}

            {mode === "sunset" && (
              <View style={styles.artworkInner}>
                <Svg width={84} height={74} viewBox="0 0 84 74">
                  <Circle cx="44" cy="28" r="24" fill="#F59E0B" opacity="0.28" />
                  <Circle cx="44" cy="28" r="16" fill="#F97316" />
                </Svg>
                <Animated.View style={[styles.cloudOverlay, { transform: [{ translateX: cloudShiftX }] }]}>
                  <Svg width={76} height={42} viewBox="0 0 76 42">
                    <Defs>
                      <SvgGrad id="sunsetCloudGrad" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0%" stopColor="#FFFBEB" />
                        <Stop offset="55%" stopColor="#FED7AA" />
                        <Stop offset="100%" stopColor="#FB7185" />
                      </SvgGrad>
                    </Defs>
                    <Path
                      d="M14 36 H60 C67 36 72 31 72 25 C72 19 67 15 60 15 C57 8 49 4 41 5 C32 5 25 11 23 18 C16 18 10 23 10 29 C10 33 12 36 14 36 Z"
                      fill="url(#sunsetCloudGrad)"
                      stroke="#FEF08A"
                      strokeWidth="1.5"
                    />
                  </Svg>
                </Animated.View>
              </View>
            )}

            {(mode === "showers" || mode === "rainy") && (
              <View style={styles.artworkInner}>
                <Svg width={84} height={76} viewBox="0 0 84 76">
                  {mode === "showers" && <Circle cx="28" cy="20" r="12" fill="#F59E0B" />}
                  <Path
                    d="M16 42 H64 C71 42 76 37 76 31 C76 25 71 20 65 20 C62 12 54 8 45 9 C36 9 29 15 27 23 C19 23 13 28 13 34 C13 39 15 42 16 42 Z"
                    fill="#334155"
                    stroke="rgba(255,255,255,0.22)"
                    strokeWidth="1"
                  />
                  <Line x1="28" y1="48" x2="24" y2="62" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" />
                  <Line x1="42" y1="50" x2="38" y2="64" stroke="#E0F2FE" strokeWidth="2.4" strokeLinecap="round" />
                  <Line x1="56" y1="48" x2="52" y2="62" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" />
                </Svg>
              </View>
            )}

            {mode === "thunderstorm" && (
              <View style={styles.artworkInner}>
                <Animated.View style={{ transform: [{ translateX: cloudShiftX }] }}>
                  <Svg width={84} height={78} viewBox="0 0 84 78">
                    <Path
                      d="M16 40 H64 C71 40 76 35 76 29 C76 23 71 18 65 18 C62 10 54 6 45 7 C36 7 29 13 27 21 C19 21 13 26 13 32 C13 37 15 40 16 40 Z"
                      fill="#1E293B"
                      stroke="rgba(250, 204, 21, 0.55)"
                      strokeWidth="1.2"
                    />
                    <Path
                      d="M46 38 L37 54 L47 54 L38 72"
                      stroke="#FDE047"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  </Svg>
                </Animated.View>
              </View>
            )}

            {mode === "snow" && (
              <View style={styles.artworkInner}>
                <Animated.View style={{ transform: [{ translateX: cloudShiftX }] }}>
                  <Svg width={84} height={76} viewBox="0 0 84 76">
                    <Path
                      d="M16 42 H64 C71 42 76 37 76 31 C76 25 71 20 65 20 C62 12 54 8 45 9 C36 9 29 15 27 23 C19 23 13 28 13 34 C13 39 15 42 16 42 Z"
                      fill="#FFFFFF"
                      stroke="#BAE6FD"
                      strokeWidth="1.2"
                    />
                    <Path d="M28 52 V62 M23 57 H33" stroke="#0284C7" strokeWidth="1.8" strokeLinecap="round" />
                    <Circle cx="44" cy="58" r="3" fill="#38BDF8" />
                    <Path d="M58 52 V62 M53 57 H63" stroke="#0284C7" strokeWidth="1.8" strokeLinecap="round" />
                  </Svg>
                </Animated.View>
              </View>
            )}
          </View>
        </View>

        {/* Website Spectrum Gradient Track (smooth GPU-accelerated needle & mask spring) */}
        <View style={styles.spectrumSection}>
          <View style={styles.trackContainer} onLayout={handleTrackLayout}>
            <View style={styles.trackClip}>
              <LinearGradient
                colors={["#94A3B8", "#F59E0B", "#10B981"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.spectrumBar}
              />
              {trackWidth > 0 ? (
                <Animated.View
                  style={[
                    styles.trackDimMask,
                    {
                      left: 0,
                      width: trackWidth,
                      backgroundColor: isDarkTheme
                        ? "rgba(255, 255, 255, 0.14)"
                        : "rgba(17, 24, 39, 0.10)",
                      transform: [
                        {
                          translateX: markerAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, trackWidth],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              ) : (
                <View
                  style={[
                    styles.trackDimMask,
                    {
                      right: 0,
                      width: `${100 - markerPct}%`,
                      backgroundColor: isDarkTheme
                        ? "rgba(255, 255, 255, 0.14)"
                        : "rgba(17, 24, 39, 0.10)",
                    },
                  ]}
                />
              )}
            </View>
            {trackWidth > 0 ? (
              <Animated.View
                style={[
                  styles.markerDot,
                  {
                    left: 0,
                    borderColor: sky.needleColor,
                    transform: [
                      {
                        translateX: markerAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, trackWidth],
                        }),
                      },
                    ],
                  },
                ]}
              />
            ) : (
              <View
                style={[
                  styles.markerDot,
                  {
                    left: `${markerPct}%`,
                    borderColor: sky.needleColor,
                  },
                ]}
              />
            )}
          </View>
          <View style={styles.trackScaleRow}>
            <Text style={[styles.trackScaleText, TABULAR_NUMS, { color: sky.mutedColor }]}>
              0 kW
            </Text>
            <Text style={[styles.trackScaleText, TABULAR_NUMS, { color: sky.mutedColor }]}>
              {cap.toFixed(2)} {gCopy.sizeLabel}
            </Text>
          </View>
        </View>

        {/* Compact Frosted Glass Weather & Air Quality HUD */}
        <View
          style={[
            styles.wxHudCard,
            {
              backgroundColor: isDarkTheme
                ? "rgba(15, 23, 42, 0.62)"
                : "rgba(255, 255, 255, 0.72)",
              borderColor: isDarkTheme
                ? "rgba(255, 255, 255, 0.14)"
                : "rgba(255, 255, 255, 0.94)",
            },
          ]}
        >
          {Platform.OS === "ios" && (
            <BlurView
              intensity={45}
              tint={isDarkTheme ? "dark" : "light"}
              style={StyleSheet.absoluteFill}
            />
          )}

          <View style={styles.wxTopRow}>
            <View style={styles.wxMainLeft}>
              <View
                style={[
                  styles.wxIconBadge,
                  {
                    backgroundColor: isDarkTheme
                      ? "rgba(255, 255, 255, 0.10)"
                      : "rgba(17, 24, 39, 0.06)",
                  },
                ]}
              >
                {mode === "night" ? (
                  <Moon size={16} color="#FDE047" />
                ) : mode === "thunderstorm" ? (
                  <CloudLightning size={16} color="#FACC15" />
                ) : mode === "snow" ? (
                  <Snowflake size={16} color="#0284C7" />
                ) : mode === "rainy" || mode === "showers" ? (
                  <CloudRain size={16} color="#0284C7" />
                ) : mode === "cloudy" ? (
                  <Cloud size={16} color={isDarkTheme ? "#94A3B8" : "#475569"} />
                ) : mode === "partly_cloudy" ? (
                  <CloudSun size={16} color="#D97706" />
                ) : mode === "hazy" ? (
                  <CloudFog size={16} color="#EA580C" />
                ) : (
                  <Sun size={16} color="#D97706" />
                )}
              </View>

              {loading && !weather && !isPreview ? (
                <SkeletonBox width={96} height={22} borderRadius={6} isDark={isDarkTheme} />
              ) : (
                <View style={styles.wxTempLine}>
                  <RollingNumber
                    value={effectiveTemp != null ? `${Math.round(effectiveTemp)}°C` : "--"}
                    style={[styles.wxTempNum, { color: isDarkTheme ? "#FFFFFF" : "#111827" }]}
                  />
                  <Text
                    style={[
                      styles.wxCondText,
                      { color: isDarkTheme ? "#CBD5E1" : "#374151" },
                    ]}
                    numberOfLines={1}
                  >
                    {effectiveCondition}
                  </Text>
                </View>
              )}
            </View>

            <View style={[styles.aqiBadge, { backgroundColor: aqiBadgeColors.bg }]}>
              <View style={[styles.aqiDot, { backgroundColor: aqiBadgeColors.dot }]} />
              <Text style={[styles.aqiText, TABULAR_NUMS, { color: aqiBadgeColors.text }]}>
                AQI {weather?.usAqi != null ? Math.round(weather.usAqi) : "--"}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.wxDivider,
              {
                backgroundColor: isDarkTheme
                  ? "rgba(255, 255, 255, 0.12)"
                  : "rgba(17, 24, 39, 0.08)",
              },
            ]}
          />

          <View style={styles.wxBottomRow}>
            <View style={styles.wxMetricCol}>
              <Text style={[styles.wxMetricLabel, { color: isDarkTheme ? "#A5B5CA" : "#475569" }]} numberOfLines={1}>
                {gCopy.humidity}
              </Text>
              {loading && !weather && !isPreview ? (
                <SkeletonBox width={38} height={15} borderRadius={5} isDark={isDarkTheme} />
              ) : (
                <Text
                  style={[
                    styles.wxMetricVal,
                    TABULAR_NUMS,
                    { color: isDarkTheme ? "#FFFFFF" : "#0F172A" },
                  ]}
                >
                  {effectiveHumidity != null ? `${Math.round(effectiveHumidity)}%` : "--"}
                </Text>
              )}
            </View>

            <View style={styles.wxMetricCol}>
              <Text style={[styles.wxMetricLabel, { color: isDarkTheme ? "#A5B5CA" : "#475569" }]} numberOfLines={1}>
                {gCopy.wind}
              </Text>
              {loading && !weather && !isPreview ? (
                <SkeletonBox width={46} height={15} borderRadius={5} isDark={isDarkTheme} />
              ) : (
                <Text
                  style={[
                    styles.wxMetricVal,
                    TABULAR_NUMS,
                    { color: isDarkTheme ? "#FFFFFF" : "#0F172A" },
                  ]}
                >
                  {effectiveWind != null ? `${Math.round(effectiveWind)} km/h` : "--"}
                </Text>
              )}
            </View>

            <View style={styles.wxMetricCol}>
              <Text style={[styles.wxMetricLabel, { color: isDarkTheme ? "#A5B5CA" : "#475569" }]} numberOfLines={1}>
                {gCopy.sunlight}
              </Text>
              {loading && !weather && !isPreview ? (
                <SkeletonBox width={54} height={15} borderRadius={5} isDark={isDarkTheme} />
              ) : (
                <Text
                  style={[
                    styles.wxMetricVal,
                    TABULAR_NUMS,
                    { color: isDarkTheme ? "#FFFFFF" : "#0F172A" },
                  ]}
                >
                  {effectiveSunStrength != null ? `${effectiveSunStrength} W/m²` : "--"}
                </Text>
              )}
            </View>
          </View>
        </View>
      </LinearGradient>
    );
  }
);

const styles = StyleSheet.create({
  stageCard: {
    marginHorizontal: 18,
    marginTop: 2,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 13,
    paddingBottom: 14,
    overflow: "hidden",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4,
  },
  starDot: {
    position: "absolute",
  },
  shootingStarWrap: {
    position: "absolute",
    right: "28%",
    top: "26%",
    flexDirection: "row",
    alignItems: "center",
  },
  shootingTail: {
    width: 34,
    height: 1.5,
    borderRadius: 1,
  },
  shootingHead: {
    width: 3.5,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: "#FFFFFF",
  },
  bgCloudWrapTop: {
    position: "absolute",
    top: 10,
    left: "30%",
  },
  rainStreak: {
    position: "absolute",
    width: 1.5,
    borderRadius: 1,
  },
  snowParticle: {
    position: "absolute",
    top: 8,
    backgroundColor: "#FFFFFF",
  },
  dustMote: {
    position: "absolute",
    backgroundColor: "#FEF08A",
  },
  skylineWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 42,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 7,
  },
  statusText: {
    fontSize: 12.5,
    fontWeight: "600",
    letterSpacing: -0.1,
  },
  syncTimeText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  heroSplit: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
  },
  heroLeft: {
    flex: 1,
    paddingRight: 8,
  },
  kwLine: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  heroKw: {
    fontSize: 42,
    fontWeight: "700",
    letterSpacing: -1.5,
    lineHeight: 46,
  },
  heroUnit: {
    fontSize: 15,
    fontWeight: "600",
  },
  modePill: {
    alignSelf: "flex-start",
    marginTop: 6,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  modePillText: {
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: -0.1,
  },
  subMetaRow: {
    marginTop: 7,
  },
  subMetaText: {
    fontSize: 11.5,
    fontWeight: "600",
    lineHeight: 16,
  },
  subMetaSecondary: {
    fontSize: 11.5,
    fontWeight: "500",
    lineHeight: 16,
    marginTop: 2,
  },
  skyModelCheckText: {
    fontSize: 12,
    fontWeight: "700",
    marginTop: 3,
    letterSpacing: -0.1,
  },
  artworkBox: {
    width: 84,
    height: 78,
    alignItems: "center",
    justifyContent: "center",
  },
  artworkInner: {
    width: 84,
    height: 78,
    alignItems: "center",
    justifyContent: "center",
  },
  cloudOverlay: {
    position: "absolute",
    bottom: 2,
    right: 2,
  },
  spectrumSection: {
    marginTop: 14,
  },
  trackContainer: {
    height: 7,
    borderRadius: 4,
    overflow: "visible",
    position: "relative",
    justifyContent: "center",
  },
  trackClip: {
    width: "100%",
    height: 7,
    borderRadius: 4,
    overflow: "hidden",
    position: "relative",
  },
  spectrumBar: {
    width: "100%",
    height: 7,
    borderRadius: 4,
  },
  trackDimMask: {
    position: "absolute",
    top: 0,
    bottom: 0,
  },
  markerDot: {
    position: "absolute",
    width: 12,
    height: 12,
    borderRadius: 6,
    marginLeft: -6,
    backgroundColor: "#FFFFFF",
    borderWidth: 2.5,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 3,
  },
  trackScaleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 5,
  },
  trackScaleText: {
    fontSize: 10.5,
    fontWeight: "500",
  },
  wxHudCard: {
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    overflow: "hidden",
  },
  wxTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  wxMainLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 8,
  },
  wxIconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  wxTempLine: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    flexShrink: 1,
  },
  wxTempNum: {
    fontSize: 21,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  wxCondText: {
    fontSize: 12.5,
    fontWeight: "500",
  },
  aqiBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
  },
  aqiDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  aqiText: {
    fontSize: 11,
    fontWeight: "700",
  },
  wxDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 9,
  },
  wxBottomRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  wxMetricCol: {
    flex: 1,
  },
  wxMetricHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 2,
  },
  wxMetricLabel: {
    fontSize: 11,
    fontWeight: "500",
  },
  wxMetricVal: {
    fontSize: 13.5,
    fontWeight: "700",
  },
});
