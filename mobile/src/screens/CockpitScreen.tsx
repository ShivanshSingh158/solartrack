import React, { useState, useCallback, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudRain,
  CloudSun,
  Sun,
  UserCheck,
  ZapOff,
} from "lucide-react-native";
import { solarClient, ThreeDayForecastItem } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import { useSolarApp } from "../context/SolarAppContext";
import { AtmosphericBackground } from "../components/AtmosphericBackground";
import { TachometerGauge } from "../components/TachometerGauge";
import { RollingNumber } from "../components/RollingNumber";
import { SpringPressable } from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import {
  localizeCleanAdvice,
  localizeCleanLabel,
  localizeWeatherCondition,
} from "../i18n/solarCopy";
import { getAtmospherePalette, TABULAR_NUMS } from "../theme/solarTheme";
import { formatDateIN, getTodayIstParts } from "../utils/indianFormat";

interface CockpitScreenProps {
  onNavigateHistory: () => void;
  onOpenContextSwitcher: () => void;
  onOpenLinkAccount: () => void;
}

function formatCompactKwh(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "0";
  return val >= 100 ? Math.round(val).toString() : val.toFixed(1);
}

function renderHorizonIcon(item: ThreeDayForecastItem, goldColor: string) {
  const c = String(item.condition || "").toLowerCase();
  const type = String(item.conditionType || "").toLowerCase();
  if ((item.rainProbPct ?? 0) >= 45 || type.includes("rain") || type.includes("shower") || c.includes("rain") || c.includes("drizzle")) {
    return <CloudRain size={16} color="#0284C7" />;
  }
  if (type === "cloudy" || c.includes("overcast")) {
    return <Cloud size={16} color="#64748B" />;
  }
  if (type === "partly_cloudy" || c.includes("partly") || c.includes("cloud")) {
    return <CloudSun size={16} color={goldColor} />;
  }
  return <Sun size={16} color={goldColor} />;
}

