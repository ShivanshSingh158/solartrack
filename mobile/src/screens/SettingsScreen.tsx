import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { ActivityIndicator, View, StyleSheet, ScrollView, Alert, TextInput, Platform } from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import {
  Bell,
  Check,
  ChevronDown,
  Lock,
  MapPin,
  Pencil,
  Search,
  Sliders,
  UserCheck,
  Users,
  X,
} from "lucide-react-native";
import {
  solarClient,
  AlertHistoryEntry,
  AppSettingsPayload,
  HistoryPayload,
  OverviewPayload,
  SavingsPayload,
} from "../api/solarClient";
import { secureVault, triggerHaptic } from "../api/secureVault";
import { useSolarActions, useSolarMeta } from "../context/SolarAppContext";
import { TabBackInterceptorGate, TabFocusObserver } from "../context/TabActiveContext";
import { OtaManualStatus, checkAndApplyOTAUpdate, getOTAUpdateInfo } from "../services/otaUpdateService";
import {
  disableSolarNotifications,
  getNotificationDiagnostics,
  getNotificationsPreference,
  requestAndRegisterNotifications,
  sendTestSolarNotification,
  syncPushDeviceWithServer,
} from "../services/solarNotifications";
import type { SolarReportPeriod } from "../services/solarPdfService";
import { useAppLanguage } from "../context/LanguageContext";
import {
  AppleSegmentedControl,
  AppleSwitch,
  afterTabTransition,
  configureNextEase,
  SpringPressable,
} from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import { AtmospherePalette, fontRole, getAtmospherePalette, TABULAR_NUMS } from "../theme/solarTheme";
import { formatDateTimeIST, getTodayIstParts } from "../utils/indianFormat";

type EditableSectionKey = "location" | "plant" | "savings" | "wash" | null;
type SettingsGroupKey = "system" | "alerts" | "accounts" | "app";

interface SettingsScreenProps {
  onOpenLinkAccount: () => void;
}

type SettingsStyles = ReturnType<typeof makeSettingsStyles>;

interface SectionLockBarProps {
  title: string;
  isEditing: boolean;
  justSaved: boolean;
  editLabel: string;
  cancelLabel: string;
  savedLabel: string;
  palette: AtmospherePalette;
  styles: SettingsStyles;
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
  palette,
  styles,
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
          <Check size={11} color={palette.positiveColor} />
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
          <X size={12} color={palette.textMuted} />
          <Text style={styles.lockCancelText}>{cancelLabel}</Text>
        </>
      ) : (
        <>
          <Lock size={11} color={palette.accentColor} />
          <Pencil size={11} color={palette.accentColor} />
          <Text style={[styles.editActionText, { color: palette.accentColor }]}>{editLabel}</Text>
        </>
      )}
    </SpringPressable>
  </View>
);

