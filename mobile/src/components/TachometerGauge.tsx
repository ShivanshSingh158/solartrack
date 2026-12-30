import React, { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Defs, Line, LinearGradient as SvgGrad, Path, Stop } from "react-native-svg";
import { Text } from "./SolarText";
import { RollingNumber } from "./RollingNumber";
import { SkeletonBox } from "./SkeletonBox";
import { DuotoneWeatherIcon } from "./SolarDuotoneIcons";
import { OverviewWeatherHud } from "../api/solarClient";
import { useAppLanguage } from "../context/LanguageContext";
import { useSolarSyncStatus } from "../context/SolarAppContext";
import { useIsTabActive } from "../context/TabActiveContext";
import { SKY_LABELS_BY_LANG } from "../i18n/solarCopy";
import {
  AtmosphereMode,
  AtmospherePalette,
  EffectiveAtmosphereMode,
  HomeStageThemeSpec,
  SKY_STAGE_THEMES,
  TABULAR_NUMS,
  getHomeStageTheme,
  normalizeAtmosphereMode,
} from "../theme/solarTheme";
import { formatDateTimeIST } from "../utils/indianFormat";

export interface TachometerGaugeProps {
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
  homeTheme?: HomeStageThemeSpec;
  sunriseLabel?: string;
  sunsetLabel?: string;
  lastUpdateDate?: string;
  weather?: OverviewWeatherHud | null;
  loading?: boolean;
  isPreview?: boolean;
  active?: boolean;
}

const ARC_SW = 12;

function formatCompactSyncLabel(raw: string, lang: "en" | "hi"): string {
  const s = raw.trim();
  if (!s) return s;
  if (lang === "en") {
    const rel = s.match(/^(?:updated\s+)?(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs|day|days)\s+ago$/i);
    if (rel) {
      const unit = rel[2].toLowerCase().startsWith("m")
        ? "m"
        : rel[2].toLowerCase().startsWith("h")
        ? "h"
        : "d";
      return `Synced ${rel[1]}${unit} ago`;
    }
    if (/^just now$/i.test(s)) return "Just now";
    return s;
  }
  const relHi = s.match(/^(?:updated\s+)?(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs|day|days)\s+ago$/i);
  if (relHi) {
    const u = relHi[2].toLowerCase().startsWith("m")
      ? "मिनट"
      : relHi[2].toLowerCase().startsWith("h")
      ? "घंटे"
      : "दिन";
    return `${relHi[1]} ${u} पहले`;
  }
  return s;
}

