import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  useWindowDimensions,
  PanResponder,
  Animated,
  Easing,
} from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Svg, {
  Path,
  Defs,
  LinearGradient as SvgGrad,
  Stop,
  Line,
  Circle,
  Rect,
  Polygon,
  Text as SvgText,
} from "react-native-svg";
import { ChevronLeft, ChevronRight, Download } from "lucide-react-native";
import type { SolarReportPeriod } from "../services/solarPdfService";
import { solarClient, HistoryCurvePoint, HistoryPayload, SavingsPayload } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import {
  useSolarActions,
  useSolarMeta,
  useSolarOverview,
  useSolarSyncStatus,
} from "../context/SolarAppContext";
import { TabBackInterceptorGate, TabFocusObserver, useIsTabActive } from "../context/TabActiveContext";
import {
  AnimatedSubTabPane,
  AppleSegmentedControl,
  afterTabTransition,
  configureNextEase,
  SpringPressable,
} from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { RollingNumber } from "../components/RollingNumber";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import { getAtmospherePalette, TABULAR_NUMS } from "../theme/solarTheme";
import {
  formatDateIN,
  formatFriendlyDateIN,
  getTodayIstParts,
  shiftYmdStr,
} from "../utils/indianFormat";

type HistoryMode = "day" | "week" | "month" | "year";

const EN_MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HI_MONTH_SHORT = ["जन.", "फ़र.", "मार्च", "अप्रै.", "मई", "जून", "जुल.", "अग.", "सित.", "अक्टू.", "नव.", "दिस."];
const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HI_WEEKDAYS = ["रवि", "सोम", "मंगल", "बुध", "गुरु", "शुक्र", "शनि"];
const PLANT_LINE_COLORS = ["#0284C7", "#10B981", "#F59E0B", "#8B5CF6"];

function formatClock12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return hhmm;
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${mStr} ${ampm}`;
}

function formatYmIN(ym: string | null | undefined): string {
  if (!ym) return "";
  const m = String(ym).match(/(\d{4})-(\d{2})/);
  return m ? `${m[2]}-${m[1]}` : ym;
}

function formatFriendlyDayMonth(
  ymd: string,
  lang: "en" | "hi",
  includeYear = false
): string {
  const m = String(ymd || "").match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return formatDateIN(ymd);
  const yr = parseInt(m[1], 10);
  const monIdx = parseInt(m[2], 10) - 1;
  const dayNum = parseInt(m[3], 10);
  const monName = (lang === "hi" ? HI_MONTH_SHORT : EN_MONTH_SHORT)[monIdx] || m[2];
  return includeYear ? `${dayNum} ${monName} ${yr}` : `${dayNum} ${monName}`;
}

function formatWeekRangeLabel(
  weekEndYmd: string,
  currentYear: number,
  lang: "en" | "hi"
): string {
  const startYmd = shiftYmdStr(weekEndYmd, -6);
  const startYear = parseInt(startYmd.slice(0, 4), 10) || currentYear;
  const endYear = parseInt(weekEndYmd.slice(0, 4), 10) || currentYear;
  if (startYear !== endYear) {
    return `${formatFriendlyDayMonth(startYmd, lang, true)} – ${formatFriendlyDayMonth(
      weekEndYmd,
      lang,
      true
    )}`;
  }
  const showYear = endYear !== currentYear;
  return `${formatFriendlyDayMonth(startYmd, lang, false)} – ${formatFriendlyDayMonth(
    weekEndYmd,
    lang,
    showYear
  )}`;
}

function synthesizeWeekFromMonthCache(
  ctx: string,
  weekEndYmd: string,
  fallbackBase: HistoryPayload | null
): HistoryPayload | null {
  if (!fallbackBase) return null;
  const startYmd = shiftYmdStr(weekEndYmd, -6);
  const startYm = startYmd.slice(0, 7);
  const endYm = weekEndYmd.slice(0, 7);
  const monthA = solarClient.readMemCache<HistoryPayload>(`history_${ctx}_month_${startYm}`);
  const monthB =
    endYm !== startYm
      ? solarClient.readMemCache<HistoryPayload>(`history_${ctx}_month_${endYm}`)
      : monthA;
  const byYmd = new Map<string, number>();
  for (const row of monthA?.monthDays || []) {
    if (row?.ymd) byYmd.set(row.ymd, Number(row.kwh) || 0);
  }
  for (const row of monthB?.monthDays || []) {
    if (row?.ymd) byYmd.set(row.ymd, Number(row.kwh) || 0);
  }
  if (byYmd.size === 0) return null;

  let anyHit = false;
  const past7Days: Array<{ ymd: string; day: string; date: string; kwh: number }> = [];
  for (let offset = -6; offset <= 0; offset++) {
    const ymd = shiftYmdStr(weekEndYmd, offset);
    const dt = new Date(`${ymd}T12:00:00Z`);
    const monIdx = parseInt(ymd.slice(5, 7), 10) - 1;
    const dd = ymd.slice(8, 10);
    const kwh = byYmd.has(ymd) ? byYmd.get(ymd)! : 0;
    if (byYmd.has(ymd)) anyHit = true;
    past7Days.push({
      ymd,
      day: EN_WEEKDAYS[dt.getUTCDay()] || "",
      date: `${EN_MONTH_SHORT[monIdx] || ""} ${dd}`,
      kwh: parseFloat(kwh.toFixed(1)),
    });
  }
  if (!anyHit) return null;
  return {
    ...fallbackBase,
    mode: "week",
    selectedYmd: weekEndYmd,
    past7Days,
  };
}

function shiftYmStr(ym: string, deltaMonths: number): string {
  const m = String(ym).match(/(\d{4})-(\d{2})/);
  if (!m) return ym;
  const y = parseInt(m[1], 10);
  const mon = parseInt(m[2], 10) - 1;
  const dt = new Date(Date.UTC(y, mon + deltaMonths, 15, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatCompactKwh(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "0.0";
  return val >= 100 ? String(Math.round(val)) : val.toFixed(1);
}

/**
 * Clamped Catmull-Rom to Cubic Bezier SVG spline matching website curve smoothing.
 */
function buildSmoothSpline(
  points: Array<{ x: number; y: number }>,
  topY: number,
  baselineY: number,
  tension = 0.24
): string {
  if (points.length === 0) return "";
  const clampY = (y: number) => Math.max(topY, Math.min(baselineY, y));
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(1)} ${clampY(points[0].y).toFixed(1)}`;
  }

  let d = `M ${points[0].x.toFixed(1)} ${clampY(points[0].y).toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = i > 0 ? points[i - 1] : points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = i < points.length - 2 ? points[i + 2] : p2;

    const cp1x = Math.max(p1.x, Math.min(p2.x, p1.x + (p2.x - p0.x) * tension));
    const cp1y = clampY(p1.y + (p2.y - p0.y) * tension);
    const cp2x = Math.max(p1.x, Math.min(p2.x, p2.x - (p3.x - p1.x) * tension));
    const cp2y = clampY(p2.y - (p3.y - p1.y) * tension);

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${clampY(p2.y).toFixed(1)}`;
  }
  return d;
}

/**
 * Website-aligned solar bar palette:
 * Strong / Best -> Emerald (#10B981)
 * Good -> Sky Blue (#0EA5E9)
 * Low Sun / Pending Today -> Amber (#F59E0B)
 */
function getSolarBarColors(params: {
  value: number;
  maxVal: number;
  isBest: boolean;
  isToday: boolean;
  isSelected: boolean;
}): readonly [string, string] {
  const { value, maxVal, isBest, isToday, isSelected } = params;
  if (isSelected) return ["#D97706", "#B45309"];
  if (value <= 0.05) return isToday ? ["#FBBF24", "#F59E0B"] : ["#CBD5E1", "#94A3B8"];
  if (isBest) return ["#10B981", "#059669"];
  const ratio = maxVal > 0 ? value / maxVal : 0;
  if (isToday && ratio < 0.45) return ["#FBBF24", "#F59E0B"];
  if (ratio >= 0.86) return ["#10B981", "#059669"];
  if (ratio >= 0.36) return ["#38BDF8", "#0EA5E9"];
  return ["#FBBF24", "#F59E0B"];
}

interface CurveCoordPoint extends HistoryCurvePoint {
  x: number;
  expY: number;
  actY: number | null;
  estY: number | null;
  dcY: number | null;
  prevY: number | null;
}

interface SunBeaconInfo {
  x: number;
  y: number;
  kwLabel: string;
  isLiveConfirmed: boolean;
  nowIdx: number;
}

interface GapZoneRect {
  x: number;
  w: number;
  kwh: number;
  kind: "estimated" | "eeprom_bridge" | "gap";
  fullLabel: string;
  medLabel: string;
  shortLabel: string;
  hatchPath: string;
}

interface CurveGeometry {
  coords: CurveCoordPoint[];
  actualSegments: Array<{ linePath: string; areaPath: string }>;
  estimatedSegments: Array<{ linePath: string; areaPath: string }>;
  dcLinePath: string;
  dcLossBandPaths: string[];
  prevDayLinePath: string;
  expectedLinePath: string;
  expectedAreaPath: string;
  expectedElapsedLinePath: string;
  expectedRemainingLinePath: string;
  yTicks: Array<{ kw: number; y: number }>;
  noonX: number | null;
  gapRects: GapZoneRect[];
  lastActualIdx: number;
  sunInfo: SunBeaconInfo | null;
  plantLines: Array<{ stationId: string; plantName: string; color: string; path: string }>;
}

/**
 * Generates mathematically clipped 45-degree diagonal hatching segments inside a box.
 * Uses pure SVG Path segments instead of `<Pattern patternTransform>` for identical Android & iOS rendering.
 */
function buildDiagonalHatchPath(
  x0: number,
  y0: number,
  w: number,
  h: number,
  step = 8
): string {
  if (w < 4 || h < 4) return "";
  const parts: string[] = [];
  const maxD = w + h;
  for (let d = step * 0.5; d < maxD; d += step) {
    const xStart = Math.max(0, d - h);
    const xEnd = Math.min(w, d);
    if (xEnd <= xStart + 0.5) continue;
    const px1 = x0 + xStart;
    const py1 = y0 + (d - xStart);
    const px2 = x0 + xEnd;
    const py2 = y0 + (d - xEnd);
    parts.push(`M ${px1.toFixed(1)} ${py1.toFixed(1)} L ${px2.toFixed(1)} ${py2.toFixed(1)}`);
  }
  return parts.join(" ");
}

/**
 * Memoized native-driver Sun corona beacon matching the web Solar Generation Curve:
 * Breathing outer aura + slowly rotating 12-ray corona + luminous core orb.
 */
const LiveSunBeacon = React.memo<{
  sun: SunBeaconInfo;
  dimmed: boolean;
  active?: boolean;
}>(({ sun, dimmed, active = true }) => {
  const isTabActive = useIsTabActive();
  const effActive = active && isTabActive;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const spinAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!effActive) return;
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1400,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1400,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    const spinLoop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 22000,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    pulseLoop.start();
    spinLoop.start();
    return () => {
      pulseLoop.stop();
      spinLoop.stop();
    };
  }, [effActive, pulseAnim, spinAnim]);

  const haloScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.88, 1.18],
  });
  const haloOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.55, 0.22],
  });
  const rotateDeg = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  const coreColor = sun.isLiveConfirmed ? "#10B981" : "#F59E0B";
  const haloColor = sun.isLiveConfirmed
    ? "rgba(16, 185, 129, 0.28)"
    : "rgba(245, 158, 11, 0.30)";

  return (
    <View
      pointerEvents="none"
      style={[
        styles.sunBeaconWrap,
        {
          left: sun.x - 18,
          top: sun.y - 18,
          opacity: dimmed ? 0.25 : 1,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.sunHaloRing,
          {
            backgroundColor: haloColor,
            transform: [{ scale: haloScale }],
            opacity: haloOpacity,
          },
        ]}
      />
      <Animated.View style={[styles.sunRaysBox, { transform: [{ rotate: rotateDeg }] }]}>
        <Svg width={36} height={36} viewBox="-18 -18 36 36">
          {Array.from({ length: 12 }).map((_, rIdx) => {
            const angle = (rIdx * 30 * Math.PI) / 180;
            const r1 = 8.2;
            const r2 = rIdx % 2 === 0 ? 12.2 : 10.4;
            return (
              <Line
                key={rIdx}
                x1={Math.cos(angle) * r1}
                y1={Math.sin(angle) * r1}
                x2={Math.cos(angle) * r2}
                y2={Math.sin(angle) * r2}
                stroke={coreColor}
                strokeWidth={1.5}
                strokeLinecap="round"
                opacity={0.9}
              />
            );
          })}
        </Svg>
      </Animated.View>
      <View
        style={[
          styles.sunCoreOrb,
          {
            backgroundColor: coreColor,
          },
        ]}
      />
    </View>
  );
});

/**
 * Memoized static curve canvas: renders horizon ribbon, sunbeam cone, elapsed/future
 * curves, and Sunrise/Sunset axis labels so scrubbing never rebuilds spline <Path> nodes.
 */
