import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { MapPin, Search, Trash2 } from "lucide-react-native";
import {
  solarClient,
  AppSettingsPayload,
  HistoryPayload,
  SavingsPayload,
} from "../api/solarClient";
import { secureVault, triggerHaptic } from "../api/secureVault";
import { useSolarApp } from "../context/SolarAppContext";
import {
  OtaManualStatus,
  checkAndApplyOTAUpdate,
  getOTAUpdateInfo,
} from "../services/otaUpdateService";
import {
  disableSolarNotifications,
  getNotificationsPreference,
  requestAndRegisterNotifications,
  sendTestSolarNotification,
  syncSolarAlertSchedules,
} from "../services/solarNotifications";
import { shareSolarSummaryCsv } from "../services/solarShareService";
import { useAppLanguage } from "../context/LanguageContext";
import { AtmosphericBackground } from "../components/AtmosphericBackground";
import { AppleSwitch, SpringPressable } from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import { SKY_LABELS_BY_LANG, localizeCleanLabel } from "../i18n/solarCopy";
import {
  EffectiveAtmosphereMode,
  SKY_STAGE_THEMES,
  getAtmospherePalette,
  TABULAR_NUMS,
} from "../theme/solarTheme";
import { formatDateIN, getTodayIstParts, shiftYmdStr } from "../utils/indianFormat";

const SKY_SCENE_KEYS = Object.keys(SKY_STAGE_THEMES) as EffectiveAtmosphereMode[];

