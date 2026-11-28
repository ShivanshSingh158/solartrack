import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { solarClient, HealthPayload } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import { useSolarApp } from "../context/SolarAppContext";
import { AtmosphericBackground } from "../components/AtmosphericBackground";
import { AppleSegmentedControl } from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { RollingNumber } from "../components/RollingNumber";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import { localizeCleanLabel, localizeSystemStatus } from "../i18n/solarCopy";
import { getAtmospherePalette, TABULAR_NUMS } from "../theme/solarTheme";
import { formatDateIN } from "../utils/indianFormat";

function formatDateInsideTextIN(val: string | null | undefined): string {
  if (!val) return "--";
  return String(val).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => `${d}-${m}-${y}`);
}

export const DiagnosticsScreen: React.FC = React.memo(() => {
  const { user, atmosphereMode, activeContext, dataVersion } = useSolarApp();
  const { lang, copy } = useAppLanguage();
  const hc = copy.health;
  const palette = useMemo(() => getAtmospherePalette(atmosphereMode), [atmosphereMode]);
  const insets = useSafeAreaInsets();

  const initialSid = activeContext && activeContext !== "combined" ? activeContext : user.stationId || "";
  const [selectedStationId, setSelectedStationId] = useState<string>(initialSid);
  const [data, setData] = useState<HealthPayload | null>(() =>
    solarClient.readMemCache<HealthPayload>(`health_${initialSid || "primary"}`)
  );
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);
  const requestSeqRef = useRef<number>(0);

  const fetchHealth = useCallback(async (sid: string) => {
    const reqId = ++requestSeqRef.current;
    const key = `health_${sid || "primary"}`;
    const mem = solarClient.readMemCache<HealthPayload>(key);
    if (mem) {
      setData(mem);
    } else {
      const cached = await solarClient.readSwrCache<HealthPayload>(key);
      if (requestSeqRef.current !== reqId) return;
      if (cached) setData(cached);
    }
    const fresh = await solarClient.getHealth(sid || undefined);
    if (requestSeqRef.current !== reqId) return;
    if (fresh) {
      setData(fresh);
      if (fresh.selectedStationId && !sid) {
        setSelectedStationId(fresh.selectedStationId);
      }
    }
  }, []);

  const handleSelectStation = useCallback((sid: string) => {
    const mem = solarClient.readMemCache<HealthPayload>(`health_${sid || "primary"}`);
    if (mem) setData(mem);
    setSelectedDayIdx(null);
    setSelectedStationId(sid);
  }, []);

  useEffect(() => {
    if (activeContext && activeContext !== "combined" && activeContext !== selectedStationId) {
      handleSelectStation(activeContext);
    }
  }, [activeContext, selectedStationId, handleSelectStation]);

  useEffect(() => {
    fetchHealth(selectedStationId);
  }, [selectedStationId, dataVersion, fetchHealth]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchHealth(selectedStationId);
    setRefreshing(false);
  }, [selectedStationId, fetchHealth]);

  const isHydrating = !data;
  const mpptStrings = data?.mppt && data.mppt.length > 0 ? data.mppt : [];
  const thermalSafety = data?.thermalSafety || null;

  const syncColor = (st: string) => {
    if (st === "complete") return palette.positiveColor;
    if (st === "recovered") return palette.solarGoldColor;
    if (st === "pending") return "#64748B";
    return "#CBD5E1";
  };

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
              {data?.fleetSummary.statusLabel
                ? localizeSystemStatus(data.fleetSummary.statusLabel, lang)
                : hc.subtitle}
            </Text>
          </View>
          <LanguageSwitchPill compact />
        </View>

        {(data?.plantsList?.length || 0) > 1 && (
          <View style={styles.switcherWrap}>
            <AppleSegmentedControl
              options={data!.plantsList.map((p) => ({
                id: p.stationId,
                label: p.plantName,
              }))}
              selectedId={selectedStationId || data?.selectedStationId || ""}
              onSelect={handleSelectStation}
              isDark={false}
            />
          </View>
        )}

        <ShimmerHost isDark={false}>
          {/* Static Hero Glass Inverter Stage + Inline Data Skeletons */}
          <LinearGradient
            colors={["#FFFFFF", "#F8F9FA", "#F1F3F5"]}
            style={[
              styles.heroBanner,
              { borderColor: palette.hairline, shadowColor: palette.shadowColor },
            ]}
          >
            <View style={styles.heroTop}>
              <Text style={[styles.inverterModel, { color: palette.textPrimary }]} numberOfLines={1}>
                {data?.inverter?.model || hc.machineDefault}
              </Text>
              {isHydrating || !data.inverter ? (
                <SkeletonBox width={68} height={18} borderRadius={6} />
              ) : (
                <Text style={[styles.statusWord, { color: palette.positiveColor }]}>
                  {localizeSystemStatus(data.inverter.status, lang)}
                </Text>
              )}
            </View>
            {isHydrating || !data.inverter ? (
              <SkeletonBox width={180} height={13} borderRadius={5} style={{ marginTop: 6, marginBottom: 14 }} />
            ) : (
              <Text style={[styles.packetText, TABULAR_NUMS, { color: palette.textMuted }]}>
                {hc.lastCheck}: {formatDateInsideTextIN(data.inverter.lastPacketLabel)}
                {data.inverter.deviceSN ? ` · SN ${data.inverter.deviceSN}` : ""}
              </Text>
            )}

            <View style={styles.coreMetrics}>
              <View style={styles.coreCol}>
                <Text style={[styles.eyebrow, { color: palette.textMuted }]} numberOfLines={1}>
                  {hc.machineHeat}
                </Text>
                {isHydrating || !data.inverter ? (
                  <SkeletonBox width={64} height={26} borderRadius={7} />
                ) : (
                  <RollingNumber
                    value={data.inverter.temperatureC != null ? String(data.inverter.temperatureC) : "--"}
                    suffix={data.inverter.temperatureC != null ? "°C" : ""}
                    style={[styles.coreVal, { color: palette.textPrimary }]}
                    suffixStyle={[styles.coreUnit, { color: palette.textMuted }]}
                  />
                )}
              </View>
              <View style={styles.coreCol}>
                <Text style={[styles.eyebrow, { color: palette.textMuted }]} numberOfLines={1}>
                  {hc.conversion}
                </Text>
                {isHydrating || !data.inverter ? (
                  <SkeletonBox width={64} height={26} borderRadius={7} />
                ) : (
                  <RollingNumber
                    value={data.inverter.efficiencyPct != null ? String(data.inverter.efficiencyPct) : "--"}
                    suffix={data.inverter.efficiencyPct != null ? "%" : ""}
                    style={[styles.coreVal, { color: palette.textPrimary }]}
                    suffixStyle={[styles.coreUnit, { color: palette.textMuted }]}
                  />
                )}
              </View>
            </View>
          </LinearGradient>

          {/* All Wired DC Solar MPPT Strings */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
              {hc.panelWires} ({isHydrating ? "--" : `${mpptStrings.length} ${hc.activeWord}`})
            </Text>

            {isHydrating ? (
              <View style={styles.tripleRow}>
                <SkeletonBox width={70} height={36} borderRadius={6} />
                <SkeletonBox width={64} height={36} borderRadius={6} />
                <SkeletonBox width={72} height={36} borderRadius={6} />
              </View>
            ) : mpptStrings.length === 0 ? (
              <Text style={[styles.subLabel, { color: palette.textMuted }]}>
                {hc.waitingPanels}
              </Text>
            ) : (
              mpptStrings.map((ch, idx) => (
                <View
                  key={ch.string}
                  style={[
                    styles.mpptBlock,
                    idx > 0 && { marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.hairline },
                  ]}
                >
                  <Text style={[styles.mpptTitle, { color: palette.textPrimary }]}>{ch.string}</Text>
                  <View style={styles.tripleRow}>
                    <View style={styles.tripleCol}>
                      <Text style={[styles.subLabel, { color: palette.textMuted }]} numberOfLines={1}>
                        {hc.voltage}
                      </Text>
                      <RollingNumber
                        value={ch.voltageV.toFixed(1)}
                        suffix=" V"
                        style={[styles.valText, { color: palette.textPrimary }]}
                        suffixStyle={[styles.unitSmall, { color: palette.textMuted }]}
                      />
                    </View>
                    <View style={styles.tripleCol}>
                      <Text style={[styles.subLabel, { color: palette.textMuted }]} numberOfLines={1}>
                        {hc.current}
                      </Text>
                      <RollingNumber
                        value={ch.currentA.toFixed(1)}
                        suffix=" A"
                        style={[styles.valText, { color: palette.textPrimary }]}
                        suffixStyle={[styles.unitSmall, { color: palette.textMuted }]}
                      />
                    </View>
                    <View style={styles.tripleCol}>
                      <Text style={[styles.subLabel, { color: palette.textMuted }]} numberOfLines={1}>
                        {hc.dcPower}
                      </Text>
                      <RollingNumber
                        value={String(ch.powerW)}
                        suffix=" W"
                        style={[styles.valText, { color: palette.textPrimary }]}
                        suffixStyle={[styles.unitSmall, { color: palette.textMuted }]}
                      />
                    </View>
                  </View>
                </View>
              ))
            )}
          </View>

          {/* AC Grid Output Section */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.eyebrow, { color: palette.textMuted, marginBottom: 0 }]}>
                {hc.homeGridTitle} · {data?.grid?.phaseCount === 3 ? hc.phase3 : hc.phase1}
              </Text>
              <Text style={[styles.gridState, { color: palette.positiveColor }]}>
                {localizeSystemStatus(data?.grid?.status, lang)}
              </Text>
            </View>
            <View style={[styles.quadGrid, { marginTop: 10 }]}>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.gridVolt}</Text>
                {isHydrating || !data.grid ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.grid.voltageV != null ? data.grid.voltageV.toFixed(1) : "--"}
                    suffix={data.grid.voltageV != null ? " V" : ""}
                    style={[styles.valText, { color: palette.textPrimary }]}
                    suffixStyle={[styles.unitSmall, { color: palette.textMuted }]}
                  />
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.gridSpeed}</Text>
                {isHydrating || !data.grid ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.grid.frequencyHz != null ? data.grid.frequencyHz.toFixed(2) : "--"}
                    suffix={data.grid.frequencyHz != null ? " Hz" : ""}
                    style={[styles.valText, { color: palette.textPrimary }]}
                    suffixStyle={[styles.unitSmall, { color: palette.textMuted }]}
                  />
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.acCurrent}</Text>
                {isHydrating || !data.grid ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.grid.currentA != null ? data.grid.currentA.toFixed(1) : "--"}
                    suffix={data.grid.currentA != null ? " A" : ""}
                    style={[styles.valText, { color: palette.textPrimary }]}
                    suffixStyle={[styles.unitSmall, { color: palette.textMuted }]}
                  />
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.acOutput}</Text>
                {isHydrating || !data.grid ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <RollingNumber
                    value={data.grid.powerKw != null ? data.grid.powerKw.toFixed(2) : "--"}
                    suffix={data.grid.powerKw != null ? " kW" : ""}
                    style={[styles.valText, { color: palette.textPrimary }]}
                    suffixStyle={[styles.unitSmall, { color: palette.textMuted }]}
                  />
                )}
              </View>
            </View>
          </View>

          {/* Compact Thermal & Safety Row */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.eyebrow, { color: palette.textMuted, marginBottom: 0 }]}>
                {hc.safetyTitle}
              </Text>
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
            <View style={[styles.quadGrid, { marginTop: 10 }]}>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.boostHeat}</Text>
                {isHydrating ? (
                  <SkeletonBox width={58} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    {thermalSafety?.boostTempC != null ? `${thermalSafety.boostTempC} °C` : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.outsideAir}</Text>
                {isHydrating ? (
                  <SkeletonBox width={58} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    {thermalSafety?.ambientTempC != null ? `${thermalSafety.ambientTempC} °C` : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.heatLoss}</Text>
                {isHydrating ? (
                  <SkeletonBox width={58} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, TABULAR_NUMS, { color: palette.solarGoldColor }]}>
                    {thermalSafety?.conversionLossWatts != null
                      ? `${thermalSafety.conversionLossWatts} W`
                      : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.wireSafety}</Text>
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

          {/* Meter & Saved Memory */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.eyebrow, { color: palette.textMuted, marginBottom: 0 }]}>
                {hc.meterMemory}
              </Text>
              {data?.registerSync?.lastUploadLabel ? (
                <Text style={[styles.alarmTime, TABULAR_NUMS, { color: palette.textMuted }]}>
                  {localizeCleanLabel(data.registerSync.lastUploadLabel, lang)}
                </Text>
              ) : null}
            </View>
            <View style={[styles.quadGrid, { marginTop: 10 }]}>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.machineMonth}</Text>
                {isHydrating || !data.registerSync ? (
                  <SkeletonBox width={64} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    {data.registerSync.hardwareMonthKwh != null
                      ? `${data.registerSync.hardwareMonthKwh} kWh`
                      : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.onlineSaved}</Text>
                {isHydrating || !data.registerSync ? (
                  <SkeletonBox width={64} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    {data.registerSync.cloudBaseMonthKwh != null
                      ? `${data.registerSync.cloudBaseMonthKwh} kWh`
                      : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.machineTotal}</Text>
                {isHydrating || !data.registerSync ? (
                  <SkeletonBox width={68} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    {data.registerSync.hardwareTotalKwh != null
                      ? `${data.registerSync.hardwareTotalKwh} kWh`
                      : "--"}
                  </Text>
                )}
              </View>
              <View style={styles.quadCell}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>{hc.autoRecovered}</Text>
                {isHydrating || !data.registerSync ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.valText, TABULAR_NUMS, { color: palette.positiveColor }]}>
                    {data.registerSync.recoveredGapKwh
                      ? `+${data.registerSync.recoveredGapKwh} kWh`
                      : "0.0 kWh"}
                  </Text>
                )}
              </View>
            </View>
          </View>

          {/* 14-Day Data Logger Health Strip */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.eyebrow, { color: palette.textMuted, marginBottom: 0 }]}>
                {hc.days14Title}
              </Text>
              {selectedDayIdx != null && data?.sync14Days[selectedDayIdx] && (
                <Text style={[styles.inspectDay, TABULAR_NUMS, { color: palette.accentColor }]}>
                  {formatDateIN(data.sync14Days[selectedDayIdx].ymd)}:{" "}
                  {data.sync14Days[selectedDayIdx].kwh} kWh
                </Text>
              )}
            </View>
            {isHydrating ? (
              <View style={styles.syncStrip}>
                {Array.from({ length: 14 }).map((_, i) => (
                  <SkeletonBox key={i} width={16} height={22} borderRadius={6} style={{ flex: 1 }} />
                ))}
              </View>
            ) : (
              <View style={[styles.syncStrip, { marginTop: 8 }]}>
                {(data.sync14Days || []).map((d, i) => (
                  <TouchableOpacity
                    key={d.ymd}
                    onPress={() => {
                      triggerHaptic("light");
                      setSelectedDayIdx(i);
                    }}
                    style={[
                      styles.syncBar,
                      {
                        backgroundColor: syncColor(d.status),
                        opacity: selectedDayIdx === null || selectedDayIdx === i ? 1 : 0.45,
                      },
                    ]}
                  />
                ))}
              </View>
            )}
            <View style={styles.legendLine}>
              <Text style={[styles.legendText, { color: palette.textMuted }]}>
                {hc.days14Legend}
              </Text>
            </View>
          </View>

          {/* Today's Alerts */}
          <View style={styles.sectionBlock}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>{hc.alertsTitle}</Text>
            {isHydrating ? (
              <SkeletonBox width="65%" height={16} borderRadius={6} />
            ) : (data.alarms?.length || 0) === 0 ? (
              <Text style={[styles.noAlarmsText, { color: palette.positiveColor }]}>
                {hc.noAlerts}
              </Text>
            ) : (
              data.alarms.map((a, idx) => (
                <View
                  key={`${a.code}_${idx}`}
                  style={[styles.alarmRow, { borderBottomColor: palette.hairline }]}
                >
                  <Text style={[styles.alarmTitle, { color: palette.textPrimary }]}>
                    {a.content || `Code ${a.code}`}
                  </Text>
                  <Text style={[styles.alarmTime, TABULAR_NUMS, { color: palette.textMuted }]}>
                    {formatDateInsideTextIN(a.time)}
                  </Text>
                </View>
              ))
            )}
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
  switcherWrap: { marginBottom: 16 },
  heroBanner: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    marginBottom: 8,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
    elevation: 2,
  },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  inverterModel: { fontSize: 16.5, fontWeight: "700", flex: 1, marginRight: 8, letterSpacing: -0.3 },
  statusWord: { fontSize: 12.5, fontWeight: "700" },
  packetText: { fontSize: 11.5, marginTop: 4, marginBottom: 16 },
  coreMetrics: { flexDirection: "row", justifyContent: "space-between" },
  coreCol: { flex: 1 },
  eyebrow: { fontSize: 10, fontWeight: "700", letterSpacing: 0.6, marginBottom: 8 },
  coreVal: { fontSize: 27, fontWeight: "700", letterSpacing: -0.7 },
  coreUnit: { fontSize: 15, fontWeight: "600" },
  sectionBlock: { paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  mpptBlock: {},
  mpptTitle: { fontSize: 12, fontWeight: "700", marginBottom: 6, letterSpacing: 0.3 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  gridState: { fontSize: 12, fontWeight: "700" },
  tripleRow: { flexDirection: "row", justifyContent: "space-between" },
  tripleCol: { flex: 1 },
  quadGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 12,
  },
  quadCell: {
    width: "50%",
    paddingRight: 8,
  },
  subLabel: { fontSize: 11.5, marginBottom: 3 },
  valText: { fontSize: 16, fontWeight: "700" },
  unitSmall: { fontSize: 11.5, fontWeight: "600" },
  syncStrip: { flexDirection: "row", gap: 4, marginTop: 4 },
  syncBar: { flex: 1, height: 22, borderRadius: 6 },
  inspectDay: { fontSize: 11.5, fontWeight: "700" },
  legendLine: { marginTop: 8 },
  legendText: { fontSize: 11 },
  noAlarmsText: { fontSize: 13.5, fontWeight: "600" },
  alarmRow: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  alarmTitle: { fontSize: 13.5, fontWeight: "600" },
  alarmTime: { fontSize: 11.5, marginTop: 2 },
});