const DayCurveStaticSvg = React.memo<{
  chartW: number;
  chartH: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  plotW: number;
  plotH: number;
  baselineY: number;
  geometry: CurveGeometry;
  showDcOverlay: boolean;
  showPrevDayOverlay: boolean;
  comparePlants: boolean;
  isScrubbing: boolean;
  sunriseText: string;
  sunsetText: string;
  positiveColor: string;
  solarGoldColor: string;
  isDark?: boolean;
}>(
  ({
    chartW,
    chartH,
    padLeft,
    padRight,
    padTop,
    plotW,
    plotH,
    baselineY,
    geometry,
    showDcOverlay,
    showPrevDayOverlay,
    comparePlants,
    isScrubbing,
    sunriseText,
    sunsetText,
    positiveColor,
    solarGoldColor,
    isDark = false,
  }) => {
    const sun = geometry.sunInfo;
    const beamColor = sun?.isLiveConfirmed ? "#10B981" : "#F59E0B";
    const sunLabelAnchor = sun
      ? sun.x < padLeft + 46
        ? "start"
        : sun.x > chartW - padRight - 46
        ? "end"
        : "middle"
      : "middle";

    return (
      <Svg width={chartW} height={chartH}>
        <Defs>
          <SvgGrad id="actGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#10B981" stopOpacity={0.28} />
            <Stop offset="100%" stopColor="#10B981" stopOpacity={0.02} />
          </SvgGrad>
          <SvgGrad id="estGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#F59E0B" stopOpacity={0.22} />
            <Stop offset="100%" stopColor="#F59E0B" stopOpacity={0.03} />
          </SvgGrad>
          <SvgGrad id="skyGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#F59E0B" stopOpacity={0.14} />
            <Stop offset="100%" stopColor="#F59E0B" stopOpacity={0.01} />
          </SvgGrad>
          <SvgGrad id="horizonGrad" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor="#F59E0B" stopOpacity={0.55} />
            <Stop offset="25%" stopColor="#38BDF8" stopOpacity={0.45} />
            <Stop offset="50%" stopColor="#0EA5E9" stopOpacity={0.62} />
            <Stop offset="75%" stopColor="#38BDF8" stopOpacity={0.45} />
            <Stop offset="100%" stopColor="#F97316" stopOpacity={0.55} />
          </SvgGrad>
          <SvgGrad id="sunBeamGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={beamColor} stopOpacity={0.32} />
            <Stop offset="100%" stopColor={beamColor} stopOpacity={0.0} />
          </SvgGrad>
        </Defs>

        <SvgText
          x={padLeft - 6}
          y={Math.max(10, padTop - 5)}
          textAnchor="end"
          fill={isDark ? "#A5B5CA" : "#5C6E87"}
          fontSize={9.5}
          fontWeight="700"
        >
          kW
        </SvgText>

        {geometry.yTicks.map((tick, tIdx) => (
          <React.Fragment key={`y_${tIdx}`}>
            <Line
              x1={padLeft}
              y1={tick.y}
              x2={chartW - padRight}
              y2={tick.y}
              stroke={
                isDark
                  ? tick.kw === 0
                    ? "rgba(255,255,255,0.16)"
                    : "rgba(255,255,255,0.08)"
                  : tick.kw === 0
                  ? "rgba(15,23,42,0.12)"
                  : "rgba(15,23,42,0.06)"
              }
              strokeWidth={1}
              strokeDasharray={tick.kw === 0 ? undefined : "4,4"}
            />
            <SvgText
              x={padLeft - 6}
              y={tick.y + 3.5}
              textAnchor="end"
              fill={isDark ? "#A5B5CA" : "#5C6E87"}
              fontSize={10.5}
              fontWeight="600"
            >
              {tick.kw.toFixed(1)}
            </SvgText>
          </React.Fragment>
        ))}

        {geometry.noonX != null ? (
          <Line
            x1={geometry.noonX}
            y1={padTop}
            x2={geometry.noonX}
            y2={baselineY}
            stroke={isDark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.05)"}
            strokeWidth={1}
            strokeDasharray="3,4"
          />
        ) : null}

        {geometry.gapRects.map((gr, i) => {
          const isEepromBridge = gr.kind === "eeprom_bridge";
          const isEstBuffer = gr.kind === "estimated";
          const zoneFill = isEepromBridge
            ? isDark
              ? "rgba(20, 184, 166, 0.14)"
              : "rgba(204, 251, 241, 0.45)"
            : isEstBuffer
            ? isDark
              ? "rgba(245, 158, 11, 0.14)"
              : "rgba(254, 243, 199, 0.48)"
            : isDark
            ? "rgba(148, 163, 184, 0.12)"
            : "rgba(241, 245, 249, 0.72)";
          const hatchStroke = isEepromBridge
            ? isDark
              ? "rgba(45, 212, 191, 0.24)"
              : "rgba(13, 148, 136, 0.20)"
            : isEstBuffer
            ? isDark
              ? "rgba(251, 191, 36, 0.24)"
              : "rgba(217, 119, 6, 0.22)"
            : "rgba(148, 163, 184, 0.18)";
          const borderStroke = isEepromBridge
            ? isDark
              ? "rgba(45, 212, 191, 0.42)"
              : "rgba(13, 148, 136, 0.35)"
            : isEstBuffer
            ? isDark
              ? "rgba(251, 191, 36, 0.40)"
              : "rgba(217, 119, 6, 0.36)"
            : "rgba(148, 163, 184, 0.32)";
          const labelColor = isEepromBridge
            ? isDark
              ? "#5EEAD4"
              : "#0F766E"
            : isEstBuffer
            ? isDark
              ? "#FCD34D"
              : "#B45309"
            : isDark
            ? "#94A3B8"
            : "#64748B";
          const zoneLabel =
            gr.w >= 118
              ? gr.fullLabel
              : gr.w >= 68
              ? gr.medLabel
              : gr.w >= 34
              ? gr.shortLabel
              : "";
          const centerX = Math.max(
            padLeft + 26,
            Math.min(chartW - padRight - 26, gr.x + gr.w / 2)
          );
          return (
            <React.Fragment key={`gap_${i}`}>
              <Rect x={gr.x} y={padTop} width={gr.w} height={plotH} rx={4} fill={zoneFill} />
              {gr.hatchPath ? (
                <Path d={gr.hatchPath} stroke={hatchStroke} strokeWidth={1.35} fill="none" />
              ) : null}
              {gr.x > padLeft + 3 ? (
                <Line
                  x1={gr.x}
                  y1={padTop}
                  x2={gr.x}
                  y2={baselineY}
                  stroke={borderStroke}
                  strokeWidth={1}
                  strokeDasharray="3,3"
                />
              ) : null}
              {gr.x + gr.w < chartW - padRight - 3 ? (
                <Line
                  x1={gr.x + gr.w}
                  y1={padTop}
                  x2={gr.x + gr.w}
                  y2={baselineY}
                  stroke={borderStroke}
                  strokeWidth={1}
                  strokeDasharray="3,3"
                />
              ) : null}
              {zoneLabel ? (
                <SvgText
                  x={centerX}
                  y={padTop + 13}
                  textAnchor="middle"
                  fill={labelColor}
                  fontSize={9}
                  fontWeight="700"
                >
                  {zoneLabel}
                </SvgText>
              ) : null}
            </React.Fragment>
          );
        })}

        {/* Sunrise-to-Sunset subtle sky gradient ribbon along horizon baseline */}
        <Rect
          x={padLeft}
          y={baselineY - 1}
          width={plotW}
          height={2.5}
          rx={1.25}
          fill="url(#horizonGrad)"
        />

        {/* Sunrise & Sunset X-axis endpoints only (zero colliding middle labels) */}
        <SvgText
          x={padLeft}
          y={baselineY + 16}
          textAnchor="start"
          fill="#64748B"
          fontSize={10}
          fontWeight="600"
        >
          {sunriseText}
        </SvgText>
        <SvgText
          x={chartW - padRight}
          y={baselineY + 16}
          textAnchor="end"
          fill="#64748B"
          fontSize={10}
          fontWeight="600"
        >
          {sunsetText}
        </SvgText>

        {geometry.expectedAreaPath ? (
          <Path d={geometry.expectedAreaPath} fill="url(#skyGrad)" />
        ) : null}

        {sun ? (
          <>
            {geometry.expectedElapsedLinePath ? (
              <Path
                d={geometry.expectedElapsedLinePath}
                fill="none"
                stroke={solarGoldColor}
                strokeWidth={1.9}
                strokeDasharray="4,3"
                strokeLinecap="round"
                opacity={0.95}
              />
            ) : null}
            {geometry.expectedRemainingLinePath ? (
              <Path
                d={geometry.expectedRemainingLinePath}
                fill="none"
                stroke={solarGoldColor}
                strokeWidth={1.55}
                strokeDasharray="4,4"
                strokeLinecap="round"
                opacity={0.48}
              />
            ) : null}
          </>
        ) : geometry.expectedLinePath ? (
          <Path
            d={geometry.expectedLinePath}
            fill="none"
            stroke={solarGoldColor}
            strokeWidth={1.7}
            strokeDasharray="4,4"
            strokeLinecap="round"
          />
        ) : null}

        {showPrevDayOverlay && geometry.prevDayLinePath ? (
          <Path
            d={geometry.prevDayLinePath}
            fill="none"
            stroke="#64748B"
            strokeWidth={1.7}
            strokeDasharray="3,3"
            strokeLinecap="round"
          />
        ) : null}

        {showDcOverlay &&
          geometry.dcLossBandPaths.map((d, i) => (
            <Path key={`dcband_${i}`} d={d} fill="rgba(99, 102, 241, 0.14)" />
          ))}
        {showDcOverlay && geometry.dcLinePath ? (
          <Path
            d={geometry.dcLinePath}
            fill="none"
            stroke="#6366F1"
            strokeWidth={1.9}
            strokeLinecap="round"
          />
        ) : null}

        {!comparePlants
          ? geometry.actualSegments.map((seg, idx) => (
              <React.Fragment key={`seg_${idx}`}>
                {seg.areaPath ? <Path d={seg.areaPath} fill="url(#actGrad)" /> : null}
                {seg.linePath ? (
                  <Path
                    d={seg.linePath}
                    fill="none"
                    stroke={positiveColor}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null}
              </React.Fragment>
            ))
          : geometry.plantLines.map((pl) =>
              pl.path ? (
                <Path
                  key={pl.stationId}
                  d={pl.path}
                  fill="none"
                  stroke={pl.color}
                  strokeWidth={2.2}
                  strokeLinecap="round"
                />
              ) : null
            )}

        {!comparePlants &&
          geometry.estimatedSegments.map((seg, idx) => (
            <React.Fragment key={`est_seg_${idx}`}>
              {seg.areaPath ? <Path d={seg.areaPath} fill="url(#estGrad)" /> : null}
              {seg.linePath ? (
                <Path
                  d={seg.linePath}
                  fill="none"
                  stroke="#EA580C"
                  strokeWidth={2.2}
                  strokeDasharray="5,4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}
            </React.Fragment>
          ))}

        {/* Website-style live sunbeam drop cone + kW readout on active daytime today */}
        {sun ? (
          <>
            <Polygon
              points={`${(sun.x - 10).toFixed(1)},${(sun.y + 4).toFixed(1)} ${(sun.x + 10).toFixed(
                1
              )},${(sun.y + 4).toFixed(1)} ${(sun.x + 20).toFixed(1)},${(baselineY - 1).toFixed(
                1
              )} ${(sun.x - 20).toFixed(1)},${(baselineY - 1).toFixed(1)}`}
              fill="url(#sunBeamGrad)"
            />
            <Line
              x1={sun.x}
              x2={sun.x}
              y1={sun.y + 7}
              y2={baselineY}
              stroke={beamColor}
              strokeWidth={1.15}
              strokeDasharray="3,3"
              opacity={0.68}
            />
            {!isScrubbing && sun.kwLabel ? (
              <SvgText
                x={sun.x}
                y={Math.max(padTop + 10, sun.y - 16)}
                textAnchor={sunLabelAnchor}
                fill={sun.isLiveConfirmed ? "#065F46" : "#B45309"}
                fontSize={10.5}
                fontWeight="700"
              >
                {sun.kwLabel}
              </SvgText>
            ) : null}
          </>
        ) : null}
      </Svg>
    );
  }
);

/**
 * Lightweight scrub crosshair overlay updated independently during touch gestures.
 */
const DayScrubOverlaySvg = React.memo<{
  chartW: number;
  chartH: number;
  padTop: number;
  baselineY: number;
  activePoint: CurveCoordPoint | null;
  visible: boolean;
  showDcOverlay: boolean;
  showPrevDayOverlay: boolean;
}>(
  ({
    chartW,
    chartH,
    padTop,
    baselineY,
    activePoint,
    visible,
    showDcOverlay,
    showPrevDayOverlay,
  }) => {
    if (!visible || !activePoint) return null;
    return (
      <Svg
        pointerEvents="none"
        width={chartW}
        height={chartH}
        style={StyleSheet.absoluteFill}
      >
        <Line
          x1={activePoint.x}
          y1={padTop}
          x2={activePoint.x}
          y2={baselineY}
          stroke="rgba(15,23,42,0.34)"
          strokeWidth={1.3}
          strokeDasharray="3,3"
        />
        <Circle
          cx={activePoint.x}
          cy={activePoint.expY}
          r={3.5}
          fill="#F59E0B"
          stroke="#FFFFFF"
          strokeWidth={1.4}
        />
        {showDcOverlay && activePoint.dcY != null && (
          <Circle
            cx={activePoint.x}
            cy={activePoint.dcY}
            r={3.8}
            fill="#6366F1"
            stroke="#FFFFFF"
            strokeWidth={1.5}
          />
        )}
        {showPrevDayOverlay && activePoint.prevY != null && (
          <Circle
            cx={activePoint.x}
            cy={activePoint.prevY}
            r={3.8}
            fill="#64748B"
            stroke="#FFFFFF"
            strokeWidth={1.5}
          />
        )}
        {activePoint.actY != null ? (
          <>
            <Circle
              cx={activePoint.x}
              cy={activePoint.actY}
              r={8}
              fill="#10B981"
              opacity={0.22}
            />
            <Circle
              cx={activePoint.x}
              cy={activePoint.actY}
              r={4.5}
              fill="#059669"
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          </>
        ) : activePoint.estY != null ? (
          <>
            <Circle
              cx={activePoint.x}
              cy={activePoint.estY}
              r={7.5}
              fill="#F59E0B"
              opacity={0.22}
            />
            <Circle
              cx={activePoint.x}
              cy={activePoint.estY}
              r={4.5}
              fill="#EA580C"
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          </>
        ) : null}
      </Svg>
    );
  }
);

interface BarItemView {
  key: string;
  topLabel: string;
  bottomLabel: string;
  subLabel: string;
  value: number;
  realValue?: number;
  bufferValue?: number;
  dataStatus?: string;
  ymd?: string;
  isToday: boolean;
  perPlant?: Record<string, { kwh: number; realKwh?: number; bufferKwh?: number; expectedKwh?: number }>;
}

const HistoryBarColumn = React.memo<{
  item: BarItemView;
  idx: number;
  maxBarValue: number;
  barWidth: number;
  revealKey: string;
  isMonthScroll: boolean;
  isBest: boolean;
  isSelected: boolean;
  showTopValue: boolean;
  comparePlantIds?: string[];
  isDark?: boolean;
  onTap: (idx: number) => void;
  onHoldDay: (ymd?: string) => void;
}>(
  ({
    item,
    idx,
    maxBarValue,
    barWidth,
    revealKey,
    isMonthScroll,
    isBest,
    isSelected,
    showTopValue,
    comparePlantIds = [],
    isDark = false,
    onTap,
    onHoldDay,
  }) => {
    const frac =
      item.value <= 0
        ? item.isToday
          ? 0.045
          : 0.025
        : Math.max(0.07, Math.min(1, item.value / maxBarValue));
    const targetH = Math.max(4, Math.round(frac * 124));
    const gradColors = getSolarBarColors({
      value: item.value,
      maxVal: maxBarValue,
      isBest,
      isToday: item.isToday,
      isSelected,
    });
    const highlightCol = isSelected || (item.isToday && !isMonthScroll);

    const growAnim = useRef(new Animated.Value(0)).current;
    const pressScale = useRef(new Animated.Value(1)).current;
    const selectAnim = useRef(new Animated.Value(isSelected ? 1 : 0)).current;

    useEffect(() => {
      growAnim.stopAnimation();
      growAnim.setValue(0.04);
      const anim = Animated.sequence([
        Animated.delay(Math.min(idx, 12) * 16),
        Animated.spring(growAnim, {
          toValue: 1,
          stiffness: 250,
          damping: 23,
          mass: 0.85,
          useNativeDriver: true,
        }),
      ]);
      anim.start();
      return () => anim.stop();
    }, [revealKey, idx, growAnim]);

    useEffect(() => {
      Animated.spring(selectAnim, {
        toValue: isSelected ? 1 : 0,
        stiffness: 400,
        damping: 22,
        useNativeDriver: true,
      }).start();
    }, [isSelected, selectAnim]);

    const handleIn = useCallback(() => {
      Animated.spring(pressScale, {
        toValue: 0.92,
        stiffness: 520,
        damping: 26,
        useNativeDriver: true,
      }).start();
    }, [pressScale]);

    const handleOut = useCallback(() => {
      Animated.spring(pressScale, {
        toValue: 1,
        stiffness: 420,
        damping: 20,
        useNativeDriver: true,
      }).start();
    }, [pressScale]);

    const barShiftY = growAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [targetH / 2, 0],
    });
    const combinedScale = Animated.multiply(
      pressScale,
      selectAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [1, 1.045],
      })
    );

    const hasBuf = (item.bufferValue ?? 0) > 0.05 && item.value > 0.05;
    const realPart = Math.max(0, item.realValue ?? 0);
    const bufPart = Math.max(0, item.bufferValue ?? 0);
    const bufHeightPx =
      hasBuf && realPart > 0.05
        ? Math.max(4, Math.min(targetH - 4, Math.round((bufPart / Math.max(0.1, item.value)) * targetH)))
        : 0;

    return (
      <Pressable
        onPressIn={handleIn}
        onPressOut={handleOut}
        onPress={() => onTap(idx)}
        onLongPress={() => item.ymd && onHoldDay(item.ymd)}
        delayLongPress={260}
        hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
        style={[
          styles.barCol,
          isMonthScroll && { width: 32, flex: 0, marginHorizontal: 1 },
          highlightCol && (isDark ? { borderRadius: 10, backgroundColor: "rgba(255,255,255,0.06)" } : styles.barColHighlight),
          isSelected && (isDark ? { borderRadius: 10, backgroundColor: "rgba(251,191,36,0.14)" } : styles.barColSelected),
        ]}
      >
        <Animated.View style={{ alignItems: "center", width: "100%", transform: [{ scale: combinedScale }] }}>
          <View style={styles.barTopSlot}>
            {showTopValue ? (
              <Text
                style={[
                  styles.barTopVal,
                  TABULAR_NUMS,
                  isDark && { color: "#CBD5E1" },
                  hasBuf && { color: isDark ? "#FCD34D" : "#B45309" },
                  isBest && styles.barTopValBest,
                  isSelected && [styles.barTopValSelected, isDark && { color: "#F8FAFC" }],
                ]}
                numberOfLines={1}
              >
                {hasBuf ? `~${formatCompactKwh(item.value)}` : formatCompactKwh(item.value)}
              </Text>
            ) : null}
          </View>

          <View
            style={[
              styles.barTrack,
              {
                width: comparePlantIds.length >= 2 ? Math.max(barWidth, comparePlantIds.length * 7 + 4) : barWidth,
                borderRadius: 999,
                backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#F1F5F9",
              },
            ]}
          >
            {comparePlantIds.length >= 2 && item.perPlant ? (
              <Animated.View
                style={{
                  flexDirection: "row",
                  alignItems: "flex-end",
                  justifyContent: "center",
                  gap: 2,
                  height: 124,
                  transform: [{ scaleY: growAnim }],
                }}
              >
                {comparePlantIds.slice(0, 3).map((sid, pIdx) => {
                  const pVal = Math.max(0, Number(item.perPlant?.[sid]?.kwh ?? 0));
                  const pFrac = pVal <= 0 ? 0.03 : Math.max(0.06, Math.min(1, pVal / maxBarValue));
                  const pH = Math.max(3, Math.round(pFrac * 124));
                  const subW = Math.max(4, Math.floor((barWidth + 4) / Math.min(3, comparePlantIds.length)) - 1);
                  return (
                    <View
                      key={sid}
                      style={{
                        width: subW,
                        height: pH,
                        borderRadius: 999,
                        backgroundColor: PLANT_LINE_COLORS[pIdx % PLANT_LINE_COLORS.length],
                      }}
                    />
                  );
                })}
              </Animated.View>
            ) : (
            <Animated.View
              style={{
                width: barWidth,
                height: targetH,
                borderRadius: 999,
                overflow: "hidden",
                flexDirection: "column",
                transform: [{ translateY: barShiftY }, { scaleY: growAnim }],
              }}
            >
              {hasBuf && bufHeightPx > 0 ? (
                <>
                  <LinearGradient
                    colors={["#FDBA74", "#F59E0B"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    style={{
                      width: "100%",
                      height: bufHeightPx,
                      borderBottomWidth: 1,
                      borderBottomColor: "rgba(255,255,255,0.85)",
                    }}
                  />
                  <LinearGradient
                    colors={gradColors}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    style={{ flex: 1, width: "100%" }}
                  />
                </>
              ) : (
                <LinearGradient
                  colors={hasBuf ? ["#FBBF24", "#EA580C"] : gradColors}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                  style={{ width: "100%", height: "100%", borderRadius: 999 }}
                />
              )}
            </Animated.View>
            )}
          </View>

          <Text
            style={[
              styles.barLabel,
              TABULAR_NUMS,
              isDark && { color: "#94A3B8" },
              (isSelected || item.isToday) && [styles.barLabelActive, isDark && { color: "#F8FAFC" }],
            ]}
            numberOfLines={1}
          >
            {item.topLabel}
          </Text>
          {item.bottomLabel ? (
            <Text
              style={[
                styles.barSubDate,
                TABULAR_NUMS,
                isDark && { color: "#64748B" },
                (isSelected || item.isToday) && [styles.barLabelActive, isDark && { color: "#CBD5E1" }],
              ]}
              numberOfLines={1}
            >
              {item.bottomLabel}
            </Text>
          ) : null}
        </Animated.View>
      </Pressable>
    );
  }
);

const HistoryMinuteTicker = React.memo<{
  isForeground: boolean;
  onMinuteTick: (minuteOfDay: number) => void;
}>(({ isForeground, onMinuteTick }) => {
  const isTabActive = useIsTabActive();

  useEffect(() => {
    if (!isTabActive || !isForeground) return;
    onMinuteTick(getTodayIstParts().minuteOfDay);
    const id = setInterval(() => {
      onMinuteTick(getTodayIstParts().minuteOfDay);
    }, 30000);
    return () => clearInterval(id);
  }, [isTabActive, isForeground, onMinuteTick]);

  return null;
});

const DayScoreRightBox = React.memo<{
  matchPct: number;
  label: string;
}>(({ matchPct, label }) => {
  const color = matchPct >= 90 ? "#059669" : matchPct >= 70 ? "#0284C7" : "#D97706";
  return (
    <View style={styles.scoreRightBox}>
      <Text style={styles.matchLabel}>{label}</Text>
      <RollingNumber
        value={matchPct}
        suffix="%"
        style={[styles.matchPct, { color }]}
        suffixStyle={[styles.matchPct, { color }]}
      />
    </View>
  );
});

interface DayInteractiveChartStageProps {
  chartW: number;
  chartH: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  plotW: number;
  plotH: number;
  baselineY: number;
  curveGeometry: CurveGeometry;
  isHydrating: boolean;
  loadError: boolean;
  matchPct: number | null | undefined;
  isMixed: boolean;
  overviewTodayEst: boolean;
  overviewLiveKw: number;
  nowMinuteOfDay: number;
  showDcOverlay: boolean;
  showPrevDayOverlay: boolean;
  comparePlants: boolean;
  sunriseAxis: string;
  sunsetAxis: string;
  palette: ReturnType<typeof getAtmospherePalette>;
  hc: ReturnType<typeof useAppLanguage>["copy"]["history"];
  yesterdayLabel: string;
  loadFailedHint: string;
  syncStatusHint: string;
  isForeground: boolean;
  resetToken: number;
  onScrubActiveChange: (active: boolean) => void;
}

const DayInteractiveChartStage = React.memo<DayInteractiveChartStageProps>(
  ({
    chartW,
    chartH,
    padLeft,
    padRight,
    padTop,
    plotW,
    plotH,
    baselineY,
    curveGeometry,
    isHydrating,
    loadError,
    matchPct,
    isMixed,
    overviewTodayEst,
    overviewLiveKw,
    nowMinuteOfDay,
    showDcOverlay,
    showPrevDayOverlay,
    comparePlants,
    sunriseAxis,
    sunsetAxis,
    palette,
    hc,
    yesterdayLabel,
    loadFailedHint,
    syncStatusHint,
    isForeground,
    resetToken,
    onScrubActiveChange,
  }) => {
    const [scrubIdx, setScrubIdx] = useState<number | null>(null);
    const coordsLengthRef = useRef(0);
    coordsLengthRef.current = curveGeometry.coords.length;
    const lastScrubIdxRef = useRef<number | null>(null);
    const lastHapticIdxRef = useRef<number>(-1);
    const lastReportedActiveRef = useRef<boolean>(false);
    const onScrubActiveChangeRef = useRef(onScrubActiveChange);
    onScrubActiveChangeRef.current = onScrubActiveChange;

    const applyScrub = useCallback((nextIdx: number | null) => {
      if (lastScrubIdxRef.current !== nextIdx) {
        lastScrubIdxRef.current = nextIdx;
        setScrubIdx(nextIdx);
      }
      const nextActive = nextIdx !== null;
      if (lastReportedActiveRef.current !== nextActive) {
        lastReportedActiveRef.current = nextActive;
        onScrubActiveChangeRef.current(nextActive);
      }
    }, []);

    useEffect(() => {
      applyScrub(null);
    }, [resetToken, applyScrub]);

    const panResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onMoveShouldSetPanResponder: () => true,
          onPanResponderTerminationRequest: () => false,
          onPanResponderGrant: (evt) => {
            const len = coordsLengthRef.current;
            if (len <= 1) return;
            const x = evt.nativeEvent.locationX - padLeft;
            const idx = Math.max(0, Math.min(len - 1, Math.round((x / plotW) * (len - 1))));
            applyScrub(idx);
            lastHapticIdxRef.current = idx;
            triggerHaptic("light");
          },
          onPanResponderMove: (evt) => {
            const len = coordsLengthRef.current;
            if (len <= 1) return;
            const x = evt.nativeEvent.locationX - padLeft;
            const idx = Math.max(0, Math.min(len - 1, Math.round((x / plotW) * (len - 1))));
            applyScrub(idx);
            if (Math.abs(idx - lastHapticIdxRef.current) >= 8) {
              lastHapticIdxRef.current = idx;
              triggerHaptic("light");
            }
          },
          onPanResponderRelease: () => {},
        }),
      [plotW, padLeft, applyScrub]
    );

    const activePoint = useMemo(() => {
      if (curveGeometry.coords.length === 0) return null;
      if (scrubIdx != null && curveGeometry.coords[scrubIdx]) {
        return curveGeometry.coords[scrubIdx];
      }
      if (curveGeometry.lastActualIdx >= 0 && curveGeometry.coords[curveGeometry.lastActualIdx]) {
        const lastPt = curveGeometry.coords[curveGeometry.lastActualIdx];
        if (
          curveGeometry.sunInfo &&
          Math.abs(curveGeometry.coords[curveGeometry.sunInfo.nowIdx]?.minute - lastPt.minute) > 25
        ) {
          return curveGeometry.coords[curveGeometry.sunInfo.nowIdx];
        }
        return lastPt;
      }
      if (curveGeometry.sunInfo && curveGeometry.coords[curveGeometry.sunInfo.nowIdx]) {
        return curveGeometry.coords[curveGeometry.sunInfo.nowIdx];
      }
      for (let i = curveGeometry.coords.length - 1; i >= 0; i--) {
        if (curveGeometry.coords[i].estimatedKw != null && curveGeometry.coords[i].estimatedKw! > 0.02) {
          return curveGeometry.coords[i];
        }
      }
      return curveGeometry.coords[Math.floor(curveGeometry.coords.length / 2)];
    }, [curveGeometry, scrubIdx]);

    const isScrubbing = scrubIdx != null;
    const isOfflineFallbackEstPt =
      activePoint != null &&
      activePoint.actualKw == null &&
      activePoint.estimatedKw == null &&
      overviewTodayEst &&
      activePoint.minute <= nowMinuteOfDay &&
      activePoint.expectedKw > 0.01;
    const fallbackEstKw = isOfflineFallbackEstPt
      ? Math.abs(activePoint!.minute - nowMinuteOfDay) <= 10 && overviewLiveKw > 0.02
        ? overviewLiveKw
        : activePoint!.expectedKw
      : null;
    const isRealPt = activePoint?.actualKw != null;
    const isEstPt = !isRealPt && (activePoint?.estimatedKw != null || fallbackEstKw != null);
    const displayKw = isRealPt
      ? activePoint!.actualKw!
      : isEstPt
      ? activePoint!.estimatedKw ?? fallbackEstKw!
      : null;
    const kwStr = displayKw != null ? `${isEstPt ? "~" : ""}${displayKw.toFixed(2)}` : "--";

    return (
      <>
        {/* Aligned Scrubbing Telemetry Header */}
        <View style={styles.scrubRow}>
          <Pressable
            onPress={() => {
              if (scrubIdx != null) {
                triggerHaptic("light");
                applyScrub(null);
              }
            }}
            style={styles.scrubLeftCol}
          >
            <Text style={[styles.scrubTime, TABULAR_NUMS]}>
              {activePoint ? formatClock12h(activePoint.time) : isHydrating ? "..." : "--"}
              {" · "}
              <Text style={isScrubbing ? styles.scrubModeSelected : undefined}>
                {isScrubbing ? hc.scrubSelected : hc.scrubLatest}
              </Text>
            </Text>

            {isHydrating ? (
              <SkeletonBox width={190} height={24} borderRadius={6} style={{ marginTop: 4 }} />
            ) : (
              <View style={styles.scrubValues}>
                {isScrubbing ? (
                  <Text
                    style={[
                      styles.scrubActual,
                      { color: palette.textPrimary },
                      TABULAR_NUMS,
                      isEstPt && { color: palette.isDark ? "#FBBF24" : "#B45309" },
                    ]}
                  >
                    {kwStr} <Text style={[styles.scrubUnitInline, { color: palette.textMuted }]}>kW</Text>
                  </Text>
                ) : (
                  <RollingNumber
                    value={kwStr}
                    suffix=" kW"
                    style={[
                      styles.scrubActual,
                      { color: palette.textPrimary },
                      isEstPt && { color: palette.isDark ? "#FBBF24" : "#B45309" },
                    ]}
                    suffixStyle={[styles.scrubUnitInline, { color: palette.textMuted }]}
                  />
                )}

                {isRealPt || isEstPt ? (
                  <View
                    style={
                      isEstPt
                        ? [
                            styles.sourceBadgeEst,
                            palette.isDark && {
                              backgroundColor: "rgba(245,158,11,0.16)",
                              borderColor: "rgba(251,191,36,0.35)",
                            },
                          ]
                        : [
                            styles.sourceBadgeReal,
                            palette.isDark && {
                              backgroundColor: "rgba(16,185,129,0.16)",
                              borderColor: "rgba(52,211,153,0.35)",
                            },
                          ]
                    }
                  >
                    <Text
                      style={[
                        styles.sourceBadgeText,
                        {
                          color: isEstPt
                            ? palette.isDark
                              ? "#FCD34D"
                              : "#B45309"
                            : palette.isDark
                            ? "#6EE7B7"
                            : "#047857",
                        },
                      ]}
                    >
                      {isEstPt ? (isMixed ? hc.outageBufTag : hc.estimatedTag) : hc.realTag}
                    </Text>
                  </View>
                ) : null}

                <View
                  style={[
                    styles.expectedChip,
                    palette.isDark && {
                      backgroundColor: "rgba(245,158,11,0.14)",
                      borderColor: "rgba(251,191,36,0.28)",
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.expectedChipText,
                      { color: palette.isDark ? "#FCD34D" : "#B45309" },
                      TABULAR_NUMS,
                    ]}
                  >
                    {hc.legSky} {activePoint ? activePoint.expectedKw.toFixed(2) : "--"} kW
                  </Text>
                </View>

                {showDcOverlay && activePoint?.dcKw != null ? (
                  <Text style={[styles.overlayVal, TABULAR_NUMS, { color: "#4F46E5" }]}>
                    {hc.btnPanelPower} {activePoint.dcKw.toFixed(2)}
                  </Text>
                ) : null}
                {showPrevDayOverlay && activePoint?.prevDayKw != null ? (
                  <Text style={[styles.overlayVal, TABULAR_NUMS, { color: "#475569" }]}>
                    {yesterdayLabel} {activePoint.prevDayKw.toFixed(2)}
                  </Text>
                ) : null}
              </View>
            )}
          </Pressable>

          {isHydrating ? (
            <SkeletonBox width={54} height={30} borderRadius={8} />
          ) : matchPct != null ? (
            <DayScoreRightBox matchPct={matchPct} label={hc.dayScore} />
          ) : null}
        </View>

        {/* Two-Layer Memoized Chart (static spline + lightweight crosshair overlay) */}
        {isHydrating ? (
          loadError ? (
            <View style={styles.retryBox}>
              <Text style={[styles.retryHintText, { color: palette.textMuted }]}>
                {loadFailedHint} {syncStatusHint}
              </Text>
            </View>
          ) : (
            <View style={styles.chartSkeletonWrap}>
              <SkeletonBox width="100%" height={182} borderRadius={14} />
            </View>
          )
        ) : (
          <View style={{ width: chartW, height: chartH }} {...panResponder.panHandlers}>
            <DayCurveStaticSvg
              chartW={chartW}
              chartH={chartH}
              padLeft={padLeft}
              padRight={padRight}
              padTop={padTop}
              plotW={plotW}
              plotH={plotH}
              baselineY={baselineY}
              geometry={curveGeometry}
              showDcOverlay={showDcOverlay}
              showPrevDayOverlay={showPrevDayOverlay}
              comparePlants={comparePlants}
              isScrubbing={isScrubbing}
              sunriseText={sunriseAxis}
              sunsetText={sunsetAxis}
              positiveColor={palette.positiveColor}
              solarGoldColor={palette.solarGoldColor}
              isDark={palette.isDark}
            />
            {curveGeometry.sunInfo ? (
              <LiveSunBeacon
                sun={curveGeometry.sunInfo}
                dimmed={isScrubbing}
                active={!isScrubbing && isForeground}
              />
            ) : null}
            <DayScrubOverlaySvg
              chartW={chartW}
              chartH={chartH}
              padTop={padTop}
              baselineY={baselineY}
              activePoint={activePoint}
              visible={isScrubbing || !curveGeometry.sunInfo}
              showDcOverlay={showDcOverlay}
              showPrevDayOverlay={showPrevDayOverlay}
            />
            {isScrubbing && activePoint
              ? (() => {
                  const pillW = 160;
                  const pillLeft = Math.max(
                    6,
                    Math.min(chartW - pillW - 6, activePoint.x - pillW / 2)
                  );
                  const anchorY = activePoint.actY ?? activePoint.estY ?? activePoint.expY;
                  const pillTop = Math.max(4, Math.min(baselineY - 48, anchorY - 48));
                  const floatEstPt =
                    activePoint.actualKw == null && activePoint.estimatedKw != null;
                  const floatRealPt = activePoint.actualKw != null;
                  const valText = floatRealPt
                    ? `${activePoint.actualKw!.toFixed(2)} kW`
                    : floatEstPt
                    ? `~${activePoint.estimatedKw!.toFixed(2)} kW`
                    : "--";
                  return (
                    <View
                      pointerEvents="none"
                      style={[
                        styles.scrubFloatPill,
                        {
                          width: pillW,
                          left: pillLeft,
                          top: pillTop,
                          backgroundColor: palette.isDark
                            ? "rgba(15, 23, 42, 0.94)"
                            : "rgba(255, 255, 255, 0.96)",
                          borderColor: palette.cardBorder,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.scrubFloatTime,
                          { color: palette.textMuted },
                          TABULAR_NUMS,
                        ]}
                        numberOfLines={1}
                      >
                        {formatClock12h(activePoint.time)}
                        {floatEstPt
                          ? ` · ${isMixed ? hc.outageBufTag : hc.estimatedTag}`
                          : floatRealPt
                          ? ` · ${hc.realTag}`
                          : ""}
                      </Text>
                      <Text
                        style={[
                          styles.scrubFloatVals,
                          { color: palette.textPrimary },
                          TABULAR_NUMS,
                        ]}
                        numberOfLines={1}
                      >
                        <Text
                          style={{
                            color: floatEstPt
                              ? palette.isDark
                                ? "#FB923C"
                                : "#EA580C"
                              : palette.positiveColor,
                          }}
                        >
                          {valText}
                        </Text>
                        {" · "}
                        <Text style={{ color: palette.solarGoldColor }}>
                          ~{activePoint.expectedKw.toFixed(2)}
                        </Text>
                      </Text>
                    </View>
                  );
                })()
              : null}
          </View>
        )}
      </>
    );
  }
);

