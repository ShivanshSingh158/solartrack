import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  useWindowDimensions,
  PanResponder,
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
  Text as SvgText,
} from "react-native-svg";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { solarClient, HistoryPayload } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import { useSolarApp } from "../context/SolarAppContext";
import { AtmosphericBackground } from "../components/AtmosphericBackground";
import {
  AnimatedSubTabPane,
  AppleSegmentedControl,
  SpringPressable,
} from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { RollingNumber } from "../components/RollingNumber";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import { getAtmospherePalette, TABULAR_NUMS } from "../theme/solarTheme";
import {
  formatDateIN,
  formatFriendlyDateIN,
  formatShortDateIN,
  getTodayIstParts,
  shiftYmdStr,
} from "../utils/indianFormat";

type HistoryMode = "day" | "week" | "month" | "year";

const IST_MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HI_MONTH_NAMES = ["जन", "फर", "मार्च", "अप्रै", "मई", "जून", "जुला", "अग", "सित", "अक्टू", "नव", "दिस"];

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

function formatYmLabel(ym: string): string {
  const m = String(ym).match(/(\d{4})-(\d{2})/);
  if (!m) return ym;
  const monthIdx = parseInt(m[2], 10) - 1;
  return `${IST_MONTH_NAMES[monthIdx] || m[2]} ${m[1]} (${m[2]}-${m[1]})`;
}