export const TachometerGauge: React.FC<TachometerGaugeProps> = React.memo(
  ({
    currentKw,
    peakKw,
    expectedKwNow = 0,
    performanceRatioPct = 0,
    maxCapacityKwp,
    isNight,
    dataState,
    palette,
    atmosphereMode,
    homeTheme: providedTheme,
    sunriseLabel = "6:35 AM",
    lastUpdateDate,
    loading = false,
    isPreview = false,
    active = true,
  }) => {
    const mode: EffectiveAtmosphereMode = normalizeAtmosphereMode(
      atmosphereMode || (isNight ? "night" : palette.mode)
    );
    const sky = SKY_STAGE_THEMES[mode];
    const homeTheme = useMemo(
      () => providedTheme || getHomeStageTheme(mode),
      [providedTheme, mode]
    );
    const isNightStage = mode === "night";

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

    const { lang, copy } = useAppLanguage();
    const gCopy = copy.gauge;
    const skyText = SKY_LABELS_BY_LANG[lang][mode];
    const { isSyncing, isOffline, isDeviceOffline, lastSyncedAtMs } = useSolarSyncStatus();

    const { width: winWidth } = useWindowDimensions();
    const isCompactPhone = winWidth < 370;
    const { arcW, arcH, arcCx, arcCy, arcR, arcPath, innerRingPath, arcLen, ticks } = useMemo(() => {
      const w = Math.min(348, Math.max(276, Math.round(winWidth - 48)));
      const r = Math.round(w / 2 - 26);
      const cx = w / 2;
      const cy = r + 18;
      const h = cy + 24;
      const path = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
      const ir = r - 11;
      const innerPath = `M ${cx - ir} ${cy} A ${ir} ${ir} 0 0 1 ${cx + ir} ${cy}`;
      const len = Math.PI * r;
      const count = 24;
      const tickItems: Array<{
        idx: number;
        frac: number;
        x1: number;
        y1: number;
        x2: number;
        y2: number;
        isMajor: boolean;
      }> = [];
      const rOuter = r - 13;
      for (let i = 0; i <= count; i++) {
        const frac = i / count;
        const angle = Math.PI + frac * Math.PI;
        const isMajor = i % 6 === 0;
        const rInner = r - (isMajor ? 24 : 18);
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        tickItems.push({
          idx: i,
          frac,
          x1: cx + rOuter * cosA,
          y1: cy + rOuter * sinA,
          x2: cx + rInner * cosA,
          y2: cy + rInner * sinA,
          isMajor,
        });
      }
      return {
        arcW: w,
        arcH: h,
        arcCx: cx,
        arcCy: cy,
        arcR: r,
        arcPath: path,
        innerRingPath: innerPath,
        arcLen: len,
        ticks: tickItems,
      };
    }, [winWidth]);

    const cap = Math.max(0.5, maxCapacityKwp || 3);
    const targetRatio = isNightStage
      ? 0
      : Math.max(0, Math.min(1, effectiveKw / cap));

    const [animRatio, setAnimRatio] = useState(targetRatio);
    const ratioRef = useRef(targetRatio);
    const isTabActive = useIsTabActive();
    const isGaugeActive = active && isTabActive;

    useEffect(() => {
      if (!isGaugeActive) {
        ratioRef.current = targetRatio;
        setAnimRatio(targetRatio);
        return;
      }
      const start = ratioRef.current;
      const diff = targetRatio - start;
      if (Math.abs(diff) < 0.002) {
        ratioRef.current = targetRatio;
        setAnimRatio(targetRatio);
        return;
      }
      const durMs = 340;
      const t0 = Date.now();
      let raf = 0;
      const step = () => {
        const p = Math.min(1, (Date.now() - t0) / durMs);
        const eased = 1 - Math.pow(1 - p, 3);
        const val = start + diff * eased;
        ratioRef.current = val;
        setAnimRatio(val);
        if (p < 1) {
          raf = requestAnimationFrame(step);
        }
      };
      raf = requestAnimationFrame(step);
      return () => cancelAnimationFrame(raf);
    }, [targetRatio, isGaugeActive]);

    const theta = Math.PI + animRatio * Math.PI;
    const cosTheta = Math.cos(theta);
    const sinTheta = Math.sin(theta);
    const tipX = arcCx + arcR * cosTheta;
    const tipY = arcCy + arcR * sinTheta;
    const needleOutX = arcCx + arcR * cosTheta;
    const needleOutY = arcCy + arcR * sinTheta;
    const needleInX = arcCx + (arcR - 20) * cosTheta;
    const needleInY = arcCy + (arcR - 20) * sinTheta;

    const cleanLastUpdate = (lastUpdateDate || "").trim();
    const isFreshRel = /^(just now|अभी)$/i.test(cleanLastUpdate);
    const isStaleSync =
      lastSyncedAtMs != null && (isOffline || Date.now() - lastSyncedAtMs > 180_000);
    const syncedTime =
      !cleanLastUpdate || (isStaleSync && isFreshRel)
        ? lastSyncedAtMs
          ? formatDateTimeIST(lastSyncedAtMs)
          : isDeviceOffline
          ? copy.common.offlineSaved
          : isSyncing
          ? copy.common.updating
          : copy.common.connecting
        : formatCompactSyncLabel(cleanLastUpdate, lang);

    const pillLabel = useMemo(() => {
      if (isPreview) {
        return `${skyText.label} · ${gCopy.estPeak} ~${sky.sampleKw.toFixed(1)} kW`;
      }
      if (isNightStage) {
        return `${gCopy.sunRises} ${sunriseLabel} · ${syncedTime}`;
      }
      if (performanceRatioPct > 0) {
        const skyShareWord = lang === "hi" ? "धूप" : "of sky";
        return `${performanceRatioPct}% ${skyShareWord} · ${gCopy.peakTodayPrefix} ${peakKw.toFixed(2)} kW`;
      }
      return `${skyText.label} · ${gCopy.peakTodayPrefix} ${peakKw.toFixed(2)} kW`;
    }, [
      isPreview,
      skyText.label,
      gCopy.estPeak,
      gCopy.sunRises,
      gCopy.peakTodayPrefix,
      sky.sampleKw,
      isNightStage,
      sunriseLabel,
      syncedTime,
      performanceRatioPct,
      lang,
      peakKw,
    ]);

    const pillIconColor = homeTheme.pillIconColor;
    const tachGradId = `heroTachGrad_${mode}`;
    const tickLitMajorOp = 0.85;
    const tickLitMinorOp = 0.48;
    const tickUnlitMajorOp = 0.28;
    const tickUnlitMinorOp = 0.14;

    const capMaxMark = cap >= 10 ? cap.toFixed(1) : cap.toFixed(2);
    const heroNumStyle = isCompactPhone ? [styles.heroKw, { fontSize: 42, lineHeight: 46 }] : styles.heroKw;
    const heroUnitStyle = isCompactPhone ? [styles.heroUnit, { fontSize: 16 }] : styles.heroUnit;

    return (
      <View style={styles.heroWrap}>
        {/* True 180° Calibrated Semicircular Tachometer Gauge */}
        <View style={[styles.arcBox, { width: arcW, height: arcH }]}>
          <Svg width={arcW} height={arcH} viewBox={`0 0 ${arcW} ${arcH}`}>
            <Defs>
              <SvgGrad id={tachGradId} x1="0%" y1="100%" x2="100%" y2="0%">
                <Stop
                  offset="0%"
                  stopColor={homeTheme.arcSweepGrad[0]}
                  stopOpacity={homeTheme.isLightSky ? "0.88" : "0.72"}
                />
                <Stop offset="55%" stopColor={homeTheme.arcSweepGrad[1]} stopOpacity="0.96" />
                <Stop offset="100%" stopColor={homeTheme.arcSweepGrad[2]} stopOpacity="1" />
              </SvgGrad>
            </Defs>

            {/* Frosted Semicircle Track Arc */}
            <Path
              d={arcPath}
              fill="none"
              stroke={homeTheme.arcTrackStroke}
              strokeWidth={ARC_SW}
              strokeLinecap="round"
            />

            {/* Subtle Concentric Inner Bezel Line */}
            <Path
              d={innerRingPath}
              fill="none"
              stroke={homeTheme.innerRingStroke}
              strokeWidth={1}
              strokeLinecap="round"
            />

            {/* Graduated Tachometer Dial Ticks */}
            {ticks.map((t) => {
              const isLit = t.frac <= animRatio + 0.004 || (animRatio <= 0.004 && t.idx === 0);
              return (
                <Line
                  key={t.idx}
                  x1={t.x1}
                  y1={t.y1}
                  x2={t.x2}
                  y2={t.y2}
                  stroke={homeTheme.tickColor}
                  strokeOpacity={
                    isLit
                      ? t.isMajor
                        ? tickLitMajorOp
                        : tickLitMinorOp
                      : t.isMajor
                      ? tickUnlitMajorOp
                      : tickUnlitMinorOp
                  }
                  strokeWidth={t.isMajor ? 2 : 1.25}
                  strokeLinecap="round"
                />
              );
            })}

            {/* Ambient Halo + Glowing Active Sweep */}
            {animRatio > 0.004 ? (
              <>
                <Path
                  d={arcPath}
                  fill="none"
                  stroke={homeTheme.glowHex}
                  strokeOpacity={homeTheme.glowOpacity}
                  strokeWidth={ARC_SW + 10}
                  strokeLinecap="round"
                  strokeDasharray={`${(animRatio * arcLen).toFixed(1)} ${arcLen.toFixed(1)}`}
                />
                <Path
                  d={arcPath}
                  fill="none"
                  stroke={`url(#${tachGradId})`}
                  strokeWidth={ARC_SW}
                  strokeLinecap="round"
                  strokeDasharray={`${(animRatio * arcLen).toFixed(1)} ${arcLen.toFixed(1)}`}
                />
              </>
            ) : null}

            {/* Radial Tachometer Pointer Tick + Luminous Indicator Orb */}
            <Line
              x1={needleOutX}
              y1={needleOutY}
              x2={needleInX}
              y2={needleInY}
              stroke={homeTheme.needleColor}
              strokeOpacity={isNightStage ? 0.85 : 0.94}
              strokeWidth={2.6}
              strokeLinecap="round"
            />
            <Circle
              cx={tipX}
              cy={tipY}
              r={11.5}
              fill={homeTheme.glowHex}
              fillOpacity={homeTheme.isLightSky ? 0.28 : 0.35}
            />
            <Circle cx={tipX} cy={tipY} r={5.5} fill={homeTheme.tipColor} />
          </Svg>

          {/* Scale Endpoints Beneath Left & Right Tachometer Feet */}
          <Text
            numeric
            style={[
              styles.scaleEndpointText,
              { color: homeTheme.heroMutedInk, left: arcCx - arcR - 16, width: 32 },
            ]}
            numberOfLines={1}
          >
            0
          </Text>
          <Text
            numeric
            style={[
              styles.scaleEndpointText,
              { color: homeTheme.heroMutedInk, left: arcCx + arcR - 22, width: 44 },
            ]}
            numberOfLines={1}
          >
            {capMaxMark}
          </Text>

          {/* Centered Metric Layout Inside Spacious Open Semicircle Chamber */}
          <View style={styles.centerOverlay} pointerEvents="none">
            {loading && !isPreview ? (
              <SkeletonBox
                width={156}
                height={48}
                borderRadius={12}
                isDark={!homeTheme.isLightSky}
                style={{ marginBottom: 6 }}
              />
            ) : (
              <RollingNumber
                prefix={isEstimatedActive ? "~" : ""}
                value={effectiveKw.toFixed(2)}
                suffix=" kW"
                style={[heroNumStyle, { color: homeTheme.heroKwColor }]}
                suffixStyle={[heroUnitStyle, { color: homeTheme.heroUnitColor }]}
              />
            )}
            <Text
              style={[styles.heroEyebrow, { color: homeTheme.heroPrimaryInk }]}
              numberOfLines={1}
            >
              {isNightStage ? gCopy.heroNight : gCopy.heroLive}
            </Text>
            <Text
              numeric
              style={[styles.heroCapSub, { color: homeTheme.heroMutedInk }]}
              numberOfLines={1}
            >
              {gCopy.ofCapPrefix} {cap.toFixed(2)} kWp
            </Text>
          </View>
        </View>

        {/* Clean Frosted Sky Pill */}
        <View
          style={[
            styles.statusPill,
            {
              backgroundColor: homeTheme.statusChipBg,
              borderColor: homeTheme.statusChipBorder,
            },
          ]}
        >
          <DuotoneWeatherIcon mode={mode} color={pillIconColor} size={14} />
          <Text
            style={[styles.statusPillText, { color: homeTheme.heroPrimaryInk }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.86}
          >
            {pillLabel}
          </Text>
        </View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  heroWrap: {
    alignItems: "center",
    paddingTop: 6,
    paddingBottom: 8,
  },
  arcBox: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  centerOverlay: {
    position: "absolute",
    top: 0,
    right: 48,
    bottom: 5,
    left: 48,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 0,
  },
  scaleEndpointText: {
    position: "absolute",
    bottom: 2,
    textAlign: "center",
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "600",
    color: "rgba(255, 255, 255, 0.68)",
    includeFontPadding: false,
    ...TABULAR_NUMS,
  },
  heroKw: {
    fontSize: 46,
    lineHeight: 50,
    fontWeight: "700",
    letterSpacing: -1.4,
    color: "#FFFFFF",
    includeFontPadding: false,
  },
  heroUnit: {
    fontSize: 17,
    fontWeight: "600",
    color: "rgba(255, 255, 255, 0.88)",
  },
  heroEyebrow: {
    fontSize: 13.5,
    lineHeight: 17,
    fontWeight: "500",
    letterSpacing: -0.1,
    color: "rgba(255, 255, 255, 0.92)",
    marginTop: 4,
    includeFontPadding: false,
  },
  heroCapSub: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: "400",
    color: "rgba(255, 255, 255, 0.74)",
    marginTop: 2,
    includeFontPadding: false,
    ...TABULAR_NUMS,
  },
  statusPill: {
    marginTop: 10,
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.22)",
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    maxWidth: "92%",
  },
  statusPillText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    color: "#FFFFFF",
    flexShrink: 1,
    includeFontPadding: false,
    textAlignVertical: "center",
    ...TABULAR_NUMS,
  },
});
