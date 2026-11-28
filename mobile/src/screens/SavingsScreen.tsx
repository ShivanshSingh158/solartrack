import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { solarClient, SavingsPayload } from "../api/solarClient";
import { useAppLanguage } from "../context/LanguageContext";
import { useSolarApp } from "../context/SolarAppContext";
import { AtmosphericBackground } from "../components/AtmosphericBackground";
import { SpringPressable } from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { RollingNumber } from "../components/RollingNumber";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import { getAtmospherePalette, TABULAR_NUMS } from "../theme/solarTheme";
import { formatDateRangeIN } from "../utils/indianFormat";

export const SavingsScreen: React.FC = React.memo(() => {
  const { activeContext, atmosphereMode, overview, dataVersion } = useSolarApp();
  const { copy } = useAppLanguage();
  const sc = copy.savings;
  const palette = useMemo(() => getAtmospherePalette(atmosphereMode), [atmosphereMode]);
  const insets = useSafeAreaInsets();

  const [data, setData] = useState<SavingsPayload | null>(() =>
    solarClient.readMemCache<SavingsPayload>(`savings_${activeContext}`)
  );
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [showWhatIf, setShowWhatIf] = useState<boolean>(false);
  const [simTariff, setSimTariff] = useState<number | null>(null);
  const requestSeqRef = useRef<number>(0);

  const loadSavings = useCallback(async () => {
    const reqId = ++requestSeqRef.current;
    const key = `savings_${activeContext}`;
    const mem = solarClient.readMemCache<SavingsPayload>(key);
    if (mem) {
      setData(mem);
      setSimTariff(null);
    } else {
      const cached = await solarClient.readSwrCache<SavingsPayload>(key);
      if (requestSeqRef.current !== reqId) return;
      if (cached) setData(cached);
    }
    const fresh = await solarClient.getSavings(activeContext);
    if (requestSeqRef.current !== reqId) return;
    if (fresh) {
      setData(fresh);
      setSimTariff(null);
    }
  }, [activeContext]);

  useEffect(() => {
    loadSavings();
  }, [loadSavings, dataVersion]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadSavings();
    setRefreshing(false);
  }, [loadSavings]);

  const isHydrating = !data;
  const baseTariff = data?.tariffPerKwh ?? 7.35;
  const activeTariff = simTariff ?? baseTariff;
  const tariffMultiplier = baseTariff > 0 ? activeTariff / baseTariff : 1;

  const projectedAnnualDisplay = data
    ? Math.round(data.savings.projectedAnnualInr * tariffMultiplier)
    : 0;
  const simPaybackYears =
    data?.payback && projectedAnnualDisplay > 0
      ? (data.payback.remainingInr / projectedAnnualDisplay).toFixed(1)
      : "--";

  const pnl = data?.monthlyPnl || null;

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
            <Text style={[styles.title, { color: palette.textPrimary }]}>{sc.title}</Text>
            <Text style={[styles.subtitle, { color: palette.textMuted }]} numberOfLines={1}>
              {overview?.meta.plantName || sc.title} · ₹{baseTariff.toFixed(2)} {sc.subtitleRate}
            </Text>
          </View>
          <LanguageSwitchPill compact />
        </View>

        <ShimmerHost isDark={false}>
          {/* Off-White Frosted Savings Hero Stage */}
          <LinearGradient
            colors={["#FFFFFF", "#F9FAFB", "#F3F4F6"]}
            start={{ x: 0.1, y: 0 }}
            end={{ x: 0.9, y: 1 }}
            style={[
              styles.heroStage,
              { borderColor: palette.hairline, shadowColor: palette.shadowColor },
            ]}
          >
            <Text style={[styles.heroEyebrow, { color: palette.positiveColor }]}>
              {sc.heroEyebrow}
            </Text>
            {isHydrating ? (
              <SkeletonBox width={148} height={44} borderRadius={10} style={{ marginVertical: 4 }} />
            ) : (
              <RollingNumber
                prefix="₹"
                value={data.savings.lifetimeInr.toLocaleString("en-IN")}
                style={[styles.heroVal, { color: palette.textPrimary }]}
              />
            )}
            <Text style={[styles.heroSub, { color: palette.textSecondary }]}>
              {sc.heroSub}
            </Text>
          </LinearGradient>

          {/* Payback ROI Progress + Cost / Subsidy Breakdown */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>{sc.paybackTitle}</Text>
              {isHydrating ? (
                <SkeletonBox width={88} height={16} borderRadius={5} />
              ) : (
                <RollingNumber
                  value={data.payback.recoveredPct}
                  suffix={sc.recoveredSuffix}
                  style={[styles.pctText, { color: palette.positiveColor }]}
                  suffixStyle={[styles.pctText, { color: palette.positiveColor }]}
                />
              )}
            </View>

            <View style={[styles.track, { backgroundColor: "rgba(17, 24, 39, 0.08)" }]}>
              <LinearGradient
                colors={["#10B981", "#059669"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[
                  styles.fill,
                  { width: `${Math.max(2, Math.min(100, data?.payback.recoveredPct ?? 0))}%` },
                ]}
              />
            </View>

            <View style={styles.rowBetween}>
              {isHydrating ? (
                <>
                  <SkeletonBox width={150} height={14} borderRadius={5} />
                  <SkeletonBox width={70} height={14} borderRadius={5} />
                </>
              ) : (
                <>
                  <Text style={[styles.subCaption, TABULAR_NUMS, { color: palette.textMuted }]}>
                    ₹{data.payback.recoveredInr.toLocaleString("en-IN")} {sc.netCostOf} ₹
                    {data.payback.netInvestmentInr.toLocaleString("en-IN")} {sc.netCostLabel}
                  </Text>
                  <Text style={[styles.subCaption, TABULAR_NUMS, { color: palette.textSecondary }]}>
                    ~{data.payback.estimatedYears ?? "--"} {sc.yrsLeft}
                  </Text>
                </>
              )}
            </View>

            {/* Subsidy & Remaining Balance Strip */}
            {!isHydrating && data?.payback ? (
              <View style={[styles.subsidyRow, { backgroundColor: palette.glassBg, borderColor: palette.hairline }]}>
                <View style={styles.subsidyCol}>
                  <Text style={[styles.subMicro, { color: palette.textMuted }]} numberOfLines={1}>
                    {sc.totalCostCap}
                  </Text>
                  <Text style={[styles.subMicroVal, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    ₹{data.payback.systemCost.toLocaleString("en-IN")}
                  </Text>
                </View>
                <View style={styles.subsidyCol}>
                  <Text style={[styles.subMicro, { color: palette.positiveColor }]} numberOfLines={1}>
                    {sc.govtHelpCap}
                  </Text>
                  <Text style={[styles.subMicroVal, TABULAR_NUMS, { color: palette.positiveColor }]}>
                    -₹{data.payback.govtSubsidyInr.toLocaleString("en-IN")}
                  </Text>
                </View>
                <View style={styles.subsidyCol}>
                  <Text style={[styles.subMicro, { color: palette.textMuted }]} numberOfLines={1}>
                    {sc.balanceLeftCap}
                  </Text>
                  <Text style={[styles.subMicroVal, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    ₹{data.payback.remainingInr.toLocaleString("en-IN")}
                  </Text>
                </View>
              </View>
            ) : null}
          </View>

          {/* Clean Hairline Savings Breakdown */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>{sc.breakdownCap}</Text>

            <View style={[styles.ledgerRow, { borderBottomColor: palette.hairline }]}>
              <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]}>{sc.todayRow}</Text>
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
              <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]}>{sc.monthRow}</Text>
              {isHydrating ? (
                <SkeletonBox width={72} height={18} borderRadius={6} />
              ) : (
                <RollingNumber
                  prefix="₹"
                  value={data.savings.monthInr.toLocaleString("en-IN")}
                  style={[styles.ledgerVal, { color: palette.positiveColor }]}
                />
              )}
            </View>

            <View style={[styles.ledgerRow, { borderBottomColor: palette.hairline }]}>
              <View>
                <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]}>
                  {sc.billCycleRow}
                </Text>
                {isHydrating ? (
                  <SkeletonBox width={160} height={12} borderRadius={5} style={{ marginTop: 4 }} />
                ) : (
                  <Text style={[styles.ledgerSub, TABULAR_NUMS, { color: palette.textMuted }]}>
                    {formatDateRangeIN(
                      data.discomCycle.cycleStartYmd,
                      data.discomCycle.cycleEndYmd
                    )}{" "}
                    · {data.discomCycle.cycleKwh} kWh
                  </Text>
                )}
              </View>
              {isHydrating ? (
                <SkeletonBox width={72} height={18} borderRadius={6} />
              ) : (
                <RollingNumber
                  prefix="₹"
                  value={data.discomCycle.cycleSavingsInr.toLocaleString("en-IN")}
                  style={[styles.ledgerVal, { color: palette.positiveColor }]}
                />
              )}
            </View>

            <View style={styles.ledgerRowNoBorder}>
              <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]}>
                {sc.projectedYrRow}
              </Text>
              {isHydrating ? (
                <SkeletonBox width={78} height={18} borderRadius={6} />
              ) : (
                <RollingNumber
                  prefix="₹"
                  value={projectedAnnualDisplay.toLocaleString("en-IN")}
                  style={[styles.ledgerVal, { color: palette.positiveColor }]}
                />
              )}
            </View>
          </View>

          {/* This Month Gain & Loss */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
              {sc.pnlCap} ({pnl?.daysCount ?? "--"} {sc.pnlDays})
            </Text>

            <View style={[styles.ledgerRow, { borderBottomColor: palette.hairline }]}>
              <Text style={[styles.ledgerLabel, { color: palette.textPrimary }]}>{sc.pnlEarned}</Text>
              {isHydrating ? (
                <SkeletonBox width={70} height={17} borderRadius={5} />
              ) : (
                <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: palette.positiveColor }]}>
                  +₹{(pnl?.earnedInr ?? data.savings.monthInr).toLocaleString("en-IN")}
                </Text>
              )}
            </View>

            <View style={[styles.ledgerRow, { borderBottomColor: palette.hairline }]}>
              <Text style={[styles.ledgerLabel, { color: palette.textSecondary }]}>
                {sc.pnlWeather}
              </Text>
              {isHydrating ? (
                <SkeletonBox width={64} height={17} borderRadius={5} />
              ) : (
                <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: "#0369A1" }]}>
                  -₹{(pnl?.weatherLossInr ?? 0).toLocaleString("en-IN")}
                </Text>
              )}
            </View>

            <View style={pnl?.pendingSyncInr ? [styles.ledgerRow, { borderBottomColor: palette.hairline }] : styles.ledgerRowNoBorder}>
              <Text style={[styles.ledgerLabel, { color: palette.textSecondary }]}>
                {sc.pnlDust}
              </Text>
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
                <Text style={[styles.ledgerLabel, { color: palette.textMuted }]}>
                  {sc.pnlPending}
                </Text>
                <Text style={[styles.ledgerVal, TABULAR_NUMS, { color: palette.textMuted }]}>
                  ~₹{pnl.pendingSyncInr.toLocaleString("en-IN")}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Collapsible Rate Simulator */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <SpringPressable onPress={() => setShowWhatIf((v) => !v)} style={styles.rowBetween}>
              <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>
                {sc.whatIfTitle}
              </Text>
              <Text style={[styles.actionLink, { color: palette.accentColor }]}>
                {showWhatIf ? sc.hide : sc.adjust}
              </Text>
            </SpringPressable>

            {showWhatIf && (
              <View style={styles.whatIfBox}>
                <Text style={[styles.subCaption, { color: palette.textMuted, marginBottom: 10 }]}>
                  {sc.whatIfSub}
                </Text>
                <View style={styles.stepperRow}>
                  <SpringPressable
                    onPress={() => {
                      setSimTariff(Math.max(3, parseFloat((activeTariff - 0.5).toFixed(2))));
                    }}
                    style={[
                      styles.stepCircle,
                      { backgroundColor: palette.glassBg, borderColor: palette.hairline },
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
                      setSimTariff(Math.min(20, parseFloat((activeTariff + 0.5).toFixed(2))));
                    }}
                    style={[
                      styles.stepCircle,
                      { backgroundColor: palette.glassBg, borderColor: palette.hairline },
                    ]}
                  >
                    <Text style={[styles.stepChar, { color: palette.textPrimary }]}>+</Text>
                  </SpringPressable>
                </View>
                <Text style={[styles.simResult, TABULAR_NUMS, { color: palette.positiveColor }]}>
                  {sc.whatIfProj} ₹{projectedAnnualDisplay.toLocaleString("en-IN")}/yr ·{" "}
                  {sc.whatIfPayback}
                  {simPaybackYears} {sc.yrsWord}
                </Text>
              </View>
            )}
          </View>

          {/* Environmental Impact */}
          <View style={styles.sectionBlock}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>{sc.natureCap}</Text>
            <View style={styles.envRow}>
              <View style={styles.envCol}>
                {isHydrating ? (
                  <SkeletonBox width={60} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.envVal, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    {data.environmental.co2AvoidedKg.toLocaleString("en-IN")} kg
                  </Text>
                )}
                <Text style={[styles.envLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.co2Stop}
                </Text>
              </View>
              <View style={[styles.colDiv, { backgroundColor: palette.hairline }]} />
              <View style={styles.envCol}>
                {isHydrating ? (
                  <SkeletonBox width={40} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.envVal, TABULAR_NUMS, { color: palette.textPrimary }]}>
                    {data.environmental.treesEquivalent}
                  </Text>
                )}
                <Text style={[styles.envLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {sc.treesWord}
                </Text>
              </View>
              <View style={[styles.colDiv, { backgroundColor: palette.hairline }]} />
              <View style={styles.envCol}>
                {isHydrating ? (
                  <SkeletonBox width={58} height={20} borderRadius={6} />
                ) : (
                  <Text style={[styles.envVal, TABULAR_NUMS, { color: palette.textPrimary }]}>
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
  heroStage: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 20,
    marginBottom: 8,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
    elevation: 2,
  },
  heroEyebrow: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.8, marginBottom: 6 },
  heroVal: { fontSize: 42, fontWeight: "700", letterSpacing: -1.4 },
  heroSub: { fontSize: 12.5, marginTop: 8, fontWeight: "500" },
  sectionBlock: { paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  rowTitle: { fontSize: 16, fontWeight: "700" },
  pctText: { fontSize: 13.5, fontWeight: "700" },
  track: { width: "100%", height: 7, borderRadius: 4, overflow: "hidden", marginVertical: 10 },
  fill: { height: "100%", borderRadius: 4 },
  subCaption: { fontSize: 12, fontWeight: "500" },
  subsidyRow: {
    flexDirection: "row",
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 12,
  },
  subsidyCol: {
    flex: 1,
  },
  subMicro: {
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  subMicroVal: {
    fontSize: 13,
    fontWeight: "700",
    marginTop: 2,
  },
  eyebrow: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.6, marginBottom: 8 },
  ledgerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  ledgerRowNoBorder: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 12,
  },
  ledgerLabel: { fontSize: 15, fontWeight: "500" },
  ledgerSub: { fontSize: 11.5, marginTop: 2 },
  ledgerVal: { fontSize: 16, fontWeight: "700" },
  actionLink: { fontSize: 13, fontWeight: "700" },
  whatIfBox: { marginTop: 14 },
  stepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    marginVertical: 6,
  },
  stepCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stepChar: { fontSize: 20, fontWeight: "600" },
  simTariffText: { fontSize: 20, fontWeight: "700" },
  simTariffUnit: { fontSize: 13, fontWeight: "600" },
  simResult: { textAlign: "center", fontSize: 13, fontWeight: "700", marginTop: 8 },
  envRow: { flexDirection: "row", alignItems: "center", marginTop: 6 },
  envCol: { flex: 1, alignItems: "flex-start" },
  envVal: { fontSize: 18, fontWeight: "700" },
  envLabel: { fontSize: 11.5, marginTop: 2 },
  colDiv: { width: StyleSheet.hairlineWidth, height: 32, marginHorizontal: 10 },
});
