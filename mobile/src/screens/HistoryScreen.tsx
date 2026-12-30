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
  RefreshControl,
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
import { ChevronDown, ChevronLeft, ChevronRight, Download, X } from "lucide-react-native";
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
import {
  TabActiveSyncGate,
  TabBackInterceptorGate,
  TabErrorRetryGate,
  TabFocusObserver,
  TabScrollToTopGate,
  useIsTabActive,
} from "../context/TabActiveContext";
import {
  AnimatedSubTabPane,
  AppleSegmentedControl,
  configureNextEase,
  scrollAnimatedToTop,
  SpringPressable,
} from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { OfflineRetryCard } from "../components/OfflineRetryCard";
import { RollingNumber } from "../components/RollingNumber";
import { showSolarToast } from "../components/SolarToastHud";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import {
  getTabTopPadding,
  TABULAR_NUMS,
  UX_SPACE,
} from "../theme/solarTheme";
import {
  formatDateIN,
  formatFriendlyDateIN,
  getTodayIstParts,
  shiftYmdStr,
} from "../utils/indianFormat";

interface HistoryScreenProps {
  onOpenContextSwitcher?: () => void;
}

type HistoryMode = "day" | "week" | "month" | "year";

function formatPlantDisplayName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Solar Plant";
  return /^[a-z]/.test(trimmed)
    ? `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`
    : trimmed;
}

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
 * Primary light solar bar palette (Emerald / Cobalt Sky / Warm Amber):
 * Selected -> Cobalt Blue (#2563EB)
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
  if (isSelected) return ["#1E40AF", "#2563EB"];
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
  showRealCurve: boolean;
  showExpectedCurve: boolean;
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
    showRealCurve,
    showExpectedCurve,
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
          y={11}
          textAnchor="end"
          fill="#64748B"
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

        {showExpectedCurve && geometry.expectedAreaPath ? (
          <Path d={geometry.expectedAreaPath} fill="url(#skyGrad)" />
        ) : null}

        {showExpectedCurve && sun ? (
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
        ) : showExpectedCurve && geometry.expectedLinePath ? (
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

        {showRealCurve
          ? !comparePlants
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
              )
          : null}

        {showRealCurve && !comparePlants
          ? geometry.estimatedSegments.map((seg, idx) => (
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
            ))
          : null}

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
  showRealCurve: boolean;
  showExpectedCurve: boolean;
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
    showRealCurve,
    showExpectedCurve,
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
          stroke="rgba(37, 99, 235, 0.42)"
          strokeWidth={1.4}
          strokeDasharray="3,3"
        />
        {showExpectedCurve ? (
          <Circle
            cx={activePoint.x}
            cy={activePoint.expY}
            r={3.8}
            fill="#F59E0B"
            stroke="#FFFFFF"
            strokeWidth={1.5}
          />
        ) : null}
        {showDcOverlay && activePoint.dcY != null && (
          <Circle
            cx={activePoint.x}
            cy={activePoint.dcY}
            r={3.8}
            fill="#4F46E5"
            stroke="#FFFFFF"
            strokeWidth={1.5}
          />
        )}
        {showPrevDayOverlay && activePoint.prevY != null && (
          <Circle
            cx={activePoint.x}
            cy={activePoint.prevY}
            r={3.8}
            fill="#475569"
            stroke="#FFFFFF"
            strokeWidth={1.5}
          />
        )}
        {showRealCurve && activePoint.actY != null ? (
          <>
            <Circle
              cx={activePoint.x}
              cy={activePoint.actY}
              r={8.5}
              fill="#10B981"
              opacity={0.22}
            />
            <Circle
              cx={activePoint.x}
              cy={activePoint.actY}
              r={4.8}
              fill="#059669"
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          </>
        ) : showRealCurve && activePoint.estY != null ? (
          <>
            <Circle
              cx={activePoint.x}
              cy={activePoint.estY}
              r={8}
              fill="#F59E0B"
              opacity={0.22}
            />
            <Circle
              cx={activePoint.x}
              cy={activePoint.estY}
              r={4.8}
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
  const isHigh = matchPct >= 90;
  const isMid = matchPct >= 70;
  const color = isHigh ? "#059669" : isMid ? "#2563EB" : "#D97706";
  const bg = isHigh
    ? "rgba(16, 185, 129, 0.10)"
    : isMid
    ? "rgba(37, 99, 235, 0.09)"
    : "rgba(245, 158, 11, 0.12)";
  const borderColor = isHigh
    ? "rgba(16, 185, 129, 0.24)"
    : isMid
    ? "rgba(37, 99, 235, 0.22)"
    : "rgba(217, 119, 6, 0.25)";
  return (
    <View style={[styles.scoreRightBox, { backgroundColor: bg, borderColor }]}>
      <Text style={[styles.matchLabel, { color: "#475569" }]} numberOfLines={1}>
        {label}
      </Text>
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
  showRealCurve: boolean;
  showExpectedCurve: boolean;
  showDcOverlay: boolean;
  showPrevDayOverlay: boolean;
  comparePlants: boolean;
  sunriseAxis: string;
  sunsetAxis: string;
  hc: ReturnType<typeof useAppLanguage>["copy"]["history"];
  yesterdayLabel: string;
  loadFailedHint: string;
  syncStatusHint: string;
  retryLabel: string;
  isForeground: boolean;
  resetToken: number;
  onRetry: () => void;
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
    showRealCurve,
    showExpectedCurve,
    showDcOverlay,
    showPrevDayOverlay,
    comparePlants,
    sunriseAxis,
    sunsetAxis,
    hc,
    yesterdayLabel,
    loadFailedHint,
    syncStatusHint,
    retryLabel,
    isForeground,
    resetToken,
    onRetry,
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
            triggerHaptic("selection");
          },
          onPanResponderMove: (evt) => {
            const len = coordsLengthRef.current;
            if (len <= 1) return;
            const x = evt.nativeEvent.locationX - padLeft;
            const idx = Math.max(0, Math.min(len - 1, Math.round((x / plotW) * (len - 1))));
            applyScrub(idx);
            if (Math.abs(idx - lastHapticIdxRef.current) >= 4) {
              lastHapticIdxRef.current = idx;
              triggerHaptic("selection");
            }
          },
          onPanResponderRelease: () => {
            // Release vertical scroll immediately while keeping the crosshair visible to read
            if (lastReportedActiveRef.current) {
              lastReportedActiveRef.current = false;
              onScrubActiveChangeRef.current(false);
            }
          },
          onPanResponderTerminate: () => {
            if (lastReportedActiveRef.current) {
              lastReportedActiveRef.current = false;
              onScrubActiveChangeRef.current(false);
            }
          },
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
        {/* 2-Row Zero-Truncation Light Scrub HUD Header */}
        <View style={styles.scrubRow}>
          <View style={styles.scrubTopRow}>
            <Pressable
              onPress={() => {
                if (scrubIdx != null) {
                  triggerHaptic("light");
                  applyScrub(null);
                }
              }}
              style={styles.scrubTimeWrap}
              hitSlop={8}
            >
              <Text style={styles.scrubTime} numberOfLines={1}>
                <Text numeric style={[styles.scrubTime, TABULAR_NUMS]}>
                  {activePoint ? formatClock12h(activePoint.time) : isHydrating ? "..." : "--"}
                </Text>
                {" · "}
                <Text style={isScrubbing ? styles.scrubModeSelected : undefined}>
                  {isScrubbing ? hc.scrubSelected : hc.scrubLatest}
                </Text>
              </Text>
              {isScrubbing ? (
                <View style={styles.scrubResetPill}>
                  <Text style={styles.scrubResetText}>{hc.scrubReset}</Text>
                  <X size={10} color="#1E40AF" strokeWidth={2.5} />
                </View>
              ) : null}
            </Pressable>

            {isHydrating ? (
              <SkeletonBox width={86} height={24} borderRadius={99} />
            ) : matchPct != null ? (
              <DayScoreRightBox matchPct={matchPct} label={hc.dayScore} />
            ) : null}
          </View>

          {isHydrating ? (
            <SkeletonBox width={220} height={28} borderRadius={8} style={{ marginTop: 6 }} />
          ) : (
            <View style={styles.scrubValuesRow}>
              <View style={styles.scrubMainLeft}>
                <Text
                  numeric
                  style={[
                    styles.scrubActual,
                    TABULAR_NUMS,
                    isEstPt && { color: "#B45309" },
                  ]}
                  numberOfLines={1}
                >
                  {kwStr}{" "}
                  <Text style={styles.scrubUnitInline}>kW</Text>
                </Text>

                {isRealPt || isEstPt ? (
                  <View style={isEstPt ? styles.sourceBadgeEst : styles.sourceBadgeReal}>
                    <Text
                      style={[
                        styles.sourceBadgeText,
                        { color: isEstPt ? "#B45309" : "#047857" },
                      ]}
                      numberOfLines={1}
                    >
                      {isEstPt ? (isMixed ? hc.outageBufTag : hc.estimatedTag) : hc.realTag}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.expectedChip}>
                <Text style={styles.expectedChipText} numberOfLines={1}>
                  {hc.legSky}{" "}
                  <Text numeric style={styles.expectedChipVal}>
                    {activePoint ? activePoint.expectedKw.toFixed(2) : "--"} kW
                  </Text>
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Two-Layer Memoized Chart (static spline + lightweight crosshair overlay) */}
        {isHydrating ? (
          loadError ? (
            <OfflineRetryCard
              variant="stage"
              message={`${loadFailedHint} ${syncStatusHint}`}
              retryLabel={retryLabel}
              onRetry={onRetry}
            />
          ) : (
            <View style={styles.chartSkeletonWrap}>
              <SkeletonBox width="100%" height={188} borderRadius={14} />
            </View>
          )
        ) : (
          <View style={{ width: chartW, height: chartH }}>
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
              showRealCurve={showRealCurve}
              showExpectedCurve={showExpectedCurve}
              showDcOverlay={showDcOverlay}
              showPrevDayOverlay={showPrevDayOverlay}
              comparePlants={comparePlants}
              isScrubbing={isScrubbing}
              sunriseText={sunriseAxis}
              sunsetText={sunsetAxis}
              positiveColor="#059669"
              solarGoldColor="#D97706"
              isDark={false}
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
              showRealCurve={showRealCurve}
              showExpectedCurve={showExpectedCurve}
              showDcOverlay={showDcOverlay}
              showPrevDayOverlay={showPrevDayOverlay}
            />
            {isScrubbing && activePoint
              ? (() => {
                  const pillW = 166;
                  const pillLeft = Math.max(
                    8,
                    Math.min(chartW - pillW - 8, activePoint.x - pillW / 2)
                  );
                  const anchorY = activePoint.actY ?? activePoint.estY ?? activePoint.expY;
                  const flipBelow = anchorY < padTop + 54;
                  const pillTop = flipBelow
                    ? Math.min(baselineY - 46, anchorY + 14)
                    : Math.max(4, anchorY - 52);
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
                        },
                      ]}
                    >
                      <Text style={[styles.scrubFloatTime, TABULAR_NUMS]} numberOfLines={1}>
                        {formatClock12h(activePoint.time)}
                        {floatEstPt
                          ? ` · ${isMixed ? hc.outageBufTag : hc.estimatedTag}`
                          : floatRealPt
                          ? ` · ${hc.realTag}`
                          : ""}
                      </Text>
                      <Text style={styles.scrubFloatVals} numberOfLines={1}>
                        <Text
                          numeric
                          style={{ color: floatEstPt ? "#D97706" : "#059669" }}
                        >
                          {valText}
                        </Text>
                        {" · "}
                        <Text numeric style={{ color: "#D97706" }}>
                          ~{activePoint.expectedKw.toFixed(2)}
                        </Text>
                      </Text>
                      {(showDcOverlay && activePoint.dcKw != null) ||
                      (showPrevDayOverlay && activePoint.prevDayKw != null) ? (
                        <Text style={styles.scrubFloatExtra} numberOfLines={1}>
                          {showDcOverlay && activePoint.dcKw != null
                            ? `${hc.btnPanelPower} ${activePoint.dcKw.toFixed(2)}`
                            : ""}
                          {showDcOverlay &&
                          activePoint.dcKw != null &&
                          showPrevDayOverlay &&
                          activePoint.prevDayKw != null
                            ? " · "
                            : ""}
                          {showPrevDayOverlay && activePoint.prevDayKw != null
                            ? `${yesterdayLabel} ${activePoint.prevDayKw.toFixed(2)}`
                            : ""}
                        </Text>
                      ) : null}
                    </View>
                  );
                })()
              : null}
            {/* Dedicated leaf touch layer guarantees exact plot-relative coordinates on Android */}
            <View
              pointerEvents="box-only"
              style={[StyleSheet.absoluteFill, { zIndex: 10 }]}
              {...panResponder.panHandlers}
            />
          </View>
        )}
      </>
    );
  }
);

