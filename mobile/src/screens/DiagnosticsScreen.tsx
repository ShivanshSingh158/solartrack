import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Animated, Easing, RefreshControl, View, StyleSheet, ScrollView } from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle } from "react-native-svg";
import { Activity, AlertTriangle, CheckCircle2, ChevronDown, X } from "lucide-react-native";
import { solarClient, HealthPayload } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import { useSolarActions, useSolarMeta, useSolarOverview, useSolarSyncStatus } from "../context/SolarAppContext";
import {
  TabActiveSyncGate,
  TabErrorRetryGate,
  TabFocusObserver,
  TabScrollToTopGate,
} from "../context/TabActiveContext";
import {
  AppleSegmentedControl,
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
import { localizeCleanLabel, localizeSystemStatus } from "../i18n/solarCopy";
import {
  FIXED_LIGHT_TAB_PALETTE,
  getTabTopPadding,
  TABULAR_NUMS,
  UX_SPACE,
} from "../theme/solarTheme";
import { formatDateIN } from "../utils/indianFormat";

interface DiagnosticsScreenProps {
  onOpenContextSwitcher?: () => void;
}

function formatDateInsideTextIN(val: string | null | undefined): string {
  if (!val) return "--";
  return String(val).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => `${d}/${m}/${y}`);
}

function formatPlantDisplayName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Solar Plant";
  return /^[a-z]/.test(trimmed)
    ? `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`
    : trimmed;
}

const SyncDayBar: React.FC<{
  color: string;
  dimmed: boolean;
  selected: boolean;
  label?: string;
  onPress: () => void;
}> = React.memo(({ color, dimmed, selected, label, onPress }) => {
  const pop = useRef(new Animated.Value(selected ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(pop, {
      toValue: selected ? 1 : 0,
      stiffness: 380,
      damping: 22,
      useNativeDriver: true,
    }).start();
  }, [selected, pop]);

  return (
    <SpringPressable
      onPress={onPress}
      scaleTo={0.88}
      haptic="selection"
      hitSlop={8}
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={{ flex: 1 }}
    >
      <Animated.View
        style={[
          styles.syncBar,
          {
            backgroundColor: color,
            opacity: dimmed ? 0.35 : 1,
            transform: [
              {
                scaleY: pop.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, 1.24],
                }),
              },
            ],
          },
        ]}
      />
    </SpringPressable>
  );
});

