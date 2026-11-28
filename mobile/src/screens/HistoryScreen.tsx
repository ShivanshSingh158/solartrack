import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
  useWindowDimensions,
  PanResponder,
  Animated,
  Easing,
} from "react-native";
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
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { solarClient, HistoryCurvePoint, HistoryPayload } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import { useSolarApp } from "../context/SolarAppContext";
import { useIsTabActive } from "../context/TabActiveContext";
import {
  AnimatedSubTabPane,
  AppleSegmentedControl,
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
const HI_MONTH_SHORT = ["जन", "फर", "मार्च", "अप्रै", "मई", "जून", "जुला", "अग", "सित", "अक्टू", "नव", "दिस"];
const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HI_WEEKDAYS = ["रवि", "सोम", "मंगल", "बुध", "गुरु", "शुक्र", "शनि"];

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

interface CurveGeometry {
  coords: CurveCoordPoint[];
  actualSegments: Array<{ linePath: string; areaPath: string }>;
  dcLinePath: string;
  dcLossBandPaths: string[];
  prevDayLinePath: string;
  expectedLinePath: string;
  expectedAreaPath: string;
  expectedElapsedLinePath: string;
  expectedRemainingLinePath: string;
  yTicks: Array<{ kw: number; y: number }>;
  noonX: number | null;
  gapRects: Array<{ x: number; w: number }>;
  lastActualIdx: number;
  sunInfo: SunBeaconInfo | null;
  plantLines: Array<{ stationId: string; plantName: string; color: string; path: string }>;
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
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const spinAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active) return;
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
  }, [active, pulseAnim, spinAnim]);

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

        {geometry.yTicks.map((tick, tIdx) => (
          <React.Fragment key={`y_${tIdx}`}>
            <Line
              x1={padLeft}
              y1={tick.y}
              x2={chartW - padRight}
              y2={tick.y}
              stroke={tick.kw === 0 ? "rgba(15,23,42,0.12)" : "rgba(15,23,42,0.06)"}
              strokeWidth={tick.kw === 0 ? 1 : 1}
              strokeDasharray={tick.kw === 0 ? undefined : "4,4"}
            />
            <SvgText
              x={padLeft - 6}
              y={tick.y + 3.5}
              textAnchor="end"
              fill="#94A3B8"
              fontSize={9.5}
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
            stroke="rgba(15,23,42,0.05)"
            strokeWidth={1}
            strokeDasharray="3,4"
          />
        ) : null}

        {geometry.gapRects.map((gr, i) => (
          <Rect
            key={`gap_${i}`}
            x={gr.x}
            y={padTop}
            width={gr.w}
            height={plotH}
            fill="rgba(245, 158, 11, 0.08)"
          />
        ))}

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
        {activePoint.actY != null && (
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
        )}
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
  ymd?: string;
  isToday: boolean;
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
          highlightCol && styles.barColHighlight,
          isSelected && styles.barColSelected,
        ]}
      >
        <Animated.View style={{ alignItems: "center", width: "100%", transform: [{ scale: combinedScale }] }}>
          <View style={styles.barTopSlot}>
            {showTopValue ? (
              <Text
                style={[
                  styles.barTopVal,
                  TABULAR_NUMS,
                  isBest && styles.barTopValBest,
                  isSelected && styles.barTopValSelected,
                ]}
                numberOfLines={1}
              >
                {formatCompactKwh(item.value)}
              </Text>
            ) : null}
          </View>

          <View
            style={[
              styles.barTrack,
              {
                width: barWidth,
                borderRadius: 999,
              },
            ]}
          >
            <Animated.View
              style={{
                width: barWidth,
                height: targetH,
                borderRadius: 999,
                overflow: "hidden",
                transform: [{ translateY: barShiftY }, { scaleY: growAnim }],
              }}
            >
              <LinearGradient
                colors={gradColors}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={{ width: "100%", height: "100%", borderRadius: 999 }}
              />
            </Animated.View>
          </View>

          <Text
            style={[
              styles.barLabel,
              TABULAR_NUMS,
              (isSelected || item.isToday) && styles.barLabelActive,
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
                (isSelected || item.isToday) && styles.barLabelActive,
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

export const HistoryScreen: React.FC = React.memo(() => {
  const { user, activeContext, atmosphereMode, overview, dataVersion, isForeground, registerBackInterceptor } =
    useSolarApp();
  const isTabActive = useIsTabActive();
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

  const todayParts = useMemo(() => getTodayIstParts(), []);
  const todayYmd = todayParts.ymd;
  const currentYm = todayYmd.slice(0, 7);
  const currentYear = parseInt(todayYmd.slice(0, 4), 10) || 2026;

  const [mode, setMode] = useState<HistoryMode>("day");
  const [selectedDate, setSelectedDate] = useState<string>(todayYmd);
  const [selectedWeekEnd, setSelectedWeekEnd] = useState<string>(todayYmd);
  const [selectedYm, setSelectedYm] = useState<string>(currentYm);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);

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
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<boolean>(false);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [comparePlants, setComparePlants] = useState<boolean>(false);
  const [showDcOverlay, setShowDcOverlay] = useState<boolean>(false);
  const [showPrevDayOverlay, setShowPrevDayOverlay] = useState<boolean>(false);
  const [selectedBarIdx, setSelectedBarIdx] = useState<number | null>(null);

  const requestSeqRef = useRef<number>(0);
  const prevTabActiveRef = useRef<boolean>(isTabActive);
  const hasOverview = Boolean(overview);
  const monthScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const didAutoScrollMonthRef = useRef<string>("");
  const [nowMinuteOfDay, setNowMinuteOfDay] = useState<number>(() => todayParts.minuteOfDay);

  useEffect(() => {
    if (!isTabActive) return;
    setNowMinuteOfDay(getTodayIstParts().minuteOfDay);
    const id = setInterval(() => {
      setNowMinuteOfDay(getTodayIstParts().minuteOfDay);
    }, 30000);
    return () => clearInterval(id);
  }, [isTabActive]);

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
      setScrubIdx(null);
      setSelectedBarIdx(null);
      if (nextMode === "month") didAutoScrollMonthRef.current = "";
      hydrateInstant(activeContext, nextMode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
      setMode(nextMode);
    },
    [activeContext, selectedDate, selectedWeekEnd, selectedYm, selectedYear, hydrateInstant]
  );

  const handleSelectDate = useCallback(
    (nextDate: string) => {
      setScrubIdx(null);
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
        setData(fresh);
      } else if (!hasLocal && !dataRef.current) {
        setLoadError(true);
      }
    },
    [activeContext, getHistoryCacheKey]
  );

  useEffect(() => {
    setScrubIdx(null);
    setSelectedBarIdx(null);
    hydrateInstant(activeContext, mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
    if (hasOverview || isTabActive) {
      loadHistory(mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
    }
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
    hydrateInstant,
    loadHistory,
  ]);

  useEffect(() => {
    const justFocused = isTabActive && !prevTabActiveRef.current;
    prevTabActiveRef.current = isTabActive;
    if (justFocused && (!dataRef.current || loadError)) {
      loadHistory(mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
    }
  }, [isTabActive, loadError, mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear, loadHistory]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadHistory(mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
    setRefreshing(false);
  }, [mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear, loadHistory]);

  // 5-minute plot dimensions
  const chartW = Math.max(280, screenWidth - 38);
  const chartH = 212;
  const padLeft = 36;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 30;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;
  const baselineY = padTop + plotH;

  const isDaytimeToday =
    selectedDate === todayYmd && !(overview?.systemStatus?.isNight ?? false);

  const curveGeometry = useMemo<CurveGeometry>(() => {
    const pts = data?.hourlyCurve || [];
    if (pts.length === 0) {
      return {
        coords: [],
        actualSegments: [],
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

      // Snap sun onto live AC dot if generating right now; otherwise ride Expected curve seamlessly
      let livePoint: CurveCoordPoint | null = null;
      for (let i = coords.length - 1; i >= 0; i--) {
        if (coords[i].actY != null && Math.abs(coords[i].minute - nowMinuteOfDay) <= 20) {
          livePoint = coords[i];
          break;
        }
      }
      const isLiveConfirmed = Boolean(livePoint && livePoint.actualKw != null && livePoint.actualKw > 0.02);
      const sunY = isLiveConfirmed && livePoint?.actY != null ? livePoint.actY : sunExpY;
      const kwNum = isLiveConfirmed ? livePoint!.actualKw! : interpExpKw;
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

    const gapRects = (data?.daySummary?.dayGaps || []).map((g) => {
      const gx1 = minToX(g.startMin);
      const gx2 = minToX(g.endMin);
      return { x: gx1, w: Math.max(3, gx2 - gx1) };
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
  }, [data, plotW, plotH, baselineY, showDcOverlay, showPrevDayOverlay, isDaytimeToday, nowMinuteOfDay]);

  const coordsLengthRef = useRef(0);
  coordsLengthRef.current = curveGeometry.coords.length;
  const lastScrubIdxRef = useRef<number | null>(null);
  const lastHapticIdxRef = useRef<number>(-1);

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
          lastScrubIdxRef.current = idx;
          setScrubIdx(idx);
          lastHapticIdxRef.current = idx;
          triggerHaptic("light");
        },
        onPanResponderMove: (evt) => {
          const len = coordsLengthRef.current;
          if (len <= 1) return;
          const x = evt.nativeEvent.locationX - padLeft;
          const idx = Math.max(0, Math.min(len - 1, Math.round((x / plotW) * (len - 1))));
          if (lastScrubIdxRef.current !== idx) {
            lastScrubIdxRef.current = idx;
            setScrubIdx(idx);
          }
          if (Math.abs(idx - lastHapticIdxRef.current) >= 8) {
            lastHapticIdxRef.current = idx;
            triggerHaptic("light");
          }
        },
        onPanResponderRelease: () => {},
      }),
    [plotW]
  );

  const activePoint = useMemo(() => {
    if (curveGeometry.coords.length === 0) return null;
    if (scrubIdx != null && curveGeometry.coords[scrubIdx]) {
      return curveGeometry.coords[scrubIdx];
    }
    if (curveGeometry.lastActualIdx >= 0 && curveGeometry.coords[curveGeometry.lastActualIdx]) {
      const lastPt = curveGeometry.coords[curveGeometry.lastActualIdx];
      // If inverter stopped hours earlier during Today daylight, show current IST time instead of stale point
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
    return curveGeometry.coords[Math.floor(curveGeometry.coords.length / 2)];
  }, [curveGeometry, scrubIdx]);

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
          ymd: d.ymd,
          isToday: d.ymd === todayYmd,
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
        value: d.kwh,
        ymd: d.ymd,
        isToday: d.ymd === todayYmd,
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

  useEffect(() => {
    if (!isTabActive || (scrubIdx === null && selectedBarIdx === null)) return;
    return registerBackInterceptor(() => {
      configureNextEase("snappy");
      lastScrubIdxRef.current = null;
      setScrubIdx(null);
      setSelectedBarIdx(null);
      return true;
    });
  }, [isTabActive, scrubIdx, selectedBarIdx, registerBackInterceptor]);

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
  const isScrubbing = scrubIdx != null;
  const hasTwoLineBarLabels = mode === "week";
  const axisBottomOffset = hasTwoLineBarLabels ? 36 : 23;
  const barsContainerHeight = hasTwoLineBarLabels ? 186 : 173;
  const sunriseAxis = `${hc.sunriseFallback} · ${data?.daySummary.sunriseLabel || "6:35 AM"}`;
  const sunsetAxis = `${hc.sunsetFallback} · ${data?.daySummary.sunsetLabel || "5:15 PM"}`;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top + 8, 20) }]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.accentColor} />
      }
      showsVerticalScrollIndicator={false}
    >
      {/* Clean Aligned Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <Text style={[styles.title, { color: palette.textPrimary }]} numberOfLines={1}>
            {hc.title}
          </Text>
          <Text style={[styles.subtitle, { color: palette.textMuted }]} numberOfLines={1}>
            {overview?.meta.plantName || user.plantName || "Solar"} · {hc.subtitle}
          </Text>
        </View>
        <LanguageSwitchPill compact />
      </View>

      <View style={styles.segWrap}>
        <AppleSegmentedControl
          options={modes}
          selectedId={mode}
          onSelect={handleSelectMode}
          isDark={false}
        />
      </View>

      <ShimmerHost isDark={false} active={isHydrating && !loadError && isTabActive && isForeground}>
          {/* TAB 1: DAY 5-MINUTE TELEMETRY */}
          <AnimatedSubTabPane visible={mode === "day"}>
            <View style={styles.dateStepper}>
              <SpringPressable
                onPress={() => handleSelectDate(shiftYmdStr(selectedDate, -1))}
                style={styles.stepBtn}
              >
                <ChevronLeft size={17} color="#0F172A" />
              </SpringPressable>
              <Text style={[styles.dateTitle, TABULAR_NUMS]}>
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
                style={[styles.stepBtn, selectedDate >= todayYmd && { opacity: 0.28 }]}
              >
                <ChevronRight size={17} color="#0F172A" />
              </SpringPressable>
            </View>

            <View style={styles.chartSurface}>
              {/* Aligned Scrubbing Telemetry Header */}
              <View style={styles.scrubRow}>
                <Pressable
                  onPress={() => {
                    if (scrubIdx != null) {
                      triggerHaptic("light");
                      lastScrubIdxRef.current = null;
                      setScrubIdx(null);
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
                        <Text style={[styles.scrubActual, TABULAR_NUMS]}>
                          {activePoint?.actualKw != null ? activePoint.actualKw.toFixed(2) : "--"}{" "}
                          <Text style={styles.scrubUnitInline}>kW</Text>
                        </Text>
                      ) : (
                        <RollingNumber
                          value={activePoint?.actualKw != null ? activePoint.actualKw.toFixed(2) : "--"}
                          suffix=" kW"
                          style={styles.scrubActual}
                          suffixStyle={styles.scrubUnitInline}
                        />
                      )}

                      <View style={styles.expectedChip}>
                        <Text style={[styles.expectedChipText, TABULAR_NUMS]}>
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
                          {copy.common.yesterday} {activePoint.prevDayKw.toFixed(2)}
                        </Text>
                      ) : null}
                    </View>
                  )}
                </Pressable>

                {isHydrating ? (
                  <SkeletonBox width={54} height={30} borderRadius={8} />
                ) : data.daySummary.matchPct != null ? (
                  <View style={styles.scoreRightBox}>
                    <Text style={styles.matchLabel}>{hc.dayScore}</Text>
                    <RollingNumber
                      value={data.daySummary.matchPct}
                      suffix="%"
                      style={[
                        styles.matchPct,
                        {
                          color:
                            data.daySummary.matchPct >= 90
                              ? "#059669"
                              : data.daySummary.matchPct >= 70
                              ? "#0284C7"
                              : "#D97706",
                        },
                      ]}
                      suffixStyle={[
                        styles.matchPct,
                        {
                          color:
                            data.daySummary.matchPct >= 90
                              ? "#059669"
                              : data.daySummary.matchPct >= 70
                              ? "#0284C7"
                              : "#D97706",
                        },
                      ]}
                    />
                  </View>
                ) : null}
              </View>

              {/* Two-Layer Memoized Chart (static spline + lightweight crosshair overlay) */}
              {isHydrating ? (
                loadError ? (
                  <View style={styles.retryBox}>
                    <Text style={styles.retryHintText}>{copy.common.loadFailedHint}</Text>
                    <SpringPressable
                      onPress={() => {
                        triggerHaptic("light");
                        loadHistory(mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
                      }}
                      style={[styles.retryPillBtn, { backgroundColor: palette.accentColor }]}
                    >
                      <Text style={styles.retryPillText}>{copy.common.tapToRetry}</Text>
                    </SpringPressable>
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
                    positiveColor="#059669"
                    solarGoldColor="#F59E0B"
                  />
                  {curveGeometry.sunInfo ? (
                    <LiveSunBeacon
                      sun={curveGeometry.sunInfo}
                      dimmed={isScrubbing}
                      active={isTabActive && !isScrubbing && isForeground}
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
                  {isScrubbing && activePoint ? (() => {
                    const pillW = 148;
                    const pillLeft = Math.max(6, Math.min(chartW - pillW - 6, activePoint.x - pillW / 2));
                    const anchorY = activePoint.actY ?? activePoint.expY;
                    const pillTop = Math.max(4, Math.min(baselineY - 48, anchorY - 48));
                    return (
                      <View
                        pointerEvents="none"
                        style={[
                          styles.scrubFloatPill,
                          { width: pillW, left: pillLeft, top: pillTop },
                        ]}
                      >
                        <Text style={[styles.scrubFloatTime, TABULAR_NUMS]} numberOfLines={1}>
                          {formatClock12h(activePoint.time)}
                        </Text>
                        <Text style={[styles.scrubFloatVals, TABULAR_NUMS]} numberOfLines={1}>
                          <Text style={{ color: "#059669" }}>
                            {activePoint.actualKw != null ? `${activePoint.actualKw.toFixed(2)} kW` : "--"}
                          </Text>
                          {" · "}
                          <Text style={{ color: "#D97706" }}>
                            ~{activePoint.expectedKw.toFixed(2)}
                          </Text>
                        </Text>
                      </View>
                    );
                  })() : null}
                </View>
              )}

              {/* Bottom Controls Row: Minimalist Legend + Clean Aligned Toggles */}
              <View style={styles.legendRow}>
                <View style={styles.legendItems}>
                  <View style={styles.legendEntry}>
                    <View style={[styles.legendLineSolid, { backgroundColor: "#059669" }]} />
                    <Text style={styles.legendText}>{hc.legMade}</Text>
                  </View>
                  <View style={styles.legendEntry}>
                    <View style={[styles.legendLineDash, { borderColor: "#F59E0B" }]} />
                    <Text style={styles.legendText}>{hc.legSky}</Text>
                  </View>
                </View>

                <View style={styles.overlayToggles}>
                  <SpringPressable
                    onPress={() => {
                      configureNextEase("snappy");
                      setShowDcOverlay((v) => !v);
                    }}
                    style={[
                      styles.togglePill,
                      showDcOverlay && styles.togglePillIndigo,
                      !hasDcCurve && !showDcOverlay && { opacity: 0.6 },
                    ]}
                  >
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
                    onPress={() => {
                      configureNextEase("snappy");
                      setShowPrevDayOverlay((v) => !v);
                    }}
                    style={[
                      styles.togglePill,
                      showPrevDayOverlay && styles.togglePillSlate,
                      !hasPrevDayCurve && !showPrevDayOverlay && { opacity: 0.6 },
                    ]}
                  >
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

                  {data?.isCombined && (data.plants?.length || 0) > 1 ? (
                    <SpringPressable
                      onPress={() => {
                        configureNextEase("snappy");
                        setComparePlants((v) => !v);
                      }}
                      style={[styles.togglePill, comparePlants && styles.togglePillEmerald]}
                    >
                      <Text
                        style={[
                          styles.togglePillText,
                          comparePlants && { color: "#059669" },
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
            <View style={styles.openSummaryRow}>
              <View style={styles.summaryCol}>
                <Text style={styles.sumLabel} numberOfLines={1}>
                  {hc.produced}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={68} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.daySummary.actualKwh.toFixed(1)}
                    suffix=" kWh"
                    style={styles.sumVal}
                    suffixStyle={styles.sumUnit}
                  />
                )}
              </View>

              <View style={styles.sumColSep} />

              <View style={styles.summaryCol}>
                <Text style={styles.sumLabel} numberOfLines={1}>
                  {hc.expected}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={68} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.daySummary.expectedKwh.toFixed(1)}
                    suffix=" kWh"
                    style={styles.sumVal}
                    suffixStyle={styles.sumUnit}
                  />
                )}
              </View>

              <View style={styles.sumColSep} />

              <View style={styles.summaryCol}>
                <Text style={styles.sumLabel} numberOfLines={1}>
                  {hc.highest}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={64} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.daySummary.peakKw.toFixed(2)}
                    suffix=" kW"
                    style={styles.sumVal}
                    suffixStyle={styles.sumUnit}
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
                  style={styles.stepBtn}
                >
                  <ChevronLeft size={17} color="#0F172A" />
                </SpringPressable>
                <Text style={[styles.dateTitle, TABULAR_NUMS]}>
                  {formatWeekRangeLabel(selectedWeekEnd, currentYear, lang)}
                </Text>
                <SpringPressable
                  onPress={() => {
                    if (selectedWeekEnd >= todayYmd) return;
                    const next = shiftYmdStr(selectedWeekEnd, 7);
                    handleSelectWeekEnd(next > todayYmd ? todayYmd : next);
                  }}
                  disabled={selectedWeekEnd >= todayYmd}
                  style={[styles.stepBtn, selectedWeekEnd >= todayYmd && { opacity: 0.28 }]}
                >
                  <ChevronRight size={17} color="#0F172A" />
                </SpringPressable>
              </View>
            )}

            {mode === "month" && (
              <View style={styles.dateStepper}>
                <SpringPressable
                  onPress={() => handleSelectYm(shiftYmStr(selectedYm, -1))}
                  style={styles.stepBtn}
                >
                  <ChevronLeft size={17} color="#0F172A" />
                </SpringPressable>
                <Text style={[styles.dateTitle, TABULAR_NUMS]}>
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
                  style={[styles.stepBtn, selectedYm >= currentYm && { opacity: 0.28 }]}
                >
                  <ChevronRight size={17} color="#0F172A" />
                </SpringPressable>
              </View>
            )}

            {mode === "year" && (
              <View style={styles.dateStepper}>
                <SpringPressable
                  onPress={() => handleSelectYear(Math.max(2019, selectedYear - 1))}
                  style={styles.stepBtn}
                >
                  <ChevronLeft size={17} color="#0F172A" />
                </SpringPressable>
                <Text style={[styles.dateTitle, TABULAR_NUMS]}>
                  {hc.yearWord} {selectedYear}
                </Text>
                <SpringPressable
                  onPress={() => selectedYear < currentYear && handleSelectYear(selectedYear + 1)}
                  disabled={selectedYear >= currentYear}
                  style={[styles.stepBtn, selectedYear >= currentYear && { opacity: 0.28 }]}
                >
                  <ChevronRight size={17} color="#0F172A" />
                </SpringPressable>
              </View>
            )}

            <View style={styles.chartSurface}>
              {/* Clean Bar Card Header */}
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
                    <Text style={[styles.barHeaderSub, TABULAR_NUMS]} numberOfLines={1}>
                      {mode === "year" ? hc.monthlyAvg : hc.dailyAvg}:{" "}
                      {formatCompactKwh(periodStats.avgKwh)} kWh
                    </Text>
                  )}
                </View>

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
                      style={styles.selectedBarChip}
                    >
                      <Text style={[styles.barInspectText, TABULAR_NUMS]} numberOfLines={1}>
                        {selBar.subLabel} · {selBar.value.toFixed(1)} kWh · ₹{savedInr.toLocaleString("en-IN")}
                        {pctLabel}
                      </Text>
                    </SpringPressable>
                  );
                })() : null}
              </View>

              {isHydrating ? (
                loadError ? (
                  <View style={styles.retryBox}>
                    <Text style={styles.retryHintText}>{copy.common.loadFailedHint}</Text>
                    <SpringPressable
                      onPress={() => {
                        triggerHaptic("light");
                        loadHistory(mode, selectedDate, selectedWeekEnd, selectedYm, selectedYear);
                      }}
                      style={[styles.retryPillBtn, { backgroundColor: palette.accentColor }]}
                    >
                      <Text style={styles.retryPillText}>{copy.common.tapToRetry}</Text>
                    </SpringPressable>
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
                            revealKey={`${activeContext}_${mode}_${selectedWeekEnd}_${selectedYm}_${selectedYear}`}
                            isMonthScroll={mode === "month"}
                            isBest={isBest}
                            isSelected={isSelected}
                            showTopValue={showTopValue}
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
              <View style={styles.barFooterRow}>
                <View style={styles.barLegendGroup}>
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
                </View>
                <Text style={styles.barHintText} numberOfLines={1}>
                  {mode === "year" ? hc.tapHint : hc.holdHint}
                </Text>
              </View>
            </View>

            {/* Period-Only Summary Row (ZERO rupees, ZERO repeated cross-tab totals) */}
            <View style={styles.openSummaryRow}>
              <View style={styles.summaryCol}>
                <Text style={styles.sumLabel} numberOfLines={1}>
                  {hc.periodTotal}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={70} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={formatCompactKwh(periodStats.totalKwh)}
                    suffix=" kWh"
                    style={styles.sumVal}
                    suffixStyle={styles.sumUnit}
                  />
                )}
              </View>

              <View style={styles.sumColSep} />

              <View style={styles.summaryCol}>
                <Text style={styles.sumLabel} numberOfLines={1}>
                  {mode === "year" ? hc.monthlyAvg : hc.dailyAvg}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={64} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={formatCompactKwh(periodStats.avgKwh)}
                    suffix=" kWh"
                    style={styles.sumVal}
                    suffixStyle={styles.sumUnit}
                  />
                )}
              </View>

              <View style={styles.sumColSep} />

              <View style={styles.summaryCol}>
                <Text style={styles.sumLabel} numberOfLines={1}>
                  {mode === "year" ? hc.bestMonth : hc.bestDay}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={66} height={22} borderRadius={6} />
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
            </View>

            {/* Period Attribution Strip (ONLY for multi-day views) */}
            <View style={styles.attributionBlock}>
              <View style={[styles.attribHeader, { marginBottom: 10 }]}>
                <Text style={styles.eyebrow}>{hc.whyTitle}</Text>
                {attribution?.capturePct != null ? (
                  <Text style={[styles.captureBadgeText, TABULAR_NUMS]}>
                    {attribution.capturePct}% {hc.targetMet}
                  </Text>
                ) : null}
              </View>

              <View style={styles.attribUnifiedBar}>
                <View style={styles.attribSegCell}>
                  <Text style={[styles.attribTitle, { color: "#0284C7" }]} numberOfLines={1}>
                    {hc.cloudsRain}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={54} height={17} borderRadius={5} style={{ marginTop: 4 }} />
                  ) : (
                    <Text style={[styles.attribVal, TABULAR_NUMS]}>
                      -{attribution?.weatherLossKwh?.toFixed(1) ?? "0.0"} kWh
                    </Text>
                  )}
                  <Text style={[styles.attribSub, TABULAR_NUMS]} numberOfLines={1}>
                    {attribution?.cloudRainDays ?? 0} {hc.cloudyDaysShort}
                  </Text>
                </View>

                <View style={styles.attribSegSep} />

                <View style={styles.attribSegCell}>
                  <Text style={[styles.attribTitle, { color: "#D97706" }]} numberOfLines={1}>
                    {hc.dustHaze}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={54} height={17} borderRadius={5} style={{ marginTop: 4 }} />
                  ) : (
                    <Text style={[styles.attribVal, TABULAR_NUMS]}>
                      -{attribution?.dustFogLossKwh?.toFixed(1) ?? "0.0"} kWh
                    </Text>
                  )}
                  <Text style={[styles.attribSub, TABULAR_NUMS]} numberOfLines={1}>
                    {attribution?.fogHazeDays ?? 0} {hc.hazyDaysShort}
                  </Text>
                </View>

                <View style={styles.attribSegSep} />

                <View style={styles.attribSegCell}>
                  <Text
                    style={[
                      styles.attribTitle,
                      {
                        color:
                          (attribution?.outageLossKwh ?? 0) > 0.3 ? "#DC2626" : "#059669",
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {(attribution?.outageLossKwh ?? 0) > 0.3 ? hc.powerOffGap : hc.goodDays}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={54} height={17} borderRadius={5} style={{ marginTop: 4 }} />
                  ) : (attribution?.outageLossKwh ?? 0) > 0.3 ? (
                    <Text style={[styles.attribVal, TABULAR_NUMS]}>
                      -{attribution!.outageLossKwh.toFixed(1)} kWh
                    </Text>
                  ) : (
                    <Text style={[styles.attribVal, TABULAR_NUMS]}>
                      {attribution?.optimalDays ?? 0} {hc.daysUnit}
                    </Text>
                  )}
                  <Text style={[styles.attribSub, TABULAR_NUMS]} numberOfLines={1}>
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
    gap: 10,
  },
  retryHintText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748B",
    textAlign: "center",
  },
  retryPillBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
  },
  retryPillText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontWeight: "700",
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
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingTop: 10,
    marginTop: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.07)",
  },
  legendItems: { flexDirection: "row", alignItems: "center", gap: 10 },
  legendEntry: { flexDirection: "row", alignItems: "center", gap: 5 },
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
    alignItems: "center",
    gap: 6,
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
    width: 28,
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
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  barLegendGroup: {
    flexDirection: "row",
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
