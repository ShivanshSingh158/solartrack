import React, { useState, useEffect, useCallback, useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, Alert, TextInput } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Check, Lock, MapPin, Pencil, Search, Trash2, X } from "lucide-react-native";
import {
  solarClient,
  AlertHistoryEntry,
  AppSettingsPayload,
  HistoryPayload,
  SavingsPayload,
} from "../api/solarClient";
import { secureVault, triggerHaptic } from "../api/secureVault";
import { useSolarApp } from "../context/SolarAppContext";
import { useIsTabActive } from "../context/TabActiveContext";
import { OtaManualStatus, checkAndApplyOTAUpdate, getOTAUpdateInfo } from "../services/otaUpdateService";
import {
  disableSolarNotifications,
  getNotificationsPreference,
  requestAndRegisterNotifications,
  sendTestSolarNotification,
  syncPushDeviceWithServer,
} from "../services/solarNotifications";
import { shareSolarSummaryCsv } from "../services/solarShareService";
import { useAppLanguage } from "../context/LanguageContext";
import {
  AppleSwitch,
  configureNextEase,
  SpringPressable,
} from "../components/AppleMotion";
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

type EditableSectionKey = "location" | "plant" | "savings" | "wash" | null;

interface SettingsScreenProps {
  onOpenLinkAccount: () => void;
}

interface SectionLockBarProps {
  title: string;
  isEditing: boolean;
  justSaved: boolean;
  editLabel: string;
  cancelLabel: string;
  savedLabel: string;
  accentColor: string;
  onEdit: () => void;
  onCancel: () => void;
}

const SectionLockBar: React.FC<SectionLockBarProps> = ({
  title,
  isEditing,
  justSaved,
  editLabel,
  cancelLabel,
  savedLabel,
  accentColor,
  onEdit,
  onCancel,
}) => (
  <View style={styles.sectionHeaderRow}>
    <View style={styles.sectionHeaderLeft}>
      <Text style={styles.eyebrow} numberOfLines={1}>
        {title}
      </Text>
      {justSaved && !isEditing ? (
        <View style={styles.savedChip}>
          <Check size={11} color="#059669" />
          <Text style={styles.savedChipText}>{savedLabel}</Text>
        </View>
      ) : null}
    </View>
    <SpringPressable
      onPress={isEditing ? onCancel : onEdit}
      style={[styles.lockActionPill, isEditing && styles.lockActionPillCancel]}
    >
      {isEditing ? (
        <>
          <X size={12} color="#64748B" />
          <Text style={styles.lockCancelText}>{cancelLabel}</Text>
        </>
      ) : (
        <>
          <Lock size={11} color={accentColor} />
          <Pencil size={11} color={accentColor} />
          <Text style={[styles.editActionText, { color: accentColor }]}>{editLabel}</Text>
        </>
      )}
    </SpringPressable>
  </View>
);

