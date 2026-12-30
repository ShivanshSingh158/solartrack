import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Animated, Easing, RefreshControl, View, StyleSheet } from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronDown, ChevronRight, Sliders } from "lucide-react-native";
import Svg, { Circle } from "react-native-svg";
import { solarClient, OverviewPayload, SavingsPayload } from "../api/solarClient";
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
  TabErrorRetryGate,
  TabFocusObserver,
  TabScrollToTopGate,
} from "../context/TabActiveContext";
import {
  AnimatedProgressFill,
  configureNextEase,
  IosRowPressable,
  scrollAnimatedToTop,
  SpringPressable,
} from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { OfflineRetryCard } from "../components/OfflineRetryCard";
import { RollingNumber } from "../components/RollingNumber";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import { showSolarToast } from "../components/SolarToastHud";
import {
  FIXED_LIGHT_TAB_PALETTE,
  getTabTopPadding,
  TABULAR_NUMS,
  UX_SPACE,
} from "../theme/solarTheme";
import { formatDateRangeIN } from "../utils/indianFormat";

interface SavingsScreenProps {
  onOpenContextSwitcher?: () => void;
  onOpenSettingsForStation?: (stationId?: string) => void;
}

function formatCompactInr(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(Number(val))) return "--";
  const n = Math.round(Number(val) || 0);
  return `₹${n.toLocaleString("en-IN")}`;
}

function formatPlantDisplayName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Solar Plant";
  return /^[a-z]/.test(trimmed)
    ? `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`
    : trimmed;
}