export const DiagnosticsScreen: React.FC<DiagnosticsScreenProps> = React.memo(
  ({ onOpenContextSwitcher }) => {
    const { user, hasOverview, activeContext, dataVersion, isForeground } = useSolarMeta();
    const overview = useSolarOverview();
    const { isOffline, isDeviceOffline } = useSolarSyncStatus();
    const { invalidateAndSyncAll } = useSolarActions();
    const { lang, copy } = useAppLanguage();
    const hc = copy.health;
    const palette = FIXED_LIGHT_TAB_PALETTE;
    const insets = useSafeAreaInsets();
    const isHi = lang === "hi";

    const initialSid =
      activeContext === "combined" && (user.plants?.length || 0) >= 2
        ? "combined"
        : activeContext && activeContext !== "combined"
        ? activeContext
        : user.stationId || "";
    const [selectedStationId, setSelectedStationId] = useState<string>(initialSid);
    const [data, setData] = useState<HealthPayload | null>(() =>
      solarClient.readMemCache<HealthPayload>(
        `health_${initialSid === "combined" ? "combined" : initialSid || "primary"}`
      )
    );
    const [loadError, setLoadError] = useState<boolean>(false);
    const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);
    const [telemetryExpanded, setTelemetryExpanded] = useState<boolean>(false);
    const [pullRefreshing, setPullRefreshing] = useState<boolean>(false);
    const requestSeqRef = useRef<number>(0);
    const lastFetchedVersionRef = useRef<number>(-1);
    const dataVersionRef = useRef<number>(dataVersion);
    dataVersionRef.current = dataVersion;
    const dataRef = useRef<HealthPayload | null>(data);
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
    const expandAnim = useRef(new Animated.Value(0)).current;
    useEffect(() => {
      Animated.spring(expandAnim, {
        toValue: telemetryExpanded ? 1 : 0,
        stiffness: 340,
        damping: 26,
        useNativeDriver: true,
      }).start();
    }, [telemetryExpanded, expandAnim]);

    const fetchHealth = useCallback(async (sid: string) => {
      const reqId = ++requestSeqRef.current;
      setLoadError(false);
      const isCombine = sid === "combined";
      const key = `health_${isCombine ? "combined" : sid || "primary"}`;
      const mem = solarClient.readMemCache<HealthPayload>(key);
      let hasLocal = Boolean(mem);
      if (mem) {
        setData(mem);
      } else {
        const cached = await solarClient.readSwrCache<HealthPayload>(key);
        if (requestSeqRef.current !== reqId) return;
        if (cached) {
          hasLocal = true;
          setData(cached);
        }
      }
      const fresh = await solarClient.getHealth(
        isCombine ? undefined : sid || undefined,
        isCombine ? "combined" : ""
      );
      if (requestSeqRef.current !== reqId) return;
      if (fresh) {
        lastFetchedVersionRef.current = dataVersionRef.current;
        setLoadError(false);
        setData(fresh);
        if (fresh.selectedStationId && !sid) {
          setSelectedStationId(fresh.selectedStationId);
        }
      } else if (!hasLocal && !dataRef.current) {
        setLoadError(true);
      }
    }, []);

    const handleSelectStation = useCallback((sid: string) => {
      const key = `health_${sid === "combined" ? "combined" : sid || "primary"}`;
      const mem = solarClient.readMemCache<HealthPayload>(key);
      if (mem) setData(mem);
      setSelectedDayIdx(null);
      setSelectedStationId(sid);
    }, []);

    const prevActiveContextRef = useRef<string>(activeContext);
    useEffect(() => {
      if (prevActiveContextRef.current === activeContext) return;
      prevActiveContextRef.current = activeContext;
      if (activeContext === "combined" && (user.plants?.length || 0) >= 2) {
        handleSelectStation("combined");
      } else if (activeContext && activeContext !== "combined") {
        handleSelectStation(activeContext);
      }
    }, [activeContext, user.plants?.length, handleSelectStation]);

    const handleSyncActive = useCallback(() => {
      fetchHealth(selectedStationId);
    }, [fetchHealth, selectedStationId]);

    const handlePullRefresh = useCallback(async () => {
      setPullRefreshing(true);
      triggerHaptic("light");
      try {
        await Promise.all([
          invalidateAndSyncAll(true),
          fetchHealth(selectedStationId),
        ]);
        triggerHaptic("success");
        showSolarToast({
          message: lang === "hi" ? "सिस्टम हेल्थ अपडेट हुई" : "System health synced",
          tone: "success",
          durationMs: 2000,
        });
      } catch {
        triggerHaptic("error");
      } finally {
        setPullRefreshing(false);
      }
    }, [invalidateAndSyncAll, fetchHealth, selectedStationId, lang]);

    const handleTabFocus = useCallback(() => {
      const swrTs = solarClient.readSwrUpdatedAt(`health_${selectedStationId || "primary"}`) || 0;
      const stale = Date.now() - swrTs > 45000;
      const versionBehind = lastFetchedVersionRef.current !== dataVersion;
      if (!dataRef.current || loadError || stale || versionBehind) {
        fetchHealth(selectedStationId);
      }
    }, [loadError, selectedStationId, dataVersion, fetchHealth]);

    const isHydrating = !data;
    const mpptStrings = data?.mppt && data.mppt.length > 0 ? data.mppt : [];
    const thermalSafety = data?.thermalSafety || null;
    const tempDisplay =
      data?.inverter?.cellTempC ?? thermalSafety?.cellTempC ?? data?.inverter?.temperatureC ?? null;
    const syncPctDisplay =
      data?.inverter?.loggerDeliveryPct ??
      (data?.sync14Days?.length
        ? Math.round(
            (data.sync14Days.filter((d) => d.status !== "offline").length /
              data.sync14Days.length) *
              100
          )
        : null);

    const syncColor = (st: string) => {
      if (st === "complete") return palette.positiveColor;
      if (st === "recovered") return palette.solarGoldColor;
      if (st === "pending") return "#64748B";
      return "#CBD5E1";
    };

    const isOnlineHero = data?.inverter?.status === "Generating";
    const etaNum = data?.inverter?.efficiencyPct ?? null;
    const syncNum = syncPctDisplay ?? 95;
    const healthScore = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          isOnlineHero
            ? (etaNum ?? 94) * 0.45 + syncNum * 0.35 + 20
            : syncNum * 0.65 + (data?.alarms?.length ? 15 : 35)
        )
      )
    );
    const arcR = 37;
    const arcCirc = 2 * Math.PI * arcR;
    const arcDash = (healthScore / 100) * arcCirc;

    const selectedPlantName = useMemo(() => {
      if (selectedStationId === "combined") {
        return overview?.meta?.plantName || copy.modals.combinedFleet;
      }
      const fromData = data?.plantsList?.find((p) => p.stationId === selectedStationId)?.plantName;
      const fromUser = user.plants?.find((p) => p.stationId === selectedStationId)?.plantName;
      return fromData || fromUser || overview?.meta?.plantName || user.plantName || "Solar Plant";
    }, [selectedStationId, data?.plantsList, user.plants, overview?.meta?.plantName, user.plantName, copy.modals.combinedFleet]);

    const headerTitle = formatPlantDisplayName(selectedPlantName);
    const isMultiSystem = (user.plants?.length ?? 1) >= 2;
    const statusDotColor =
      isOffline || overview?.meta?.dataState === "ESTIMATED" || overview?.meta?.dataState === "CACHED"
        ? "#FBBF24"
        : isOnlineHero || syncNum >= 85
        ? "#10B981"
        : "#94A3B8";

    const topPad = getTabTopPadding(insets.top);
    const headerSolidEnd = topPad + 44;
    const headerBackdropHeight = headerSolidEnd + 20;
    const headerSolidLocation = Number((headerSolidEnd / headerBackdropHeight).toFixed(3));
    const headerMistOpacity = scrollY.interpolate({
      inputRange: [10, 46],
      outputRange: [0, 1],
      extrapolate: "clamp",
    });

    const displayAlarms =
      selectedStationId === "combined" && (data?.combinedAlarms?.length ?? 0) > 0
        ? data!.combinedAlarms!
        : data?.alarms || [];

    const hardwarePreview = useMemo(() => {
      const parts: string[] = [];
      if (data?.grid?.voltageV != null) parts.push(`${Math.round(data.grid.voltageV)}V`);
      if (data?.grid?.frequencyHz != null) parts.push(`${data.grid.frequencyHz.toFixed(1)} Hz`);
      if (thermalSafety?.isoStatus === "Protected") parts.push(hc.safeWord);
      else if (thermalSafety?.isoStatus === "Check Isolation") parts.push(hc.checkWires);
      return parts.length > 0 ? parts.join(" · ") : hc.tapInspectSub;
    }, [data?.grid, thermalSafety?.isoStatus, hc.safeWord, hc.checkWires, hc.tapInspectSub]);

    const selectedDayItem = selectedDayIdx != null ? data?.sync14Days?.[selectedDayIdx] : null;

    return (
      <View style={styles.screenRoot}>
        <TabFocusObserver onFocus={handleTabFocus} />
        <TabActiveSyncGate
          enabled={hasOverview}
          syncKey={`${selectedStationId}|${dataVersion}|${isOffline}`}
          hasData={Boolean(data)}
          delayMs={40}
          onSync={handleSyncActive}
        />
        <TabErrorRetryGate
          enabled={Boolean(loadError && isForeground && !isDeviceOffline)}
          onRetry={handleSyncActive}
        />
        <TabScrollToTopGate tabId="diagnostics" onScrollTop={handleScrollTop} />

        {/* Pinned Top Header With Smooth #F4F6FA Mist Veil */}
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
                {isHeaderCollapsed ? `${hc.title} · ${headerTitle}` : headerTitle}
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
              {hc.title}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {data?.fleetSummary.statusLabel
                ? `${localizeSystemStatus(data.fleetSummary.statusLabel, lang)}${
                    isOffline
                      ? ` · ${isDeviceOffline ? copy.common.offlineSaved : copy.common.reconnecting}`
                      : ""
                  }`
                : hc.subtitle}
            </Text>
          </Animated.View>

          {(data?.plantsList?.length || 0) > 1 && (
            <View style={styles.switcherWrap}>
              <AppleSegmentedControl
                options={[
                  { id: "combined", label: hc.allCompareLabel },
                  ...data!.plantsList.map((p) => ({
                    id: p.stationId,
                    label: formatPlantDisplayName(p.plantName),
                  })),
                ]}
                selectedId={selectedStationId || data?.selectedStationId || "combined"}
                onSelect={handleSelectStation}
                isDark={false}
              />
            </View>
          )}

          {/* Stacked Fleet Health Cards for Multi-ID */}
          {selectedStationId === "combined" && (data?.plantsHealth?.length || 0) >= 2 && (
            <View style={styles.sectionWrap}>
              <Text style={styles.sectionTitle}>{hc.fleetHealthCompare}</Text>
              <View style={styles.fleetCardGroup}>
                {data!.plantsHealth!.map((rec, idx) => {
                  const dotCol = rec.isOnline ? (idx === 0 ? "#059669" : "#2563EB") : "#94A3B8";
                  return (
                    <IosRowPressable
                      key={rec.stationId}
                      onPress={() => handleSelectStation(rec.stationId)}
                      style={[styles.fleetRow, idx > 0 && styles.rowTopBorder]}
                    >
                      <View style={styles.fleetCardTopRow}>
                        <View style={styles.fleetTitleLeft}>
                          <View style={[styles.statusDot, { backgroundColor: dotCol }]} />
                          <Text style={styles.fleetName} numberOfLines={1}>
                            {formatPlantDisplayName(rec.plantName)}
                          </Text>
                        </View>

                        <View style={styles.fleetEffPill}>
                          <Text numeric style={styles.fleetEffText}>
                            {rec.inverter?.efficiencyPct != null
                              ? `${rec.inverter.efficiencyPct}% η`
                              : "--"}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.fleetMetaText} numberOfLines={1}>
                        <Text numeric>
                          {rec.inverter?.temperatureC != null ? `${rec.inverter.temperatureC}°C` : "--"}
                        </Text>{" "}
                        ·{" "}
                        <Text numeric>
                          {rec.grid?.voltageV != null ? `${Math.round(rec.grid.voltageV)}V` : "--"}
                        </Text>{" "}
                        · {rec.isOnline ? hc.activeWord : hc.monitoringWord}
                      </Text>

                      <View style={[styles.syncStrip, { marginTop: 8 }]}>
                        {(rec.sync14Days || []).slice(-14).map((d) => (
                          <View
                            key={d.ymd}
                            style={[
                              styles.syncBar,
                              { height: 8, backgroundColor: syncColor(d.status), borderRadius: 4 },
                            ]}
                          />
                        ))}
                      </View>
                    </IosRowPressable>
                  );
                })}
              </View>
            </View>
          )}

          {isHydrating && loadError ? (
            <View style={{ marginBottom: 14 }}>
              <OfflineRetryCard
                message={`${copy.common.loadFailedHint} ${
                  isDeviceOffline ? copy.common.waitingNetworkHint : copy.common.autoUpdatingHint
                }`}
                retryLabel={copy.common.retryBtn}
                onRetry={handleSyncActive}
              />
            </View>
          ) : null}

          <ShimmerHost isDark={false} active={isHydrating && !loadError && !isOffline && isForeground}>
            {/* GROUP 1: Borderless Hero Health Sheet + Hairline Dock */}
            <View style={styles.card}>
              <View style={styles.heroHeaderRow}>
                <View style={styles.gaugeBox}>
                  <Svg width={84} height={84} viewBox="0 0 84 84">
                    <Circle
                      cx="42"
                      cy="42"
                      r={35}
                      fill="none"
                      stroke="rgba(15, 23, 42, 0.075)"
                      strokeWidth="7"
                    />
                    <Circle
                      cx="42"
                      cy="42"
                      r={35}
                      fill="none"
                      stroke={isOnlineHero ? "#059669" : "#2563EB"}
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray={`${Math.max(4, (healthScore / 100) * 2 * Math.PI * 35)} ${2 * Math.PI * 35}`}
                      transform="rotate(-90 42 42)"
                    />
                  </Svg>
                  <View style={styles.gaugeCenter}>
                    {isHydrating ? (
                      <SkeletonBox width={34} height={22} borderRadius={6} />
                    ) : (
                      <>
                        <Text numeric style={[TABULAR_NUMS, styles.gaugeScore]}>
                          {healthScore}
                        </Text>
                        <Text numeric style={styles.gaugeDenom}>
                          / 100
                        </Text>
                      </>
                    )}
                  </View>
                </View>

                <View style={styles.heroInfoCol}>
                  <Text style={styles.modelTitle} numberOfLines={1}>
                    {data?.inverter?.model || hc.machineDefault}
                  </Text>
                  <View style={styles.heroBadgeLine}>
                    <View
                      style={[
                        styles.stateBadge,
                        { backgroundColor: isOnlineHero ? "#ECFDF5" : "#EFF6FF" },
                      ]}
                    >
                      <Text
                        style={[
                          styles.stateBadgeText,
                          { color: isOnlineHero ? "#047857" : "#1E40AF" },
                        ]}
                        numberOfLines={1}
                      >
                        {data?.inverter ? localizeSystemStatus(data.inverter.status, lang) : "--"}
                      </Text>
                    </View>
                    {data?.inverter?.deviceSN ? (
                      <Text numeric style={styles.snText} numberOfLines={1}>
                        SN {data.inverter.deviceSN}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={styles.lastCheckText} numberOfLines={1}>
                    {hc.lastCheck}:{" "}
                    <Text numeric>
                      {data?.inverter ? formatDateInsideTextIN(data.inverter.lastPacketLabel) : "--"}
                    </Text>
                  </Text>
                </View>
              </View>

              <View style={styles.heroDockDivider} />

              <View style={styles.heroDockStrip}>
                <View style={styles.heroDockCol}>
                  <Text style={styles.dockLabel} numberOfLines={1}>
                    {hc.conversion}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={46} height={18} borderRadius={5} />
                  ) : (
                    <Text numeric style={[TABULAR_NUMS, styles.dockVal]}>
                      {data?.inverter?.efficiencyPct != null
                        ? `${data.inverter.efficiencyPct.toFixed(1)}%`
                        : "--"}
                    </Text>
                  )}
                </View>
                <View style={styles.vDivider} />
                <View style={styles.heroDockCol}>
                  <Text style={styles.dockLabel} numberOfLines={1}>
                    {hc.machineHeat}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={48} height={18} borderRadius={5} />
                  ) : (
                    <Text numeric style={[TABULAR_NUMS, styles.dockVal]}>
                      {tempDisplay != null ? `${tempDisplay.toFixed(1)}°C` : "--"}
                    </Text>
                  )}
                </View>
                <View style={styles.vDivider} />
                <View style={styles.heroDockCol}>
                  <Text style={styles.dockLabel} numberOfLines={1}>
                    {hc.syncScore}
                  </Text>
                  {isHydrating ? (
                    <SkeletonBox width={42} height={18} borderRadius={5} />
                  ) : (
                    <Text numeric style={[TABULAR_NUMS, styles.dockVal, { color: "#059669" }]}>
                      {syncPctDisplay != null ? `${syncPctDisplay}%` : "--"}
                    </Text>
                  )}
                </View>
              </View>
            </View>

            {/* GROUP 2: Unified Telemetry & 14-Day Sync Log */}
            <Text style={styles.externalSectionTitle}>{hc.hardwareCardTitle}</Text>
            <View style={styles.card}>
              <IosRowPressable
                onPress={() => {
                  configureNextEase("spring");
                  setTelemetryExpanded((v) => !v);
                }}
                accessibilityState={{ expanded: telemetryExpanded }}
                style={[
                  styles.accordionHeaderRow,
                  !telemetryExpanded && {
                    borderBottomLeftRadius: 16,
                    borderBottomRightRadius: 16,
                  },
                  telemetryExpanded && { marginBottom: 0 },
                ]}
              >
                <View style={styles.bareIconSlot}>
                  <Activity size={18} color="#2563EB" strokeWidth={2} />
                </View>
                <View style={styles.accordionTitleCol}>
                  <Text style={styles.cardHeading} numberOfLines={1}>
                    {hc.panelWires} & {hc.homeGridTitle}
                  </Text>
                  <Text style={styles.cardSubtext} numberOfLines={1}>
                    {hardwarePreview}
                  </Text>
                </View>
                <Animated.View
                  style={{
                    transform: [
                      {
                        rotate: expandAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: ["0deg", "180deg"],
                        }),
                      },
                    ],
                  }}
                >
                  <ChevronDown size={17} color="#94A3B8" strokeWidth={2.2} />
                </Animated.View>
              </IosRowPressable>

              {telemetryExpanded ? (
                <View style={styles.accordionBody}>
                  {/* 1. DC Solar Panel Strings */}
                  <View style={styles.subSection}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.subHeading}>{hc.panelWires}</Text>
                      <View style={styles.tinyGreenPill}>
                        <Text style={styles.tinyGreenText}>
                          {isHydrating ? "--" : `${mpptStrings.length} ${hc.activeWord}`}
                        </Text>
                      </View>
                    </View>

                    {isHydrating ? (
                      <View style={styles.tripleRow}>
                        <SkeletonBox width={70} height={34} borderRadius={6} />
                        <SkeletonBox width={64} height={34} borderRadius={6} />
                        <SkeletonBox width={72} height={34} borderRadius={6} />
                      </View>
                    ) : mpptStrings.length === 0 ? (
                      <Text style={styles.waitingText}>{hc.waitingPanels}</Text>
                    ) : (
                      mpptStrings.map((ch) => (
                        <View key={ch.string} style={styles.mpptInsetBox}>
                          <Text style={styles.mpptTitle}>{ch.string}</Text>
                          <View style={styles.tripleRow}>
                            <View style={styles.tripleCol}>
                              <Text style={styles.metricLabel} numberOfLines={1}>
                                {hc.voltage}
                              </Text>
                              <RollingNumber
                                value={ch.voltageV.toFixed(1)}
                                suffix=" V"
                                style={styles.metricVal}
                                suffixStyle={styles.metricUnit}
                              />
                            </View>
                            <View style={styles.tripleCol}>
                              <Text style={styles.metricLabel} numberOfLines={1}>
                                {hc.current}
                              </Text>
                              <RollingNumber
                                value={ch.currentA.toFixed(1)}
                                suffix=" A"
                                style={styles.metricVal}
                                suffixStyle={styles.metricUnit}
                              />
                            </View>
                            <View style={styles.tripleCol}>
                              <Text style={styles.metricLabel} numberOfLines={1}>
                                {hc.dcPower}
                              </Text>
                              <RollingNumber
                                value={String(ch.powerW)}
                                suffix=" W"
                                style={styles.metricVal}
                                suffixStyle={styles.metricUnit}
                              />
                            </View>
                          </View>
                        </View>
                      ))
                    )}
                  </View>

                  {/* 2. Home & Grid Line */}
                  <View style={[styles.subSection, styles.rowTopBorder]}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.subHeading}>
                        {hc.homeGridTitle} · {data?.grid?.phaseCount === 3 ? hc.phase3 : hc.phase1}
                      </Text>
                      <Text style={styles.statusOkText} numberOfLines={1}>
                        {localizeSystemStatus(data?.grid?.status, lang)}
                      </Text>
                    </View>
                    <View style={styles.innerGrid}>
                      <View style={styles.innerGridRow}>
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.gridVolt}
                          </Text>
                          {isHydrating || !data?.grid ? (
                            <SkeletonBox width={60} height={20} borderRadius={6} />
                          ) : (
                            <RollingNumber
                              value={data.grid.voltageV != null ? data.grid.voltageV.toFixed(1) : "--"}
                              suffix={data.grid.voltageV != null ? " V" : ""}
                              style={styles.metricVal}
                              suffixStyle={styles.metricUnit}
                            />
                          )}
                        </View>
                        <View style={styles.vDivider} />
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.gridSpeed}
                          </Text>
                          {isHydrating || !data?.grid ? (
                            <SkeletonBox width={60} height={20} borderRadius={6} />
                          ) : (
                            <RollingNumber
                              value={
                                data.grid.frequencyHz != null ? data.grid.frequencyHz.toFixed(2) : "--"
                              }
                              suffix={data.grid.frequencyHz != null ? " Hz" : ""}
                              style={styles.metricVal}
                              suffixStyle={styles.metricUnit}
                            />
                          )}
                        </View>
                      </View>
                      <View style={styles.hDivider} />
                      <View style={styles.innerGridRow}>
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.acCurrent}
                          </Text>
                          {isHydrating || !data?.grid ? (
                            <SkeletonBox width={60} height={20} borderRadius={6} />
                          ) : (
                            <RollingNumber
                              value={data.grid.currentA != null ? data.grid.currentA.toFixed(1) : "--"}
                              suffix={data.grid.currentA != null ? " A" : ""}
                              style={styles.metricVal}
                              suffixStyle={styles.metricUnit}
                            />
                          )}
                        </View>
                        <View style={styles.vDivider} />
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.acOutput}
                          </Text>
                          {isHydrating || !data?.grid ? (
                            <SkeletonBox width={60} height={20} borderRadius={6} />
                          ) : (
                            <RollingNumber
                              value={data.grid.powerKw != null ? data.grid.powerKw.toFixed(2) : "--"}
                              suffix={data.grid.powerKw != null ? " kW" : ""}
                              style={styles.metricVal}
                              suffixStyle={styles.metricUnit}
                            />
                          )}
                        </View>
                      </View>
                    </View>
                  </View>

                  {/* 3. Thermal & Wire Safety */}
                  <View style={[styles.subSection, styles.rowTopBorder]}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.subHeading}>{hc.safetyTitle}</Text>
                      <Text
                        style={[
                          styles.statusOkText,
                          {
                            color:
                              thermalSafety?.isoStatus === "Check Isolation"
                                ? palette.dangerColor
                                : palette.positiveColor,
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {thermalSafety?.isoStatus === "Protected"
                          ? hc.safeWord
                          : thermalSafety?.isoStatus === "Check Isolation"
                          ? hc.checkWires
                          : thermalSafety?.isoStatus === "Night Idle"
                          ? hc.nightRest
                          : hc.monitoringWord}
                      </Text>
                    </View>
                    <View style={styles.innerGrid}>
                      <View style={styles.innerGridRow}>
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.outsideAir}
                          </Text>
                          {isHydrating ? (
                            <SkeletonBox width={58} height={20} borderRadius={6} />
                          ) : (
                            <Text style={[styles.metricVal, TABULAR_NUMS]} numberOfLines={1}>
                              {thermalSafety?.ambientTempC != null
                                ? `${thermalSafety.ambientTempC} °C`
                                : "--"}
                            </Text>
                          )}
                        </View>
                        <View style={styles.vDivider} />
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.boostHeat}
                          </Text>
                          {isHydrating ? (
                            <SkeletonBox width={58} height={20} borderRadius={6} />
                          ) : (
                            <Text style={[styles.metricVal, TABULAR_NUMS]} numberOfLines={1}>
                              {thermalSafety?.boostTempC != null
                                ? `${thermalSafety.boostTempC} °C`
                                : "--"}
                            </Text>
                          )}
                        </View>
                      </View>
                      <View style={styles.hDivider} />
                      <View style={styles.innerGridRow}>
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.heatLoss}
                          </Text>
                          {isHydrating ? (
                            <SkeletonBox width={58} height={20} borderRadius={6} />
                          ) : (
                            <Text
                              style={[styles.metricVal, TABULAR_NUMS, { color: "#D97706" }]}
                              numberOfLines={1}
                            >
                              {thermalSafety?.conversionLossWatts != null
                                ? `${thermalSafety.conversionLossWatts} W`
                                : "--"}
                            </Text>
                          )}
                        </View>
                        <View style={styles.vDivider} />
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.wireSafety}
                          </Text>
                          {isHydrating ? (
                            <SkeletonBox width={68} height={20} borderRadius={6} />
                          ) : (
                            <Text
                              style={[
                                styles.metricVal,
                                TABULAR_NUMS,
                                {
                                  color:
                                    thermalSafety?.isoStatus === "Check Isolation"
                                      ? palette.dangerColor
                                      : palette.positiveColor,
                                },
                              ]}
                              numberOfLines={1}
                            >
                              {thermalSafety?.isoResistanceMohm != null
                                ? `${thermalSafety.isoResistanceMohm} MΩ`
                                : thermalSafety?.isoStatus === "Protected"
                                ? hc.safeWord
                                : thermalSafety?.isoStatus === "Night Idle"
                                ? hc.nightRest
                                : hc.monitoringWord}
                            </Text>
                          )}
                        </View>
                      </View>
                    </View>
                  </View>

                  {/* 4. Meter & Auto Recovery */}
                  <View style={[styles.subSectionLast, styles.rowTopBorder]}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.subHeading}>{hc.meterMemory}</Text>
                      {data?.registerSync?.lastUploadLabel ? (
                        <Text style={[styles.syncTimestamp, TABULAR_NUMS]} numberOfLines={1}>
                          {localizeCleanLabel(data.registerSync.lastUploadLabel, lang)}
                        </Text>
                      ) : null}
                    </View>
                    <View style={styles.innerGrid}>
                      <View style={styles.innerGridRow}>
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.machineMonth}
                          </Text>
                          {isHydrating || !data?.registerSync ? (
                            <SkeletonBox width={64} height={20} borderRadius={6} />
                          ) : (
                            <Text style={[styles.metricVal, TABULAR_NUMS]} numberOfLines={1}>
                              {data.registerSync.hardwareMonthKwh != null
                                ? `${data.registerSync.hardwareMonthKwh} kWh`
                                : "--"}
                            </Text>
                          )}
                        </View>
                        <View style={styles.vDivider} />
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.onlineSaved}
                          </Text>
                          {isHydrating || !data?.registerSync ? (
                            <SkeletonBox width={64} height={20} borderRadius={6} />
                          ) : (
                            <Text style={[styles.metricVal, TABULAR_NUMS]} numberOfLines={1}>
                              {data.registerSync.cloudBaseMonthKwh != null
                                ? `${data.registerSync.cloudBaseMonthKwh} kWh`
                                : "--"}
                            </Text>
                          )}
                        </View>
                      </View>
                      <View style={styles.hDivider} />
                      <View style={styles.innerGridRow}>
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.machineTotal}
                          </Text>
                          {isHydrating || !data?.registerSync ? (
                            <SkeletonBox width={68} height={20} borderRadius={6} />
                          ) : (
                            <Text style={[styles.metricVal, TABULAR_NUMS]} numberOfLines={1}>
                              {data.registerSync.hardwareTotalKwh != null
                                ? `${data.registerSync.hardwareTotalKwh} kWh`
                                : "--"}
                            </Text>
                          )}
                        </View>
                        <View style={styles.vDivider} />
                        <View style={styles.innerGridCell}>
                          <Text style={styles.metricLabel} numberOfLines={1}>
                            {hc.autoRecovered}
                          </Text>
                          {isHydrating || !data?.registerSync ? (
                            <SkeletonBox width={60} height={20} borderRadius={6} />
                          ) : (
                            <Text
                              style={[styles.metricVal, TABULAR_NUMS, { color: "#059669" }]}
                              numberOfLines={1}
                            >
                              {data.registerSync.recoveredGapKwh
                                ? `+${data.registerSync.recoveredGapKwh} kWh`
                                : "0.0 kWh"}
                            </Text>
                          )}
                        </View>
                      </View>
                    </View>
                  </View>
                </View>
              ) : null}
              <View style={styles.groupInternalDivider} />

              {/* 14-Day Data Logger Sync Inside Same Telemetry Sheet */}
              <View style={[styles.rowBetween, { minHeight: 26 }]}>
                <Text style={styles.cardHeading}>{hc.days14Title}</Text>
                {selectedDayItem ? (
                  <SpringPressable
                    onPress={() => setSelectedDayIdx(null)}
                    style={styles.selectedDayPill}
                    hitSlop={6}
                  >
                    <Text numeric style={styles.selectedDayPillText} numberOfLines={1}>
                      {formatDateIN(selectedDayItem.ymd)} · {selectedDayItem.kwh} kWh
                    </Text>
                    <X size={11} color="#1E40AF" strokeWidth={2.5} />
                  </SpringPressable>
                ) : null}
              </View>

              {isHydrating ? (
                <View style={styles.syncStrip}>
                  {Array.from({ length: 14 }).map((_, i) => (
                    <SkeletonBox key={i} width={16} height={26} borderRadius={6} style={{ flex: 1 }} />
                  ))}
                </View>
              ) : (
                <View style={styles.syncStrip}>
                  {(data.sync14Days || []).map((d, i) => (
                    <SyncDayBar
                      key={d.ymd}
                      color={syncColor(d.status)}
                      dimmed={selectedDayIdx !== null && selectedDayIdx !== i}
                      selected={selectedDayIdx === i}
                      label={`${formatDateIN(d.ymd)} · ${d.kwh} kWh`}
                      onPress={() => {
                        setSelectedDayIdx((prev) => (prev === i ? null : i));
                      }}
                    />
                  ))}
                </View>
              )}
              <Text style={styles.legendText}>{hc.days14Legend}</Text>
            </View>

            {/* GROUP 3: Clean Borderless Alerts Sheet */}
            <View style={styles.externalSectionHeaderRow}>
              <Text style={styles.externalSectionTitleInline}>{hc.alertsTitle}</Text>
              {!isHydrating ? (
                <Text
                  style={[
                    styles.faultHeaderCount,
                    { color: displayAlarms.length === 0 ? "#059669" : "#DC2626" },
                  ]}
                >
                  {displayAlarms.length === 0
                    ? isHi
                      ? "0 फॉल्ट"
                      : "0 Faults"
                    : `${displayAlarms.length}`}
                </Text>
              ) : null}
            </View>
            <View style={styles.card}>
              {isHydrating ? (
                <SkeletonBox width="65%" height={18} borderRadius={6} />
              ) : displayAlarms.length === 0 ? (
                <View style={styles.noAlarmRow}>
                  <CheckCircle2 size={18} color="#059669" strokeWidth={2.1} />
                  <Text style={styles.noAlarmsText}>{hc.noAlerts}</Text>
                </View>
              ) : (
                displayAlarms.map((a: any, idx: number) => (
                  <View
                    key={`${a.stationId || "st"}_${a.code}_${idx}`}
                    style={[styles.alarmRow, idx > 0 && styles.rowTopBorder]}
                  >
                    <AlertTriangle size={16} color="#D97706" style={{ marginTop: 2 }} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.alarmTitle}>
                        {a.plantName ? `[${a.plantName}] ` : ""}
                        {a.content || `Code ${a.code}`}
                      </Text>
                      <Text style={[styles.alarmTime, TABULAR_NUMS]}>
                        {formatDateInsideTextIN(a.time)}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </View>
          </ShimmerHost>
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
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "400",
    color: "#64748B",
  },
  switcherWrap: {
    marginBottom: 14,
  },
  sectionWrap: {
    marginBottom: 14,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748B",
    letterSpacing: -0.1,
    paddingHorizontal: 4,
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
  externalSectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 6,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  externalSectionTitleInline: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748B",
    letterSpacing: -0.1,
  },
  faultHeaderCount: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  fleetCardGroup: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.025,
    shadowRadius: 8,
    elevation: 1,
  },
  fleetRow: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  rowTopBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.08)",
  },
  fleetCardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  fleetTitleLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  fleetName: {
    fontSize: 15,
    fontWeight: "600",
    color: "#0F172A",
    flex: 1,
    minWidth: 0,
  },
  fleetEffPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
    backgroundColor: "#ECFDF5",
  },
  fleetEffText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#059669",
  },
  fleetMetaText: {
    fontSize: 12.5,
    fontWeight: "400",
    color: "#64748B",
    marginTop: 4,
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
  heroHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  gaugeBox: {
    width: 84,
    height: 84,
    alignItems: "center",
    justifyContent: "center",
  },
  gaugeCenter: {
    position: "absolute",
    alignItems: "center",
  },
  gaugeScore: {
    fontSize: 23,
    fontWeight: "700",
    color: "#0F172A",
    lineHeight: 26,
  },
  gaugeDenom: {
    fontSize: 11,
    fontWeight: "500",
    color: "#64748B",
  },
  heroInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  modelTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.2,
  },
  heroBadgeLine: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 7,
  },
  stateBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 99,
  },
  stateBadgeText: {
    fontSize: 11,
    fontWeight: "600",
    includeFontPadding: false,
  },
  snText: {
    fontSize: 12,
    fontWeight: "400",
    color: "#64748B",
    flexShrink: 1,
  },
  lastCheckText: {
    fontSize: 12,
    fontWeight: "400",
    color: "#64748B",
  },
  heroDockDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
    marginTop: 15,
    marginBottom: 12,
  },
  heroDockStrip: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  heroDockCol: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    gap: 2,
  },
  dockLabel: {
    fontSize: 11.5,
    fontWeight: "400",
    color: "#64748B",
    includeFontPadding: false,
  },
  dockVal: {
    fontSize: 17,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.25,
  },
  vDivider: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
    marginVertical: 2,
  },
  hDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
  },
  groupInternalDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
    marginVertical: 15,
  },
  accordionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: -16,
    marginTop: -16,
    marginBottom: -16,
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  bareIconSlot: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  accordionTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardHeading: {
    fontSize: 15.5,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.2,
  },
  cardSubtext: {
    fontSize: 12.5,
    fontWeight: "400",
    color: "#64748B",
  },
  accordionBody: {
    marginTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.08)",
  },
  subSection: {
    paddingVertical: 14,
  },
  subSectionLast: {
    paddingTop: 14,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  subHeading: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#0F172A",
  },
  tinyGreenPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 99,
    backgroundColor: "#ECFDF5",
  },
  tinyGreenText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#047857",
    includeFontPadding: false,
  },
  statusOkText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#059669",
  },
  syncTimestamp: {
    fontSize: 12,
    fontWeight: "400",
    color: "#64748B",
    flexShrink: 1,
  },
  waitingText: {
    fontSize: 12.5,
    color: "#64748B",
    fontWeight: "400",
    marginTop: 8,
  },
  mpptInsetBox: {
    marginTop: 10,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  mpptTitle: {
    fontSize: 12,
    fontWeight: "600",
    color: "#1E40AF",
    marginBottom: 6,
  },
  tripleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  tripleCol: {
    flex: 1,
    minWidth: 0,
  },
  innerGrid: {
    marginTop: 8,
    overflow: "hidden",
  },
  innerGridRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  innerGridCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
    paddingVertical: 10,
    gap: 2,
  },
  metricLabel: {
    fontSize: 11.5,
    fontWeight: "400",
    color: "#64748B",
    includeFontPadding: false,
  },
  metricVal: {
    fontSize: 15.5,
    fontWeight: "600",
    color: "#0F172A",
  },
  metricUnit: {
    fontSize: 11.5,
    fontWeight: "400",
    color: "#64748B",
  },
  selectedDayPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 99,
    backgroundColor: "#EFF6FF",
  },
  selectedDayPillText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "#1E40AF",
    includeFontPadding: false,
  },
  syncStrip: {
    flexDirection: "row",
    gap: 4,
    marginTop: 12,
  },
  syncBar: {
    flex: 1,
    height: 24,
    borderRadius: 6,
  },
  legendText: {
    fontSize: 12,
    fontWeight: "400",
    color: "#64748B",
    marginTop: 10,
  },
  noAlarmRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 2,
  },
  noAlarmsText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#0F172A",
    flex: 1,
  },
  alarmRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 10,
  },
  alarmTitle: {
    fontSize: 14,
    fontWeight: "500",
    color: "#0F172A",
  },
  alarmTime: {
    fontSize: 12,
    color: "#64748B",
    marginTop: 2,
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
