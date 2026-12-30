import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { View, StyleSheet, Animated, RefreshControl } from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { ChevronDown, ChevronRight, X, ZapOff } from "lucide-react-native";
import {
  solarClient,
  ActiveIncident,
  PlantBreakdownItem,
  ThreeDayForecastItem,
} from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import {
  useSolarActions,
  useSolarMeta,
  useSolarOverview,
  useSolarSyncStatus,
} from "../context/SolarAppContext";
import { TabBackInterceptorGate, TabScrollToTopGate } from "../context/TabActiveContext";
import { AnimatedBottomSheet } from "../components/AnimatedBottomSheet";
import { TachometerGauge } from "../components/TachometerGauge";
import { RollingNumber } from "../components/RollingNumber";
import {
  AnimatedProgressFill,
  AppleSegmentedControl,
  configureNextEase,
  IosRowPressable,
  scrollAnimatedToTop,
  SpringPressable,
} from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { OfflineRetryCard } from "../components/OfflineRetryCard";
import { showSolarToast } from "../components/SolarToastHud";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import {
  DuotoneDropletIcon,
  DuotoneSolarSystemIcon,
  DuotoneWeatherIcon,
  MiniSolarCurvePreview,
} from "../components/SolarDuotoneIcons";
import {
  SKY_LABELS_BY_LANG,
  localizeCleanLabel,
  localizeWeatherCondition,
} from "../i18n/solarCopy";
import {
  EffectiveAtmosphereMode,
  SKY_STAGE_THEMES,
  TABULAR_NUMS,
  UX_SPACE,
  getAtmospherePalette,
  getHomeStageTheme,
  getTabTopPadding,
  normalizeAtmosphereMode,
} from "../theme/solarTheme";

interface CockpitScreenProps {
  onNavigateHistory: () => void;
  onNavigateDiagnostics?: () => void;
  onNavigateSavings?: () => void;
  onOpenContextSwitcher: () => void;
  onOpenLinkAccount: () => void;
  onHeaderLightChange?: (isLight: boolean) => void;
}

function resolveIncidentTitle(inc: ActiveIncident, lang: "en" | "hi"): string {
  return (
    (lang === "hi"
      ? inc.titleHi || inc.title || inc.titleEn
      : inc.titleEn || inc.title || inc.titleHi) || ""
  ).trim();
}

function formatCompactKwh(val: number, precisionSmall = false): string {
  if (!Number.isFinite(val) || val <= 0) return "0";
  if (precisionSmall && val < 10) return val.toFixed(2);
  return val >= 100 ? Math.round(val).toString() : val.toFixed(1);
}

function formatPlantDisplayName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Solar Plant";
  return /^[a-z]/.test(trimmed)
    ? `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`
    : trimmed;
}

function formatCompactWashSummary(
  dateText: string,
  prefix: string,
  lang: "en" | "hi"
): string {
  const clean = dateText.trim();
  if (!clean) return prefix;
  const parenMatch = clean.match(/^(.+?)\s*\(([^)]+)\)$/);
  if (lang === "en" && parenMatch) {
    const baseDate = parenMatch[1].trim();
    const relRaw = parenMatch[2].trim();
    if (/^today$/i.test(relRaw) || /^0\s*d(?:ays?)?\s*ago$/i.test(relRaw)) {
      return `${prefix} today · ${baseDate}`;
    }
    if (/^yesterday$/i.test(relRaw) || /^1\s*d(?:ay)?\s*ago$/i.test(relRaw)) {
      return `${prefix} yesterday · ${baseDate}`;
    }
    const daysMatch = relRaw.match(/^(\d+)\s*days?\s*ago$/i) || relRaw.match(/^(\d+)\s*d\s*ago$/i);
    if (daysMatch) return `${prefix} ${daysMatch[1]}d ago · ${baseDate}`;
    return `${prefix} · ${baseDate} (${relRaw})`;
  }
  return `${prefix} · ${clean}`;
}

function formatShortCondition(raw: string, lang: "en" | "hi"): string {
  return localizeWeatherCondition(raw, lang)
    .replace(/^(Mainly |Partly )/, "")
    .replace(/\s*·\s*/g, " ");
}

function getForecastMode(item: ThreeDayForecastItem): EffectiveAtmosphereMode {
  const c = String(item.condition || "").toLowerCase();
  const type = String(item.conditionType || "").toLowerCase();
  if (
    (item.rainProbPct ?? 0) >= 45 ||
    type.includes("rain") ||
    type.includes("shower") ||
    c.includes("rain") ||
    c.includes("drizzle")
  ) {
    return "rainy";
  }
  if (type === "cloudy" || c.includes("overcast")) return "cloudy";
  if (type === "partly_cloudy" || c.includes("partly") || c.includes("cloud")) {
    return "partly_cloudy";
  }
  return "sunny";
}

const CockpitBootShimmerHost = React.memo<{
  isBootstrapping: boolean;
  isDark: boolean;
  isForeground: boolean;
  style?: any;
  children: React.ReactNode;
}>(({ isBootstrapping, isDark, isForeground, style, children }) => {
  const { isOffline } = useSolarSyncStatus();
  return (
    <ShimmerHost
      isDark={isDark}
      active={isBootstrapping && !isOffline && isForeground}
      style={style}
    >
      {children}
    </ShimmerHost>
  );
});

const CockpitAutoSyncNotice = React.memo<{
  isBootstrapping: boolean;
  cardBg: string;
  textMuted: string;
  loadFailedHint: string;
  autoUpdatingHint: string;
  waitingNetworkHint: string;
  retryLabel: string;
  onRetry: () => void;
}>(
  ({
    isBootstrapping,
    cardBg,
    textMuted,
    loadFailedHint,
    autoUpdatingHint,
    waitingNetworkHint,
    retryLabel,
    onRetry,
  }) => {
    const { isOffline, isDeviceOffline, isSyncing } = useSolarSyncStatus();
    if (!isBootstrapping || !isOffline) return null;
    return (
      <OfflineRetryCard
        message={`${loadFailedHint} ${isDeviceOffline ? waitingNetworkHint : autoUpdatingHint}`}
        retryLabel={retryLabel}
        onRetry={onRetry}
        busy={isSyncing}
        cardBg={cardBg}
        textMuted={textMuted}
      />
    );
  }
);