export const SavingsScreen: React.FC<SavingsScreenProps> = React.memo(
  ({ onOpenContextSwitcher, onOpenSettingsForStation }) => {
    const { user, activeContext, dataVersion, isForeground, hasOverview } = useSolarMeta();
    const overview = useSolarOverview();
    const { isOffline, isDeviceOffline } = useSolarSyncStatus();
    const { invalidateAndSyncAll } = useSolarActions();
    const { lang, copy } = useAppLanguage();
    const sc = copy.savings;
    const palette = FIXED_LIGHT_TAB_PALETTE;
    const insets = useSafeAreaInsets();

    const plantDisplayTitle = useMemo(() => {
      const cachedOverview = solarClient.readMemCache<OverviewPayload>(`overview_${activeContext}`);
      return formatPlantDisplayName(
        overview?.meta?.plantName ||
          cachedOverview?.meta?.plantName ||
          user.plants?.find((p) => p.stationId === activeContext)?.plantName ||
          user.plantName ||
          sc.title
      );
    }, [activeContext, hasOverview, overview?.meta?.plantName, user.plants, user.plantName, sc.title]);

    const [data, setData] = useState<SavingsPayload | null>(() =>
      solarClient.readMemCache<SavingsPayload>(`savings_${activeContext}`)
    );
    const [loadError, setLoadError] = useState<boolean>(false);
    const [showWhatIf, setShowWhatIf] = useState<boolean>(false);
    const chevronAnim = useRef(new Animated.Value(0)).current;
    const [simTariff, setSimTariff] = useState<number | null>(null);
    const [applyingRate, setApplyingRate] = useState<boolean>(false);
    const [rateSavedNotice, setRateSavedNotice] = useState<boolean>(false);
    const [pullRefreshing, setPullRefreshing] = useState<boolean>(false);
    const requestSeqRef = useRef<number>(0);
    const lastFetchedVersionRef = useRef<number>(-1);
    const dataVersionRef = useRef<number>(dataVersion);
    dataVersionRef.current = dataVersion;
    const dataRef = useRef<SavingsPayload | null>(data);
    dataRef.current = data;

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

    useEffect(() => {
      Animated.spring(chevronAnim, {
        toValue: showWhatIf ? 1 : 0,
        stiffness: 340,
        damping: 26,
        useNativeDriver: true,
      }).start();
    }, [showWhatIf, chevronAnim]);

    const loadSavings = useCallback(async () => {
      const reqId = ++requestSeqRef.current;
      setLoadError(false);
      const key = `savings_${activeContext}`;
      const mem = solarClient.readMemCache<SavingsPayload>(key);
      let hasLocal = Boolean(mem);
      if (mem) {
        setData(mem);
        setSimTariff(null);
      } else {
        const cached = await solarClient.readSwrCache<SavingsPayload>(key);
        if (requestSeqRef.current !== reqId) return;
        if (cached) {
          hasLocal = true;
          setData(cached);
        }
      }
      const fresh = await solarClient.getSavings(activeContext);
      if (requestSeqRef.current !== reqId) return;
      if (fresh) {
        lastFetchedVersionRef.current = dataVersionRef.current;
        setLoadError(false);
        setData(fresh);
        setSimTariff(null);
      } else if (!hasLocal && !dataRef.current) {
        setLoadError(true);
      }
    }, [activeContext]);

    const handleTabFocus = useCallback(() => {
      const swrTs = solarClient.readSwrUpdatedAt(`savings_${activeContext}`) || 0;
      const stale = Date.now() - swrTs > 45000;
      const versionBehind = lastFetchedVersionRef.current !== dataVersion;
      if (!dataRef.current || loadError || stale || versionBehind) {
        loadSavings();
      }
    }, [activeContext, dataVersion, loadError, loadSavings]);

    const handlePullRefresh = useCallback(async () => {
      setPullRefreshing(true);
      triggerHaptic("light");
      try {
        await Promise.all([invalidateAndSyncAll(true), loadSavings()]);
        triggerHaptic("success");
        showSolarToast({
          message: lang === "hi" ? "बचत डेटा अपडेट हुआ" : "Savings synced",
          tone: "success",
          durationMs: 2000,
        });
      } catch {
        triggerHaptic("error");
      } finally {
        setPullRefreshing(false);
      }
    }, [invalidateAndSyncAll, loadSavings, lang]);

    const baseTariff = data?.tariffPerKwh ?? 7.35;
    const activeTariff = simTariff ?? baseTariff;
    const tariffMultiplier = baseTariff > 0 ? activeTariff / baseTariff : 1;
    const isRateChanged = Math.abs(activeTariff - baseTariff) >= 0.01;

    const projectedAnnualDisplay = data
      ? Math.round(data.savings.projectedAnnualInr * tariffMultiplier)
      : 0;
    const simPaybackYears =
      data?.payback && data.payback.remainingInr != null && projectedAnnualDisplay > 0
        ? (data.payback.remainingInr / projectedAnnualDisplay).toFixed(1)
        : "--";

    const handleApplyRate = useCallback(async () => {
      if (!isRateChanged) return;
      setApplyingRate(true);
      const updated = await solarClient.updateSettings({ tariffPerKwh: activeTariff });
      setApplyingRate(false);
      if (updated) {
        triggerHaptic("success");
        showSolarToast({
          message:
            lang === "hi"
              ? `बिजली दर ₹${activeTariff.toFixed(2)}/kWh सेव हुई`
              : `Tariff ₹${activeTariff.toFixed(2)}/kWh saved`,
          tone: "success",
          durationMs: 2400,
        });
        configureNextEase("spring");
        setRateSavedNotice(true);
        setTimeout(() => {
          configureNextEase("ease");
          setRateSavedNotice(false);
        }, 3000);
        setSimTariff(null);
        await invalidateAndSyncAll(true);
      }
    }, [isRateChanged, activeTariff, invalidateAndSyncAll, lang]);

    const isHydrating = !data;
    const pnl = data?.monthlyPnl || null;
    const setupRequired = Boolean(data?.payback?.setupRequired);
    const partialSetup = Boolean(data?.payback?.partialSetup);
    const recoveredPct = data?.payback?.recoveredPct ?? 0;

    const pnlSegments = useMemo(() => {
      if (!pnl) return null;
      const earned = Math.max(0, Number(pnl.earnedInr) || 0);
      const weather = Math.max(0, Number(pnl.weatherLossInr) || 0);
      const dust = Math.max(0, Number(pnl.dustLossInr) || 0);
      const pending = Math.max(0, Number(pnl.pendingSyncInr) || 0);
      const total = Math.max(1, earned + weather + dust + pending);
      return {
        earnedPct: (earned / total) * 100,
        weatherPct: (weather / total) * 100,
        dustPct: (dust / total) * 100,
        pendingPct: (pending / total) * 100,
      };
    }, [pnl]);

    const pnlSweepAnim = useRef(new Animated.Value(0)).current;
    const [pnlBarWidth, setPnlBarWidth] = useState(0);
    const pnlSignature = pnlSegments
      ? `${pnlSegments.earnedPct.toFixed(1)}_${pnlSegments.weatherPct.toFixed(1)}`
      : "none";

    useEffect(() => {
      if (!pnlSegments) return;
      pnlSweepAnim.stopAnimation();
      pnlSweepAnim.setValue(0.08);
      Animated.spring(pnlSweepAnim, {
        toValue: 1,
        stiffness: 200,
        damping: 25,
        mass: 0.9,
        useNativeDriver: true,
      }).start();
    }, [pnlSignature, pnlSegments, pnlSweepAnim]);

    const isMultiSystem = (user.plants?.length ?? 1) >= 2;
    const statusDotColor =
      isOffline || overview?.meta?.dataState === "ESTIMATED" || overview?.meta?.dataState === "CACHED"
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

    return (
      <View style={styles.screenRoot}>
        <TabFocusObserver onFocus={handleTabFocus} />
        <TabActiveSyncGate
          enabled={hasOverview}
          syncKey={`${activeContext}|${dataVersion}|${isOffline}`}
          hasData={Boolean(data)}
          delayMs={40}
          onSync={loadSavings}
        />
        <TabErrorRetryGate
          enabled={Boolean(loadError && isForeground && !isDeviceOffline)}
          onRetry={loadSavings}
        />
        <TabScrollToTopGate tabId="savings" onScrollTop={handleScrollTop} />

        {/* Pinned Light Top Header With Smooth #F4F6FA Mist Veil */}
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
                isMultiSystem
                  ? `${plantDisplayTitle} · ${copy.modals.selectSystem}`
                  : plantDisplayTitle
              }
              containerStyle={styles.plantPillWrap}
              style={[styles.plantLightPill, !isMultiSystem && { paddingRight: 12 }]}
            >
              <View style={[styles.liveDot, { backgroundColor: statusDotColor }]} />
              <Animated.Text
                style={[styles.plantPillText, { opacity: pillTextOpacity }]}
                numberOfLines={1}
              >
                {isHeaderCollapsed ? `${sc.title} · ${plantDisplayTitle}` : plantDisplayTitle}
              </Animated.Text>
              {isMultiSystem ? <ChevronDown size={13} color="#475569" strokeWidth={2.2} /> : null}
            </SpringPressable>

            <LanguageSwitchPill compact isDark={false} />
          </View>
        </View>

        <Animated.ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={[styles.content, { paddingTop: topPad + 48 }]}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={handleScroll}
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
          <Animated.View style={[styles.titleBlock, { opacity: heroTitleOpacity }]}>
            <Text style={styles.title} numberOfLines={1}>
              {sc.title}
            </Text>
            <Text style={[styles.subtitleLine, TABULAR_NUMS]} numberOfLines={1}>
              <Text numeric>₹{baseTariff.toFixed(2)}</Text> {sc.subtitleRate}
              {data?.usingDefaultTariff ? ` · ${sc.fleetRateBadge}` : ""}
              {isOffline && data
                ? ` · ${isDeviceOffline ? copy.common.offlineSaved : copy.common.reconnecting}`
                : ""}
            </Text>
          </Animated.View>

          {isHydrating && loadError ? (
            <View style={{ marginBottom: 14 }}>
              <OfflineRetryCard
                message={`${copy.common.loadFailedHint} ${
                  isDeviceOffline ? copy.common.waitingNetworkHint : copy.common.autoUpdatingHint
                }`}
                retryLabel={copy.common.retryBtn}
                onRetry={loadSavings}
              />
            </View>
          ) : null}

          <ShimmerHost isDark={false} active={isHydrating && !loadError && !isOffline && isForeground}>
            {/* HERO CARD: Lifetime Savings & Payback Progress Ring */}
            <View style={styles.card}>
              <View style={styles.heroTopRow}>
                <View style={styles.heroBadgeRow}>
                  <View style={[styles.greenDot, { backgroundColor: palette.positiveColor }]} />
                  <Text style={styles.heroEyebrow} numberOfLines={1}>
                    {sc.heroEyebrow}
                  </Text>
                </View>
                {isHydrating ? (
                  <SkeletonBox width={88} height={22} borderRadius={99} />
                ) : (
                  <View style={[styles.roiPill, setupRequired && styles.roiPillWarn]}>
                    <Text
                      style={[
                        styles.roiPillText,
                        { color: setupRequired ? "#B45309" : "#047857" },
                      ]}
                      numberOfLines={1}
                    >
                      {setupRequired ? (
                        sc.notSetLabel
                      ) : (
                        <>
                          <Text numeric>{recoveredPct}</Text>
                          {sc.recoveredSuffix}
                        </>
                      )}
                    </Text>
                  </View>
                )}
              </View>

              <View style={styles.heroValueRow}>
                <View style={styles.heroValCol}>
                  {isHydrating ? (
                    <SkeletonBox width={156} height={42} borderRadius={10} />
                  ) : (
                    <RollingNumber
                      prefix="₹"
                      value={data.savings.lifetimeInr.toLocaleString("en-IN")}
                      style={styles.heroVal}
                    />
                  )}
                  {!isHydrating && data?.payback?.estimatedYears != null ? (
                    <View style={styles.yrsLeftPill}>
                      <Text style={styles.yrsLeftInline} numberOfLines={1}>
                        <Text numeric>~{data.payback.estimatedYears}</Text> {sc.yrsLeft}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {!isHydrating && !setupRequired && (
                  <View style={styles.paybackRingWrap}>
                    <Svg width={74} height={74} viewBox="0 0 74 74">
                      <Circle
                        cx="37"
                        cy="37"
                        r="30"
                        fill="none"
                        stroke="rgba(15, 23, 42, 0.08)"
                        strokeWidth="6"
                      />
                      <Circle
                        cx="37"
                        cy="37"
                        r="30"
                        fill="none"
                        stroke="#059669"
                        strokeWidth="6"
                        strokeLinecap="round"
                        strokeDasharray={`${Math.max(
                          6,
                          (recoveredPct / 100) * 2 * Math.PI * 30
                        )} ${2 * Math.PI * 30}`}
                        transform="rotate(-90 37 37)"
                      />
                    </Svg>
                    <View style={styles.paybackRingCenter} pointerEvents="none">
                      <Text numeric style={styles.paybackRingPctText} numberOfLines={1}>
                        {recoveredPct}%
                      </Text>
                    </View>
                  </View>
                )}
              </View>

              <Text style={styles.heroSub} numberOfLines={2}>
                {!isHydrating && setupRequired
                  ? sc.setupCostBanner
                  : !isHydrating && partialSetup
                  ? `${sc.partialPaybackBanner} (${data?.payback?.configuredPlantsCount}/${data?.payback?.totalPlantsCount})`
                  : sc.heroSub}
              </Text>

              {!isHydrating && (setupRequired || partialSetup) && onOpenSettingsForStation ? (
                <SpringPressable
                  onPress={() => {
                    const targetSid =
                      setupRequired
                        ? activeContext !== "combined"
                          ? activeContext
                          : data?.payback?.pendingFinancialPlants?.[0]?.stationId
                        : data?.payback?.pendingFinancialPlants?.[0]?.stationId;
                    onOpenSettingsForStation(targetSid);
                  }}
                  style={styles.setupCostCta}
                >
                  <LinearGradient
                    colors={["#1E40AF", "#2563EB"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.setupCostGrad}
                  >
                    <Text style={styles.setupCostText}>{sc.setCostBtn}</Text>
                    <ChevronRight size={14} color="#FFFFFF" strokeWidth={2.4} />
                  </LinearGradient>
                </SpringPressable>
              ) : null}

              <AnimatedProgressFill
                progress={Math.max(0.03, Math.min(1, recoveredPct / 100))}
                height={5}
                borderRadius={3}
                trackColor="rgba(15, 23, 42, 0.07)"
                colors={["#10B981", "#059669"]}
                style={{ marginTop: 12 }}
              />

              <View style={styles.heroDockDivider} />

              {/* Clean 3-Column ROI Strip Directly on Sheet */}
              <View style={styles.roiColsBox}>
                <View style={styles.roiCol}>
                  <Text style={styles.roiColLabel} numberOfLines={1}>
                    {sc.totalCostCap}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={64} height={17} borderRadius={5} />
                  ) : (
                    <Text
                      style={[styles.roiColVal, TABULAR_NUMS]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      {setupRequired ? sc.notSetLabel : formatCompactInr(data.payback.systemCost)}
                    </Text>
                  )}
                </View>
                <View style={styles.vDivider} />
                <View style={styles.roiCol}>
                  <Text style={[styles.roiColLabel, { color: "#059669" }]} numberOfLines={1}>
                    {sc.govtHelpCap}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={64} height={17} borderRadius={5} />
                  ) : (
                    <Text
                      style={[styles.roiColVal, TABULAR_NUMS, { color: "#059669" }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      {setupRequired ? "--" : `-${formatCompactInr(data.payback.govtSubsidyInr)}`}
                    </Text>
                  )}
                </View>
                <View style={styles.vDivider} />
                <View style={styles.roiCol}>
                  <Text style={styles.roiColLabel} numberOfLines={1}>
                    {sc.balanceLeftCap}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={64} height={17} borderRadius={5} />
                  ) : (
                    <Text
                      style={[styles.roiColVal, TABULAR_NUMS]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      {setupRequired ? sc.notSetLabel : formatCompactInr(data.payback.remainingInr)}
                    </Text>
                  )}
                </View>
              </View>
            </View>

            {/* MULTI-ID FLEET SAVINGS SPLIT SHEET */}
            {!isHydrating && (data?.plantsContribution?.length ?? 0) >= 2 && (
              <>
                <Text style={styles.externalSectionTitle}>{sc.savingsSplitTitle}</Text>
                <View style={styles.card}>
                  <View style={[styles.splitShareTrack, { marginTop: 0 }]}>
                    {data!.plantsContribution!.map((pc, idx) => (
                      <View
                        key={pc.stationId}
                        style={{
                          height: "100%",
                          width: `${Math.max(6, pc.sharePct)}%`,
                          borderRadius: 99,
                          backgroundColor: idx === 0 ? "#059669" : "#2563EB",
                        }}
                      />
                    ))}
                  </View>

                  {data!.plantsContribution!.map((pc, idx) => {
                    const barColor = idx === 0 ? "#059669" : "#2563EB";
                    return (
                      <View
                        key={pc.stationId}
                        style={[
                          idx === data!.plantsContribution!.length - 1
                            ? styles.ledgerRowLast
                            : styles.ledgerRow,
                          idx > 0 && styles.rowTopBorder,
                        ]}
                      >
                        <View style={styles.ledgerLeft}>
                          <Text style={styles.ledgerLabel} numberOfLines={1}>
                            <Text numeric>ID {idx + 1}:</Text> {formatPlantDisplayName(pc.plantName)}{" "}
                            <Text numeric style={{ color: barColor }}>
                              ({pc.sharePct}%)
                            </Text>
                          </Text>
                          <Text style={styles.ledgerSub} numberOfLines={1}>
                            <Text numeric>₹{pc.tariffPerKwh.toFixed(2)}/kWh</Text>
                            {pc.usingDefaultTariff ? ` (${sc.fleetRateBadge})` : ""} · {sc.todayRow}{" "}
                            <Text numeric>₹{pc.todayInr.toLocaleString("en-IN")}</Text>
                          </Text>
                          <Text style={[styles.ledgerSub, { marginTop: 1 }]} numberOfLines={1}>
                            {sc.monthRow} <Text numeric>₹{pc.monthInr.toLocaleString("en-IN")}</Text>
                            {pc.financialsConfigured === false ? ` · ${sc.notSetLabel}` : ""}
                          </Text>
                        </View>
                        <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: barColor }]}>
                          ₹{pc.lifetimeInr.toLocaleString("en-IN")}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </>
            )}

            {/* GROUP 2: UNIFIED EARNINGS, MONTH GAIN & LOSS + TARIFF SIMULATOR */}
            <Text style={styles.externalSectionTitle}>{sc.breakdownCap}</Text>
            <View style={styles.card}>
              <View style={styles.ledgerRowFirst}>
                <Text style={styles.ledgerLabel} numberOfLines={1}>
                  {sc.todayRow}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={64} height={18} borderRadius={6} />
                ) : (
                  <RollingNumber
                    prefix="₹"
                    value={data.savings.todayInr.toLocaleString("en-IN")}
                    style={styles.ledgerValPos}
                  />
                )}
              </View>

              <View style={[styles.ledgerRow, styles.rowTopBorder]}>
                <Text style={styles.ledgerLabel} numberOfLines={1}>
                  {sc.monthRow}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={74} height={18} borderRadius={6} />
                ) : (
                  <RollingNumber
                    prefix="₹"
                    value={data.savings.monthInr.toLocaleString("en-IN")}
                    style={styles.ledgerValPos}
                  />
                )}
              </View>

              <View style={[styles.ledgerRow, styles.rowTopBorder]}>
                <View style={styles.ledgerLeft}>
                  <Text style={styles.ledgerLabel} numberOfLines={1}>
                    {sc.billCycleRow}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={150} height={12} borderRadius={4} style={{ marginTop: 3 }} />
                  ) : (
                    <Text style={[styles.ledgerSub, TABULAR_NUMS]} numberOfLines={1}>
                      {formatDateRangeIN(data.discomCycle.cycleStartYmd, data.discomCycle.cycleEndYmd)} ·{" "}
                      {data.discomCycle.cycleKwh} kWh
                    </Text>
                  )}
                </View>
                {isHydrating ? (
                  <SkeletonBox width={74} height={18} borderRadius={6} />
                ) : (
                  <RollingNumber
                    prefix="₹"
                    value={data.discomCycle.cycleSavingsInr.toLocaleString("en-IN")}
                    style={styles.ledgerValPos}
                  />
                )}
              </View>

              <View style={[styles.ledgerRow, styles.rowTopBorder]}>
                <Text style={styles.ledgerLabel} numberOfLines={1}>
                  {sc.projectedYrRow}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={82} height={18} borderRadius={6} />
                ) : (
                  <RollingNumber
                    prefix="₹"
                    value={data.savings.projectedAnnualInr.toLocaleString("en-IN")}
                    style={styles.ledgerValPos}
                  />
                )}
              </View>

              <View style={styles.sectionDivider} />

              {/* Month Cash Gain & Loss Proportion Inside Same Sheet */}
              <View style={styles.subHeaderRow}>
                <Text style={styles.cardHeading}>{sc.pnlCap}</Text>
                <Text numeric style={styles.daysPlainText}>
                  {pnl?.daysCount ?? "--"} {sc.pnlDays}
                </Text>
              </View>

              {pnlSegments ? (
                <View
                  style={styles.pnlBarTrack}
                  onLayout={(e) => {
                    const w = e.nativeEvent.layout.width;
                    if (w > 0) setPnlBarWidth(w);
                  }}
                >
                  <Animated.View
                    style={{
                      flex: 1,
                      flexDirection: "row",
                      gap: 2,
                      transform:
                        pnlBarWidth > 0
                          ? [
                              {
                                translateX: pnlSweepAnim.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: [-pnlBarWidth / 2, 0],
                                }),
                              },
                              { scaleX: pnlSweepAnim },
                            ]
                          : [{ scaleX: pnlSweepAnim }],
                    }}
                  >
                    {pnlSegments.earnedPct > 0.5 ? (
                      <View
                        style={[
                          styles.pnlSeg,
                          { width: `${pnlSegments.earnedPct}%`, backgroundColor: "#059669" },
                        ]}
                      />
                    ) : null}
                    {pnlSegments.weatherPct > 0.5 ? (
                      <View
                        style={[
                          styles.pnlSeg,
                          { width: `${pnlSegments.weatherPct}%`, backgroundColor: "#0284C7" },
                        ]}
                      />
                    ) : null}
                    {pnlSegments.dustPct > 0.5 ? (
                      <View
                        style={[
                          styles.pnlSeg,
                          { width: `${pnlSegments.dustPct}%`, backgroundColor: "#D97706" },
                        ]}
                      />
                    ) : null}
                    {pnlSegments.pendingPct > 0.5 ? (
                      <View
                        style={[
                          styles.pnlSeg,
                          { width: `${pnlSegments.pendingPct}%`, backgroundColor: "#94A3B8" },
                        ]}
                      />
                    ) : null}
                  </Animated.View>
                </View>
              ) : null}

              <View style={styles.ledgerRow}>
                <View style={styles.dotLabelRow}>
                  <View style={[styles.legendDot, { backgroundColor: "#059669" }]} />
                  <Text style={styles.ledgerLabel} numberOfLines={1}>
                    {sc.pnlEarned}
                  </Text>
                </View>
                {isHydrating ? (
                  <SkeletonBox width={70} height={17} borderRadius={5} />
                ) : (
                  <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: "#059669" }]}>
                    +₹{(pnl?.earnedInr ?? data.savings.monthInr).toLocaleString("en-IN")}
                  </Text>
                )}
              </View>

              <View style={[styles.ledgerRow, styles.rowTopBorder]}>
                <View style={styles.dotLabelRow}>
                  <View style={[styles.legendDot, { backgroundColor: "#0284C7" }]} />
                  <Text style={styles.ledgerLabel} numberOfLines={1}>
                    {sc.pnlWeather}
                  </Text>
                </View>
                {isHydrating ? (
                  <SkeletonBox width={64} height={17} borderRadius={5} />
                ) : (
                  <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: "#0284C7" }]}>
                    -₹{(pnl?.weatherLossInr ?? 0).toLocaleString("en-IN")}
                  </Text>
                )}
              </View>

              <View style={[styles.ledgerRow, styles.rowTopBorder]}>
                <View style={styles.dotLabelRow}>
                  <View style={[styles.legendDot, { backgroundColor: "#D97706" }]} />
                  <Text style={styles.ledgerLabel} numberOfLines={1}>
                    {sc.pnlDust}
                  </Text>
                </View>
                {isHydrating ? (
                  <SkeletonBox width={60} height={17} borderRadius={5} />
                ) : (
                  <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: "#D97706" }]}>
                    -₹{(pnl?.dustLossInr ?? 0).toLocaleString("en-IN")}
                  </Text>
                )}
              </View>

              {pnl && pnl.pendingSyncInr > 10 ? (
                <View style={[styles.ledgerRow, styles.rowTopBorder]}>
                  <View style={styles.dotLabelRow}>
                    <View style={[styles.legendDot, { backgroundColor: "#94A3B8" }]} />
                    <Text style={[styles.ledgerLabel, { color: "#64748B" }]} numberOfLines={1}>
                      {sc.pnlPending}
                    </Text>
                  </View>
                  <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: "#64748B" }]}>
                    ~₹{pnl.pendingSyncInr.toLocaleString("en-IN")}
                  </Text>
                </View>
              ) : null}

              <View style={styles.sectionDivider} />

              {/* Inline What-If Tariff Simulator Disclosure */}
              <IosRowPressable
                onPress={() => {
                  configureNextEase("spring");
                  setShowWhatIf((v) => !v);
                }}
                accessibilityLabel={sc.whatIfTitle}
                accessibilityState={{ expanded: showWhatIf }}
                style={[
                  styles.simHeaderRow,
                  showWhatIf && { marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
                ]}
              >
                <View style={styles.bareIconSlot}>
                  <Sliders size={17} color="#2563EB" strokeWidth={2} />
                </View>
                <View style={styles.ledgerLeft}>
                  <Text style={styles.ledgerLabel} numberOfLines={1}>
                    {sc.whatIfTitle}
                  </Text>
                  {rateSavedNotice ? (
                    <Text style={styles.savedNoticeText}>{copy.settings.savedInline}</Text>
                  ) : (
                    <Text style={styles.ledgerSub} numberOfLines={1}>
                      ₹{baseTariff.toFixed(2)}/kWh
                    </Text>
                  )}
                </View>
                <Text style={styles.simToggleText}>{showWhatIf ? sc.hide : sc.adjust}</Text>
                <Animated.View
                  style={{
                    transform: [
                      {
                        rotate: chevronAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: ["0deg", "180deg"],
                        }),
                      },
                    ],
                  }}
                >
                  <ChevronDown size={16} color="#94A3B8" strokeWidth={2.2} />
                </Animated.View>
              </IosRowPressable>

              {showWhatIf && (
                <View style={styles.whatIfWrap}>
                  <Text style={styles.subCaption}>{sc.whatIfSub}</Text>
                  <View style={styles.presetRow}>
                    {[6, 8, 10, 12].map((preset) => {
                      const selected = Math.abs(activeTariff - preset) < 0.05;
                      return (
                        <SpringPressable
                          key={preset}
                          haptic="selection"
                          onPress={() => {
                            setSimTariff(preset);
                          }}
                          style={[styles.presetBtn, selected && styles.presetBtnActive]}
                        >
                          <Text
                            numeric
                            style={[styles.presetText, selected && styles.presetTextActive]}
                          >
                            ₹{preset}
                          </Text>
                        </SpringPressable>
                      );
                    })}
                  </View>

                  <View style={styles.stepperRow}>
                    <SpringPressable
                      haptic="selection"
                      onPress={() => {
                        setSimTariff(Math.max(1, parseFloat((activeTariff - 0.5).toFixed(2))));
                      }}
                      hitSlop={10}
                      accessibilityLabel="-0.50 ₹/kWh"
                      style={styles.stepCircle}
                    >
                      <Text style={styles.stepChar}>−</Text>
                    </SpringPressable>
                    <RollingNumber
                      prefix="₹"
                      value={activeTariff.toFixed(2)}
                      suffix=" / kWh"
                      style={styles.simTariffText}
                      suffixStyle={styles.simTariffUnit}
                    />
                    <SpringPressable
                      haptic="selection"
                      onPress={() => {
                        setSimTariff(Math.min(30, parseFloat((activeTariff + 0.5).toFixed(2))));
                      }}
                      hitSlop={10}
                      accessibilityLabel="+0.50 ₹/kWh"
                      style={styles.stepCircle}
                    >
                      <Text style={styles.stepChar}>+</Text>
                    </SpringPressable>
                  </View>

                  <Text style={styles.simResult}>
                    {sc.whatIfProj}{" "}
                    <Text numeric>₹{projectedAnnualDisplay.toLocaleString("en-IN")}/yr</Text>
                    {!setupRequired && data?.payback?.remainingInr != null ? (
                      <>
                        {" · "}
                        {sc.whatIfPayback} <Text numeric>{simPaybackYears}</Text> {sc.yrsWord}
                      </>
                    ) : null}
                  </Text>

                  <SpringPressable
                    onPress={handleApplyRate}
                    disabled={!isRateChanged || applyingRate}
                    style={[styles.applyRateWrap, !isRateChanged && styles.applyRateDisabled]}
                  >
                    {isRateChanged ? (
                      <LinearGradient
                        colors={["#1E40AF", "#2563EB"]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 0 }}
                        style={styles.applyRateGrad}
                      >
                        <Text style={styles.applyRateText}>
                          {applyingRate
                            ? copy.settings.savingBtn
                            : `${sc.applyRateBtn} (₹${activeTariff.toFixed(2)})`}
                        </Text>
                      </LinearGradient>
                    ) : (
                      <View style={styles.applyRateIdle}>
                        <Text style={styles.applyRateTextIdle}>
                          {`${sc.applyRateBtn} (₹${activeTariff.toFixed(2)})`}
                        </Text>
                      </View>
                    )}
                  </SpringPressable>
                </View>
              )}
            </View>

            {/* GROUP 3: UNIFIED ECONOMICS + NATURE IMPACT SHEET */}
            <Text style={styles.externalSectionTitle}>
              {sc.savingOptsCap} · {sc.natureCap}
            </Text>
            <View style={styles.cardNoPad}>
              <View style={styles.gridRow}>
                <View style={styles.gridCell}>
                  <Text style={styles.gridLabel} numberOfLines={1}>
                    {sc.washCostLabel}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={64} height={18} borderRadius={5} />
                  ) : (
                    <Text numeric style={styles.gridVal} numberOfLines={1}>
                      ₹{Math.round(data.payback.panelWashCostInr ?? 0).toLocaleString("en-IN")}
                    </Text>
                  )}
                </View>
                <View style={styles.vDividerInset} />
                <View style={styles.gridCell}>
                  <Text style={styles.gridLabel} numberOfLines={1}>
                    {sc.rateRiseLabel}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={64} height={18} borderRadius={5} />
                  ) : (
                    <Text numeric style={styles.gridVal} numberOfLines={1}>
                      {(data.payback.tariffEscalationPct ?? 0).toFixed(1)}%/yr
                    </Text>
                  )}
                </View>
              </View>
              <View style={styles.hDividerInset} />
              <View style={styles.gridRow}>
                <View style={styles.gridCell}>
                  <Text style={styles.gridLabel} numberOfLines={1}>
                    {sc.lcoeLabel}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={70} height={18} borderRadius={5} />
                  ) : (
                    <Text numeric style={styles.gridVal} numberOfLines={1}>
                      {data.payback.lcoeInrPerKwh != null
                        ? `₹${data.payback.lcoeInrPerKwh.toFixed(2)}/kWh`
                        : "--"}
                    </Text>
                  )}
                </View>
                <View style={styles.vDividerInset} />
                <View style={styles.gridCell}>
                  <Text style={styles.gridLabel} numberOfLines={1}>
                    {sc.tenYrProfitLabel}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={74} height={18} borderRadius={5} />
                  ) : (
                    <Text
                      numeric
                      style={[styles.gridVal, { color: "#059669" }]}
                      numberOfLines={1}
                    >
                      {data.payback.netProfit10YrInr != null
                        ? `${data.payback.netProfit10YrInr >= 0 ? "+" : ""}${formatCompactInr(
                            data.payback.netProfit10YrInr
                          )}`
                        : "--"}
                    </Text>
                  )}
                </View>
              </View>

              <View style={styles.hDividerInset} />

              <View style={styles.envStripRow}>
                <View style={styles.envCol}>
                  {isHydrating ? (
                    <SkeletonBox width={62} height={20} borderRadius={6} />
                  ) : (
                    <Text style={[styles.envVal, TABULAR_NUMS]} numberOfLines={1}>
                      {data.environmental.co2AvoidedKg.toLocaleString("en-IN")} kg
                    </Text>
                  )}
                  <Text style={styles.envLabel} numberOfLines={1}>
                    {sc.co2Stop}
                  </Text>
                </View>
                <View style={styles.vDividerInset} />
                <View style={styles.envCol}>
                  {isHydrating ? (
                    <SkeletonBox width={40} height={20} borderRadius={6} />
                  ) : (
                    <Text style={[styles.envVal, TABULAR_NUMS]} numberOfLines={1}>
                      {data.environmental.treesEquivalent}
                    </Text>
                  )}
                  <Text style={styles.envLabel} numberOfLines={1}>
                    {sc.treesWord}
                  </Text>
                </View>
                <View style={styles.vDividerInset} />
                <View style={styles.envCol}>
                  {isHydrating ? (
                    <SkeletonBox width={56} height={20} borderRadius={6} />
                  ) : (
                    <Text style={[styles.envVal, TABULAR_NUMS]} numberOfLines={1}>
                      {data.environmental.coalSavedKg} kg
                    </Text>
                  )}
                  <Text style={styles.envLabel} numberOfLines={1}>
                    {sc.coalWord}
                  </Text>
                </View>
              </View>
            </View>
          </ShimmerHost>
        </Animated.ScrollView>

        {/* Bottom Dock Fade Scrim */}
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
  scroll: {
    flex: 1,
    backgroundColor: "#F4F6FA",
  },
  content: {
    paddingHorizontal: 18,
    paddingBottom: 124,
  },
  titleBlock: {
    marginBottom: 14,
    gap: 2,
  },
  title: {
    fontSize: 28,
    lineHeight: 33,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.65,
  },
  subtitleLine: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "400",
    color: "#64748B",
  },
  externalSectionTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748B",
    letterSpacing: -0.1,
    marginTop: 6,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    overflow: "hidden",
    padding: 16,
    marginBottom: 14,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.025,
    shadowRadius: 8,
    elevation: 1,
  },
  cardNoPad: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    overflow: "hidden",
    marginBottom: 14,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.025,
    shadowRadius: 8,
    elevation: 1,
  },
  cardHeading: {
    fontSize: 15,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.2,
  },
  subHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 6,
  },
  daysPlainText: {
    fontSize: 12,
    fontWeight: "400",
    color: "#64748B",
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
  },
  heroBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  greenDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  heroEyebrow: {
    fontSize: 12,
    fontWeight: "600",
    color: "#059669",
  },
  roiPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
    backgroundColor: "#ECFDF5",
  },
  roiPillWarn: {
    backgroundColor: "#FFFBEB",
  },
  roiPillText: {
    fontSize: 11,
    fontWeight: "600",
    includeFontPadding: false,
  },
  heroValueRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 74,
  },
  heroValCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },
  heroVal: {
    fontSize: 34,
    lineHeight: 38,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.9,
    includeFontPadding: false,
  },
  paybackRingWrap: {
    width: 74,
    height: 74,
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  paybackRingCenter: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  paybackRingPctText: {
    fontSize: 13.5,
    lineHeight: 16,
    fontWeight: "600",
    color: "#0F172A",
    textAlign: "center",
    includeFontPadding: false,
  },
  yrsLeftPill: {
    alignSelf: "flex-start",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
    backgroundColor: "#EFF6FF",
    marginTop: 7,
  },
  yrsLeftInline: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#1E40AF",
    includeFontPadding: false,
  },
  heroSub: {
    fontSize: 12.5,
    color: "#64748B",
    marginTop: 8,
    fontWeight: "400",
  },
  setupCostCta: {
    marginTop: 10,
    alignSelf: "flex-start",
    borderRadius: 999,
    overflow: "hidden",
  },
  setupCostGrad: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 7.5,
    borderRadius: 999,
  },
  setupCostText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#FFFFFF",
    includeFontPadding: false,
  },
  heroDockDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
    marginTop: 14,
    marginBottom: 12,
  },
  roiColsBox: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  roiCol: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  roiColLabel: {
    fontSize: 11,
    fontWeight: "400",
    color: "#64748B",
    includeFontPadding: false,
  },
  roiColVal: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
  vDivider: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
    marginVertical: 2,
  },
  vDividerInset: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
    marginVertical: 10,
  },
  hDividerInset: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
    marginHorizontal: 14,
  },
  sectionDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
    marginVertical: 14,
  },
  rowTopBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.08)",
  },
  ledgerRowFirst: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 12,
    gap: 10,
  },
  ledgerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
    gap: 10,
  },
  ledgerRowLast: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 12,
    paddingBottom: 2,
    gap: 10,
  },
  ledgerLeft: {
    flex: 1,
    minWidth: 0,
  },
  ledgerLabel: {
    fontSize: 14.5,
    fontWeight: "500",
    color: "#0F172A",
  },
  ledgerSub: {
    fontSize: 12,
    fontWeight: "400",
    color: "#64748B",
    marginTop: 2,
  },
  ledgerVal: {
    fontSize: 15,
    fontWeight: "600",
  },
  ledgerValPos: {
    fontSize: 15,
    fontWeight: "600",
    color: "#059669",
  },
  splitShareTrack: {
    height: 7,
    borderRadius: 99,
    backgroundColor: "#F1F5F9",
    flexDirection: "row",
    overflow: "hidden",
    gap: 2,
    marginTop: 10,
    marginBottom: 4,
  },
  gridRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  gridCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 14,
    paddingVertical: 15,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  gridLabel: {
    fontSize: 11.5,
    fontWeight: "400",
    color: "#64748B",
    textAlign: "center",
    includeFontPadding: false,
  },
  gridVal: {
    fontSize: 16.5,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.25,
    textAlign: "center",
  },
  bareIconSlot: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  simHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: -16,
    marginTop: -14,
    marginBottom: -16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  savedNoticeText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#059669",
    marginTop: 1,
  },
  simToggleText: {
    fontSize: 13,
    fontWeight: "500",
    color: "#2563EB",
    includeFontPadding: false,
  },
  whatIfWrap: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.08)",
  },
  subCaption: {
    fontSize: 12,
    fontWeight: "400",
    color: "#64748B",
    lineHeight: 17,
  },
  presetRow: {
    flexDirection: "row",
    gap: 7,
    marginTop: 10,
  },
  presetBtn: {
    flex: 1,
    paddingVertical: 7.5,
    borderRadius: 999,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
  },
  presetBtnActive: {
    backgroundColor: "#2563EB",
  },
  presetText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#0F172A",
  },
  presetTextActive: {
    color: "#FFFFFF",
  },
  stepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    marginVertical: 14,
  },
  stepCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  stepChar: {
    fontSize: 20,
    fontWeight: "500",
    color: "#0F172A",
  },
  simTariffText: {
    fontSize: 21,
    fontWeight: "700",
    color: "#0F172A",
  },
  simTariffUnit: {
    fontSize: 13,
    fontWeight: "400",
    color: "#64748B",
  },
  simResult: {
    textAlign: "center",
    fontSize: 12.5,
    fontWeight: "600",
    color: "#059669",
    marginBottom: 4,
  },
  applyRateWrap: {
    marginTop: 10,
    borderRadius: 12,
    overflow: "hidden",
  },
  applyRateDisabled: {
    opacity: 0.75,
  },
  applyRateGrad: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  applyRateText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
  applyRateIdle: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
  },
  applyRateTextIdle: {
    color: "#64748B",
    fontSize: 14,
    fontWeight: "500",
  },
  pnlBarTrack: {
    flexDirection: "row",
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
    backgroundColor: "#F1F5F9",
    marginTop: 6,
    marginBottom: 8,
    gap: 2,
  },
  pnlSeg: {
    height: "100%",
    borderRadius: 2,
  },
  dotLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  envStripRow: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingVertical: 14,
  },
  envCol: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    gap: 3,
  },
  envVal: {
    fontSize: 16.5,
    fontWeight: "600",
    color: "#0F172A",
    textAlign: "center",
  },
  envLabel: {
    fontSize: 11.5,
    fontWeight: "400",
    color: "#64748B",
    textAlign: "center",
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