export const SettingsScreen: React.FC<SettingsScreenProps> = React.memo(({ onOpenLinkAccount }) => {
  const {
    user,
    activeContext,
    overview,
    atmosphereMode,
    atmosphereOverride,
    dataVersion,
    isForeground,
    setAtmosphereOverride,
    updateUserProfile,
    invalidateAndSyncAll,
    onLogout,
    registerBackInterceptor,
  } = useSolarApp();
  const { lang, copy } = useAppLanguage();
  const isTabActive = useIsTabActive();
  const isHi = lang === "hi";
  const sc = copy.settings;
  const palette = useMemo(() => getAtmospherePalette(atmosphereMode), [atmosphereMode]);
  const insets = useSafeAreaInsets();

  const [settings, setSettings] = useState<AppSettingsPayload | null>(() =>
    solarClient.readMemCache<AppSettingsPayload>("settings")
  );
  const [editingSection, setEditingSection] = useState<EditableSectionKey>(null);
  const [savingSection, setSavingSection] = useState<EditableSectionKey>(null);
  const [savedSection, setSavedSection] = useState<EditableSectionKey>(null);

  // Draft form state (always hydrated fresh from latest saved `settings` when unlocking Edit)
  const [locQuery, setLocQuery] = useState("");
  const [locStatus, setLocStatus] = useState<string | null>(null);
  const [plantNameDraft, setPlantNameDraft] = useState("");
  const [dcCapDraft, setDcCapDraft] = useState("");
  const [acCapDraft, setAcCapDraft] = useState("");
  const [tiltDraft, setTiltDraft] = useState("");
  const [azimuthDraft, setAzimuthDraft] = useState("");
  const [mountingDraft, setMountingDraft] = useState<"open_rack" | "flush_rcc">("open_rack");

  const [tariffDraft, setTariffDraft] = useState("");
  const [billingDayDraft, setBillingDayDraft] = useState(1);
  const [sysCostDraft, setSysCostDraft] = useState("");
  const [subsidyDraft, setSubsidyDraft] = useState("");
  const [washCostDraft, setWashCostDraft] = useState("");
  const [escalationDraft, setEscalationDraft] = useState("");
  const [co2FactorDraft, setCo2FactorDraft] = useState("");

  const [washTriggerDraft, setWashTriggerDraft] = useState(7);
  const [offlineDelayDraft, setOfflineDelayDraft] = useState(30);

  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [alertHistory, setAlertHistory] = useState<AlertHistoryEntry[]>([]);
  const [serverDevicesCount, setServerDevicesCount] = useState(0);
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [otaStatus, setOtaStatus] = useState<OtaManualStatus>("idle");
  const [otaMsg, setOtaMsg] = useState<string | null>(null);
  const otaInfo = useMemo(() => getOTAUpdateInfo(), []);
  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<string | null>(null);
  const [cleaningLoading, setCleaningLoading] = useState(false);

  const syncDraftsFromSettings = useCallback((s: AppSettingsPayload) => {
    setPlantNameDraft(s.plantDisplayName || "");
    setDcCapDraft(String(s.dcCapacityKwp));
    setAcCapDraft(String(s.acInverterCapacityKw ?? s.dcCapacityKwp));
    setTiltDraft(String(s.arrayTiltDeg ?? 26.5));
    setAzimuthDraft(String(s.arrayAzimuthDeg ?? 0));
    setMountingDraft(s.mountingType === "flush_rcc" ? "flush_rcc" : "open_rack");

    setTariffDraft(String(s.tariffPerKwh));
    setBillingDayDraft(s.billingCycleDay || 1);
    setSysCostDraft(String(s.systemCost ?? 185000));
    setSubsidyDraft(String(s.govtSubsidyInr ?? 0));
    setWashCostDraft(String(s.panelWashCostInr ?? 0));
    setEscalationDraft(String(s.tariffEscalationPct ?? 0));
    setCo2FactorDraft(String(s.co2KgPerKwh ?? 0.85));

    setWashTriggerDraft(Number(s.washRecommendPct ?? 7));
    setOfflineDelayDraft(Number(s.offlineDelayMinutes ?? 30));
  }, []);

  useEffect(() => {
    solarClient.readSwrCache<AppSettingsPayload>("settings").then((cached) => {
      if (cached) {
        setSettings((prev) => prev || cached);
      }
    });
    solarClient.getSettings().then((s) => {
      if (s) setSettings(s);
    });
    Promise.all([
      secureVault.canUseBiometrics(),
      secureVault.isBiometricsEnabled(),
      getNotificationsPreference(),
      solarClient.getNotificationHistory(8),
    ]).then(([avail, enabled, notifPref, histRes]) => {
      setBiometricsAvailable(avail);
      setBiometricsEnabled(enabled);
      setAlertsEnabled(notifPref);
      if (histRes) {
        setAlertHistory(histRes.history);
        setServerDevicesCount(histRes.activeDevicesCount);
      }
    });
  }, [dataVersion, isTabActive]);

  const markSectionSaved = useCallback((sec: EditableSectionKey) => {
    configureNextEase("snappy");
    setSavedSection(sec);
    setTimeout(() => {
      configureNextEase("ease");
      setSavedSection((curr) => (curr === sec ? null : curr));
    }, 3500);
  }, []);

  const beginEditSection = useCallback(
    (sec: Exclude<EditableSectionKey, null>) => {
      if (!settings) return;
      triggerHaptic("light");
      syncDraftsFromSettings(settings);
      setLocQuery("");
      setLocStatus(null);
      configureNextEase("spring");
      setEditingSection(sec);
    },
    [settings, syncDraftsFromSettings]
  );

  const cancelEditSection = useCallback(() => {
    triggerHaptic("light");
    if (settings) syncDraftsFromSettings(settings);
    setLocStatus(null);
    configureNextEase("spring");
    setEditingSection(null);
  }, [settings, syncDraftsFromSettings]);

  useEffect(() => {
    if (!isTabActive || editingSection === null) return;
    return registerBackInterceptor(() => {
      cancelEditSection();
      return true;
    });
  }, [isTabActive, editingSection, registerBackInterceptor, cancelEditSection]);

  const commitPartialSettings = useCallback(
    async (sec: Exclude<EditableSectionKey, null>, partial: Partial<AppSettingsPayload>) => {
      setSavingSection(sec);
      const updated = await solarClient.updateSettings(partial);
      setSavingSection(null);
      if (updated) {
        configureNextEase("spring");
        setSettings(updated);
        syncDraftsFromSettings(updated);
        setEditingSection(null);
        triggerHaptic("success");
        markSectionSaved(sec);
        invalidateAndSyncAll(true).catch(() => {});
        return updated;
      }
      Alert.alert(
        copy.common.syncError,
        isHi ? "अभी सेटिंग सेव नहीं हो सकी।" : "Could not save settings right now."
      );
      return null;
    },
    [syncDraftsFromSettings, markSectionSaved, invalidateAndSyncAll, copy.common.syncError, isHi]
  );

  const handleLookupAndSaveLocation = useCallback(async () => {
    const q = locQuery.trim();
    if (!q) {
      Alert.alert(
        isHi ? "जगह का नाम लिखें" : "Enter Place Name",
        isHi ? "शहर, पिनकोड या GPS नंबर लिखें।" : "Enter a city name, pincode, or GPS coordinates."
      );
      return;
    }
    setSavingSection("location");
    setLocStatus(sc.locLookupBusy);
    const found = await solarClient.lookupLocation(q);
    if (!found) {
      setSavingSection(null);
      setLocStatus(isHi ? `"${q}" की जगह नहीं मिली।` : `Could not find "${q}".`);
      return;
    }
    const updated = await commitPartialSettings("location", { plantLocation: found });
    if (updated) {
      setLocQuery("");
      setLocStatus(null);
    }
  }, [locQuery, isHi, sc.locLookupBusy, commitPartialSettings]);

  const handleSavePlantSpecs = useCallback(async () => {
    const dcCap = parseFloat(dcCapDraft);
    const acCap = parseFloat(acCapDraft);
    const tilt = parseFloat(tiltDraft);
    const az = parseFloat(azimuthDraft);

    if (!Number.isFinite(dcCap) || dcCap <= 0) {
      Alert.alert(
        isHi ? "सही क्षमता डालें" : "Check Panel Size",
        isHi ? "पैनल की सही क्षमता (kWp) लिखें।" : "Enter a valid DC panel size in kWp."
      );
      return;
    }

    const partial: Partial<AppSettingsPayload> = {
      plantDisplayName: plantNameDraft.trim() ? plantNameDraft.trim().slice(0, 64) : null,
      dcCapacityKwp: parseFloat(Math.min(1000, Math.max(0.1, dcCap)).toFixed(2)),
      ...(Number.isFinite(acCap) && acCap > 0
        ? { acInverterCapacityKw: parseFloat(Math.min(1000, Math.max(0.1, acCap)).toFixed(2)) }
        : {}),
      ...(Number.isFinite(tilt)
        ? { arrayTiltDeg: parseFloat(Math.min(60, Math.max(0, tilt)).toFixed(1)) }
        : {}),
      ...(Number.isFinite(az)
        ? { arrayAzimuthDeg: Math.round(Math.min(180, Math.max(-180, az))) }
        : {}),
      mountingType: mountingDraft,
    };

    await commitPartialSettings("plant", partial);
  }, [plantNameDraft, dcCapDraft, acCapDraft, tiltDraft, azimuthDraft, mountingDraft, isHi, commitPartialSettings]);

  const handleSaveSavingsOptions = useCallback(async () => {
    const tariff = parseFloat(tariffDraft);
    const sysCost = parseFloat(sysCostDraft);
    const subsidy = parseFloat(subsidyDraft);
    const washCost = parseFloat(washCostDraft);
    const escalation = parseFloat(escalationDraft);
    const co2Factor = parseFloat(co2FactorDraft);

    if (!Number.isFinite(tariff) || tariff < 0.5) {
      Alert.alert(
        isHi ? "सही रेट डालें" : "Check Electricity Rate",
        isHi ? "1 यूनिट का सही रेट ₹ में डालें (जैसे ₹7.35)।" : "Enter a valid rate in ₹ per unit (e.g. ₹7.35)."
      );
      return;
    }

    const partial: Partial<AppSettingsPayload> = {
      tariffPerKwh: parseFloat(Math.min(40, Math.max(0.5, tariff)).toFixed(2)),
      billingCycleDay: Math.max(1, Math.min(28, billingDayDraft)),
      ...(Number.isFinite(sysCost) && sysCost >= 1000
        ? { systemCost: Math.round(Math.min(100000000, sysCost)) }
        : {}),
      ...(Number.isFinite(subsidy) && subsidy >= 0
        ? { govtSubsidyInr: Math.round(Math.min(50000000, subsidy)) }
        : {}),
      ...(Number.isFinite(washCost) && washCost >= 0
        ? { panelWashCostInr: Math.round(Math.min(50000, washCost)) }
        : {}),
      ...(Number.isFinite(escalation) && escalation >= 0
        ? { tariffEscalationPct: parseFloat(Math.min(20, escalation).toFixed(1)) }
        : {}),
      ...(Number.isFinite(co2Factor) && co2Factor >= 0.2
        ? { co2KgPerKwh: parseFloat(Math.min(1.5, co2Factor).toFixed(2)) }
        : {}),
    };

    await commitPartialSettings("savings", partial);
  }, [
    tariffDraft,
    billingDayDraft,
    sysCostDraft,
    subsidyDraft,
    washCostDraft,
    escalationDraft,
    co2FactorDraft,
    isHi,
    commitPartialSettings,
  ]);

  const handleSaveWashThresholds = useCallback(async () => {
    await commitPartialSettings("wash", {
      washRecommendPct: parseFloat(Math.min(25, Math.max(1, washTriggerDraft)).toFixed(1)),
      offlineDelayMinutes: Math.round(Math.min(240, Math.max(5, offlineDelayDraft))),
    });
  }, [washTriggerDraft, offlineDelayDraft, commitPartialSettings]);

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
        configureNextEase("spring");
        triggerHaptic("success");
        const syncRes = await syncPushDeviceWithServer({
          lang,
          context: activeContext,
          forcePrompt: true,
        });
        solarClient.getNotificationHistory(8).then((histRes) => {
          if (histRes) {
            setAlertHistory(histRes.history);
            setServerDevicesCount(histRes.activeDevicesCount);
          }
        });
        if (!syncRes.synced && res.isExpoGo) {
          Alert.alert(
            isHi ? "EAS APK आवश्यक है" : "EAS APK Required for Background Push",
            isHi
              ? "Expo Go में बैकग्राउंड FCM पुश काम नहीं करता। अपने फोन के लिए EAS Preview APK इंस्टॉल करें।"
              : "Permission is saved, but Android background push requires an installed EAS Preview/Production APK rather than Expo Go."
          );
        }
      } else {
        configureNextEase("spring");
        setAlertsEnabled(false);
        await disableSolarNotifications();
        setServerDevicesCount(0);
        triggerHaptic("light");
      }
    },
    [lang, activeContext, isHi]
  );

  const handleToggleServerAlertFlag = useCallback(
    async (
      key:
        | "alertSunsetSummary"
        | "alertOfflineDelay"
        | "alertPreMidnightWifi"
        | "alertMorningYield"
        | "alertVoltageSpike"
        | "alertUnderperformance",
      nextVal: boolean
    ) => {
      if (!settings) return;
      setSettings({ ...settings, [key]: nextVal });
      const updated = await solarClient.updateSettings({ [key]: nextVal });
      if (updated) {
        setSettings(updated);
        triggerHaptic("light");
      }
    },
    [settings]
  );

  const handleTestNotification = useCallback(async () => {
    if (sendingTestPush) return;
    setSendingTestPush(true);
    try {
      const outcome = await sendTestSolarNotification({ lang, context: activeContext });
      const histRes = await solarClient.getNotificationHistory(8);
      if (histRes) {
        setAlertHistory(histRes.history);
        setServerDevicesCount(histRes.activeDevicesCount);
      }
      if (outcome.ok) {
        triggerHaptic("success");
        Alert.alert(
          isHi ? "सर्वर टेस्ट अलर्ट भेजा गया" : "Server Test Push Sent",
          isHi
            ? "बैकग्राउंड पुश पाइपलाइन चालू है। ऐप बैकग्राउंड होने पर OS नोटिफिकेशन दिखेगा।"
            : "Your server push pipeline is active. Background OS banners arrive whenever SolarTrack is closed or in the background."
        );
      } else if (outcome.isExpoGo) {
        Alert.alert(
          isHi ? "Expo Go सीमा" : "Expo Go Limitation",
          isHi
            ? "Android Expo Go में रिमोट FCM पुश ब्लॉक होता है। EAS Preview APK इंस्टॉल करके टेस्ट करें।"
            : "Expo Go on Android blocks remote FCM tokens. Install your EAS Preview/Release APK to test background push."
        );
      } else {
        Alert.alert(
          isHi ? "पुश डिवाइस रजिस्टर नहीं है" : "Push Not Yet Active",
          outcome.error ||
            (isHi
              ? "पहले नोटिफिकेशन अनुमति दें और Firebase EAS APK बिल्ड का उपयोग करें।"
              : "Allow notifications and install a Firebase-configured EAS build first.")
        );
      }
    } finally {
      setSendingTestPush(false);
    }
  }, [sendingTestPush, lang, activeContext, isHi]);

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
      () =>
        new Promise<boolean>((resolve) => {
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
        }),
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
    setConnResult(res.results.map((r) => `${r.username}: ${r.message}`).join(" · "));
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
        if (freshSettings) setSettings(freshSettings);
        triggerHaptic("success");
        invalidateAndSyncAll(false).catch(() => {});
      } else {
        Alert.alert(
          isHi ? "ध्यान दें" : "Notice",
          isHi ? "धुलाई सेव नहीं हो सकी। दोबारा कोशिश करें।" : "Could not save wash entry. Try again."
        );
      }
      setCleaningLoading(false);
    },
    [invalidateAndSyncAll, isHi]
  );

  const handleDeleteWash = useCallback(
    (ymd: string) => {
      Alert.alert(
        isHi ? "धुलाई एंट्री हटाएं" : "Remove Wash Entry",
        isHi
          ? `${formatDateIN(ymd)} की धुलाई हटा दें?`
          : `Delete wash entry from ${formatDateIN(ymd)}?`,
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
                if (freshSettings) setSettings(freshSettings);
                triggerHaptic("success");
                invalidateAndSyncAll(false).catch(() => {});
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
    [invalidateAndSyncAll, isHi, copy.common.cancel]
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

  const savedNetCapex = settings
    ? Math.max(0, Math.round((settings.systemCost || 185000) - (settings.govtSubsidyInr || 0)))
    : 0;
  const draftNetCapex = Math.max(
    0,
    Math.round((parseFloat(sysCostDraft) || 0) - (parseFloat(subsidyDraft) || 0))
  );

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top + 8, 20) }]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {/* Clean Aligned Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <Text style={[styles.title, { color: palette.textPrimary }]} numberOfLines={1}>
            {sc.title}
          </Text>
          <Text style={[styles.subtitle, { color: palette.textMuted }]} numberOfLines={1}>
            {sc.subtitlePrefix} @{user.username}
          </Text>
        </View>
        <LanguageSwitchPill compact />
      </View>

      <ShimmerHost isDark={false} active={!settings && isTabActive && isForeground}>
          {/* Unified Top Summary Hero Card (mirrors live saved values immediately) */}
          <View style={styles.heroCard}>
            <View style={styles.heroTopRow}>
              <Text style={styles.heroPlantName} numberOfLines={1}>
                {settings?.plantDisplayName || overview?.meta.plantName || user.plantName}
              </Text>
              <View style={styles.heroLocBadge}>
                <MapPin size={11} color={palette.positiveColor} />
                <Text style={styles.heroLocText} numberOfLines={1}>
                  {settings?.plantLocation?.name || overview?.meta.location || "India"}
                </Text>
              </View>
            </View>
            <View style={styles.heroColsRow}>
              <View style={styles.heroCol}>
                <Text style={styles.heroColLabel} numberOfLines={1}>
                  {sc.dcPanelsLabel}
                </Text>
                {!settings ? (
                  <SkeletonBox width={64} height={20} borderRadius={5} />
                ) : (
                  <Text style={[styles.heroColVal, TABULAR_NUMS]} numberOfLines={1}>
                    {settings.dcCapacityKwp.toFixed(2)} kWp
                  </Text>
                )}
              </View>
              <View style={styles.colDivider} />
              <View style={styles.heroCol}>
                <Text style={styles.heroColLabel} numberOfLines={1}>
                  {sc.tariffLabel}
                </Text>
                {!settings ? (
                  <SkeletonBox width={58} height={20} borderRadius={5} />
                ) : (
                  <Text style={[styles.heroColVal, TABULAR_NUMS, { color: palette.positiveColor }]} numberOfLines={1}>
                    ₹{settings.tariffPerKwh.toFixed(2)}
                  </Text>
                )}
              </View>
              <View style={styles.colDivider} />
              <View style={styles.heroCol}>
                <Text style={styles.heroColLabel} numberOfLines={1}>
                  {sc.netInvLabel}
                </Text>
                {!settings ? (
                  <SkeletonBox width={64} height={20} borderRadius={5} />
                ) : (
                  <Text
                    style={[styles.heroColVal, TABULAR_NUMS]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                  >
                    ₹{savedNetCapex.toLocaleString("en-IN")}
                  </Text>
                )}
              </View>
            </View>
          </View>

          {/* 1. SAVING & BILLING OPTIONS (LOCKED SUMMARY <-> EDIT <-> SAVE & LOCK) */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <SectionLockBar
              title={sc.savingOptsCap}
              isEditing={editingSection === "savings"}
              justSaved={savedSection === "savings"}
              editLabel={sc.editBtn}
              cancelLabel={sc.lockCancelBtn}
              savedLabel={sc.savedInline}
              accentColor={palette.accentColor}
              onEdit={() => beginEditSection("savings")}
              onCancel={cancelEditSection}
            />

            {!settings ? (
              <SkeletonBox width="100%" height={90} borderRadius={12} />
            ) : editingSection === "savings" ? (
              <View style={styles.editPanel}>
                <View style={styles.inputRow}>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.tariffLabel}
                    </Text>
                    <TextInput
                      style={[styles.input, TABULAR_NUMS]}
                      keyboardType="decimal-pad"
                      value={tariffDraft}
                      onChangeText={setTariffDraft}
                    />
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.billDayLabel}
                    </Text>
                    <View style={styles.stepperBox}>
                      <SpringPressable
                        onPress={() => setBillingDayDraft((d) => Math.max(1, d - 1))}
                        style={styles.stepMiniBtn}
                      >
                        <Text style={styles.stepMiniChar}>−</Text>
                      </SpringPressable>
                      <Text style={[styles.stepMiniVal, TABULAR_NUMS]}>
                        {sc.dayPrefix} {billingDayDraft}
                      </Text>
                      <SpringPressable
                        onPress={() => setBillingDayDraft((d) => Math.min(28, d + 1))}
                        style={styles.stepMiniBtn}
                      >
                        <Text style={styles.stepMiniChar}>+</Text>
                      </SpringPressable>
                    </View>
                  </View>
                </View>

                <View style={styles.inputRow}>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.sysCostLabel}
                    </Text>
                    <TextInput
                      style={[styles.input, TABULAR_NUMS]}
                      keyboardType="number-pad"
                      value={sysCostDraft}
                      onChangeText={setSysCostDraft}
                    />
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.subsidyLabel}
                    </Text>
                    <TextInput
                      style={[styles.input, TABULAR_NUMS]}
                      keyboardType="number-pad"
                      value={subsidyDraft}
                      onChangeText={setSubsidyDraft}
                    />
                  </View>
                </View>

                <View style={styles.inputRow}>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.washCostLabel}
                    </Text>
                    <TextInput
                      style={[styles.input, TABULAR_NUMS]}
                      keyboardType="number-pad"
                      value={washCostDraft}
                      onChangeText={setWashCostDraft}
                    />
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.rateRiseLabel}
                    </Text>
                    <TextInput
                      style={[styles.input, TABULAR_NUMS]}
                      keyboardType="decimal-pad"
                      value={escalationDraft}
                      onChangeText={setEscalationDraft}
                    />
                  </View>
                </View>

                <View style={styles.inputRow}>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.co2FactorLabel}
                    </Text>
                    <TextInput
                      style={[styles.input, TABULAR_NUMS]}
                      keyboardType="decimal-pad"
                      value={co2FactorDraft}
                      onChangeText={setCo2FactorDraft}
                    />
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.netInvLabel}
                    </Text>
                    <View style={[styles.readonlyBox, { justifyContent: "center" }]}>
                      <Text style={[styles.readonlyBoxText, TABULAR_NUMS]}>
                        ₹{draftNetCapex.toLocaleString("en-IN")}
                      </Text>
                    </View>
                  </View>
                </View>

                <SpringPressable
                  onPress={handleSaveSavingsOptions}
                  disabled={savingSection === "savings"}
                  style={[styles.savePrimaryBtn, { backgroundColor: palette.accentColor }]}
                >
                  <Text style={styles.savePrimaryText}>
                    {savingSection === "savings" ? sc.savingBtn : sc.saveLockBtn}
                  </Text>
                </SpringPressable>
              </View>
            ) : (
              <View style={styles.quadGrid}>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.tariffLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS, { color: palette.positiveColor }]} numberOfLines={1}>
                    ₹{settings.tariffPerKwh.toFixed(2)} / kWh
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.billDayLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]} numberOfLines={1}>
                    {sc.dayPrefix} {settings.billingCycleDay}
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.sysCostLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]} numberOfLines={1}>
                    ₹{settings.systemCost.toLocaleString("en-IN")}
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.subsidyLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS, { color: palette.positiveColor }]} numberOfLines={1}>
                    -₹{settings.govtSubsidyInr.toLocaleString("en-IN")}
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.washCostLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]} numberOfLines={1}>
                    ₹{Math.round(settings.panelWashCostInr ?? 0).toLocaleString("en-IN")}
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.rateRiseLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]} numberOfLines={1}>
                    {(settings.tariffEscalationPct ?? 0).toFixed(1)}% / yr
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.co2FactorLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]} numberOfLines={1}>
                    {(settings.co2KgPerKwh ?? 0.85).toFixed(2)} kg
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.netInvLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]} numberOfLines={1}>
                    ₹{savedNetCapex.toLocaleString("en-IN")}
                  </Text>
                </View>
              </View>
            )}
          </View>

          {/* 2. PLANT & ARRAY SPECS (LOCKED SUMMARY <-> EDIT <-> SAVE & LOCK) */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <SectionLockBar
              title={sc.plantFinCap}
              isEditing={editingSection === "plant"}
              justSaved={savedSection === "plant"}
              editLabel={sc.editBtn}
              cancelLabel={sc.lockCancelBtn}
              savedLabel={sc.savedInline}
              accentColor={palette.accentColor}
              onEdit={() => beginEditSection("plant")}
              onCancel={cancelEditSection}
            />

            {!settings ? (
              <SkeletonBox width="100%" height={70} borderRadius={12} />
            ) : editingSection === "plant" ? (
              <View style={styles.editPanel}>
                <View>
                  <Text style={styles.inputLabel}>{sc.plantNameLabel}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder={sc.plantNamePh}
                    placeholderTextColor="#9CA3AF"
                    value={plantNameDraft}
                    onChangeText={setPlantNameDraft}
                  />
                </View>

                <View style={styles.inputRow}>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.dcPanelsLabel}
                    </Text>
                    <TextInput
                      style={[styles.input, TABULAR_NUMS]}
                      keyboardType="decimal-pad"
                      value={dcCapDraft}
                      onChangeText={setDcCapDraft}
                    />
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.acInvLabel}
                    </Text>
                    <TextInput
                      style={[styles.input, TABULAR_NUMS]}
                      keyboardType="decimal-pad"
                      value={acCapDraft}
                      onChangeText={setAcCapDraft}
                    />
                  </View>
                </View>

                <View style={styles.inputRow}>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.tiltLabel}
                    </Text>
                    <TextInput
                      style={[styles.input, TABULAR_NUMS]}
                      keyboardType="decimal-pad"
                      value={tiltDraft}
                      onChangeText={setTiltDraft}
                    />
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.azimuthLabel}
                    </Text>
                    <TextInput
                      style={[styles.input, TABULAR_NUMS]}
                      keyboardType="numbers-and-punctuation"
                      value={azimuthDraft}
                      onChangeText={setAzimuthDraft}
                    />
                  </View>
                </View>

                <View>
                  <Text style={styles.inputLabel}>{sc.mountingLabel}</Text>
                  <View style={styles.mountRow}>
                    {(["open_rack", "flush_rcc"] as const).map((mk) => {
                      const active = mountingDraft === mk;
                      return (
                        <SpringPressable
                          key={mk}
                          onPress={() => setMountingDraft(mk)}
                          style={[
                            styles.mountChip,
                            active && { backgroundColor: palette.accentColor, borderColor: palette.accentColor },
                          ]}
                        >
                          <Text style={[styles.mountChipText, active && { color: "#FFFFFF" }]}>
                            {mk === "open_rack" ? sc.mountOpen : sc.mountRoof}
                          </Text>
                        </SpringPressable>
                      );
                    })}
                  </View>
                </View>

                <SpringPressable
                  onPress={handleSavePlantSpecs}
                  disabled={savingSection === "plant"}
                  style={[styles.savePrimaryBtn, { backgroundColor: palette.accentColor }]}
                >
                  <Text style={styles.savePrimaryText}>
                    {savingSection === "plant" ? sc.savingBtn : sc.saveLockBtn}
                  </Text>
                </SpringPressable>
              </View>
            ) : (
              <View style={styles.quadGrid}>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.plantNameLabel}
                  </Text>
                  <Text style={styles.kvVal} numberOfLines={1}>
                    {settings.plantDisplayName || user.plantName}
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.dcPanelsLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]} numberOfLines={1}>
                    {settings.dcCapacityKwp.toFixed(2)} kWp
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.acInvLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]} numberOfLines={1}>
                    {(settings.acInverterCapacityKw ?? settings.dcCapacityKwp).toFixed(2)} kW
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.tiltLabel} / {sc.azimuthLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]} numberOfLines={1}>
                    {(settings.arrayTiltDeg ?? 26.5).toFixed(1)}° / {settings.arrayAzimuthDeg ?? 0}°
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.mountingLabel}
                  </Text>
                  <Text style={styles.kvVal} numberOfLines={1}>
                    {settings.mountingType === "flush_rcc" ? sc.mountRoof : sc.mountOpen}
                  </Text>
                </View>
              </View>
            )}
          </View>

          {/* 3. ROOFTOP LOCATION (LOCKED <-> EDIT) */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <SectionLockBar
              title={sc.locCap}
              isEditing={editingSection === "location"}
              justSaved={savedSection === "location"}
              editLabel={sc.editBtn}
              cancelLabel={sc.lockCancelBtn}
              savedLabel={sc.savedInline}
              accentColor={palette.accentColor}
              onEdit={() => beginEditSection("location")}
              onCancel={cancelEditSection}
            />

            {!settings ? (
              <SkeletonBox width="100%" height={40} borderRadius={12} />
            ) : editingSection === "location" ? (
              <View style={styles.editPanel}>
                <View style={styles.locSearchRow}>
                  <View style={styles.locInputWrap}>
                    <Search size={15} color="#64748B" style={{ marginRight: 7 }} />
                    <TextInput
                      style={styles.locInput}
                      placeholder={sc.locPh}
                      placeholderTextColor="#9CA3AF"
                      value={locQuery}
                      onChangeText={setLocQuery}
                      returnKeyType="search"
                      onSubmitEditing={handleLookupAndSaveLocation}
                    />
                  </View>
                  <SpringPressable
                    onPress={handleLookupAndSaveLocation}
                    disabled={savingSection === "location"}
                    style={[styles.locLookupBtn, { backgroundColor: palette.accentColor }]}
                  >
                    <Text style={styles.locLookupBtnText}>
                      {savingSection === "location" ? "..." : sc.setSite}
                    </Text>
                  </SpringPressable>
                </View>
                {locStatus ? (
                  <Text style={[styles.subCaption, { color: "#059669" }]}>{locStatus}</Text>
                ) : null}
              </View>
            ) : (
              <View style={styles.locLockedRow}>
                <MapPin size={15} color={palette.positiveColor} />
                <Text style={styles.locCurrentName} numberOfLines={1}>
                  {settings.plantLocation?.name || "Solar Site"}
                </Text>
                <Text style={[styles.locCoords, TABULAR_NUMS]} numberOfLines={1}>
                  ({Number(settings.plantLocation?.lat || 0).toFixed(3)}°N,{" "}
                  {Number(settings.plantLocation?.lon || 0).toFixed(3)}°E)
                </Text>
              </View>
            )}
          </View>

          {/* 4. PANEL WASH LOG & LOCKABLE THRESHOLDS */}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <SectionLockBar
              title={sc.washCap}
              isEditing={editingSection === "wash"}
              justSaved={savedSection === "wash"}
              editLabel={sc.editBtn}
              cancelLabel={sc.lockCancelBtn}
              savedLabel={sc.savedInline}
              accentColor={palette.accentColor}
              onEdit={() => beginEditSection("wash")}
              onCancel={cancelEditSection}
            />

            {editingSection === "wash" && settings ? (
              <View style={[styles.editPanel, { marginBottom: 14 }]}>
                <View style={styles.inputRow}>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.washThresholdLabel}
                    </Text>
                    <View style={styles.stepperBox}>
                      <SpringPressable
                        onPress={() => setWashTriggerDraft((v) => Math.max(1, +(v - 0.5).toFixed(1)))}
                        style={styles.stepMiniBtn}
                      >
                        <Text style={styles.stepMiniChar}>−</Text>
                      </SpringPressable>
                      <Text style={[styles.stepMiniVal, TABULAR_NUMS]}>
                        {washTriggerDraft.toFixed(1)}%
                      </Text>
                      <SpringPressable
                        onPress={() => setWashTriggerDraft((v) => Math.min(25, +(v + 0.5).toFixed(1)))}
                        style={styles.stepMiniBtn}
                      >
                        <Text style={styles.stepMiniChar}>+</Text>
                      </SpringPressable>
                    </View>
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel} numberOfLines={1}>
                      {sc.offlineDelayLabel}
                    </Text>
                    <View style={styles.stepperBox}>
                      <SpringPressable
                        onPress={() => setOfflineDelayDraft((v) => Math.max(5, v - 5))}
                        style={styles.stepMiniBtn}
                      >
                        <Text style={styles.stepMiniChar}>−</Text>
                      </SpringPressable>
                      <Text style={[styles.stepMiniVal, TABULAR_NUMS]}>{offlineDelayDraft}m</Text>
                      <SpringPressable
                        onPress={() => setOfflineDelayDraft((v) => Math.min(240, v + 5))}
                        style={styles.stepMiniBtn}
                      >
                        <Text style={styles.stepMiniChar}>+</Text>
                      </SpringPressable>
                    </View>
                  </View>
                </View>

                <SpringPressable
                  onPress={handleSaveWashThresholds}
                  disabled={savingSection === "wash"}
                  style={[styles.savePrimaryBtn, { backgroundColor: palette.accentColor }]}
                >
                  <Text style={styles.savePrimaryText}>
                    {savingSection === "wash" ? sc.savingBtn : sc.saveLockBtn}
                  </Text>
                </SpringPressable>
              </View>
            ) : settings ? (
              <View style={[styles.quadGrid, { marginBottom: 14 }]}>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.washThresholdLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]}>{settings.washRecommendPct.toFixed(1)}%</Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.offlineDelayLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS]}>{settings.offlineDelayMinutes} min</Text>
                </View>
              </View>
            ) : null}

            <View style={styles.rowBetween}>
              <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
                <Text style={styles.rowTitle}>{sc.washLatest}</Text>
                <Text style={[styles.subCaption, TABULAR_NUMS]} numberOfLines={1}>
                  {settings?.lastCleanedDate ? formatDateIN(settings.lastCleanedDate) : sc.washEmpty}
                </Text>
              </View>
              <View style={styles.washQuickRow}>
                <SpringPressable
                  onPress={() => handleLogWash(yesterdayIst, "Washed panels yesterday")}
                  disabled={cleaningLoading}
                  style={styles.washChipBtn}
                >
                  <Text style={styles.washChipText}>{sc.yesterdayBtn}</Text>
                </SpringPressable>
                <SpringPressable
                  onPress={() => handleLogWash(todayIst, "Washed panels today")}
                  disabled={cleaningLoading}
                  style={[
                    styles.washChipBtn,
                    { borderColor: palette.accentColor, backgroundColor: palette.accentColor },
                  ]}
                >
                  <Text style={[styles.washChipText, { color: "#FFFFFF" }]}>
                    {cleaningLoading ? "..." : sc.todayBtn}
                  </Text>
                </SpringPressable>
              </View>
            </View>

            {washEvents.length > 0 ? (
              <View style={styles.washList}>
                {washEvents.slice(0, 5).map((ev) => (
                  <View
                    key={ev.ymd}
                    style={[styles.washEventRow, { borderTopColor: palette.hairline }]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.washDateText, TABULAR_NUMS]}>
                        {formatDateIN(ev.ymd)}
                      </Text>
                      <Text style={styles.washNoteText} numberOfLines={1}>
                        {ev.note ? localizeCleanLabel(ev.note, lang) : sc.washDefaultNote}
                      </Text>
                    </View>
                    <SpringPressable
                      onPress={() => handleDeleteWash(ev.ymd)}
                      disabled={cleaningLoading}
                      style={styles.deleteWashBtn}
                    >
                      <Trash2 size={15} color={palette.dangerColor} />
                    </SpringPressable>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </ShimmerHost>

        {/* 5. LINKED WAAREE ACCOUNTS */}
        <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
          <View style={styles.rowBetween}>
            <Text style={[styles.eyebrow, { marginBottom: 0 }]}>
              {sc.linkedCap} ({accounts.length || 1})
            </Text>
            <SpringPressable onPress={handleTestConnections} disabled={testingConn}>
              <Text style={[styles.actionLink, { color: palette.accentColor }]}>
                {testingConn ? sc.testing : sc.testConn}
              </Text>
            </SpringPressable>
          </View>

          <View style={{ marginTop: 8 }}>
            {accounts.length > 0 ? (
              accounts.map((acc) => (
                <View
                  key={acc.id}
                  style={[styles.accountRow, { borderBottomColor: palette.hairline }]}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.accUser} numberOfLines={1}>
                      @{acc.username}
                    </Text>
                    <Text style={[styles.accPlants, TABULAR_NUMS]} numberOfLines={2}>
                      {acc.plants.map((p) => `${p.plantName} (${p.capacityKwp} kWp)`).join(" · ")}
                    </Text>
                  </View>
                  {accounts.length > 1 && (
                    <SpringPressable onPress={() => handleUnlink(acc.id, acc.username)}>
                      <Text style={styles.unlinkText}>{sc.unlink}</Text>
                    </SpringPressable>
                  )}
                </View>
              ))
            ) : (
              <Text style={styles.accUser}>
                @{user.username} · {user.plantName}
              </Text>
            )}
          </View>

          {connResult ? (
            <Text style={[styles.connResultText, { color: palette.positiveColor }]}>
              {connResult}
            </Text>
          ) : null}

          <SpringPressable onPress={onOpenLinkAccount} haptic="medium" style={styles.addAccountWrap}>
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

        {/* 6. ONE-CLICK SIGN-IN & ALERTS */}
        <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
          <Text style={styles.eyebrow}>{sc.signInSecCap}</Text>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1, minWidth: 0, marginRight: 12 }}>
              <Text style={styles.rowTitle}>{sc.bioTitle}</Text>
              <Text style={styles.subCaption}>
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

        <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
          <Text style={styles.eyebrow}>{sc.alertsCap}</Text>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1, minWidth: 0, marginRight: 12 }}>
              <Text style={styles.rowTitle}>{sc.pushTitle}</Text>
              <Text style={styles.subCaption}>{sc.pushSub}</Text>
            </View>
            <AppleSwitch
              value={alertsEnabled}
              onValueChange={handleToggleAlerts}
              activeTrackColor={palette.accentColor}
            />
          </View>

          {settings ? (
            <View style={styles.serverFlagsList}>
              <View style={styles.flagRow}>
                <Text style={styles.flagLabel}>{sc.flagSunset}</Text>
                <AppleSwitch
                  value={settings.alertSunsetSummary !== false}
                  onValueChange={(v) => handleToggleServerAlertFlag("alertSunsetSummary", v)}
                  activeTrackColor={palette.accentColor}
                />
              </View>
              <View style={styles.flagRow}>
                <Text style={styles.flagLabel}>{sc.flagOffline}</Text>
                <AppleSwitch
                  value={settings.alertOfflineDelay}
                  onValueChange={(v) => handleToggleServerAlertFlag("alertOfflineDelay", v)}
                  activeTrackColor={palette.accentColor}
                />
              </View>
              <View style={styles.flagRow}>
                <Text style={styles.flagLabel}>{sc.flagPreMidnight}</Text>
                <AppleSwitch
                  value={settings.alertPreMidnightWifi !== false}
                  onValueChange={(v) => handleToggleServerAlertFlag("alertPreMidnightWifi", v)}
                  activeTrackColor={palette.accentColor}
                />
              </View>
              <View style={styles.flagRow}>
                <Text style={styles.flagLabel}>{sc.flagMorning}</Text>
                <AppleSwitch
                  value={settings.alertMorningYield}
                  onValueChange={(v) => handleToggleServerAlertFlag("alertMorningYield", v)}
                  activeTrackColor={palette.accentColor}
                />
              </View>
              <View style={styles.flagRow}>
                <Text style={styles.flagLabel}>{sc.flagVoltage}</Text>
                <AppleSwitch
                  value={settings.alertVoltageSpike}
                  onValueChange={(v) => handleToggleServerAlertFlag("alertVoltageSpike", v)}
                  activeTrackColor={palette.accentColor}
                />
              </View>
              <View style={styles.flagRow}>
                <Text style={styles.flagLabel}>{sc.flagUnderperf}</Text>
                <AppleSwitch
                  value={Boolean(settings.alertUnderperformance)}
                  onValueChange={(v) => handleToggleServerAlertFlag("alertUnderperformance", v)}
                  activeTrackColor={palette.accentColor}
                />
              </View>
            </View>
          ) : null}

          {alertsEnabled ? (
            <SpringPressable
              onPress={handleTestNotification}
              disabled={sendingTestPush}
              style={styles.inlineLinkRow}
            >
              <Text style={[styles.actionLink, { color: palette.accentColor }]}>
                {sendingTestPush ? sc.sendingTest : sc.testNotif}
                {serverDevicesCount > 0 ? ` (${serverDevicesCount})` : ""}
              </Text>
            </SpringPressable>
          ) : null}

          <View style={styles.alertHistoryBox}>
            <Text style={styles.alertHistoryTitle}>{sc.alertHistoryCap}</Text>
            {alertHistory.length === 0 ? (
              <Text style={styles.subCaption}>{sc.noAlertsYet}</Text>
            ) : (
              alertHistory.slice(0, 4).map((item) => (
                <View
                  key={item.id}
                  style={[styles.alertHistoryRow, { borderTopColor: palette.hairline }]}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.alertItemTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.alertItemBody} numberOfLines={2}>
                      {item.body}
                    </Text>
                  </View>
                  <Text style={styles.alertItemTime}>
                    {item.ymd || item.createdAtIso.slice(0, 10)}
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>

        {/* 7. SKY THEME & UPDATES / EXPORT */}
        <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
          <Text style={styles.eyebrow}>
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
                atmosphereOverride === null && {
                  backgroundColor: palette.accentColor,
                  borderColor: palette.accentColor,
                },
              ]}
            >
              <Text
                style={[styles.skyChipText, atmosphereOverride === null && { color: "#FFFFFF" }]}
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
                    selected && { backgroundColor: palette.accentColor, borderColor: palette.accentColor },
                  ]}
                >
                  <Text style={[styles.skyChipText, selected && { color: "#FFFFFF" }]}>
                    {SKY_LABELS_BY_LANG[lang][key].label}
                  </Text>
                </SpringPressable>
              );
            })}
          </ScrollView>
          <Text style={[styles.subCaption, { marginTop: 8 }]}>{sc.skyStageSub}</Text>
        </View>

        <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
              <Text style={styles.rowTitle}>{sc.updatesCap}</Text>
              <Text style={[styles.subCaption, TABULAR_NUMS]} numberOfLines={1}>
                v{otaInfo.appVersion} ({otaInfo.nativeBuildVersion}) · {otaInfo.channel || "dev"}
                {otaInfo.updateId ? ` · #${otaInfo.updateId.slice(0, 6)}` : ""}
              </Text>
            </View>
            <SpringPressable
              onPress={handleCheckUpdates}
              disabled={otaStatus === "checking" || otaStatus === "downloading"}
            >
              <Text style={[styles.actionLink, { color: palette.accentColor }]}>
                {otaStatus === "checking" || otaStatus === "downloading"
                  ? "..."
                  : otaStatus === "ready"
                  ? "OK"
                  : sc.checkUpdates}
              </Text>
            </SpringPressable>
          </View>
          {otaMsg ? (
            <Text style={[styles.subCaption, { color: palette.positiveColor, marginTop: 6 }]}>
              {otaMsg}
            </Text>
          ) : null}
          <SpringPressable onPress={handleShareCsv} style={styles.inlineLinkRow}>
            <Text style={[styles.actionLink, { color: palette.accentColor }]}>{sc.exportCsv}</Text>
          </SpringPressable>
        </View>

        {/* Sign Out */}
        <View style={styles.logoutSection}>
          <SpringPressable onPress={handleSoftSignOut} style={styles.softLogoutBtn}>
            <Text style={styles.softLogoutText}>{sc.signOutKeep}</Text>
          </SpringPressable>
          <SpringPressable onPress={handleForgetSignOut} style={styles.forgetBtn}>
            <Text style={[styles.forgetText, { color: palette.dangerColor }]}>{sc.forgetDevice}</Text>
          </SpringPressable>
        </View>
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
    marginBottom: 12,
  },
  heroPlantName: { fontSize: 16, fontWeight: "800", color: "#0F172A", flex: 1, minWidth: 0 },
  heroLocBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    backgroundColor: "rgba(15, 23, 42, 0.04)",
    maxWidth: "46%",
  },
  heroLocText: { fontSize: 11, fontWeight: "600", color: "#475569", flexShrink: 1 },
  heroColsRow: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(15, 23, 42, 0.08)",
  },
  heroCol: { flex: 1, minWidth: 0, paddingHorizontal: 4, gap: 2 },
  heroColLabel: { fontSize: 9.5, fontWeight: "700", letterSpacing: 0.4, color: "#64748B" },
  heroColVal: { fontSize: 16.5, fontWeight: "800", color: "#0F172A" },
  colDivider: { width: StyleSheet.hairlineWidth, backgroundColor: "#E2E8F0", marginVertical: 2 },
  sectionBlock: { paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
    gap: 8,
  },
  sectionHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  eyebrow: { fontSize: 10.5, fontWeight: "800", letterSpacing: 0.7, color: "#64748B" },
  savedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
    backgroundColor: "rgba(5, 150, 105, 0.12)",
  },
  savedChipText: { fontSize: 10.5, fontWeight: "700", color: "#059669" },
  lockActionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
  },
  lockActionPillCancel: { backgroundColor: "rgba(15, 23, 42, 0.04)" },
  editActionText: { fontSize: 11.5, fontWeight: "700" },
  lockCancelText: { fontSize: 11.5, fontWeight: "700", color: "#64748B" },
  quadGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: 14 },
  quadCell: { width: "50%", paddingRight: 10 },
  kvLabel: { fontSize: 11, fontWeight: "600", color: "#64748B", marginBottom: 2 },
  kvVal: { fontSize: 15, fontWeight: "700", color: "#0F172A" },
  editPanel: { gap: 12 },
  inputRow: { flexDirection: "row", gap: 10 },
  inputCol: { flex: 1, minWidth: 0 },
  inputLabel: { fontSize: 11.5, fontWeight: "600", color: "#64748B", marginBottom: 5 },
  input: {
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.1)",
    backgroundColor: "#FFFFFF",
    color: "#0F172A",
    borderRadius: 12,
    height: 44,
    paddingHorizontal: 12,
    fontSize: 15,
    fontWeight: "700",
  },
  readonlyBox: {
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.07)",
    backgroundColor: "rgba(15, 23, 42, 0.03)",
    borderRadius: 12,
    height: 44,
    paddingHorizontal: 12,
  },
  readonlyBoxText: { fontSize: 14.5, fontWeight: "700", color: "#475569" },
  stepperBox: {
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.1)",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
  },
  stepMiniBtn: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  stepMiniChar: { fontSize: 18, fontWeight: "600", color: "#0F172A" },
  stepMiniVal: { fontSize: 13.5, fontWeight: "700", color: "#0F172A" },
  mountRow: { flexDirection: "row", gap: 8 },
  mountChip: {
    flex: 1,
    height: 40,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.1)",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  mountChipText: { fontSize: 12.5, fontWeight: "700", color: "#0F172A" },
  savePrimaryBtn: {
    marginTop: 4,
    height: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  savePrimaryText: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "700" },
  locLockedRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  locCurrentName: { fontSize: 14.5, fontWeight: "700", color: "#0F172A", flexShrink: 1 },
  locCoords: { fontSize: 12, fontWeight: "500", color: "#64748B" },
  locSearchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  locInputWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.1)",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    height: 44,
    paddingHorizontal: 11,
  },
  locInput: { flex: 1, fontSize: 13.5, fontWeight: "600", color: "#0F172A" },
  locLookupBtn: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  locLookupBtnText: { color: "#FFFFFF", fontSize: 12.5, fontWeight: "700" },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  rowTitle: { fontSize: 15, fontWeight: "700", color: "#0F172A" },
  subCaption: { fontSize: 12, color: "#64748B", marginTop: 2, lineHeight: 17 },
  actionLink: { fontSize: 13, fontWeight: "700" },
  washQuickRow: { flexDirection: "row", gap: 6 },
  washChipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.1)",
    backgroundColor: "#FFFFFF",
  },
  washChipText: { fontSize: 11.5, fontWeight: "700", color: "#0F172A" },
  washList: { marginTop: 12 },
  washEventRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  washDateText: { fontSize: 13.5, fontWeight: "700", color: "#0F172A" },
  washNoteText: { fontSize: 11.5, color: "#64748B", marginTop: 1 },
  deleteWashBtn: { padding: 6 },
  accountRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  accUser: { fontSize: 14.5, fontWeight: "700", color: "#0F172A" },
  accPlants: { fontSize: 12, color: "#64748B", marginTop: 2 },
  unlinkText: { fontSize: 12.5, fontWeight: "600", color: "#DC2626", marginLeft: 10 },
  connResultText: { fontSize: 12, fontWeight: "600", marginTop: 8 },
  addAccountWrap: { marginTop: 14, borderRadius: 14, overflow: "hidden" },
  addAccountBtn: { height: 46, alignItems: "center", justifyContent: "center" },
  addAccountText: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "700" },
  serverFlagsList: { marginTop: 14, gap: 12 },
  flagRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  flagLabel: { fontSize: 13, fontWeight: "600", color: "#475569", flex: 1, minWidth: 0 },
  inlineLinkRow: { marginTop: 12, alignSelf: "flex-start" },
  alertHistoryBox: { marginTop: 16, gap: 6 },
  alertHistoryTitle: { fontSize: 12, fontWeight: "700", color: "#475569", marginBottom: 2 },
  alertHistoryRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  alertItemTitle: { fontSize: 12.5, fontWeight: "700", color: "#0F172A" },
  alertItemBody: { fontSize: 11.5, color: "#64748B", marginTop: 2, lineHeight: 16 },
  alertItemTime: { fontSize: 10.5, fontWeight: "600", color: "#94A3B8" },
  skyStrip: { flexDirection: "row", gap: 8, paddingVertical: 2 },
  skyChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.1)",
    backgroundColor: "#FFFFFF",
  },
  skyChipText: { fontSize: 12, fontWeight: "600", color: "#0F172A" },
  logoutSection: { paddingTop: 24, gap: 12 },
  softLogoutBtn: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  softLogoutText: { fontSize: 14, fontWeight: "700", color: "#0F172A" },
  forgetBtn: { height: 44, alignItems: "center", justifyContent: "center" },
  forgetText: { fontSize: 13.5, fontWeight: "600" },
});
