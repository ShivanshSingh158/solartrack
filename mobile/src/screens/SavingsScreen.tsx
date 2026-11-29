import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Animated, View, StyleSheet, ScrollView } from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronDown } from "lucide-react-native";
import { solarClient, OverviewPayload, SavingsPayload } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import { useSolarActions, useSolarMeta, useSolarSyncStatus } from "../context/SolarAppContext";
import { TabFocusObserver, useIsTabActive } from "../context/TabActiveContext";
import {
  AnimatedProgressFill,
  afterTabTransition,
  configureNextEase,
  SpringPressable,
} from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { RollingNumber } from "../components/RollingNumber";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import { getAtmospherePalette, TABULAR_NUMS } from "../theme/solarTheme";
import { formatDateRangeIN } from "../utils/indianFormat";

function formatCompactInr(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(Number(val))) return "--";
  const n = Math.round(Number(val) || 0);
  return `₹${n.toLocaleString("en-IN")}`;
}

export const SavingsScreen: React.FC<{ onOpenSettingsForStation?: (stationId?: string) => void }> = React.memo(({ onOpenSettingsForStation }) => {
  const { user, activeContext, atmosphereMode, dataVersion, isForeground, hasOverview } =
    useSolarMeta();
  const { isOffline, isDeviceOffline } = useSolarSyncStatus();
  const isTabActive = useIsTabActive();
  const { invalidateAndSyncAll } = useSolarActions();
  const { copy } = useAppLanguage();
  const sc = copy.savings;
  const palette = useMemo(() => getAtmospherePalette(atmosphereMode), [atmosphereMode]);
  const insets = useSafeAreaInsets();

  const plantDisplayTitle = useMemo(() => {
    const cachedOverview = solarClient.readMemCache<OverviewPayload>(`overview_${activeContext}`);
    return (
      cachedOverview?.meta?.plantName ||
      user.plants?.find((p) => p.stationId === activeContext)?.plantName ||
      user.plantName ||
      sc.title
    );
  }, [activeContext, hasOverview, user.plants, user.plantName, sc.title]);

  const [data, setData] = useState<SavingsPayload | null>(() =>
    solarClient.readMemCache<SavingsPayload>(`savings_${activeContext}`)
  );
  const [loadError, setLoadError] = useState<boolean>(false);
  const [showWhatIf, setShowWhatIf] = useState<boolean>(false);
  const chevronAnim = useRef(new Animated.Value(0)).current;
  const [simTariff, setSimTariff] = useState<number | null>(null);
  const [applyingRate, setApplyingRate] = useState<boolean>(false);
  const [rateSavedNotice, setRateSavedNotice] = useState<boolean>(false);
  const requestSeqRef = useRef<number>(0);
  const lastFetchedVersionRef = useRef<number>(-1);
  const dataVersionRef = useRef<number>(dataVersion);
  dataVersionRef.current = dataVersion;
  const dataRef = useRef<SavingsPayload | null>(data);
  dataRef.current = data;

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

  useEffect(() => {
    if (!hasOverview) return;
    if (!isTabActive && dataRef.current) return;
    const task = afterTabTransition(() => {
      loadSavings();
    });
    return () => task.cancel();
  }, [loadSavings, dataVersion, hasOverview, isTabActive, isOffline]);

  useEffect(() => {
    if (!loadError || !isForeground || !isTabActive || isDeviceOffline) return;
    const retryTimer = setTimeout(() => {
      loadSavings();
    }, 6000);
    return () => clearTimeout(retryTimer);
  }, [loadError, isForeground, isTabActive, isDeviceOffline, loadSavings]);

  const handleTabFocus = useCallback(() => {
    const swrTs = solarClient.readSwrUpdatedAt(`savings_${activeContext}`) || 0;
    const stale = Date.now() - swrTs > 45000;
    const versionBehind = lastFetchedVersionRef.current !== dataVersion;
    if (!dataRef.current || loadError || stale || versionBehind) {
      loadSavings();
    }
  }, [activeContext, dataVersion, loadError, loadSavings]);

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
      configureNextEase("spring");
      setRateSavedNotice(true);
      setTimeout(() => {
        configureNextEase("ease");
        setRateSavedNotice(false);
      }, 3000);
      setSimTariff(null);
      await invalidateAndSyncAll(true);
    }
  }, [isRateChanged, activeTariff, invalidateAndSyncAll]);

  const isHydrating = !data;
  const pnl = data?.monthlyPnl || null;
  const setupRequired = Boolean(data?.payback?.setupRequired);
  const partialSetup = Boolean(data?.payback?.partialSetup);
  const recoveredPct = data?.payback?.recoveredPct ?? 0;

  // Normalized stacked width segments for Month Gain & Loss bridge bar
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

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top + 8, 20) }]}
      showsVerticalScrollIndicator={false}
    >
      <TabFocusObserver onFocus={handleTabFocus} />
      {/* Clean Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <Text style={[styles.title, { color: palette.textPrimary }]} numberOfLines={1}>
            {sc.title}
          </Text>
          <Text style={[styles.subtitle, TABULAR_NUMS, { color: palette.textMuted }]} numberOfLines={1}>
            {plantDisplayTitle} · ₹{baseTariff.toFixed(2)} {sc.subtitleRate}
            {data?.usingDefaultTariff ? ` (${sc.fleetRateBadge})` : ""}
            {isOffline && data
              ? ` · ${isDeviceOffline ? copy.common.offlineSaved : copy.common.reconnecting}`
              : ""}
          </Text>
        </View>
        <LanguageSwitchPill compact isDark={palette.isDark} />
      </View>

      {isHydrating && loadError ? (
        <View
          style={[
            styles.retryCard,
            { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
          ]}
        >
          <Text style={[styles.retryHintText, { color: palette.textMuted }]}>
            {copy.common.loadFailedHint}{" "}
            {isDeviceOffline ? copy.common.waitingNetworkHint : copy.common.autoUpdatingHint}
          </Text>
        </View>
      ) : null}

      <ShimmerHost isDark={palette.isDark} active={isHydrating && !loadError && !isOffline && isForeground}>
          {/* Unified White Hero Card (matches Cockpit / History minimalist geometry) */}
          <View
            style={[
              styles.heroCard,
              {
                backgroundColor: palette.cardBg,
                borderColor: palette.cardBorder,
                shadowColor: palette.shadowColor,
              },
            ]}
          >
            <View style={styles.heroTopRow}>
              <View style={styles.heroBadgeRow}>
                <View style={[styles.greenDot, { backgroundColor: palette.positiveColor }]} />
                <Text style={[styles.heroEyebrow, { color: palette.positiveColor }]} numberOfLines={1}>
                  {sc.heroEyebrow}
                </Text>
              </View>
              {isHydrating ? (
                <SkeletonBox width={88} height={20} borderRadius={10} />
              ) : (
                <View
                  style={[
                    styles.roiPill,
                    palette.isDark && { backgroundColor: "rgba(52, 211, 153, 0.16)" },
                    setupRequired && {
                      backgroundColor: palette.isDark ? "rgba(251, 191, 36, 0.16)" : "#FFFBEB",
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.roiPillText,
                      TABULAR_NUMS,
                      {
                        color: setupRequired
                          ? palette.isDark
                            ? "#FCD34D"
                            : "#B45309"
                          : palette.positiveColor,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {setupRequired ? sc.notSetLabel : `${recoveredPct}${sc.recoveredSuffix}`}
                  </Text>
                </View>
              )}
            </View>

            <View style={styles.heroValueRow}>
              {isHydrating ? (
                <SkeletonBox width={156} height={42} borderRadius={10} />
              ) : (
                <RollingNumber
                  prefix="₹"
                  value={data.savings.lifetimeInr.toLocaleString("en-IN")}
                  style={[styles.heroVal, { color: palette.textPrimary }]}
                />
              )}
              {!isHydrating && data?.payback?.estimatedYears != null ? (
                <Text style={[styles.yrsLeftInline, TABULAR_NUMS, { color: palette.textMuted }]} numberOfLines={1}>
                  ~{data.payback.estimatedYears} {sc.yrsLeft}
                </Text>
              ) : null}
            </View>

            <Text style={[styles.heroSub, { color: palette.textMuted }]} numberOfLines={2}>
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
                style={{
                  marginTop: 10,
                  alignSelf: "flex-start",
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 999,
                  backgroundColor: palette.isDark ? "rgba(251, 191, 36, 0.16)" : "#FEF3C7",
                }}
              >
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: "700",
                    color: palette.isDark ? "#FCD34D" : "#92400E",
                  }}
                >
                  {sc.setCostBtn} →
                </Text>
              </SpringPressable>
            ) : null}

            <AnimatedProgressFill
              progress={Math.max(0.03, Math.min(1, recoveredPct / 100))}
              height={6}
              borderRadius={3}
              trackColor={palette.isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.07)"}
              colors={palette.isDark ? ["#34D399", "#10B981"] : ["#10B981", "#059669"]}
              style={{ marginTop: 12, marginBottom: 14 }}
            />

            {/* Open Hairline-Divided 3-Column ROI Strip (aligned identical baseline) */}
            <View style={[styles.roiColsRow, { borderTopColor: palette.hairline }]}>
              <View style={styles.roiCol}>
                <Text style={[styles.roiColLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.totalCostCap}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={68} height={17} borderRadius={5} />
                ) : (
                  <Text
                    style={[styles.roiColVal, { color: palette.textPrimary }, TABULAR_NUMS]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {setupRequired ? sc.notSetLabel : formatCompactInr(data.payback.systemCost)}
                  </Text>
                )}
              </View>
              <View style={[styles.colDivider, { backgroundColor: palette.hairline }]} />
              <View style={styles.roiCol}>
                <Text style={[styles.roiColLabel, { color: palette.positiveColor }]} numberOfLines={1}>
                  {sc.govtHelpCap}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={68} height={17} borderRadius={5} />
                ) : (
                  <Text
                    style={[styles.roiColVal, TABULAR_NUMS, { color: palette.positiveColor }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {setupRequired ? "--" : `-${formatCompactInr(data.payback.govtSubsidyInr)}`}
                  </Text>
                )}
              </View>
              <View style={[styles.colDivider, { backgroundColor: palette.hairline }]} />
              <View style={styles.roiCol}>
                <Text style={[styles.roiColLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.balanceLeftCap}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={68} height={17} borderRadius={5} />
                ) : (
                  <Text
                    style={[styles.roiColVal, { color: palette.textPrimary }, TABULAR_NUMS]}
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

          {/* Section 1: Open Hairline Savings Breakdown */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>{sc.breakdownCap}</Text>

            <View style={[styles.ledgerRow, { borderBottomColor: palette.hairline }]}>
              <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]} numberOfLines={1}>
                {sc.todayRow}
              </Text>
              {isHydrating ? (
                <SkeletonBox width={64} height={18} borderRadius={6} />
              ) : (
                <RollingNumber
                  prefix="₹"
                  value={data.savings.todayInr.toLocaleString("en-IN")}
                  style={[styles.ledgerVal, { color: palette.positiveColor }]}
                />
              )}
            </View>

            <View style={[styles.ledgerRow, { borderBottomColor: palette.hairline }]}>
              <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]} numberOfLines={1}>
                {sc.monthRow}
              </Text>
              {isHydrating ? (
                <SkeletonBox width={74} height={18} borderRadius={6} />
              ) : (
                <RollingNumber
                  prefix="₹"
                  value={data.savings.monthInr.toLocaleString("en-IN")}
                  style={[styles.ledgerVal, { color: palette.positiveColor }]}
                />
              )}
            </View>

            <View style={[styles.ledgerRow, { borderBottomColor: palette.hairline }]}>
              <View style={styles.ledgerLeft}>
                <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]} numberOfLines={1}>
                  {sc.billCycleRow}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={150} height={12} borderRadius={4} style={{ marginTop: 3 }} />
                ) : (
                  <Text style={[styles.ledgerSub, { color: palette.textMuted }, TABULAR_NUMS]} numberOfLines={1}>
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
                  style={[styles.ledgerVal, { color: palette.positiveColor }]}
                />
              )}
            </View>

            <View style={styles.ledgerRowNoBorder}>
              <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]} numberOfLines={1}>
                {sc.projectedYrRow}
              </Text>
              {isHydrating ? (
                <SkeletonBox width={82} height={18} borderRadius={6} />
              ) : (
                <RollingNumber
                  prefix="₹"
                  value={data.savings.projectedAnnualInr.toLocaleString("en-IN")}
                  style={[styles.ledgerVal, { color: palette.positiveColor }]}
                />
              )}
            </View>
          </View>

          {!isHydrating && (data?.plantsContribution?.length ?? 0) >= 2 && (
            <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                {sc.savingsSplitTitle}
              </Text>
              {data!.plantsContribution!.map((pc, idx) => {
                const barColor = idx === 0 ? "#059669" : "#0284C7";
                return (
                  <View
                    key={pc.stationId}
                    style={[
                      idx > 0
                        ? [styles.ledgerRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.hairline }]
                        : styles.ledgerRowNoBorder,
                      { paddingVertical: 9 },
                    ]}
                  >
                    <View style={styles.ledgerLeft}>
                      <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]} numberOfLines={1}>
                        ID {idx + 1}: {pc.plantName} ({pc.sharePct}%)
                      </Text>
                      <Text style={[styles.ledgerSub, { color: palette.textMuted }, TABULAR_NUMS]} numberOfLines={1}>
                        ₹{pc.tariffPerKwh.toFixed(2)}/kWh{pc.usingDefaultTariff ? ` (${sc.fleetRateBadge})` : ""} · Today ₹{pc.todayInr.toLocaleString("en-IN")} · Month ₹
                        {pc.monthInr.toLocaleString("en-IN")}
                        {pc.financialsConfigured === false ? ` · ${sc.notSetLabel}` : ""}
                      </Text>
                      <View
                        style={{
                          height: 4,
                          borderRadius: 2,
                          backgroundColor: palette.isDark ? "rgba(255,255,255,0.12)" : "#E2E8F0",
                          marginTop: 5,
                          overflow: "hidden",
                        }}
                      >
                        <View
                          style={{
                            height: "100%",
                            width: `${Math.min(100, Math.max(4, pc.sharePct))}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </View>
                    </View>
                    <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: barColor }]}>
                      ₹{pc.lifetimeInr.toLocaleString("en-IN")}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}

          {/* Section 2: Saving Options & Economics Summary */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>{sc.savingOptsCap}</Text>
            <View style={styles.quadGrid}>
              <View style={styles.quadCell}>
                <Text style={[styles.quadLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.washCostLabel}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={64} height={18} borderRadius={5} />
                ) : (
                  <Text style={[styles.quadVal, { color: palette.textPrimary }, TABULAR_NUMS]} numberOfLines={1}>
                    ₹{Math.round(data.payback.panelWashCostInr ?? 0).toLocaleString("en-IN")}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.quadLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.rateRiseLabel}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={64} height={18} borderRadius={5} />
                ) : (
                  <Text style={[styles.quadVal, { color: palette.textPrimary }, TABULAR_NUMS]} numberOfLines={1}>
                    {(data.payback.tariffEscalationPct ?? 0).toFixed(1)}%/yr
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.quadLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.lcoeLabel}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={70} height={18} borderRadius={5} />
                ) : (
                  <Text style={[styles.quadVal, { color: palette.textPrimary }, TABULAR_NUMS]} numberOfLines={1}>
                    {data.payback.lcoeInrPerKwh != null
                      ? `₹${data.payback.lcoeInrPerKwh.toFixed(2)}/kWh`
                      : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.quadLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.tenYrProfitLabel}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={74} height={18} borderRadius={5} />
                ) : (
                  <Text
                    style={[styles.quadVal, TABULAR_NUMS, { color: palette.positiveColor }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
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
          </View>

          {/* Section 3: Collapsible Interactive Tariff Rate Simulator */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <SpringPressable
              onPress={() => {
                triggerHaptic("light");
                configureNextEase("spring");
                setShowWhatIf((v) => !v);
              }}
              accessibilityLabel={sc.whatIfTitle}
              accessibilityState={{ expanded: showWhatIf }}
              style={styles.rowBetween}
            >
              <View style={styles.ledgerLeft}>
                <Text style={[styles.sectionTitle, { color: palette.textPrimary }]} numberOfLines={1}>
                  {sc.whatIfTitle}
                </Text>
                {rateSavedNotice ? (
                  <Text style={[styles.savedNoticeText, { color: palette.positiveColor }]}>
                    {copy.settings.savedInline}
                  </Text>
                ) : null}
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Text style={[styles.actionLink, { color: palette.accentColor }]}>
                  {showWhatIf ? sc.hide : sc.adjust}
                </Text>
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
                  <ChevronDown size={15} color={palette.accentColor} />
                </Animated.View>
              </View>
            </SpringPressable>

            {showWhatIf && (
              <View style={styles.whatIfWrap}>
                <Text style={[styles.subCaption, { color: palette.textMuted }]}>{sc.whatIfSub}</Text>
                <View style={styles.stepperRow}>
                  <SpringPressable
                    onPress={() => {
                      triggerHaptic("light");
                      configureNextEase("snappy");
                      setSimTariff(Math.max(1, parseFloat((activeTariff - 0.5).toFixed(2))));
                    }}
                    hitSlop={10}
                    accessibilityLabel="-0.50 ₹/kWh"
                    style={[
                      styles.stepCircle,
                      { backgroundColor: palette.inputBg, borderColor: palette.cardBorder },
                    ]}
                  >
                    <Text style={[styles.stepChar, { color: palette.textPrimary }]}>−</Text>
                  </SpringPressable>
                  <RollingNumber
                    prefix="₹"
                    value={activeTariff.toFixed(2)}
                    suffix=" / kWh"
                    style={[styles.simTariffText, { color: palette.textPrimary }]}
                    suffixStyle={[styles.simTariffUnit, { color: palette.textMuted }]}
                  />
                  <SpringPressable
                    onPress={() => {
                      triggerHaptic("light");
                      configureNextEase("snappy");
                      setSimTariff(Math.min(30, parseFloat((activeTariff + 0.5).toFixed(2))));
                    }}
                    hitSlop={10}
                    accessibilityLabel="+0.50 ₹/kWh"
                    style={[
                      styles.stepCircle,
                      { backgroundColor: palette.inputBg, borderColor: palette.cardBorder },
                    ]}
                  >
                    <Text style={[styles.stepChar, { color: palette.textPrimary }]}>+</Text>
                  </SpringPressable>
                </View>
                <Text style={[styles.simResult, TABULAR_NUMS, { color: palette.positiveColor }]}>
                  {sc.whatIfProj} ₹{projectedAnnualDisplay.toLocaleString("en-IN")}/yr ·{" "}
                  {sc.whatIfPayback} {simPaybackYears} {sc.yrsWord}
                </Text>
                {isRateChanged && (
                  <SpringPressable
                    onPress={handleApplyRate}
                    disabled={applyingRate}
                    style={[styles.applyRateBtn, { backgroundColor: palette.accentColor }]}
                  >
                    <Text style={[styles.applyRateText, { color: palette.pillText }]}>
                      {applyingRate ? copy.settings.savingBtn : `${sc.applyRateBtn} (₹${activeTariff.toFixed(2)})`}
                    </Text>
                  </SpringPressable>
                )}
              </View>
            )}
          </View>

          {/* Section 4: Month Cash Gain & Loss Bridge */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.eyebrow, { color: palette.textMuted, marginBottom: 0 }]}>
                {sc.pnlCap} ({pnl?.daysCount ?? "--"} {sc.pnlDays})
              </Text>
            </View>

            {pnlSegments ? (
              <View
                style={[
                  styles.pnlBarTrack,
                  {
                    backgroundColor: palette.isDark
                      ? "rgba(255, 255, 255, 0.1)"
                      : "rgba(15, 23, 42, 0.06)",
                  },
                ]}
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
                    <View style={[styles.pnlSeg, { width: `${pnlSegments.earnedPct}%`, backgroundColor: "#059669" }]} />
                  ) : null}
                  {pnlSegments.weatherPct > 0.5 ? (
                    <View style={[styles.pnlSeg, { width: `${pnlSegments.weatherPct}%`, backgroundColor: "#0284C7" }]} />
                  ) : null}
                  {pnlSegments.dustPct > 0.5 ? (
                    <View style={[styles.pnlSeg, { width: `${pnlSegments.dustPct}%`, backgroundColor: "#D97706" }]} />
                  ) : null}
                  {pnlSegments.pendingPct > 0.5 ? (
                    <View style={[styles.pnlSeg, { width: `${pnlSegments.pendingPct}%`, backgroundColor: "#94A3B8" }]} />
                  ) : null}
                </Animated.View>
              </View>
            ) : null}

            <View style={[styles.ledgerRow, { borderBottomColor: palette.hairline }]}>
              <View style={styles.dotLabelRow}>
                <View style={[styles.legendDot, { backgroundColor: "#059669" }]} />
                <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]} numberOfLines={1}>
                  {sc.pnlEarned}
                </Text>
              </View>
              {isHydrating ? (
                <SkeletonBox width={70} height={17} borderRadius={5} />
              ) : (
                <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: palette.positiveColor }]}>
                  +₹{(pnl?.earnedInr ?? data.savings.monthInr).toLocaleString("en-IN")}
                </Text>
              )}
            </View>

            <View style={[styles.ledgerRow, { borderBottomColor: palette.hairline }]}>
              <View style={styles.dotLabelRow}>
                <View style={[styles.legendDot, { backgroundColor: "#0284C7" }]} />
                <Text style={[styles.ledgerLabel, { color: palette.textSecondary }]} numberOfLines={1}>
                  {sc.pnlWeather}
                </Text>
              </View>
              {isHydrating ? (
                <SkeletonBox width={64} height={17} borderRadius={5} />
              ) : (
                <Text
                  style={[
                    styles.ledgerVal,
                    TABULAR_NUMS,
                    { color: palette.isDark ? "#38BDF8" : "#0369A1" },
                  ]}
                >
                  -₹{(pnl?.weatherLossInr ?? 0).toLocaleString("en-IN")}
                </Text>
              )}
            </View>

            <View
              style={
                pnl && pnl.pendingSyncInr > 10
                  ? [styles.ledgerRow, { borderBottomColor: palette.hairline }]
                  : styles.ledgerRowNoBorder
              }
            >
              <View style={styles.dotLabelRow}>
                <View style={[styles.legendDot, { backgroundColor: "#D97706" }]} />
                <Text style={[styles.ledgerLabel, { color: palette.textSecondary }]} numberOfLines={1}>
                  {sc.pnlDust}
                </Text>
              </View>
              {isHydrating ? (
                <SkeletonBox width={60} height={17} borderRadius={5} />
              ) : (
                <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: palette.solarGoldColor }]}>
                  -₹{(pnl?.dustLossInr ?? 0).toLocaleString("en-IN")}
                </Text>
              )}
            </View>

            {pnl && pnl.pendingSyncInr > 10 ? (
              <View style={styles.ledgerRowNoBorder}>
                <View style={styles.dotLabelRow}>
                  <View style={[styles.legendDot, { backgroundColor: "#94A3B8" }]} />
                  <Text style={[styles.ledgerLabel, { color: palette.textMuted }]} numberOfLines={1}>
                    {sc.pnlPending}
                  </Text>
                </View>
                <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: palette.textMuted }]}>
                  ~₹{pnl.pendingSyncInr.toLocaleString("en-IN")}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Section 5: Impact on Nature (aligned 3-column strip matching Home) */}
          <View style={styles.sectionBlockLast}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>{sc.natureCap}</Text>
            <View style={styles.envStrip}>
              <View style={styles.envCol}>
                {isHydrating ? (
                  <SkeletonBox width={62} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.envVal, { color: palette.textPrimary }, TABULAR_NUMS]} numberOfLines={1}>
                    {data.environmental.co2AvoidedKg.toLocaleString("en-IN")} kg
                  </Text>
                )}
                <Text style={[styles.envLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.co2Stop}
                </Text>
              </View>
              <View style={[styles.colDivider, { backgroundColor: palette.hairline }]} />
              <View style={styles.envCol}>
                {isHydrating ? (
                  <SkeletonBox width={40} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.envVal, { color: palette.textPrimary }, TABULAR_NUMS]} numberOfLines={1}>
                    {data.environmental.treesEquivalent}
                  </Text>
                )}
                <Text style={[styles.envLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.treesWord}
                </Text>
              </View>
              <View style={[styles.colDivider, { backgroundColor: palette.hairline }]} />
              <View style={styles.envCol}>
                {isHydrating ? (
                  <SkeletonBox width={56} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.envVal, { color: palette.textPrimary }, TABULAR_NUMS]} numberOfLines={1}>
                    {data.environmental.coalSavedKg} kg
                  </Text>
                )}
                <Text style={[styles.envLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.coalWord}
                </Text>
              </View>
            </View>
          </View>
        </ShimmerHost>
      </ScrollView>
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
  headerTitleWrap: { flex: 1, minWidth: 0, marginRight: 10 },
  title: { fontSize: 24, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { fontSize: 12.5, marginTop: 2, fontWeight: "500" },
  heroCard: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
    backgroundColor: "#FFFFFF",
    padding: 18,
    marginBottom: 4,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 6,
  },
  heroBadgeRow: { flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 },
  greenDot: { width: 7, height: 7, borderRadius: 3.5 },
  heroEyebrow: { fontSize: 10.5, fontWeight: "800", letterSpacing: 0.7 },
  roiPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
    backgroundColor: "rgba(5, 150, 105, 0.1)",
  },
  roiPillText: { fontSize: 11, fontWeight: "700" },
  heroValueRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 10,
  },
  heroVal: { fontSize: 38, fontWeight: "800", letterSpacing: -1.2 },
  yrsLeftInline: { fontSize: 12.5, fontWeight: "700" },
  heroSub: { fontSize: 12, marginTop: 2, fontWeight: "500" },
  track: {
    width: "100%",
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(15, 23, 42, 0.07)",
    overflow: "hidden",
    marginTop: 12,
    marginBottom: 14,
  },
  fill: { height: "100%", borderRadius: 3 },
  roiColsRow: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.08)",
  },
  roiCol: { flex: 1, minWidth: 0, paddingHorizontal: 4, gap: 2 },
  roiColLabel: { fontSize: 9.5, fontWeight: "700", letterSpacing: 0.5, color: "#64748B" },
  roiColVal: { fontSize: 13.5, fontWeight: "800", color: "#0F172A" },
  colDivider: { width: StyleSheet.hairlineWidth, backgroundColor: "#E2E8F0", marginVertical: 2 },
  sectionBlock: { paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  sectionBlockLast: { paddingVertical: 18 },
  eyebrow: { fontSize: 10.5, fontWeight: "800", letterSpacing: 0.7, color: "#64748B", marginBottom: 10 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  sectionTitle: { fontSize: 15.5, fontWeight: "700", color: "#0F172A" },
  savedNoticeText: { fontSize: 11.5, fontWeight: "700", marginTop: 2 },
  ledgerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  ledgerRowNoBorder: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 11,
    gap: 10,
  },
  ledgerLeft: { flex: 1, minWidth: 0 },
  ledgerLabel: { fontSize: 14.5, fontWeight: "600", color: "#0F172A" },
  ledgerSub: { fontSize: 11.5, color: "#64748B", marginTop: 2 },
  ledgerVal: { fontSize: 16, fontWeight: "800" },
  quadGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: 14 },
  quadCell: { width: "50%", paddingRight: 10 },
  quadLabel: { fontSize: 11.5, fontWeight: "600", color: "#64748B", marginBottom: 3 },
  quadVal: { fontSize: 16, fontWeight: "700", color: "#0F172A" },
  actionLink: { fontSize: 13, fontWeight: "700" },
  whatIfWrap: { marginTop: 12 },
  subCaption: { fontSize: 12, color: "#64748B", lineHeight: 17 },
  stepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    marginVertical: 10,
  },
  stepCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.1)",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  stepChar: { fontSize: 20, fontWeight: "600", color: "#0F172A" },
  simTariffText: { fontSize: 21, fontWeight: "800", color: "#0F172A" },
  simTariffUnit: { fontSize: 13, fontWeight: "600", color: "#64748B" },
  simResult: { textAlign: "center", fontSize: 13, fontWeight: "700", marginTop: 4 },
  applyRateBtn: {
    marginTop: 12,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  applyRateText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  pnlBarTrack: {
    flexDirection: "row",
    height: 7,
    borderRadius: 4,
    overflow: "hidden",
    backgroundColor: "rgba(15, 23, 42, 0.06)",
    marginTop: 10,
    marginBottom: 8,
    gap: 2,
  },
  pnlSeg: { height: "100%", borderRadius: 2 },
  dotLabelRow: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  envStrip: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingVertical: 14,
    paddingHorizontal: 6,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
  },
  envCol: { flex: 1, minWidth: 0, alignItems: "flex-start", paddingHorizontal: 10, gap: 3 },
  envVal: { fontSize: 17.5, fontWeight: "800", color: "#0F172A" },
  envLabel: { fontSize: 11, fontWeight: "500", color: "#64748B" },
  retryCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
    marginBottom: 12,
  },
  retryHintText: { flex: 1, fontSize: 12.5, fontWeight: "600", color: "#64748B", lineHeight: 18 },
});
