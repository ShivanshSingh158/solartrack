import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import {
  View,
  StyleSheet,
  ScrollView,
  Alert,
} from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import {
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudRain,
  CloudSun,
  Plus,
  Sun,
  ZapOff,
} from "lucide-react-native";
import { solarClient, PlantBreakdownItem, ThreeDayForecastItem } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import {
  useSolarActions,
  useSolarMeta,
  useSolarOverview,
  useSolarSyncStatus,
} from "../context/SolarAppContext";
import { TachometerGauge } from "../components/TachometerGauge";
import { RollingNumber } from "../components/RollingNumber";
import {
  AnimatedProgressFill,
  configureNextEase,
  SpringPressable,
} from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import {
  localizeCleanLabel,
  localizeWeatherCondition,
} from "../i18n/solarCopy";
import { getAtmospherePalette, TABULAR_NUMS } from "../theme/solarTheme";

interface CockpitScreenProps {
  onNavigateHistory: () => void;
  onOpenContextSwitcher: () => void;
  onOpenLinkAccount: () => void;
}

function formatCompactKwh(val: number, precisionSmall = false): string {
  if (!Number.isFinite(val) || val <= 0) return "0";
  if (precisionSmall && val < 10) return val.toFixed(2);
  return val >= 100 ? Math.round(val).toString() : val.toFixed(1);
}

function renderHorizonIcon(item: ThreeDayForecastItem, goldColor: string) {
  const c = String(item.condition || "").toLowerCase();
  const type = String(item.conditionType || "").toLowerCase();
  if (
    (item.rainProbPct ?? 0) >= 45 ||
    type.includes("rain") ||
    type.includes("shower") ||
    c.includes("rain") ||
    c.includes("drizzle")
  ) {
    return <CloudRain size={14} color="#0284C7" />;
  }
  if (type === "cloudy" || c.includes("overcast")) {
    return <Cloud size={14} color="#64748B" />;
  }
  if (type === "partly_cloudy" || c.includes("partly") || c.includes("cloud")) {
    return <CloudSun size={14} color={goldColor} />;
  }
  return <Sun size={14} color={goldColor} />;
}

function formatShortCondition(raw: string, lang: "en" | "hi"): string {
  const localized = localizeWeatherCondition(raw, lang)
    .replace(/^(Mainly |Partly )/, "")
    .replace(/\s*·\s*/g, " ");
  return localized;
}

const CockpitStatusDot = React.memo<{
  showGridCutOnly: boolean;
  isEstimatedDay: boolean;
  dataState?: string;
}>(({ showGridCutOnly, isEstimatedDay, dataState }) => {
  const { isOffline } = useSolarSyncStatus();
  const color = showGridCutOnly
    ? "#DC2626"
    : isOffline || isEstimatedDay || dataState === "CACHED"
    ? "#D97706"
    : "#10B981";
  return <View style={[styles.liveDot, { backgroundColor: color }]} />;
});