interface SettingsScreenProps {
  onOpenLinkAccount: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = React.memo(
  ({ onOpenLinkAccount }) => {
    const {
      user,
      activeContext,
      overview,
      atmosphereMode,
      atmosphereOverride,
      dataVersion,
      setAtmosphereOverride,
      updateUserProfile,
      invalidateAndSyncAll,
      onLogout,
    } = useSolarApp();
    const { lang, copy } = useAppLanguage();
    const isHi = lang === "hi";
    const sc = copy.settings;
    const palette = useMemo(() => getAtmospherePalette(atmosphereMode), [atmosphereMode]);
    const insets = useSafeAreaInsets();

    const initialSettings = solarClient.readMemCache<AppSettingsPayload>("settings");
    const [settings, setSettings] = useState<AppSettingsPayload | null>(initialSettings);

    const [plantNameInput, setPlantNameInput] = useState(() => initialSettings?.plantDisplayName || "");
    const [tariffInput, setTariffInput] = useState(() =>
      initialSettings ? String(initialSettings.tariffPerKwh) : ""
    );
    const [capInput, setCapInput] = useState(() =>
      initialSettings ? String(initialSettings.dcCapacityKwp) : ""
    );
    const [acCapInput, setAcCapInput] = useState(() =>
      initialSettings ? String(initialSettings.acInverterCapacityKw ?? initialSettings.dcCapacityKwp) : ""
    );
    const [sysCostInput, setSysCostInput] = useState(() =>
      initialSettings ? String(initialSettings.systemCost) : ""
    );
    const [subsidyInput, setSubsidyInput] = useState(() =>
      initialSettings ? String(initialSettings.govtSubsidyInr) : ""
    );
    const [billingDayInput, setBillingDayInput] = useState(() =>
      initialSettings?.billingCycleDay || 1
    );

    const [locQuery, setLocQuery] = useState("");
    const [locBusy, setLocBusy] = useState(false);
    const [locStatus, setLocStatus] = useState<string | null>(null);
    const [savingSettings, setSavingSettings] = useState(false);

    const [biometricsAvailable, setBiometricsAvailable] = useState(false);
    const [biometricsEnabled, setBiometricsEnabled] = useState(false);
    const [alertsEnabled, setAlertsEnabled] = useState(false);
    const [otaStatus, setOtaStatus] = useState<OtaManualStatus>("idle");
    const [otaMsg, setOtaMsg] = useState<string | null>(null);
    const otaInfo = useMemo(() => getOTAUpdateInfo(), []);
    const [testingConn, setTestingConn] = useState(false);
    const [connResult, setConnResult] = useState<string | null>(null);
    const [cleaningLoading, setCleaningLoading] = useState(false);

    const hydrateInputs = useCallback((s: AppSettingsPayload) => {
      setSettings(s);
      setPlantNameInput(s.plantDisplayName || "");
      setTariffInput(String(s.tariffPerKwh));
      setCapInput(String(s.dcCapacityKwp));
      setAcCapInput(String(s.acInverterCapacityKw ?? s.dcCapacityKwp));
      setSysCostInput(String(s.systemCost ?? 185000));
      setSubsidyInput(String(s.govtSubsidyInr ?? 0));
      setBillingDayInput(s.billingCycleDay || 1);
    }, []);

    useEffect(() => {
      solarClient.readSwrCache<AppSettingsPayload>("settings").then((cached) => {
        if (cached && !settings) {
          hydrateInputs(cached);
        }
      });
      solarClient.getSettings().then((s) => {
        if (s) hydrateInputs(s);
      });
      Promise.all([
        secureVault.canUseBiometrics(),
        secureVault.isBiometricsEnabled(),
        getNotificationsPreference(),
      ]).then(([avail, enabled, notifPref]) => {
        setBiometricsAvailable(avail);
        setBiometricsEnabled(enabled);
        setAlertsEnabled(notifPref);
      });
    }, [dataVersion, hydrateInputs]);

    const handleToggleAlerts = useCallback(
      async (nextVal: boolean) => {
        if (nextVal) {
          const res = await requestAndRegisterNotifications();
          if (!res.granted) {
            setAlertsEnabled(false);
            Alert.alert(
              isHi ? "नोटिफिकेशन" : "Notifications",
              res.error || (isHi ? "अलर्ट के लिए अनुमति जरूरी है।" : "Permission is required for alerts.")
            );
            return;
          }
          setAlertsEnabled(true);
          triggerHaptic("success");
          await syncSolarAlertSchedules({
            enabled: true,
            needsWash: overview?.panelHygiene?.needsWash,
            cleanlinessScorePct: overview?.panelHygiene?.cleanlinessScorePct,
            heavyStartLabel: overview?.heavyLoadWindow?.startLabel,
          });
        } else {
          setAlertsEnabled(false);
          await disableSolarNotifications();
          triggerHaptic("light");
        }
      },
      [overview, isHi]
    );

    const handleToggleServerAlertFlag = useCallback(
      async (
        key: "alertOfflineDelay" | "alertMorningYield" | "alertVoltageSpike",
        nextVal: boolean
      ) => {
        if (!settings) return;
        const optimistic = { ...settings, [key]: nextVal };
        setSettings(optimistic);
        const updated = await solarClient.updateSettings({ [key]: nextVal });
        if (updated) {
          setSettings(updated);
          triggerHaptic("light");
        }
      },
      [settings]
    );

    const handleTestNotification = useCallback(async () => {
      const sent = await sendTestSolarNotification();
      if (!sent) {
        Alert.alert(
          isHi ? "नोटिफिकेशन बंद हैं" : "Notifications Off",
          isHi ? "पहले फोन सेटिंग से नोटिफिकेशन चालू करें।" : "Allow notifications in phone Settings first."
        );
      } else {
        triggerHaptic("success");
      }
    }, [isHi]);

    const handleShareCsv = useCallback(async () => {
      const [history, savings] = await Promise.all([
        solarClient.readSwrCache<HistoryPayload>(`history_${activeContext}_week_cur`),
        solarClient.readSwrCache<SavingsPayload>(`savings_${activeContext}`),
      ]);
      const ok = await shareSolarSummaryCsv({ overview, history, savings });
      if (!ok) {
        Alert.alert(
          isHi ? "शेयर नहीं खुला" : "Share Not Available",
          isHi ? "इस फोन पर फाइल शेयर नहीं हो सकी।" : "Could not open file share on this phone."
        );
      }
    }, [activeContext, overview, isHi]);

    const handleCheckUpdates = useCallback(async () => {
      setOtaMsg(null);
      const res = await checkAndApplyOTAUpdate(
        setOtaStatus,
        () => {
          return new Promise<boolean>((resolve) => {
            Alert.alert(
              isHi ? "अपडेट तैयार है" : "Update Ready",
              isHi
                ? "SolarTrack का नया अपडेट आ गया है। अभी रीस्टार्ट करें?"
                : "A new version of SolarTrack is ready. Restart now?",
              [
                { text: isHi ? "बाद में" : "Later", style: "cancel", onPress: () => resolve(false) },
                { text: isHi ? "रीस्टार्ट करें" : "Restart App", onPress: () => resolve(true) },
              ]
            );
          });
        },
        lang
      );
      setOtaMsg(res.message);
    }, [isHi, lang]);

    const handleToggleBiometrics = useCallback(
      async (val: boolean) => {
        if (val) {
          const ok = await secureVault.promptBiometricAuth(
            isHi
              ? "जल्दी लॉगिन के लिए फिंगरप्रिंट कन्फर्म करें"
              : "Confirm fingerprint or face lock for Quick Sign-In"
          );
          if (!ok) return;
        }
        await secureVault.setBiometricsEnabled(val);
        setBiometricsEnabled(val);
        triggerHaptic("light");
      },
      [isHi]
    );

    const handleTestConnections = useCallback(async () => {
      setTestingConn(true);
      setConnResult(null);
      const res = await solarClient.testConnections();
      setTestingConn(false);
      if (!res) {
        setConnResult(isHi ? "सर्वर से कनेक्शन नहीं हो पाया।" : "Could not reach SolarTrack server.");
        return;
      }
      const lines = res.results.map((r) => `${r.username}: ${r.message}`);
      setConnResult(lines.join(" · "));
    }, [isHi]);

    const handleUnlink = useCallback(
      (accountId: string, username: string) => {
        Alert.alert(
          isHi ? "ID हटाएं" : "Remove Account",
          isHi
            ? `क्या आप ${username} को अपनी लिस्ट से हटाना चाहते हैं?`
            : `Remove ${username} from your solar list?`,
          [
            { text: copy.common.cancel, style: "cancel" },
            {
              text: isHi ? "हटाएं" : "Remove",
              style: "destructive",
              onPress: async () => {
                const res = await solarClient.unlinkAccount(accountId);
                if (res.ok && res.user) {
                  triggerHaptic("success");
                  updateUserProfile(res.user);
                } else {
                  Alert.alert(
                    isHi ? "ध्यान दें" : "Notice",
                    res.error || (isHi ? "अकाउंट नहीं हट पाया।" : "Could not remove account.")
                  );
                }
              },
            },
          ]
        );
      },
      [updateUserProfile, isHi, copy.common.cancel]
    );

    const handleLookupLocation = useCallback(async () => {
      const q = locQuery.trim();
      if (!q) {
        Alert.alert(
          isHi ? "जगह का नाम लिखें" : "Enter Place Name",
          isHi ? "शहर, पिनकोड या GPS नंबर लिखें।" : "Enter a city name, pincode, or GPS coordinates."
        );
        return;
      }
      setLocBusy(true);
      setLocStatus(sc.locLookupBusy);
      const found = await solarClient.lookupLocation(q);
      if (!found) {
        setLocBusy(false);
        setLocStatus(isHi ? `"${q}" की जगह नहीं मिली।` : `Could not find "${q}".`);
        return;
      }
      const updated = await solarClient.updateSettings({ plantLocation: found });
      setLocBusy(false);
      if (updated) {
        hydrateInputs(updated);
        setLocQuery("");
        setLocStatus(
          isHi
            ? `जगह सेव हो गई: ${found.name} (${found.lat.toFixed(2)}°N, ${found.lon.toFixed(2)}°E)`
            : `Location saved: ${found.name} (${found.lat.toFixed(2)}°N, ${found.lon.toFixed(2)}°E)`
        );
        triggerHaptic("success");
        await invalidateAndSyncAll(true);
      } else {
        setLocStatus(isHi ? "जगह सेव नहीं हो सकी।" : "Could not save location right now.");
      }
    }, [locQuery, hydrateInputs, invalidateAndSyncAll, isHi, sc.locLookupBusy]);

    const handleSaveConfig = useCallback(async () => {
      const tariff = parseFloat(tariffInput);
      const cap = parseFloat(capInput);
      const acCap = parseFloat(acCapInput);
      const sysCost = parseFloat(sysCostInput);
      const subsidy = parseFloat(subsidyInput);

      if (!Number.isFinite(tariff) || tariff <= 0) {
        Alert.alert(
          isHi ? "सही रेट डालें" : "Check Electricity Rate",
          isHi ? "1 यूनिट का सही रेट ₹ में डालें (जैसे ₹7.35)।" : "Enter a valid rate in ₹ per unit (e.g. ₹7.35)."
        );
        return;
      }
      setSavingSettings(true);
      const partial: Partial<AppSettingsPayload> = {
        plantDisplayName: plantNameInput.trim() ? plantNameInput.trim().slice(0, 64) : null,
        tariffPerKwh: tariff,
        billingCycleDay: Math.max(1, Math.min(28, billingDayInput)),
        ...(Number.isFinite(cap) && cap > 0 ? { dcCapacityKwp: cap } : {}),
        ...(Number.isFinite(acCap) && acCap > 0 ? { acInverterCapacityKw: acCap } : {}),
        ...(Number.isFinite(sysCost) && sysCost >= 1000 ? { systemCost: Math.round(sysCost) } : {}),
        ...(Number.isFinite(subsidy) && subsidy >= 0 ? { govtSubsidyInr: Math.round(subsidy) } : {}),
      };

      const updated = await solarClient.updateSettings(partial);
      setSavingSettings(false);
      if (updated) {
        hydrateInputs(updated);
        triggerHaptic("success");
        await invalidateAndSyncAll(true);
        Alert.alert(sc.savedTitle, sc.savedMsg);
      } else {
        Alert.alert(
          copy.common.syncError,
          isHi ? "अभी सेटिंग सेव नहीं हो सकी।" : "Could not save settings right now."
        );
      }
    }, [
      plantNameInput,
      tariffInput,
      capInput,
      acCapInput,
      sysCostInput,
      subsidyInput,
      billingDayInput,
      hydrateInputs,
      invalidateAndSyncAll,
      isHi,
      sc.savedTitle,
      sc.savedMsg,
      copy.common.syncError,
    ]);

    const handleLogWash = useCallback(
      async (dateYmd?: string, note?: string) => {
        setCleaningLoading(true);
        const ok = await solarClient.cleanPanels(
          dateYmd,
          note || (isHi ? "पैनल धुलाई" : "Washed panels"),
          "add"
        );
        if (ok) {
          const freshSettings = await solarClient.getSettings();
          if (freshSettings) hydrateInputs(freshSettings);
          triggerHaptic("success");
          await invalidateAndSyncAll(false);
        } else {
          Alert.alert(
            isHi ? "ध्यान दें" : "Notice",
            isHi ? "धुलाई सेव नहीं हो सकी। दोबारा कोशिश करें।" : "Could not save wash entry. Try again."
          );
        }
        setCleaningLoading(false);
      },
      [hydrateInputs, invalidateAndSyncAll, isHi]
    );

    const handleDeleteWash = useCallback(
      (ymd: string) => {
        Alert.alert(
          isHi ? "धुलाई एंट्री हटाएं" : "Remove Wash Entry",
          isHi
            ? `${formatDateIN(ymd)} की धुलाई हटा दें? सफाई का स्कोर अपने-आप बदल जाएगा।`
            : `Delete wash entry from ${formatDateIN(ymd)}? Cleanliness score will recalculate.`,
          [
            { text: copy.common.cancel, style: "cancel" },
            {
              text: isHi ? "हटाएं" : "Delete",
              style: "destructive",
              onPress: async () => {
                setCleaningLoading(true);
                const ok = await solarClient.cleanPanels(ymd, undefined, "remove");
                if (ok) {
                  const freshSettings = await solarClient.getSettings();
                  if (freshSettings) hydrateInputs(freshSettings);
                  triggerHaptic("success");
                  await invalidateAndSyncAll(false);
                } else {
                  Alert.alert(
                    isHi ? "ध्यान दें" : "Notice",
                    isHi ? "धुलाई एंट्री नहीं हट सकी।" : "Could not remove wash entry."
                  );
                }
                setCleaningLoading(false);
              },
            },
          ]
        );
      },
      [hydrateInputs, invalidateAndSyncAll, isHi, copy.common.cancel]
    );

    const handleSoftSignOut = useCallback(() => {
      Alert.alert(
        isHi ? "साइन आउट करें" : "Sign Out",
        isHi
          ? "सेशन बंद करें? आपकी सेव की गई ID जल्दी लॉगिन के लिए रहेगी।"
          : "Close this session? Your saved IDs stay ready for One-Click Sign-In.",
        [
          { text: copy.common.cancel, style: "cancel" },
          { text: isHi ? "साइन आउट" : "Sign Out", onPress: () => onLogout(false) },
        ]
      );
    }, [onLogout, isHi, copy.common.cancel]);

    const handleForgetSignOut = useCallback(() => {
      Alert.alert(
        isHi ? "साइन आउट और डेटा साफ" : "Sign Out & Clear Phone",
        isHi
          ? "इससे इस फोन से सेव लॉगिन और पुराना डेटा हट जाएगा।"
          : "This removes saved One-Click login details and local saved data from this phone.",
        [
          { text: copy.common.cancel, style: "cancel" },
          {
            text: isHi ? "डेटा हटाएं" : "Clear & Sign Out",
            style: "destructive",
            onPress: () => onLogout(true),
          },
        ]
      );
    }, [onLogout, isHi, copy.common.cancel]);

    const accounts = user.accounts || [];
    const washEvents = useMemo(
      () => [...(settings?.cleaningEvents || [])].sort((a, b) => b.ymd.localeCompare(a.ymd)),
      [settings?.cleaningEvents]
    );
    const todayIst = useMemo(() => getTodayIstParts().ymd, []);
    const yesterdayIst = useMemo(() => shiftYmdStr(todayIst, -1), [todayIst]);

    return (
      <AtmosphericBackground mode={atmosphereMode}>
        <ScrollView
          style={styles.container}
          contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top + 8, 22) }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.headerRow}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={[styles.title, { color: palette.textPrimary }]}>{sc.title}</Text>
              <Text style={[styles.subtitle, { color: palette.textMuted }]} numberOfLines={1}>
                {sc.subtitlePrefix} @{user.username}
              </Text>
            </View>
            <LanguageSwitchPill compact />
          </View>