export const CockpitScreen: React.FC<CockpitScreenProps> = React.memo(
  ({ onNavigateHistory, onOpenContextSwitcher, onOpenLinkAccount }) => {
    const {
      user,
      activeContext,
      overview,
      isOffline,
      isSyncing,
      lastSyncedAtMs,
      atmosphereMode,
      isAtmospherePreview,
      refreshOverview,
      invalidateAndSyncAll,
      setActiveContext,
    } = useSolarApp();
    const { lang, copy } = useAppLanguage();
    const c = copy.cockpit;
    const insets = useSafeAreaInsets();

    const [refreshing, setRefreshing] = useState(false);
    const [cleaningSaving, setCleaningSaving] = useState(false);

    const palette = useMemo(() => getAtmospherePalette(atmosphereMode), [atmosphereMode]);
    const todayDateLabel = useMemo(
      () => `${copy.common.today} · ${getTodayIstParts().displayIN}`,
      [copy.common.today]
    );
    const lastSyncedTimeLabel = useMemo(() => {
      if (!lastSyncedAtMs) return null;
      try {
        return new Date(lastSyncedAtMs).toLocaleTimeString("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        });
      } catch {
        return null;
      }
    }, [lastSyncedAtMs]);

    const onRefresh = useCallback(async () => {
      setRefreshing(true);
      await refreshOverview(true);
      setRefreshing(false);
    }, [refreshOverview]);

    const handleLogClean = useCallback(() => {
      Alert.alert(c.confirmWashTitle, c.confirmWashMsg, [
        { text: copy.common.cancel, style: "cancel" },
        {
          text: c.markWashedBtn,
          onPress: async () => {
            setCleaningSaving(true);
            const ok = await solarClient.cleanPanels(undefined, "Washed panels today", "add");
            setCleaningSaving(false);
            if (ok) {
              triggerHaptic("success");
              await invalidateAndSyncAll(false);
            } else {
              Alert.alert(copy.common.syncError, c.washSyncErr);
            }
          },
        },
      ]);
    }, [c, copy.common.cancel, copy.common.syncError, invalidateAndSyncAll]);

    const plantsCount = user.plants?.length || overview?.fleetPlantCount || 1;
    const accountsCount = user.accounts?.length || overview?.accountsCount || 1;
    const headerTitle = overview?.meta?.plantName || user.plantName || "Solar Plant";

    const activePlantObj = useMemo(
      () => (user.plants || []).find((p) => p.stationId === activeContext) || null,
      [user.plants, activeContext]
    );
    const activeUserIdLabel = useMemo(() => {
      if (overview?.isCombined && accountsCount > 1) {
        return `${user.username} + ${accountsCount - 1} ID`;
      }
      return (
        activePlantObj?.username ||
        overview?.meta?.primaryUsername ||
        user.username ||
        "Waaree ID"
      );
    }, [overview?.isCombined, overview?.meta?.primaryUsername, accountsCount, user.username, activePlantObj?.username]);

    const isNight = overview?.systemStatus?.isNight ?? false;
    const isBootstrapping = !overview;

    const todayKwh = overview ? formatCompactKwh(overview.energy.todayKwh) : "0";
    const monthKwh = overview ? formatCompactKwh(overview.energy.monthKwh) : "0";
    const lifetimeKwh = overview ? formatCompactKwh(overview.energy.lifetimeKwh) : "0";

    const todaySaved = overview ? overview.energy.todaySavingsInr.toLocaleString("en-IN") : "0";
    const monthSaved = overview ? overview.energy.monthSavingsInr.toLocaleString("en-IN") : "0";
    const lifetimeSaved = overview ? overview.energy.lifetimeSavingsInr.toLocaleString("en-IN") : "0";

    const showHeavyWindow =
      overview && !isNight && (overview.heavyLoadWindow.active || overview.heavyLoadWindow.upcoming);

    const connectedModules = useMemo(() => {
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
        isOnline: false,
        lastUpdateDate: copy.common.connecting,
      }));
    }, [overview?.plantsBreakdown, user.plants, user.username, copy.common.connecting]);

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
    const weeklyLossInr = overview?.panelHygiene?.weeklyLossInr ?? 0;
    const powerLossPct = overview?.panelHygiene?.powerLossPct ?? 0;
    const rainHold = overview?.panelHygiene?.rainHold || null;

    return (
      <AtmosphericBackground mode={atmosphereMode}>
        <ScrollView
          style={styles.container}
          contentContainerStyle={[
            styles.content,
            { paddingTop: Math.max(insets.top + 8, 22) },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={palette.accentColor}
            />
          }
          showsVerticalScrollIndicator={false}
        >
          {/* Upper Bar: Plant Selector + @UserID on Left, EN/HI Language Switch + Date on Right */}
          <View style={styles.topBar}>
            <SpringPressable
              onPress={onOpenContextSwitcher}
              style={[
                styles.plantTriggerPill,
                {
                  backgroundColor: palette.glassBg,
                  borderColor: palette.hairline,
                },
              ]}
            >
              <View
                style={[
                  styles.liveIndicatorDot,
                  {
                    backgroundColor: alertBanner
                      ? "#DC2626"
                      : isOffline
                      ? palette.solarGoldColor
                      : palette.positiveColor,
                  },
                ]}
              />
              <View style={styles.headerTextCol}>
                <Text style={[styles.plantTitle, { color: palette.textPrimary }]} numberOfLines={1}>
                  {headerTitle}
                </Text>
                <Text style={[styles.userIdSub, { color: palette.textMuted }]} numberOfLines={1}>
                  @{activeUserIdLabel} ·{" "}
                  {plantsCount > 1
                    ? `${plantsCount} ${copy.common.modules}`
                    : `${(overview?.meta.capacityKwp ?? user.capacityKwp ?? 3.0).toFixed(1)} kWp`}
                </Text>
              </View>
              <ChevronDown size={15} color={palette.textMuted} style={{ marginLeft: 5, opacity: 0.8 }} />
            </SpringPressable>

            <View style={styles.rightHeader}>
              <LanguageSwitchPill compact />
              <Text style={[styles.dateText, TABULAR_NUMS, { color: palette.textMuted }]} numberOfLines={1}>
                {isOffline
                  ? `${c.offlinePrefix} · ${lastSyncedTimeLabel || formatDateIN(getTodayIstParts().ymd)}`
                  : isSyncing && overview
                  ? `${lang === "hi" ? "सिंक..." : "Syncing..."} · ${getTodayIstParts().displayIN}`
                  : todayDateLabel}
              </Text>
            </View>
          </View>

          {/* Active Alert Banner (Power Cut or Daytime Offline — shown ONLY when triggered) */}
          {alertBanner ? (
            <LinearGradient
              colors={
                alertBanner.type === "grid_cut"
                  ? ["rgba(254, 226, 226, 0.90)", "rgba(255, 241, 242, 0.92)"]
                  : ["rgba(254, 243, 199, 0.90)", "rgba(255, 251, 235, 0.92)"]
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[
                styles.alertBannerCard,
                {
                  borderColor:
                    alertBanner.type === "grid_cut"
                      ? "rgba(220, 38, 38, 0.28)"
                      : "rgba(217, 119, 6, 0.30)",
                },
              ]}
            >
              <View style={styles.alertIconBox}>
                {alertBanner.type === "grid_cut" ? (
                  <ZapOff size={16} color="#DC2626" />
                ) : (
                  <AlertTriangle size={16} color="#D97706" />
                )}
              </View>
              <View style={styles.alertTextWrap}>
                <View style={styles.alertTitleRow}>
                  <Text
                    style={[
                      styles.alertTitle,
                      { color: alertBanner.type === "grid_cut" ? "#991B1B" : "#92400E" },
                    ]}
                    numberOfLines={1}
                  >
                    {alertBanner.type === "grid_cut" ? c.gridCutHeadline : c.offlineHeadline}
                  </Text>
                  <Text
                    style={[
                      styles.alertTime,
                      TABULAR_NUMS,
                      { color: alertBanner.type === "grid_cut" ? "#B91C1C" : "#B45309" },
                    ]}
                  >
                    {localizeCleanLabel(alertBanner.timeLabel, lang)}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.alertDetail,
                    { color: alertBanner.type === "grid_cut" ? "#7F1D1D" : "#78350F" },
                  ]}
                  numberOfLines={2}
                >
                  {alertBanner.type === "grid_cut" ? c.gridCutFallback : c.offlineDetail}
                </Text>
              </View>
            </LinearGradient>
          ) : null}

          {/* Animated Website-Grade Cockpit Sky Hero Stage */}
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
            sunriseLabel={overview?.meta.sunriseLabel}
            sunsetLabel={overview?.meta.sunsetLabel}
            lastUpdateDate={overview?.meta.lastUpdateDate}
            weather={overview?.weather}
            loading={isBootstrapping}
            isPreview={isAtmospherePreview}
          />

          <ShimmerHost isDark={false} style={styles.body}>
            {/* Unified Off-White Glass 3-Column Metrics Strip */}
            <View
              style={[
                styles.metricsGlassCard,
                {
                  backgroundColor: palette.glassBg,
                  borderColor: palette.hairline,
                  shadowColor: palette.shadowColor,
                },
              ]}
            >
              <View style={styles.metricCol}>
                <Text
                  style={[styles.metricLabel, { color: palette.textMuted }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                >
                  {c.todayCap}
                </Text>
                {isBootstrapping ? (
                  <>
                    <SkeletonBox width={68} height={22} borderRadius={6} style={{ marginBottom: 6 }} />
                    <SkeletonBox width={54} height={13} borderRadius={5} />
                  </>
                ) : (
                  <>
                    <View style={styles.metricValRow}>
                      <RollingNumber
                        value={todayKwh}
                        style={[styles.metricNumber, { color: palette.textPrimary }]}
                        suffix=" kWh"
                        suffixStyle={[styles.metricUnit, { color: palette.textMuted }]}
                      />
                    </View>
                    <RollingNumber
                      prefix="₹"
                      value={todaySaved}
                      suffix={` ${c.savedWord}`}
                      style={[styles.metricSaved, { color: palette.positiveColor }]}
                      suffixStyle={[styles.metricSaved, { color: palette.positiveColor }]}
                    />
                  </>
                )}
              </View>

              <View style={[styles.colDivider, { backgroundColor: palette.hairline }]} />

              <View style={styles.metricCol}>
                <Text
                  style={[styles.metricLabel, { color: palette.textMuted }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                >
                  {c.monthCap}
                </Text>
                {isBootstrapping ? (
                  <>
                    <SkeletonBox width={72} height={22} borderRadius={6} style={{ marginBottom: 6 }} />
                    <SkeletonBox width={60} height={13} borderRadius={5} />
                  </>
                ) : (
                  <>
                    <View style={styles.metricValRow}>
                      <RollingNumber
                        value={monthKwh}
                        style={[styles.metricNumber, { color: palette.textPrimary }]}
                        suffix=" kWh"
                        suffixStyle={[styles.metricUnit, { color: palette.textMuted }]}
                      />
                    </View>
                    <RollingNumber
                      prefix="₹"
                      value={monthSaved}
                      suffix={` ${c.savedWord}`}
                      style={[styles.metricSaved, { color: palette.positiveColor }]}
                      suffixStyle={[styles.metricSaved, { color: palette.positiveColor }]}
                    />
                  </>
                )}
              </View>

              <View style={[styles.colDivider, { backgroundColor: palette.hairline }]} />

              <View style={styles.metricCol}>
                <Text
                  style={[styles.metricLabel, { color: palette.textMuted }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                >
                  {c.totalCap}
                </Text>
                {isBootstrapping ? (
                  <>
                    <SkeletonBox width={72} height={22} borderRadius={6} style={{ marginBottom: 6 }} />
                    <SkeletonBox width={60} height={13} borderRadius={5} />
                  </>
                ) : (
                  <>
                    <View style={styles.metricValRow}>
                      <RollingNumber
                        value={lifetimeKwh}
                        style={[styles.metricNumber, { color: palette.textPrimary }]}
                        suffix=" kWh"
                        suffixStyle={[styles.metricUnit, { color: palette.textMuted }]}
                      />
                    </View>
                    <RollingNumber
                      prefix="₹"
                      value={lifetimeSaved}
                      suffix={` ${c.savedWord}`}
                      style={[styles.metricSaved, { color: palette.positiveColor }]}
                      suffixStyle={[styles.metricSaved, { color: palette.positiveColor }]}
                    />
                  </>
                )}
              </View>
            </View>

            {/* Heavy Appliances Window */}
            {showHeavyWindow && overview ? (
              <LinearGradient
                colors={["rgba(254, 243, 199, 0.72)", "rgba(255, 255, 255, 0.85)"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.heavyBand, { borderColor: "rgba(217, 119, 6, 0.22)" }]}
              >
                <View style={styles.heavyHeader}>
                  <Text style={[styles.heavyTitle, { color: palette.textPrimary }]} numberOfLines={1}>
                    {overview.heavyLoadWindow.active ? c.heavyActive : c.heavyUpcoming}
                  </Text>
                  <Text style={[styles.heavyTime, TABULAR_NUMS, { color: palette.solarGoldColor }]}>
                    {overview.heavyLoadWindow.active
                      ? `${c.until} ${overview.heavyLoadWindow.endLabel}`
                      : `${c.at} ${overview.heavyLoadWindow.startLabel}`}
                  </Text>
                </View>
                <Text style={[styles.heavyDesc, { color: palette.textSecondary }]}>
                  {c.heavyDesc}
                </Text>
              </LinearGradient>
            ) : null}

            {/* Your Solar Systems — Switcher & Add Account */}
            <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
              <View style={styles.rowBetween}>
                <View style={styles.connectedTitleRow}>
                  <UserCheck size={14} color={palette.textMuted} style={{ marginRight: 6 }} />
                  <Text
                    style={[styles.sectionEyebrow, { color: palette.textMuted, marginBottom: 0 }]}
                    numberOfLines={1}
                  >
                    {c.yourSystems} ({overview?.onlineCount ?? 0}/{connectedModules.length} {c.liveSuffix})
                  </Text>
                </View>

                <View style={styles.connectedActions}>
                  {!overview?.isCombined && connectedModules.length > 1 ? (
                    <SpringPressable onPress={() => setActiveContext("combined")}>
                      <Text style={[styles.actionTextLink, { color: palette.positiveColor, marginRight: 12 }]}>
                        {c.combineAll}
                      </Text>
                    </SpringPressable>
                  ) : null}
                  <SpringPressable onPress={onOpenLinkAccount}>
                    <Text style={[styles.actionTextLink, { color: palette.accentColor }]}>
                      {c.addId}
                    </Text>
                  </SpringPressable>
                </View>
              </View>

              <View style={styles.modulesList}>
                {connectedModules.map((p) => {
                  const isFocused = !overview?.isCombined && activeContext === p.stationId;
                  return (
                    <SpringPressable
                      key={p.stationId}
                      onPress={() =>
                        setActiveContext(
                          isFocused && connectedModules.length > 1 ? "combined" : p.stationId
                        )
                      }
                      style={[
                        styles.fleetRow,
                        isFocused && {
                          backgroundColor: "rgba(17, 24, 39, 0.04)",
                          borderRadius: 12,
                          paddingHorizontal: 8,
                          marginHorizontal: -8,
                        },
                      ]}
                    >
                      <View style={styles.fleetLeft}>
                        <View
                          style={[
                            styles.smallDot,
                            {
                              backgroundColor: p.isOnline
                                ? palette.positiveColor
                                : palette.textMuted,
                            },
                          ]}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.fleetName, { color: palette.textPrimary }]} numberOfLines={1}>
                            {p.plantName}
                            {isFocused ? ` · ${c.focused}` : ""}
                          </Text>
                          <Text style={[styles.fleetUser, { color: palette.textMuted }]} numberOfLines={1}>
                            @{p.username || user.username} · {p.capacityKwp.toFixed(1)} kWp
                          </Text>
                        </View>
                      </View>
                      <View style={styles.fleetRight}>
                        <RollingNumber
                          value={p.liveKw.toFixed(2)}
                          suffix=" kW"
                          style={[styles.fleetKw, { color: palette.textPrimary }]}
                          suffixStyle={[styles.fleetKwUnit, { color: palette.textMuted }]}
                        />
                        <Text style={[styles.fleetKwh, TABULAR_NUMS, { color: palette.textMuted }]}>
                          {p.todayKwh.toFixed(1)} {c.todayKwhUnit}
                        </Text>
                      </View>
                    </SpringPressable>
                  );
                })}
              </View>
            </View>

            {/* Panel Cleaning */}
            <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>{c.panelsTitle}</Text>
                <SpringPressable
                  onPress={handleLogClean}
                  disabled={cleaningSaving}
                  style={[styles.pillAction, { backgroundColor: palette.accentColor }]}
                >
                  <Text style={[styles.actionLink, { color: "#FFFFFF" }]}>
                    {cleaningSaving ? c.savingWash : c.logWash}
                  </Text>
                </SpringPressable>
              </View>

              <View style={styles.panelScoreLine}>
                {isBootstrapping ? (
                  <>
                    <SkeletonBox width={96} height={24} borderRadius={6} />
                    <SkeletonBox width={110} height={14} borderRadius={5} />
                  </>
                ) : (
                  <>
                    <RollingNumber
                      value={String(overview.panelHygiene.cleanlinessScorePct)}
                      suffix={c.pctClean}
                      style={[styles.panelScore, { color: palette.textPrimary }]}
                      suffixStyle={[styles.panelScoreUnit, { color: palette.positiveColor }]}
                    />
                    <Text
                      style={[styles.panelWashed, TABULAR_NUMS, { color: palette.textMuted }]}
                      numberOfLines={1}
                    >
                      {c.dustLossPrefix} -{powerLossPct.toFixed(1)}% (~₹{Math.round(weeklyLossInr).toLocaleString("en-IN")}{c.wkUnit})
                    </Text>
                  </>
                )}
              </View>

              <View
                style={[styles.cleanTrack, { backgroundColor: "rgba(17, 24, 39, 0.08)" }]}
              >
                <LinearGradient
                  colors={rainHold ? ["#0EA5E9", "#0284C7"] : ["#10B981", "#059669"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[
                    styles.cleanFill,
                    { width: `${overview?.panelHygiene.cleanlinessScorePct ?? 0}%` },
                  ]}
                />
              </View>

              {isBootstrapping ? (
                <SkeletonBox width="75%" height={14} borderRadius={5} />
              ) : (
                <>
                  <Text style={[styles.subCaption, TABULAR_NUMS, { color: palette.textMuted }]}>
                    {c.lastWashedPrefix}: {localizeCleanLabel(overview.panelHygiene.lastCleanLabel, lang)} ·{" "}
                    {localizeCleanAdvice(
                      overview.panelHygiene.actionHeadline,
                      overview.panelHygiene.needsWash,
                      lang
                    )}
                  </Text>
                  {rainHold ? (
                    <View style={styles.rainHoldStrip}>
                      <CloudRain size={14} color="#0369A1" style={{ marginRight: 6 }} />
                      <Text style={styles.rainHoldText}>
                        {c.rainHoldPrefix} {localizeCleanLabel(rainHold.shortLabel, lang)} (~{rainHold.rainMm} mm){" "}
                        {c.rainHoldSuffix}
                      </Text>
                    </View>
                  ) : null}
                </>
              )}
            </View>

            {/* Next 3 Days Forecast */}
            <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
              <View style={[styles.rowBetween, { marginBottom: 10 }]}>
                <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>{c.next3Days}</Text>
                <Text style={[styles.subCaption, { color: palette.textMuted }]}>
                  {c.expectedPower}
                </Text>
              </View>

              {isBootstrapping ? (
                <View style={styles.horizonRow}>
                  {[0, 1, 2].map((i) => (
                    <SkeletonBox key={i} width="31%" height={84} borderRadius={16} />
                  ))}
                </View>
              ) : (
                <View style={styles.horizonRow}>
                  {threeDayItems.map((dayItem, idx) => {
                    const showRainWarn = (dayItem.rainProbPct ?? 0) >= 35;
                    const condText = localizeWeatherCondition(dayItem.condition, lang)
                      .replace(/^(Mainly |Partly )/, "");
                    return (
                      <View
                        key={`${dayItem.date}_${idx}`}
                        style={[
                          styles.horizonCard,
                          {
                            backgroundColor: palette.glassBg,
                            borderColor: showRainWarn
                              ? "rgba(2, 132, 199, 0.25)"
                              : palette.hairline,
                          },
                        ]}
                      >
                        <View style={styles.horizonTop}>
                          <Text
                            style={[styles.horizonDate, { color: palette.textSecondary }]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.82}
                          >
                            {idx === 0 ? c.tomorrow : localizeCleanLabel(dayItem.date, lang)}
                          </Text>
                          {renderHorizonIcon(dayItem, palette.solarGoldColor)}
                        </View>

                        <View style={styles.horizonValWrap}>
                          <RollingNumber
                            prefix="~"
                            value={dayItem.expectedKwh.toFixed(1)}
                            suffix=" kWh"
                            style={[styles.horizonKwh, { color: palette.textPrimary }]}
                            suffixStyle={[styles.horizonUnit, { color: palette.textMuted }]}
                          />
                        </View>

                        <Text
                          style={[
                            styles.horizonCond,
                            { color: showRainWarn ? "#0369A1" : palette.textMuted },
                          ]}
                          numberOfLines={1}
                        >
                          {showRainWarn ? `${c.rainWord} ${dayItem.rainProbPct}%` : condText}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Jump to 5-Minute Solar Graph & History */}
            <SpringPressable style={styles.curveJumpRow} onPress={onNavigateHistory}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>
                  {c.graphCardTitle}
                </Text>
                <Text style={[styles.subCaption, { color: palette.textMuted, marginTop: 2 }]}>
                  {c.graphCardSub}
                </Text>
              </View>
              <ChevronRight size={20} color={palette.textMuted} />
            </SpringPressable>
          </ShimmerHost>
        </ScrollView>
      </AtmosphericBackground>
    );
  }
);

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingBottom: 118 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  plantTriggerPill: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: 1,
  },
  liveIndicatorDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 8,
  },
  headerTextCol: {
    flex: 1,
  },
  plantTitle: {
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  userIdSub: {
    fontSize: 10.5,
    fontWeight: "600",
    marginTop: 1,
  },
  rightHeader: {
    alignItems: "flex-end",
    justifyContent: "center",
    gap: 4,
    flexShrink: 0,
  },
  dateText: {
    fontSize: 10.5,
    fontWeight: "600",
  },
  alertBannerCard: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
  },
  alertIconBox: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: "rgba(255, 255, 255, 0.72)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  alertTextWrap: {
    flex: 1,
  },
  alertTitleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  alertTitle: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  alertTime: {
    fontSize: 10.5,
    fontWeight: "600",
  },
  alertDetail: {
    fontSize: 11.5,
    marginTop: 2,
    lineHeight: 15.5,
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  metricsGlassCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 16,
    paddingHorizontal: 10,
    borderRadius: 22,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
    elevation: 2,
  },
  metricCol: {
    flex: 1,
    alignItems: "flex-start",
    paddingHorizontal: 6,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  metricValRow: {
    flexDirection: "row",
    alignItems: "baseline",
    marginBottom: 4,
  },
  metricNumber: {
    fontSize: 19,
    fontWeight: "700",
    letterSpacing: -0.6,
  },
  metricUnit: {
    fontSize: 11,
    fontWeight: "600",
  },
  metricSaved: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  colDivider: {
    width: StyleSheet.hairlineWidth,
    height: 44,
    marginHorizontal: 2,
  },
  heavyBand: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 14,
  },
  heavyHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  heavyTitle: {
    fontSize: 14,
    fontWeight: "700",
    flex: 1,
    marginRight: 8,
    letterSpacing: -0.2,
  },
  heavyTime: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  heavyDesc: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  sectionBlock: {
    paddingVertical: 18,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionEyebrow: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  connectedTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 8,
  },
  connectedActions: {
    flexDirection: "row",
    alignItems: "center",
  },
  actionTextLink: {
    fontSize: 12,
    fontWeight: "700",
  },
  modulesList: {
    marginTop: 10,
  },
  fleetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 9,
  },
  fleetLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 8,
  },
  smallDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 10,
  },
  fleetName: {
    fontSize: 14.5,
    fontWeight: "600",
  },
  fleetUser: {
    fontSize: 11.5,
    marginTop: 1,
  },
  fleetRight: {
    alignItems: "flex-end",
  },
  fleetKw: {
    fontSize: 14.5,
    fontWeight: "700",
  },
  fleetKwUnit: {
    fontSize: 11,
    fontWeight: "600",
  },
  fleetKwh: {
    fontSize: 11,
    marginTop: 1,
  },
  rowBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  rowTitle: {
    fontSize: 15.5,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  pillAction: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 99,
  },
  actionLink: {
    fontSize: 12,
    fontWeight: "700",
  },
  panelScoreLine: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginTop: 8,
    marginBottom: 10,
  },
  panelScore: {
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  panelScoreUnit: {
    fontSize: 15,
    fontWeight: "700",
  },
  panelWashed: {
    fontSize: 12,
    fontWeight: "600",
    marginLeft: 8,
    flexShrink: 1,
  },
  cleanTrack: {
    width: "100%",
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
    marginBottom: 8,
  },
  cleanFill: {
    height: "100%",
    borderRadius: 3,
  },
  subCaption: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  rainHoldStrip: {
    marginTop: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: "rgba(224, 242, 254, 0.85)",
    borderWidth: 1,
    borderColor: "rgba(2, 132, 199, 0.20)",
    flexDirection: "row",
    alignItems: "center",
  },
  rainHoldText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: "#0369A1",
    flex: 1,
  },
  horizonRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  horizonCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 11,
  },
  horizonTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 7,
  },
  horizonDate: {
    fontSize: 11,
    fontWeight: "700",
    flexShrink: 1,
    marginRight: 4,
  },
  horizonValWrap: {
    marginBottom: 4,
  },
  horizonKwh: {
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  horizonUnit: {
    fontSize: 10.5,
    fontWeight: "600",
  },
  horizonCond: {
    fontSize: 10.5,
    fontWeight: "600",
  },
  curveJumpRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 18,
    paddingHorizontal: 4,
  },
});