function shiftYmStr(ym: string, deltaMonths: number): string {
  const m = String(ym).match(/(\d{4})-(\d{2})/);
  if (!m) return ym;
  const y = parseInt(m[1], 10);
  const mon = parseInt(m[2], 10) - 1;
  const dt = new Date(Date.UTC(y, mon + deltaMonths, 15, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Clamped Catmull-Rom to Cubic Bezier SVG path matching website `pointsToClampedSpline`.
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

function getSolarBarGradient(
  value: number,
  maxVal: number,
  isSelected: boolean
): readonly [string, string] {
  if (isSelected) return ["#F59E0B", "#EA580C"];
  if (value <= 0.05) return ["#CBD5E1", "#94A3B8"];
  const ratio = maxVal > 0 ? value / maxVal : 0;
  if (ratio >= 0.72) return ["#10B981", "#059669"];
  if (ratio >= 0.40) return ["#2DD4BF", "#0D9488"];
  return ["#FCD34D", "#F59E0B"];
}

export const HistoryScreen: React.FC = React.memo(() => {
  const { user, activeContext, atmosphereMode, overview, dataVersion } = useSolarApp();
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
  const [selectedYm, setSelectedYm] = useState<string>(currentYm);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);

  const getHistoryCacheKey = useCallback(
    (ctx: string, m: HistoryMode, d: string, ym: string, yr: number) => {
      const subKey = m === "day" ? d : m === "month" ? ym : m === "year" ? String(yr) : "cur";
      return `history_${ctx}_${m}_${subKey}`;
    },
    []
  );

  const initialCacheKey = `history_${activeContext}_day_${todayYmd}`;
  const [data, setData] = useState<HistoryPayload | null>(() =>
    solarClient.readMemCache<HistoryPayload>(initialCacheKey)
  );
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [comparePlants, setComparePlants] = useState<boolean>(false);
  const [showDcOverlay, setShowDcOverlay] = useState<boolean>(false);
  const [showPrevDayOverlay, setShowPrevDayOverlay] = useState<boolean>(false);
  const [selectedBarIdx, setSelectedBarIdx] = useState<number | null>(null);
  const requestSeqRef = useRef<number>(0);

  const hydrateInstant = useCallback(
    (ctx: string, m: HistoryMode, d: string, ym: string, yr: number) => {
      const mem = solarClient.readMemCache<HistoryPayload>(getHistoryCacheKey(ctx, m, d, ym, yr));
      if (mem) {
        setData(mem);
      }
    },
    [getHistoryCacheKey]
  );

  const handleSelectMode = useCallback(
    (nextMode: HistoryMode) => {
      setScrubIdx(null);
      setSelectedBarIdx(null);
      hydrateInstant(activeContext, nextMode, selectedDate, selectedYm, selectedYear);
      setMode(nextMode);
    },
    [activeContext, selectedDate, selectedYm, selectedYear, hydrateInstant]
  );

  const handleSelectDate = useCallback(
    (nextDate: string) => {
      setScrubIdx(null);
      hydrateInstant(activeContext, "day", nextDate, selectedYm, selectedYear);
      setSelectedDate(nextDate);
    },
    [activeContext, selectedYm, selectedYear, hydrateInstant]
  );

  const handleSelectYm = useCallback(
    (nextYm: string) => {
      setSelectedBarIdx(null);
      hydrateInstant(activeContext, "month", selectedDate, nextYm, selectedYear);
      setSelectedYm(nextYm);
    },
    [activeContext, selectedDate, selectedYear, hydrateInstant]
  );

  const handleSelectYear = useCallback(
    (nextYear: number) => {
      setSelectedBarIdx(null);
      hydrateInstant(activeContext, "year", selectedDate, selectedYm, nextYear);
      setSelectedYear(nextYear);
    },
    [activeContext, selectedDate, selectedYm, hydrateInstant]
  );

  const loadHistory = useCallback(
    async (m: HistoryMode, d: string, ym: string, yr: number) => {
      const reqId = ++requestSeqRef.current;
      const cacheKey = getHistoryCacheKey(activeContext, m, d, ym, yr);
      const mem = solarClient.readMemCache<HistoryPayload>(cacheKey);
      if (mem) {
        setData(mem);
      } else {
        const cached = await solarClient.readSwrCache<HistoryPayload>(cacheKey);
        if (requestSeqRef.current !== reqId) return;
        if (cached) setData(cached);
      }
      const fresh = await solarClient.getHistory(activeContext, {
        mode: m,
        date: m === "day" ? d : undefined,
        ym: m === "month" ? ym : undefined,
        year: m === "year" ? yr : undefined,
      });
      if (requestSeqRef.current !== reqId) return;
      if (fresh) {
        setData(fresh);
      }
    },
    [activeContext, getHistoryCacheKey]
  );

  useEffect(() => {
    setScrubIdx(null);
    setSelectedBarIdx(null);
    hydrateInstant(activeContext, mode, selectedDate, selectedYm, selectedYear);
    loadHistory(mode, selectedDate, selectedYm, selectedYear);
  }, [mode, selectedDate, selectedYm, selectedYear, activeContext, dataVersion, hydrateInstant, loadHistory]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadHistory(mode, selectedDate, selectedYm, selectedYear);
    setRefreshing(false);
  }, [mode, selectedDate, selectedYm, selectedYear, loadHistory]);

  // High-resolution 5-minute plot layout with crisp left Y-axis kW scale and bottom clock ticks
  const chartW = Math.max(280, screenWidth - 40);
  const chartH = 218;
  const padLeft = 36;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 28;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;
  const baselineY = padTop + plotH;

  const curveGeometry = useMemo(() => {
    const pts = data?.hourlyCurve || [];
    if (pts.length === 0) {
      return {
        pts: [],
        coords: [],
        actualSegments: [] as Array<{ linePath: string; areaPath: string }>,
        dcLinePath: "",
        dcLossBandPaths: [] as string[],
        prevDayLinePath: "",
        expectedLinePath: "",
        expectedAreaPath: "",
        yTicks: [] as Array<{ kw: number; y: number }>,
        xTicks: [] as Array<{ x: number; label: string }>,
        gapRects: [] as Array<{ x: number; w: number }>,
        maxKw: 3.0,
        lastActualIdx: -1,
        plantLines: [] as Array<{ stationId: string; plantName: string; color: string; path: string }>,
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

    const coords = pts.map((p, idx) => {
      const x = padLeft + (idx / Math.max(1, pts.length - 1)) * plotW;
      const expY = kwToY(p.expectedKw);
      const actY = p.actualKw != null ? kwToY(p.actualKw) : null;
      const dcY = p.dcKw != null ? kwToY(p.dcKw) : null;
      const prevY = p.prevDayKw != null ? kwToY(p.prevDayKw) : null;
      return { ...p, x, expY, actY, dcY, prevY };
    });

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const kw = parseFloat((maxKw * f).toFixed(1));
      return { kw, y: kwToY(kw) };
    });

    const firstMin = coords[0].minute;
    const lastMin = coords[coords.length - 1].minute;
    const spanMin = Math.max(60, lastMin - firstMin);
    const minToX = (m: number) =>
      padLeft + (Math.max(0, Math.min(1, (m - firstMin) / spanMin)) * plotW);

    const xTicks = [8 * 60, 12 * 60, 16 * 60]
      .filter((m) => m - firstMin >= 55 && lastMin - m >= 55)
      .map((m) => {
        const hr = Math.floor(m / 60);
        const ampm = hr >= 12 ? "PM" : "AM";
        const h12 = hr % 12 || 12;
        return { x: minToX(m), label: `${h12} ${ampm}` };
      });

    // Expected sky curve
    const expPts = coords.map((c) => ({ x: c.x, y: c.expY }));
    const expectedLinePath = buildSmoothSpline(expPts, padTop, baselineY, 0.22);
    const expectedAreaPath =
      expectedLinePath && expPts.length >= 2
        ? `${expectedLinePath} L ${expPts[expPts.length - 1].x.toFixed(1)} ${baselineY.toFixed(
            1
          )} L ${expPts[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
        : "";

    // Split AC generation curve into contiguous segments on gaps (>16 min)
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

    // Outage gap highlight columns
    const gapRects = (data?.daySummary?.dayGaps || []).map((g) => {
      const gx1 = minToX(g.startMin);
      const gx2 = minToX(g.endMin);
      return { x: gx1, w: Math.max(3, gx2 - gx1) };
    });

    // DC Input (pvPower) curve + conversion delta band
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

    // Previous day overlay spline
    const prevPts = coords.filter((c) => c.prevY != null).map((c) => ({ x: c.x, y: c.prevY! }));
    const prevDayLinePath =
      prevPts.length >= 2 ? buildSmoothSpline(prevPts, padTop, baselineY, 0.22) : "";

    // Multi-plant comparison curves
    const plantColors = ["#D97706", "#0F172A", "#059669", "#6366F1"];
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
      pts,
      coords,
      actualSegments,
      dcLinePath,
      dcLossBandPaths,
      prevDayLinePath,
      expectedLinePath,
      expectedAreaPath,
      yTicks,
      xTicks,
      gapRects,
      maxKw,
      lastActualIdx,
      plantLines,
    };
  }, [data, plotW, plotH, baselineY, showDcOverlay, showPrevDayOverlay]);

  const coordsLengthRef = useRef(0);
  coordsLengthRef.current = curveGeometry.coords.length;
  const lastHapticIdxRef = useRef<number>(-1);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const len = coordsLengthRef.current;
          if (len <= 1) return;
          const x = evt.nativeEvent.locationX - padLeft;
          const idx = Math.max(0, Math.min(len - 1, Math.round((x / plotW) * (len - 1))));
          setScrubIdx(idx);
          lastHapticIdxRef.current = idx;
          triggerHaptic("light");
        },
        onPanResponderMove: (evt) => {
          const len = coordsLengthRef.current;
          if (len <= 1) return;
          const x = evt.nativeEvent.locationX - padLeft;
          const idx = Math.max(0, Math.min(len - 1, Math.round((x / plotW) * (len - 1))));
          setScrubIdx(idx);
          if (Math.abs(idx - lastHapticIdxRef.current) >= 6) {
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
    if (curveGeometry.lastActualIdx >= 0) {
      return curveGeometry.coords[curveGeometry.lastActualIdx];
    }
    return curveGeometry.coords[Math.floor(curveGeometry.coords.length / 2)];
  }, [curveGeometry, scrubIdx]);

  const activeBars = useMemo(() => {
    if (mode === "week") {
      return (data?.past7Days || []).map((d) => ({
        key: d.ymd,
        label: formatShortDateIN(d.ymd),
        subLabel: formatDateIN(d.ymd),
        value: d.kwh,
        ymd: d.ymd,
      }));
    }
    if (mode === "month") {
      return (data?.monthDays || []).map((d) => ({
        key: d.ymd,
        label: String(d.day).padStart(2, "0"),
        subLabel: formatDateIN(d.ymd),
        value: d.kwh,
        ymd: d.ymd,
      }));
    }
    if (mode === "year") {
      return (data?.yearMonths || []).map((m) => ({
        key: String(m.month),
        label: lang === "hi" ? HI_MONTH_NAMES[m.month - 1] || m.label : m.label,
        subLabel: `${lang === "hi" ? HI_MONTH_NAMES[m.month - 1] || m.label : m.label} ${
          data?.selectedYear || selectedYear
        }`,
        value: m.kwh,
        ymd: undefined,
      }));
    }
    return [];
  }, [mode, data, selectedYear, lang]);

  const maxBarValue = useMemo(
    () => Math.max(1, ...activeBars.map((b) => b.value)),
    [activeBars]
  );

  const tariffRate = overview?.energy?.tariffPerKwh ?? user?.tariffPerKwh ?? 7.35;

  const periodStats = useMemo(() => {
    const valid = activeBars.filter((b) => b.value > 0);
    const totalKwh = activeBars.reduce((acc, b) => acc + (b.value || 0), 0);
    const avgKwh = valid.length > 0 ? totalKwh / valid.length : 0;
    let best: (typeof activeBars)[number] | null = null;
    for (const b of valid) {
      if (!best || b.value > best.value) best = b;
    }
    return {
      totalKwh,
      savedInr: Math.round(totalKwh * tariffRate),
      avgKwh,
      avgFrac: maxBarValue > 0 ? Math.max(0, Math.min(1, avgKwh / maxBarValue)) : 0,
      best,
    };
  }, [activeBars, maxBarValue, tariffRate]);

  const isHydrating = !data;
  const attribution = data?.attribution || null;
  const hasDcCurve = Boolean(data?.daySummary?.hasDcCurve);
  const hasPrevDayCurve = Boolean(data?.daySummary?.hasPrevDayCurve);

  return (
    <AtmosphericBackground mode={atmosphereMode}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top + 8, 22) }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.accentColor} />
        }
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Text style={[styles.title, { color: palette.textPrimary }]}>{hc.title}</Text>
            <Text style={[styles.subtitle, { color: palette.textMuted }]} numberOfLines={1}>
              {overview?.meta.plantName || "Solar"} · {hc.subtitle}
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

        <ShimmerHost isDark={false}>
          <AnimatedSubTabPane visible={mode === "day"}>
            {/* Date Stepper (Indian DD-MM-YYYY) */}
            <View style={styles.dateStepper}>
              <SpringPressable
                onPress={() => handleSelectDate(shiftYmdStr(selectedDate, -1))}
                style={[
                  styles.stepBtn,
                  { backgroundColor: palette.glassBg, borderColor: palette.hairline },
                ]}
              >
                <ChevronLeft size={18} color={palette.textPrimary} />
              </SpringPressable>
              <Text style={[styles.dateTitle, TABULAR_NUMS, { color: palette.textPrimary }]}>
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
                style={[
                  styles.stepBtn,
                  { backgroundColor: palette.glassBg, borderColor: palette.hairline },
                  selectedDate >= todayYmd && { opacity: 0.3 },
                ]}
              >
                <ChevronRight size={18} color={palette.textPrimary} />
              </SpringPressable>
            </View>

            {/* Off-White Frosted Glass 5-Minute Smooth Spline Chart Stage */}
            <View
              style={[
                styles.chartSurface,
                {
                  backgroundColor: palette.glassBg,
                  borderColor: palette.hairline,
                  shadowColor: palette.shadowColor,
                },
              ]}
            >
              <View style={styles.scrubRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={[styles.scrubTime, TABULAR_NUMS, { color: palette.textMuted }]}>
                    {activePoint ? formatClock12h(activePoint.time) : isHydrating ? "..." : "--"}
                    {scrubIdx != null ? ` · ${hc.scrubSelected}` : ` · ${hc.scrubLatest}`}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={180} height={22} borderRadius={6} style={{ marginTop: 4 }} />
                  ) : (
                    <View style={styles.scrubValues}>
                      <RollingNumber
                        value={activePoint?.actualKw != null ? activePoint.actualKw.toFixed(2) : "--"}
                        suffix=" kW"
                        style={[styles.scrubActual, { color: palette.textPrimary }]}
                        suffixStyle={[styles.scrubExpected, { color: palette.textMuted }]}
                      />
                      <Text style={[styles.scrubExpected, TABULAR_NUMS, { color: palette.solarGoldColor }]}>
                        {hc.legSky} {activePoint ? `${activePoint.expectedKw.toFixed(2)}` : "--"}
                      </Text>
                      {showDcOverlay && activePoint?.dcKw != null ? (
                        <Text style={[styles.scrubExpected, TABULAR_NUMS, { color: "#6366F1" }]}>
                          {hc.btnPanelPower} {activePoint.dcKw.toFixed(2)}
                        </Text>
                      ) : null}
                      {showPrevDayOverlay && activePoint?.prevDayKw != null ? (
                        <Text style={[styles.scrubExpected, TABULAR_NUMS, { color: "#64748B" }]}>
                          {copy.common.yesterday} {activePoint.prevDayKw.toFixed(2)}
                        </Text>
                      ) : null}
                    </View>
                  )}
                </View>

                {isHydrating ? (
                  <SkeletonBox width={54} height={28} borderRadius={8} />
                ) : data.daySummary.matchPct != null ? (
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={[styles.matchLabel, { color: palette.textMuted }]}>
                      {hc.dayScore}
                    </Text>
                    <RollingNumber
                      value={data.daySummary.matchPct}
                      suffix="%"
                      style={[
                        styles.matchPct,
                        {
                          color:
                            data.daySummary.matchPct >= 90
                              ? palette.positiveColor
                              : palette.solarGoldColor,
                        },
                      ]}
                      suffixStyle={[
                        styles.matchPct,
                        {
                          color:
                            data.daySummary.matchPct >= 90
                              ? palette.positiveColor
                              : palette.solarGoldColor,
                        },
                      ]}
                    />
                  </View>
                ) : null}
              </View>

              {isHydrating ? (
                <View style={styles.chartSkeletonWrap}>
                  <SkeletonBox width="100%" height={180} borderRadius={14} />
                </View>
              ) : (
                <View style={{ width: chartW, height: chartH }} {...panResponder.panHandlers}>
                  <Svg width={chartW} height={chartH}>
                    <Defs>
                      <SvgGrad id="actGrad" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0%" stopColor="#10B981" stopOpacity={0.30} />
                        <Stop offset="100%" stopColor="#10B981" stopOpacity={0.02} />
                      </SvgGrad>
                      <SvgGrad id="skyGrad" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0%" stopColor="#F59E0B" stopOpacity={0.14} />
                        <Stop offset="100%" stopColor="#F59E0B" stopOpacity={0.0} />
                      </SvgGrad>
                    </Defs>

                    {/* Horizontal dashed kW reference gridlines & Y-axis labels */}
                    {curveGeometry.yTicks.map((tick, tIdx) => (
                      <React.Fragment key={`y_${tIdx}`}>
                        <Line
                          x1={padLeft}
                          y1={tick.y}
                          x2={chartW - padRight}
                          y2={tick.y}
                          stroke={tick.kw === 0 ? "rgba(17,24,39,0.16)" : "rgba(17,24,39,0.06)"}
                          strokeWidth={tick.kw === 0 ? 1.2 : 1}
                          strokeDasharray={tick.kw === 0 ? undefined : "4,4"}
                        />
                        <SvgText
                          x={padLeft - 6}
                          y={tick.y + 3.5}
                          textAnchor="end"
                          fill="#9CA3AF"
                          fontSize={9.5}
                          fontWeight="600"
                        >
                          {tick.kw.toFixed(1)}
                        </SvgText>
                      </React.Fragment>
                    ))}

                    {/* Wi-Fi Outage / Daytime Gap Highlights */}
                    {curveGeometry.gapRects.map((gr, i) => (
                      <Rect
                        key={`gap_${i}`}
                        x={gr.x}
                        y={padTop}
                        width={gr.w}
                        height={plotH}
                        fill="rgba(217, 119, 6, 0.08)"
                      />
                    ))}

                    {/* Interior Clock Gridlines & Labels */}
                    {curveGeometry.xTicks.map((xt, i) => (
                      <React.Fragment key={`xt_${i}`}>
                        <Line
                          x1={xt.x}
                          y1={padTop}
                          x2={xt.x}
                          y2={baselineY}
                          stroke="rgba(17,24,39,0.04)"
                          strokeWidth={1}
                        />
                        <SvgText
                          x={xt.x}
                          y={baselineY + 15}
                          textAnchor="middle"
                          fill="#9CA3AF"
                          fontSize={9.5}
                          fontWeight="600"
                        >
                          {xt.label}
                        </SvgText>
                      </React.Fragment>
                    ))}

                    <SvgText
                      x={padLeft}
                      y={baselineY + 15}
                      textAnchor="start"
                      fill="#6B7280"
                      fontSize={9.5}
                      fontWeight="700"
                    >
                      {data?.daySummary.sunriseLabel || hc.sunriseFallback}
                    </SvgText>
                    <SvgText
                      x={chartW - padRight}
                      y={baselineY + 15}
                      textAnchor="end"
                      fill="#6B7280"
                      fontSize={9.5}
                      fontWeight="700"
                    >
                      {data?.daySummary.sunsetLabel || hc.sunsetFallback}
                    </SvgText>

                    {/* Expected Clear-Sky / Weather Model Spline */}
                    {curveGeometry.expectedAreaPath ? (
                      <Path d={curveGeometry.expectedAreaPath} fill="url(#skyGrad)" />
                    ) : null}
                    {curveGeometry.expectedLinePath ? (
                      <Path
                        d={curveGeometry.expectedLinePath}
                        fill="none"
                        stroke={palette.solarGoldColor}
                        strokeWidth={1.8}
                        strokeDasharray="4,4"
                        strokeLinecap="round"
                      />
                    ) : null}

                    {/* Optional Compare Previous Day Curve */}
                    {showPrevDayOverlay && curveGeometry.prevDayLinePath ? (
                      <Path
                        d={curveGeometry.prevDayLinePath}
                        fill="none"
                        stroke="#64748B"
                        strokeWidth={1.8}
                        strokeDasharray="3,3"
                        strokeLinecap="round"
                      />
                    ) : null}

                    {/* Optional DC Input (pvPower) Overlay & Loss Shading */}
                    {showDcOverlay &&
                      curveGeometry.dcLossBandPaths.map((d, i) => (
                        <Path key={`dcband_${i}`} d={d} fill="rgba(99, 102, 241, 0.14)" />
                      ))}
                    {showDcOverlay && curveGeometry.dcLinePath ? (
                      <Path
                        d={curveGeometry.dcLinePath}
                        fill="none"
                        stroke="#6366F1"
                        strokeWidth={2.0}
                        strokeLinecap="round"
                      />
                    ) : null}

                    {/* AC Generation Curves (Gap-split smooth splines) */}
                    {!comparePlants
                      ? curveGeometry.actualSegments.map((seg, idx) => (
                          <React.Fragment key={`seg_${idx}`}>
                            {seg.areaPath ? <Path d={seg.areaPath} fill="url(#actGrad)" /> : null}
                            {seg.linePath ? (
                              <Path
                                d={seg.linePath}
                                fill="none"
                                stroke={palette.positiveColor}
                                strokeWidth={2.6}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            ) : null}
                          </React.Fragment>
                        ))
                      : curveGeometry.plantLines.map((pl) =>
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

                    {/* Active Scrub Crosshair & Multi-Series Dots */}
                    {activePoint ? (
                      <>
                        <Line
                          x1={activePoint.x}
                          y1={padTop}
                          x2={activePoint.x}
                          y2={baselineY}
                          stroke="rgba(17,24,39,0.22)"
                          strokeWidth={1}
                          strokeDasharray="3,3"
                        />
                        {showDcOverlay && activePoint.dcY != null && (
                          <Circle
                            cx={activePoint.x}
                            cy={activePoint.dcY}
                            r={4}
                            fill="#6366F1"
                            stroke="#FFFFFF"
                            strokeWidth={1.6}
                          />
                        )}
                        {showPrevDayOverlay && activePoint.prevY != null && (
                          <Circle
                            cx={activePoint.x}
                            cy={activePoint.prevY}
                            r={4}
                            fill="#64748B"
                            stroke="#FFFFFF"
                            strokeWidth={1.6}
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
                      </>
                    ) : null}
                  </Svg>
                </View>
              )}

              {/* Chart Layer Toggles */}
              <View style={[styles.legendRow, { borderTopColor: palette.hairline }]}>
                <View style={styles.legendItems}>
                  <Text style={[styles.legendText, { color: palette.textSecondary }]}>
                    <Text style={{ color: palette.positiveColor, fontWeight: "800" }}>— </Text>
                    {hc.legMade}
                  </Text>
                  <Text style={[styles.legendText, { color: palette.textSecondary, marginLeft: 10 }]}>
                    <Text style={{ color: palette.solarGoldColor, fontWeight: "800" }}>-- </Text>
                    {hc.legSky}
                  </Text>
                </View>

                <View style={styles.overlayToggles}>
                  <SpringPressable
                    onPress={() => setShowDcOverlay((v) => !v)}
                    style={[
                      styles.toggleBtn,
                      {
                        borderColor: showDcOverlay ? "#6366F1" : palette.hairline,
                        backgroundColor: showDcOverlay
                          ? "rgba(99, 102, 241, 0.10)"
                          : "transparent",
                        opacity: hasDcCurve || showDcOverlay ? 1 : 0.65,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.toggleBtnText,
                        { color: showDcOverlay ? "#4F46E5" : palette.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {hc.btnPanelPower}
                    </Text>
                  </SpringPressable>

                  <SpringPressable
                    onPress={() => setShowPrevDayOverlay((v) => !v)}
                    style={[
                      styles.toggleBtn,
                      {
                        borderColor: showPrevDayOverlay ? "#475569" : palette.hairline,
                        backgroundColor: showPrevDayOverlay
                          ? "rgba(71, 85, 105, 0.10)"
                          : "transparent",
                        opacity: hasPrevDayCurve || showPrevDayOverlay ? 1 : 0.65,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.toggleBtnText,
                        { color: showPrevDayOverlay ? "#1E293B" : palette.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {hc.btnPrevDay}
                    </Text>
                  </SpringPressable>

                  {data?.isCombined && (data.plants?.length || 0) > 1 ? (
                    <SpringPressable
                      onPress={() => setComparePlants((v) => !v)}
                      style={[
                        styles.toggleBtn,
                        {
                          borderColor: comparePlants ? palette.accentColor : palette.hairline,
                          backgroundColor: comparePlants
                            ? "rgba(17, 24, 39, 0.08)"
                            : "transparent",
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.toggleBtnText,
                          { color: comparePlants ? palette.accentColor : palette.textSecondary },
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

            {/* Open Hairline Day Summary Row */}
            <View style={[styles.openSummaryRow, { borderBottomColor: palette.hairline }]}>
              <View style={styles.summaryCol}>
                <View style={styles.sumLabelRow}>
                  <View style={[styles.sumDot, { backgroundColor: "#10B981" }]} />
                  <Text
                    style={[styles.sumLabel, { color: palette.textMuted }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {hc.produced}
                  </Text>
                </View>
                {isHydrating ? (
                  <SkeletonBox width={68} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.daySummary.actualKwh.toFixed(1)}
                    suffix=" kWh"
                    style={[styles.sumVal, { color: palette.textPrimary }]}
                    suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                  />
                )}
              </View>
              <View style={styles.summaryCol}>
                <View style={styles.sumLabelRow}>
                  <View style={[styles.sumDot, { backgroundColor: "#F59E0B" }]} />
                  <Text
                    style={[styles.sumLabel, { color: palette.textMuted }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {hc.expected}
                  </Text>
                </View>
                {isHydrating ? (
                  <SkeletonBox width={68} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.daySummary.expectedKwh.toFixed(1)}
                    suffix=" kWh"
                    style={[styles.sumVal, { color: palette.textPrimary }]}
                    suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                  />
                )}
              </View>
              <View style={styles.summaryCol}>
                <View style={styles.sumLabelRow}>
                  <View style={[styles.sumDot, { backgroundColor: "#0284C7" }]} />
                  <Text
                    style={[styles.sumLabel, { color: palette.textMuted }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {hc.highest}
                  </Text>
                </View>
                {isHydrating ? (
                  <SkeletonBox width={64} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.daySummary.peakKw.toFixed(2)}
                    suffix=" kW"
                    style={[styles.sumVal, { color: palette.textPrimary }]}
                    suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                  />
                )}
              </View>
            </View>
          </AnimatedSubTabPane>

          <AnimatedSubTabPane visible={mode !== "day"}>
            {/* Month & Year Navigation Steppers (India MM-YYYY / YYYY) */}
            {mode === "month" && (
              <View style={styles.dateStepper}>
                <SpringPressable
                  onPress={() => handleSelectYm(shiftYmStr(selectedYm, -1))}
                  style={[
                    styles.stepBtn,
                    { backgroundColor: palette.glassBg, borderColor: palette.hairline },
                  ]}
                >
                  <ChevronLeft size={18} color={palette.textPrimary} />
                </SpringPressable>
                <Text style={[styles.dateTitle, TABULAR_NUMS, { color: palette.textPrimary }]}>
                  {formatYmIN(selectedYm)} ·{" "}
                  {(lang === "hi" ? HI_MONTH_NAMES : IST_MONTH_NAMES)[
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
                    { backgroundColor: palette.glassBg, borderColor: palette.hairline },
                    selectedYm >= currentYm && { opacity: 0.3 },
                  ]}
                >
                  <ChevronRight size={18} color={palette.textPrimary} />
                </SpringPressable>
              </View>
            )}

            {mode === "year" && (
              <View style={styles.dateStepper}>
                <SpringPressable
                  onPress={() => handleSelectYear(Math.max(2019, selectedYear - 1))}
                  style={[
                    styles.stepBtn,
                    { backgroundColor: palette.glassBg, borderColor: palette.hairline },
                  ]}
                >
                  <ChevronLeft size={18} color={palette.textPrimary} />
                </SpringPressable>
                <Text style={[styles.dateTitle, TABULAR_NUMS, { color: palette.textPrimary }]}>
                  {hc.yearWord} {selectedYear}
                </Text>
                <SpringPressable
                  onPress={() => selectedYear < currentYear && handleSelectYear(selectedYear + 1)}
                  disabled={selectedYear >= currentYear}
                  style={[
                    styles.stepBtn,
                    { backgroundColor: palette.glassBg, borderColor: palette.hairline },
                    selectedYear >= currentYear && { opacity: 0.3 },
                  ]}
                >
                  <ChevronRight size={18} color={palette.textPrimary} />
                </SpringPressable>
              </View>
            )}

            <View style={styles.chartSurface}>
              <View style={styles.barHeaderRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={[styles.barHeaderTitle, { color: palette.textPrimary }]}>
                    {mode === "week"
                      ? hc.past7Days
                      : mode === "month"
                      ? `${hc.dailyOutput} (${formatYmIN(data?.selectedYm || selectedYm)})`
                      : `${hc.monthlyOutput} (${data?.selectedYear || selectedYear})`}
                  </Text>
                  {!isHydrating && periodStats.avgKwh > 0 && (
                    <Text style={[styles.barHeaderSub, TABULAR_NUMS]}>
                      {mode === "year" ? hc.monthlyAvg : hc.dailyAvg}:{" "}
                      {periodStats.avgKwh.toFixed(1)} kWh
                    </Text>
                  )}
                </View>

                {selectedBarIdx != null && activeBars[selectedBarIdx] ? (
                  <View style={styles.selectedBarChip}>
                    <Text style={[styles.barInspectText, TABULAR_NUMS]}>
                      {activeBars[selectedBarIdx].subLabel}:{" "}
                      {activeBars[selectedBarIdx].value.toFixed(1)} kWh · ₹
                      {Math.round(activeBars[selectedBarIdx].value * tariffRate).toLocaleString("en-IN")}
                    </Text>
                  </View>
                ) : null}
              </View>

              {isHydrating ? (
                <View style={styles.barsFit}>
                  {Array.from({ length: 7 }).map((_, i) => (
                    <SkeletonBox key={i} width={20} height={105} borderRadius={8} />
                  ))}
                </View>
              ) : (
                <View style={styles.barStageRow}>
                  {/* Y-Axis numeric ticks beside bars */}
                  <View style={styles.barYAxis}>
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
                    {/* Background Horizontal Dashed Reference Lines + Period Average Line */}
                    <View pointerEvents="none" style={styles.barGridLayer}>
                      <View style={styles.barGridLine} />
                      <View style={styles.barGridLine} />
                      <View style={[styles.barGridLine, styles.barGridBase]} />
                      {periodStats.avgFrac > 0.05 && periodStats.avgFrac < 0.96 && (
                        <View
                          style={[
                            styles.avgGuideLine,
                            { bottom: Math.round(periodStats.avgFrac * 132) },
                          ]}
                        />
                      )}
                    </View>

                    <ScrollView
                      horizontal={mode === "month"}
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={
                        mode === "month" ? styles.barsScroll : styles.barsFit
                      }
                    >
                      {activeBars.map((b, idx) => {
                        const frac =
                          b.value <= 0
                            ? 0.02
                            : Math.max(0.06, Math.min(1, b.value / maxBarValue));
                        const isSelected = selectedBarIdx === idx;
                        const isBest = periodStats.best?.key === b.key && b.value > 0;
                        const gradColors = getSolarBarGradient(b.value, maxBarValue, isSelected);
                        const barWidth = mode === "week" ? 24 : mode === "month" ? 20 : 14;
                        const showTopLabel =
                          b.value > 0 &&
                          (mode !== "month" || isSelected || isBest || idx % 5 === 0);

                        return (
                          <TouchableOpacity
                            key={b.key}
                            onPress={() => {
                              triggerHaptic("light");
                              setSelectedBarIdx(isSelected ? null : idx);
                            }}
                            onLongPress={() => {
                              if (b.ymd) {
                                triggerHaptic("medium");
                                hydrateInstant(activeContext, "day", b.ymd, selectedYm, selectedYear);
                                setSelectedDate(b.ymd);
                                setMode("day");
                              }
                            }}
                            style={[
                              styles.barCol,
                              mode === "month" && { width: 32, flex: 0 },
                            ]}
                            activeOpacity={0.78}
                          >
                            <View style={styles.barTopSlot}>
                              {showTopLabel && (
                                <Text
                                  style={[
                                    styles.barTopVal,
                                    TABULAR_NUMS,
                                    isSelected && styles.barTopValSelected,
                                    isBest && !isSelected && styles.barTopValBest,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {b.value >= 100
                                    ? Math.round(b.value)
                                    : b.value >= 10
                                    ? Math.round(b.value)
                                    : b.value.toFixed(1)}
                                </Text>
                              )}
                            </View>

                            <View
                              style={[
                                styles.barTrack,
                                {
                                  width: barWidth,
                                  borderRadius: Math.round(barWidth / 2),
                                },
                              ]}
                            >
                              <LinearGradient
                                colors={gradColors}
                                start={{ x: 0, y: 0 }}
                                end={{ x: 0, y: 1 }}
                                style={[
                                  styles.barFill,
                                  {
                                    height: Math.max(4, Math.round(frac * 132)),
                                    borderRadius: Math.round(barWidth / 2),
                                  },
                                ]}
                              />
                            </View>

                            <Text
                              style={[
                                styles.barLabel,
                                isSelected && styles.barLabelSelected,
                              ]}
                              numberOfLines={1}
                            >
                              {b.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>
                </View>
              )}

              {/* Vibrant Color Tier Legend & Hold Hint */}
              <View style={styles.barFooterRow}>
                <View style={styles.barLegendGroup}>
                  <View style={styles.barLegendItem}>
                    <View style={[styles.legendDot, { backgroundColor: "#059669" }]} />
                    <Text style={styles.barLegendText}>{hc.legHigh}</Text>
                  </View>
                  <View style={styles.barLegendItem}>
                    <View style={[styles.legendDot, { backgroundColor: "#0D9488" }]} />
                    <Text style={styles.barLegendText}>{hc.legMid}</Text>
                  </View>
                  <View style={styles.barLegendItem}>
                    <View style={[styles.legendDot, { backgroundColor: "#F59E0B" }]} />
                    <Text style={styles.barLegendText}>{hc.legLow}</Text>
                  </View>
                </View>
                <Text style={styles.barHintText}>
                  {mode === "year" ? hc.tapHint : hc.holdHint}
                </Text>
              </View>
            </View>

            {/* Open Period Stats + Overall Footer Row (clean editorial flow, no stacked cards) */}
            <View style={[styles.openSummaryRow, { borderBottomColor: palette.hairline }]}>
              <View style={styles.summaryCol}>
                <View style={styles.sumLabelRow}>
                  <View style={[styles.sumDot, { backgroundColor: "#10B981" }]} />
                  <Text
                    style={[styles.sumLabel, { color: palette.textMuted }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {hc.periodTotal}
                  </Text>
                </View>
                {isHydrating ? (
                  <SkeletonBox width={70} height={20} borderRadius={6} />
                ) : (
                  <>
                    <RollingNumber
                      value={
                        periodStats.totalKwh >= 100
                          ? String(Math.round(periodStats.totalKwh))
                          : periodStats.totalKwh.toFixed(1)
                      }
                      suffix=" kWh"
                      style={[styles.sumVal, { color: palette.textPrimary }]}
                      suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                    />
                    <Text style={styles.sumSavedChip}>
                      ₹{periodStats.savedInr.toLocaleString("en-IN")} {copy.cockpit.savedWord}
                    </Text>
                  </>
                )}
              </View>

              <View style={styles.summaryCol}>
                <View style={styles.sumLabelRow}>
                  <View style={[styles.sumDot, { backgroundColor: "#0D9488" }]} />
                  <Text
                    style={[styles.sumLabel, { color: palette.textMuted }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {mode === "year" ? hc.monthlyAvg : hc.dailyAvg}
                  </Text>
                </View>
                {isHydrating ? (
                  <SkeletonBox width={64} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={
                      periodStats.avgKwh >= 100
                        ? String(Math.round(periodStats.avgKwh))
                        : periodStats.avgKwh.toFixed(1)
                    }
                    suffix=" kWh"
                    style={[styles.sumVal, { color: palette.textPrimary }]}
                    suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
                  />
                )}
              </View>

              <View style={styles.summaryCol}>
                <View style={styles.sumLabelRow}>
                  <View style={[styles.sumDot, { backgroundColor: "#F59E0B" }]} />
                  <Text
                    style={[styles.sumLabel, { color: palette.textMuted }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {mode === "year" ? hc.bestMonth : hc.bestDay}
                  </Text>
                </View>
                {isHydrating ? (
                  <SkeletonBox width={66} height={20} borderRadius={6} />
                ) : (
                  <>
                    <RollingNumber
                      value={
                        periodStats.best
                          ? periodStats.best.value >= 100
                            ? String(Math.round(periodStats.best.value))
                            : periodStats.best.value.toFixed(1)
                          : "0"
                      }
                      suffix=" kWh"
                      style={[styles.sumVal, { color: palette.textPrimary }]}
                      suffixStyle={[styles.sumUnit, { color: palette.textMuted }]}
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

            {/* Compact Overall Totals Strip (hairline row) */}
            <View style={[styles.compactTotalsBar, { borderBottomColor: palette.hairline }]}>
              <Text style={[styles.compactTotalItem, TABULAR_NUMS, { color: palette.textSecondary }]} numberOfLines={1}>
                {hc.yesterdayCap}:{" "}
                <Text style={{ fontWeight: "700", color: palette.textPrimary }}>
                  {isHydrating ? "--" : data.yesterdayKwh.toFixed(1)} kWh
                </Text>
              </Text>
              <Text style={[styles.compactTotalItem, TABULAR_NUMS, { color: palette.textSecondary }]} numberOfLines={1}>
                {hc.thisMonthCap}:{" "}
                <Text style={{ fontWeight: "700", color: palette.textPrimary }}>
                  {isHydrating ? "--" : Math.round(data.monthKwh)} kWh
                </Text>
              </Text>
              <Text style={[styles.compactTotalItem, TABULAR_NUMS, { color: palette.textSecondary }]} numberOfLines={1}>
                {hc.totalCap}:{" "}
                <Text style={{ fontWeight: "700", color: palette.textPrimary }}>
                  {isHydrating ? "--" : Math.round(data.lifetimeKwh)} kWh
                </Text>
              </Text>
            </View>
          </AnimatedSubTabPane>

          {/* Unified Single Attribution Bar */}
          <View style={styles.attributionBlock}>
            <View style={[styles.attribHeader, { marginBottom: 10 }]}>
              <Text style={[styles.eyebrow, { color: palette.textMuted, marginBottom: 0 }]}>
                {hc.whyTitle}
              </Text>
              {attribution?.capturePct != null ? (
                <Text style={[styles.captureBadgeText, TABULAR_NUMS, { color: palette.positiveColor }]}>
                  {attribution.capturePct}% {hc.targetMet}
                </Text>
              ) : null}
            </View>

            <View style={styles.attribUnifiedBar}>
              <View style={styles.attribSegCell}>
                <Text style={[styles.attribTitle, { color: "#0369A1" }]} numberOfLines={1}>
                  {hc.cloudsRain}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={54} height={17} borderRadius={5} style={{ marginTop: 4 }} />
                ) : (
                  <Text style={[styles.attribVal, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    -{attribution?.weatherLossKwh?.toFixed(1) ?? "0.0"} kWh
                  </Text>
                )}
                <Text style={[styles.attribSub, TABULAR_NUMS, { color: palette.textMuted }]} numberOfLines={1}>
                  {attribution?.cloudRainDays ?? 0} {hc.cloudyDaysShort}
                </Text>
              </View>

              <View style={styles.attribSegSep} />

              <View style={styles.attribSegCell}>
                <Text style={[styles.attribTitle, { color: palette.solarGoldColor }]} numberOfLines={1}>
                  {hc.dustHaze}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={54} height={17} borderRadius={5} style={{ marginTop: 4 }} />
                ) : (
                  <Text style={[styles.attribVal, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    -{attribution?.dustFogLossKwh?.toFixed(1) ?? "0.0"} kWh
                  </Text>
                )}
                <Text style={[styles.attribSub, TABULAR_NUMS, { color: palette.textMuted }]} numberOfLines={1}>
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
                  <Text style={[styles.attribVal, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    -{attribution!.outageLossKwh.toFixed(1)} kWh
                  </Text>
                ) : (
                  <Text style={[styles.attribVal, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    {attribution?.optimalDays ?? 0} {hc.daysUnit}
                  </Text>
                )}
                <Text style={[styles.attribSub, TABULAR_NUMS, { color: palette.textMuted }]} numberOfLines={1}>
                  {attribution?.daysCount ?? 0} {hc.auditedShort}
                </Text>
              </View>
            </View>
          </View>
        </ShimmerHost>
      </ScrollView>
    </AtmosphericBackground>
  );
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 18, paddingBottom: 118 },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  title: { fontSize: 24, fontWeight: "700", letterSpacing: -0.6 },
  subtitle: { fontSize: 13, marginTop: 2, fontWeight: "500" },
  segWrap: { marginBottom: 16 },
  dateStepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  dateTitle: { fontSize: 15, fontWeight: "600", letterSpacing: -0.2 },
  chartSurface: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.07)",
    paddingTop: 16,
    paddingBottom: 12,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
  },
  chartSkeletonWrap: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  scrubRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  scrubTime: { fontSize: 11.5, fontWeight: "600" },
  scrubValues: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    marginTop: 2,
    gap: 8,
  },
  scrubActual: { fontSize: 21, fontWeight: "700", letterSpacing: -0.5 },
  scrubExpected: { fontSize: 12, fontWeight: "600" },
  matchLabel: { fontSize: 9.5, fontWeight: "700", letterSpacing: 0.5 },
  matchPct: { fontSize: 19, fontWeight: "700" },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  legendItems: { flexDirection: "row", alignItems: "center" },
  legendText: { fontSize: 11.5, fontWeight: "600" },
  overlayToggles: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  toggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  toggleBtnText: {
    fontSize: 11,
    fontWeight: "700",
  },
  openSummaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  compactTotalsBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 11,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  compactTotalItem: {
    fontSize: 11,
    fontWeight: "500",
    flexShrink: 1,
  },
  summaryCol: {
    flex: 1,
    paddingHorizontal: 4,
  },
  sumLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 5,
  },
  sumDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  sumLabel: { fontSize: 9.5, fontWeight: "700", letterSpacing: 0.4, flexShrink: 1 },
  sumVal: { fontSize: 17.5, fontWeight: "800", letterSpacing: -0.4 },
  sumUnit: { fontSize: 11, fontWeight: "600" },
  sumSavedChip: {
    marginTop: 4,
    fontSize: 11,
    fontWeight: "700",
    color: "#059669",
  },
  bestLabelText: {
    marginTop: 4,
    fontSize: 10.5,
    fontWeight: "600",
    color: "#D97706",
  },
  barHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  barHeaderTitle: { fontSize: 15, fontWeight: "700", letterSpacing: -0.2 },
  barHeaderSub: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#059669",
    marginTop: 2,
  },
  selectedBarChip: {
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  barInspectText: { fontSize: 11.5, fontWeight: "700", color: "#B45309" },
  barStageRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingLeft: 12,
    paddingRight: 10,
  },
  barYAxis: {
    width: 28,
    height: 132,
    marginBottom: 22,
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
    bottom: 22,
    height: 132,
    justifyContent: "space-between",
    zIndex: 0,
  },
  barGridLine: {
    width: "100%",
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
  },
  barGridBase: {
    height: 1,
    backgroundColor: "rgba(15, 23, 42, 0.14)",
  },
  avgGuideLine: {
    position: "absolute",
    left: 0,
    right: 0,
    borderBottomWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(5, 150, 105, 0.40)",
  },
  barsFit: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    width: "100%",
    height: 174,
  },
  barsScroll: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 4,
    height: 174,
  },
  barCol: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    marginHorizontal: 1.5,
  },
  barTopSlot: {
    height: 18,
    justifyContent: "flex-end",
    alignItems: "center",
    marginBottom: 2,
  },
  barTopVal: { fontSize: 9.5, fontWeight: "700", color: "#64748B" },
  barTopValSelected: { color: "#D97706", fontWeight: "800" },
  barTopValBest: { color: "#059669", fontWeight: "800" },
  barTrack: {
    height: 132,
    backgroundColor: "rgba(15, 23, 42, 0.045)",
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  barFill: {
    width: "100%",
  },
  barLabel: { fontSize: 10, fontWeight: "600", color: "#64748B", marginTop: 6 },
  barLabelSelected: { color: "#0F172A", fontWeight: "800" },
  barFooterRow: {
    marginTop: 12,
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
    width: 6.5,
    height: 6.5,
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
  },
  attributionBlock: {
    paddingTop: 16,
  },
  attribHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  eyebrow: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.6 },
  captureBadgeText: { fontSize: 11.5, fontWeight: "700" },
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
    marginTop: 4,
    letterSpacing: -0.3,
  },
  attribSub: {
    fontSize: 10.5,
    fontWeight: "500",
    marginTop: 2,
  },
});