export const SettingsScreen: React.FC<SettingsScreenProps> = React.memo(({ onOpenLinkAccount }) => {
  const {
    user,
    activeContext,
    hasOverview,
    atmosphereMode,
    dataVersion,
    isForeground,
  } = useSolarMeta();
  const {
    updateUserProfile,
    invalidateAndSyncAll,
    onLogout,
    registerBackInterceptor,
  } = useSolarActions();
  const cachedOverviewMeta = useMemo(
    () => solarClient.readMemCache<OverviewPayload>(`overview_${activeContext}`)?.meta ?? null,
    [activeContext, hasOverview]
  );
  const { lang, copy } = useAppLanguage();
  const isHi = lang === "hi";
  const sc = copy.settings;
  const palette = useMemo(() => getAtmospherePalette(atmosphereMode), [atmosphereMode]);
  const styles = useMemo(() => makeSettingsStyles(palette, lang), [palette, lang]);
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
  const [lastAutoTickIso, setLastAutoTickIso] = useState<string | null>(null);
  const [lastPushError, setLastPushError] = useState<{ atIso: string; error: string; message: string } | null>(null);
  const [notifDiag, setNotifDiag] = useState<{
    permissionGranted: boolean;
    isExpoGo: boolean;
    hasSavedToken: boolean;
  } | null>(null);
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [delayCountdownSec, setDelayCountdownSec] = useState<number | null>(null);
  const [openGroup, setOpenGroup] = useState<SettingsGroupKey | null>(null);
  const lastMetaFetchRef = useRef<number>(0);
  const lastSyncedVersionRef = useRef<number>(-1);
  const dataVersionRef = useRef<number>(dataVersion);
  dataVersionRef.current = dataVersion;
  const [otaStatus, setOtaStatus] = useState<OtaManualStatus>("idle");
  const [otaMsg, setOtaMsg] = useState<string | null>(null);
  const otaInfo = useMemo(() => getOTAUpdateInfo(), []);
  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<string | null>(null);
  const isMultiPlant = (user.plants?.length || 0) >= 2;
  const [editScopeSid, setEditScopeSid] = useState<string>(() =>
    activeContext && activeContext !== "combined" ? activeContext : "global"
  );
  const [renamingSid, setRenamingSid] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>("");
  const [renamingBusy, setRenamingBusy] = useState<boolean>(false);
  const [exportingPdfPeriod, setExportingPdfPeriod] = useState<SolarReportPeriod | null>(null);

  const syncDraftsFromSettings = useCallback((s: AppSettingsPayload) => {
    setPlantNameDraft(s.plantDisplayName || "");
    setDcCapDraft(String(s.dcCapacityKwp));
    setAcCapDraft(String(s.acInverterCapacityKw ?? s.dcCapacityKwp));
    setTiltDraft(String(s.arrayTiltDeg ?? 26.5));
    setAzimuthDraft(String(s.arrayAzimuthDeg ?? 0));
    setMountingDraft(s.mountingType === "flush_rcc" ? "flush_rcc" : "open_rack");

    setTariffDraft(String(s.tariffPerKwh));
    setBillingDayDraft(s.billingCycleDay || 1);
    const hasFin = s.financialsConfigured !== false && s.systemCost != null;
    setSysCostDraft(hasFin ? String(s.systemCost) : "");
    setSubsidyDraft(hasFin ? String(s.govtSubsidyInr ?? 0) : "");
    setWashCostDraft(String(s.panelWashCostInr ?? 0));
    setEscalationDraft(String(s.tariffEscalationPct ?? 0));
    setCo2FactorDraft(String(s.co2KgPerKwh ?? 0.85));

    setWashTriggerDraft(Number(s.washRecommendPct ?? 7));
    setOfflineDelayDraft(Number(s.offlineDelayMinutes ?? 30));
  }, []);

  const refreshSettingsMeta = useCallback(
    (scopeOverride?: string) => {
      const scope = scopeOverride ?? editScopeSid;
      const targetSid = scope && scope !== "global" ? scope : undefined;
      lastMetaFetchRef.current = Date.now();
      lastSyncedVersionRef.current = dataVersionRef.current;
      solarClient.getSettings(targetSid).then((s) => {
        if (s) {
          setSettings(s);
          if (editingSection === null) syncDraftsFromSettings(s);
        }
      });
      Promise.all([
        secureVault.canUseBiometrics(),
        secureVault.isBiometricsEnabled(),
        getNotificationsPreference(),
        getNotificationDiagnostics(),
        solarClient.getNotificationHistory(12),
      ]).then(([avail, enabled, notifPref, diag, histRes]) => {
        setBiometricsAvailable(avail);
        setBiometricsEnabled(enabled);
        setAlertsEnabled(notifPref);
        setNotifDiag(diag);
        if (histRes) {
          setAlertHistory(histRes.history);
          setServerDevicesCount(histRes.activeDevicesCount);
          setLastAutoTickIso(histRes.lastAutoTickIso || null);
          setLastPushError(histRes.lastPushError || null);
        }
      });
    },
    [editScopeSid, editingSection, syncDraftsFromSettings]
  );

  const handleSelectEditScope = useCallback(
    (nextScope: string) => {
      triggerHaptic("light");
      setEditingSection(null);
      setEditScopeSid(nextScope);
      refreshSettingsMeta(nextScope);
    },
    [refreshSettingsMeta]
  );

  useEffect(() => {
    const task = afterTabTransition(() => {
      solarClient.readSwrCache<AppSettingsPayload>("settings").then((cached) => {
        if (cached) {
          setSettings((prev) => prev || cached);
        }
      });
      refreshSettingsMeta();
    }, 60);
    return () => task.cancel();
  }, [dataVersion, refreshSettingsMeta]);

  const handleTabFocus = useCallback(() => {
    if (isMultiPlant && activeContext && activeContext !== "combined" && activeContext !== editScopeSid) {
      setEditScopeSid(activeContext);
      refreshSettingsMeta(activeContext);
      return;
    }
    const versionBehind = lastSyncedVersionRef.current !== dataVersion;
    if (versionBehind || Date.now() - lastMetaFetchRef.current > 35000) {
      refreshSettingsMeta();
    }
  }, [isMultiPlant, activeContext, editScopeSid, dataVersion, refreshSettingsMeta]);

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


  const commitPartialSettings = useCallback(
    async (sec: Exclude<EditableSectionKey, null>, partial: Partial<AppSettingsPayload>) => {
      setSavingSection(sec);
      const targetSid = isMultiPlant && editScopeSid !== "global" ? editScopeSid : undefined;
      const updated = await solarClient.updateSettings(partial, targetSid);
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
    [
      isMultiPlant,
      editScopeSid,
      syncDraftsFromSettings,
      markSectionSaved,
      invalidateAndSyncAll,
      copy.common.syncError,
      isHi,
    ]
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
        getNotificationDiagnostics().then(setNotifDiag).catch(() => {});
        solarClient.getNotificationHistory(12).then((histRes) => {
          if (histRes) {
            setAlertHistory(histRes.history);
            setServerDevicesCount(histRes.activeDevicesCount);
            setLastAutoTickIso(histRes.lastAutoTickIso || null);
            setLastPushError(histRes.lastPushError || null);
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
        getNotificationDiagnostics().then(setNotifDiag).catch(() => {});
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

  const handleTestNotification = useCallback(async (delaySec = 0) => {
    if (sendingTestPush || delayCountdownSec !== null) return;
    setSendingTestPush(true);
    try {
      const outcome = await sendTestSolarNotification({ lang, context: activeContext, delaySec });
      const diag = await getNotificationDiagnostics();
      setNotifDiag(diag);

      if (outcome.ok && outcome.scheduled && delaySec > 0) {
        triggerHaptic("success");
        setSendingTestPush(false);
        setDelayCountdownSec(delaySec);
        return;
      }

      const histRes = await solarClient.getNotificationHistory(12);
      if (histRes) {
        setAlertHistory(histRes.history);
        setServerDevicesCount(histRes.activeDevicesCount);
        setLastAutoTickIso(histRes.lastAutoTickIso || null);
        setLastPushError(histRes.lastPushError || null);
      }
      if (outcome.ok) {
        triggerHaptic("success");
        Alert.alert(
          isHi ? "टेस्ट अलर्ट भेजा गया" : "Test Notification Sent",
          isHi
            ? "सर्वर ने आपके फोन पर नोटिफिकेशन भेज दिया है।"
            : "Server sent a test notification to your phone."
        );
      } else if (outcome.isExpoGo) {
        Alert.alert(
          isHi ? "Expo Go सीमा" : "Expo Go Limitation",
          isHi
            ? "Android Expo Go में रिमोट पुश ब्लॉक होता है। EAS APK बिल्ड इंस्टॉल करके टेस्ट करें।"
            : "Expo Go on Android blocks remote FCM push. Install your EAS APK build to receive background notifications."
        );
      } else {
        Alert.alert(
          isHi ? "नोटिफिकेशन चालू नहीं है" : "Notification Check Failed",
          outcome.error ||
            (isHi
              ? "फोन सेटिंग में नोटिफिकेशन की अनुमति दें और फिर जांचें।"
              : "Allow notifications in Phone Settings and try again.")
        );
      }
    } finally {
      setSendingTestPush(false);
    }
  }, [sendingTestPush, delayCountdownSec, lang, activeContext, isHi]);

  useEffect(() => {
    if (delayCountdownSec === null) return;
    if (delayCountdownSec <= 0) {
      setDelayCountdownSec(null);
      solarClient.getNotificationHistory(12).then((histRes) => {
        if (histRes) {
          setAlertHistory(histRes.history);
          setServerDevicesCount(histRes.activeDevicesCount);
          setLastAutoTickIso(histRes.lastAutoTickIso || null);
          setLastPushError(histRes.lastPushError || null);
        }
      });
      return;
    }
    const timer = setTimeout(() => {
      setDelayCountdownSec((s) => (s !== null ? s - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [delayCountdownSec]);

  const handleExportPdf = useCallback(
    async (period: SolarReportPeriod) => {
      if (exportingPdfPeriod) return;
      setExportingPdfPeriod(period);
      try {
        const todayYmd = getTodayIstParts().ymd;
        const currentYm = todayYmd.slice(0, 7);

        const fetchPeriodHistory = async (): Promise<HistoryPayload | null> => {
          const subKey = period === "month" ? currentYm : todayYmd;
          const cacheKey = `history_${activeContext}_${period}_${subKey}`;
          const mem = solarClient.readMemCache<HistoryPayload>(cacheKey);
          if (mem) return mem;
          const swr = await solarClient.readSwrCache<HistoryPayload>(cacheKey);
          if (swr) return swr;
          return solarClient.getHistory(activeContext, {
            mode: period,
            date: period === "month" ? undefined : todayYmd,
            ym: period === "month" ? currentYm : undefined,
          });
        };

        const fetchSavingsIfNeeded = async (): Promise<SavingsPayload | null> => {
          if (period !== "month") return null;
          const mem = solarClient.readMemCache<SavingsPayload>(`savings_${activeContext}`);
          if (mem) return mem;
          const swr = await solarClient.readSwrCache<SavingsPayload>(`savings_${activeContext}`);
          if (swr) return swr;
          return solarClient.getSavings(activeContext);
        };

        const [historyPayload, savingsPayload, overviewPayload] = await Promise.all([
          fetchPeriodHistory(),
          fetchSavingsIfNeeded(),
          Promise.resolve(
            solarClient.readMemCache<OverviewPayload>(`overview_${activeContext}`) ||
              solarClient.getOverview(activeContext, false)
          ),
        ]);

        const { exportSolarPdfWithPrompt } = await import("../services/solarPdfService");
        await exportSolarPdfWithPrompt(
          {
            period,
            lang,
            overview: overviewPayload,
            history: historyPayload,
            savings: savingsPayload,
          },
          {
            onStart: () => setExportingPdfPeriod(period),
            onFinish: () => setExportingPdfPeriod(null),
            onSuccessHaptic: () => triggerHaptic("success"),
          }
        );
      } finally {
        setExportingPdfPeriod(null);
      }
    },
    [activeContext, exportingPdfPeriod, lang]
  );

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

  const handleSaveRename = useCallback(
    async (sid: string) => {
      const trimmed = renameDraft.trim();
      if (!trimmed || renamingBusy) return;
      setRenamingBusy(true);
      const res = await solarClient.renamePlant(sid, trimmed);
      setRenamingBusy(false);
      if (res.ok) {
        triggerHaptic("success");
        setRenamingSid(null);
        if (res.user) updateUserProfile(res.user);
        refreshSettingsMeta();
      } else {
        Alert.alert(copy.common.syncError, res.error || "Could not rename.");
      }
    },
    [renameDraft, renamingBusy, updateUserProfile, refreshSettingsMeta, copy.common.syncError]
  );

  const toggleGroup = useCallback((group: SettingsGroupKey) => {
    triggerHaptic("light");
    configureNextEase("spring");
    setOpenGroup((prev) => (prev === group ? null : group));
  }, []);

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

  const savedFinancialsOk =
    settings != null && settings.financialsConfigured !== false && settings.systemCost != null;
  const savedNetCapex = savedFinancialsOk
    ? Math.max(0, Math.round((settings!.systemCost || 0) - (settings!.govtSubsidyInr || 0)))
    : null;
  const draftCostParsed = parseFloat(sysCostDraft);
  const draftNetCapex = Number.isFinite(draftCostParsed) && draftCostParsed > 0
    ? Math.max(0, Math.round(draftCostParsed - (parseFloat(subsidyDraft) || 0)))
    : null;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top + 8, 20) }]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <TabFocusObserver onFocus={handleTabFocus} />
      <TabBackInterceptorGate
        enabled={editingSection !== null}
        register={registerBackInterceptor}
        onBack={() => {
          cancelEditSection();
          return true;
        }}
      />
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
        <LanguageSwitchPill compact isDark={palette.isDark} />
      </View>

      <ShimmerHost isDark={palette.isDark} active={!settings && isForeground}>
          {/* Unified Top Summary Hero Card (mirrors live saved values immediately) */}
          <View style={styles.heroCard}>
            <View style={styles.heroTopRow}>
              <Text style={styles.heroPlantName} numberOfLines={1}>
                {settings?.plantDisplayName || cachedOverviewMeta?.plantName || user.plantName}
              </Text>
              <View style={styles.heroLocBadge}>
                <MapPin size={11} color={palette.positiveColor} />
                <Text style={styles.heroLocText} numberOfLines={1}>
                  {settings?.plantLocation?.name || cachedOverviewMeta?.location || "India"}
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
                    {savedNetCapex != null ? `₹${savedNetCapex.toLocaleString("en-IN")}` : sc.costNotSet}
                  </Text>
                )}
              </View>
            </View>
          </View>

          {/* GROUP 1: SYSTEM & BILLING (Accordion) */}
          <View style={styles.groupCard}>
            <SpringPressable
              onPress={() => toggleGroup("system")}
              accessibilityLabel={sc.secSystemCap}
              accessibilityState={{ expanded: openGroup === "system" }}
              style={styles.groupHeaderRow}
            >
              <View
                style={[
                  styles.groupIconWrap,
                  {
                    backgroundColor: palette.isDark
                      ? "rgba(52, 211, 153, 0.16)"
                      : "#ECFDF5",
                  },
                ]}
              >
                <Sliders size={16} color={palette.positiveColor} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.groupTitle} numberOfLines={1}>
                  {sc.secSystemCap}
                </Text>
                <Text style={styles.groupSub} numberOfLines={1}>
                  {settings
                    ? `₹${settings.tariffPerKwh.toFixed(2)}/kWh · ${settings.dcCapacityKwp.toFixed(2)} kWp · ${
                        settings.plantLocation?.name || "India"
                      }`
                    : sc.secSystemSub}
                </Text>
              </View>
              <View style={{ transform: [{ rotate: openGroup === "system" ? "180deg" : "0deg" }] }}>
                <ChevronDown size={18} color={palette.textMuted} />
              </View>
            </SpringPressable>

            {openGroup === "system" ? (
              <View style={[styles.groupBody, { borderTopColor: palette.hairline }]}>
                {isMultiPlant && user.plants && (
                  <View style={{ paddingTop: 12, paddingBottom: 6 }}>
                    <Text style={styles.eyebrow}>{sc.editScopeTitle}</Text>
                    <AppleSegmentedControl
                      options={[
                        { id: "global", label: sc.globalScope },
                        ...user.plants.slice(0, 3).map((pl, idx) => ({
                          id: pl.stationId,
                          label: `ID ${idx + 1}: ${pl.plantName}${pl.setupStatus && !pl.setupStatus.isFullyConfigured ? " · Setup" : ""}`,
                        })),
                      ]}
                      selectedId={editScopeSid}
                      onSelect={handleSelectEditScope}
                      isDark={palette.isDark}
                    />
                    {editScopeSid === "global" ? (
                      <Text style={[styles.subCaption, { color: palette.textMuted, marginTop: 6 }]}>
                        {sc.globalScopeHint}
                      </Text>
                    ) : null}
                  </View>
                )}
          <View style={[styles.sectionBlock, { borderBottomColor: palette.hairline }]}>
            <SectionLockBar
              title={sc.savingOptsCap}
              isEditing={editingSection === "savings"}
              justSaved={savedSection === "savings"}
              editLabel={sc.editBtn}
              cancelLabel={sc.lockCancelBtn}
              savedLabel={sc.savedInline}
              palette={palette}
              styles={styles}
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
                      placeholder={sc.costPh}
                      placeholderTextColor={palette.isDark ? "#64748B" : "#9CA3AF"}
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
                        {draftNetCapex != null ? `₹${draftNetCapex.toLocaleString("en-IN")}` : sc.costNotSet}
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
                    {savedFinancialsOk ? `₹${settings.systemCost!.toLocaleString("en-IN")}` : sc.costNotSet}
                  </Text>
                </View>
                <View style={styles.quadCell}>
                  <Text style={styles.kvLabel} numberOfLines={1}>
                    {sc.subsidyLabel}
                  </Text>
                  <Text style={[styles.kvVal, TABULAR_NUMS, { color: palette.positiveColor }]} numberOfLines={1}>
                    {savedFinancialsOk ? `-₹${settings.govtSubsidyInr.toLocaleString("en-IN")}` : "--"}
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
                    {savedNetCapex != null ? `₹${savedNetCapex.toLocaleString("en-IN")}` : sc.costNotSet}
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
              palette={palette}
              styles={styles}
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
                    placeholderTextColor={palette.isDark ? "#64748B" : "#9CA3AF"}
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
                          <Text style={[styles.mountChipText, active && { color: palette.pillText }]}>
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
              palette={palette}
              styles={styles}
              onEdit={() => beginEditSection("location")}
              onCancel={cancelEditSection}
            />

            {!settings ? (
              <SkeletonBox width="100%" height={40} borderRadius={12} />
            ) : editingSection === "location" ? (
              <View style={styles.editPanel}>
                <View style={styles.locSearchRow}>
                  <View style={styles.locInputWrap}>
                    <Search size={15} color={palette.textMuted} style={{ marginRight: 7 }} />
                    <TextInput
                      style={styles.locInput}
                      placeholder={sc.locPh}
                      placeholderTextColor={palette.isDark ? "#64748B" : "#9CA3AF"}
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
                  <Text style={[styles.subCaption, { color: palette.positiveColor }]}>{locStatus}</Text>
                ) : null}
              </View>
            ) : settings.locationConfigured === false ? (
              <View style={{ gap: 8 }}>
                <Text style={[styles.subCaption, { color: palette.isDark ? "#FCD34D" : "#B45309" }]}>
                  {sc.locNotSet}
                </Text>
                {settings.plantLocation?.name && settings.plantLocation.name !== "Solar Site" ? (
                  <SpringPressable
                    onPress={() => void commitPartialSettings("location", { plantLocation: settings.plantLocation })}
                    style={{
                      alignSelf: "flex-start",
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 999,
                      backgroundColor: palette.isDark ? "rgba(16, 185, 129, 0.16)" : "#ECFDF5",
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: "700", color: palette.positiveColor }}>
                      {sc.copyId1Loc} ({settings.plantLocation.name})
                    </Text>
                  </SpringPressable>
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
              palette={palette}
              styles={styles}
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
            </View>
              </View>
            ) : null}
          </View>
        </ShimmerHost>

        {/* GROUP 2: ALERTS & NOTIFICATIONS (Accordion) */}
        <View style={styles.groupCard}>
          <SpringPressable
            onPress={() => toggleGroup("alerts")}
            accessibilityLabel={sc.secAlertsCap}
            accessibilityState={{ expanded: openGroup === "alerts" }}
            style={styles.groupHeaderRow}
          >
            <View
              style={[
                styles.groupIconWrap,
                {
                  backgroundColor: palette.isDark
                    ? "rgba(56, 189, 248, 0.16)"
                    : "#EFF6FF",
                },
              ]}
            >
              <Bell size={16} color={palette.isDark ? "#38BDF8" : "#0284C7"} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.groupTitle} numberOfLines={1}>
                {sc.secAlertsCap}
              </Text>
              <Text style={styles.groupSub} numberOfLines={1}>
                {alertsEnabled
                  ? serverDevicesCount > 0
                    ? `${sc.diagReady} · ${alertHistory.length} logs`
                    : notifDiag?.isExpoGo
                    ? "Expo Go (Install APK for push)"
                    : sc.secAlertsSub
                  : sc.secAlertsSub}
              </Text>
            </View>
            <View
              style={[
                styles.statusDotPill,
                {
                  backgroundColor:
                    alertsEnabled && notifDiag?.permissionGranted && serverDevicesCount > 0
                      ? palette.isDark
                        ? "rgba(52, 211, 153, 0.16)"
                        : "#ECFDF5"
                      : palette.isDark
                      ? "rgba(251, 191, 36, 0.16)"
                      : "#FFFBEB",
                },
              ]}
            >
              <Text
                style={[
                  styles.statusDotText,
                  {
                    color:
                      alertsEnabled && notifDiag?.permissionGranted && serverDevicesCount > 0
                        ? palette.positiveColor
                        : palette.isDark
                        ? "#FCD34D"
                        : "#B45309",
                  },
                ]}
              >
                {alertsEnabled && notifDiag?.permissionGranted && serverDevicesCount > 0 ? "ON" : "CHECK"}
              </Text>
            </View>
            <View style={{ transform: [{ rotate: openGroup === "alerts" ? "180deg" : "0deg" }] }}>
              <ChevronDown size={18} color={palette.textMuted} />
            </View>
          </SpringPressable>

          {openGroup === "alerts" ? (
            <View style={[styles.groupBody, { borderTopColor: palette.hairline }]}>
              {/* Push Health & Background Cron Diagnostics */}
              <View style={styles.notifDiagBox}>
                <View style={styles.diagRow}>
                  <Text style={styles.diagText}>
                    {notifDiag?.permissionGranted ? `✓ ${sc.diagReady}` : `⚠ ${sc.diagNeedPerm}`}
                    {serverDevicesCount > 0 ? ` (${serverDevicesCount} device)` : ""}
                  </Text>
                </View>
                <Text style={[styles.diagSub, TABULAR_NUMS]}>
                  {sc.diagLastCheck}:{" "}
                  {lastAutoTickIso
                    ? formatDateTimeIST(lastAutoTickIso)
                    : isHi
                    ? "इंतज़ार में"
                    : "Waiting for cron"}
                </Text>
                {lastPushError ? (
                  <Text style={styles.diagErrorText}>
                    Push error: {lastPushError.message}
                  </Text>
                ) : null}
                {notifDiag?.isExpoGo ? (
                  <Text style={styles.diagWarnText}>
                    {isHi
                      ? "Expo Go में बैकग्राउंड पुश नहीं आता — EAS APK इस्तेमाल करें।"
                      : "Expo Go cannot receive remote FCM push — test on EAS APK build."}
                  </Text>
                ) : null}
              </View>

              <View style={styles.rowBetween}>
                <View style={{ flex: 1, minWidth: 0, marginRight: 12 }}>
                  <Text style={styles.rowTitle}>{sc.pushTitle}</Text>
                  <Text style={styles.subCaption}>{sc.pushSub}</Text>
                </View>
                <AppleSwitch
                  value={alertsEnabled}
                  onValueChange={handleToggleAlerts}
                  activeTrackColor={palette.accentColor}
                  accessibilityLabel={sc.pushTitle}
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
                      accessibilityLabel={sc.flagSunset}
                    />
                  </View>
                  <View style={styles.flagRow}>
                    <Text style={styles.flagLabel}>{sc.flagOffline}</Text>
                    <AppleSwitch
                      value={settings.alertOfflineDelay}
                      onValueChange={(v) => handleToggleServerAlertFlag("alertOfflineDelay", v)}
                      activeTrackColor={palette.accentColor}
                      accessibilityLabel={sc.flagOffline}
                    />
                  </View>
                  <View style={styles.flagRow}>
                    <Text style={styles.flagLabel}>{sc.flagPreMidnight}</Text>
                    <AppleSwitch
                      value={settings.alertPreMidnightWifi !== false}
                      onValueChange={(v) => handleToggleServerAlertFlag("alertPreMidnightWifi", v)}
                      activeTrackColor={palette.accentColor}
                      accessibilityLabel={sc.flagPreMidnight}
                    />
                  </View>
                  <View style={styles.flagRow}>
                    <Text style={styles.flagLabel}>{sc.flagMorning}</Text>
                    <AppleSwitch
                      value={settings.alertMorningYield}
                      onValueChange={(v) => handleToggleServerAlertFlag("alertMorningYield", v)}
                      activeTrackColor={palette.accentColor}
                      accessibilityLabel={sc.flagMorning}
                    />
                  </View>
                  <View style={styles.flagRow}>
                    <Text style={styles.flagLabel}>{sc.flagVoltage}</Text>
                    <AppleSwitch
                      value={settings.alertVoltageSpike}
                      onValueChange={(v) => handleToggleServerAlertFlag("alertVoltageSpike", v)}
                      activeTrackColor={palette.accentColor}
                      accessibilityLabel={sc.flagVoltage}
                    />
                  </View>
                  <View style={styles.flagRow}>
                    <Text style={styles.flagLabel}>{sc.flagUnderperf}</Text>
                    <AppleSwitch
                      value={Boolean(settings.alertUnderperformance)}
                      onValueChange={(v) => handleToggleServerAlertFlag("alertUnderperformance", v)}
                      activeTrackColor={palette.accentColor}
                      accessibilityLabel={sc.flagUnderperf}
                    />
                  </View>
                </View>
              ) : null}

              <View style={styles.testPushRow}>
                <SpringPressable
                  onPress={() => handleTestNotification(0)}
                  disabled={sendingTestPush || delayCountdownSec !== null}
                  style={[styles.testBtnPrimary, { backgroundColor: palette.accentColor }]}
                >
                  <Text style={styles.testBtnPrimaryText} numberOfLines={1}>
                    {sendingTestPush ? sc.sendingTest : sc.testNotif}
                  </Text>
                </SpringPressable>

                <SpringPressable
                  onPress={() => handleTestNotification(5)}
                  disabled={sendingTestPush || delayCountdownSec !== null}
                  style={styles.testBtnSecondary}
                >
                  <Text style={styles.testBtnSecondaryText} numberOfLines={1}>
                    {delayCountdownSec !== null
                      ? `${delayCountdownSec}s — Lock/Home`
                      : sc.testDelayedBtn}
                  </Text>
                </SpringPressable>
              </View>

              {delayCountdownSec !== null ? (
                <Text
                  style={[
                    styles.subCaption,
                    { color: palette.positiveColor, fontWeight: "700", marginTop: 6 },
                  ]}
                >
                  {sc.sendingDelayed}
                </Text>
              ) : null}

              <View style={styles.alertHistoryBox}>
                <Text style={styles.alertHistoryTitle}>{sc.alertHistoryCap}</Text>
                {alertHistory.length === 0 ? (
                  <Text style={styles.subCaption}>{sc.noAlertsYet}</Text>
                ) : (
                  alertHistory.slice(0, 6).map((item) => {
                    const isDelivered = item.receiptStatus === "delivered";
                    const isFailed =
                      item.receiptStatus === "failed" || item.deliveryStatus === "failed";
                    const statusLabel = isDelivered
                      ? isHi
                        ? "पहुँचा"
                        : "Delivered"
                      : isFailed
                      ? isHi
                        ? "फेल"
                        : "Failed"
                      : item.deliveryStatus === "no_devices"
                      ? isHi
                        ? "डिवाइस नहीं"
                        : "No device"
                      : isHi
                      ? "भेजा गया"
                      : "Sent";
                    const statusColor = isDelivered
                      ? palette.positiveColor
                      : isFailed
                      ? palette.dangerColor
                      : palette.textMuted;
                    return (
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
                          <Text style={[styles.alertItemTime, TABULAR_NUMS, { marginTop: 3 }]}>
                            {formatDateTimeIST(item.createdAtMs || item.createdAtIso || item.ymd)}
                          </Text>
                        </View>
                        <View style={styles.alertStatusCol}>
                          <Text style={[styles.alertStatusTag, { color: statusColor }]}>
                            {statusLabel}
                          </Text>
                        </View>
                      </View>
                    );
                  })
                )}
              </View>
            </View>
          ) : null}
        </View>

        {/* GROUP 3: LINKED WAAREE IDS (Accordion) */}
        <View style={styles.groupCard}>
          <SpringPressable
            onPress={() => toggleGroup("accounts")}
            accessibilityLabel={sc.secAccountsCap}
            accessibilityState={{ expanded: openGroup === "accounts" }}
            style={styles.groupHeaderRow}
          >
            <View
              style={[
                styles.groupIconWrap,
                {
                  backgroundColor: palette.isDark
                    ? "rgba(129, 140, 248, 0.18)"
                    : "#F5F3FF",
                },
              ]}
            >
              <Users size={16} color={palette.isDark ? "#A5B4FC" : "#6366F1"} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.groupTitle} numberOfLines={1}>
                {sc.secAccountsCap} ({accounts.length || 1})
              </Text>
              <Text style={styles.groupSub} numberOfLines={1}>
                {accounts.length > 0
                  ? accounts.map((a) => `@${a.username}`).join(" · ")
                  : sc.secAccountsSub}
              </Text>
            </View>
            <View style={{ transform: [{ rotate: openGroup === "accounts" ? "180deg" : "0deg" }] }}>
              <ChevronDown size={18} color={palette.textMuted} />
            </View>
          </SpringPressable>

          {openGroup === "accounts" ? (
            <View style={[styles.groupBody, { borderTopColor: palette.hairline }]}>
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
                      style={[
                        styles.accountRow,
                        { borderBottomColor: palette.hairline, flexDirection: "column", alignItems: "stretch" },
                      ]}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                        <Text style={[styles.accUser, { flex: 1 }]} numberOfLines={1}>
                          @{acc.username}
                        </Text>
                        {accounts.length > 1 && (
                          <SpringPressable onPress={() => handleUnlink(acc.id, acc.username)}>
                            <Text style={styles.unlinkText}>{sc.unlink}</Text>
                          </SpringPressable>
                        )}
                      </View>
                      {acc.plants.map((pl) => {
                        const isEditingName = renamingSid === pl.stationId;
                        return (
                          <View key={pl.stationId} style={{ marginTop: 6 }}>
                            {isEditingName ? (
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                <TextInput
                                  style={[styles.input, { flex: 1, height: 36, paddingVertical: 6 }]}
                                  value={renameDraft}
                                  onChangeText={setRenameDraft}
                                  placeholder={pl.plantName}
                                />
                                <SpringPressable
                                  onPress={() => void handleSaveRename(pl.stationId)}
                                  disabled={renamingBusy}
                                  style={[
                                    styles.lockActionPill,
                                    { backgroundColor: palette.accentColor, borderColor: palette.accentColor },
                                  ]}
                                >
                                  <Text style={[styles.editActionText, { color: palette.pillText }]}>
                                    {copy.common.save}
                                  </Text>
                                </SpringPressable>
                                <SpringPressable
                                  onPress={() => setRenamingSid(null)}
                                  style={styles.lockActionPill}
                                >
                                  <Text style={styles.lockCancelText}>{copy.common.cancel}</Text>
                                </SpringPressable>
                              </View>
                            ) : (
                              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                                <Text style={[styles.accPlants, TABULAR_NUMS, { flex: 1 }]} numberOfLines={1}>
                                  {pl.plantName} ({pl.capacityKwp} kWp)
                                </Text>
                                <SpringPressable
                                  onPress={() => {
                                    setRenamingSid(pl.stationId);
                                    setRenameDraft(pl.plantName);
                                  }}
                                >
                                  <Text style={[styles.actionLink, { color: palette.accentColor, fontSize: 12 }]}>
                                    {sc.renameBtn}
                                  </Text>
                                </SpringPressable>
                              </View>
                            )}
                          </View>
                        );
                      })}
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
          ) : null}
        </View>

        {/* GROUP 4: APP & ACCOUNT (Version, Export, Biometric Lock on Sign-In, Sign Out) */}
        <View style={styles.groupCard}>
          <SpringPressable
            onPress={() => toggleGroup("app")}
            accessibilityLabel={sc.secAppCap}
            accessibilityState={{ expanded: openGroup === "app" }}
            style={styles.groupHeaderRow}
          >
            <View
              style={[
                styles.groupIconWrap,
                {
                  backgroundColor: palette.isDark
                    ? "rgba(148, 163, 184, 0.16)"
                    : "#F1F5F9",
                },
              ]}
            >
              <UserCheck size={16} color={palette.textPrimary} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.groupTitle} numberOfLines={1}>
                {sc.secAppCap}
              </Text>
              <Text style={styles.groupSub} numberOfLines={1}>
                {sc.versionLabel} {otaInfo.appVersion} · {sc.exportPdf}
              </Text>
            </View>
            <View style={{ transform: [{ rotate: openGroup === "app" ? "180deg" : "0deg" }] }}>
              <ChevronDown size={18} color={palette.textMuted} />
            </View>
          </SpringPressable>

          {openGroup === "app" ? (
            <View style={[styles.groupBody, { borderTopColor: palette.hairline }]}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
                  <Text style={styles.rowTitle}>{sc.updatesCap}</Text>
                  <Text style={[styles.subCaption, TABULAR_NUMS]} numberOfLines={1}>
                    {sc.versionLabel} {otaInfo.appVersion}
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

              <View
                style={[
                  styles.bioInlineBlock,
                  { borderTopColor: palette.hairline, marginTop: 14, paddingTop: 14 },
                ]}
              >
                <Text style={styles.rowTitle}>{sc.exportPdf}</Text>
                <Text style={styles.subCaption}>{sc.exportPdfSub}</Text>
                <View style={styles.pdfBtnRow}>
                  {(
                    [
                      { period: "day", label: sc.exportPdfDaily },
                      { period: "week", label: sc.exportPdfWeekly },
                      { period: "month", label: sc.exportPdfMonthly },
                    ] as Array<{ period: SolarReportPeriod; label: string }>
                  ).map((item) => {
                    const busy = exportingPdfPeriod === item.period;
                    return (
                      <SpringPressable
                        key={item.period}
                        onPress={() => handleExportPdf(item.period)}
                        disabled={Boolean(exportingPdfPeriod)}
                        accessibilityRole="button"
                        accessibilityLabel={item.label}
                        style={[
                          styles.pdfPillBtn,
                          {
                            borderColor: palette.cardBorder,
                            backgroundColor: palette.inputBg,
                            opacity: exportingPdfPeriod && !busy ? 0.55 : 1,
                          },
                        ]}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color={palette.accentColor} />
                        ) : (
                          <Text style={[styles.pdfPillText, { color: palette.accentColor }]}>
                            {item.label}
                          </Text>
                        )}
                      </SpringPressable>
                    );
                  })}
                </View>
              </View>

              <View style={[styles.rowBetween, styles.bioInlineBlock, { borderTopColor: palette.hairline }]}>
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
                  accessibilityLabel={sc.bioTitle}
                />
              </View>

              <View style={styles.logoutSection}>
                <SpringPressable onPress={handleSoftSignOut} style={styles.softLogoutBtn}>
                  <Text style={styles.softLogoutText}>{sc.signOutKeep}</Text>
                </SpringPressable>
                <SpringPressable onPress={handleForgetSignOut} style={styles.forgetBtn}>
                  <Text style={[styles.forgetText, { color: palette.dangerColor }]}>{sc.forgetDevice}</Text>
                </SpringPressable>
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>
    );
});