          {/* Linked Accounts & Multi-ID Combining */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                {sc.linkedCap} ({accounts.length || 1})
              </Text>
              <TouchableOpacity onPress={handleTestConnections} disabled={testingConn}>
                <Text style={[styles.actionLink, { color: palette.accentColor }]}>
                  {testingConn ? sc.testing : sc.testConn}
                </Text>
              </TouchableOpacity>
            </View>

            {accounts.length > 0 ? (
              accounts.map((acc) => (
                <View
                  key={acc.id}
                  style={[styles.accountRow, { borderBottomColor: palette.hairline }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.accUser, { color: palette.textPrimary }]}>
                      @{acc.username}
                    </Text>
                    <Text style={[styles.accPlants, TABULAR_NUMS, { color: palette.textMuted }]}>
                      {acc.plants.map((p) => `${p.plantName} (${p.capacityKwp} kWp)`).join(" · ")}
                    </Text>
                  </View>
                  {accounts.length > 1 && (
                    <TouchableOpacity onPress={() => handleUnlink(acc.id, acc.username)}>
                      <Text style={styles.unlinkText}>{sc.unlink}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))
            ) : (
              <Text style={[styles.accUser, { color: palette.textPrimary, marginBottom: 8 }]}>
                @{user.username} · {user.plantName}
              </Text>
            )}

            {connResult ? (
              <Text style={[styles.connResultText, { color: palette.positiveColor }]}>
                {connResult}
              </Text>
            ) : null}

            <SpringPressable
              onPress={onOpenLinkAccount}
              haptic="medium"
              style={styles.addAccountWrap}
            >
              <LinearGradient
                colors={palette.accentGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.addAccountBtn}
              >
                <Text style={styles.addAccountText}>{sc.linkAnother}</Text>
              </LinearGradient>
            </SpringPressable>
          </View>

          {/* Sign-In Security */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>{sc.signInSecCap}</Text>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>
                  {sc.bioTitle}
                </Text>
                <Text style={[styles.subCaption, { color: palette.textMuted }]}>
                  {biometricsAvailable ? sc.bioSubAvail : sc.bioSubNone}
                </Text>
              </View>
              <AppleSwitch
                value={biometricsEnabled}
                onValueChange={handleToggleBiometrics}
                disabled={!biometricsAvailable}
                activeTrackColor={palette.accentColor}
              />
            </View>
          </View>

          {/* Rooftop Location Lookup */}
          <ShimmerHost isDark={false}>
            <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>{sc.locCap}</Text>
              {!settings ? (
                <SkeletonBox width="100%" height={44} borderRadius={12} />
              ) : (
                <>
                  <View style={styles.locCurrentRow}>
                    <MapPin size={15} color={palette.positiveColor} style={{ marginRight: 6 }} />
                    <Text style={[styles.locCurrentName, { color: palette.textPrimary }]}>
                      {settings.plantLocation?.name || "Solar Site"}
                    </Text>
                    <Text style={[styles.locCoords, TABULAR_NUMS, { color: palette.textMuted }]}>
                      ({Number(settings.plantLocation?.lat || 0).toFixed(3)}°N,{" "}
                      {Number(settings.plantLocation?.lon || 0).toFixed(3)}°E)
                    </Text>
                  </View>

                  <View style={styles.locSearchRow}>
                    <View
                      style={[
                        styles.locInputWrap,
                        {
                          borderColor: palette.hairline,
                          backgroundColor: palette.surfaceSubtle,
                        },
                      ]}
                    >
                      <Search size={15} color={palette.textMuted} style={{ marginRight: 7 }} />
                      <TextInput
                        style={[styles.locInput, { color: palette.textPrimary }]}
                        placeholder={sc.locPh}
                        placeholderTextColor="#9CA3AF"
                        value={locQuery}
                        onChangeText={setLocQuery}
                        returnKeyType="search"
                        onSubmitEditing={handleLookupLocation}
                      />
                    </View>
                    <SpringPressable
                      onPress={handleLookupLocation}
                      disabled={locBusy}
                      style={[styles.locLookupBtn, { backgroundColor: palette.accentColor }]}
                    >
                      <Text style={styles.locLookupBtnText}>
                        {locBusy ? "..." : sc.setSite}
                      </Text>
                    </SpringPressable>
                  </View>
                  {locStatus ? (
                    <Text style={[styles.subCaption, { color: palette.positiveColor, marginTop: 6 }]}>
                      {locStatus}
                    </Text>
                  ) : null}
                </>
              )}
            </View>

            {/* System Size, Bill Rate & Cost */}
            <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                {sc.plantFinCap}
              </Text>

              {!settings ? (
                <View style={styles.inputRow}>
                  <SkeletonBox width="48%" height={44} borderRadius={12} />
                  <SkeletonBox width="48%" height={44} borderRadius={12} />
                </View>
              ) : (
                <View style={{ gap: 12 }}>
                  <View>
                    <Text style={[styles.inputLabel, { color: palette.textMuted }]}>
                      {sc.plantNameLabel}
                    </Text>
                    <TextInput
                      style={[
                        styles.input,
                        {
                          color: palette.textPrimary,
                          borderColor: palette.hairline,
                          backgroundColor: palette.surfaceSubtle,
                        },
                      ]}
                      placeholder={sc.plantNamePh}
                      placeholderTextColor="#9CA3AF"
                      value={plantNameInput}
                      onChangeText={setPlantNameInput}
                    />
                  </View>

                  <View style={styles.inputRow}>
                    <View style={styles.inputCol}>
                      <Text style={[styles.inputLabel, { color: palette.textMuted }]} numberOfLines={1}>
                        {sc.dcPanelsLabel}
                      </Text>
                      <TextInput
                        style={[
                          styles.input,
                          TABULAR_NUMS,
                          {
                            color: palette.textPrimary,
                            borderColor: palette.hairline,
                            backgroundColor: palette.surfaceSubtle,
                          },
                        ]}
                        keyboardType="decimal-pad"
                        value={capInput}
                        onChangeText={setCapInput}
                      />
                    </View>
                    <View style={styles.inputCol}>
                      <Text style={[styles.inputLabel, { color: palette.textMuted }]} numberOfLines={1}>
                        {sc.acInvLabel}
                      </Text>
                      <TextInput
                        style={[
                          styles.input,
                          TABULAR_NUMS,
                          {
                            color: palette.textPrimary,
                            borderColor: palette.hairline,
                            backgroundColor: palette.surfaceSubtle,
                          },
                        ]}
                        keyboardType="decimal-pad"
                        value={acCapInput}
                        onChangeText={setAcCapInput}
                      />
                    </View>
                  </View>

                  <View style={styles.inputRow}>
                    <View style={styles.inputCol}>
                      <Text style={[styles.inputLabel, { color: palette.textMuted }]} numberOfLines={1}>
                        {sc.tariffLabel}
                      </Text>
                      <TextInput
                        style={[
                          styles.input,
                          TABULAR_NUMS,
                          {
                            color: palette.textPrimary,
                            borderColor: palette.hairline,
                            backgroundColor: palette.surfaceSubtle,
                          },
                        ]}
                        keyboardType="decimal-pad"
                        value={tariffInput}
                        onChangeText={setTariffInput}
                      />
                    </View>
                    <View style={styles.inputCol}>
                      <Text style={[styles.inputLabel, { color: palette.textMuted }]} numberOfLines={1}>
                        {sc.billDayLabel}
                      </Text>
                      <View
                        style={[
                          styles.stepperBox,
                          {
                            borderColor: palette.hairline,
                            backgroundColor: palette.surfaceSubtle,
                          },
                        ]}
                      >
                        <SpringPressable
                          onPress={() => setBillingDayInput((d) => Math.max(1, d - 1))}
                          style={styles.stepMiniBtn}
                        >
                          <Text style={[styles.stepMiniChar, { color: palette.textPrimary }]}>−</Text>
                        </SpringPressable>
                        <Text style={[styles.stepMiniVal, TABULAR_NUMS, { color: palette.textPrimary }]}>
                          {billingDayInput}
                        </Text>
                        <SpringPressable
                          onPress={() => setBillingDayInput((d) => Math.min(28, d + 1))}
                          style={styles.stepMiniBtn}
                        >
                          <Text style={[styles.stepMiniChar, { color: palette.textPrimary }]}>+</Text>
                        </SpringPressable>
                      </View>
                    </View>
                  </View>

                  <View style={styles.inputRow}>
                    <View style={styles.inputCol}>
                      <Text style={[styles.inputLabel, { color: palette.textMuted }]} numberOfLines={1}>
                        {sc.sysCostLabel}
                      </Text>
                      <TextInput
                        style={[
                          styles.input,
                          TABULAR_NUMS,
                          {
                            color: palette.textPrimary,
                            borderColor: palette.hairline,
                            backgroundColor: palette.surfaceSubtle,
                          },
                        ]}
                        keyboardType="number-pad"
                        value={sysCostInput}
                        onChangeText={setSysCostInput}
                      />
                    </View>
                    <View style={styles.inputCol}>
                      <Text style={[styles.inputLabel, { color: palette.textMuted }]} numberOfLines={1}>
                        {sc.subsidyLabel}
                      </Text>
                      <TextInput
                        style={[
                          styles.input,
                          TABULAR_NUMS,
                          {
                            color: palette.textPrimary,
                            borderColor: palette.hairline,
                            backgroundColor: palette.surfaceSubtle,
                          },
                        ]}
                        keyboardType="number-pad"
                        value={subsidyInput}
                        onChangeText={setSubsidyInput}
                      />
                    </View>
                  </View>
                </View>
              )}

              <SpringPressable
                onPress={handleSaveConfig}
                disabled={savingSettings}
                style={[styles.savePrimaryBtn, { backgroundColor: palette.accentColor }]}
              >
                <Text style={styles.savePrimaryText}>
                  {savingSettings ? sc.savingBtn : sc.saveSyncBtn}
                </Text>
              </SpringPressable>
            </View>

            {/* Panel Wash History */}
            <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>{sc.washCap}</Text>
                  <Text style={[styles.subCaption, TABULAR_NUMS, { color: palette.textMuted }]}>
                    {settings?.lastCleanedDate
                      ? `${sc.washLatest}: ${formatDateIN(settings.lastCleanedDate)}`
                      : sc.washEmpty}
                  </Text>
                </View>
                <View style={styles.washQuickRow}>
                  <SpringPressable
                    onPress={() => handleLogWash(yesterdayIst, "Washed panels yesterday")}
                    disabled={cleaningLoading}
                    style={[styles.washChipBtn, { borderColor: palette.hairline, backgroundColor: palette.glassBg }]}
                  >
                    <Text style={[styles.washChipText, { color: palette.textPrimary }]}>{sc.yesterdayBtn}</Text>
                  </SpringPressable>
                  <SpringPressable
                    onPress={() => handleLogWash(todayIst, "Washed panels today")}
                    disabled={cleaningLoading}
                    style={[styles.washChipBtn, { borderColor: palette.accentColor, backgroundColor: palette.accentColor }]}
                  >
                    <Text style={[styles.washChipText, { color: "#FFFFFF" }]}>
                      {cleaningLoading ? "..." : sc.todayBtn}
                    </Text>
                  </SpringPressable>
                </View>
              </View>

              {washEvents.length > 0 ? (
                <View style={styles.washList}>
                  {washEvents.slice(0, 6).map((ev) => (
                    <View
                      key={ev.ymd}
                      style={[styles.washEventRow, { borderTopColor: palette.hairline }]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.washDateText, TABULAR_NUMS, { color: palette.textPrimary }]}>
                          {formatDateIN(ev.ymd)}
                        </Text>
                        <Text style={[styles.washNoteText, { color: palette.textMuted }]} numberOfLines={1}>
                          {ev.note ? localizeCleanLabel(ev.note, lang) : sc.washDefaultNote}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => handleDeleteWash(ev.ymd)}
                        disabled={cleaningLoading}
                        hitSlop={10}
                        style={styles.deleteWashBtn}
                      >
                        <Trash2 size={15} color={palette.dangerColor} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </ShimmerHost>

          {/* Alerts & Reminders */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>{sc.alertsCap}</Text>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>
                  {sc.pushTitle}
                </Text>
                <Text style={[styles.subCaption, { color: palette.textMuted }]}>
                  {sc.pushSub}
                </Text>
              </View>
              <AppleSwitch
                value={alertsEnabled}
                onValueChange={handleToggleAlerts}
                activeTrackColor={palette.accentColor}
              />
            </View>

            {settings && (
              <View style={styles.serverFlagsList}>
                <View style={styles.flagRow}>
                  <Text style={[styles.flagLabel, { color: palette.textSecondary }]}>
                    {sc.flagOffline}
                  </Text>
                  <AppleSwitch
                    value={settings.alertOfflineDelay}
                    onValueChange={(v) => handleToggleServerAlertFlag("alertOfflineDelay", v)}
                    activeTrackColor={palette.accentColor}
                  />
                </View>
                <View style={styles.flagRow}>
                  <Text style={[styles.flagLabel, { color: palette.textSecondary }]}>
                    {sc.flagMorning}
                  </Text>
                  <AppleSwitch
                    value={settings.alertMorningYield}
                    onValueChange={(v) => handleToggleServerAlertFlag("alertMorningYield", v)}
                    activeTrackColor={palette.accentColor}
                  />
                </View>
                <View style={styles.flagRow}>
                  <Text style={[styles.flagLabel, { color: palette.textSecondary }]}>
                    {sc.flagVoltage}
                  </Text>
                  <AppleSwitch
                    value={settings.alertVoltageSpike}
                    onValueChange={(v) => handleToggleServerAlertFlag("alertVoltageSpike", v)}
                    activeTrackColor={palette.accentColor}
                  />
                </View>
              </View>
            )}

            {alertsEnabled && (
              <TouchableOpacity onPress={handleTestNotification} style={styles.saveBtn}>
                <Text style={[styles.actionLink, { color: palette.accentColor }]}>
                  {sc.testNotif}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Sky Theme Preview */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
              {sc.skyStageCap} ({SKY_LABELS_BY_LANG[lang][atmosphereMode].label})
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.skyStrip}
            >
              <SpringPressable
                onPress={() => setAtmosphereOverride(null)}
                style={[
                  styles.skyChip,
                  {
                    backgroundColor:
                      atmosphereOverride === null ? palette.accentColor : palette.glassBg,
                    borderColor:
                      atmosphereOverride === null ? palette.accentColor : palette.hairline,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.skyChipText,
                    { color: atmosphereOverride === null ? "#FFFFFF" : palette.textPrimary },
                  ]}
                >
                  {sc.liveAuto}
                </Text>
              </SpringPressable>

              {SKY_SCENE_KEYS.map((key) => {
                const selected = atmosphereOverride === key;
                return (
                  <SpringPressable
                    key={key}
                    onPress={() => setAtmosphereOverride(key)}
                    style={[
                      styles.skyChip,
                      {
                        backgroundColor: selected ? palette.accentColor : palette.glassBg,
                        borderColor: selected ? palette.accentColor : palette.hairline,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.skyChipText,
                        { color: selected ? "#FFFFFF" : palette.textPrimary },
                      ]}
                    >
                      {SKY_LABELS_BY_LANG[lang][key].label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </ScrollView>
            <Text style={[styles.subCaption, { color: palette.textMuted, marginTop: 8 }]}>
              {sc.skyStageSub}
            </Text>
          </View>

          {/* App Updates & Reports */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={[styles.rowTitle, { color: palette.textPrimary }]}>
                  {sc.updatesCap}
                </Text>
                <Text style={[styles.subCaption, TABULAR_NUMS, { color: palette.textMuted }]}>
                  v{otaInfo.appVersion} ({otaInfo.nativeBuildVersion}) · {otaInfo.channel || "dev"}
                  {otaInfo.updateId ? ` · #${otaInfo.updateId.slice(0, 6)}` : ""}
                </Text>
              </View>
              <TouchableOpacity
                onPress={handleCheckUpdates}
                disabled={otaStatus === "checking" || otaStatus === "downloading"}
              >
                <Text style={[styles.actionLink, { color: palette.accentColor }]}>
                  {otaStatus === "checking"
                    ? "..."
                    : otaStatus === "downloading"
                    ? "..."
                    : otaStatus === "ready"
                    ? "OK"
                    : sc.checkUpdates}
                </Text>
              </TouchableOpacity>
            </View>
            {otaMsg ? (
              <Text style={[styles.subCaption, { color: palette.positiveColor, marginTop: 6 }]}>
                {otaMsg}
              </Text>
            ) : null}
            <TouchableOpacity onPress={handleShareCsv} style={styles.saveBtn}>
              <Text style={[styles.actionLink, { color: palette.accentColor }]}>
                {sc.exportCsv}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Sign Out Actions */}
          <View style={styles.logoutSection}>
            <SpringPressable
              onPress={handleSoftSignOut}
              style={[
                styles.softLogoutBtn,
                {
                  backgroundColor: palette.glassBg,
                  borderColor: palette.glassBorderTop,
                },
              ]}
            >
              <Text style={[styles.softLogoutText, { color: palette.textPrimary }]}>
                {sc.signOutKeep}
              </Text>
            </SpringPressable>

            <SpringPressable onPress={handleForgetSignOut} style={styles.forgetBtn}>
              <Text style={[styles.forgetText, { color: palette.dangerColor }]}>
                {sc.forgetDevice}
              </Text>
            </SpringPressable>
          </View>
        </ScrollView>
      </AtmosphericBackground>
    );
  }
);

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
  sectionBlock: { paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  eyebrow: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.6, marginBottom: 10 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  rowTitle: { fontSize: 15, fontWeight: "700" },
  subCaption: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  actionLink: { fontSize: 13, fontWeight: "700" },
  accountRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  accUser: { fontSize: 14, fontWeight: "700" },
  accPlants: { fontSize: 12, marginTop: 2 },
  unlinkText: { fontSize: 12.5, fontWeight: "600", color: "#DC2626", marginLeft: 10 },
  connResultText: { fontSize: 12, fontWeight: "600", marginTop: 10 },
  addAccountWrap: { marginTop: 14, borderRadius: 14, overflow: "hidden" },
  addAccountBtn: {
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  addAccountText: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "700" },
  locCurrentRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    marginBottom: 10,
    gap: 4,
  },
  locCurrentName: { fontSize: 14, fontWeight: "700" },
  locCoords: { fontSize: 11.5, fontWeight: "500" },
  locSearchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  locInputWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 12,
    height: 44,
    paddingHorizontal: 11,
  },
  locInput: { flex: 1, fontSize: 13.5, fontWeight: "600" },
  locLookupBtn: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  locLookupBtnText: { color: "#FFFFFF", fontSize: 12.5, fontWeight: "700" },
  inputRow: { flexDirection: "row", gap: 12 },
  inputCol: { flex: 1 },
  inputLabel: { fontSize: 11.5, fontWeight: "600", marginBottom: 5 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    height: 44,
    paddingHorizontal: 12,
    fontSize: 15,
    fontWeight: "700",
  },
  stepperBox: {
    borderWidth: 1,
    borderRadius: 12,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
  },
  stepMiniBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  stepMiniChar: { fontSize: 18, fontWeight: "600" },
  stepMiniVal: { fontSize: 13.5, fontWeight: "700" },
  savePrimaryBtn: {
    marginTop: 14,
    height: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  savePrimaryText: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "700" },
  washQuickRow: { flexDirection: "row", gap: 6 },
  washChipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  washChipText: { fontSize: 11.5, fontWeight: "700" },
  washList: { marginTop: 12 },
  washEventRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  washDateText: { fontSize: 13.5, fontWeight: "700" },
  washNoteText: { fontSize: 11.5, marginTop: 1 },
  deleteWashBtn: { padding: 6 },
  serverFlagsList: { marginTop: 14, gap: 12 },
  flagRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  flagLabel: { fontSize: 13, fontWeight: "600", flex: 1, marginRight: 10 },
  saveBtn: { marginTop: 12, alignSelf: "flex-start" },
  skyStrip: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
  },
  skyChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 99,
    borderWidth: 1,
  },
  skyChipText: {
    fontSize: 12,
    fontWeight: "600",
  },
  logoutSection: { paddingTop: 24, gap: 12 },
  softLogoutBtn: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  softLogoutText: { fontSize: 14, fontWeight: "700" },
  forgetBtn: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  forgetText: { fontSize: 13.5, fontWeight: "600", color: "#DC2626" },
});
