import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Animated, View, StyleSheet, ScrollView } from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { solarClient, HealthPayload } from "../api/solarClient";
import { useAppLanguage } from "../context/LanguageContext";
import { useSolarMeta, useSolarSyncStatus } from "../context/SolarAppContext";
import { TabFocusObserver, useIsTabActive } from "../context/TabActiveContext";
import { AppleSegmentedControl, afterTabTransition, configureNextEase, SpringPressable } from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { RollingNumber } from "../components/RollingNumber";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import { localizeCleanLabel, localizeSystemStatus } from "../i18n/solarCopy";
import { getAtmospherePalette, TABULAR_NUMS } from "../theme/solarTheme";
import { formatDateIN } from "../utils/indianFormat";

function formatDateInsideTextIN(val: string | null | undefined): string {
  if (!val) return "--";
  return String(val).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => `${d}/${m}/${y}`);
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
      haptic="light"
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
            opacity: dimmed ? 0.38 : 1,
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

export const DiagnosticsScreen: React.FC = React.memo(() => {
  const { user, hasOverview, atmosphereMode, activeContext, dataVersion, isForeground } = useSolarMeta();
  const { isOffline, isDeviceOffline } = useSolarSyncStatus();
  const isTabActive = useIsTabActive();
  const { lang, copy } = useAppLanguage();
  const hc = copy.health;
  const palette = useMemo(() => getAtmospherePalette(atmosphereMode), [atmosphereMode]);
  const theme = useMemo(
    () => ({
      card: {
        backgroundColor: palette.cardBg,
        borderColor: palette.cardBorder,
        shadowColor: palette.shadowColor,
      },
      primary: { color: palette.textPrimary },
      muted: { color: palette.textMuted },
      divider: { backgroundColor: palette.hairline },
      topHairline: { borderTopColor: palette.hairline },
    }),
    [palette]
  );
  const insets = useSafeAreaInsets();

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
  const requestSeqRef = useRef<number>(0);
  const lastFetchedVersionRef = useRef<number>(-1);
  const dataVersionRef = useRef<number>(dataVersion);
  dataVersionRef.current = dataVersion;
  const dataRef = useRef<HealthPayload | null>(data);
  dataRef.current = data;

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

  useEffect(() => {
    if (activeContext && activeContext !== selectedStationId) {
      if (activeContext === "combined" && (user.plants?.length || 0) >= 2) {
        handleSelectStation("combined");
      } else if (activeContext !== "combined") {
        handleSelectStation(activeContext);
      }
    }
  }, [activeContext, selectedStationId, user.plants?.length, handleSelectStation]);

  useEffect(() => {
    if (!hasOverview) return;
    if (!isTabActive && dataRef.current) return;
    const task = afterTabTransition(() => {
      fetchHealth(selectedStationId);
    });
    return () => task.cancel();
  }, [selectedStationId, dataVersion, hasOverview, isTabActive, isOffline, fetchHealth]);

  useEffect(() => {
    if (!loadError || !isForeground || !isTabActive || isDeviceOffline) return;
    const retryTimer = setTimeout(() => {
      fetchHealth(selectedStationId);
    }, 6000);
    return () => clearTimeout(retryTimer);
  }, [loadError, isForeground, isTabActive, isDeviceOffline, selectedStationId, fetchHealth]);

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
          (data.sync14Days.filter((d) => d.status !== "offline").length / data.sync14Days.length) *
            100
        )
      : null);

  const syncColor = (st: string) => {
    if (st === "complete") return palette.positiveColor;
    if (st === "recovered") return palette.solarGoldColor;
    if (st === "pending") return palette.isDark ? "#94A3B8" : "#64748B";
    return palette.isDark ? "rgba(148, 163, 184, 0.26)" : "#CBD5E1";
  };

  const isOnlineHero = data?.inverter?.status === "Generating";

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top + 8, 20) }]}
      showsVerticalScrollIndicator={false}
    >
      <TabFocusObserver onFocus={handleTabFocus} />
      {/* Clean Aligned Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <Text style={[styles.title, { color: palette.textPrimary }]} numberOfLines={1}>
            {hc.title}
          </Text>
          <Text style={[styles.subtitle, { color: palette.textMuted }]} numberOfLines={1}>
            {data?.fleetSummary.statusLabel
              ? `${localizeSystemStatus(data.fleetSummary.statusLabel, lang)}${
                  isOffline
                    ? ` · ${isDeviceOffline ? copy.common.offlineSaved : copy.common.reconnecting}`
                    : ""
                }`
              : hc.subtitle}
          </Text>
        </View>
        <LanguageSwitchPill compact isDark={palette.isDark} />
      </View>

      {(data?.plantsList?.length || 0) > 1 && (
        <View style={styles.switcherWrap}>
          <AppleSegmentedControl
            options={[
              { id: "combined", label: hc.allCompareLabel },
              ...data!.plantsList.map((p) => ({
                id: p.stationId,
                label: p.plantName,
              })),
            ]}
            selectedId={selectedStationId || data?.selectedStationId || "combined"}
            onSelect={handleSelectStation}
            isDark={palette.isDark}
          />
        </View>
      )}

      {selectedStationId === "combined" && (data?.plantsHealth?.length || 0) >= 2 && (
        <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline, paddingTop: 4 }]}>
          <Text style={[styles.eyebrow, theme.muted]}>{hc.fleetHealthCompare}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {data!.plantsHealth!.map((rec, idx) => (
              <SpringPressable
                key={rec.stationId}
                onPress={() => handleSelectStation(rec.stationId)}
                style={[
                  styles.heroCard,
                  {
                    width: "100%",
                    backgroundColor: palette.cardBg,
                    borderColor: palette.cardBorder,
                    marginBottom: 2,
                  },
                ]}
              >
                <View style={styles.heroTopRow}>
                  <Text style={[styles.inverterModel, theme.primary]} numberOfLines={1}>
                    ID {idx + 1} · {rec.plantName}
                  </Text>
                  <View
                    style={[
                      styles.statusBadge,
                      !rec.isOnline && styles.statusBadgeMuted,
                    ]}
                  >
                    <View
                      style={[
                        styles.statusDot,
                        { backgroundColor: rec.isOnline ? "#10B981" : "#64748B" },
                      ]}
                    />
                    <Text
                      style={[
                        styles.statusWord,
                        { color: rec.isOnline ? palette.positiveColor : palette.textMuted },
                      ]}
                    >
                      {localizeSystemStatus(rec.statusLabel || rec.inverter?.status, lang)}
                    </Text>
                  </View>
                </View>

                <Text style={[styles.packetText, theme.muted, { marginBottom: 10 }]} numberOfLines={1}>
                  {rec.capacityKwp.toFixed(1)} kWp · {(rec.specificYieldToday ?? 0).toFixed(2)} kWh/kWp ·{" "}
                  {rec.mppt.length} DC {hc.activeWord}
                </Text>

                <View style={styles.heroMetricsRow}>
                  <View style={styles.heroMetricCol}>
                    <Text style={[styles.heroColLabel, theme.muted]} numberOfLines={1}>
                      {hc.conversion}
                    </Text>
                    <Text style={[styles.heroColVal, theme.primary, TABULAR_NUMS, { fontSize: 17 }]}>
                      {rec.inverter?.efficiencyPct != null ? `${rec.inverter.efficiencyPct}%` : "--"}
                    </Text>
                  </View>
                  <View style={[styles.colDivider, theme.divider]} />
                  <View style={styles.heroMetricCol}>
                    <Text style={[styles.heroColLabel, theme.muted]} numberOfLines={1}>
                      {hc.machineHeat}
                    </Text>
                    <Text style={[styles.heroColVal, theme.primary, TABULAR_NUMS, { fontSize: 17 }]}>
                      {rec.inverter?.temperatureC != null ? `${rec.inverter.temperatureC}°C` : "--"}
                    </Text>
                  </View>
                  <View style={[styles.colDivider, theme.divider]} />
                  <View style={styles.heroMetricCol}>
                    <Text style={[styles.heroColLabel, theme.muted]} numberOfLines={1}>
                      {hc.gridVolt}
                    </Text>
                    <Text style={[styles.heroColVal, theme.primary, TABULAR_NUMS, { fontSize: 17 }]}>
                      {rec.grid?.voltageV != null ? `${Math.round(rec.grid.voltageV)}V` : "--"}
                    </Text>
                  </View>
                </View>

                <View style={[styles.syncStrip, { marginTop: 10 }]}>
                  {(rec.sync14Days || []).map((d) => (
                    <View
                      key={d.ymd}
                      style={[styles.syncBar, { height: 10, backgroundColor: syncColor(d.status) }]}
                    />
                  ))}
                </View>
              </SpringPressable>
            ))}
          </View>
        </View>
      )}

      {isHydrating && loadError ? (
        <View style={[styles.retryCard, theme.card]}>
          <Text style={[styles.retryHintText, theme.muted]}>
            {copy.common.loadFailedHint}{" "}
            {isDeviceOffline ? copy.common.waitingNetworkHint : copy.common.autoUpdatingHint}
          </Text>
        </View>
      ) : null}

      <ShimmerHost isDark={palette.isDark} active={isHydrating && !loadError && !isOffline && isForeground}>
          {/* Unified White Hero Inverter Stage */}
          <View style={[styles.heroCard, theme.card]}>
            <View style={styles.heroTopRow}>
              <Text style={[styles.inverterModel, theme.primary]} numberOfLines={1}>
                {data?.inverter?.model || hc.machineDefault}
              </Text>
              {isHydrating || !data.inverter ? (
                <SkeletonBox width={74} height={20} borderRadius={10} />
              ) : (
                <View
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor: isOnlineHero
                        ? palette.isDark
                          ? "rgba(52, 211, 153, 0.16)"
                          : "rgba(5, 150, 105, 0.1)"
                        : palette.isDark
                        ? "rgba(148, 163, 184, 0.14)"
                        : "rgba(100, 116, 139, 0.1)",
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.statusDot,
                      {
                        backgroundColor: isOnlineHero
                          ? palette.positiveColor
                          : palette.isDark
                          ? "#94A3B8"
                          : "#64748B",
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.statusWord,
                      {
                        color: isOnlineHero
                          ? palette.positiveColor
                          : palette.isDark
                          ? "#CBD5E1"
                          : "#475569",
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {localizeSystemStatus(data.inverter.status, lang)}
                  </Text>
                </View>
              )}
            </View>

            {isHydrating || !data.inverter ? (
              <SkeletonBox width={190} height={13} borderRadius={5} style={{ marginTop: 6, marginBottom: 14 }} />
            ) : (
              <Text style={[styles.packetText, theme.muted, TABULAR_NUMS]} numberOfLines={1}>
                {hc.lastCheck}: {formatDateInsideTextIN(data.inverter.lastPacketLabel)}
                {data.inverter.deviceSN ? ` · SN ${data.inverter.deviceSN}` : ""}
              </Text>
            )}

            {/* Equal 3-Column Hairline Strip (identical alignment to Home & Savings) */}
            <View style={[styles.heroMetricsRow, theme.topHairline]}>
              <View style={styles.heroMetricCol}>
                <Text style={[styles.heroColLabel, theme.muted]} numberOfLines={1}>
                  {hc.conversion}
                </Text>
                {isHydrating || !data.inverter ? (
                  <SkeletonBox width={58} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={
                      data.inverter.efficiencyPct != null
                        ? data.inverter.efficiencyPct.toFixed(1)
                        : "--"
                    }
                    suffix={data.inverter.efficiencyPct != null ? "%" : ""}
                    style={[styles.heroColVal, theme.primary]}
                    suffixStyle={[styles.heroColUnit, theme.muted]}
                  />
                )}
              </View>

              <View style={[styles.colDivider, theme.divider]} />

              <View style={styles.heroMetricCol}>
                <Text style={[styles.heroColLabel, theme.muted]} numberOfLines={1}>
                  {hc.machineHeat}
                </Text>
                {isHydrating || !data.inverter ? (
                  <SkeletonBox width={58} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={tempDisplay != null ? tempDisplay.toFixed(1) : "--"}
                    suffix={tempDisplay != null ? "°C" : ""}
                    style={[styles.heroColVal, theme.primary]}
                    suffixStyle={[styles.heroColUnit, theme.muted]}
                  />
                )}
              </View>

              <View style={[styles.colDivider, theme.divider]} />

              <View style={styles.heroMetricCol}>
                <Text style={[styles.heroColLabel, theme.muted]} numberOfLines={1}>
                  {hc.syncScore}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={54} height={22} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={syncPctDisplay != null ? String(syncPctDisplay) : "--"}
                    suffix={syncPctDisplay != null ? "%" : ""}
                    style={[styles.heroColVal, { color: palette.positiveColor }]}
                    suffixStyle={[styles.heroColUnit, { color: palette.positiveColor }]}
                  />
                )}
              </View>
            </View>
          </View>

          {/* Section 1: DC Solar Panel Strings */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <Text style={[styles.eyebrow, theme.muted]}>
              {hc.panelWires} ({isHydrating ? "--" : `${mpptStrings.length} ${hc.activeWord}`})
            </Text>

            {isHydrating ? (
              <View style={styles.tripleRow}>
                <SkeletonBox width={70} height={34} borderRadius={6} />
                <SkeletonBox width={64} height={34} borderRadius={6} />
                <SkeletonBox width={72} height={34} borderRadius={6} />
              </View>
            ) : mpptStrings.length === 0 ? (
              <Text style={[styles.waitingText, theme.muted]}>{hc.waitingPanels}</Text>
            ) : (
              mpptStrings.map((ch, idx) => (
                <View
                  key={ch.string}
                  style={[
                    idx > 0 && {
                      marginTop: 12,
                      paddingTop: 12,
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: palette.hairline,
                    },
                  ]}
                >
                  <Text style={[styles.mpptTitle, theme.primary]}>{ch.string}</Text>
                  <View style={styles.tripleRow}>
                    <View style={styles.tripleCol}>
                      <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                        {hc.voltage}
                      </Text>
                      <RollingNumber
                        value={ch.voltageV.toFixed(1)}
                        suffix=" V"
                        style={[styles.valText, theme.primary]}
                        suffixStyle={[styles.unitSmall, theme.muted]}
                      />
                    </View>
                    <View style={styles.tripleCol}>
                      <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                        {hc.current}
                      </Text>
                      <RollingNumber
                        value={ch.currentA.toFixed(1)}
                        suffix=" A"
                        style={[styles.valText, theme.primary]}
                        suffixStyle={[styles.unitSmall, theme.muted]}
                      />
                    </View>
                    <View style={styles.tripleCol}>
                      <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                        {hc.dcPower}
                      </Text>
                      <RollingNumber
                        value={String(ch.powerW)}
                        suffix=" W"
                        style={[styles.valText, theme.primary]}
                        suffixStyle={[styles.unitSmall, theme.muted]}
                      />
                    </View>
                  </View>
                </View>
              ))
            )}
          </View>

          {/* Section 2: AC Grid Output Line */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.eyebrow, theme.muted, { marginBottom: 0 }]}>
                {hc.homeGridTitle} · {data?.grid?.phaseCount === 3 ? hc.phase3 : hc.phase1}
              </Text>
              <Text style={[styles.gridState, { color: palette.positiveColor }]} numberOfLines={1}>
                {localizeSystemStatus(data?.grid?.status, lang)}
              </Text>
            </View>
            <View style={[styles.quadGrid, { marginTop: 12 }]}>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.gridVolt}
                </Text>
                {isHydrating || !data.grid ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.grid.voltageV != null ? data.grid.voltageV.toFixed(1) : "--"}
                    suffix={data.grid.voltageV != null ? " V" : ""}
                    style={[styles.valText, theme.primary]}
                    suffixStyle={[styles.unitSmall, theme.muted]}
                  />
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.gridSpeed}
                </Text>
                {isHydrating || !data.grid ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.grid.frequencyHz != null ? data.grid.frequencyHz.toFixed(2) : "--"}
                    suffix={data.grid.frequencyHz != null ? " Hz" : ""}
                    style={[styles.valText, theme.primary]}
                    suffixStyle={[styles.unitSmall, theme.muted]}
                  />
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.acCurrent}
                </Text>
                {isHydrating || !data.grid ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.grid.currentA != null ? data.grid.currentA.toFixed(1) : "--"}
                    suffix={data.grid.currentA != null ? " A" : ""}
                    style={[styles.valText, theme.primary]}
                    suffixStyle={[styles.unitSmall, theme.muted]}
                  />
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.acOutput}
                </Text>
                {isHydrating || !data.grid ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.grid.powerKw != null ? data.grid.powerKw.toFixed(2) : "--"}
                    suffix={data.grid.powerKw != null ? " kW" : ""}
                    style={[styles.valText, theme.primary]}
                    suffixStyle={[styles.unitSmall, theme.muted]}
                  />
                )}
              </View>
            </View>
          </View>

          {/* Section 3: Thermal & Safety */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.eyebrow, theme.muted, { marginBottom: 0 }]}>{hc.safetyTitle}</Text>
              <Text
                style={[
                  styles.gridState,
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
            <View style={[styles.quadGrid, { marginTop: 12 }]}>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.outsideAir}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={58} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, theme.primary, TABULAR_NUMS]} numberOfLines={1}>
                    {thermalSafety?.ambientTempC != null ? `${thermalSafety.ambientTempC} °C` : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.boostHeat}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={58} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, theme.primary, TABULAR_NUMS]} numberOfLines={1}>
                    {thermalSafety?.boostTempC != null ? `${thermalSafety.boostTempC} °C` : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.heatLoss}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={58} height={20} borderRadius={6} />
                ) : (
                  <Text
                    style={[styles.valText, TABULAR_NUMS, { color: palette.solarGoldColor }]}
                    numberOfLines={1}
                  >
                    {thermalSafety?.conversionLossWatts != null
                      ? `${thermalSafety.conversionLossWatts} W`
                      : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.wireSafety}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={68} height={20} borderRadius={6} />
                ) : (
                  <Text
                    style={[
                      styles.valText,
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

          {/* Section 4: Hardware Registers & Auto Recovery */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.eyebrow, theme.muted, { marginBottom: 0 }]}>{hc.meterMemory}</Text>
              {data?.registerSync?.lastUploadLabel ? (
                <Text style={[styles.syncTimestamp, theme.muted, TABULAR_NUMS]} numberOfLines={1}>
                  {localizeCleanLabel(data.registerSync.lastUploadLabel, lang)}
                </Text>
              ) : null}
            </View>
            <View style={[styles.quadGrid, { marginTop: 12 }]}>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.machineMonth}
                </Text>
                {isHydrating || !data.registerSync ? (
                  <SkeletonBox width={64} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, theme.primary, TABULAR_NUMS]} numberOfLines={1}>
                    {data.registerSync.hardwareMonthKwh != null
                      ? `${data.registerSync.hardwareMonthKwh} kWh`
                      : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.onlineSaved}
                </Text>
                {isHydrating || !data.registerSync ? (
                  <SkeletonBox width={64} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, theme.primary, TABULAR_NUMS]} numberOfLines={1}>
                    {data.registerSync.cloudBaseMonthKwh != null
                      ? `${data.registerSync.cloudBaseMonthKwh} kWh`
                      : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.machineTotal}
                </Text>
                {isHydrating || !data.registerSync ? (
                  <SkeletonBox width={68} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, theme.primary, TABULAR_NUMS]} numberOfLines={1}>
                    {data.registerSync.hardwareTotalKwh != null
                      ? `${data.registerSync.hardwareTotalKwh} kWh`
                      : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, theme.muted]} numberOfLines={1}>
                  {hc.autoRecovered}
                </Text>
                {isHydrating || !data.registerSync ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <Text
                    style={[styles.valText, TABULAR_NUMS, { color: palette.positiveColor }]}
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

          {/* Section 5: 14-Day Data Logger Sync Log */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.eyebrow, theme.muted, { marginBottom: 0 }]}>{hc.days14Title}</Text>
              {selectedDayIdx != null && data?.sync14Days[selectedDayIdx] ? (
                <Text style={[styles.inspectDay, TABULAR_NUMS, { color: palette.accentColor }]} numberOfLines={1}>
                  {formatDateIN(data.sync14Days[selectedDayIdx].ymd)} ·{" "}
                  {data.sync14Days[selectedDayIdx].kwh} kWh
                </Text>
              ) : null}
            </View>
            {isHydrating ? (
              <View style={styles.syncStrip}>
                {Array.from({ length: 14 }).map((_, i) => (
                  <SkeletonBox key={i} width={16} height={24} borderRadius={6} style={{ flex: 1 }} />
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
                      configureNextEase("snappy");
                      setSelectedDayIdx((prev) => (prev === i ? null : i));
                    }}
                  />
                ))}
              </View>
            )}
            <Text style={[styles.legendText, theme.muted]}>{hc.days14Legend}</Text>
          </View>

          {/* Section 6: Today's Alerts */}
          <View style={styles.sectionBlockLast}>
            <Text style={[styles.eyebrow, theme.muted]}>{hc.alertsTitle}</Text>
            {isHydrating ? (
              <SkeletonBox width="65%" height={16} borderRadius={6} />
            ) : (() => {
                const displayAlarms =
                  selectedStationId === "combined" && (data?.combinedAlarms?.length ?? 0) > 0
                    ? data!.combinedAlarms!
                    : data.alarms || [];
                if (displayAlarms.length === 0) {
                  return (
                    <Text style={[styles.noAlarmsText, { color: palette.positiveColor }]}>
                      {hc.noAlerts}
                    </Text>
                  );
                }
                return displayAlarms.map((a: any, idx: number) => (
                  <View
                    key={`${a.stationId || "st"}_${a.code}_${idx}`}
                    style={[styles.alarmRow, { borderBottomColor: palette.hairline }]}
                  >
                    <Text style={[styles.alarmTitle, theme.primary]}>
                      {a.plantName ? `[${a.plantName}] ` : ""}
                      {a.content || `Code ${a.code}`}
                    </Text>
                    <Text style={[styles.alarmTime, theme.muted, TABULAR_NUMS]}>
                      {formatDateInsideTextIN(a.time)}
                    </Text>
                  </View>
                ));
              })()}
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
  switcherWrap: { marginBottom: 14 },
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
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  inverterModel: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
    flex: 1,
    minWidth: 0,
    letterSpacing: -0.3,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    backgroundColor: "rgba(5, 150, 105, 0.1)",
  },
  statusBadgeMuted: { backgroundColor: "rgba(100, 116, 139, 0.1)" },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusWord: { fontSize: 11.5, fontWeight: "700" },
  packetText: { fontSize: 11.5, color: "#64748B", marginTop: 4, marginBottom: 14 },
  heroMetricsRow: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.08)",
  },
  heroMetricCol: { flex: 1, minWidth: 0, paddingHorizontal: 4, gap: 2 },
  heroColLabel: { fontSize: 9.5, fontWeight: "700", letterSpacing: 0.5, color: "#64748B" },
  heroColVal: { fontSize: 21, fontWeight: "800", color: "#0F172A", letterSpacing: -0.5 },
  heroColUnit: { fontSize: 12.5, fontWeight: "600", color: "#64748B" },
  colDivider: { width: StyleSheet.hairlineWidth, backgroundColor: "#E2E8F0", marginVertical: 2 },
  sectionBlock: { paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  sectionBlockLast: { paddingVertical: 18 },
  eyebrow: { fontSize: 10.5, fontWeight: "800", letterSpacing: 0.7, color: "#64748B", marginBottom: 10 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  waitingText: { fontSize: 12.5, color: "#64748B", fontWeight: "500" },
  mpptTitle: { fontSize: 12, fontWeight: "700", color: "#0F172A", marginBottom: 6, letterSpacing: 0.3 },
  tripleRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  tripleCol: { flex: 1, minWidth: 0 },
  quadGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: 14 },
  quadCell: { width: "50%", paddingRight: 10 },
  subLabel: { fontSize: 11.5, color: "#64748B", fontWeight: "600", marginBottom: 3 },
  valText: { fontSize: 16, fontWeight: "700", color: "#0F172A" },
  unitSmall: { fontSize: 11.5, fontWeight: "600", color: "#64748B" },
  gridState: { fontSize: 12, fontWeight: "700" },
  syncTimestamp: { fontSize: 11, color: "#64748B", fontWeight: "600", flexShrink: 1 },
  syncStrip: { flexDirection: "row", gap: 4, marginTop: 10 },
  syncBar: { flex: 1, height: 24, borderRadius: 6 },
  inspectDay: { fontSize: 11.5, fontWeight: "700" },
  legendText: { fontSize: 11, color: "#64748B", marginTop: 8 },
  noAlarmsText: { fontSize: 13.5, fontWeight: "600" },
  alarmRow: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  alarmTitle: { fontSize: 13.5, fontWeight: "600", color: "#0F172A" },
  alarmTime: { fontSize: 11.5, color: "#64748B", marginTop: 2 },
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