const makeSettingsStyles = (palette: AtmospherePalette, lang: "en" | "hi") =>
  StyleSheet.create({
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
      borderColor: palette.cardBorder,
      backgroundColor: palette.cardBg,
      padding: 18,
      marginBottom: 12,
      shadowColor: palette.shadowColor,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: palette.isDark ? 0.2 : 0.04,
      shadowRadius: 10,
      elevation: 2,
    },
    groupCard: {
      borderRadius: 20,
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.cardBg,
      marginBottom: 10,
      overflow: "hidden",
      shadowColor: palette.shadowColor,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: palette.isDark ? 0.16 : 0.03,
      shadowRadius: 8,
      elevation: 1,
    },
    groupHeaderRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 15,
      paddingVertical: 14,
      gap: 11,
    },
    groupIconWrap: {
      width: 34,
      height: 34,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
    },
    groupTitle: {
      fontSize: 15,
      fontWeight: "700",
      color: palette.textPrimary,
      letterSpacing: -0.2,
    },
    groupSub: {
      fontSize: 11.5,
      fontWeight: "500",
      color: palette.textMuted,
      marginTop: 1.5,
    },
    groupBody: {
      paddingHorizontal: 15,
      paddingBottom: 16,
      paddingTop: 4,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    statusDotPill: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 99,
    },
    statusDotText: {
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 0.3,
    },
    notifDiagBox: {
      marginTop: 10,
      marginBottom: 14,
      padding: 11,
      borderRadius: 12,
      backgroundColor: palette.subSurfaceBg,
      borderWidth: 1,
      borderColor: palette.cardBorder,
      gap: 3,
    },
    diagRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    diagText: {
      fontSize: 12,
      fontWeight: "700",
      color: palette.textPrimary,
    },
    diagSub: {
      fontSize: 11,
      fontWeight: "500",
      color: palette.textMuted,
    },
    diagErrorText: {
      fontSize: 11,
      fontWeight: "600",
      color: palette.dangerColor,
      marginTop: 2,
    },
    diagWarnText: {
      fontSize: 11,
      fontWeight: "600",
      color: palette.isDark ? "#FCD34D" : "#B45309",
      marginTop: 2,
    },
    testPushRow: {
      flexDirection: "row",
      gap: 8,
      marginTop: 14,
    },
    testBtnPrimary: {
      flex: 1,
      height: 40,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 10,
    },
    testBtnPrimaryText: {
      color: palette.pillText,
      fontSize: 12.5,
      fontWeight: "700",
    },
    testBtnSecondary: {
      flex: 1.15,
      height: 40,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 8,
    },
    testBtnSecondaryText: {
      color: palette.textPrimary,
      fontSize: 12,
      fontWeight: "700",
    },
    alertStatusCol: {
      alignItems: "flex-end",
      justifyContent: "center",
    },
    alertStatusTag: {
      fontSize: 10.5,
      fontWeight: "700",
    },
    bioInlineBlock: {
      marginTop: 16,
      paddingTop: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    heroTopRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      marginBottom: 12,
    },
    heroPlantName: { fontSize: 16, fontWeight: "800", color: palette.textPrimary, flex: 1, minWidth: 0 },
    heroLocBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 99,
      backgroundColor: palette.subSurfaceBg,
      maxWidth: "46%",
    },
    heroLocText: { fontSize: 11, fontWeight: "600", color: palette.textSecondary, flexShrink: 1 },
    heroColsRow: {
      flexDirection: "row",
      alignItems: "stretch",
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.hairline,
    },
    heroCol: { flex: 1, minWidth: 0, paddingHorizontal: 4, gap: 2 },
    heroColLabel: { fontSize: 9.5, fontWeight: "700", letterSpacing: 0.4, color: palette.textMuted },
    heroColVal: { fontSize: 16.5, fontWeight: "800", color: palette.textPrimary },
    colDivider: { width: StyleSheet.hairlineWidth, backgroundColor: palette.hairline, marginVertical: 2 },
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
    eyebrow: { fontSize: 10.5, fontWeight: "800", letterSpacing: 0.7, color: palette.textMuted },
    savedChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 99,
      backgroundColor: palette.isDark ? "rgba(52, 211, 153, 0.16)" : "rgba(5, 150, 105, 0.12)",
    },
    savedChipText: { fontSize: 10.5, fontWeight: "700", color: palette.positiveColor },
    lockActionPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 99,
      backgroundColor: palette.inputBg,
      borderWidth: 1,
      borderColor: palette.cardBorder,
    },
    lockActionPillCancel: { backgroundColor: palette.subSurfaceBg },
    editActionText: { fontSize: 11.5, fontWeight: "700" },
    lockCancelText: { fontSize: 11.5, fontWeight: "700", color: palette.textMuted },
    quadGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: 14 },
    quadCell: { width: "50%", paddingRight: 10 },
    kvLabel: { fontSize: 11, fontWeight: "600", color: palette.textMuted, marginBottom: 2 },
    kvVal: { fontSize: 15, fontWeight: "700", color: palette.textPrimary },
    editPanel: { gap: 12 },
    inputRow: { flexDirection: "row", gap: 10 },
    inputCol: { flex: 1, minWidth: 0 },
    inputLabel: { fontSize: 11.5, fontWeight: "600", color: palette.textMuted, marginBottom: 5 },
    input: {
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
      color: palette.textPrimary,
      borderRadius: 12,
      height: 44,
      paddingHorizontal: 12,
      fontSize: 15,
      ...fontRole(lang, "bold"),
    },
    readonlyBox: {
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.subSurfaceBg,
      borderRadius: 12,
      height: 44,
      paddingHorizontal: 12,
    },
    readonlyBoxText: { fontSize: 14.5, fontWeight: "700", color: palette.textSecondary },
    stepperBox: {
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
      borderRadius: 12,
      height: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 6,
    },
    stepMiniBtn: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
    stepMiniChar: { fontSize: 18, fontWeight: "600", color: palette.textPrimary },
    stepMiniVal: { fontSize: 13.5, fontWeight: "700", color: palette.textPrimary },
    mountRow: { flexDirection: "row", gap: 8 },
    mountChip: {
      flex: 1,
      height: 40,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
      alignItems: "center",
      justifyContent: "center",
    },
    mountChipText: { fontSize: 12.5, fontWeight: "700", color: palette.textPrimary },
    savePrimaryBtn: {
      marginTop: 4,
      height: 44,
      borderRadius: 13,
      alignItems: "center",
      justifyContent: "center",
    },
    savePrimaryText: { color: palette.pillText, fontSize: 13.5, fontWeight: "700" },
    locLockedRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
    locCurrentName: { fontSize: 14.5, fontWeight: "700", color: palette.textPrimary, flexShrink: 1 },
    locCoords: { fontSize: 12, fontWeight: "500", color: palette.textMuted },
    locSearchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    locInputWrap: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
      borderRadius: 12,
      height: 44,
      paddingHorizontal: 11,
    },
    locInput: { flex: 1, fontSize: 13.5, color: palette.textPrimary, ...fontRole(lang, "semibold") },
    locLookupBtn: {
      height: 44,
      paddingHorizontal: 14,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    locLookupBtnText: { color: palette.pillText, fontSize: 12.5, fontWeight: "700" },
    rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
    rowTitle: { fontSize: 15, fontWeight: "700", color: palette.textPrimary },
    subCaption: { fontSize: 12, color: palette.textMuted, marginTop: 2, lineHeight: 17 },
    actionLink: { fontSize: 13, fontWeight: "700" },
    washQuickRow: { flexDirection: "row", gap: 6 },
    washChipBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
    },
    washChipText: { fontSize: 11.5, fontWeight: "700", color: palette.textPrimary },
    washList: { marginTop: 12 },
    washEventRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 9,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    washDateText: { fontSize: 13.5, fontWeight: "700", color: palette.textPrimary },
    washNoteText: { fontSize: 11.5, color: palette.textMuted, marginTop: 1 },
    deleteWashBtn: { padding: 6 },
    accountRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    accUser: { fontSize: 14.5, fontWeight: "700", color: palette.textPrimary },
    accPlants: { fontSize: 12, color: palette.textMuted, marginTop: 2 },
    unlinkText: { fontSize: 12.5, fontWeight: "600", color: palette.dangerColor, marginLeft: 10 },
    connResultText: { fontSize: 12, fontWeight: "600", marginTop: 8 },
    addAccountWrap: { marginTop: 14, borderRadius: 14, overflow: "hidden" },
    addAccountBtn: { height: 46, alignItems: "center", justifyContent: "center" },
    addAccountText: { color: palette.pillText, fontSize: 13.5, fontWeight: "700" },
    serverFlagsList: { marginTop: 14, gap: 12 },
    flagRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
    flagLabel: { fontSize: 13, fontWeight: "600", color: palette.textSecondary, flex: 1, minWidth: 0 },
    pdfBtnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
    pdfPillBtn: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 11,
      borderWidth: 1,
      minHeight: 36,
      alignItems: "center",
      justifyContent: "center",
    },
    pdfPillText: { fontSize: 12.5, fontWeight: "700" },
    alertHistoryBox: { marginTop: 16, gap: 6 },
    alertHistoryTitle: { fontSize: 12, fontWeight: "700", color: palette.textSecondary, marginBottom: 2 },
    alertHistoryRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: 10,
      paddingTop: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    alertItemTitle: { fontSize: 12.5, fontWeight: "700", color: palette.textPrimary },
    alertItemBody: { fontSize: 11.5, color: palette.textMuted, marginTop: 2, lineHeight: 16 },
    alertItemTime: { fontSize: 10.5, fontWeight: "600", color: palette.textMuted },
    skyStrip: { flexDirection: "row", gap: 8, paddingVertical: 2 },
    skyChip: {
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
    },
    skyChipText: { fontSize: 12, fontWeight: "600", color: palette.textPrimary },
    logoutSection: { paddingTop: 24, gap: 12 },
    softLogoutBtn: {
      height: 48,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
      alignItems: "center",
      justifyContent: "center",
    },
    softLogoutText: { fontSize: 14, fontWeight: "700", color: palette.textPrimary },
    forgetBtn: { height: 44, alignItems: "center", justifyContent: "center" },
    forgetText: { fontSize: 13.5, fontWeight: "600" },
  });