export const HistoryScreen: React.FC<HistoryScreenProps> = React.memo(
  ({ onOpenContextSwitcher }) => {
  const { user, activeContext, dataVersion, isForeground, istYmd } =
    useSolarMeta();
  const { isOffline, isDeviceOffline } = useSolarSyncStatus();
  const overview = useSolarOverview();
  const { registerBackInterceptor, invalidateAndSyncAll } = useSolarActions();
  const { lang, copy } = useAppLanguage();
  const hc = copy.history;
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [showRealCurve, setShowRealCurve] = useState<boolean>(true);
  const [showExpectedCurve, setShowExpectedCurve] = useState<boolean>(true);

  const scrollRef = useRef<any>(null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState<boolean>(false);
  const isHeaderCollapsedRef = useRef<boolean>(false);
  const pillTextOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const sub = scrollY.addListener(({ value }) => {
      const next = isHeaderCollapsedRef.current ? value > 22 : value >= 38;
      if (next !== isHeaderCollapsedRef.current) {
        isHeaderCollapsedRef.current = next;
        setIsHeaderCollapsed(next);
        pillTextOpacity.setValue(0.25);
        Animated.timing(pillTextOpacity, {
          toValue: 1,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      }
    });
    return () => scrollY.removeListener(sub);
  }, [scrollY, pillTextOpacity]);

  const heroTitleOpacity = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [10, 42],
        outputRange: [1, 0],
        extrapolate: "clamp",
      }),
    [scrollY]
  );

  const handleScrollTop = useCallback(() => {
    scrollAnimatedToTop(scrollRef);
  }, []);

  const handleScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: true,
      }),
    [scrollY]
  );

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
  const [pullRefreshing, setPullRefreshing] = useState<boolean>(false);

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
          onSuccessHaptic: () => {
            triggerHaptic("success");
            showSolarToast({
              message: lang === "hi" ? "PDF रिपोर्ट सेव हो गई" : "PDF report saved",
              tone: "success",
              durationMs: 2200,
            });
          },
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

  const handleSyncActive = useCallback(() => {
    loadHistory(mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
  }, [mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear, loadHistory]);

  const handlePullRefresh = useCallback(async () => {
    setPullRefreshing(true);
    triggerHaptic("light");
    try {
      await Promise.all([
        invalidateAndSyncAll(true),
        loadHistory(mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear),
      ]);
      triggerHaptic("success");
      showSolarToast({
        message: lang === "hi" ? "हिस्ट्री अपडेट हो गई" : "History synced",
        tone: "success",
        durationMs: 2000,
      });
    } catch {
      triggerHaptic("error");
    } finally {
      setPullRefreshing(false);
    }
  }, [
    invalidateAndSyncAll,
    loadHistory,
    mode,
    selectedDate,
    selectedWeekEnd,
    selectedYm,
    selectedYear,
    lang,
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
  const chartH = 224;
  const padLeft = 38;
  const padRight = 14;
  const padTop = 28;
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
    triggerHaptic("selection");
    setSelectedBarIdx((prev) => (prev === idx ? null : idx));
  }, []);

  const handleClearSelectionBack = useCallback(() => {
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

  const headerTitle = formatPlantDisplayName(
    overview?.meta?.plantName || user.plantName || "Solar Plant"
  );
  const isMultiSystem = (user.plants?.length ?? 1) >= 2;
  const isCombinedFleet =
    (data?.fleetPlantCount ?? overview?.fleetPlantCount ?? user.plants?.length ?? 1) >= 2 &&
    Boolean(data?.isCombined) &&
    (data?.plants?.length || 0) >= 2;

  const statusDotColor = dayTruth.isGridOff
    ? "#F87171"
    : isOffline || overview?.meta?.dataState === "ESTIMATED" || overview?.meta?.dataState === "CACHED"
    ? "#FBBF24"
    : "#10B981";

  const topPad = getTabTopPadding(insets.top);
  const headerSolidEnd = topPad + 44;
  const headerBackdropHeight = headerSolidEnd + 20;
  const headerSolidLocation = Number((headerSolidEnd / headerBackdropHeight).toFixed(3));

  const headerMistOpacity = scrollY.interpolate({
    inputRange: [10, 46],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });

  const isAtLatestPeriod =
    mode === "day"
      ? selectedDate >= todayYmd
      : mode === "week"
      ? selectedWeekEnd >= todayYmd
      : mode === "month"
      ? selectedYm >= currentYm
      : selectedYear >= currentYear;

  const activePeriodLabel =
    mode === "day"
      ? selectedDate === todayYmd
        ? `${copy.common.today} · ${formatDateIN(selectedDate)}`
        : selectedDate === shiftYmdStr(todayYmd, -1)
        ? `${copy.common.yesterday} · ${formatDateIN(selectedDate)}`
        : formatFriendlyDateIN(selectedDate, todayYmd)
      : mode === "week"
      ? formatWeekRangeLabel(selectedWeekEnd, currentYear, lang)
      : mode === "month"
      ? `${formatYmIN(selectedYm)} · ${
          (lang === "hi" ? HI_MONTH_SHORT : EN_MONTH_SHORT)[
            (parseInt(selectedYm.slice(5, 7), 10) || 1) - 1
          ] || ""
        }`
      : `${hc.yearWord} ${selectedYear}`;

  const activeModeSubtitle =
    mode === "day"
      ? hc.subtitle
      : mode === "week"
      ? hc.past7Days
      : mode === "month"
      ? hc.dailyOutput
      : hc.monthlyOutput;

  const handleStepPrevPeriod = () => {
    if (mode === "day") {
      handleSelectDate(shiftYmdStr(selectedDate, -1));
    } else if (mode === "week") {
      handleSelectWeekEnd(shiftYmdStr(selectedWeekEnd, -7));
    } else if (mode === "month") {
      handleSelectYm(shiftYmStr(selectedYm, -1));
    } else {
      handleSelectYear(Math.max(2019, selectedYear - 1));
    }
  };

  const handleStepNextPeriod = () => {
    if (isAtLatestPeriod) return;
    if (mode === "day") {
      handleSelectDate(shiftYmdStr(selectedDate, 1));
    } else if (mode === "week") {
      const next = shiftYmdStr(selectedWeekEnd, 7);
      handleSelectWeekEnd(next > todayYmd ? todayYmd : next);
    } else if (mode === "month") {
      handleSelectYm(shiftYmStr(selectedYm, 1));
    } else {
      handleSelectYear(selectedYear + 1);
    }
  };

  const handleJumpLatestPeriod = () => {
    if (isAtLatestPeriod) return;
    triggerHaptic("light");
    if (mode === "day") {
      handleSelectDate(todayYmd);
    } else if (mode === "week") {
      handleSelectWeekEnd(todayYmd);
    } else if (mode === "month") {
      handleSelectYm(currentYm);
    } else {
      handleSelectYear(currentYear);
    }
  };

  return (
    <View style={styles.screenRoot}>
      <TabFocusObserver onFocus={handleTabFocus} />
      <TabActiveSyncGate
        enabled={hasOverview}
        syncKey={`${activeContext}|${mode}|${selectedDate}|${selectedWeekEnd}|${selectedYm}|${selectedYear}|${dataVersion}|${isOffline}`}
        hasData={Boolean(data)}
        onSync={handleSyncActive}
      />
      <TabErrorRetryGate
        enabled={Boolean(loadError && isForeground && !isDeviceOffline)}
        onRetry={handleSyncActive}
      />
      <TabBackInterceptorGate
        enabled={isScrubActive || selectedBarIdx !== null}
        register={registerBackInterceptor}
        onBack={handleClearSelectionBack}
      />
      <TabScrollToTopGate tabId="history" onScrollTop={handleScrollTop} />
      <HistoryMinuteTicker isForeground={isForeground} onMinuteTick={setNowMinuteOfDay} />

      {/* Pinned Light Top Header Over #F4F6FA With Smooth Top Fade Mist on Scroll */}
      <View pointerEvents="box-none" style={[styles.pinnedHeader, { paddingTop: topPad }]}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.headerMistWrap,
            { height: headerBackdropHeight, opacity: headerMistOpacity },
          ]}
        >
          <LinearGradient
            colors={[
              "rgba(244, 246, 250, 0.99)",
              "rgba(244, 246, 250, 0.95)",
              "rgba(244, 246, 250, 0)",
            ]}
            locations={[0, headerSolidLocation, 1]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <View style={styles.headerTopRow}>
          <SpringPressable
            onPress={isMultiSystem ? onOpenContextSwitcher : undefined}
            disabled={!isMultiSystem || !onOpenContextSwitcher}
            hitSlop={8}
            accessibilityLabel={
              isMultiSystem ? `${headerTitle} · ${copy.modals.selectSystem}` : headerTitle
            }
            containerStyle={styles.plantPillWrap}
            style={[styles.plantLightPill, !isMultiSystem && { paddingRight: 12 }]}
          >
            <View style={[styles.liveDot, { backgroundColor: statusDotColor }]} />
            <Animated.Text
              style={[styles.plantPillText, { opacity: pillTextOpacity }]}
              numberOfLines={1}
            >
              {isHeaderCollapsed ? hc.title : headerTitle}
            </Animated.Text>
            {isMultiSystem ? (
              <ChevronDown size={13} color="#475569" strokeWidth={2.2} />
            ) : null}
          </SpringPressable>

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
              style={[styles.pdfHeaderBtn, { opacity: exportingPdf ? 0.65 : 1 }]}
            >
              <Download size={13} color="#1E40AF" strokeWidth={2.3} />
              <Text
                style={[
                  styles.pdfHeaderText,
                  { color: exportingPdf ? "#2563EB" : "#0F172A" },
                ]}
              >
                {exportingPdf ? "..." : "PDF"}
              </Text>
            </SpringPressable>

            <LanguageSwitchPill compact isDark={false} />
          </View>
        </View>
      </View>

      <Animated.ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingTop: topPad + 48 }]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={handleScroll}
        scrollEnabled={!isScrubActive}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={handlePullRefresh}
            tintColor="#2563EB"
            colors={["#2563EB"]}
            progressBackgroundColor="#FFFFFF"
            progressViewOffset={topPad + 48}
          />
        }
      >
        <View style={styles.topControlsSection}>
          <Animated.View style={[styles.heroTitleBlock, { opacity: heroTitleOpacity }]}>
            <Text style={styles.title} numberOfLines={1}>
              {hc.title}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {activeModeSubtitle}
              {isOffline && data
                ? ` · ${isDeviceOffline ? copy.common.offlineSaved : copy.common.reconnecting}`
                : ""}
            </Text>
          </Animated.View>

          <View style={styles.segWrap}>
            <AppleSegmentedControl
              options={modes}
              selectedId={mode}
              onSelect={handleSelectMode}
              isDark={false}
            />
          </View>

          <View style={styles.dateStepper}>
            <SpringPressable
              onPress={handleStepPrevPeriod}
              haptic="selection"
              hitSlop={10}
              accessibilityLabel={copy.history.btnPrevDay}
              style={styles.stepLightBtn}
            >
              <ChevronLeft size={18} color="#0F172A" strokeWidth={2.2} />
            </SpringPressable>

            <SpringPressable
              onPress={handleJumpLatestPeriod}
              disabled={isAtLatestPeriod}
              haptic="none"
              style={styles.dateCenterPill}
              hitSlop={6}
            >
              <Text style={[styles.dateTitle, TABULAR_NUMS]} numberOfLines={1}>
                {activePeriodLabel}
              </Text>
              {!isAtLatestPeriod ? (
                <View style={styles.todayJumpChip}>
                  <Text style={styles.todayJumpText}>{hc.todayJump}</Text>
                </View>
              ) : null}
            </SpringPressable>

            <SpringPressable
              onPress={handleStepNextPeriod}
              disabled={isAtLatestPeriod}
              haptic="selection"
              hitSlop={10}
              accessibilityLabel={copy.common.today}
              style={[styles.stepLightBtn, isAtLatestPeriod && { opacity: 0.35 }]}
            >
              <ChevronRight size={18} color="#0F172A" strokeWidth={2.2} />
            </SpringPressable>
          </View>
        </View>

        <View style={styles.cardsColumn}>
          <ShimmerHost isDark={false} active={isHydrating && !loadError && isForeground}>
            {/* TAB 1: DAY 5-MINUTE TELEMETRY CARD */}
            <AnimatedSubTabPane visible={mode === "day"}>
              <View style={styles.chartSurface}>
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
                      showRealCurve={showRealCurve}
                      showExpectedCurve={showExpectedCurve}
                      showDcOverlay={showDcOverlay}
                      showPrevDayOverlay={showPrevDayOverlay}
                      comparePlants={comparePlants}
                      sunriseAxis={sunriseAxis}
                      sunsetAxis={sunsetAxis}
                      hc={hc}
                      yesterdayLabel={copy.common.yesterday}
                      loadFailedHint={copy.common.loadFailedHint}
                      syncStatusHint={
                        isDeviceOffline
                          ? copy.common.waitingNetworkHint
                          : copy.common.autoUpdatingHint
                      }
                      retryLabel={copy.common.retryBtn}
                      isForeground={isForeground}
                      resetToken={scrubResetToken}
                      onRetry={handleSyncActive}
                      onScrubActiveChange={setIsScrubActive}
                    />

                    {!isHydrating && dayTruth.hasAnyEstimated && !dayTruth.isGridOff ? (
                      <View style={styles.outageBannerRow}>
                        <View style={styles.outageBannerLeft}>
                          <View style={styles.outageBannerDot} />
                          <Text style={styles.outageBannerTitle} numberOfLines={1}>
                            {dayTruth.isMixed ? hc.outageBufRunning : hc.wifiOfflineBuf}
                          </Text>
                        </View>
                        <Text
                          style={[styles.outageBannerMeta, TABULAR_NUMS]}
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

                    {/* Unified Clickable Series & Overlay Chips */}
                    <View style={styles.legendRow}>
                      <View style={styles.overlayToggles}>
                        <SpringPressable
                          haptic="selection"
                          onPress={() => {
                            setShowRealCurve((v) => !v);
                          }}
                          style={[styles.togglePill, showRealCurve && styles.togglePillEmerald]}
                        >
                          <View
                            style={[
                              styles.chipLineSolid,
                              { backgroundColor: showRealCurve ? "#059669" : "#94A3B8" },
                            ]}
                          />
                          <Text
                            style={[
                              styles.togglePillText,
                              showRealCurve && { color: "#047857" },
                            ]}
                            numberOfLines={1}
                          >
                            {hc.legMade}
                          </Text>
                        </SpringPressable>

                        <SpringPressable
                          haptic="selection"
                          onPress={() => {
                            setShowExpectedCurve((v) => !v);
                          }}
                          style={[styles.togglePill, showExpectedCurve && styles.togglePillAmber]}
                        >
                          <View
                            style={[
                              styles.chipLineDash,
                              { borderColor: showExpectedCurve ? "#D97706" : "#94A3B8" },
                            ]}
                          />
                          <Text
                            style={[
                              styles.togglePillText,
                              showExpectedCurve && { color: "#B45309" },
                            ]}
                            numberOfLines={1}
                          >
                            {hc.legSky}
                          </Text>
                        </SpringPressable>

                        <SpringPressable
                          haptic="selection"
                          onPress={() => {
                            setShowDcOverlay((v) => !v);
                          }}
                          style={[
                            styles.togglePill,
                            showDcOverlay && styles.togglePillIndigo,
                            !hasDcCurve && !showDcOverlay && { opacity: 0.56 },
                          ]}
                        >
                          <View
                            style={[
                              styles.chipLineSolid,
                              { backgroundColor: showDcOverlay ? "#4F46E5" : "#94A3B8" },
                            ]}
                          />
                          <Text
                            style={[
                              styles.togglePillText,
                              showDcOverlay && { color: "#4F46E5" },
                            ]}
                            numberOfLines={1}
                          >
                            {hc.btnPanelPower}
                          </Text>
                        </SpringPressable>

                        <SpringPressable
                          haptic="selection"
                          onPress={() => {
                            setShowPrevDayOverlay((v) => !v);
                          }}
                          style={[
                            styles.togglePill,
                            showPrevDayOverlay && styles.togglePillSlate,
                            !hasPrevDayCurve && !showPrevDayOverlay && { opacity: 0.56 },
                          ]}
                        >
                          <View
                            style={[
                              styles.chipLineDash,
                              { borderColor: showPrevDayOverlay ? "#334155" : "#94A3B8" },
                            ]}
                          />
                          <Text
                            style={[
                              styles.togglePillText,
                              showPrevDayOverlay && { color: "#0F172A" },
                            ]}
                            numberOfLines={1}
                          >
                            {hc.btnPrevDay}
                          </Text>
                        </SpringPressable>

                        {isCombinedFleet ? (
                          <SpringPressable
                            haptic="selection"
                            onPress={() => {
                              setComparePlants((v) => !v);
                            }}
                            style={[
                              styles.togglePill,
                              comparePlants && styles.togglePillCobalt,
                            ]}
                          >
                            <View
                              style={[
                                styles.chipLineSolid,
                                { backgroundColor: comparePlants ? "#2563EB" : "#94A3B8" },
                              ]}
                            />
                            <Text
                              style={[
                                styles.togglePillText,
                                comparePlants && { color: "#1E40AF" },
                              ]}
                              numberOfLines={1}
                            >
                              {hc.btnSystems}
                            </Text>
                          </SpringPressable>
                        ) : null}
                      </View>

                      {dayTruth.hasAnyEstimated && !dayTruth.isGridOff ? (
                        <View style={styles.bufferInlineRow}>
                          <View style={styles.legendHatchChip}>
                            <View style={[styles.chipLineDash, { borderColor: "#EA580C", width: 9 }]} />
                          </View>
                          <Text style={styles.bufferInlineText} numberOfLines={1}>
                            {dayTruth.effectiveBufferKwh > 0.05
                              ? `${hc.legOutageBuf} (${dayTruth.isFullEstimated ? "~" : "+"}${dayTruth.effectiveBufferKwh.toFixed(1)} kWh)`
                              : hc.legEstimated}
                          </Text>
                        </View>
                      ) : null}

                      {showDcOverlay && !hasDcCurve && !isHydrating ? (
                        <Text style={styles.noDcHintText} numberOfLines={1}>
                          {hc.noDcHint}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                </AnimatedSubTabPane>

                {/* TAB 2-4: 7 DAYS / MONTH / YEAR BAR CARD */}
                <AnimatedSubTabPane visible={mode !== "day"}>
                  <View style={styles.chartSurface}>
                    <View style={styles.barHeaderRow}>
                      <View style={styles.barHeaderLeft}>
                        <Text style={styles.barHeaderTitle} numberOfLines={1}>
                          {mode === "week"
                            ? hc.past7Days
                            : mode === "month"
                            ? `${hc.dailyOutput} (${formatYmIN(data?.selectedYm || selectedYm)})`
                            : `${hc.monthlyOutput} (${data?.selectedYear || selectedYear})`}
                        </Text>
                        {!isHydrating && periodStats.avgKwh > 0 && (
                          <Text style={styles.barHeaderSub} numberOfLines={1}>
                            {mode === "year" ? hc.monthlyAvg : hc.dailyAvg}:{" "}
                            <Text numeric>{formatCompactKwh(periodStats.avgKwh)} kWh</Text>
                          </Text>
                        )}
                      </View>

                      {isCombinedFleet ? (
                        <SpringPressable
                          haptic="selection"
                          onPress={() => {
                            setComparePlants((v) => !v);
                          }}
                          style={[
                            styles.togglePill,
                            comparePlants && styles.togglePillCobalt,
                          ]}
                        >
                          <Text
                            style={[
                              styles.togglePillText,
                              comparePlants && { color: "#1E40AF" },
                            ]}
                            numberOfLines={1}
                          >
                            {hc.btnSystems}
                          </Text>
                        </SpringPressable>
                      ) : null}
                    </View>

                    {/* Bar Inspector Strip + 1-Tap Cobalt Day Curve Jump */}
                    <View
                      style={[
                        styles.barInspectorStrip,
                        selectedBarIdx != null && activeBars[selectedBarIdx]
                          ? styles.barInspectorStripActive
                          : null,
                      ]}
                    >
                      {selectedBarIdx != null && activeBars[selectedBarIdx] ? (
                        (() => {
                          const selBar = activeBars[selectedBarIdx];
                          const tariff = overview?.energy?.tariffPerKwh ?? 7.35;
                          const savedInr = Math.round(selBar.value * tariff);
                          const pctVsAvg =
                            periodStats.avgKwh > 0.2
                              ? Math.round(
                                  ((selBar.value - periodStats.avgKwh) / periodStats.avgKwh) * 100
                                )
                              : null;
                          const pctLabel =
                            pctVsAvg != null
                              ? ` · ${pctVsAvg >= 0 ? "+" : ""}${pctVsAvg}% ${hc.vsAvgWord}`
                              : "";
                          return (
                            <View style={styles.barInspectTouchRow}>
                              <SpringPressable
                                onPress={() => setSelectedBarIdx(null)}
                                style={styles.barInspectMainBtn}
                              >
                                <Text style={styles.barInspectText} numberOfLines={1}>
                                  {comparePlants &&
                                  data?.isCombined &&
                                  (data?.plants?.length || 0) >= 2 &&
                                  selBar.perPlant
                                    ? `${selBar.subLabel} · ${data.plants
                                        .slice(0, 2)
                                        .map(
                                          (pl) =>
                                            `${pl.plantName}: ${Number(
                                              selBar.perPlant?.[pl.stationId]?.kwh ?? 0
                                            ).toFixed(1)}`
                                        )
                                        .join(" · ")} kWh`
                                    : `${selBar.subLabel} · ${selBar.value.toFixed(1)} kWh${
                                        (selBar.bufferValue ?? 0) > 0.05
                                          ? ` (${(selBar.realValue ?? 0).toFixed(1)} + ${(selBar.bufferValue ?? 0).toFixed(1)} ${hc.bufShortTag})`
                                          : ` · ₹${savedInr.toLocaleString("en-IN")}${pctLabel}`
                                      }`}
                                </Text>
                              </SpringPressable>

                              {selBar.ymd ? (
                                <SpringPressable
                                  onPress={() => handleHoldBarDay(selBar.ymd)}
                                  style={styles.barCurveJumpBtn}
                                >
                                  <Text style={styles.barCurveJumpText}>{hc.curveBtn}</Text>
                                  <ChevronRight size={11} color="#FFFFFF" strokeWidth={2.5} />
                                </SpringPressable>
                              ) : null}

                              <SpringPressable
                                onPress={() => setSelectedBarIdx(null)}
                                hitSlop={8}
                                style={styles.barInspectCloseBtn}
                              >
                                <X size={13} color="#1E40AF" strokeWidth={2.4} />
                              </SpringPressable>
                            </View>
                          );
                        })()
                      ) : (
                        <Text style={styles.barInspectIdleText} numberOfLines={1}>
                          {mode === "year" ? hc.tapHint : hc.tapBarHint}
                        </Text>
                      )}
                    </View>

                    {isHydrating ? (
                      loadError ? (
                        <OfflineRetryCard
                          variant="stage"
                          message={`${copy.common.loadFailedHint} ${
                            isDeviceOffline
                              ? copy.common.waitingNetworkHint
                              : copy.common.autoUpdatingHint
                          }`}
                          retryLabel={copy.common.retryBtn}
                          onRetry={handleSyncActive}
                        />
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
                          <Text style={[styles.barYAxisText, styles.barYAxisUnitLabel]}>kWh</Text>
                          <Text style={[styles.barYAxisText, TABULAR_NUMS]}>
                            {maxBarValue >= 100 ? Math.round(maxBarValue) : maxBarValue.toFixed(0)}
                          </Text>
                          <Text style={[styles.barYAxisText, TABULAR_NUMS]}>
                            {maxBarValue >= 100
                              ? Math.round(maxBarValue / 2)
                              : (maxBarValue / 2).toFixed(0)}
                          </Text>
                          <Text style={[styles.barYAxisText, TABULAR_NUMS]}>0</Text>
                        </View>

                        <View style={styles.barPlotArea}>
                          <View
                            pointerEvents="none"
                            style={[styles.barGridLayer, { bottom: axisBottomOffset }]}
                          >
                            <View style={styles.barGridLine} />
                            <View style={styles.barGridLine} />
                            <View style={[styles.barGridLine, styles.barGridBase]} />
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
                            onContentSizeChange={
                              mode === "month" ? scrollMonthToLatest : undefined
                            }
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={[
                              mode === "month" ? styles.barsScroll : styles.barsFit,
                              { height: barsContainerHeight },
                            ]}
                          >
                            {activeBars.map((b, idx) => {
                              const isSelected = selectedBarIdx === idx;
                              const isBest = periodStats.best?.key === b.key && b.value > 0;
                              const barWidth =
                                mode === "week" ? 16 : mode === "month" ? 14 : 11;
                              const showTopValue =
                                isSelected ||
                                isBest ||
                                b.isToday ||
                                (b.value > 0 &&
                                  mode === "year" &&
                                  (b.value >= maxBarValue * 0.15 ||
                                    idx === activeBars.length - 1)) ||
                                (b.value > 0 && mode === "month" && idx % 5 === 0) ||
                                mode === "week";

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
                                    isCombinedFleet && comparePlants
                                      ? data!.plants!.map((p) => p.stationId)
                                      : []
                                  }
                                  isDark={false}
                                  onTap={handleTapBar}
                                  onHoldDay={handleHoldBarDay}
                                />
                              );
                            })}
                          </ScrollView>
                        </View>
                      </View>
                    )}

                    {/* Clean Color Legend Row (Single Source of Guidance Above) */}
                    <View style={styles.barFooterRow}>
                      <View style={styles.barLegendGroup}>
                        {isCombinedFleet && comparePlants ? (
                          data!.plants!.map((pl, idx) => (
                            <View key={pl.stationId} style={styles.barLegendItem}>
                              <View
                                style={[
                                  styles.legendDot,
                                  {
                                    backgroundColor:
                                      PLANT_LINE_COLORS[idx % PLANT_LINE_COLORS.length],
                                  },
                                ]}
                              />
                              <Text style={styles.barLegendTextDark}>
                                {formatPlantDisplayName(pl.plantName)}
                              </Text>
                            </View>
                          ))
                        ) : (
                          <>
                            <View style={styles.barLegendItem}>
                              <View style={[styles.legendDot, { backgroundColor: "#10B981" }]} />
                              <Text style={styles.barLegendText}>{hc.legHigh}</Text>
                            </View>
                            <View style={styles.barLegendItem}>
                              <View style={[styles.legendDot, { backgroundColor: "#0EA5E9" }]} />
                              <Text style={styles.barLegendText}>{hc.legMid}</Text>
                            </View>
                            <View style={styles.barLegendItem}>
                              <View style={[styles.legendDot, { backgroundColor: "#F59E0B" }]} />
                              <Text style={styles.barLegendText}>{hc.legLow}</Text>
                            </View>
                            {(mode === "week" || mode === "month") &&
                            activeBars.some((b) => (b.bufferValue ?? 0) > 0.05) ? (
                              <View style={styles.barLegendItem}>
                                <View
                                  style={[styles.legendDot, { backgroundColor: "#EA580C" }]}
                                />
                                <Text style={[styles.barLegendText, { color: "#B45309" }]}>
                                  {hc.outageBufTag}
                                </Text>
                              </View>
                            ) : null}
                          </>
                        )}
                      </View>
                    </View>
                  </View>
                </AnimatedSubTabPane>
              </ShimmerHost>
            </View>

        {/* Locked Light Grouped Cards Sheet (#F4F6FA) */}
        <View style={styles.lowerSheetBody}>
          <ShimmerHost isDark={false} active={isHydrating && !loadError && isForeground}>
            {/* DAY SUMMARY: Unified 2x2 Apple Card */}
            <AnimatedSubTabPane visible={mode === "day"}>
              <View style={styles.sumGridCard}>
                <View style={styles.sumGridRow}>
                  <View style={styles.sumGridCell}>
                    <Text style={styles.sumLabel} numberOfLines={1}>
                      {hc.produced}
                    </Text>
                    {isHydrating ? (
                      <SkeletonBox width={74} height={24} borderRadius={6} />
                    ) : (
                      <>
                        <RollingNumber
                          prefix={
                            dayTruth.isFullEstimated && data.daySummary.actualKwh > 0.05 ? "~" : ""
                          }
                          value={data.daySummary.actualKwh.toFixed(1)}
                          suffix=" kWh"
                          style={styles.sumVal}
                          suffixStyle={styles.sumUnit}
                        />
                        {dayTruth.effectiveBufferKwh > 0.05 && dayTruth.effectiveCloudKwh > 0.05 ? (
                          <Text style={styles.sumSubTag} numberOfLines={1}>
                            <Text numeric>{dayTruth.effectiveCloudKwh.toFixed(1)}</Text>{" "}
                            {hc.realTag} +{" "}
                            <Text numeric>{dayTruth.effectiveBufferKwh.toFixed(1)}</Text>{" "}
                            {hc.bufShortTag}
                          </Text>
                        ) : dayTruth.isFullEstimated ||
                          (dayTruth.effectiveBufferKwh > 0.05 &&
                            dayTruth.effectiveCloudKwh <= 0.05) ? (
                          <Text style={styles.sumSubTag} numberOfLines={1}>
                            {hc.legOutageBuf}
                          </Text>
                        ) : dayTruth.isGridOff ? (
                          <Text style={[styles.sumSubTag, { color: "#DC2626" }]} numberOfLines={1}>
                            {lang === "hi" ? "ग्रिड बंद" : "Grid Off"}
                          </Text>
                        ) : data.daySummary.actualKwh > 0.05 ? (
                          <Text style={styles.sumSubTagReal} numberOfLines={1}>
                            {hc.realTag}
                          </Text>
                        ) : null}
                      </>
                    )}
                  </View>

                  <View style={styles.sumGridVDivider} />

                  <View style={styles.sumGridCell}>
                    <Text style={styles.sumLabel} numberOfLines={1}>
                      {hc.expected}
                    </Text>
                    {isHydrating ? (
                      <SkeletonBox width={74} height={24} borderRadius={6} />
                    ) : (
                      <>
                        <RollingNumber
                          value={data.daySummary.expectedKwh.toFixed(1)}
                          suffix=" kWh"
                          style={styles.sumVal}
                          suffixStyle={styles.sumUnit}
                        />
                        <Text style={styles.sumSubMuted} numberOfLines={1}>
                          {hc.legSky}
                        </Text>
                      </>
                    )}
                  </View>
                </View>

                <View style={styles.sumGridHDivider} />

                <View style={styles.sumGridRow}>
                  <View style={styles.sumGridCell}>
                    <Text style={styles.sumLabel} numberOfLines={1}>
                      {hc.highest}
                    </Text>
                    {isHydrating ? (
                      <SkeletonBox width={70} height={24} borderRadius={6} />
                    ) : (
                      <RollingNumber
                        prefix={
                          dayTruth.peakIsEstimated && dayTruth.effectivePeakKw > 0.01 ? "~" : ""
                        }
                        value={dayTruth.effectivePeakKw.toFixed(2)}
                        suffix=" kW"
                        style={styles.sumVal}
                        suffixStyle={styles.sumUnit}
                      />
                    )}
                  </View>

                  <View style={styles.sumGridVDivider} />

                  <View style={styles.sumGridCell}>
                    <Text style={styles.sumLabel} numberOfLines={1}>
                      {hc.dayScore}
                    </Text>
                    {isHydrating ? (
                      <SkeletonBox width={60} height={24} borderRadius={6} />
                    ) : (
                      <Text
                        numeric
                        style={[
                          styles.sumVal,
                          {
                            color:
                              data.daySummary.matchPct != null && data.daySummary.matchPct >= 85
                                ? "#059669"
                                : data.daySummary.matchPct != null && data.daySummary.matchPct < 60
                                ? "#D97706"
                                : "#0F172A",
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {data.daySummary.matchPct != null ? `${data.daySummary.matchPct}%` : "--"}
                      </Text>
                    )}
                  </View>
                </View>
              </View>
            </AnimatedSubTabPane>

            {/* PERIOD SUMMARY + FLEET COMPARE + OUTPUT VARIATION */}
            <AnimatedSubTabPane visible={mode !== "day"}>
              <View style={styles.sumGridCard}>
                <View style={styles.sumGridRow}>
                  <View style={styles.sumGridCell}>
                    <Text style={styles.sumLabel} numberOfLines={1}>
                      {hc.periodTotal}
                    </Text>
                    {isHydrating ? (
                      <SkeletonBox width={74} height={24} borderRadius={6} />
                    ) : (
                      <RollingNumber
                        value={formatCompactKwh(periodStats.totalKwh)}
                        suffix=" kWh"
                        style={styles.sumVal}
                        suffixStyle={styles.sumUnit}
                      />
                    )}
                  </View>

                  <View style={styles.sumGridVDivider} />

                  <View style={styles.sumGridCell}>
                    <Text style={styles.sumLabel} numberOfLines={1}>
                      {mode === "year" ? hc.monthlyAvg : hc.dailyAvg}
                    </Text>
                    {isHydrating ? (
                      <SkeletonBox width={68} height={24} borderRadius={6} />
                    ) : (
                      <RollingNumber
                        value={formatCompactKwh(periodStats.avgKwh)}
                        suffix=" kWh"
                        style={styles.sumVal}
                        suffixStyle={styles.sumUnit}
                      />
                    )}
                  </View>
                </View>

                <View style={styles.sumGridHDivider} />

                <View style={styles.sumGridRow}>
                  <View style={styles.sumGridCell}>
                    <Text style={styles.sumLabel} numberOfLines={1}>
                      {mode === "year" ? hc.bestMonth : hc.bestDay}
                    </Text>
                    {isHydrating ? (
                      <SkeletonBox width={72} height={24} borderRadius={6} />
                    ) : (
                      <>
                        <RollingNumber
                          value={periodStats.best ? formatCompactKwh(periodStats.best.value) : "0"}
                          suffix=" kWh"
                          style={styles.sumVal}
                          suffixStyle={styles.sumUnit}
                        />
                        {periodStats.best ? (
                          <Text style={styles.bestLabelText} numberOfLines={1}>
                            {periodStats.best.subLabel}
                          </Text>
                        ) : null}
                      </>
                    )}
                  </View>

                  <View style={styles.sumGridVDivider} />

                  <View style={styles.sumGridCell}>
                    <Text style={styles.sumLabel} numberOfLines={1}>
                      {hc.targetMet}
                    </Text>
                    {isHydrating ? (
                      <SkeletonBox width={58} height={24} borderRadius={6} />
                    ) : (
                      <>
                        <Text
                          numeric
                          style={[styles.sumVal, { color: "#059669" }]}
                          numberOfLines={1}
                        >
                          {attribution?.capturePct != null ? `${attribution.capturePct}%` : "--"}
                        </Text>
                        <Text style={styles.sumSubMuted} numberOfLines={1}>
                          <Text numeric>{attribution?.daysCount ?? 0}</Text> {hc.auditedShort}
                        </Text>
                      </>
                    )}
                  </View>
                </View>
              </View>

              {comparePlants && data?.compareSummary && data.compareSummary.length >= 2 ? (
                <View style={styles.attributionBlock}>
                  <View style={styles.attribHeader}>
                    <Text style={styles.sectionTitle}>{hc.compareSummaryTitle}</Text>
                  </View>
                  <View style={styles.compareCard}>
                    <View style={styles.compareBarTrack}>
                      {data.compareSummary.slice(0, 2).map((row, idx) => (
                        <View
                          key={row.stationId}
                          style={{
                            height: "100%",
                            width: `${Math.max(8, row.sharePct)}%`,
                            borderRadius: 99,
                            backgroundColor:
                              PLANT_LINE_COLORS[idx % PLANT_LINE_COLORS.length],
                          }}
                        />
                      ))}
                    </View>
                    {data.compareSummary.slice(0, 2).map((row, idx) => {
                      const accentCol = PLANT_LINE_COLORS[idx % PLANT_LINE_COLORS.length];
                      return (
                        <View
                          key={row.stationId}
                          style={[
                            styles.compareRowItem,
                            idx === 0 && styles.attribRowItem,
                          ]}
                        >
                          <View style={[styles.compareLeftStripe, { backgroundColor: accentCol }]} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.attribTitle} numberOfLines={1}>
                              {formatPlantDisplayName(row.plantName)}
                            </Text>
                            <Text style={styles.attribSub} numberOfLines={1}>
                              <Text numeric>{row.specificYield.toFixed(2)}</Text> kWh/kWp ·{" "}
                              <Text numeric>{row.sharePct}%</Text> {hc.fleetShareWord}
                            </Text>
                          </View>
                          <Text numeric style={styles.compareStackKwh}>
                            {row.totalKwh.toFixed(1)}{" "}
                            <Text style={styles.sumUnit}>kWh</Text>
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              <View style={styles.attributionBlock}>
                <View style={styles.attribHeader}>
                  <Text style={styles.sectionTitle}>{hc.whyTitle}</Text>
                  {attribution?.capturePct != null ? (
                    <Text style={styles.captureBadgeText}>
                      <Text numeric>{attribution.capturePct}%</Text> {hc.targetMet}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.attribRowsCard}>
                  {(() => {
                    const wLoss = Math.max(0, attribution?.weatherLossKwh ?? 0);
                    const dLoss = Math.max(0, attribution?.dustFogLossKwh ?? 0);
                    const oLoss = Math.max(0, attribution?.outageLossKwh ?? 0);
                    const maxLoss = Math.max(1, wLoss, dLoss, oLoss);
                    const totalDays = Math.max(1, attribution?.daysCount ?? 1);
                    const optDays = attribution?.optimalDays ?? 0;
                    return (
                      <>
                        <View style={styles.attribRowItem}>
                          <View style={styles.attribRowTop}>
                            <View style={styles.attribLabelWrap}>
                              <View style={[styles.legendDot, { backgroundColor: "#0284C7" }]} />
                              <Text style={styles.attribTitle} numberOfLines={1}>
                                {hc.cloudsRain}
                              </Text>
                              <Text style={styles.attribMetaInline}>
                                · <Text numeric>{attribution?.cloudRainDays ?? 0}</Text>{" "}
                                {hc.cloudyDaysShort}
                              </Text>
                            </View>
                            {isHydrating ? (
                              <SkeletonBox width={54} height={17} borderRadius={5} />
                            ) : (
                              <Text numeric style={styles.attribRowVal}>
                                -{wLoss.toFixed(1)} kWh
                              </Text>
                            )}
                          </View>
                          <View style={styles.attribBarTrack}>
                            <View
                              style={[
                                styles.attribBarFill,
                                {
                                  width: `${Math.min(100, (wLoss / maxLoss) * 100)}%`,
                                  backgroundColor: "#0284C7",
                                },
                              ]}
                            />
                          </View>
                        </View>

                        <View style={styles.attribRowItem}>
                          <View style={styles.attribRowTop}>
                            <View style={styles.attribLabelWrap}>
                              <View style={[styles.legendDot, { backgroundColor: "#D97706" }]} />
                              <Text style={styles.attribTitle} numberOfLines={1}>
                                {hc.dustHaze}
                              </Text>
                              <Text style={styles.attribMetaInline}>
                                · <Text numeric>{attribution?.fogHazeDays ?? 0}</Text>{" "}
                                {hc.hazyDaysShort}
                              </Text>
                            </View>
                            {isHydrating ? (
                              <SkeletonBox width={54} height={17} borderRadius={5} />
                            ) : (
                              <Text numeric style={styles.attribRowVal}>
                                -{dLoss.toFixed(1)} kWh
                              </Text>
                            )}
                          </View>
                          <View style={styles.attribBarTrack}>
                            <View
                              style={[
                                styles.attribBarFill,
                                {
                                  width: `${Math.min(100, (dLoss / maxLoss) * 100)}%`,
                                  backgroundColor: "#D97706",
                                },
                              ]}
                            />
                          </View>
                        </View>

                        <View style={styles.attribRowItemLast}>
                          <View style={styles.attribRowTop}>
                            <View style={styles.attribLabelWrap}>
                              <View
                                style={[
                                  styles.legendDot,
                                  {
                                    backgroundColor: oLoss > 0.3 ? "#DC2626" : "#059669",
                                  },
                                ]}
                              />
                              <Text style={styles.attribTitle} numberOfLines={1}>
                                {oLoss > 0.3 ? hc.powerOffGap : hc.goodDays}
                              </Text>
                              <Text style={styles.attribMetaInline}>
                                · <Text numeric>{attribution?.daysCount ?? 0}</Text>{" "}
                                {hc.auditedShort}
                              </Text>
                            </View>
                            {isHydrating ? (
                              <SkeletonBox width={54} height={17} borderRadius={5} />
                            ) : oLoss > 0.3 ? (
                              <Text
                                numeric
                                style={[styles.attribRowVal, { color: "#DC2626" }]}
                              >
                                -{oLoss.toFixed(1)} kWh
                              </Text>
                            ) : (
                              <Text style={[styles.attribRowVal, { color: "#059669" }]}>
                                <Text numeric>{optDays}</Text> {hc.daysUnit}
                              </Text>
                            )}
                          </View>
                          <View style={styles.attribBarTrack}>
                            <View
                              style={[
                                styles.attribBarFill,
                                {
                                  width: `${
                                    oLoss > 0.3
                                      ? Math.min(100, (oLoss / maxLoss) * 100)
                                      : Math.min(100, (optDays / totalDays) * 100)
                                  }%`,
                                  backgroundColor: oLoss > 0.3 ? "#DC2626" : "#059669",
                                },
                              ]}
                            />
                          </View>
                        </View>
                      </>
                    );
                  })()}
                </View>
              </View>
            </AnimatedSubTabPane>
          </ShimmerHost>
        </View>
      </Animated.ScrollView>

      {/* Bottom Dock Fade Scrim So Cards Dissolve Smoothly Behind Floating Pill Bar */}
      <LinearGradient
        colors={["rgba(244, 246, 250, 0)", "#F4F6FA"]}
        locations={[0, 0.72]}
        pointerEvents="none"
        style={styles.bottomFadeScrim}
      />
    </View>
  );
  }
);

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
    backgroundColor: "#F4F6FA",
  },
  pinnedHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
    paddingHorizontal: 18,
    paddingBottom: 8,
  },
  headerMistWrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: UX_SPACE.headerRowHeight,
    gap: 8,
  },
  plantPillWrap: {
    flex: 1,
    minWidth: 0,
  },
  plantLightPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    height: 36,
    maxWidth: "100%",
    paddingLeft: 12,
    paddingRight: 11,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    gap: 6,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1,
  },
  liveDot: {
    width: 7.5,
    height: 7.5,
    borderRadius: 4,
  },
  plantPillText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.15,
    flexShrink: 1,
    includeFontPadding: false,
    textAlignVertical: "center",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexShrink: 0,
  },
  pdfHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1,
  },
  pdfHeaderText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
    color: "#0F172A",
    includeFontPadding: false,
  },
  scroll: {
    flex: 1,
    backgroundColor: "#F4F6FA",
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 124,
  },
  topControlsSection: {
    paddingHorizontal: 18,
    marginBottom: 12,
  },
  heroTitleBlock: {
    marginBottom: 12,
    gap: 2,
  },
  title: {
    fontSize: 28,
    lineHeight: 33,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.65,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "400",
    color: "#64748B",
  },
  segWrap: {
    marginBottom: 10,
  },
  dateStepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stepLightBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  dateCenterPill: {
    flex: 1,
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  dateTitle: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.1,
    includeFontPadding: false,
  },
  todayJumpChip: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    backgroundColor: "#2563EB",
  },
  todayJumpText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#FFFFFF",
    includeFontPadding: false,
  },
  cardsColumn: {
    paddingHorizontal: 18,
  },
  lowerSheetBody: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  chartSurface: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    paddingTop: 15,
    paddingBottom: 13,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.025,
    shadowRadius: 8,
    elevation: 1,
  },
  chartSkeletonWrap: {
    paddingHorizontal: 16,
    paddingVertical: 14,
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
    paddingHorizontal: 16,
    marginBottom: 4,
    height: 64,
    justifyContent: "center",
  },
  scrubTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    height: 24,
  },
  scrubTimeWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  scrubTime: {
    fontSize: 12,
    fontWeight: "500",
    color: "#64748B",
  },
  scrubModeSelected: {
    color: "#2563EB",
    fontWeight: "600",
  },
  scrubResetPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "#EFF6FF",
  },
  scrubResetText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#1E40AF",
    includeFontPadding: false,
  },
  scoreRightBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 999,
    borderWidth: 0,
    flexShrink: 0,
  },
  matchLabel: {
    fontSize: 11,
    fontWeight: "500",
    letterSpacing: 0.1,
    includeFontPadding: false,
  },
  matchPct: {
    fontSize: 12.5,
    fontWeight: "600",
    includeFontPadding: false,
  },
  scrubValuesRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 6,
    height: 30,
  },
  scrubMainLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexShrink: 0,
  },
  scrubActual: {
    fontSize: 23,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.45,
    flexShrink: 0,
  },
  scrubUnitInline: {
    fontSize: 12.5,
    fontWeight: "400",
    color: "#64748B",
  },
  expectedChip: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 8,
    backgroundColor: "#FFFBEB",
    flexShrink: 1,
  },
  expectedChipText: {
    fontSize: 11.5,
    fontWeight: "500",
    color: "#B45309",
    includeFontPadding: false,
  },
  expectedChipVal: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#92400E",
  },
  sourceBadgeReal: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 7,
    backgroundColor: "#ECFDF5",
  },
  sourceBadgeEst: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 7,
    backgroundColor: "#FFFBEB",
  },
  sourceBadgeText: {
    fontSize: 11,
    fontWeight: "600",
    includeFontPadding: false,
  },
  outageBannerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 14,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: "#FFFBEB",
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
    backgroundColor: "#D97706",
  },
  outageBannerTitle: {
    fontSize: 11.5,
    fontWeight: "500",
    color: "#92400E",
    flexShrink: 1,
  },
  outageBannerMeta: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#B45309",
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
    borderTopColor: "rgba(15, 23, 42, 0.08)",
  },
  overlayToggles: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 6,
    rowGap: 6,
    paddingVertical: 2,
  },
  togglePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8.5,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.10)",
    backgroundColor: "#F8FAFC",
  },
  chipLineSolid: {
    width: 9,
    height: 2.5,
    borderRadius: 2,
  },
  chipLineDash: {
    width: 9,
    height: 0,
    borderTopWidth: 2,
    borderStyle: "dashed",
  },
  togglePillEmerald: {
    borderColor: "#059669",
    backgroundColor: "#ECFDF5",
  },
  togglePillAmber: {
    borderColor: "#D97706",
    backgroundColor: "#FFFBEB",
  },
  togglePillIndigo: {
    borderColor: "#4F46E5",
    backgroundColor: "#EEF2FF",
  },
  togglePillSlate: {
    borderColor: "#334155",
    backgroundColor: "#F1F5F9",
  },
  togglePillCobalt: {
    borderColor: "#2563EB",
    backgroundColor: "#EFF6FF",
  },
  togglePillText: {
    fontSize: 11.5,
    fontWeight: "500",
    color: "#64748B",
    includeFontPadding: false,
  },
  bufferInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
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
  bufferInlineText: {
    fontSize: 11.5,
    fontWeight: "500",
    color: "#B45309",
  },
  noDcHintText: {
    fontSize: 11.5,
    fontWeight: "400",
    color: "#64748B",
  },
  sumGridCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.025,
    shadowRadius: 8,
    elevation: 1,
  },
  sumGridRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  sumGridCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 14,
    paddingVertical: 15,
    minHeight: 82,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  sumGridVDivider: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
    marginVertical: 10,
  },
  sumGridHDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
    marginHorizontal: 14,
  },
  sumLabel: {
    fontSize: 12,
    fontWeight: "400",
    color: "#64748B",
    textAlign: "center",
    includeFontPadding: false,
  },
  sumVal: {
    fontSize: 18,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.35,
    textAlign: "center",
  },
  sumUnit: {
    fontSize: 11.5,
    fontWeight: "400",
    color: "#64748B",
  },
  sumSubTag: {
    fontSize: 11.5,
    fontWeight: "500",
    color: "#B45309",
    marginTop: 1,
    textAlign: "center",
  },
  sumSubTagReal: {
    fontSize: 11.5,
    fontWeight: "500",
    color: "#059669",
    marginTop: 1,
    textAlign: "center",
  },
  sumSubMuted: {
    fontSize: 11.5,
    fontWeight: "400",
    color: "#64748B",
    marginTop: 1,
    textAlign: "center",
  },
  bestLabelText: {
    marginTop: 1,
    fontSize: 11,
    fontWeight: "500",
    color: "#059669",
    textAlign: "center",
  },
  barHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginBottom: 8,
    gap: 8,
  },
  barHeaderLeft: {
    flex: 1,
    minWidth: 0,
  },
  barHeaderTitle: {
    fontSize: 15.5,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.2,
  },
  barHeaderSub: {
    fontSize: 12,
    fontWeight: "500",
    color: "#059669",
    marginTop: 2,
  },
  barInspectorStrip: {
    marginHorizontal: 14,
    marginBottom: 8,
    minHeight: 36,
    borderRadius: 10,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 11,
    justifyContent: "center",
  },
  barInspectorStripActive: {
    backgroundColor: "#EFF6FF",
  },
  barInspectTouchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 7,
  },
  barInspectMainBtn: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  barInspectText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#1E40AF",
  },
  barCurveJumpBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#2563EB",
    flexShrink: 0,
  },
  barCurveJumpText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#FFFFFF",
    includeFontPadding: false,
  },
  barInspectCloseBtn: {
    paddingLeft: 2,
    paddingVertical: 2,
    flexShrink: 0,
  },
  barInspectIdleText: {
    fontSize: 11.5,
    fontWeight: "500",
    color: "#64748B",
    textAlign: "center",
  },
  scrubFloatPill: {
    position: "absolute",
    paddingHorizontal: 9,
    paddingVertical: 5.5,
    borderRadius: 11,
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderWidth: 1,
    borderColor: "rgba(37, 99, 235, 0.18)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 4,
    alignItems: "center",
  },
  scrubFloatTime: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748B",
  },
  scrubFloatVals: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0F172A",
    marginTop: 1,
  },
  scrubFloatExtra: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
    marginTop: 1,
  },
  barStageRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingLeft: 12,
    paddingRight: 10,
    paddingTop: 22,
  },
  barYAxis: {
    width: 34,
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
  barYAxisUnitLabel: {
    position: "absolute",
    top: -19,
    right: 6,
    fontSize: 9.5,
    fontWeight: "700",
    color: "#64748B",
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
    backgroundColor: "rgba(37, 99, 235, 0.04)",
  },
  barColSelected: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "rgba(37, 99, 235, 0.28)",
  },
  barTopSlot: {
    height: 16,
    justifyContent: "flex-end",
    alignItems: "center",
    marginBottom: 4,
  },
  barTopVal: {
    fontSize: 10,
    fontWeight: "700",
    color: "#334155",
  },
  barTopValBest: {
    color: "#059669",
    fontWeight: "800",
  },
  barTopValSelected: {
    color: "#1E40AF",
    fontWeight: "800",
  },
  barTrack: {
    height: 124,
    backgroundColor: "#F1F5F9",
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  barLabel: {
    fontSize: 10.5,
    fontWeight: "600",
    color: "#64748B",
    marginTop: 6,
  },
  barSubDate: {
    fontSize: 10,
    fontWeight: "600",
    color: "#94A3B8",
    marginTop: 1,
  },
  barLabelActive: {
    color: "#0F172A",
    fontWeight: "700",
  },
  barFooterRow: {
    marginTop: 10,
    paddingTop: 10,
    paddingHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.08)",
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
    gap: 11,
  },
  barLegendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  barLegendText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
  },
  barLegendTextDark: {
    fontSize: 11,
    fontWeight: "600",
    color: "#0F172A",
  },
  attributionBlock: {
    paddingTop: 16,
  },
  attribHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748B",
    letterSpacing: -0.1,
  },
  captureBadgeText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#059669",
  },
  compareCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 4,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.025,
    shadowRadius: 8,
    elevation: 1,
  },
  compareBarTrack: {
    height: 8,
    borderRadius: 99,
    backgroundColor: "#F1F5F9",
    flexDirection: "row",
    overflow: "hidden",
    gap: 2,
    padding: 1.5,
    marginBottom: 4,
  },
  compareRowItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    gap: 12,
  },
  compareLeftStripe: {
    width: 4,
    height: 28,
    borderRadius: 99,
  },
  compareStackKwh: {
    fontSize: 16,
    fontWeight: "600",
    color: "#0F172A",
    flexShrink: 0,
  },
  attribRowsCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 4,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.025,
    shadowRadius: 8,
    elevation: 1,
  },
  attribRowItem: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(15, 23, 42, 0.08)",
  },
  attribRowItemLast: {
    paddingVertical: 12,
  },
  attribRowTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 8,
  },
  attribLabelWrap: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    minWidth: 0,
    gap: 7,
  },
  attribTitle: {
    fontSize: 14,
    fontWeight: "500",
    color: "#0F172A",
  },
  attribMetaInline: {
    fontSize: 12,
    fontWeight: "400",
    color: "#64748B",
    flexShrink: 0,
  },
  attribRowVal: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
    flexShrink: 0,
  },
  attribSub: {
    fontSize: 12,
    fontWeight: "400",
    color: "#64748B",
    marginTop: 2,
  },
  attribBarTrack: {
    height: 6,
    borderRadius: 99,
    backgroundColor: "#F1F5F9",
    overflow: "hidden",
  },
  attribBarFill: {
    height: "100%",
    borderRadius: 99,
  },
  bottomFadeScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 92,
    zIndex: 15,
  },
});