export const HistoryScreen: React.FC = React.memo(() => {
  const { user, activeContext, atmosphereMode, dataVersion, isForeground, istYmd } =
    useSolarMeta();
  const { isOffline, isDeviceOffline } = useSolarSyncStatus();
  const isTabActive = useIsTabActive();
  const overview = useSolarOverview();
  const { registerBackInterceptor } = useSolarActions();
  const { lang, copy } = useAppLanguage();
  const hc = copy.history;
  const palette = useMemo(() => getAtmospherePalette(atmosphereMode), [atmosphereMode]);
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const modes = useMemo<Array<{ id: HistoryMode; label: string }>>(
    () => [
      { id: "day", label: hc.modes.day },
      { id: "week", label: hc.modes.week },
      { id: "month", label: hc.modes.month },
      { id: "year", label: hc.modes.year },
    ],
    [hc.modes]
  );

  const todayYmd = istYmd;
  const currentYm = todayYmd.slice(0, 7);
  const currentYear = parseInt(todayYmd.slice(0, 4), 10) || 2026;
  const prevTodayYmdRef = useRef<string>(todayYmd);

  const [mode, setMode] = useState<HistoryMode>("day");
  const [selectedDate, setSelectedDate] = useState<string>(todayYmd);
  const [selectedWeekEnd, setSelectedWeekEnd] = useState<string>(todayYmd);
  const [selectedYm, setSelectedYm] = useState<string>(currentYm);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);

  useEffect(() => {
    const prevToday = prevTodayYmdRef.current;
    if (prevToday === todayYmd) return;
    prevTodayYmdRef.current = todayYmd;
    const prevYm = prevToday.slice(0, 7);
    const prevYr = parseInt(prevToday.slice(0, 4), 10) || currentYear;
    setSelectedDate((d) => (d === prevToday ? todayYmd : d));
    setSelectedWeekEnd((w) => (w === prevToday ? todayYmd : w));
    setSelectedYm((ym) => (ym === prevYm ? currentYm : ym));
    setSelectedYear((y) => (y === prevYr ? currentYear : y));
  }, [todayYmd, currentYm, currentYear]);

  const getHistoryCacheKey = useCallback(
    (ctx: string, m: HistoryMode, d: string, weekEnd: string, ym: string, yr: number) => {
      const subKey =
        m === "day" ? d : m === "week" ? weekEnd : m === "month" ? ym : String(yr);
      return `history_${ctx}_${m}_${subKey}`;
    },
    []
  );

  const initialCacheKey = `history_${activeContext}_day_${todayYmd}`;
  const [data, setData] = useState<HistoryPayload | null>(() =>
    solarClient.readMemCache<HistoryPayload>(initialCacheKey)
  );
  const [loadError, setLoadError] = useState<boolean>(false);
  const [isScrubActive, setIsScrubActive] = useState<boolean>(false);
  const [scrubResetToken, setScrubResetToken] = useState<number>(0);
  const [comparePlants, setComparePlants] = useState<boolean>(false);
  const [showDcOverlay, setShowDcOverlay] = useState<boolean>(false);
  const [showPrevDayOverlay, setShowPrevDayOverlay] = useState<boolean>(false);
  const [selectedBarIdx, setSelectedBarIdx] = useState<number | null>(null);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  const requestSeqRef = useRef<number>(0);
  const lastFetchedVersionRef = useRef<number>(-1);
  const dataVersionRef = useRef<number>(dataVersion);
  dataVersionRef.current = dataVersion;
  const hasOverview = Boolean(overview);
  const monthScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const didAutoScrollMonthRef = useRef<string>("");
  const [nowMinuteOfDay, setNowMinuteOfDay] = useState<number>(() => getTodayIstParts().minuteOfDay);

  const dataRef = useRef<HistoryPayload | null>(data);
  dataRef.current = data;

  const hydrateInstant = useCallback(
    (ctx: string, m: HistoryMode, d: string, weekEnd: string, ym: string, yr: number) => {
      const mem = solarClient.readMemCache<HistoryPayload>(
        getHistoryCacheKey(ctx, m, d, weekEnd, ym, yr)
      );
      if (mem) {
        setData(mem);
        return;
      }
      if (m === "week") {
        const synthesized = synthesizeWeekFromMonthCache(ctx, weekEnd, dataRef.current);
        if (synthesized) setData(synthesized);
      }
    },
    [getHistoryCacheKey]
  );

  const handleSelectMode = useCallback(
    (nextMode: HistoryMode) => {
      setScrubResetToken((n) => n + 1);
      setIsScrubActive(false);
      setSelectedBarIdx(null);
      if (nextMode === "month") didAutoScrollMonthRef.current = "";
      hydrateInstant(activeContext, nextMode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
      setMode(nextMode);
    },
    [activeContext, selectedDate, selectedWeekEnd, selectedYm, selectedYear, hydrateInstant]
  );

  const handleSelectDate = useCallback(
    (nextDate: string) => {
      setScrubResetToken((n) => n + 1);
      setIsScrubActive(false);
      hydrateInstant(activeContext, "day", nextDate, selectedWeekEnd, selectedYm, selectedYear);
      setSelectedDate(nextDate);
    },
    [activeContext, selectedWeekEnd, selectedYm, selectedYear, hydrateInstant]
  );

  const handleSelectWeekEnd = useCallback(
    (nextWeekEnd: string) => {
      setSelectedBarIdx(null);
      hydrateInstant(activeContext, "week", selectedDate, nextWeekEnd, selectedYm, selectedYear);
      setSelectedWeekEnd(nextWeekEnd);
    },
    [activeContext, selectedDate, selectedYm, selectedYear, hydrateInstant]
  );

  const handleSelectYm = useCallback(
    (nextYm: string) => {
      setSelectedBarIdx(null);
      didAutoScrollMonthRef.current = "";
      hydrateInstant(activeContext, "month", selectedDate, selectedWeekEnd, nextYm, selectedYear);
      setSelectedYm(nextYm);
    },
    [activeContext, selectedDate, selectedWeekEnd, selectedYear, hydrateInstant]
  );

  const handleSelectYear = useCallback(
    (nextYear: number) => {
      setSelectedBarIdx(null);
      hydrateInstant(activeContext, "year", selectedDate, selectedWeekEnd, selectedYm, nextYear);
      setSelectedYear(nextYear);
    },
    [activeContext, selectedDate, selectedWeekEnd, selectedYm, hydrateInstant]
  );

  const handleExportPdf = useCallback(async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const targetPeriod: SolarReportPeriod =
        mode === "day" ? "day" : mode === "week" ? "week" : "month";
      const targetYm =
        mode === "month"
          ? selectedYm
          : selectedYear === currentYear
          ? currentYm
          : `${selectedYear}-01`;

      const resolveHistory = async (): Promise<HistoryPayload | null> => {
        if (
          data &&
          ((targetPeriod === "day" && mode === "day" && data.mode === "day" && data.selectedYmd === selectedDate) ||
            (targetPeriod === "week" && mode === "week" && data.mode === "week" && data.past7Days?.length > 0) ||
            (targetPeriod === "month" && mode === "month" && data.mode === "month" && data.selectedYm === targetYm))
        ) {
          return data;
        }
        const cacheKey = getHistoryCacheKey(
          activeContext,
          targetPeriod,
          selectedDate,
          selectedWeekEnd,
          targetYm,
          selectedYear
        );
        const mem = solarClient.readMemCache<HistoryPayload>(cacheKey);
        if (mem) return mem;
        const swr = await solarClient.readSwrCache<HistoryPayload>(cacheKey);
        if (swr) return swr;
        return solarClient.getHistory(activeContext, {
          mode: targetPeriod,
          date: targetPeriod === "day" ? selectedDate : targetPeriod === "week" ? selectedWeekEnd : undefined,
          ym: targetPeriod === "month" ? targetYm : undefined,
        });
      };

      const resolveSavings = async (): Promise<SavingsPayload | null> => {
        if (targetPeriod !== "month") return null;
        const mem = solarClient.readMemCache<SavingsPayload>(`savings_${activeContext}`);
        if (mem) return mem;
        const swr = await solarClient.readSwrCache<SavingsPayload>(`savings_${activeContext}`);
        if (swr) return swr;
        return solarClient.getSavings(activeContext);
      };

      const [{ exportSolarPdfWithPrompt }, historyPayload, savingsPayload] = await Promise.all([
        import("../services/solarPdfService"),
        resolveHistory(),
        resolveSavings(),
      ]);

      await exportSolarPdfWithPrompt(
        {
          period: targetPeriod,
          lang,
          overview,
          history: historyPayload,
          savings: savingsPayload,
        },
        {
          onStart: () => setExportingPdf(true),
          onFinish: () => setExportingPdf(false),
          onSuccessHaptic: () => triggerHaptic("success"),
        }
      );
    } finally {
      setExportingPdf(false);
    }
  }, [
    exportingPdf,
    mode,
    selectedYm,
    selectedYear,
    currentYear,
    currentYm,
    data,
    selectedDate,
    selectedWeekEnd,
    activeContext,
    getHistoryCacheKey,
    lang,
    overview,
  ]);

  const loadHistory = useCallback(
    async (m: HistoryMode, d: string, weekEnd: string, ym: string, yr: number) => {
      const reqId = ++requestSeqRef.current;
      setLoadError(false);
      const cacheKey = getHistoryCacheKey(activeContext, m, d, weekEnd, ym, yr);
      const mem = solarClient.readMemCache<HistoryPayload>(cacheKey);
      let hasLocal = Boolean(mem);
      if (mem) {
        setData(mem);
      } else {
        const cached = await solarClient.readSwrCache<HistoryPayload>(cacheKey);
        if (requestSeqRef.current !== reqId) return;
        if (cached) {
          hasLocal = true;
          setData(cached);
        }
      }
      const fresh = await solarClient.getHistory(activeContext, {
        mode: m,
        date: m === "day" ? d : m === "week" ? weekEnd : undefined,
        ym: m === "month" ? ym : undefined,
        year: m === "year" ? yr : undefined,
      });
      if (requestSeqRef.current !== reqId) return;
      if (fresh) {
        // Ignore stale week payload if backend didn't slice past week yet while synthesized data is already shown
        if (m === "week") {
          const lastYmd = fresh.past7Days?.[fresh.past7Days.length - 1]?.ymd;
          if (lastYmd && lastYmd !== weekEnd) return;
        }
        setLoadError(false);
        lastFetchedVersionRef.current = dataVersionRef.current;
        setData(fresh);
      } else if (!hasLocal && !dataRef.current) {
        setLoadError(true);
      }
    },
    [activeContext, getHistoryCacheKey]
  );

  useEffect(() => {
    setScrubResetToken((n) => n + 1);
    setIsScrubActive(false);
    setSelectedBarIdx(null);
    hydrateInstant(activeContext, mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
  }, [mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear, activeContext, hydrateInstant]);

  useEffect(() => {
    if (!hasOverview) return;
    if (!isTabActive && dataRef.current) return;
    loadHistory(mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
  }, [
    mode,
    selectedDate,
    selectedWeekEnd,
    selectedYm,
    selectedYear,
    activeContext,
    dataVersion,
    hasOverview,
    isTabActive,
    isOffline,
    loadHistory,
  ]);

  useEffect(() => {
    if (!loadError || !isForeground || !isTabActive || isDeviceOffline) return;
    const retryTimer = setTimeout(() => {
      loadHistory(mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
    }, 6000);
    return () => clearTimeout(retryTimer);
  }, [
    loadError,
    isForeground,
    isTabActive,
    isDeviceOffline,
    mode,
    selectedDate,
    selectedWeekEnd,
    selectedYm,
    selectedYear,
    loadHistory,
  ]);

  const handleTabFocus = useCallback(() => {
    const key = getHistoryCacheKey(activeContext, mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
    const swrTs = solarClient.readSwrUpdatedAt(key) || 0;
    const stale = Date.now() - swrTs > 45000;
    const versionBehind = lastFetchedVersionRef.current !== dataVersion;
    if (!dataRef.current || loadError || stale || versionBehind) {
      loadHistory(mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
    }
  }, [
    loadError,
    activeContext,
    mode,
    selectedDate,
    selectedWeekEnd,
    selectedYm,
    selectedYear,
    dataVersion,
    getHistoryCacheKey,
    loadHistory,
  ]);

  // 5-minute plot dimensions
  const chartW = Math.max(280, screenWidth - 38);
  const chartH = 216;
  const padLeft = 38;
  const padRight = 14;
  const padTop = 20;
  const padBottom = 30;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;
  const baselineY = padTop + plotH;

  const isDaytimeToday =
    selectedDate === todayYmd && !(overview?.systemStatus?.isNight ?? false);
  const isOverviewTodayEst =
    selectedDate === todayYmd && overview?.meta?.dataState === "ESTIMATED";

  const curveGeometry = useMemo<CurveGeometry>(() => {
    const pts = data?.hourlyCurve || [];
    if (pts.length === 0) {
      return {
        coords: [],
        actualSegments: [],
        estimatedSegments: [],
        dcLinePath: "",
        dcLossBandPaths: [],
        prevDayLinePath: "",
        expectedLinePath: "",
        expectedAreaPath: "",
        expectedElapsedLinePath: "",
        expectedRemainingLinePath: "",
        yTicks: [],
        noonX: null,
        gapRects: [],
        lastActualIdx: -1,
        sunInfo: null,
        plantLines: [],
      };
    }

    let rawMax = 0.8;
    for (const p of pts) {
      if (p.expectedKw > rawMax) rawMax = p.expectedKw;
      if (p.actualKw != null && p.actualKw > rawMax) rawMax = p.actualKw;
      if (p.estimatedKw != null && p.estimatedKw > rawMax) rawMax = p.estimatedKw;
      if (showDcOverlay && p.dcKw != null && p.dcKw > rawMax) rawMax = p.dcKw;
      if (showPrevDayOverlay && p.prevDayKw != null && p.prevDayKw > rawMax) rawMax = p.prevDayKw;
    }
    const step = rawMax > 4 ? 1 : 0.5;
    const maxKw = Math.ceil((rawMax * 1.12) / step) * step;
    const kwToY = (kw: number) =>
      baselineY - (Math.max(0, Math.min(maxKw, kw)) / maxKw) * plotH;

    const coords: CurveCoordPoint[] = pts.map((p, idx) => ({
      ...p,
      x: padLeft + (idx / Math.max(1, pts.length - 1)) * plotW,
      expY: kwToY(p.expectedKw),
      actY: p.actualKw != null ? kwToY(p.actualKw) : null,
      estY: p.estimatedKw != null ? kwToY(p.estimatedKw) : null,
      dcY: p.dcKw != null ? kwToY(p.dcKw) : null,
      prevY: p.prevDayKw != null ? kwToY(p.prevDayKw) : null,
    }));

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const kw = parseFloat((maxKw * f).toFixed(1));
      return { kw, y: kwToY(kw) };
    });

    const firstMin = coords[0].minute;
    const lastMin = coords[coords.length - 1].minute;
    const spanMin = Math.max(60, lastMin - firstMin);
    const minToX = (m: number) =>
      padLeft + Math.max(0, Math.min(1, (m - firstMin) / spanMin)) * plotW;

    const noonMin = 12 * 60;
    const noonX = noonMin > firstMin + 45 && noonMin < lastMin - 45 ? minToX(noonMin) : null;

    const expPts = coords.map((c) => ({ x: c.x, y: c.expY }));
    const expectedLinePath = buildSmoothSpline(expPts, padTop, baselineY, 0.22);
    const expectedAreaPath =
      expectedLinePath && expPts.length >= 2
        ? `${expectedLinePath} L ${expPts[expPts.length - 1].x.toFixed(1)} ${baselineY.toFixed(
            1
          )} L ${expPts[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
        : "";

    let sunInfo: SunBeaconInfo | null = null;
    let expectedElapsedLinePath = "";
    let expectedRemainingLinePath = "";
    if (isDaytimeToday && coords.length >= 2 && nowMinuteOfDay >= firstMin && nowMinuteOfDay <= lastMin) {
      let nowIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < coords.length; i++) {
        const dist = Math.abs(coords[i].minute - nowMinuteOfDay);
        if (dist < bestDist) {
          bestDist = dist;
          nowIdx = i;
        }
      }
      const clampedIdx = Math.min(coords.length - 2, Math.max(0, nowIdx));
      const cA = coords[clampedIdx];
      const cB = coords[clampedIdx + 1];
      const segSpan = Math.max(1, cB.minute - cA.minute);
      const frac = Math.max(0, Math.min(1, (nowMinuteOfDay - cA.minute) / segSpan));
      const sunX = minToX(nowMinuteOfDay);
      const interpExpKw = cA.expectedKw + (cB.expectedKw - cA.expectedKw) * frac;
      const sunExpY = kwToY(interpExpKw);

      // Snap sun onto live AC dot if generating right now; otherwise ride estimated curve (if buffered) or Expected curve
      let livePoint: CurveCoordPoint | null = null;
      for (let i = coords.length - 1; i >= 0; i--) {
        if (coords[i].actY != null && Math.abs(coords[i].minute - nowMinuteOfDay) <= 20) {
          livePoint = coords[i];
          break;
        }
      }
      const isLiveConfirmed = Boolean(livePoint && livePoint.actualKw != null && livePoint.actualKw > 0.02);
      const curCoord = coords[nowIdx];
      const hasEstAtNow = !isLiveConfirmed && curCoord?.estY != null && (curCoord?.estimatedKw ?? 0) > 0.02;
      const sunY =
        isLiveConfirmed && livePoint?.actY != null
          ? livePoint.actY
          : hasEstAtNow && curCoord?.estY != null
          ? curCoord.estY
          : sunExpY;
      const kwNum = isLiveConfirmed
        ? livePoint!.actualKw!
        : hasEstAtNow
        ? curCoord!.estimatedKw!
        : interpExpKw;
      const kwLabel =
        kwNum > 0.02
          ? `${isLiveConfirmed ? "" : "~"}${kwNum.toFixed(2)} kW`
          : "";

      sunInfo = {
        x: sunX,
        y: sunY,
        kwLabel,
        isLiveConfirmed,
        nowIdx,
      };

      const splitPoint = { x: sunX, y: sunExpY };
      const elapsedExpPts = [...coords.filter((c) => c.minute < nowMinuteOfDay).map((c) => ({ x: c.x, y: c.expY })), splitPoint];
      const remainingExpPts = [splitPoint, ...coords.filter((c) => c.minute > nowMinuteOfDay).map((c) => ({ x: c.x, y: c.expY }))];
      if (elapsedExpPts.length >= 2) {
        expectedElapsedLinePath = buildSmoothSpline(elapsedExpPts, padTop, baselineY, 0.22);
      }
      if (remainingExpPts.length >= 2) {
        expectedRemainingLinePath = buildSmoothSpline(remainingExpPts, padTop, baselineY, 0.22);
      }
    }

    const rawSegs: Array<Array<{ x: number; y: number; minute: number }>> = [];
    let currentSeg: Array<{ x: number; y: number; minute: number }> = [];
    let lastActualIdx = -1;

    coords.forEach((c, idx) => {
      if (c.actY != null) {
        if (currentSeg.length > 0 && c.minute - currentSeg[currentSeg.length - 1].minute > 16) {
          rawSegs.push(currentSeg);
          currentSeg = [];
        }
        currentSeg.push({ x: c.x, y: c.actY, minute: c.minute });
        lastActualIdx = idx;
      }
    });
    if (currentSeg.length > 0) rawSegs.push(currentSeg);

    const actualSegments = rawSegs.map((seg) => {
      const linePath = buildSmoothSpline(seg, padTop, baselineY, 0.24);
      const areaPath =
        linePath && seg.length >= 2
          ? `${linePath} L ${seg[seg.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${seg[0].x.toFixed(
              1
            )} ${baselineY.toFixed(1)} Z`
          : "";
      return { linePath, areaPath };
    });

    // Build contiguous dashed Estimated / Outage-Buffer segments
    const rawEstSegs: Array<Array<{ x: number; y: number; minute: number }>> = [];
    let currentEstSeg: Array<{ x: number; y: number; minute: number }> = [];
    coords.forEach((c) => {
      if (c.estY != null) {
        if (currentEstSeg.length > 0 && c.minute - currentEstSeg[currentEstSeg.length - 1].minute > 16) {
          rawEstSegs.push(currentEstSeg);
          currentEstSeg = [];
        }
        currentEstSeg.push({ x: c.x, y: c.estY, minute: c.minute });
      }
    });
    if (currentEstSeg.length > 0) rawEstSegs.push(currentEstSeg);

    const ds = data?.daySummary;
    const estKwhFallback = Number(ds?.bufferKwh ?? ds?.actualKwh ?? overview?.energy?.todayKwh ?? 0);
    const isOfflineEstMode =
      lastActualIdx < 0 &&
      ds?.dataStatus !== "grid_off" &&
      (ds?.dataStatus === "estimated" ||
        Number(ds?.bufferKwh ?? 0) > 0.05 ||
        (isOverviewTodayEst && (isDaytimeToday || estKwhFallback > 0.05)) ||
        rawEstSegs.length > 0);

    // Client resilience: synthesize or seamlessly extend full-day offline buffer curve right to the live Sun beacon
    if (rawEstSegs.length === 0 && isOfflineEstMode) {
      const targetCoords = isDaytimeToday
        ? coords.filter((c) => c.minute <= nowMinuteOfDay && c.expectedKw >= 0)
        : coords;
      const synthSeg: Array<{ x: number; y: number; minute: number }> = [];
      const curLiveEstKw =
        isOverviewTodayEst && (overview?.liveDial?.currentPowerKw ?? 0) > 0.02
          ? Number(overview!.liveDial.currentPowerKw)
          : null;
      const expNowKw = coords.find((c) => Math.abs(c.minute - nowMinuteOfDay) <= 5)?.expectedKw ?? 0;
      const estScale =
        isDaytimeToday && curLiveEstKw != null && expNowKw > 0.08
          ? Math.max(0.5, Math.min(1.4, curLiveEstKw / expNowKw))
          : 1.0;
      for (const c of targetCoords) {
        synthSeg.push({ x: c.x, y: kwToY(c.expectedKw * estScale), minute: c.minute });
      }
      if (isDaytimeToday && sunInfo && synthSeg.length > 0 && nowMinuteOfDay - synthSeg[synthSeg.length - 1].minute > 1) {
        synthSeg.push({ x: sunInfo.x, y: sunInfo.y, minute: nowMinuteOfDay });
      }
      if (synthSeg.length >= 2) rawEstSegs.push(synthSeg);
    } else if (rawEstSegs.length > 0 && isOfflineEstMode && isDaytimeToday && sunInfo) {
      const lastSeg = rawEstSegs[rawEstSegs.length - 1];
      const lastPt = lastSeg[lastSeg.length - 1];
      if (lastPt && nowMinuteOfDay - lastPt.minute > 2) {
        lastSeg.push({ x: sunInfo.x, y: sunInfo.y, minute: nowMinuteOfDay });
      }
    }

    const estimatedSegments = rawEstSegs.map((seg) => {
      const linePath = buildSmoothSpline(seg, padTop, baselineY, 0.24);
      const areaPath =
        linePath && seg.length >= 2
          ? `${linePath} L ${seg[seg.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${seg[0].x.toFixed(
              1
            )} ${baselineY.toFixed(1)} Z`
          : "";
      return { linePath, areaPath };
    });

    const rawZonesSrc =
      ds?.outageZones && ds.outageZones.length > 0
        ? ds.outageZones
        : ds?.dayGaps || [];
    const synthZones =
      rawZonesSrc.length === 0 &&
      isOfflineEstMode &&
      coords.length >= 2 &&
      (!isDaytimeToday || nowMinuteOfDay > coords[0].minute + 10)
        ? [
            {
              startMin: coords[0].minute,
              endMin: isDaytimeToday ? Math.min(lastMin, nowMinuteOfDay) : lastMin,
              kwh: estKwhFallback,
              kind: "estimated",
            },
          ]
        : rawZonesSrc;

    const gapRects: GapZoneRect[] = synthZones.map((g: any, zIdx: number) => {
      const isLastZone = zIdx === synthZones.length - 1;
      const effEndMin =
        isOfflineEstMode && isDaytimeToday && isLastZone && g.kind !== "eeprom_bridge"
          ? Math.min(lastMin, Math.max(g.endMin, nowMinuteOfDay))
          : g.endMin;
      const gx1 = minToX(g.startMin);
      const gx2 = minToX(effEndMin);
      const gw = Math.max(4, gx2 - gx1);
      const kwhVal = Number(g.kwh) || 0;
      const kind: GapZoneRect["kind"] =
        g.kind === "eeprom_bridge"
          ? "eeprom_bridge"
          : kwhVal > 0.05 || g.kind === "estimated"
          ? "estimated"
          : "gap";
      const fullLabel =
        kind === "eeprom_bridge"
          ? `${hc.edayBridgeTag} · +${kwhVal.toFixed(1)} kWh`
          : kind === "estimated"
          ? kwhVal > 0.05
            ? `${hc.legOutageBuf} · +${kwhVal.toFixed(1)} kWh`
            : hc.legOutageBuf
          : "";
      const medLabel =
        kind === "eeprom_bridge"
          ? `EDay · +${kwhVal.toFixed(1)} kWh`
          : kind === "estimated"
          ? kwhVal > 0.05
            ? `${hc.bufShortTag} · +${kwhVal.toFixed(1)} kWh`
            : hc.outageBufTag
          : "";
      const shortLabel =
        kwhVal > 0.05
          ? `+${kwhVal.toFixed(1)} kWh`
          : kind === "estimated"
          ? hc.bufShortTag
          : "";
      const hatchPath = gw >= 6 ? buildDiagonalHatchPath(gx1, padTop, gw, plotH, 8) : "";
      return {
        x: gx1,
        w: gw,
        kwh: kwhVal,
        kind,
        fullLabel,
        medLabel,
        shortLabel,
        hatchPath,
      };
    });

    const dcPts = coords.filter((c) => c.dcY != null).map((c) => ({ x: c.x, y: c.dcY! }));
    const dcLinePath = dcPts.length >= 2 ? buildSmoothSpline(dcPts, padTop, baselineY, 0.24) : "";
    const dcLossBandPaths: string[] = [];
    if (showDcOverlay && dcPts.length >= 2) {
      const paired = coords.filter((c) => c.dcY != null && c.actY != null && c.dcY < c.actY);
      if (paired.length >= 2) {
        const upper = buildSmoothSpline(
          paired.map((c) => ({ x: c.x, y: c.dcY! })),
          padTop,
          baselineY,
          0.24
        );
        const lowerPts = [...paired].reverse().map((c) => `${c.x.toFixed(1)} ${c.actY!.toFixed(1)}`);
        dcLossBandPaths.push(`${upper} L ${lowerPts.join(" L ")} Z`);
      }
    }

    const prevPts = coords.filter((c) => c.prevY != null).map((c) => ({ x: c.x, y: c.prevY! }));
    const prevDayLinePath =
      prevPts.length >= 2 ? buildSmoothSpline(prevPts, padTop, baselineY, 0.22) : "";

    const plantColors = ["#F59E0B", "#0EA5E9", "#059669", "#6366F1"];
    const plantLines = (data?.plants || []).map((pl, pIdx) => {
      const pCoords: Array<{ x: number; y: number }> = [];
      coords.forEach((c) => {
        const val = c.perPlant?.[pl.stationId];
        if (typeof val === "number") {
          pCoords.push({ x: c.x, y: kwToY(val) });
        }
      });
      return {
        stationId: pl.stationId,
        plantName: pl.plantName,
        color: plantColors[pIdx % plantColors.length],
        path: pCoords.length >= 2 ? buildSmoothSpline(pCoords, padTop, baselineY, 0.24) : "",
      };
    });

    return {
      coords,
      actualSegments,
      estimatedSegments,
      dcLinePath,
      dcLossBandPaths,
      prevDayLinePath,
      expectedLinePath,
      expectedAreaPath,
      expectedElapsedLinePath,
      expectedRemainingLinePath,
      yTicks,
      noonX,
      gapRects,
      lastActualIdx,
      sunInfo,
      plantLines,
    };
  }, [
    data,
    plotW,
    plotH,
    baselineY,
    showDcOverlay,
    showPrevDayOverlay,
    isDaytimeToday,
    isOverviewTodayEst,
    overview,
    nowMinuteOfDay,
    hc,
  ]);

  const dayTruth = useMemo(() => {
    const ds = data?.daySummary;
    const hasRealSamples = curveGeometry.lastActualIdx >= 0;
    const hasCurveEst =
      curveGeometry.estimatedSegments.length > 0 ||
      curveGeometry.coords.some((c) => c.estimatedKw != null && c.estimatedKw > 0.02);
    const isTodayView = mode === "day" && (data?.selectedYmd || selectedDate) === todayYmd;
    const overviewTodayEst = isTodayView && overview?.meta?.dataState === "ESTIMATED";
    const status = ds?.dataStatus;
    const bufKwh = Number(ds?.bufferKwh ?? 0);
    const cldKwh = Number(ds?.cloudKwh ?? (hasRealSamples ? ds?.actualKwh ?? 0 : 0));
    const actKwh = Number(ds?.actualKwh ?? 0);

    const isGridOff = status === "grid_off" && actKwh <= 0.05;
    const isFullEstimated =
      !isGridOff &&
      (status === "estimated" ||
        (!hasRealSamples &&
          ((overviewTodayEst && isDaytimeToday) ||
            (actKwh > 0.05 &&
              (overviewTodayEst ||
                bufKwh > 0.05 ||
                Boolean(ds?.hasEstimatedBuffer) ||
                hasCurveEst ||
                (ds?.peakKw ?? 0) <= 0.02)))));
    const isMixed =
      !isGridOff &&
      !isFullEstimated &&
      (status === "mixed" || (bufKwh > 0.05 && cldKwh > 0.05));
    const hasAnyEstimated =
      !isGridOff &&
      (isFullEstimated ||
        isMixed ||
        Boolean(ds?.hasEstimatedBuffer) ||
        bufKwh > 0.05 ||
        hasCurveEst);

    const effectiveCloudKwh = isFullEstimated ? 0 : cldKwh;
    const effectiveBufferKwh = isFullEstimated ? Math.max(bufKwh, actKwh) : bufKwh;

    const estCurvePeak = curveGeometry.coords.reduce(
      (mx, c) =>
        c.minute <= nowMinuteOfDay && c.estimatedKw != null
          ? Math.max(mx, c.estimatedKw)
          : mx,
      0
    );
    const overviewLiveEstKw =
      overviewTodayEst && (overview?.liveDial?.currentPowerKw ?? 0) > 0.02
        ? Number(overview!.liveDial.currentPowerKw)
        : 0;
    const effectivePeakKw =
      !isFullEstimated && (ds?.peakKw ?? 0) > 0.01
        ? Number(ds!.peakKw)
        : Math.max(Number(ds?.peakKw ?? 0), estCurvePeak, overviewLiveEstKw);
    const peakIsEstimated =
      (ds?.peakKw ?? 0) <= 0.01 ? effectivePeakKw > 0.01 : isFullEstimated;

    return {
      isFullEstimated,
      isMixed,
      isGridOff,
      hasAnyEstimated,
      effectiveCloudKwh,
      effectiveBufferKwh,
      effectivePeakKw,
      peakIsEstimated,
      overviewTodayEst,
    };
  }, [data, curveGeometry, mode, selectedDate, todayYmd, overview, nowMinuteOfDay, isDaytimeToday]);

  const activeBars = useMemo<BarItemView[]>(() => {
    const wkNames = lang === "hi" ? HI_WEEKDAYS : EN_WEEKDAYS;
    const mNames = lang === "hi" ? HI_MONTH_SHORT : EN_MONTH_SHORT;

    if (mode === "week") {
      return (data?.past7Days || []).map((d) => {
        const dt = new Date(`${d.ymd}T12:00:00Z`);
        const wk = Number.isNaN(dt.getTime()) ? d.day : wkNames[dt.getUTCDay()];
        const dd = d.ymd.slice(8, 10);
        return {
          key: d.ymd,
          topLabel: wk,
          bottomLabel: dd,
          subLabel: formatFriendlyDayMonth(d.ymd, lang, false),
          value: d.kwh,
          realValue: d.realKwh,
          bufferValue: d.bufferKwh,
          dataStatus: d.dataStatus,
          ymd: d.ymd,
          isToday: d.ymd === todayYmd,
          perPlant: d.perPlant,
        };
      });
    }
    if (mode === "month") {
      const visibleDays = (data?.monthDays || []).filter((d) => {
        if (selectedYm === currentYm) return d.ymd <= todayYmd;
        return true;
      });
      return visibleDays.map((d) => ({
        key: d.ymd,
        topLabel: String(d.day).padStart(2, "0"),
        bottomLabel: "",
        subLabel: formatFriendlyDayMonth(d.ymd, lang, false),
        value: d.totalWithBufferKwh ?? d.kwh,
        realValue: d.realKwh,
        bufferValue: d.bufferKwh,
        dataStatus: d.dataStatus,
        ymd: d.ymd,
        isToday: d.ymd === todayYmd,
        perPlant: d.perPlant,
      }));
    }
    if (mode === "year") {
      const activeMonthNum = new Date(`${todayYmd}T12:00:00Z`).getUTCMonth() + 1;
      return (data?.yearMonths || []).map((m) => {
        const monLabel = mNames[m.month - 1] || m.label;
        return {
          key: String(m.month),
          topLabel: monLabel,
          bottomLabel: "",
          subLabel: `${monLabel} ${data?.selectedYear || selectedYear}`,
          value: m.kwh,
          ymd: undefined,
          isToday: (data?.selectedYear || selectedYear) === currentYear && m.month === activeMonthNum,
          perPlant: m.perPlant,
        };
      });
    }
    return [];
  }, [mode, data, selectedYm, currentYm, selectedYear, currentYear, todayYmd, lang]);

  const maxBarValue = useMemo(
    () => Math.max(1, ...activeBars.map((b) => b.value)),
    [activeBars]
  );

  const periodStats = useMemo(() => {
    const valid = activeBars.filter((b) => b.value > 0);
    const totalKwh = activeBars.reduce((acc, b) => acc + (b.value || 0), 0);
    const avgKwh = valid.length > 0 ? totalKwh / valid.length : 0;
    let best: BarItemView | null = null;
    for (const b of valid) {
      if (!best || b.value > best.value) best = b;
    }
    return {
      totalKwh,
      avgKwh,
      avgFrac: maxBarValue > 0 ? Math.max(0, Math.min(1, avgKwh / maxBarValue)) : 0,
      best,
    };
  }, [activeBars, maxBarValue]);

  const handleTapBar = useCallback((idx: number) => {
    triggerHaptic("light");
    configureNextEase("snappy");
    setSelectedBarIdx((prev) => (prev === idx ? null : idx));
  }, []);

  const handleClearSelectionBack = useCallback(() => {
    configureNextEase("snappy");
    setScrubResetToken((n) => n + 1);
    setIsScrubActive(false);
    setSelectedBarIdx(null);
    return true;
  }, []);

  const handleHoldBarDay = useCallback(
    (ymd?: string) => {
      if (!ymd) return;
      triggerHaptic("medium");
      hydrateInstant(activeContext, "day", ymd, selectedWeekEnd, selectedYm, selectedYear);
      setSelectedDate(ymd);
      setMode("day");
    },
    [activeContext, selectedWeekEnd, selectedYm, selectedYear, hydrateInstant]
  );

  // Auto-scroll Month horizontal bar strip to the latest date immediately upon open
  const scrollMonthToLatest = useCallback(() => {
    if (mode !== "month" || activeBars.length === 0) return;
    const token = `${activeContext}_${selectedYm}_${activeBars.length}`;
    if (didAutoScrollMonthRef.current === token) return;
    didAutoScrollMonthRef.current = token;
    requestAnimationFrame(() => {
      monthScrollRef.current?.scrollToEnd({ animated: false });
    });
  }, [mode, activeContext, selectedYm, activeBars.length]);

  useEffect(() => {
    if (mode === "month" && activeBars.length > 0) {
      const t = setTimeout(scrollMonthToLatest, 16);
      return () => clearTimeout(t);
    }
  }, [mode, activeBars.length, scrollMonthToLatest]);

  const isHydrating = !data;
  const attribution = data?.attribution || null;
  const hasDcCurve = Boolean(data?.daySummary?.hasDcCurve);
  const hasPrevDayCurve = Boolean(data?.daySummary?.hasPrevDayCurve);
  const hasTwoLineBarLabels = mode === "week";
  const axisBottomOffset = hasTwoLineBarLabels ? 36 : 23;
  const barsContainerHeight = hasTwoLineBarLabels ? 186 : 173;
  const sunriseAxis = `${hc.sunriseFallback} · ${data?.daySummary.sunriseLabel || "6:35 AM"}`;
  const sunsetAxis = `${hc.sunsetFallback} · ${data?.daySummary.sunsetLabel || "5:15 PM"}`;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top + 8, 20) }]}
      showsVerticalScrollIndicator={false}
    >
      <TabFocusObserver onFocus={handleTabFocus} />
      <TabBackInterceptorGate
        enabled={isScrubActive || selectedBarIdx !== null}
        register={registerBackInterceptor}
        onBack={handleClearSelectionBack}
      />
      <HistoryMinuteTicker isForeground={isForeground} onMinuteTick={setNowMinuteOfDay} />
      {/* Clean Aligned Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <Text style={[styles.title, { color: palette.textPrimary }]} numberOfLines={1}>
            {hc.title}
          </Text>
          <Text style={[styles.subtitle, { color: palette.textMuted }]} numberOfLines={1}>
            {overview?.meta.plantName || user.plantName || "Solar"} · {hc.subtitle}
            {isOffline && data
              ? ` · ${isDeviceOffline ? copy.common.offlineSaved : copy.common.reconnecting}`
              : ""}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <SpringPressable
            onPress={handleExportPdf}
            disabled={exportingPdf}
            accessibilityRole="button"
            accessibilityLabel={
              lang === "hi"
                ? "सोलर PDF रिपोर्ट डाउनलोड या शेयर करें"
                : "Download or share Solar PDF report"
            }
            style={[
              styles.pdfHeaderBtn,
              {
                backgroundColor: palette.isDark
                  ? "rgba(255, 255, 255, 0.1)"
                  : "rgba(15, 23, 42, 0.05)",
                borderColor: palette.isDark
                  ? "rgba(255, 255, 255, 0.14)"
                  : "rgba(15, 23, 42, 0.08)",
                opacity: exportingPdf ? 0.65 : 1,
              },
            ]}
          >
            <Download size={13} color={palette.accentColor} strokeWidth={2.3} />
            <Text
              style={[
                styles.pdfHeaderText,
                { color: exportingPdf ? palette.accentColor : palette.textPrimary },
              ]}
            >
              {exportingPdf ? "..." : "PDF"}
            </Text>
          </SpringPressable>
          <LanguageSwitchPill compact isDark={palette.isDark} />
        </View>
      </View>

      <View style={styles.segWrap}>
        <AppleSegmentedControl
          options={modes}
          selectedId={mode}
          onSelect={handleSelectMode}
          isDark={palette.isDark}
        />
      </View>

      <ShimmerHost isDark={palette.isDark} active={isHydrating && !loadError && isForeground}>
          {/* TAB 1: DAY 5-MINUTE TELEMETRY */}
          <AnimatedSubTabPane visible={mode === "day"}>
            <View style={styles.dateStepper}>
              <SpringPressable
                onPress={() => handleSelectDate(shiftYmdStr(selectedDate, -1))}
                hitSlop={10}
                accessibilityLabel={copy.history.btnPrevDay}
                style={[
                  styles.stepBtn,
                  { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
                ]}
              >
                <ChevronLeft size={17} color={palette.textPrimary} />
              </SpringPressable>
              <Text style={[styles.dateTitle, { color: palette.textPrimary }, TABULAR_NUMS]}>
                {selectedDate === todayYmd
                  ? `${copy.common.today} · ${formatDateIN(selectedDate)}`
                  : selectedDate === shiftYmdStr(todayYmd, -1)
                  ? `${copy.common.yesterday} · ${formatDateIN(selectedDate)}`
                  : formatFriendlyDateIN(selectedDate, todayYmd)}
              </Text>
              <SpringPressable
                onPress={() =>
                  selectedDate < todayYmd && handleSelectDate(shiftYmdStr(selectedDate, 1))
                }
                disabled={selectedDate >= todayYmd}
                hitSlop={10}
                accessibilityLabel={copy.common.today}
                style={[
                  styles.stepBtn,
                  { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
                  selectedDate >= todayYmd && { opacity: 0.28 },
                ]}
              >
                <ChevronRight size={17} color={palette.textPrimary} />
              </SpringPressable>
            </View>

            <View
              style={[
                styles.chartSurface,
                { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
              ]}
            >
              <DayInteractiveChartStage
                chartW={chartW}
                chartH={chartH}
                padLeft={padLeft}
                padRight={padRight}
                padTop={padTop}
                plotW={plotW}
                plotH={plotH}
                baselineY={baselineY}
                curveGeometry={curveGeometry}
                isHydrating={isHydrating}
                loadError={loadError}
                matchPct={data?.daySummary.matchPct}
                isMixed={dayTruth.isMixed}
                overviewTodayEst={dayTruth.overviewTodayEst}
                overviewLiveKw={Number(overview?.liveDial?.currentPowerKw ?? 0)}
                nowMinuteOfDay={nowMinuteOfDay}
                showDcOverlay={showDcOverlay}
                showPrevDayOverlay={showPrevDayOverlay}
                comparePlants={comparePlants}
                sunriseAxis={sunriseAxis}
                sunsetAxis={sunsetAxis}
                palette={palette}
                hc={hc}
                yesterdayLabel={copy.common.yesterday}
                loadFailedHint={copy.common.loadFailedHint}
                syncStatusHint={
                  isDeviceOffline ? copy.common.waitingNetworkHint : copy.common.autoUpdatingHint
                }
                isForeground={isForeground}
                resetToken={scrubResetToken}
                onScrubActiveChange={setIsScrubActive}
              />

              {!isHydrating && dayTruth.hasAnyEstimated && !dayTruth.isGridOff ? (
                <View
                  style={[
                    styles.outageBannerRow,
                    {
                      backgroundColor: palette.isDark
                        ? "rgba(245, 158, 11, 0.12)"
                        : "#FFFBEB",
                      borderColor: palette.isDark
                        ? "rgba(251, 191, 36, 0.28)"
                        : "#FDE68A",
                    },
                  ]}
                >
                  <View style={styles.outageBannerLeft}>
                    <View
                      style={[
                        styles.outageBannerDot,
                        { backgroundColor: palette.isDark ? "#FBBF24" : "#D97706" },
                      ]}
                    />
                    <Text
                      style={[
                        styles.outageBannerTitle,
                        { color: palette.isDark ? "#FCD34D" : "#92400E" },
                      ]}
                      numberOfLines={1}
                    >
                      {dayTruth.isMixed ? hc.outageBufRunning : hc.wifiOfflineBuf}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.outageBannerMeta,
                      { color: palette.isDark ? "#FDE68A" : "#B45309" },
                      TABULAR_NUMS,
                    ]}
                    numberOfLines={1}
                  >
                    {dayTruth.isMixed
                      ? `${dayTruth.effectiveCloudKwh.toFixed(1)} ${hc.realTag} + ${dayTruth.effectiveBufferKwh.toFixed(1)} ${hc.bufShortTag}`
                      : dayTruth.effectiveBufferKwh > 0.05
                      ? `~${dayTruth.effectiveBufferKwh.toFixed(1)} kWh`
                      : hc.estimatedTag}
                  </Text>
                </View>
              ) : null}

              {/* Bottom Controls Row: Wrapping Legend + Separate Aligned Toggles (Never Clipped) */}
              <View style={[styles.legendRow, { borderTopColor: palette.hairline }]}>
                <View style={styles.legendItems}>
                  <View style={styles.legendEntry}>
                    <View style={[styles.legendLineSolid, { backgroundColor: palette.positiveColor }]} />
                    <Text style={[styles.legendText, { color: palette.textMuted }]}>{hc.legMade}</Text>
                  </View>
                  <View style={styles.legendEntry}>
                    <View style={[styles.legendLineDash, { borderColor: palette.solarGoldColor }]} />
                    <Text style={[styles.legendText, { color: palette.textMuted }]}>{hc.legSky}</Text>
                  </View>
                  {dayTruth.hasAnyEstimated && !dayTruth.isGridOff ? (
                    <View style={styles.legendEntry}>
                      <View
                        style={[
                          styles.legendHatchChip,
                          palette.isDark && {
                            backgroundColor: "rgba(245, 158, 11, 0.20)",
                            borderColor: "rgba(251, 191, 36, 0.42)",
                          },
                        ]}
                      >
                        <View style={[styles.legendLineDash, { borderColor: "#EA580C", width: 9 }]} />
                      </View>
                      <Text
                        style={[
                          styles.legendText,
                          { color: palette.isDark ? "#FCD34D" : "#B45309" },
                        ]}
                      >
                        {dayTruth.effectiveBufferKwh > 0.05
                          ? `${hc.legOutageBuf} (${dayTruth.isFullEstimated ? "~" : "+"}${dayTruth.effectiveBufferKwh.toFixed(1)} kWh)`
                          : hc.legEstimated}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.overlayToggles}>
                  <SpringPressable
                    onPress={() => {
                      configureNextEase("snappy");
                      setShowDcOverlay((v) => !v);
                    }}
                    style={[
                      styles.togglePill,
                      { backgroundColor: palette.subSurfaceBg, borderColor: palette.cardBorder },
                      showDcOverlay &&
                        (palette.isDark
                          ? { backgroundColor: "rgba(99,102,241,0.22)", borderColor: "#818CF8" }
                          : styles.togglePillIndigo),
                      !hasDcCurve && !showDcOverlay && { opacity: 0.6 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.togglePillText,
                        { color: palette.textMuted },
                        showDcOverlay && { color: palette.isDark ? "#A5B4FC" : "#4F46E5" },
                      ]}
                      numberOfLines={1}
                    >
                      {hc.btnPanelPower}
                    </Text>
                  </SpringPressable>

                  <SpringPressable
                    onPress={() => {
                      configureNextEase("snappy");
                      setShowPrevDayOverlay((v) => !v);
                    }}
                    style={[
                      styles.togglePill,
                      { backgroundColor: palette.subSurfaceBg, borderColor: palette.cardBorder },
                      showPrevDayOverlay &&
                        (palette.isDark
                          ? { backgroundColor: "rgba(255,255,255,0.12)", borderColor: "#CBD5E1" }
                          : styles.togglePillSlate),
                      !hasPrevDayCurve && !showPrevDayOverlay && { opacity: 0.6 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.togglePillText,
                        { color: palette.textMuted },
                        showPrevDayOverlay && { color: palette.textPrimary },
                      ]}
                      numberOfLines={1}
                    >
                      {hc.btnPrevDay}
                    </Text>
                  </SpringPressable>

                  {(data?.fleetPlantCount ?? overview?.fleetPlantCount ?? user.plants?.length ?? 1) >= 2 &&
                  data?.isCombined &&
                  (data.plants?.length || 0) >= 2 ? (
                    <SpringPressable
                      onPress={() => {
                        configureNextEase("snappy");
                        setComparePlants((v) => !v);
                      }}
                      style={[
                        styles.togglePill,
                        { backgroundColor: palette.subSurfaceBg, borderColor: palette.cardBorder },
                        comparePlants &&
                          (palette.isDark
                            ? { backgroundColor: "rgba(16,185,129,0.20)", borderColor: "#34D399" }
                            : styles.togglePillEmerald),
                      ]}
                    >
                      <Text
                        style={[
                          styles.togglePillText,
                          { color: palette.textMuted },
                          comparePlants && { color: palette.positiveColor },
                        ]}
                        numberOfLines={1}
                      >
                        {hc.btnSystems}
                      </Text>
                    </SpringPressable>
                  ) : null}
                </View>
              </View>
            </View>

              {/* Day-Only Summary Strip (ZERO rupees, ZERO repeated month/lifetime stats) */}
            <View
              style={[
                styles.openSummaryRow,
                { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
              ]}
            >
              <View style={styles.summaryCol}>
                <Text style={[styles.sumLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {hc.produced}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={68} height={22} borderRadius={6} />
                ) : (
                  <>
                    <RollingNumber
                      prefix={dayTruth.isFullEstimated && data.daySummary.actualKwh > 0.05 ? "~" : ""}
                      value={data.daySummary.actualKwh.toFixed(1)}
                      suffix=" kWh"
                      style={[styles.sumVal, { color: palette.textPrimary }]}
                      suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                    />
                    {dayTruth.effectiveBufferKwh > 0.05 && dayTruth.effectiveCloudKwh > 0.05 ? (
                      <Text
                        style={[
                          styles.sumSubTag,
                          { color: palette.isDark ? "#FCD34D" : "#B45309" },
                          TABULAR_NUMS,
                        ]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.82}
                      >
                        {dayTruth.effectiveCloudKwh.toFixed(1)} {hc.realTag} +{" "}
                        {dayTruth.effectiveBufferKwh.toFixed(1)} {hc.bufShortTag}
                      </Text>
                    ) : dayTruth.isFullEstimated ||
                      (dayTruth.effectiveBufferKwh > 0.05 && dayTruth.effectiveCloudKwh <= 0.05) ? (
                      <Text
                        style={[
                          styles.sumSubTag,
                          { color: palette.isDark ? "#FCD34D" : "#B45309" },
                          TABULAR_NUMS,
                        ]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.82}
                      >
                        {hc.legOutageBuf}
                      </Text>
                    ) : dayTruth.isGridOff ? (
                      <Text
                        style={[
                          styles.sumSubTag,
                          { color: palette.dangerColor },
                          TABULAR_NUMS,
                        ]}
                        numberOfLines={1}
                      >
                        {lang === "hi" ? "ग्रिड बंद" : "Grid Off"}
                      </Text>
                    ) : data.daySummary.actualKwh > 0.05 ? (
                      <Text
                        style={[
                          styles.sumSubTagReal,
                          { color: palette.positiveColor },
                          TABULAR_NUMS,
                        ]}
                        numberOfLines={1}
                      >
                        {hc.realTag}
                      </Text>
                    ) : null}
                  </>
                )}
              </View>

              <View style={[styles.sumColSep, { backgroundColor: palette.hairline }]} />

              <View style={styles.summaryCol}>
                <Text style={[styles.sumLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {hc.expected}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={68} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.daySummary.expectedKwh.toFixed(1)}
                    suffix=" kWh"
                    style={[styles.sumVal, { color: palette.textPrimary }]}
                    suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                  />
                )}
              </View>

              <View style={[styles.sumColSep, { backgroundColor: palette.hairline }]} />

              <View style={styles.summaryCol}>
                <Text style={[styles.sumLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {hc.highest}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={64} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    prefix={dayTruth.peakIsEstimated && dayTruth.effectivePeakKw > 0.01 ? "~" : ""}
                    value={dayTruth.effectivePeakKw.toFixed(2)}
                    suffix=" kW"
                    style={[styles.sumVal, { color: palette.textPrimary }]}
                    suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                  />
                )}
              </View>
            </View>
          </AnimatedSubTabPane>

          {/* TAB 2-4: 7 DAYS / MONTH / YEAR BAR VIEWS */}
          <AnimatedSubTabPane visible={mode !== "day"}>
            {mode === "week" && (
              <View style={styles.dateStepper}>
                <SpringPressable
                  onPress={() => handleSelectWeekEnd(shiftYmdStr(selectedWeekEnd, -7))}
                  hitSlop={10}
                  accessibilityLabel={hc.past7Days}
                  style={[styles.stepBtn, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}
                >
                  <ChevronLeft size={17} color={palette.textPrimary} />
                </SpringPressable>
                <Text style={[styles.dateTitle, { color: palette.textPrimary }, TABULAR_NUMS]}>
                  {formatWeekRangeLabel(selectedWeekEnd, currentYear, lang)}
                </Text>
                <SpringPressable
                  onPress={() => {
                    if (selectedWeekEnd >= todayYmd) return;
                    const next = shiftYmdStr(selectedWeekEnd, 7);
                    handleSelectWeekEnd(next > todayYmd ? todayYmd : next);
                  }}
                  disabled={selectedWeekEnd >= todayYmd}
                  style={[
                    styles.stepBtn,
                    { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
                    selectedWeekEnd >= todayYmd && { opacity: 0.28 },
                  ]}
                >
                  <ChevronRight size={17} color={palette.textPrimary} />
                </SpringPressable>
              </View>
            )}

            {mode === "month" && (
              <View style={styles.dateStepper}>
                <SpringPressable
                  onPress={() => handleSelectYm(shiftYmStr(selectedYm, -1))}
                  style={[styles.stepBtn, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}
                >
                  <ChevronLeft size={17} color={palette.textPrimary} />
                </SpringPressable>
                <Text style={[styles.dateTitle, { color: palette.textPrimary }, TABULAR_NUMS]}>
                  {formatYmIN(selectedYm)} ·{" "}
                  {(lang === "hi" ? HI_MONTH_SHORT : EN_MONTH_SHORT)[
                    (parseInt(selectedYm.slice(5, 7), 10) || 1) - 1
                  ] || ""}
                </Text>
                <SpringPressable
                  onPress={() =>
                    selectedYm < currentYm && handleSelectYm(shiftYmStr(selectedYm, 1))
                  }
                  disabled={selectedYm >= currentYm}
                  style={[
                    styles.stepBtn,
                    { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
                    selectedYm >= currentYm && { opacity: 0.28 },
                  ]}
                >
                  <ChevronRight size={17} color={palette.textPrimary} />
                </SpringPressable>
              </View>
            )}

            {mode === "year" && (
              <View style={styles.dateStepper}>
                <SpringPressable
                  onPress={() => handleSelectYear(Math.max(2019, selectedYear - 1))}
                  hitSlop={10}
                  accessibilityLabel={`${hc.yearWord} ${selectedYear - 1}`}
                  style={[styles.stepBtn, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}
                >
                  <ChevronLeft size={17} color={palette.textPrimary} />
                </SpringPressable>
                <Text style={[styles.dateTitle, { color: palette.textPrimary }, TABULAR_NUMS]}>
                  {hc.yearWord} {selectedYear}
                </Text>
                <SpringPressable
                  onPress={() => selectedYear < currentYear && handleSelectYear(selectedYear + 1)}
                  disabled={selectedYear >= currentYear}
                  style={[
                    styles.stepBtn,
                    { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
                    selectedYear >= currentYear && { opacity: 0.28 },
                  ]}
                >
                  <ChevronRight size={17} color={palette.textPrimary} />
                </SpringPressable>
              </View>
            )}

            <View
              style={[
                styles.chartSurface,
                { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
              ]}
            >
              {/* Clean Bar Card Header */}
              <View style={styles.barHeaderRow}>
                <View style={styles.barHeaderLeft}>
                  <Text style={[styles.barHeaderTitle, { color: palette.textPrimary }]} numberOfLines={1}>
                    {mode === "week"
                      ? hc.past7Days
                      : mode === "month"
                      ? `${hc.dailyOutput} (${formatYmIN(data?.selectedYm || selectedYm)})`
                      : `${hc.monthlyOutput} (${data?.selectedYear || selectedYear})`}
                  </Text>
                  {!isHydrating && periodStats.avgKwh > 0 && (
                    <Text style={[styles.barHeaderSub, { color: palette.textMuted }, TABULAR_NUMS]} numberOfLines={1}>
                      {mode === "year" ? hc.monthlyAvg : hc.dailyAvg}:{" "}
                      {formatCompactKwh(periodStats.avgKwh)} kWh
                    </Text>
                  )}
                </View>

                {(data?.fleetPlantCount ?? overview?.fleetPlantCount ?? user.plants?.length ?? 1) >= 2 &&
                data?.isCombined &&
                (data?.plants?.length || 0) >= 2 ? (
                  <SpringPressable
                    onPress={() => {
                      configureNextEase("snappy");
                      setComparePlants((v) => !v);
                    }}
                    style={[
                      styles.togglePill,
                      { backgroundColor: palette.subSurfaceBg, borderColor: palette.cardBorder, marginRight: 6 },
                      comparePlants &&
                        (palette.isDark
                          ? { backgroundColor: "rgba(16,185,129,0.20)", borderColor: "#34D399" }
                          : styles.togglePillEmerald),
                    ]}
                  >
                    <Text
                      style={[
                        styles.togglePillText,
                        { color: palette.textMuted },
                        comparePlants && { color: palette.positiveColor },
                      ]}
                      numberOfLines={1}
                    >
                      {hc.btnSystems}
                    </Text>
                  </SpringPressable>
                ) : null}

                {selectedBarIdx != null && activeBars[selectedBarIdx] ? (() => {
                  const selBar = activeBars[selectedBarIdx];
                  const tariff = overview?.energy?.tariffPerKwh ?? 7.35;
                  const savedInr = Math.round(selBar.value * tariff);
                  const pctVsAvg =
                    periodStats.avgKwh > 0.2
                      ? Math.round(((selBar.value - periodStats.avgKwh) / periodStats.avgKwh) * 100)
                      : null;
                  const pctLabel =
                    pctVsAvg != null
                      ? ` · ${pctVsAvg >= 0 ? "+" : ""}${pctVsAvg}% ${hc.vsAvgWord}`
                      : "";
                  return (
                    <SpringPressable
                      onPress={() => {
                        configureNextEase("snappy");
                        setSelectedBarIdx(null);
                      }}
                      style={[
                        styles.selectedBarChip,
                        palette.isDark && {
                          backgroundColor: "rgba(245,158,11,0.16)",
                          borderColor: "rgba(251,191,36,0.34)",
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.barInspectText,
                          { color: palette.isDark ? "#FCD34D" : "#B45309" },
                          TABULAR_NUMS,
                        ]}
                        numberOfLines={1}
                      >
                        {comparePlants && data?.isCombined && (data?.plants?.length || 0) >= 2 && selBar.perPlant
                          ? `${selBar.subLabel} · ${data.plants
                              .slice(0, 2)
                              .map((pl) => `${pl.plantName}: ${Number(selBar.perPlant?.[pl.stationId]?.kwh ?? 0).toFixed(1)}`)
                              .join(" · ")} kWh`
                          : `${selBar.subLabel} · ${selBar.value.toFixed(1)} kWh${
                              (selBar.bufferValue ?? 0) > 0.05
                                ? ` (${(selBar.realValue ?? 0).toFixed(1)} ${hc.realTag} + ${(selBar.bufferValue ?? 0).toFixed(1)} ${hc.estimatedTag})`
                                : ` · ₹${savedInr.toLocaleString("en-IN")}${pctLabel}`
                            }`}
                      </Text>
                    </SpringPressable>
                  );
                })() : null}
              </View>

              {isHydrating ? (
                loadError ? (
                  <View style={styles.retryBox}>
                    <Text style={[styles.retryHintText, { color: palette.textMuted }]}>
                      {copy.common.loadFailedHint}{" "}
                      {isDeviceOffline
                        ? copy.common.waitingNetworkHint
                        : copy.common.autoUpdatingHint}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.barsFit}>
                    {Array.from({ length: 7 }).map((_, i) => (
                      <SkeletonBox key={i} width={16} height={116} borderRadius={8} />
                    ))}
                  </View>
                )
              ) : (
                <View style={styles.barStageRow}>
                  <View style={[styles.barYAxis, { marginBottom: axisBottomOffset }]}>
                    <Text
                      style={[
                        styles.barYAxisText,
                        {
                          position: "absolute",
                          top: -13,
                          right: 0,
                          color: palette.axisTextColor,
                          fontSize: 9.5,
                        },
                      ]}
                    >
                      kWh
                    </Text>
                    <Text style={[styles.barYAxisText, { color: palette.axisTextColor }, TABULAR_NUMS]}>
                      {maxBarValue >= 100 ? Math.round(maxBarValue) : maxBarValue.toFixed(0)}
                    </Text>
                    <Text style={[styles.barYAxisText, { color: palette.axisTextColor }, TABULAR_NUMS]}>
                      {maxBarValue >= 100
                        ? Math.round(maxBarValue / 2)
                        : (maxBarValue / 2).toFixed(0)}
                    </Text>
                    <Text style={[styles.barYAxisText, { color: palette.axisTextColor }, TABULAR_NUMS]}>0</Text>
                  </View>

                  <View style={styles.barPlotArea}>
                    <View
                      pointerEvents="none"
                      style={[styles.barGridLayer, { bottom: axisBottomOffset }]}
                    >
                      <View style={[styles.barGridLine, { backgroundColor: palette.chartGridColor }]} />
                      <View style={[styles.barGridLine, { backgroundColor: palette.chartGridColor }]} />
                      <View
                        style={[
                          styles.barGridLine,
                          styles.barGridBase,
                          { backgroundColor: palette.isDark ? "rgba(255,255,255,0.18)" : "rgba(15,23,42,0.13)" },
                        ]}
                      />
                      {periodStats.avgFrac > 0.06 && periodStats.avgFrac < 0.95 && (
                        <View
                          style={[
                            styles.avgGuideLine,
                            { bottom: Math.round(periodStats.avgFrac * 124) },
                          ]}
                        />
                      )}
                    </View>

                    <ScrollView
                      ref={monthScrollRef}
                      horizontal={mode === "month"}
                      onContentSizeChange={mode === "month" ? scrollMonthToLatest : undefined}
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={[
                        mode === "month" ? styles.barsScroll : styles.barsFit,
                        { height: barsContainerHeight },
                      ]}
                    >
                      {activeBars.map((b, idx) => {
                        const isSelected = selectedBarIdx === idx;
                        const isBest = periodStats.best?.key === b.key && b.value > 0;
                        const barWidth = mode === "week" ? 16 : mode === "month" ? 14 : 11;
                        const showTopValue =
                          mode === "week" ||
                          isSelected ||
                          isBest ||
                          b.isToday ||
                          (b.value > 0 && mode === "year" && (b.value >= maxBarValue * 0.15 || idx === activeBars.length - 1)) ||
                          (b.value > 0 && mode === "month" && idx % 5 === 0);

                        return (
                          <HistoryBarColumn
                            key={b.key}
                            item={b}
                            idx={idx}
                            maxBarValue={maxBarValue}
                            barWidth={barWidth}
                            revealKey={`${activeContext}_${mode}_${selectedWeekEnd}_${selectedYm}_${selectedYear}_${comparePlants ? "cmp" : "sum"}`}
                            isMonthScroll={mode === "month"}
                            isBest={isBest}
                            isSelected={isSelected}
                            showTopValue={showTopValue}
                            comparePlantIds={
                              comparePlants && data?.isCombined && (data?.plants?.length || 0) >= 2
                                ? data.plants.map((p) => p.stationId)
                                : []
                            }
                            isDark={palette.isDark}
                            onTap={handleTapBar}
                            onHoldDay={handleHoldBarDay}
                          />
                        );
                      })}
                    </ScrollView>
                  </View>
                </View>
              )}

              {/* Website Palette Legend & Hold Hint */}
              <View style={[styles.barFooterRow, { borderTopColor: palette.hairline }]}>
                <View style={styles.barLegendGroup}>
                  {comparePlants && data?.isCombined && (data?.plants?.length || 0) >= 2 ? (
                    data.plants.map((pl, idx) => (
                      <View key={pl.stationId} style={styles.barLegendItem}>
                        <View
                          style={[
                            styles.legendDot,
                            { backgroundColor: PLANT_LINE_COLORS[idx % PLANT_LINE_COLORS.length] },
                          ]}
                        />
                        <Text style={[styles.barLegendText, { color: palette.textPrimary }]}>
                          {pl.plantName}
                        </Text>
                      </View>
                    ))
                  ) : (
                    <>
                      <View style={styles.barLegendItem}>
                        <View style={[styles.legendDot, { backgroundColor: "#10B981" }]} />
                        <Text style={[styles.barLegendText, { color: palette.textMuted }]}>{hc.legHigh}</Text>
                      </View>
                      <View style={styles.barLegendItem}>
                        <View style={[styles.legendDot, { backgroundColor: "#0EA5E9" }]} />
                        <Text style={[styles.barLegendText, { color: palette.textMuted }]}>{hc.legMid}</Text>
                      </View>
                      <View style={styles.barLegendItem}>
                        <View style={[styles.legendDot, { backgroundColor: "#F59E0B" }]} />
                        <Text style={[styles.barLegendText, { color: palette.textMuted }]}>{hc.legLow}</Text>
                      </View>
                      {(mode === "week" || mode === "month") &&
                      activeBars.some((b) => (b.bufferValue ?? 0) > 0.05) ? (
                        <View style={styles.barLegendItem}>
                          <View style={[styles.legendDot, { backgroundColor: "#EA580C" }]} />
                          <Text
                            style={[
                              styles.barLegendText,
                              { color: palette.isDark ? "#FCD34D" : "#B45309" },
                            ]}
                          >
                            {hc.outageBufTag}
                          </Text>
                        </View>
                      ) : null}
                    </>
                  )}
                </View>
                <Text style={[styles.barHintText, { color: palette.textMuted }]} numberOfLines={1}>
                  {mode === "year" ? hc.tapHint : hc.holdHint}
                </Text>
              </View>
            </View>

            {/* Period-Only Summary Row (ZERO rupees, ZERO repeated cross-tab totals) */}
            <View
              style={[
                styles.openSummaryRow,
                { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
              ]}
            >
              <View style={styles.summaryCol}>
                <Text style={[styles.sumLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {hc.periodTotal}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={70} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={formatCompactKwh(periodStats.totalKwh)}
                    suffix=" kWh"
                    style={[styles.sumVal, { color: palette.textPrimary }]}
                    suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                  />
                )}
              </View>

              <View style={[styles.sumColSep, { backgroundColor: palette.hairline }]} />

              <View style={styles.summaryCol}>
                <Text style={[styles.sumLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {mode === "year" ? hc.monthlyAvg : hc.dailyAvg}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={64} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={formatCompactKwh(periodStats.avgKwh)}
                    suffix=" kWh"
                    style={[styles.sumVal, { color: palette.textPrimary }]}
                    suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                  />
                )}
              </View>

              <View style={[styles.sumColSep, { backgroundColor: palette.hairline }]} />

              <View style={styles.summaryCol}>
                <Text style={[styles.sumLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {mode === "year" ? hc.bestMonth : hc.bestDay}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={66} height={22} borderRadius={6} />
                ) : (
                  <>
                    <RollingNumber
                      value={periodStats.best ? formatCompactKwh(periodStats.best.value) : "0"}
                      suffix=" kWh"
                      style={[styles.sumVal, { color: palette.textPrimary }]}
                      suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                    />
                    {periodStats.best ? (
                      <Text style={[styles.bestLabelText, { color: palette.positiveColor }]} numberOfLines={1}>
                        {periodStats.best.subLabel}
                      </Text>
                    ) : null}
                  </>
                )}
              </View>
            </View>

            {/* 2-by-2 Comparison Scorecard (strictly shown when 2+ plants & compare active) */}
            {comparePlants && data?.compareSummary && data.compareSummary.length >= 2 ? (
              <View style={styles.attributionBlock}>
                <Text style={[styles.eyebrow, { color: palette.textMuted, marginBottom: 8 }]}>
                  {hc.compareSummaryTitle}
                </Text>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  {data.compareSummary.slice(0, 2).map((row, idx) => (
                    <View
                      key={row.stationId}
                      style={[
                        styles.attribUnifiedBar,
                        {
                          flex: 1,
                          flexDirection: "column",
                          paddingHorizontal: 12,
                          paddingVertical: 11,
                          backgroundColor: palette.cardBg,
                          borderColor: palette.cardBorder,
                        },
                      ]}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <View
                          style={[
                            styles.legendDot,
                            { backgroundColor: PLANT_LINE_COLORS[idx % PLANT_LINE_COLORS.length] },
                          ]}
                        />
                        <Text
                          style={[styles.attribTitle, { color: palette.textPrimary, flex: 1 }]}
                          numberOfLines={1}
                        >
                          {row.plantName}
                        </Text>
                      </View>
                      <Text style={[styles.attribVal, TABULAR_NUMS, { color: palette.textPrimary, marginTop: 6 }]}>
                        {row.totalKwh.toFixed(1)} kWh
                      </Text>
                      <Text style={[styles.attribSub, TABULAR_NUMS, { color: palette.textMuted }]} numberOfLines={1}>
                        {row.specificYield.toFixed(2)} kWh/kWp · {row.sharePct}% {hc.fleetShareWord}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Period Attribution Strip (ONLY for multi-day views) */}
            <View style={styles.attributionBlock}>
              <View style={[styles.attribHeader, { marginBottom: 10 }]}>
                <Text style={[styles.eyebrow, { color: palette.textMuted }]}>{hc.whyTitle}</Text>
                {attribution?.capturePct != null ? (
                  <Text style={[styles.captureBadgeText, { color: palette.positiveColor }, TABULAR_NUMS]}>
                    {attribution.capturePct}% {hc.targetMet}
                  </Text>
                ) : null}
              </View>

              <View
                style={[
                  styles.attribUnifiedBar,
                  { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
                ]}
              >
                <View style={styles.attribSegCell}>
                  <Text style={[styles.attribTitle, { color: palette.isDark ? "#38BDF8" : "#0284C7" }]} numberOfLines={1}>
                    {hc.cloudsRain}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={54} height={17} borderRadius={5} style={{ marginTop: 4 }} />
                  ) : (
                    <Text style={[styles.attribVal, { color: palette.textPrimary }, TABULAR_NUMS]}>
                      -{attribution?.weatherLossKwh?.toFixed(1) ?? "0.0"} kWh
                    </Text>
                  )}
                  <Text style={[styles.attribSub, { color: palette.textMuted }, TABULAR_NUMS]} numberOfLines={1}>
                    {attribution?.cloudRainDays ?? 0} {hc.cloudyDaysShort}
                  </Text>
                </View>

                <View style={[styles.attribSegSep, { backgroundColor: palette.hairline }]} />

                <View style={styles.attribSegCell}>
                  <Text style={[styles.attribTitle, { color: palette.solarGoldColor }]} numberOfLines={1}>
                    {hc.dustHaze}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={54} height={17} borderRadius={5} style={{ marginTop: 4 }} />
                  ) : (
                    <Text style={[styles.attribVal, { color: palette.textPrimary }, TABULAR_NUMS]}>
                      -{attribution?.dustFogLossKwh?.toFixed(1) ?? "0.0"} kWh
                    </Text>
                  )}
                  <Text style={[styles.attribSub, { color: palette.textMuted }, TABULAR_NUMS]} numberOfLines={1}>
                    {attribution?.fogHazeDays ?? 0} {hc.hazyDaysShort}
                  </Text>
                </View>

                <View style={[styles.attribSegSep, { backgroundColor: palette.hairline }]} />

                <View style={styles.attribSegCell}>
                  <Text
                    style={[
                      styles.attribTitle,
                      {
                        color:
                          (attribution?.outageLossKwh ?? 0) > 0.3
                            ? palette.dangerColor
                            : palette.positiveColor,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {(attribution?.outageLossKwh ?? 0) > 0.3 ? hc.powerOffGap : hc.goodDays}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={54} height={17} borderRadius={5} style={{ marginTop: 4 }} />
                  ) : (attribution?.outageLossKwh ?? 0) > 0.3 ? (
                    <Text style={[styles.attribVal, { color: palette.textPrimary }, TABULAR_NUMS]}>
                      -{attribution!.outageLossKwh.toFixed(1)} kWh
                    </Text>
                  ) : (
                    <Text style={[styles.attribVal, { color: palette.textPrimary }, TABULAR_NUMS]}>
                      {attribution?.optimalDays ?? 0} {hc.daysUnit}
                    </Text>
                  )}
                  <Text style={[styles.attribSub, { color: palette.textMuted }, TABULAR_NUMS]} numberOfLines={1}>
                    {attribution?.daysCount ?? 0} {hc.auditedShort}
                  </Text>
                </View>
              </View>
            </View>
          </AnimatedSubTabPane>
        </ShimmerHost>
      </ScrollView>
    );
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 18, paddingBottom: 112 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  headerTitleWrap: {
    flex: 1,
    marginRight: 10,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  pdfHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    minHeight: 32,
  },
  pdfHeaderText: {
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  title: { fontSize: 23, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { fontSize: 12.5, marginTop: 2, fontWeight: "500" },
  segWrap: { marginBottom: 14 },
  dateStepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  dateTitle: { fontSize: 14.5, fontWeight: "700", color: "#0F172A", letterSpacing: -0.2 },
  chartSurface: {
    backgroundColor: "#FFFFFF",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.07)",
    paddingTop: 15,
    paddingBottom: 12,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 14,
    elevation: 2,
  },
  chartSkeletonWrap: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  retryBox: {
    minHeight: 182,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  retryHintText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748B",
    textAlign: "center",
    lineHeight: 19,
  },
  sunBeaconWrap: {
    position: "absolute",
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  sunHaloRing: {
    position: "absolute",
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  sunRaysBox: {
    position: "absolute",
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  sunCoreOrb: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  scrubRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  scrubLeftCol: {
    flex: 1,
    marginRight: 10,
  },
  scrubTime: { fontSize: 11.5, fontWeight: "600", color: "#64748B" },
  scrubModeSelected: { color: "#059669", fontWeight: "700" },
  scrubValues: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    marginTop: 4,
    gap: 8,
  },
  scrubActual: { fontSize: 21, fontWeight: "800", color: "#0F172A", letterSpacing: -0.5 },
  scrubUnitInline: { fontSize: 12, fontWeight: "600", color: "#64748B" },
  expectedChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  expectedChipText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: "#B45309",
  },
  sourceBadgeReal: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 7,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  sourceBadgeEst: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 7,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  sourceBadgeText: {
    fontSize: 10.5,
    fontWeight: "800",
  },
  sumSubTag: {
    fontSize: 10,
    fontWeight: "700",
    color: "#B45309",
    marginTop: 2,
  },
  sumSubTagReal: {
    fontSize: 10,
    fontWeight: "700",
    color: "#059669",
    marginTop: 2,
  },
  overlayVal: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  scoreRightBox: {
    alignItems: "flex-end",
    flexShrink: 0,
  },
  matchLabel: { fontSize: 9.5, fontWeight: "700", color: "#64748B", letterSpacing: 0.4 },
  matchPct: { fontSize: 19, fontWeight: "800", marginTop: 1 },
  outageBannerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 14,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
  },
  outageBannerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  outageBannerDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.5,
  },
  outageBannerTitle: {
    fontSize: 11,
    fontWeight: "700",
    flexShrink: 1,
  },
  outageBannerMeta: {
    fontSize: 11,
    fontWeight: "700",
    flexShrink: 0,
  },
  legendRow: {
    flexDirection: "column",
    alignItems: "stretch",
    paddingHorizontal: 14,
    paddingTop: 10,
    marginTop: 8,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.07)",
  },
  legendItems: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 12,
    rowGap: 6,
  },
  legendEntry: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendHatchChip: {
    width: 14,
    height: 10,
    borderRadius: 3,
    backgroundColor: "rgba(254, 243, 199, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(217, 119, 6, 0.36)",
    alignItems: "center",
    justifyContent: "center",
  },
  legendLineSolid: { width: 11, height: 2.5, borderRadius: 2 },
  legendLineDash: {
    width: 11,
    height: 0,
    borderTopWidth: 2,
    borderStyle: "dashed",
  },
  legendText: { fontSize: 11.5, fontWeight: "600", color: "#475569" },
  overlayToggles: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 7,
  },
  togglePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.10)",
    backgroundColor: "#F8FAFC",
  },
  togglePillIndigo: {
    borderColor: "#6366F1",
    backgroundColor: "#EEF2FF",
  },
  togglePillSlate: {
    borderColor: "#0F172A",
    backgroundColor: "#F1F5F9",
  },
  togglePillEmerald: {
    borderColor: "#10B981",
    backgroundColor: "#ECFDF5",
  },
  togglePillText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#475569",
  },
  openSummaryRow: {
    flexDirection: "row",
    alignItems: "stretch",
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
    paddingVertical: 14,
    paddingHorizontal: 6,
    marginTop: 12,
  },
  summaryCol: {
    flex: 1,
    paddingHorizontal: 10,
    gap: 3,
  },
  sumColSep: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 4,
    backgroundColor: "#E2E8F0",
  },
  sumLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.4,
    color: "#64748B",
  },
  sumVal: { fontSize: 18, fontWeight: "800", color: "#0F172A", letterSpacing: -0.4 },
  sumUnit: { fontSize: 11, fontWeight: "600", color: "#64748B" },
  bestLabelText: {
    marginTop: 1,
    fontSize: 10.5,
    fontWeight: "600",
    color: "#059669",
  },
  barHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginBottom: 12,
    gap: 8,
  },
  barHeaderLeft: {
    flex: 1,
  },
  barHeaderTitle: { fontSize: 15.5, fontWeight: "700", color: "#0F172A", letterSpacing: -0.2 },
  barHeaderSub: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#059669",
    marginTop: 2,
  },
  selectedBarChip: {
    backgroundColor: "#FEFCE8",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 99,
    paddingHorizontal: 10,
    paddingVertical: 4,
    maxWidth: "62%",
  },
  barInspectText: { fontSize: 11, fontWeight: "700", color: "#B45309" },
  scrubFloatPill: {
    position: "absolute",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 11,
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.10)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 4,
    alignItems: "center",
  },
  scrubFloatTime: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748B",
  },
  scrubFloatVals: {
    fontSize: 11.5,
    fontWeight: "800",
    color: "#0F172A",
    marginTop: 1,
  },
  barStageRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingLeft: 12,
    paddingRight: 10,
  },
  barYAxis: {
    width: 32,
    height: 124,
    marginBottom: 34,
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingRight: 6,
  },
  barYAxisText: {
    fontSize: 9.5,
    fontWeight: "600",
    color: "#94A3B8",
  },
  barPlotArea: {
    flex: 1,
    position: "relative",
  },
  barGridLayer: {
    position: "absolute",
    left: 4,
    right: 6,
    bottom: 34,
    height: 124,
    justifyContent: "space-between",
    zIndex: 0,
  },
  barGridLine: {
    width: "100%",
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.07)",
  },
  barGridBase: {
    height: 1,
    backgroundColor: "rgba(15, 23, 42, 0.13)",
  },
  avgGuideLine: {
    position: "absolute",
    left: 0,
    right: 0,
    borderBottomWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(14, 165, 233, 0.45)",
  },
  barsFit: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    width: "100%",
    height: 178,
  },
  barsScroll: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 4,
    height: 178,
  },
  barCol: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingVertical: 4,
    paddingHorizontal: 1,
    borderRadius: 12,
  },
  barColHighlight: {
    backgroundColor: "rgba(254, 252, 232, 0.85)",
  },
  barColSelected: {
    backgroundColor: "#FEFCE8",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  barTopSlot: {
    height: 16,
    justifyContent: "flex-end",
    alignItems: "center",
    marginBottom: 4,
  },
  barTopVal: { fontSize: 10, fontWeight: "700", color: "#334155" },
  barTopValBest: { color: "#059669", fontWeight: "800" },
  barTopValSelected: { color: "#B45309", fontWeight: "800" },
  barTrack: {
    height: 124,
    backgroundColor: "#F1F5F9",
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  barFill: {
    width: "100%",
  },
  barLabel: { fontSize: 10.5, fontWeight: "600", color: "#64748B", marginTop: 6 },
  barSubDate: { fontSize: 10, fontWeight: "600", color: "#94A3B8", marginTop: 1 },
  barLabelActive: { color: "#0F172A", fontWeight: "700" },
  barFooterRow: {
    marginTop: 10,
    paddingTop: 10,
    paddingHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.07)",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  barLegendGroup: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  barLegendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  barLegendText: {
    fontSize: 10.5,
    fontWeight: "600",
    color: "#64748B",
  },
  barHintText: {
    fontSize: 10.5,
    fontWeight: "500",
    color: "#94A3B8",
    flexShrink: 1,
  },
  attributionBlock: {
    paddingTop: 16,
  },
  attribHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  eyebrow: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.6, color: "#64748B" },
  captureBadgeText: { fontSize: 11.5, fontWeight: "700", color: "#059669" },
  attribUnifiedBar: {
    flexDirection: "row",
    alignItems: "stretch",
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
    paddingVertical: 12,
    overflow: "hidden",
  },
  attribSegCell: {
    flex: 1,
    paddingHorizontal: 11,
  },
  attribSegSep: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: "#E2E8F0",
    marginVertical: 2,
  },
  attribTitle: {
    fontSize: 11,
    fontWeight: "700",
  },
  attribVal: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#0F172A",
    marginTop: 4,
    letterSpacing: -0.3,
  },
  attribSub: {
    fontSize: 10.5,
    fontWeight: "500",
    color: "#64748B",
    marginTop: 2,
  },
});