export const CockpitScreen: React.FC<CockpitScreenProps> = React.memo(
  ({
    onNavigateHistory,
    onNavigateDiagnostics,
    onNavigateSavings,
    onOpenContextSwitcher,
    onOpenLinkAccount,
    onHeaderLightChange,
  }) => {
    const {
      user,
      activeContext,
      isForeground,
      atmosphereMode,
      isAtmospherePreview,
      activeIncidents,
    } = useSolarMeta();
    const overview = useSolarOverview();
    const { invalidateAndSyncAll, setActiveContext, registerBackInterceptor } = useSolarActions();
    const { isOffline } = useSolarSyncStatus();
    const { lang, copy } = useAppLanguage();
    const c = copy.cockpit;
    const gCopy = copy.gauge;
    const insets = useSafeAreaInsets();

    const [cleaningSaving, setCleaningSaving] = useState(false);
    const [washSheetOpen, setWashSheetOpen] = useState(false);
    const [alertsExpanded, setAlertsExpanded] = useState(false);
    const [pullRefreshing, setPullRefreshing] = useState(false);

    const scrollRef = useRef<any>(null);
    const scrollY = useRef(new Animated.Value(0)).current;
    const isScrolledPastRef = useRef(false);
    const lastEmittedHeaderLightRef = useRef<boolean | null>(null);

    const handleScrollTop = useCallback(() => {
      scrollAnimatedToTop(scrollRef);
    }, []);

    const handlePullRefresh = useCallback(async () => {
      setPullRefreshing(true);
      triggerHaptic("light");
      try {
        await invalidateAndSyncAll(true);
        triggerHaptic("success");
        showSolarToast({
          message: lang === "hi" ? "लाइव डेटा अपडेट हुआ" : "Live data synced",
          tone: "success",
          durationMs: 2000,
        });
      } catch {
        triggerHaptic("error");
      } finally {
        setPullRefreshing(false);
      }
    }, [invalidateAndSyncAll, lang]);

    const handleScroll = useMemo(
      () =>
        Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        }),
      [scrollY]
    );

    const isNight = overview?.systemStatus?.isNight ?? false;
    const resolvedMode: EffectiveAtmosphereMode = normalizeAtmosphereMode(
      atmosphereMode || (isNight ? "night" : "sunny")
    );
    const palette = useMemo(() => getAtmospherePalette(resolvedMode), [resolvedMode]);
    const homeTheme = useMemo(() => getHomeStageTheme(resolvedMode), [resolvedMode]);
    const skySpec = SKY_STAGE_THEMES[resolvedMode];
    const skyLabels = SKY_LABELS_BY_LANG[lang][resolvedMode];

    useEffect(() => {
      if (!onHeaderLightChange) return;
      const emit = () => {
        const next = homeTheme.isLightSky || isScrolledPastRef.current;
        if (lastEmittedHeaderLightRef.current !== next) {
          lastEmittedHeaderLightRef.current = next;
          onHeaderLightChange(next);
        }
      };
      emit();
      const subId = scrollY.addListener(({ value }) => {
        isScrolledPastRef.current = value >= 214;
        emit();
      });
      return () => scrollY.removeListener(subId);
    }, [scrollY, onHeaderLightChange, homeTheme.isLightSky]);

    const runCleanForTarget = useCallback(
      async (targetSid?: string) => {
        if (cleaningSaving) return;
        setCleaningSaving(true);
        const ok = await solarClient.cleanPanels(undefined, "Washed panels today", "add", targetSid);
        setCleaningSaving(false);
        if (ok) {
          triggerHaptic("success");
          await invalidateAndSyncAll(false);
          showSolarToast({
            message: lang === "hi" ? "पैनल धुलाई सेव हुई" : "Panel wash logged",
            tone: "success",
            actionLabel: lang === "hi" ? "पूर्ववत" : "Undo",
            onAction: async () => {
              const undone = await solarClient.cleanPanels(undefined, "Undo wash", "remove", targetSid);
              if (undone) {
                triggerHaptic("selection");
                await invalidateAndSyncAll(false);
                showSolarToast({
                  message: lang === "hi" ? "धुलाई हटाई गई" : "Wash entry removed",
                  tone: "info",
                  durationMs: 2200,
                });
              }
            },
          });
        } else {
          triggerHaptic("error");
          showSolarToast({ message: c.washSyncErr, tone: "error" });
        }
      },
      [cleaningSaving, c.washSyncErr, invalidateAndSyncAll, lang]
    );

    const handleLogClean = useCallback(() => {
      const washTargets = overview?.washTargets || [];
      if (activeContext === "combined" && washTargets.length >= 2) {
        triggerHaptic("light");
        setWashSheetOpen(true);
        return;
      }

      void runCleanForTarget(activeContext !== "combined" ? activeContext : undefined);
    }, [activeContext, overview?.washTargets, runCleanForTarget]);

    const headerTitle = formatPlantDisplayName(
      overview?.meta?.plantName || user.plantName || "Solar Plant"
    );
    const isBootstrapping = !overview;
    const isEstimatedDay = !isNight && overview?.meta?.dataState === "ESTIMATED";

    const todayKwh = overview ? formatCompactKwh(overview.energy.todayKwh, true) : "0";
    const monthKwh = overview ? formatCompactKwh(overview.energy.monthKwh) : "0";
    const lifetimeKwh = overview ? formatCompactKwh(overview.energy.lifetimeKwh) : "0";

    const todaySaved = overview ? overview.energy.todaySavingsInr.toLocaleString("en-IN") : "0";
    const monthSaved = overview ? overview.energy.monthSavingsInr.toLocaleString("en-IN") : "0";
    const lifetimeSaved = overview ? overview.energy.lifetimeSavingsInr.toLocaleString("en-IN") : "0";

    const connectedModules = useMemo<PlantBreakdownItem[]>(() => {
      if (overview?.plantsBreakdown && overview.plantsBreakdown.length > 0) {
        return overview.plantsBreakdown;
      }
      return (user.plants || []).map((p) => ({
        stationId: p.stationId,
        plantName: p.plantName,
        username: p.username || user.username,
        capacityKwp: p.capacityKwp,
        liveKw: 0,
        todayKwh: 0,
        monthKwh: 0,
        lifetimeKwh: 0,
        specificYieldToday: 0,
        cleanlinessScorePct: 100,
        isOnline: false,
        lastUpdateDate: copy.common.connecting,
      }));
    }, [overview?.plantsBreakdown, user.plants, user.username, copy.common.connecting]);

    const visibleIncidents = useMemo(
      () =>
        (activeIncidents || []).filter(
          (inc) => resolveIncidentTitle(inc, lang).length > 0
        ),
      [activeIncidents, lang]
    );
    const isMultiSystem =
      connectedModules.length > 1 || (user.plants?.length || 1) > 1;

    const threeDayItems = useMemo<ThreeDayForecastItem[]>(() => {
      const list = overview?.forecast?.threeDayHorizon || [];
      if (list.length > 0) return list.slice(0, 3);
      if (overview?.forecast?.tomorrowExpectedKwh != null) {
        return [
          {
            date: c.tomorrow,
            expectedKwh: overview.forecast.tomorrowExpectedKwh,
            condition: overview.forecast.tomorrowCondition || "Clear Sky",
          },
        ];
      }
      return [];
    }, [overview?.forecast, c.tomorrow]);

    const alertBanner = overview?.alertBanner || null;
    const showGridCutOnly = alertBanner?.type === "grid_cut";
    const prevGridCutRef = useRef(showGridCutOnly);
    useEffect(() => {
      if (prevGridCutRef.current !== showGridCutOnly) {
        prevGridCutRef.current = showGridCutOnly;
        configureNextEase("ease");
      }
    }, [showGridCutOnly]);

    const weeklyLossInr = overview?.panelHygiene?.weeklyLossInr ?? 0;
    const powerLossPct = overview?.panelHygiene?.powerLossPct ?? 0;
    const rainHold = overview?.panelHygiene?.rainHold || null;

    const washSummaryLine = useMemo(() => {
      if (!overview?.panelHygiene) return "";
      if (!overview.isCombined && overview.panelHygiene.washConfigured === false) {
        return c.logFirstWash;
      }
      const dateText = localizeCleanLabel(overview.panelHygiene.lastCleanLabel, lang);
      if (rainHold) {
        return `${dateText} · ${c.rainHoldPrefix} ${localizeCleanLabel(rainHold.shortLabel, lang)}`;
      }
      return formatCompactWashSummary(dateText, c.lastWashedPrefix, lang);
    }, [
      overview?.isCombined,
      overview?.panelHygiene,
      lang,
      rainHold,
      c.logFirstWash,
      c.lastWashedPrefix,
      c.rainHoldPrefix,
    ]);

    // Weather HUD strip metrics (zero truncation)
    const wxTemp = isAtmospherePreview && isNight && resolvedMode !== "night"
      ? skySpec.sampleTempC
      : overview?.weather?.tempC;
    const wxCond = isAtmospherePreview
      ? skyLabels.defaultCondition
      : localizeWeatherCondition(overview?.weather?.condition, lang) || skyLabels.defaultCondition;
    const wxHumidity = isAtmospherePreview && isNight && resolvedMode !== "night"
      ? skySpec.sampleHumidity
      : overview?.weather?.humidityPct;
    const wxWind = isAtmospherePreview && isNight && resolvedMode !== "night"
      ? skySpec.sampleWind
      : overview?.weather?.windKmh;
    const wxSun = resolvedMode === "night"
      ? 0
      : isAtmospherePreview && isNight
      ? skySpec.sampleDni
      : overview?.weather?.sunStrengthWm2;
    const wxAqi = overview?.weather?.usAqi;

    const aqiStyle = useMemo(() => {
      if (wxAqi == null) {
        return {
          bg: "#F1F5F9",
          ink: homeTheme.textMuted,
          label: `${gCopy.airLabel} --`,
        };
      }
      const rounded = Math.round(wxAqi);
      if (rounded <= 80) {
        return {
          bg: "#ECFDF5",
          ink: "#047857",
          label: `${gCopy.airLabel} ${rounded}`,
        };
      }
      if (rounded <= 160) {
        return {
          bg: "#FEF3C7",
          ink: "#B45309",
          label: `${gCopy.airLabel} ${rounded}`,
        };
      }
      return {
        bg: "#FEE2E2",
        ink: "#B91C1C",
        label: `${gCopy.airLabel} ${rounded}`,
      };
    }, [wxAqi, homeTheme.textMuted, gCopy]);

    const topPad = getTabTopPadding(insets.top);
    const headerSolidEnd = topPad + 50;
    const headerBackdropHeight = headerSolidEnd + 24;
    const headerSolidLocation = Number((headerSolidEnd / headerBackdropHeight).toFixed(3));

    const lightHeaderProgress = scrollY.interpolate({
      inputRange: [180, 248],
      outputRange: [0, 1],
      extrapolate: "clamp",
    });

    const skyHeaderOpacity = scrollY.interpolate({
      inputRange: [180, 248],
      outputRange: [1, 0],
      extrapolate: "clamp",
    });

    const heroParallaxOpacity = scrollY.interpolate({
      inputRange: [0, 105],
      outputRange: [1, 0],
      extrapolate: "clamp",
    });

    const heroParallaxTranslateY = scrollY.interpolate({
      inputRange: [0, 120],
      outputRange: [0, 34],
      extrapolate: "clamp",
    });

    const heroParallaxScale = scrollY.interpolate({
      inputRange: [0, 120],
      outputRange: [1, 0.94],
      extrapolate: "clamp",
    });

    const statusDotColor = showGridCutOnly
      ? "#EF4444"
      : isOffline || isEstimatedDay || overview?.meta?.dataState === "CACHED"
      ? "#D97706"
      : resolvedMode === "night"
      ? "#818CF8"
      : "#10B981";

    const wxTileTint =
      resolvedMode === "night"
        ? { bg: "#EEF2FF", ink: "#4F46E5" }
        : resolvedMode === "rainy" ||
          resolvedMode === "showers" ||
          resolvedMode === "snow" ||
          resolvedMode === "thunderstorm"
        ? { bg: "#E0F2FE", ink: "#0284C7" }
        : resolvedMode === "hazy"
        ? { bg: "#FFF7ED", ink: "#EA580C" }
        : resolvedMode === "sunset"
        ? { bg: "#FFF1F2", ink: "#E11D48" }
        : resolvedMode === "partly_cloudy"
        ? { bg: "#ECFDF5", ink: "#059669" }
        : resolvedMode === "cloudy"
        ? { bg: "#F1F5F9", ink: "#475569" }
        : { bg: "#FFFBEB", ink: "#D97706" };

    return (
      <View style={[styles.screenRoot, { backgroundColor: homeTheme.bodyBg }]}>
        <TabScrollToTopGate tabId="cockpit" onScrollTop={handleScrollTop} />
        <TabBackInterceptorGate
          enabled={washSheetOpen}
          register={registerBackInterceptor}
          onBack={() => {
            setWashSheetOpen(false);
            return true;
          }}
        />
        {/* Top Pull-Down Overscroll Backdrop Matching Hero Sky */}
        <View
          pointerEvents="none"
          style={[styles.overscrollTopBackdrop, { backgroundColor: homeTheme.mistSolid }]}
        />

        {/* Pinned Top Header: Transparent Over Weather Sky -> Soft #F4F6FA Veil Over Cards */}
        <View
          pointerEvents="box-none"
          style={[styles.pinnedHeader, { paddingTop: topPad }]}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              styles.headerMistWrap,
              { height: headerBackdropHeight, opacity: lightHeaderProgress },
            ]}
          >
            <LinearGradient
              colors={["rgba(244, 246, 250, 0.99)", "rgba(244, 246, 250, 0.96)", homeTheme.bodyFade]}
              locations={[0, headerSolidLocation, 1]}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>

          <View style={styles.headerTopRow}>
            <SpringPressable
              onPress={onOpenContextSwitcher}
              hitSlop={8}
              accessibilityLabel={`${headerTitle} · ${copy.modals.selectSystem}`}
              containerStyle={styles.plantPillWrap}
              style={[
                styles.plantGlassPill,
                !isMultiSystem && { paddingRight: 16 },
              ]}
            >
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.pillSkySurface,
                  {
                    backgroundColor: homeTheme.skyPillBg,
                    borderColor: homeTheme.skyPillBorder,
                    opacity: skyHeaderOpacity,
                  },
                ]}
              />
              <Animated.View
                pointerEvents="none"
                style={[styles.pillLightSurface, { opacity: lightHeaderProgress }]}
              />
              <View style={[styles.liveDot, { backgroundColor: statusDotColor }]} />
              <View style={styles.pillTextStack}>
                <Animated.View style={{ opacity: skyHeaderOpacity }}>
                  <Text
                    style={[styles.plantPillText, { color: homeTheme.skyPillInk }]}
                    numberOfLines={1}
                  >
                    {headerTitle}
                  </Text>
                </Animated.View>
                <Animated.View
                  pointerEvents="none"
                  style={[styles.pillTextOverlay, { opacity: lightHeaderProgress }]}
                >
                  <Text style={[styles.plantPillText, { color: "#0F172A" }]} numberOfLines={1}>
                    {headerTitle}
                  </Text>
                </Animated.View>
              </View>
              {isMultiSystem ? (
                <View style={styles.chevStack}>
                  <Animated.View style={{ opacity: skyHeaderOpacity }}>
                    <ChevronDown size={14} color={homeTheme.skyPillMutedInk} />
                  </Animated.View>
                  <Animated.View
                    pointerEvents="none"
                    style={[StyleSheet.absoluteFill, { opacity: lightHeaderProgress }]}
                  >
                    <ChevronDown size={14} color="#0F172A" />
                  </Animated.View>
                </View>
              ) : null}
            </SpringPressable>

            <LanguageSwitchPill
              compact
              variant="glass"
              isDark={homeTheme.isDarkBody}
              lightBlend={lightHeaderProgress}
              isLightSky={homeTheme.isLightSky}
              skySurfaceBg={homeTheme.skyPillBg}
              skyBorderColor={homeTheme.skyPillBorder}
            />
          </View>
        </View>

        <Animated.ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={handleScroll}
          refreshControl={
            <RefreshControl
              refreshing={pullRefreshing}
              onRefresh={handlePullRefresh}
              tintColor={homeTheme.isLightSky ? homeTheme.heroPrimaryInk : "#FFFFFF"}
              colors={["#2563EB"]}
              progressBackgroundColor="#FFFFFF"
              progressViewOffset={topPad + 12}
            />
          }
        >
          {/* Edge-to-Edge Colored Hero Sky Stage + Curved Bridge Seam Behind Row 4 */}
          <LinearGradient
            colors={homeTheme.stageGradient}
            locations={[0, 0.55, 1]}
            start={{ x: 0.05, y: 0 }}
            end={{ x: 0.95, y: 1 }}
            style={[styles.heroStage, { paddingTop: topPad + 48 }]}
          >
            {/* Wide Soft Radial Ambient Spotlight Behind Gauge */}
            <View pointerEvents="none" style={styles.heroGlowWrap}>
              <Svg width="100%" height="100%" preserveAspectRatio="none">
                <Defs>
                  <RadialGradient id={`homeStageGlow_${resolvedMode}`} cx="50%" cy="38%" r="54%">
                    <Stop
                      offset="0%"
                      stopColor={homeTheme.glowHex}
                      stopOpacity={String(homeTheme.glowOpacity)}
                    />
                    <Stop offset="100%" stopColor={homeTheme.glowHex} stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Rect
                  x="0"
                  y="0"
                  width="100%"
                  height="100%"
                  fill={`url(#homeStageGlow_${resolvedMode})`}
                />
              </Svg>
            </View>

            {/* Parallax Group (Rows 2, 2-ID Toggle & Row 3 Open 180° Semicircle Gauge) */}
            <Animated.View
              style={{
                opacity: heroParallaxOpacity,
                transform: [
                  { translateY: heroParallaxTranslateY },
                  { scale: heroParallaxScale },
                ],
              }}
            >
              {/* Row 2: Optional Compact Alert Pill (Strictly hidden when healthy/empty) */}
              {(showGridCutOnly && alertBanner) || visibleIncidents.length > 0 ? (
                <View style={styles.noticeClusterWrap}>
                  {showGridCutOnly && alertBanner ? (
                    <SpringPressable
                      onPress={onNavigateDiagnostics}
                      disabled={!onNavigateDiagnostics}
                      style={[
                        styles.glassNoticeBar,
                        {
                          backgroundColor: homeTheme.noticeCritBg,
                          borderColor: homeTheme.noticeCritBorder,
                        },
                      ]}
                    >
                      <ZapOff
                        size={13}
                        color={homeTheme.noticeCritIcon}
                        style={{ marginRight: 7 }}
                      />
                      <Text
                        style={[styles.glassNoticeText, { color: homeTheme.noticeCritInk }]}
                        numberOfLines={1}
                      >
                        {alertBanner?.headline || c.gridCutHeadline} ·{" "}
                        {localizeCleanLabel(alertBanner.timeLabel, lang)}
                      </Text>
                      {onNavigateDiagnostics ? (
                        <ChevronRight size={14} color={homeTheme.noticeCritIcon} />
                      ) : null}
                    </SpringPressable>
                  ) : (
                    <SpringPressable
                      onPress={() => {
                        if (visibleIncidents.length > 1) {
                          configureNextEase("snappy");
                          setAlertsExpanded((v) => !v);
                        } else if (onNavigateDiagnostics) {
                          onNavigateDiagnostics();
                        }
                      }}
                      style={[
                        styles.glassNoticeBar,
                        {
                          backgroundColor: homeTheme.noticeWarnBg,
                          borderColor: homeTheme.noticeWarnBorder,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.smallDot,
                          {
                            backgroundColor:
                              visibleIncidents[0].severity === "critical"
                                ? homeTheme.noticeCritIcon
                                : homeTheme.noticeWarnDot,
                            marginRight: 8,
                          },
                        ]}
                      />
                      <Text
                        style={[styles.glassNoticeText, { color: homeTheme.noticeWarnInk }]}
                        numberOfLines={1}
                      >
                        {connectedModules.length > 1 && visibleIncidents[0].plantName
                          ? `${visibleIncidents[0].plantName}: `
                          : ""}
                        {resolveIncidentTitle(visibleIncidents[0], lang)}
                      </Text>
                      {visibleIncidents.length > 1 ? (
                        <View
                          style={[
                            styles.noticeCountPill,
                            { backgroundColor: homeTheme.noticeWarnBadgeBg },
                          ]}
                        >
                          <Text
                            style={[styles.noticeCountText, { color: homeTheme.noticeWarnInk }]}
                          >
                            +{visibleIncidents.length - 1}
                          </Text>
                        </View>
                      ) : onNavigateDiagnostics ? (
                        <ChevronRight size={14} color={homeTheme.noticeWarnChevron} />
                      ) : null}
                    </SpringPressable>
                  )}

                  {!showGridCutOnly && alertsExpanded && visibleIncidents.length > 1
                    ? visibleIncidents.slice(1).map((inc) => (
                        <SpringPressable
                          key={inc.incidentId}
                          onPress={onNavigateDiagnostics}
                          disabled={!onNavigateDiagnostics}
                          style={[
                            styles.glassNoticeBar,
                            {
                              marginTop: 5,
                              opacity: 0.92,
                              backgroundColor: homeTheme.noticeWarnBg,
                              borderColor: homeTheme.noticeWarnBorder,
                            },
                          ]}
                        >
                          <View
                            style={[
                              styles.smallDot,
                              {
                                backgroundColor:
                                  inc.severity === "critical"
                                    ? homeTheme.noticeCritIcon
                                    : homeTheme.noticeWarnDot,
                                marginRight: 8,
                              },
                            ]}
                          />
                          <Text
                            style={[styles.glassNoticeText, { color: homeTheme.noticeWarnInk }]}
                            numberOfLines={1}
                          >
                            {connectedModules.length > 1 && inc.plantName ? `${inc.plantName}: ` : ""}
                            {resolveIncidentTitle(inc, lang)}
                          </Text>
                          {onNavigateDiagnostics ? (
                            <ChevronRight size={14} color={homeTheme.noticeWarnChevron} />
                          ) : null}
                        </SpringPressable>
                      ))
                    : null}
                </View>
              ) : null}

              {/* Dual/Multi-ID Centered Gliding Capsule Switcher Bar */}
              {isMultiSystem && user.plants && user.plants.length >= 2 ? (
                <View style={styles.dualSegWrap}>
                  <AppleSegmentedControl
                    variant="glass"
                    glassTrackBg={homeTheme.segTrackBg}
                    glassTrackBorder={homeTheme.segTrackBorder}
                    glassActiveInk={homeTheme.segActiveInk}
                    glassInactiveInk={homeTheme.segInactiveInk}
                    options={[
                      { id: "combined", label: `${c.allShort} (${user.plants.length})` },
                      ...user.plants.slice(0, 3).map((pl) => ({
                        id: pl.stationId,
                        label: formatPlantDisplayName(pl.plantName),
                      })),
                    ]}
                    selectedId={activeContext}
                    onSelect={setActiveContext}
                  />
                </View>
              ) : null}

              {/* Row 3: Clean Open 180° Semicircle Gauge */}
              <TachometerGauge
                currentKw={overview?.liveDial.currentPowerKw ?? 0}
                peakKw={overview?.liveDial.peakTodayKw ?? 0}
                peakTimeLabel={overview?.liveDial.peakTodayTime ?? "--"}
                expectedKwNow={overview?.liveDial.expectedPowerNowKw ?? 0}
                performanceRatioPct={overview?.liveDial.performanceRatioPct ?? 0}
                maxCapacityKwp={overview?.meta.capacityKwp ?? user.capacityKwp ?? 3.0}
                isGenerating={overview?.systemStatus.isGenerating ?? false}
                isNight={isNight}
                dataState={overview?.meta.dataState ?? "UNAVAILABLE"}
                isCombined={overview?.isCombined ?? false}
                plantCount={overview?.plantCount ?? 1}
                palette={palette}
                atmosphereMode={atmosphereMode}
                homeTheme={homeTheme}
                sunriseLabel={overview?.meta.sunriseLabel}
                sunsetLabel={overview?.meta.sunsetLabel}
                lastUpdateDate={overview?.meta.lastUpdateDate}
                weather={overview?.weather}
                loading={isBootstrapping}
                isPreview={isAtmospherePreview}
                active={isForeground}
              />
            </Animated.View>

            {/* Row 4 Bridge Wrapper: Top Half Over Sky Gradient, Bottom Half Over Subtle 14dp Curved Body Canvas */}
            <View style={styles.seamBridgeOuter}>
              <View
                pointerEvents="none"
                style={[styles.seamSheetHorizon, { backgroundColor: homeTheme.bodyBg }]}
              />
              <View
                style={[
                  styles.kpiBridgeCard,
                  {
                    backgroundColor: homeTheme.cardBg,
                  },
                ]}
              >
                <View style={styles.kpiBridgeRow}>
                  <IosRowPressable
                    onPress={onNavigateHistory}
                    accessibilityLabel={c.graphCardTitle}
                    style={styles.kpiHistoryZone}
                  >
                    <View style={styles.kpiCol}>
                      <Text style={[styles.kpiLabel, { color: homeTheme.textMuted }]} numberOfLines={1}>
                        {c.todayCap}
                      </Text>
                      {isBootstrapping ? (
                        <SkeletonBox width={64} height={18} borderRadius={5} isDark={homeTheme.isDarkBody} />
                      ) : (
                        <>
                          <RollingNumber
                            prefix={isEstimatedDay && (overview?.energy?.todayKwh ?? 0) > 0 ? "~" : ""}
                            value={todayKwh}
                            suffix={` ${c.todayKwhUnit}`}
                            style={[styles.kpiVal, { color: homeTheme.textPrimary }]}
                            suffixStyle={[styles.kpiUnit, { color: homeTheme.textMuted }]}
                          />
                          <Text
                            style={[styles.kpiSubPos, { color: homeTheme.positiveInk }]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.82}
                          >
                            +₹{todaySaved} {c.savedWord}
                          </Text>
                        </>
                      )}
                    </View>

                    <View style={[styles.kpiSep, { backgroundColor: homeTheme.hairline }]} />

                    <View style={styles.kpiCol}>
                      <Text style={[styles.kpiLabel, { color: homeTheme.textMuted }]} numberOfLines={1}>
                        {c.monthCap}
                      </Text>
                      {isBootstrapping ? (
                        <SkeletonBox width={64} height={18} borderRadius={5} isDark={homeTheme.isDarkBody} />
                      ) : (
                        <>
                          <RollingNumber
                            value={monthKwh}
                            suffix={` ${c.todayKwhUnit}`}
                            style={[styles.kpiVal, { color: homeTheme.textPrimary }]}
                            suffixStyle={[styles.kpiUnit, { color: homeTheme.textMuted }]}
                          />
                          <Text
                            style={[styles.kpiSubPos, { color: homeTheme.positiveInk }]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.82}
                          >
                            ₹{monthSaved} {c.savedWord}
                          </Text>
                        </>
                      )}
                    </View>
                  </IosRowPressable>

                  <View style={[styles.kpiSep, { backgroundColor: homeTheme.hairline }]} />

                  <IosRowPressable
                    onPress={onNavigateSavings || onNavigateHistory}
                    accessibilityLabel={c.totalCap}
                    style={styles.kpiSavingsZone}
                  >
                    <View style={styles.kpiCol}>
                      <Text style={[styles.kpiLabel, { color: homeTheme.textMuted }]} numberOfLines={1}>
                        {c.totalCap}
                      </Text>
                      {isBootstrapping ? (
                        <SkeletonBox width={64} height={18} borderRadius={5} isDark={homeTheme.isDarkBody} />
                      ) : (
                        <>
                          <RollingNumber
                            prefix="₹"
                            value={lifetimeSaved}
                            style={[styles.kpiVal, { color: homeTheme.textPrimary }]}
                          />
                          <Text
                            numeric
                            style={[styles.kpiSubMuted, { color: homeTheme.textMuted }]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.82}
                          >
                            {lifetimeKwh} {c.todayKwhUnit}
                          </Text>
                        </>
                      )}
                    </View>
                  </IosRowPressable>
                </View>
              </View>
            </View>
          </LinearGradient>

          {/* Calm Lower Canvas: Uniform 16dp Cards & Aligned 36dp Left Icon Rail */}
          <CockpitBootShimmerHost
            isBootstrapping={isBootstrapping}
            isDark={homeTheme.isDarkBody}
            isForeground={isForeground}
            style={[styles.lowerSheetBody, { backgroundColor: homeTheme.bodyBg }]}
          >
            <CockpitAutoSyncNotice
              isBootstrapping={isBootstrapping}
              cardBg={homeTheme.cardBg}
              textMuted={homeTheme.textMuted}
              loadFailedHint={copy.common.loadFailedHint}
              autoUpdatingHint={copy.common.autoUpdatingHint}
              waitingNetworkHint={copy.common.waitingNetworkHint}
              retryLabel={copy.common.retryBtn}
              onRetry={() => void invalidateAndSyncAll(true)}
            />

            {/* Grouped Card 1: Weather & Panel Care */}
            <View
              style={[
                styles.surfaceCard,
                { backgroundColor: homeTheme.cardBg },
              ]}
            >
              {/* Weather & Air Quality */}
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardIconTitleRow}>
                  <View style={styles.iconRail}>
                    <DuotoneWeatherIcon mode={resolvedMode} color={wxTileTint.ink} size={21} />
                  </View>
                  <View style={styles.wxTempCondRow}>
                    <Text numeric style={[styles.wxTempText, { color: homeTheme.textPrimary }]}>
                      {wxTemp != null ? `${Math.round(wxTemp)}°C` : "--"}
                    </Text>
                    <Text
                      style={[styles.wxCondText, { color: homeTheme.textSecondary }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                    >
                      {wxCond}
                    </Text>
                  </View>
                </View>

                <View style={[styles.aqiPill, { backgroundColor: aqiStyle.bg }]}>
                  <View style={[styles.aqiDot, { backgroundColor: aqiStyle.ink }]} />
                  <Text numeric style={[styles.aqiText, { color: aqiStyle.ink }]} numberOfLines={1}>
                    {aqiStyle.label}
                  </Text>
                </View>
              </View>

              <View style={styles.wxMetricsGrid}>
                <View style={[styles.wxMetricItem, { alignItems: "center" }]}>
                  <Text style={[styles.wxMetricLabel, { color: homeTheme.textMuted }]}>
                    {gCopy.humidity}
                  </Text>
                  <Text numeric style={[styles.wxMetricVal, { color: homeTheme.textPrimary }]}>
                    {wxHumidity != null ? `${Math.round(wxHumidity)}%` : "--"}
                  </Text>
                </View>
                <View style={[styles.wxMetricItem, { alignItems: "center" }]}>
                  <Text style={[styles.wxMetricLabel, { color: homeTheme.textMuted }]}>
                    {gCopy.wind}
                  </Text>
                  <Text numeric style={[styles.wxMetricVal, { color: homeTheme.textPrimary }]}>
                    {wxWind != null ? `${Math.round(wxWind)} km/h` : "--"}
                  </Text>
                </View>
                <View style={[styles.wxMetricItem, { alignItems: "center" }]}>
                  <Text style={[styles.wxMetricLabel, { color: homeTheme.textMuted }]}>
                    {gCopy.sunlight}
                  </Text>
                  <Text numeric style={[styles.wxMetricVal, { color: homeTheme.textPrimary }]}>
                    {wxSun != null ? `${Math.round(wxSun)} W/m²` : "--"}
                  </Text>
                </View>
              </View>

              <View style={[styles.groupDivider, { backgroundColor: homeTheme.hairline }]} />

              {/* Panel Cleaning */}
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardIconTitleRow}>
                  <View style={styles.iconRail}>
                    <DuotoneDropletIcon color={homeTheme.chipInk} size={20} />
                  </View>
                  <View style={styles.cardTextCol}>
                    <Text style={[styles.cardTitle, { color: homeTheme.textPrimary }]} numberOfLines={1}>
                      {c.panelsTitle}
                    </Text>
                    <Text
                      style={[styles.cardSub, { color: homeTheme.textMuted }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                    >
                      {isBootstrapping ? copy.common.connecting : washSummaryLine}
                    </Text>
                  </View>
                </View>

                <SpringPressable
                  onPress={handleLogClean}
                  disabled={cleaningSaving}
                  hitSlop={10}
                  accessibilityLabel={c.logWash}
                >
                  <LinearGradient
                    colors={homeTheme.ctaGradient}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.themeCtaBtn}
                  >
                    <Text style={styles.themeCtaText}>
                      {cleaningSaving ? c.savingWash : c.logWash}
                    </Text>
                  </LinearGradient>
                </SpringPressable>
              </View>

              <View style={styles.cleanMetricRow}>
                {isBootstrapping ? (
                  <>
                    <SkeletonBox width={96} height={20} borderRadius={6} isDark={homeTheme.isDarkBody} />
                    <SkeletonBox width={110} height={14} borderRadius={5} isDark={homeTheme.isDarkBody} />
                  </>
                ) : (
                  <>
                    <View style={styles.cleanPctGroup}>
                      <RollingNumber
                        value={String(overview.panelHygiene.cleanlinessScorePct)}
                        suffix="%"
                        style={[styles.cleanPctNum, { color: homeTheme.textPrimary }]}
                        suffixStyle={[styles.cleanPctNum, { color: homeTheme.textPrimary }]}
                      />
                      <Text style={[styles.cleanPctWord, { color: homeTheme.positiveInk }]}>
                        {c.cleanWord}
                      </Text>
                    </View>
                    <Text style={[styles.dustLossText, { color: homeTheme.textMuted }]} numberOfLines={1}>
                      {c.dustLossPrefix}{" "}
                      <Text numeric>-{Math.round(powerLossPct)}%</Text> · ~
                      <Text numeric>₹{Math.round(weeklyLossInr).toLocaleString("en-IN")}</Text>
                      {c.wkUnit}
                    </Text>
                  </>
                )}
              </View>

              <AnimatedProgressFill
                progress={(overview?.panelHygiene.cleanlinessScorePct ?? 0) / 100}
                height={5}
                borderRadius={3}
                trackColor="rgba(15, 23, 42, 0.07)"
                colors={rainHold ? ["#0EA5E9", "#0284C7"] : ["#10B981", "#059669"]}
                style={{ marginTop: 8 }}
              />
            </View>

            {/* Grouped Card 2: Apple Weather Forecast + Mini Solar Graph Shortcut */}
            <View
              style={[
                styles.surfaceCard,
                { backgroundColor: homeTheme.cardBg, overflow: "hidden" },
              ]}
            >
              <View style={styles.forecastHeader}>
                <Text style={[styles.cardTitle, { color: homeTheme.textPrimary }]}>
                  {c.next3Days}
                </Text>
                <Text style={[styles.forecastSub, { color: homeTheme.textMuted }]}>
                  {c.expectedPower}
                </Text>
              </View>

              {isBootstrapping ? (
                <SkeletonBox width="100%" height={144} borderRadius={12} isDark={homeTheme.isDarkBody} />
              ) : (
                threeDayItems.map((dayItem, idx) => {
                  const showRainWarn = (dayItem.rainProbPct ?? 0) >= 35;
                  const condText = formatShortCondition(dayItem.condition, lang);
                  const maxH = Math.max(1, ...threeDayItems.map((x) => x.expectedKwh));
                  const minH = Math.min(...threeDayItems.map((x) => x.expectedKwh));
                  const floor = minH * 0.35;
                  const fillPct = Math.max(
                    32,
                    Math.min(100, Math.round(((dayItem.expectedKwh - floor) / Math.max(0.5, maxH - floor)) * 100))
                  );
                  const fMode = getForecastMode(dayItem);
                  const fIconColor = showRainWarn ? "#0284C7" : "#D97706";

                  return (
                    <View
                      key={`${dayItem.date}_${idx}`}
                      style={[
                        styles.horizonRow,
                        idx < threeDayItems.length - 1 && {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: homeTheme.hairline,
                        },
                      ]}
                    >
                      <View style={styles.iconRailSmall}>
                        <DuotoneWeatherIcon mode={fMode} color={fIconColor} size={19} />
                      </View>

                      <View style={styles.cardTextCol}>
                        <Text
                          style={[styles.horizonDate, { color: homeTheme.textPrimary }]}
                          numberOfLines={1}
                        >
                          {idx === 0 ? c.tomorrow : localizeCleanLabel(dayItem.date, lang)}
                        </Text>
                        <Text
                          style={[
                            styles.horizonCond,
                            { color: showRainWarn ? "#0369A1" : homeTheme.textMuted },
                          ]}
                          numberOfLines={1}
                        >
                          {showRainWarn ? `${condText} · ${c.rainWord} ${dayItem.rainProbPct}%` : condText}
                        </Text>
                      </View>

                      <View style={styles.horizonBarCol}>
                        <View style={styles.horizonBarTrack}>
                          <LinearGradient
                            colors={showRainWarn ? ["#38BDF8", "#0284C7"] : ["#FBBF24", "#F97316"]}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 0 }}
                            style={[styles.horizonBarFill, { width: `${fillPct}%` }]}
                          />
                        </View>
                      </View>

                      <View style={styles.horizonRightCol}>
                        <RollingNumber
                          prefix="~"
                          value={dayItem.expectedKwh.toFixed(1)}
                          suffix=" kWh"
                          style={[styles.horizonKwh, { color: homeTheme.textPrimary }]}
                          suffixStyle={[styles.horizonUnit, { color: homeTheme.textMuted }]}
                        />
                      </View>
                    </View>
                  );
                })
              )}

              <View
                style={[
                  styles.groupDivider,
                  { backgroundColor: homeTheme.hairline, marginTop: 8, marginBottom: 0, marginHorizontal: -16 },
                ]}
              />

              {/* Integrated Solar Graph & History Shortcut */}
              <IosRowPressable
                onPress={onNavigateHistory}
                style={styles.graphInlineRow}
              >
                <View style={styles.cardIconTitleRow}>
                  <View style={styles.curveBareWrap}>
                    <MiniSolarCurvePreview color="#2563EB" />
                  </View>
                  <View style={styles.cardTextCol}>
                    <Text style={[styles.cardTitle, { color: homeTheme.textPrimary }]} numberOfLines={1}>
                      {c.graphCardTitle}
                    </Text>
                    <Text style={[styles.cardSub, { color: homeTheme.textMuted }]} numberOfLines={1}>
                      {c.graphCardSub}
                    </Text>
                  </View>
                </View>

                <ChevronRight size={17} color="#C7C7CC" />
              </IosRowPressable>
            </View>

            {/* Quiet Apple Utility Row: Clean Solar System(s) */}
            {connectedModules.length <= 1 ? (
              <View style={[styles.surfaceCardClip, { backgroundColor: homeTheme.cardBg }]}>
                <IosRowPressable
                  onPress={onOpenLinkAccount}
                  style={styles.singleSystemRow}
                >
                  <View style={styles.cardIconTitleRow}>
                    <View style={styles.iconRail}>
                      <DuotoneSolarSystemIcon color={homeTheme.positiveInk} size={20} />
                    </View>
                    <View style={styles.cardTextCol}>
                      <Text style={[styles.cardTitle, { color: homeTheme.textPrimary }]} numberOfLines={1}>
                        {c.singleSystemConnected}
                      </Text>
                      <Text style={[styles.cardSub, { color: homeTheme.textMuted }]} numberOfLines={1}>
                        1 {c.addSecondSub} · {(overview?.meta.capacityKwp ?? user.capacityKwp ?? 3.0).toFixed(2)} kWp
                      </Text>
                    </View>
                  </View>

                  <View style={styles.appleDisclosureWrap}>
                    <Text style={styles.appleDisclosureText} numberOfLines={1}>
                      {c.addSecondShort}
                    </Text>
                    <ChevronRight size={16} color="#2563EB" />
                  </View>
                </IosRowPressable>
              </View>
            ) : (
              <View style={[styles.surfaceCardClip, { backgroundColor: homeTheme.cardBg }]}>
                <View style={styles.fleetHeaderRow}>
                  <Text style={[styles.cardTitle, { color: homeTheme.textPrimary }]} numberOfLines={1}>
                    {c.yourSystems} ({overview?.onlineCount ?? 0}/{connectedModules.length})
                  </Text>
                  <SpringPressable
                    onPress={onOpenLinkAccount}
                    style={styles.appleDisclosureWrap}
                  >
                    <Text style={styles.appleDisclosureText}>{c.addId}</Text>
                    <ChevronRight size={14} color="#2563EB" />
                  </SpringPressable>
                </View>

                <View style={styles.fleetListGroup}>
                  {connectedModules.map((p, idx) => {
                    const isFocused = !overview?.isCombined && activeContext === p.stationId;
                    const accentDotColor = idx === 0 ? "#10B981" : "#0284C7";
                    const needsSetup = Boolean(p.setupStatus && !p.setupStatus.isFullyConfigured);
                    return (
                      <IosRowPressable
                        key={p.stationId}
                        onPress={() => setActiveContext(isFocused ? "combined" : p.stationId)}
                        style={[
                          styles.fleetAppleRow,
                          idx < connectedModules.length - 1 && {
                            borderBottomWidth: StyleSheet.hairlineWidth,
                            borderBottomColor: homeTheme.hairline,
                          },
                          isFocused && { backgroundColor: "#F5F8FF" },
                        ]}
                      >
                        <View
                          style={[
                            styles.fleetDot,
                            {
                              backgroundColor: p.isOnline
                                ? accentDotColor
                                : isEstimatedDay
                                ? "#D97706"
                                : "#94A3B8",
                            },
                          ]}
                        />
                        <View style={styles.fleetMainCol}>
                          <View style={styles.fleetNameRow}>
                            <Text
                              style={[styles.fleetName, { color: homeTheme.textPrimary }]}
                              numberOfLines={1}
                            >
                              {formatPlantDisplayName(p.plantName)}
                            </Text>
                            {needsSetup ? (
                              <Text style={[styles.fleetMetaInline, { color: "#D97706" }]}>
                                · {c.setupNeeded}
                              </Text>
                            ) : isFocused ? (
                              <Text style={[styles.fleetMetaInline, { color: homeTheme.positiveInk }]}>
                                · {c.focused}
                              </Text>
                            ) : null}
                          </View>
                          <Text
                            style={[styles.fleetUser, { color: homeTheme.textMuted }]}
                            numberOfLines={1}
                          >
                            {formatCompactKwh(p.todayKwh, true)} {c.todayKwhUnit} ·{" "}
                            {p.capacityKwp.toFixed(1)} kWp
                          </Text>
                        </View>
                        <View style={styles.fleetRight}>
                          <RollingNumber
                            value={p.liveKw.toFixed(2)}
                            suffix=" kW"
                            style={[styles.fleetTileKw, { color: homeTheme.textPrimary }]}
                            suffixStyle={[styles.fleetKwUnit, { color: homeTheme.textMuted }]}
                          />
                        </View>
                      </IosRowPressable>
                    );
                  })}
                </View>
              </View>
            )}
          </CockpitBootShimmerHost>
        </Animated.ScrollView>

        {/* Bottom Dock Fade Scrim So Cards Dissolve Smoothly Behind Floating Pill Bar */}
        <LinearGradient
          colors={[homeTheme.bodyFade, homeTheme.bodyBg]}
          locations={[0, 0.72]}
          pointerEvents="none"
          style={styles.bottomFadeScrim}
        />

        {/* Dual/Multi-ID Panel Wash Selector Bottom Sheet */}
        <AnimatedBottomSheet
          visible={washSheetOpen}
          onClose={() => setWashSheetOpen(false)}
          isDark={false}
        >
          <View style={styles.washSheetHeader}>
            <Text style={styles.washSheetTitle}>{c.washWhichTitle}</Text>
            <SpringPressable
              onPress={() => setWashSheetOpen(false)}
              hitSlop={10}
              accessibilityLabel={copy.common.close}
              style={styles.washSheetCloseBtn}
            >
              <X size={18} color="#475569" />
            </SpringPressable>
          </View>
          <Text style={styles.washSheetSub}>{c.confirmWashMsg}</Text>

          <View style={styles.washSheetList}>
            {(overview?.washTargets || []).map((wt, idx) => (
              <IosRowPressable
                key={wt.stationId}
                haptic="selection"
                onPress={() => {
                  setWashSheetOpen(false);
                  void runCleanForTarget(wt.stationId);
                }}
                style={[styles.washSheetRow, idx > 0 && styles.washSheetRowBorder]}
              >
                <View style={styles.washSheetRowLeft}>
                  <View
                    style={[
                      styles.washSheetDot,
                      { backgroundColor: idx === 0 ? "#10B981" : "#2563EB" },
                    ]}
                  />
                  <Text style={styles.washSheetRowText} numberOfLines={1}>
                    {formatPlantDisplayName(wt.plantName)}
                  </Text>
                </View>
                <ChevronRight size={17} color="#94A3B8" />
              </IosRowPressable>
            ))}
          </View>

          <SpringPressable
            onPress={() => {
              setWashSheetOpen(false);
              void runCleanForTarget("combined");
            }}
            haptic="medium"
            style={styles.washSheetPrimaryWrap}
          >
            <LinearGradient
              colors={["#1E40AF", "#2563EB"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.washSheetPrimaryBtn}
            >
              <Text style={styles.washSheetPrimaryText}>
                {(overview?.washTargets?.length ?? 0) > 2
                  ? lang === "hi"
                    ? "सभी पैनल धोए गए"
                    : "All Panels Washed"
                  : c.washBothBtn}
              </Text>
            </LinearGradient>
          </SpringPressable>
        </AnimatedBottomSheet>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
  },
  overscrollTopBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 360,
  },
  pinnedHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
    paddingHorizontal: 18,
    paddingBottom: 10,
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
    gap: 10,
  },
  plantPillWrap: {
    flex: 1,
    minWidth: 0,
  },
  plantGlassPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    height: 36,
    maxWidth: "100%",
    paddingLeft: 13,
    paddingRight: 13,
    borderRadius: 999,
    overflow: "hidden",
    position: "relative",
    gap: 8,
  },
  pillSkySurface: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    borderColor: "rgba(255, 255, 255, 0.26)",
  },
  pillLightSurface: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderColor: "rgba(15, 23, 42, 0.08)",
  },
  pillTextStack: {
    position: "relative",
    flexShrink: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  pillTextOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: "center",
  },
  chevStack: {
    position: "relative",
    width: 14,
    height: 14,
    marginLeft: 1,
    flexShrink: 0,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  plantPillText: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: "600",
    color: "#FFFFFF",
    letterSpacing: -0.15,
    flexShrink: 1,
    includeFontPadding: false,
    textAlignVertical: "center",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  heroStage: {
    position: "relative",
    overflow: "hidden",
  },
  heroGlowWrap: {
    position: "absolute",
    top: 10,
    left: 0,
    right: 0,
    height: 336,
  },
  noticeClusterWrap: {
    marginHorizontal: 18,
    marginBottom: 8,
  },
  glassNoticeBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  glassNoticeText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#FEF3C7",
    flex: 1,
  },
  noticeCountPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
    backgroundColor: "rgba(255, 255, 255, 0.20)",
    marginLeft: 6,
  },
  noticeCountText: {
    fontSize: 10.5,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  smallDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  dualSegWrap: {
    marginTop: 2,
    marginBottom: 10,
    paddingHorizontal: 18,
    width: "100%",
    maxWidth: 380,
    alignSelf: "center",
  },
  seamBridgeOuter: {
    position: "relative",
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  seamSheetHorizon: {
    position: "absolute",
    top: 44,
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
  },
  kpiBridgeCard: {
    zIndex: 2,
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  kpiBridgeRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  kpiHistoryZone: {
    flex: 2,
    flexDirection: "row",
    alignItems: "stretch",
    paddingLeft: 10,
    paddingVertical: 14,
  },
  kpiSavingsZone: {
    flex: 1,
    alignItems: "stretch",
    justifyContent: "center",
    paddingRight: 10,
    paddingVertical: 14,
  },
  kpiCol: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  kpiSep: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 2,
  },
  kpiLabel: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "500",
    textAlign: "center",
    includeFontPadding: false,
  },
  kpiVal: {
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: -0.35,
  },
  kpiUnit: {
    fontSize: 11,
    fontWeight: "500",
  },
  kpiSubPos: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "500",
    textAlign: "center",
    includeFontPadding: false,
    ...TABULAR_NUMS,
  },
  kpiSubMuted: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "400",
    textAlign: "center",
    includeFontPadding: false,
    ...TABULAR_NUMS,
  },
  lowerSheetBody: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 124,
    gap: 14,
  },
  surfaceCard: {
    borderRadius: 16,
    padding: 16,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.025,
    shadowRadius: 8,
    elevation: 1,
  },
  surfaceCardClip: {
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.025,
    shadowRadius: 8,
    elevation: 1,
  },
  groupDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 14,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  cardIconTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  iconRail: {
    width: 26,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  iconRailSmall: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  cardTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardTitle: {
    fontSize: 15.5,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  cardSub: {
    fontSize: 12.5,
    fontWeight: "400",
  },
  wxTempCondRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  wxTempText: {
    fontSize: 21,
    fontWeight: "700",
    letterSpacing: -0.45,
  },
  wxCondText: {
    fontSize: 14.5,
    fontWeight: "500",
    flexShrink: 1,
  },
  aqiPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    flexShrink: 0,
  },
  aqiDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  aqiText: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  wxMetricsGrid: {
    marginTop: 13,
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  wxMetricItem: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  wxMetricLabel: {
    fontSize: 11.5,
    fontWeight: "400",
  },
  wxMetricVal: {
    fontSize: 14.5,
    fontWeight: "600",
  },
  themeCtaBtn: {
    height: 30,
    paddingHorizontal: 13,
    borderRadius: 99,
    alignItems: "center",
    justifyContent: "center",
  },
  themeCtaText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  cleanMetricRow: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  cleanPctGroup: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  cleanPctNum: {
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  cleanPctWord: {
    fontSize: 13,
    fontWeight: "600",
  },
  dustLossText: {
    fontSize: 12,
    fontWeight: "400",
    flexShrink: 1,
  },
  singleSystemRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
  },
  appleDisclosureWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    flexShrink: 0,
  },
  appleDisclosureText: {
    fontSize: 13.5,
    fontWeight: "500",
    color: "#2563EB",
  },
  fleetHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
    gap: 8,
  },
  fleetListGroup: {
    marginTop: 2,
  },
  fleetAppleRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 11,
    gap: 11,
  },
  fleetDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  fleetMainCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  fleetNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  fleetName: {
    fontSize: 14.5,
    fontWeight: "600",
    flexShrink: 1,
  },
  fleetMetaInline: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  fleetUser: {
    fontSize: 12,
    fontWeight: "400",
    ...TABULAR_NUMS,
  },
  fleetRight: {
    alignItems: "flex-end",
  },
  fleetTileKw: {
    fontSize: 14.5,
    fontWeight: "600",
    letterSpacing: -0.25,
  },
  fleetKwUnit: {
    fontSize: 11,
    fontWeight: "400",
  },
  forecastHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  forecastSub: {
    fontSize: 12,
    fontWeight: "400",
  },
  horizonRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    gap: 10,
  },
  horizonDate: {
    fontSize: 14.5,
    fontWeight: "600",
  },
  horizonCond: {
    fontSize: 12,
    fontWeight: "400",
  },
  horizonBarCol: {
    width: 56,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  horizonBarTrack: {
    width: "100%",
    height: 4.5,
    borderRadius: 99,
    backgroundColor: "rgba(15, 23, 42, 0.07)",
    overflow: "hidden",
  },
  horizonBarFill: {
    height: "100%",
    borderRadius: 99,
  },
  horizonRightCol: {
    minWidth: 64,
    alignItems: "flex-end",
    flexShrink: 0,
  },
  horizonKwh: {
    fontSize: 14.5,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  horizonUnit: {
    fontSize: 11,
    fontWeight: "400",
  },
  graphInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginHorizontal: -16,
    marginBottom: -16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  curveBareWrap: {
    width: 34,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  bottomFadeScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 92,
    zIndex: 15,
  },
  washSheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  washSheetTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.35,
    flex: 1,
    paddingRight: 10,
  },
  washSheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(15, 23, 42, 0.06)",
    alignItems: "center",
    justifyContent: "center",
  },
  washSheetSub: {
    fontSize: 13,
    lineHeight: 18,
    color: "#64748B",
    marginBottom: 14,
  },
  washSheetList: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  washSheetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 15,
    gap: 10,
  },
  washSheetRowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.08)",
  },
  washSheetRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  washSheetDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  washSheetRowText: {
    fontSize: 15,
    fontWeight: "500",
    color: "#0F172A",
    flexShrink: 1,
  },
  washSheetPrimaryWrap: {
    marginTop: 14,
    borderRadius: 14,
    overflow: "hidden",
  },
  washSheetPrimaryBtn: {
    height: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  washSheetPrimaryText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
});