const CockpitBootShimmerHost = React.memo<{
  isBootstrapping: boolean;
  isDark: boolean;
  isForeground: boolean;
  style: any;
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
  cardBorder: string;
  textMuted: string;
  loadFailedHint: string;
  autoUpdatingHint: string;
  waitingNetworkHint: string;
}>(
  ({
    isBootstrapping,
    cardBg,
    cardBorder,
    textMuted,
    loadFailedHint,
    autoUpdatingHint,
    waitingNetworkHint,
  }) => {
    const { isOffline, isDeviceOffline } = useSolarSyncStatus();
    if (!isBootstrapping || !isOffline) return null;
    return (
      <View style={[styles.retryCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
        <Text style={[styles.retryHintText, { color: textMuted }]}>
          {loadFailedHint} {isDeviceOffline ? waitingNetworkHint : autoUpdatingHint}
        </Text>
      </View>
    );
  }
);

export const CockpitScreen: React.FC<CockpitScreenProps> = React.memo(
  ({ onNavigateHistory, onOpenContextSwitcher, onOpenLinkAccount }) => {
    const {
      user,
      activeContext,
      isForeground,
      atmosphereMode,
      isAtmospherePreview,
      activeIncidents,
    } = useSolarMeta();
    const overview = useSolarOverview();
    const { invalidateAndSyncAll, setActiveContext } = useSolarActions();
    const { lang, copy } = useAppLanguage();
    const c = copy.cockpit;
    const insets = useSafeAreaInsets();

    const [cleaningSaving, setCleaningSaving] = useState(false);

    const palette = useMemo(() => getAtmospherePalette(atmosphereMode), [atmosphereMode]);

    const runCleanForTarget = useCallback(
      async (targetSid?: string) => {
        setCleaningSaving(true);
        const ok = await solarClient.cleanPanels(undefined, "Washed panels today", "add", targetSid);
        setCleaningSaving(false);
        if (ok) {
          triggerHaptic("success");
          await invalidateAndSyncAll(false);
        } else {
          Alert.alert(copy.common.syncError, c.washSyncErr);
        }
      },
      [c.washSyncErr, copy.common.syncError, invalidateAndSyncAll]
    );

    const handleLogClean = useCallback(() => {
      const washTargets = overview?.washTargets || [];
      if (activeContext === "combined" && washTargets.length >= 2) {
        Alert.alert(c.washWhichTitle, c.confirmWashMsg, [
          ...washTargets.slice(0, 2).map((wt) => ({
            text: wt.plantName,
            onPress: () => {
              void runCleanForTarget(wt.stationId);
            },
          })),
          {
            text: c.washBothBtn,
            onPress: () => {
              void runCleanForTarget("combined");
            },
          },
          { text: copy.common.cancel, style: "cancel" as const },
        ]);
        return;
      }

      Alert.alert(c.confirmWashTitle, c.confirmWashMsg, [
        { text: copy.common.cancel, style: "cancel" },
        {
          text: c.markWashedBtn,
          onPress: () => {
            void runCleanForTarget(activeContext !== "combined" ? activeContext : undefined);
          },
        },
      ]);
    }, [
      activeContext,
      c.confirmWashMsg,
      c.confirmWashTitle,
      c.markWashedBtn,
      c.washBothBtn,
      c.washWhichTitle,
      copy.common.cancel,
      overview?.washTargets,
      runCleanForTarget,
    ]);

    const headerTitle = overview?.meta?.plantName || user.plantName || "Solar Plant";
    const isNight = overview?.systemStatus?.isNight ?? false;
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

    // Concise single-line clean wash caption (strips trailing duplicate percentages or dew prose)
    const washSummaryLine = useMemo(() => {
      if (!overview?.panelHygiene) return "";
      if (!overview.isCombined && overview.panelHygiene.washConfigured === false) {
        return c.logFirstWash;
      }
      const dateText = localizeCleanLabel(overview.panelHygiene.lastCleanLabel, lang);
      if (rainHold) {
        return `${dateText} · ${c.rainHoldPrefix} ${localizeCleanLabel(rainHold.shortLabel, lang)}`;
      }
      return `${c.lastWashedPrefix}: ${dateText}`;
    }, [overview?.isCombined, overview?.panelHygiene, lang, rainHold, c.logFirstWash, c.lastWashedPrefix, c.rainHoldPrefix]);

    return (
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top + 8, 20) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Balanced Minimal Top Bar: Matched 36px height on left selector & right language pill */}
        <View style={styles.topBar}>
          <SpringPressable
            onPress={onOpenContextSwitcher}
            hitSlop={8}
            accessibilityLabel={`${headerTitle} · ${copy.modals.selectSystem}`}
            containerStyle={styles.plantTriggerWrap}
            style={[
              styles.plantTriggerPill,
              {
                backgroundColor: palette.cardBg,
                borderColor: palette.cardBorder,
              },
            ]}
          >
            <CockpitStatusDot
              showGridCutOnly={showGridCutOnly}
              isEstimatedDay={isEstimatedDay}
              dataState={overview?.meta?.dataState}
            />
            <Text style={[styles.plantTitle, { color: palette.textPrimary }]} numberOfLines={1}>
              {headerTitle}
            </Text>
            <ChevronDown size={14} color={palette.textMuted} style={{ marginLeft: 4 }} />
          </SpringPressable>

          <LanguageSwitchPill compact isDark={palette.isDark} />
        </View>

        {/* Show critical alert bar ONLY on active power cut (offline sleep/daytime stays calmly inside Hero) */}
        {showGridCutOnly && alertBanner ? (
          <View
            style={[
              styles.gridCutBar,
              palette.isDark && {
                backgroundColor: "rgba(127, 29, 29, 0.35)",
                borderColor: "rgba(248, 113, 113, 0.35)",
              },
            ]}
          >
            <ZapOff size={14} color={palette.dangerColor} style={{ marginRight: 7 }} />
            <Text
              style={[styles.gridCutText, palette.isDark && { color: "#FCA5A5" }]}
              numberOfLines={1}
            >
              {alertBanner?.headline || c.gridCutHeadline} · {localizeCleanLabel(alertBanner.timeLabel, lang)}
            </Text>
          </View>
        ) : null}

        {!showGridCutOnly && activeIncidents.length > 0 ? (
          <View
            style={[
              styles.gridCutBar,
              {
                backgroundColor: palette.isDark ? "rgba(217, 119, 6, 0.22)" : "#FFFBEB",
                borderColor: palette.isDark ? "rgba(251, 191, 36, 0.35)" : "#FDE68A",
              },
            ]}
          >
            <View
              style={[
                styles.smallDot,
                {
                  backgroundColor:
                    activeIncidents[0].severity === "critical" ? "#EF4444" : "#D97706",
                  marginRight: 8,
                },
              ]}
            />
            <Text
              style={[
                styles.gridCutText,
                { color: palette.isDark ? "#FDE68A" : "#92400E" },
              ]}
              numberOfLines={2}
            >
              {activeIncidents[0].plantName}: {activeIncidents[0].title}
            </Text>
          </View>
        ) : null}

        {/* Primary Focal Card: Minimal Atmospheric Power Stage */}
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
          active={isForeground}
        />

        <CockpitBootShimmerHost
          isBootstrapping={isBootstrapping}
          isDark={palette.isDark}
          isForeground={isForeground}
          style={styles.body}
        >
          <CockpitAutoSyncNotice
            isBootstrapping={isBootstrapping}
            cardBg={palette.cardBg}
            cardBorder={palette.cardBorder}
            textMuted={palette.textMuted}
            loadFailedHint={copy.common.loadFailedHint}
            autoUpdatingHint={copy.common.autoUpdatingHint}
            waitingNetworkHint={copy.common.waitingNetworkHint}
          />
            {/* Clean 1-Row Energy Summary Card (identical column geometry & optically aligned text) */}
            <View
              style={[
                styles.metricsStrip,
                { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
              ]}
            >
              <View style={styles.metricCol}>
                <Text style={[styles.metricLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {c.todayCap}
                </Text>
                {isBootstrapping ? (
                  <>
                    <SkeletonBox width={68} height={21} borderRadius={6} style={{ marginBottom: 4 }} />
                    <SkeletonBox width={54} height={13} borderRadius={5} />
                  </>
                ) : (
                  <>
                    <RollingNumber
                      prefix={isEstimatedDay && (overview?.energy?.todayKwh ?? 0) > 0 ? "~" : ""}
                      value={todayKwh}
                      style={[styles.metricNumber, { color: palette.textPrimary }]}
                      suffix=" kWh"
                      suffixStyle={[styles.metricUnit, { color: palette.textMuted }]}
                    />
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
                <Text style={[styles.metricLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {c.monthCap}
                </Text>
                {isBootstrapping ? (
                  <>
                    <SkeletonBox width={72} height={21} borderRadius={6} style={{ marginBottom: 4 }} />
                    <SkeletonBox width={60} height={13} borderRadius={5} />
                  </>
                ) : (
                  <>
                    <RollingNumber
                      value={monthKwh}
                      style={[styles.metricNumber, { color: palette.textPrimary }]}
                      suffix=" kWh"
                      suffixStyle={[styles.metricUnit, { color: palette.textMuted }]}
                    />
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
                <Text style={[styles.metricLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {c.totalCap}
                </Text>
                {isBootstrapping ? (
                  <>
                    <SkeletonBox width={72} height={21} borderRadius={6} style={{ marginBottom: 4 }} />
                    <SkeletonBox width={60} height={13} borderRadius={5} />
                  </>
                ) : (
                  <>
                    <RollingNumber
                      value={lifetimeKwh}
                      style={[styles.metricNumber, { color: palette.textPrimary }]}
                      suffix=" kWh"
                      suffixStyle={[styles.metricUnit, { color: palette.textMuted }]}
                    />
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

            {/* Accounts Strip: Compact 1-line link when 1 system (zero duplication); switcher rows when 2+ */}
            {connectedModules.length <= 1 ? (
              <View style={[styles.singleAccountBar, { borderBottomColor: palette.hairline }]}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text
                    style={[styles.singleAccountText, { color: palette.textSecondary }]}
                    numberOfLines={1}
                  >
                    {c.singleSystemConnected} · @{user.username}
                  </Text>
                </View>
                <SpringPressable
                  onPress={onOpenLinkAccount}
                  style={[
                    styles.addSecondInlineBtn,
                    palette.isDark && {
                      backgroundColor: "rgba(16, 185, 129, 0.16)",
                      borderColor: "rgba(52, 211, 153, 0.35)",
                    },
                  ]}
                >
                  <Plus size={13} color={palette.positiveColor} />
                  <Text
                    style={[
                      styles.addSecondInlineText,
                      palette.isDark && { color: "#6EE7B7" },
                    ]}
                  >
                    {c.addSecondShort.replace(/^\+\s*/, "")}
                  </Text>
                </SpringPressable>
              </View>
            ) : (
              <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
                <View style={styles.rowBetween}>
                  <Text
                    style={[styles.sectionHeaderText, { color: palette.textPrimary }]}
                    numberOfLines={1}
                  >
                    {c.yourSystems} ({overview?.onlineCount ?? 0}/{connectedModules.length})
                  </Text>
                  <View style={styles.connectedActions}>
                    {!overview?.isCombined ? (
                      <SpringPressable onPress={() => setActiveContext("combined")}>
                        <Text
                          style={[
                            styles.actionLinkText,
                            { color: palette.positiveColor, marginRight: 12 },
                          ]}
                        >
                          {c.combineAll}
                        </Text>
                      </SpringPressable>
                    ) : null}
                    <SpringPressable onPress={onOpenLinkAccount}>
                      <Text style={[styles.actionLinkText, { color: palette.accentColor }]}>
                        {c.addId}
                      </Text>
                    </SpringPressable>
                  </View>
                </View>

                <View style={styles.modulesList}>
                  {connectedModules.map((p, idx) => {
                    const isFocused = !overview?.isCombined && activeContext === p.stationId;
                    return (
                      <SpringPressable
                        key={p.stationId}
                        onPress={() =>
                          setActiveContext(isFocused ? "combined" : p.stationId)
                        }
                        style={[
                          styles.fleetRow,
                          idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.hairline },
                        ]}
                      >
                        <View style={styles.fleetLeft}>
                          <View
                            style={[
                              styles.smallDot,
                              { backgroundColor: p.isOnline ? "#10B981" : isEstimatedDay ? "#D97706" : "#94A3B8" },
                            ]}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.fleetName, { color: palette.textPrimary }]} numberOfLines={1}>
                              {p.plantName}
                              {isFocused ? (
                                <Text style={[styles.focusedTag, { color: palette.positiveColor }]}>
                                  {" "}· {c.focused}
                                </Text>
                              ) : null}
                            </Text>
                            <Text style={[styles.fleetUser, { color: palette.textMuted }]} numberOfLines={1}>
                              {p.capacityKwp.toFixed(1)} kWp · {(p.specificYieldToday ?? (p.capacityKwp > 0 ? p.todayKwh / p.capacityKwp : 0)).toFixed(2)} {c.perKwUnit} · {p.washConfigured === false ? c.logFirstWash : `${p.cleanlinessScorePct ?? 100}%`}
                              {p.setupStatus && !p.setupStatus.isFullyConfigured ? ` · ${c.setupNeeded}` : ""}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.fleetRight}>
                          <RollingNumber
                            prefix={!p.isOnline && isEstimatedDay && p.liveKw > 0.01 ? "~" : ""}
                            value={p.liveKw.toFixed(2)}
                            suffix=" kW"
                            style={[styles.fleetKw, { color: palette.textPrimary }]}
                            suffixStyle={[styles.fleetKwUnit, { color: palette.textMuted }]}
                          />
                          <Text style={[styles.fleetKwh, { color: palette.textMuted }, TABULAR_NUMS]}>
                            {!p.isOnline && isEstimatedDay && p.todayKwh > 0 ? "~" : ""}
                            {p.todayKwh < 10 && p.todayKwh > 0 ? p.todayKwh.toFixed(2) : p.todayKwh.toFixed(1)}{" "}
                            {c.todayKwhUnit}
                          </Text>
                        </View>
                      </SpringPressable>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Clean Panel Cleaning Section — strictly 1 clean status line, zero wrapped contradiction */}
            <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionHeaderText, { color: palette.textPrimary }]}>
                  {c.panelsTitle}
                </Text>
                <SpringPressable
                  onPress={handleLogClean}
                  disabled={cleaningSaving}
                  hitSlop={10}
                  accessibilityLabel={c.logWash}
                  style={[styles.washBtn, { backgroundColor: palette.accentColor }]}
                >
                  <Text style={styles.washBtnText}>
                    {cleaningSaving ? c.savingWash : c.logWash}
                  </Text>
                </SpringPressable>
              </View>

              <View style={styles.panelScoreLine}>
                {isBootstrapping ? (
                  <>
                    <SkeletonBox width={96} height={22} borderRadius={6} />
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
                    <Text style={[styles.panelWashed, { color: palette.textMuted }, TABULAR_NUMS]} numberOfLines={1}>
                      {c.dustLossPrefix} -{Math.round(powerLossPct)}% (~₹
                      {Math.round(weeklyLossInr).toLocaleString("en-IN")}
                      {c.wkUnit})
                    </Text>
                  </>
                )}
              </View>

              <AnimatedProgressFill
                progress={(overview?.panelHygiene.cleanlinessScorePct ?? 0) / 100}
                height={6}
                borderRadius={3}
                trackColor={palette.isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.07)"}
                colors={rainHold ? ["#0EA5E9", "#0284C7"] : ["#10B981", "#059669"]}
                style={{ marginBottom: 7 }}
              />

              {isBootstrapping ? (
                <SkeletonBox width="65%" height={13} borderRadius={5} />
              ) : (
                <Text style={[styles.subCaption, { color: palette.textMuted }, TABULAR_NUMS]} numberOfLines={1}>
                  {washSummaryLine}
                </Text>
              )}
            </View>

            {/* Next 3 Days Forecast (1 symmetrical unified white strip) */}
            <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
              <View style={[styles.rowBetween, { marginBottom: 10 }]}>
                <Text style={[styles.sectionHeaderText, { color: palette.textPrimary }]}>
                  {c.next3Days}
                </Text>
                <Text style={[styles.sectionSubText, { color: palette.textMuted }]}>
                  {c.expectedPower}
                </Text>
              </View>

              {isBootstrapping ? (
                <SkeletonBox width="100%" height={74} borderRadius={16} />
              ) : (
                <View
                  style={[
                    styles.horizonUnifiedRail,
                    { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
                  ]}
                >
                  {threeDayItems.map((dayItem, idx) => {
                    const showRainWarn = (dayItem.rainProbPct ?? 0) >= 35;
                    const condText = formatShortCondition(dayItem.condition, lang);
                    return (
                      <React.Fragment key={`${dayItem.date}_${idx}`}>
                        {idx > 0 && <View style={[styles.horizonSep, { backgroundColor: palette.hairline }]} />}
                        <View style={styles.horizonCell}>
                          <View style={styles.horizonTop}>
                            <Text style={[styles.horizonDate, { color: palette.textSecondary }]} numberOfLines={1}>
                              {idx === 0 ? c.tomorrow : localizeCleanLabel(dayItem.date, lang)}
                            </Text>
                            {renderHorizonIcon(dayItem, palette.solarGoldColor)}
                          </View>

                          <RollingNumber
                            prefix="~"
                            value={dayItem.expectedKwh.toFixed(1)}
                            suffix=" kWh"
                            style={[styles.horizonKwh, { color: palette.textPrimary }]}
                            suffixStyle={[styles.horizonUnit, { color: palette.textMuted }]}
                          />

                          <Text
                            style={[
                              styles.horizonCond,
                              {
                                color: showRainWarn
                                  ? palette.isDark
                                    ? "#38BDF8"
                                    : "#0369A1"
                                  : palette.textMuted,
                              },
                            ]}
                            numberOfLines={1}
                          >
                            {showRainWarn ? `${c.rainWord} ${dayItem.rainProbPct}%` : condText}
                          </Text>
                        </View>
                      </React.Fragment>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Concise Single-Line History Shortcut */}
            <SpringPressable style={styles.curveJumpRow} onPress={onNavigateHistory}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={[styles.sectionHeaderText, { color: palette.textPrimary }]}>
                  {c.graphCardTitle}
                </Text>
                <Text style={[styles.subCaption, { color: palette.textMuted }]} numberOfLines={1}>
                  {c.graphCardSub}
                </Text>
              </View>
            <ChevronRight size={18} color={palette.textMuted} />
          </SpringPressable>
        </CockpitBootShimmerHost>
      </ScrollView>
    );
  }
);

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingBottom: 108 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 10,
  },
  plantTriggerWrap: {
    flex: 1,
    marginRight: 10,
  },
  plantTriggerPill: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    marginRight: 8,
  },
  plantTitle: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.25,
  },
  gridCutBar: {
    marginHorizontal: 18,
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: "rgba(254, 242, 242, 0.94)",
    borderColor: "rgba(220, 38, 38, 0.24)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
  },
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
  gridCutText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#991B1B",
    flex: 1,
  },
  body: {
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  metricsStrip: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingVertical: 14,
    paddingHorizontal: 6,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  metricCol: {
    flex: 1,
    alignItems: "flex-start",
    paddingHorizontal: 10,
    gap: 3,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.4,
    color: "#64748B",
  },
  metricNumber: {
    fontSize: 18.5,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.4,
  },
  metricUnit: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
  },
  metricSaved: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#059669",
  },
  colDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: 4,
    backgroundColor: "#E2E8F0",
  },
  singleAccountBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  singleAccountText: {
    fontSize: 12.5,
    fontWeight: "500",
    color: "#475569",
  },
  addSecondInlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  addSecondInlineText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#065F46",
  },
  sectionBlock: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionHeaderText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.2,
  },
  sectionSubText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#64748B",
  },
  connectedActions: {
    flexDirection: "row",
    alignItems: "center",
  },
  actionLinkText: {
    fontSize: 13,
    fontWeight: "700",
  },
  modulesList: {
    marginTop: 6,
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
    borderRadius: 3.5,
    marginRight: 10,
  },
  fleetName: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0F172A",
  },
  focusedTag: {
    fontSize: 12,
    fontWeight: "700",
    color: "#059669",
  },
  fleetUser: {
    fontSize: 11.5,
    color: "#64748B",
    marginTop: 1,
  },
  fleetRight: {
    alignItems: "flex-end",
  },
  fleetKw: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
  },
  fleetKwUnit: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
  },
  fleetKwh: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 1,
  },
  rowBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  washBtn: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: "#0F172A",
  },
  washBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  panelScoreLine: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginTop: 8,
    marginBottom: 8,
  },
  panelScore: {
    fontSize: 21,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.5,
  },
  panelScoreUnit: {
    fontSize: 14,
    fontWeight: "700",
    color: "#059669",
  },
  panelWashed: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748B",
    marginLeft: 8,
    flexShrink: 1,
  },
  cleanTrack: {
    width: "100%",
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(15, 23, 42, 0.07)",
    overflow: "hidden",
    marginBottom: 7,
  },
  cleanFill: {
    height: "100%",
    borderRadius: 3,
  },
  subCaption: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 1,
  },
  horizonUnifiedRail: {
    flexDirection: "row",
    alignItems: "stretch",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
    paddingVertical: 11,
    overflow: "hidden",
  },
  horizonSep: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: "#E2E8F0",
    marginVertical: 3,
  },
  horizonCell: {
    flex: 1,
    paddingHorizontal: 10,
    gap: 3,
  },
  horizonTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  horizonDate: {
    fontSize: 11,
    fontWeight: "700",
    color: "#475569",
    flexShrink: 1,
    marginRight: 4,
  },
  horizonKwh: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
    letterSpacing: -0.3,
  },
  horizonUnit: {
    fontSize: 10.5,
    fontWeight: "600",
    color: "#64748B",
  },
  horizonCond: {
    fontSize: 10.5,
    fontWeight: "600",
  },
  curveJumpRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
  },
});
