import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import {
  Activity,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Droplets,
  FileText,
  IndianRupee,
  MapPin,
  Pencil,
  Search,
  Sliders,
  SunMedium,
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
import { useSolarActions, useSolarMeta, useSolarOverview } from "../context/SolarAppContext";
import {
  TabBackInterceptorGate,
  TabFocusObserver,
  TabScrollToTopGate,
} from "../context/TabActiveContext";
import {
  OtaManualStatus,
  checkAndApplyOTAUpdate,
  getOTAUpdateInfo,
} from "../services/otaUpdateService";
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
  IosRowPressable,
  scrollAnimatedToTop,
  SpringPressable,
} from "../components/AppleMotion";
import { AnimatedBottomSheet } from "../components/AnimatedBottomSheet";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { ShimmerHost, SkeletonBox } from "../components/SkeletonBox";
import { showSolarToast } from "../components/SolarToastHud";
import {
  AtmospherePalette,
  FIXED_LIGHT_TAB_PALETTE,
  fontRole,
  getTabTopPadding,
  UX_SPACE,
} from "../theme/solarTheme";
import { formatDateTimeIST, getTodayIstParts } from "../utils/indianFormat";

function formatPlantDisplayName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Solar Plant";
  return /^[a-z]/.test(trimmed)
    ? `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`
    : trimmed;
}

type EditableSectionKey = "location" | "plant" | "savings" | "capital" | "wash" | null;
type ActiveSheetKey =
  | "location"
  | "plant"
  | "savings"
  | "capital"
  | "wash"
  | "pushDiag"
  | "rename"
  | null;

export interface PendingSettingsAction {
  stationId?: string;
  sheet: "location" | "capital";
  seq: number;
}

interface SettingsScreenProps {
  onOpenContextSwitcher?: () => void;
  onOpenLinkAccount: () => void;
  pendingAction?: PendingSettingsAction | null;
  onConsumePendingAction?: () => void;
}

type SettingsStyles = ReturnType<typeof makeSettingsStyles>;

interface SettingSummaryRowProps {
  Icon: React.ComponentType<{ size?: number; color?: string }>;
  iconColor: string;
  title: string;
  valueText: string;
  valueColor?: string;
  badgeText?: string;
  badgeAmber?: boolean;
  savedChipLabel?: string;
  isSaved?: boolean;
  showDivider?: boolean;
  palette: AtmospherePalette;
  styles: SettingsStyles;
  onPress: () => void;
}

const SettingSummaryRow: React.FC<SettingSummaryRowProps> = ({
  Icon,
  iconColor,
  title,
  valueText,
  valueColor,
  badgeText,
  badgeAmber = false,
  savedChipLabel,
  isSaved = false,
  showDivider = true,
  palette,
  styles,
  onPress,
}) => (
  <IosRowPressable
    onPress={onPress}
    style={[
      styles.summaryRow,
      showDivider && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.hairline },
    ]}
  >
    <View style={styles.bareRowIcon}>
      <Icon size={18} color={iconColor} />
    </View>
    <View style={styles.summaryRowMid}>
      <View style={styles.summaryTitleLine}>
        <Text style={styles.summaryRowTitle} numberOfLines={2}>
          {title}
        </Text>
        {isSaved && savedChipLabel ? (
          <View style={styles.savedChip}>
            <Check size={10} color={palette.positiveColor} />
            <Text style={styles.savedChipText}>{savedChipLabel}</Text>
          </View>
        ) : null}
      </View>
      <Text
        style={[
          styles.summaryRowSub,
          valueColor ? { color: valueColor } : null,
          badgeAmber && { color: palette.isDark ? "#FCD34D" : "#B45309", fontWeight: "500" },
        ]}
        numberOfLines={1}
      >
        {badgeText ? badgeText : valueText}
      </Text>
    </View>
    <ChevronRight size={17} color="#C7C7CC" />
  </IosRowPressable>
);

export const SettingsScreen: React.FC<SettingsScreenProps> = React.memo(
  ({ onOpenContextSwitcher, onOpenLinkAccount, pendingAction, onConsumePendingAction }) => {
  const {
    user,
    activeContext,
    hasOverview,
    dataVersion,
    isForeground,
  } = useSolarMeta();
  const overview = useSolarOverview();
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
  const palette = FIXED_LIGHT_TAB_PALETTE;
  const styles = useMemo(() => makeSettingsStyles(palette, lang), [palette, lang]);
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const sheetScrollMaxH = Math.min(480, Math.round((windowHeight || 780) * 0.62));
  const savingsSheetScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const capitalSheetScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const plantSheetScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const washSheetScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const scrollSheetTo = useCallback(
    (ref: React.RefObject<React.ComponentRef<typeof ScrollView> | null>, y: number) => {
      setTimeout(() => {
        ref.current?.scrollTo({ y: Math.max(0, y), animated: true });
      }, 90);
    },
    []
  );

  const scrollRef = useRef<any>(null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState(false);
  const isHeaderCollapsedRef = useRef(false);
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

  const [settings, setSettings] = useState<AppSettingsPayload | null>(() =>
    solarClient.readMemCache<AppSettingsPayload>("settings")
  );
  const [activeSheet, setActiveSheet] = useState<ActiveSheetKey>(null);
  const [savingSection, setSavingSection] = useState<EditableSectionKey>(null);
  const [savedSection, setSavedSection] = useState<EditableSectionKey>(null);

  // Draft form state (always hydrated fresh from latest saved `settings` when opening a sheet)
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
  const [showAdvancedSavingFields, setShowAdvancedSavingFields] = useState(false);

  const [washTriggerDraft, setWashTriggerDraft] = useState(7);
  const [offlineDelayDraft, setOfflineDelayDraft] = useState(30);

  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [alertHistory, setAlertHistory] = useState<AlertHistoryEntry[]>([]);
  const [serverDevicesCount, setServerDevicesCount] = useState(0);
  const [lastAutoTickIso, setLastAutoTickIso] = useState<string | null>(null);
  const [lastPushError, setLastPushError] = useState<{
    atIso: string;
    error: string;
    message: string;
  } | null>(null);
  const [notifDiag, setNotifDiag] = useState<{
    permissionGranted: boolean;
    isExpoGo: boolean;
    hasSavedToken: boolean;
  } | null>(null);
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [delayCountdownSec, setDelayCountdownSec] = useState<number | null>(null);
  const [alertPrefsOpen, setAlertPrefsOpen] = useState<boolean>(false);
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
      const settingsPromise = solarClient.getSettings(targetSid).then((s) => {
        if (s) {
          setSettings(s);
          if (activeSheet === null) syncDraftsFromSettings(s);
        }
      });
      const diagPromise = Promise.all([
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
      return Promise.all([settingsPromise, diagPromise]);
    },
    [editScopeSid, activeSheet, syncDraftsFromSettings]
  );

  const handlePullRefresh = useCallback(async () => {
    setPullRefreshing(true);
    triggerHaptic("light");
    try {
      await Promise.all([invalidateAndSyncAll(true), refreshSettingsMeta()]);
      triggerHaptic("success");
      showSolarToast({
        message: isHi ? "सेटिंग्स अपडेट हुईं" : "Settings synced",
        tone: "success",
        durationMs: 2000,
      });
    } catch {
      triggerHaptic("error");
    } finally {
      setPullRefreshing(false);
    }
  }, [invalidateAndSyncAll, refreshSettingsMeta, isHi]);

  const handleSelectEditScope = useCallback(
    (nextScope: string) => {
      triggerHaptic("light");
      setActiveSheet(null);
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

  const prevGlobalCtxRef = useRef<string>(activeContext);
  useEffect(() => {
    if (prevGlobalCtxRef.current === activeContext) return;
    prevGlobalCtxRef.current = activeContext;
    if (isMultiPlant) {
      const nextScope = activeContext === "combined" ? "global" : activeContext;
      if (nextScope !== editScopeSid) {
        setEditScopeSid(nextScope);
        refreshSettingsMeta(nextScope);
      }
    }
  }, [activeContext, isMultiPlant, editScopeSid, refreshSettingsMeta]);

  const handleTabFocus = useCallback(() => {
    const versionBehind = lastSyncedVersionRef.current !== dataVersion;
    if (versionBehind || Date.now() - lastMetaFetchRef.current > 35000) {
      refreshSettingsMeta();
    }
  }, [dataVersion, refreshSettingsMeta]);

  const markSectionSaved = useCallback(
    (sec: EditableSectionKey) => {
      setSavedSection(sec);
      showSolarToast({
        message: isHi ? "सेटिंग्स सेव हो गईं" : "Settings saved",
        tone: "success",
        durationMs: 2100,
      });
      setTimeout(() => {
        setSavedSection((curr) => (curr === sec ? null : curr));
      }, 3500);
    },
    [isHi]
  );

  const openEditorSheet = useCallback(
    (sheet: Exclude<ActiveSheetKey, null>) => {
      if (!settings && sheet !== "pushDiag" && sheet !== "rename") return;
      if (settings) syncDraftsFromSettings(settings);
      setLocQuery("");
      setLocStatus(null);
      setShowAdvancedSavingFields(false);
      setActiveSheet(sheet);
    },
    [settings, syncDraftsFromSettings]
  );

  const handleOpenPendingSetup = useCallback(
    async (stationId: string, sheet: "location" | "capital") => {
      triggerHaptic("light");
      setEditScopeSid(stationId);
      const fresh = await solarClient.getSettings(stationId !== "global" ? stationId : undefined);
      if (fresh) {
        setSettings(fresh);
        syncDraftsFromSettings(fresh);
      }
      setLocQuery("");
      setLocStatus(null);
      setActiveSheet(sheet);
    },
    [syncDraftsFromSettings]
  );

  const lastHandledActionSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!pendingAction || pendingAction.seq === lastHandledActionSeqRef.current) return;
    lastHandledActionSeqRef.current = pendingAction.seq;
    const rawSid = pendingAction.stationId;
    const fallbackSid = user.plants?.[0]?.stationId || "global";
    const targetSid = isMultiPlant
      ? rawSid && rawSid !== "combined"
        ? rawSid
        : fallbackSid
      : "global";
    const raf = requestAnimationFrame(() => {
      void handleOpenPendingSetup(targetSid, pendingAction.sheet);
      onConsumePendingAction?.();
    });
    return () => cancelAnimationFrame(raf);
  }, [
    pendingAction,
    isMultiPlant,
    user.plants,
    user.stationId,
    handleOpenPendingSetup,
    onConsumePendingAction,
  ]);

  const closeActiveSheet = useCallback(() => {
    triggerHaptic("light");
    if (settings) syncDraftsFromSettings(settings);
    setLocStatus(null);
    setActiveSheet(null);
  }, [settings, syncDraftsFromSettings]);

  const commitPartialSettings = useCallback(
    async (sec: Exclude<EditableSectionKey, null>, partial: Partial<AppSettingsPayload>) => {
      setSavingSection(sec);
      const targetSid = isMultiPlant && editScopeSid !== "global" ? editScopeSid : undefined;
      const updated = await solarClient.updateSettings(partial, targetSid);
      setSavingSection(null);
      if (updated) {
        setSettings(updated);
        syncDraftsFromSettings(updated);
        setActiveSheet(null);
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
  }, [
    plantNameDraft,
    dcCapDraft,
    acCapDraft,
    tiltDraft,
    azimuthDraft,
    mountingDraft,
    isHi,
    commitPartialSettings,
  ]);

  const handleSaveSavingsOptions = useCallback(async () => {
    const tariff = parseFloat(tariffDraft);
    const escalation = parseFloat(escalationDraft);
    const co2Factor = parseFloat(co2FactorDraft);

    if (!Number.isFinite(tariff) || tariff < 0.5) {
      Alert.alert(
        isHi ? "सही रेट डालें" : "Check Electricity Rate",
        isHi
          ? "1 यूनिट का सही रेट ₹ में डालें (जैसे ₹7.35)।"
          : "Enter a valid rate in ₹ per unit (e.g. ₹7.35)."
      );
      return;
    }

    const partial: Partial<AppSettingsPayload> = {
      tariffPerKwh: parseFloat(Math.min(40, Math.max(0.5, tariff)).toFixed(2)),
      billingCycleDay: Math.max(1, Math.min(28, billingDayDraft)),
      ...(Number.isFinite(escalation) && escalation >= 0
        ? { tariffEscalationPct: parseFloat(Math.min(20, escalation).toFixed(1)) }
        : {}),
      ...(Number.isFinite(co2Factor) && co2Factor >= 0.2
        ? { co2KgPerKwh: parseFloat(Math.min(1.5, co2Factor).toFixed(2)) }
        : {}),
    };

    await commitPartialSettings("savings", partial);
  }, [tariffDraft, billingDayDraft, escalationDraft, co2FactorDraft, isHi, commitPartialSettings]);

  const handleSaveCapitalCost = useCallback(async () => {
    const sysCost = parseFloat(sysCostDraft);
    const subsidy = parseFloat(subsidyDraft);
    if (!Number.isFinite(sysCost) || sysCost < 1000) {
      Alert.alert(
        isHi ? "सही लागत लिखें" : "Check System Cost",
        isHi ? "कम से कम ₹1,000 या वास्तविक सोलर लागत लिखें।" : "Enter total installation cost in ₹ (at least ₹1,000)."
      );
      return;
    }
    const partial: Partial<AppSettingsPayload> = {
      systemCost: Math.round(Math.min(100000000, sysCost)),
      govtSubsidyInr:
        Number.isFinite(subsidy) && subsidy >= 0
          ? Math.round(Math.min(50000000, subsidy))
          : 0,
    };
    await commitPartialSettings("capital", partial);
  }, [sysCostDraft, subsidyDraft, isHi, commitPartialSettings]);

  const handleSaveWashThresholds = useCallback(async () => {
    const washCost = parseFloat(washCostDraft);
    await commitPartialSettings("wash", {
      washRecommendPct: parseFloat(Math.min(25, Math.max(1, washTriggerDraft)).toFixed(1)),
      offlineDelayMinutes: Math.round(Math.min(240, Math.max(5, offlineDelayDraft))),
      ...(Number.isFinite(washCost) && washCost >= 0
        ? { panelWashCostInr: Math.round(Math.min(50000, washCost)) }
        : {}),
    });
  }, [washTriggerDraft, offlineDelayDraft, washCostDraft, commitPartialSettings]);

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

  const handleTestNotification = useCallback(
    async (delaySec = 0) => {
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
    },
    [sendingTestPush, delayCountdownSec, lang, activeContext, isHi]
  );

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
            onSuccessHaptic: () => {
              triggerHaptic("success");
              showSolarToast({
                message: isHi ? "PDF रिपोर्ट सेव हो गई" : "PDF report saved",
                tone: "success",
                durationMs: 2200,
              });
            },
          }
        );
      } finally {
        setExportingPdfPeriod(null);
      }
    },
    [activeContext, exportingPdfPeriod, lang, isHi]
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
                setEditScopeSid("global");
                updateUserProfile(res.user);
                void invalidateAndSyncAll(true);
                showSolarToast({
                  message: isHi ? "आईडी हटाई गई" : "Account removed",
                  tone: "info",
                  durationMs: 2200,
                });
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
    [updateUserProfile, invalidateAndSyncAll, isHi, copy.common.cancel]
  );

  const handleSaveRename = useCallback(async () => {
    if (!renamingSid) return;
    const trimmed = renameDraft.trim();
    if (!trimmed || renamingBusy) return;
    setRenamingBusy(true);
    const res = await solarClient.renamePlant(renamingSid, trimmed);
    setRenamingBusy(false);
    if (res.ok) {
      triggerHaptic("success");
      setRenamingSid(null);
      setActiveSheet(null);
      if (res.user) updateUserProfile(res.user);
      void invalidateAndSyncAll(true);
      refreshSettingsMeta();
      showSolarToast({
        message: isHi ? "नाम अपडेट हुआ" : "Plant renamed",
        tone: "success",
        durationMs: 2100,
      });
    } else {
      Alert.alert(copy.common.syncError, res.error || "Could not rename.");
    }
  }, [
    renamingSid,
    renameDraft,
    renamingBusy,
    updateUserProfile,
    invalidateAndSyncAll,
    refreshSettingsMeta,
    isHi,
    copy.common.syncError,
  ]);

  const toggleAlertPrefs = useCallback(() => {
    triggerHaptic("light");
    configureNextEase("spring");
    setAlertPrefsOpen((v) => !v);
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
  const draftNetCapex =
    Number.isFinite(draftCostParsed) && draftCostParsed > 0
      ? Math.max(0, Math.round(draftCostParsed - (parseFloat(subsidyDraft) || 0)))
      : null;

  const dcParsed = parseFloat(dcCapDraft);
  const acParsed = parseFloat(acCapDraft);
  const dcAcRatio =
    Number.isFinite(dcParsed) && Number.isFinite(acParsed) && acParsed > 0
      ? (dcParsed / acParsed).toFixed(2)
      : null;

  const pushHealthy = alertsEnabled && notifDiag?.permissionGranted && serverDevicesCount > 0;
  const headerTitle = formatPlantDisplayName(
    overview?.meta?.plantName || settings?.plantDisplayName || cachedOverviewMeta?.plantName || user.plantName || "Solar Plant"
  );
  const isMultiSystem = (user.plants?.length ?? 1) >= 2;
  const statusDotColor =
    overview?.meta?.dataState === "ESTIMATED" || overview?.meta?.dataState === "CACHED"
      ? "#FBBF24"
      : "#10B981";
  const topPad = getTabTopPadding(insets.top);
  const headerSolidEnd = topPad + 44;
  const headerBackdropHeight = headerSolidEnd + 20;
  const headerSolidLocation = Number((headerSolidEnd / headerBackdropHeight).toFixed(3));
  const headerMistOpacity = scrollY.interpolate({
    inputRange: [10, 46],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });

  return (
    <>
      <View style={styles.screenRoot}>
        <TabFocusObserver onFocus={handleTabFocus} />
        <TabBackInterceptorGate
          enabled={activeSheet !== null}
          register={registerBackInterceptor}
          onBack={() => {
            closeActiveSheet();
            return true;
          }}
        />
        <TabScrollToTopGate tabId="settings" onScrollTop={handleScrollTop} />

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
                {isHeaderCollapsed ? `${sc.title} · ${headerTitle}` : headerTitle}
              </Animated.Text>
              {isMultiSystem ? <ChevronDown size={13} color="#475569" strokeWidth={2.2} /> : null}
            </SpringPressable>

            <LanguageSwitchPill compact isDark={false} />
          </View>
        </View>

        <Animated.ScrollView
          ref={scrollRef}
          style={styles.container}
          contentContainerStyle={[styles.content, { paddingTop: topPad + 48 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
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
              {sc.title}
            </Text>
            <Text numeric style={styles.subtitleLine} numberOfLines={1}>
              @{user.username}
            </Text>
          </Animated.View>

          {/* Clear Top Scope Switcher ONLY when 2+ plants linked */}
          {isMultiPlant && user.plants ? (
            <View style={styles.scopeBarWrap}>
              <Text style={styles.sectionGroupTitle}>{sc.editScopeTitle}</Text>
              <AppleSegmentedControl
                options={[
                  { id: "global", label: sc.globalScope },
                  ...user.plants.slice(0, 3).map((pl, idx) => ({
                    id: pl.stationId,
                    label: `ID ${idx + 1}: ${formatPlantDisplayName(pl.plantName)}${
                      pl.setupStatus && !pl.setupStatus.isFullyConfigured ? " · !" : ""
                    }`,
                  })),
                ]}
                selectedId={editScopeSid}
                onSelect={handleSelectEditScope}
                isDark={false}
              />
              {editScopeSid === "global" ? (
                <Text style={styles.subCaption}>{sc.globalScopeHint}</Text>
              ) : null}
            </View>
          ) : null}

          <ShimmerHost isDark={false} active={!settings && isForeground}>
            {/* Unified Borderless Identity Hero Card */}
            <View style={styles.heroCard}>
              <View style={styles.heroTopRow}>
                <Text style={styles.heroPlantName} numberOfLines={1}>
                  {formatPlantDisplayName(
                    settings?.plantDisplayName || cachedOverviewMeta?.plantName || user.plantName || "Solar Plant"
                  )}
                </Text>
                <SpringPressable
                  onPress={() => openEditorSheet("location")}
                  style={[
                    styles.heroLocBadge,
                    settings?.locationConfigured === false && styles.heroLocBadgeAmber,
                  ]}
                >
                  <MapPin
                    size={12}
                    color={settings?.locationConfigured === false ? "#D97706" : "#2563EB"}
                  />
                  <Text
                    style={[
                      styles.heroLocText,
                      settings?.locationConfigured === false && { color: "#B45309" },
                    ]}
                    numberOfLines={1}
                  >
                    {settings?.plantLocation?.name || cachedOverviewMeta?.location || (isHi ? "भारत" : "India")}
                  </Text>
                </SpringPressable>
              </View>

              <View style={styles.heroDockDivider} />

              <View style={styles.heroColsBox}>
                <View style={styles.heroCol}>
                  <Text style={styles.heroColLabel} numberOfLines={1}>
                    {sc.dcPanelsLabel}
                  </Text>
                  {!settings ? (
                    <SkeletonBox width={64} height={20} borderRadius={5} />
                  ) : (
                    <Text numeric style={styles.heroColVal} numberOfLines={1}>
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
                    <Text numeric style={[styles.heroColVal, { color: "#059669" }]} numberOfLines={1}>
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
                  ) : savedNetCapex != null ? (
                    <Text numeric style={styles.heroColVal} numberOfLines={1}>
                      ₹{savedNetCapex.toLocaleString("en-IN")}
                    </Text>
                  ) : (
                    <Text
                      style={[styles.heroColVal, { fontSize: 13.5, color: "#B45309" }]}
                      numberOfLines={1}
                    >
                      {sc.costNotSet}
                    </Text>
                  )}
                </View>
              </View>
            </View>

            {/* Goal-Gradient Setup Checklist when any linked plant lacks location or cost */}
            {(() => {
              const pendingPlant = (user.plants || []).find(
                (pl) => pl.setupStatus && !pl.setupStatus.isFullyConfigured
              );
              if (!pendingPlant) return null;
              const st = pendingPlant.setupStatus!;
              const locDone = Boolean(st.locationConfigured);
              const finDone = Boolean(st.financialsConfigured);
              const doneSteps = 1 + (locDone ? 1 : 0) + (finDone ? 1 : 0);
              const pct = Math.round((doneSteps / 3) * 100);
              const targetSheet: "location" | "capital" = !locDone ? "location" : "capital";
              return (
                <View style={styles.setupCard}>
                  <View style={styles.heroTopRow}>
                    <Text style={styles.setupEyebrow} numberOfLines={1}>
                      {isHi ? `सेटअप बाकी · ${pct}%` : `Setup Progress · ${pct}%`}
                    </Text>
                    <SpringPressable
                      onPress={() => void handleOpenPendingSetup(pendingPlant.stationId, targetSheet)}
                      style={styles.setupFinishBtn}
                    >
                      <Text style={styles.setupFinishText}>
                        {isHi ? "सेट करें" : "Finish Setup"}
                      </Text>
                      <ChevronRight size={13} color="#FFFFFF" strokeWidth={2.4} />
                    </SpringPressable>
                  </View>
                  <Text style={[styles.heroPlantName, { marginTop: 2 }]} numberOfLines={1}>
                    {formatPlantDisplayName(pendingPlant.plantName)}
                  </Text>
                  <View style={styles.setupBarTrack}>
                    <View style={[styles.setupBarFill, { width: `${pct}%` }]} />
                  </View>
                  <Text style={styles.setupStepsLine}>
                    1. Waaree ✓ · 2. {locDone ? "Location ✓" : "Location needed"} · 3.{" "}
                    {finDone ? "Cost ✓" : "Cost needed"}
                  </Text>
                </View>
              );
            })()}

            {/* SECTION 1: SYSTEM & BILLING INSET GROUPED LIST */}
            <Text style={styles.sectionGroupTitle}>{sc.secSystemCap}</Text>
            <View style={styles.groupCard}>
              {!settings ? (
                <View style={{ padding: 16, gap: 12 }}>
                  <SkeletonBox width="100%" height={42} borderRadius={10} />
                  <SkeletonBox width="100%" height={42} borderRadius={10} />
                  <SkeletonBox width="100%" height={42} borderRadius={10} />
                </View>
              ) : (
                <>
                  <SettingSummaryRow
                    Icon={IndianRupee}
                    iconColor="#059669"
                    title={sc.savingOptsCap}
                    valueText={`₹${settings.tariffPerKwh.toFixed(2)}/kWh · ${sc.dayPrefix} ${settings.billingCycleDay}`}
                    valueColor="#059669"
                    isSaved={savedSection === "savings"}
                    savedChipLabel={sc.savedInline}
                    palette={palette}
                    styles={styles}
                    onPress={() => openEditorSheet("savings")}
                  />

                  <SettingSummaryRow
                    Icon={Sliders}
                    iconColor="#D97706"
                    title={sc.sysCostLabel.replace(/\s*\(₹\)$/, "")}
                    valueText={
                      savedNetCapex != null
                        ? `₹${savedNetCapex.toLocaleString("en-IN")} (${sc.netInvLabel})`
                        : sc.costNotSet
                    }
                    badgeAmber={!savedFinancialsOk}
                    isSaved={savedSection === "capital"}
                    savedChipLabel={sc.savedInline}
                    palette={palette}
                    styles={styles}
                    onPress={() => openEditorSheet("capital")}
                  />

                  <SettingSummaryRow
                    Icon={SunMedium}
                    iconColor="#2563EB"
                    title={sc.plantFinCap}
                    valueText={`${settings.dcCapacityKwp.toFixed(2)} kWp · ${(settings.arrayTiltDeg ?? 26.5).toFixed(1)}° · ${
                      settings.mountingType === "flush_rcc" ? sc.mountRoof : sc.mountOpen
                    }`}
                    isSaved={savedSection === "plant"}
                    savedChipLabel={sc.savedInline}
                    palette={palette}
                    styles={styles}
                    onPress={() => openEditorSheet("plant")}
                  />

                  <SettingSummaryRow
                    Icon={MapPin}
                    iconColor="#059669"
                    title={sc.locCap}
                    valueText={
                      settings.locationConfigured === false
                        ? sc.locNotSet
                        : `${settings.plantLocation?.name || "Solar Site"} (${Number(
                            settings.plantLocation?.lat || 0
                          ).toFixed(2)}°N, ${Number(settings.plantLocation?.lon || 0).toFixed(2)}°E)`
                    }
                    badgeAmber={settings.locationConfigured === false}
                    isSaved={savedSection === "location"}
                    savedChipLabel={sc.savedInline}
                    palette={palette}
                    styles={styles}
                    onPress={() => openEditorSheet("location")}
                  />

                  <SettingSummaryRow
                    Icon={Droplets}
                    iconColor="#4F46E5"
                    title={sc.washCap}
                    valueText={`${settings.washRecommendPct.toFixed(1)}% · ${settings.offlineDelayMinutes} min · ₹${Math.round(
                      settings.panelWashCostInr ?? 0
                    ).toLocaleString("en-IN")}`}
                    showDivider={false}
                    isSaved={savedSection === "wash"}
                    savedChipLabel={sc.savedInline}
                    palette={palette}
                    styles={styles}
                    onPress={() => openEditorSheet("wash")}
                  />
                </>
              )}
            </View>
          </ShimmerHost>

          {/* SECTION 2: ALERTS & NOTIFICATIONS INSET GROUPED LIST */}
          <View style={styles.sectionHeaderInline}>
            <Text style={styles.sectionGroupTitleInline}>{sc.secAlertsCap}</Text>
            <Text
              style={[
                styles.statusInlineText,
                { color: pushHealthy ? "#059669" : "#B45309" },
              ]}
            >
              {pushHealthy ? "ON" : "Check"}
            </Text>
          </View>
          <View style={styles.groupCard}>
            <View style={[styles.iosRow, styles.rowBottomBorder]}>
              <View style={styles.bareRowIcon}>
                <Bell size={18} color="#2563EB" />
              </View>
              <View style={styles.summaryRowMid}>
                <Text style={styles.rowTitle}>{sc.pushTitle}</Text>
                <Text style={styles.subCaption}>{sc.pushSub}</Text>
              </View>
              <AppleSwitch
                value={alertsEnabled}
                onValueChange={handleToggleAlerts}
                activeTrackColor="#2563EB"
                accessibilityLabel={sc.pushTitle}
              />
            </View>

            {settings ? (
              <>
                <IosRowPressable
                  onPress={toggleAlertPrefs}
                  accessibilityState={{ expanded: alertPrefsOpen }}
                  style={[styles.iosRow, styles.rowBottomBorder]}
                >
                  <View style={styles.bareRowIcon} />
                  <View style={styles.summaryRowMid}>
                    <Text style={styles.rowTitle}>
                      {isHi ? "अलर्ट प्रकार चुनें" : "Alert Preferences"}
                    </Text>
                    <Text style={styles.subCaption} numberOfLines={1}>
                      {alertsEnabled ? sc.diagReady : sc.secAlertsSub}
                    </Text>
                  </View>
                  <View style={{ transform: [{ rotate: alertPrefsOpen ? "180deg" : "0deg" }] }}>
                    <ChevronDown size={16} color="#94A3B8" strokeWidth={2.2} />
                  </View>
                </IosRowPressable>

                {alertPrefsOpen ? (
                  <View
                    style={[
                      styles.serverFlagsList,
                      { opacity: alertsEnabled ? 1 : 0.55 },
                    ]}
                  >
                    {(
                      [
                        ["alertSunsetSummary", sc.flagSunset, settings.alertSunsetSummary !== false],
                        ["alertOfflineDelay", sc.flagOffline, Boolean(settings.alertOfflineDelay)],
                        ["alertPreMidnightWifi", sc.flagPreMidnight, settings.alertPreMidnightWifi !== false],
                        ["alertMorningYield", sc.flagMorning, Boolean(settings.alertMorningYield)],
                        ["alertVoltageSpike", sc.flagVoltage, Boolean(settings.alertVoltageSpike)],
                        ["alertUnderperformance", sc.flagUnderperf, Boolean(settings.alertUnderperformance)],
                      ] as const
                    ).map(([flagKey, label, val]) => (
                      <View key={flagKey} style={styles.flagRow}>
                        <Text style={styles.flagLabel} numberOfLines={2}>
                          {label}
                        </Text>
                        <AppleSwitch
                          value={val}
                          onValueChange={(v) => handleToggleServerAlertFlag(flagKey, v)}
                          activeTrackColor="#2563EB"
                          accessibilityLabel={label}
                        />
                      </View>
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}

            <IosRowPressable
              onPress={() => openEditorSheet("pushDiag")}
              style={styles.iosRow}
            >
              <View style={styles.bareRowIcon}>
                <Activity size={17} color={pushHealthy ? "#059669" : "#D97706"} />
              </View>
              <View style={styles.summaryRowMid}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {sc.testNotif} · {sc.alertHistoryCap}
                </Text>
                <Text style={styles.subCaption} numberOfLines={1}>
                  {notifDiag?.permissionGranted ? sc.diagReady : sc.diagNeedPerm} ·{" "}
                  <Text numeric>{alertHistory.length}</Text> {isHi ? "लॉग" : "logs"}
                  {serverDevicesCount > 0 ? ` · ${serverDevicesCount} ${isHi ? "फ़ोन" : "dev"}` : ""}
                </Text>
              </View>
              <ChevronRight size={17} color="#C7C7CC" />
            </IosRowPressable>
          </View>

          {/* SECTION 3: LINKED WAAREE IDS INSET GROUPED LIST */}
          <View style={styles.sectionHeaderInline}>
            <Text style={styles.sectionGroupTitleInline}>
              {sc.secAccountsCap} (<Text numeric>{accounts.length || 1}</Text>)
            </Text>
            <SpringPressable onPress={handleTestConnections} disabled={testingConn} hitSlop={8}>
              <Text style={styles.headerTextAction}>
                {testingConn ? sc.testing : sc.testConn}
              </Text>
            </SpringPressable>
          </View>
          <View style={styles.groupCard}>
            {accounts.length > 0 ? (
              accounts.map((acc) => (
                <View key={acc.id} style={styles.accountRow}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.accUser, { flex: 1 }]} numberOfLines={1}>
                      @{acc.username}
                    </Text>
                    {accounts.length > 1 ? (
                      <SpringPressable onPress={() => handleUnlink(acc.id, acc.username)}>
                        <Text style={styles.unlinkText}>{sc.unlink}</Text>
                      </SpringPressable>
                    ) : null}
                  </View>
                  {acc.plants.map((pl) => (
                    <View key={pl.stationId} style={styles.accStationLine}>
                      <Text style={[styles.accPlants, { flex: 1 }]} numberOfLines={1}>
                        {formatPlantDisplayName(pl.plantName)} (<Text numeric>{pl.capacityKwp} kWp</Text>)
                      </Text>
                      <SpringPressable
                        onPress={() => {
                          triggerHaptic("light");
                          setRenamingSid(pl.stationId);
                          setRenameDraft(pl.plantName);
                          setActiveSheet("rename");
                        }}
                        style={styles.inlineRenameAction}
                        hitSlop={6}
                      >
                        <Pencil size={12} color="#2563EB" />
                        <Text style={[styles.actionLink, { color: "#2563EB", fontSize: 12.5 }]}>
                          {sc.renameBtn}
                        </Text>
                      </SpringPressable>
                    </View>
                  ))}
                </View>
              ))
            ) : (
              <View style={styles.accountRow}>
                <Text style={styles.accUser}>
                  @{user.username} · {formatPlantDisplayName(user.plantName || "Solar Plant")}
                </Text>
              </View>
            )}

            {connResult ? (
              <View style={styles.connNoticeRow}>
                <Text style={[styles.connResultText, { color: "#059669" }]}>{connResult}</Text>
              </View>
            ) : null}

            <IosRowPressable onPress={onOpenLinkAccount} haptic="medium" style={styles.iosLinkRow}>
              <Text style={styles.iosLinkActionText}>{sc.linkAnother}</Text>
            </IosRowPressable>
          </View>

          {/* SECTION 4: REPORTS & APP INSET GROUPED LIST */}
          <Text style={styles.sectionGroupTitle}>{sc.secAppCap}</Text>
          <View style={styles.groupCard}>
            <IosRowPressable
              onPress={() => handleExportPdf("month")}
              disabled={Boolean(exportingPdfPeriod)}
              accessibilityRole="button"
              accessibilityLabel={sc.exportPdfMonthly}
              style={[
                styles.iosRow,
                styles.rowBottomBorder,
                { opacity: exportingPdfPeriod ? 0.55 : 1 },
              ]}
            >
              <View style={styles.bareRowIcon}>
                <FileText size={17} color="#2563EB" />
              </View>
              <View style={styles.summaryRowMid}>
                <Text style={styles.rowTitle}>{sc.exportPdfMonthly}</Text>
                <Text style={styles.subCaption} numberOfLines={1}>
                  {sc.exportPdfSub}
                </Text>
              </View>
              {exportingPdfPeriod ? (
                <ActivityIndicator size="small" color="#2563EB" />
              ) : (
                <ChevronRight size={17} color="#C7C7CC" />
              )}
            </IosRowPressable>

            <View style={[styles.iosRow, styles.rowBottomBorder]}>
              <View style={styles.summaryRowMid}>
                <Text style={styles.rowTitle}>{sc.updatesCap}</Text>
                <Text style={styles.subCaption} numberOfLines={1}>
                  {sc.versionLabel} <Text numeric>{otaInfo.appVersion}</Text>
                  {otaMsg ? ` · ${otaMsg}` : ""}
                </Text>
              </View>
              <SpringPressable
                onPress={handleCheckUpdates}
                disabled={otaStatus === "checking" || otaStatus === "downloading"}
                hitSlop={8}
              >
                <Text style={styles.headerTextAction}>
                  {otaStatus === "checking" || otaStatus === "downloading"
                    ? "..."
                    : otaStatus === "ready"
                    ? "OK"
                    : sc.checkUpdates}
                </Text>
              </SpringPressable>
            </View>

            <View style={styles.iosRow}>
              <View style={styles.summaryRowMid}>
                <Text style={styles.rowTitle}>{sc.bioTitle}</Text>
                <Text style={styles.subCaption}>
                  {biometricsAvailable ? sc.bioSubAvail : sc.bioSubNone}
                </Text>
              </View>
              <AppleSwitch
                value={biometricsEnabled}
                onValueChange={handleToggleBiometrics}
                disabled={!biometricsAvailable}
                activeTrackColor="#2563EB"
                accessibilityLabel={sc.bioTitle}
              />
            </View>
          </View>

          {/* SECTION 5: CLASSIC IOS SIGN-OUT & DESTRUCTIVE GROUP */}
          <View style={[styles.groupCard, { marginTop: 4 }]}>
            <IosRowPressable
              onPress={handleSoftSignOut}
              style={[styles.iosCenterActionRow, styles.rowBottomBorder]}
            >
              <Text style={styles.softLogoutText}>{sc.signOutKeep}</Text>
            </IosRowPressable>
            <IosRowPressable onPress={handleForgetSignOut} style={styles.iosCenterActionRow}>
              <Text style={[styles.forgetText, { color: "#DC2626" }]}>{sc.forgetDevice}</Text>
            </IosRowPressable>
          </View>
        </Animated.ScrollView>

        {/* Bottom Dock Fade Scrim */}
        <LinearGradient
          colors={["rgba(244, 246, 250, 0)", "#F4F6FA"]}
          locations={[0, 0.72]}
          pointerEvents="none"
          style={styles.bottomFadeScrim}
        />
      </View>

      {/* SHEET 1: TARIFF & BILLING CYCLE */}
      <AnimatedBottomSheet
        visible={activeSheet === "savings"}
        onClose={closeActiveSheet}
        keyboardAvoiding
        isDark={palette.isDark}
      >
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>{sc.savingOptsCap}</Text>
          <SpringPressable onPress={closeActiveSheet} style={styles.sheetCloseBtn}>
            <X size={18} color={palette.textMuted} />
          </SpringPressable>
        </View>
        <ScrollView
          ref={savingsSheetScrollRef}
          style={{ maxHeight: sheetScrollMaxH }}
          contentContainerStyle={{ paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.sheetForm}>
          <View>
            <Text style={styles.inputLabel}>{sc.tariffLabel}</Text>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              value={tariffDraft}
              onChangeText={setTariffDraft}
              placeholder="7.35"
              placeholderTextColor={palette.isDark ? "#64748B" : "#9CA3AF"}
            />
            <View style={styles.presetChipRow}>
              {[6, 7.5, 9, 10].map((rate) => {
                const active = Math.abs((parseFloat(tariffDraft) || 0) - rate) < 0.05;
                return (
                  <SpringPressable
                    key={rate}
                    onPress={() => setTariffDraft(String(rate))}
                    style={[
                      styles.quickChipBtn,
                      active && { backgroundColor: palette.accentColor, borderColor: palette.accentColor },
                    ]}
                  >
                    <Text numeric style={[styles.quickChipText, active && { color: palette.pillText }]}>
                      ₹{rate}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>
          </View>

          <View>
            <Text style={styles.inputLabel}>{sc.billDayLabel}</Text>
            <View style={styles.stepperBox}>
              <SpringPressable
                onPress={() => setBillingDayDraft((d) => Math.max(1, d - 1))}
                style={styles.stepMiniBtn}
              >
                <Text style={styles.stepMiniChar}>−</Text>
              </SpringPressable>
              <Text style={styles.stepMiniVal}>
                {sc.dayPrefix} <Text numeric>{billingDayDraft}</Text>
              </Text>
              <SpringPressable
                onPress={() => setBillingDayDraft((d) => Math.min(28, d + 1))}
                style={styles.stepMiniBtn}
              >
                <Text style={styles.stepMiniChar}>+</Text>
              </SpringPressable>
            </View>
          </View>

          <SpringPressable
            onPress={() => setShowAdvancedSavingFields((v) => !v)}
            style={styles.advancedLinkRow}
          >
            <Text style={[styles.actionLink, { color: palette.accentColor }]}>
              {isHi ? "उन्नत आर्थिक विकल्प" : "Escalation & CO₂ Factor"}
            </Text>
            <ChevronDown
              size={16}
              color={palette.accentColor}
              style={{ transform: [{ rotate: showAdvancedSavingFields ? "180deg" : "0deg" }] }}
            />
          </SpringPressable>

          {showAdvancedSavingFields ? (
            <View style={{ gap: 12 }}>
              <View>
                <Text style={styles.inputLabel}>{sc.rateRiseLabel}</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="decimal-pad"
                  value={escalationDraft}
                  onChangeText={setEscalationDraft}
                  onFocus={() => scrollSheetTo(savingsSheetScrollRef, 180)}
                />
              </View>
              <View>
                <Text style={styles.inputLabel}>{sc.co2FactorLabel}</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="decimal-pad"
                  value={co2FactorDraft}
                  onChangeText={setCo2FactorDraft}
                  onFocus={() => scrollSheetTo(savingsSheetScrollRef, 240)}
                />
              </View>
            </View>
          ) : null}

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
        </ScrollView>
      </AnimatedBottomSheet>

      {/* SHEET 2: SYSTEM COST & SUBSIDY */}
      <AnimatedBottomSheet
        visible={activeSheet === "capital"}
        onClose={closeActiveSheet}
        keyboardAvoiding
        isDark={palette.isDark}
      >
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>{sc.sysCostLabel.replace(/\s*\(₹\)$/, "")}</Text>
          <SpringPressable onPress={closeActiveSheet} style={styles.sheetCloseBtn}>
            <X size={18} color={palette.textMuted} />
          </SpringPressable>
        </View>
        <ScrollView
          ref={capitalSheetScrollRef}
          style={{ maxHeight: sheetScrollMaxH }}
          contentContainerStyle={{ paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.sheetForm}>
          <View>
            <Text style={styles.inputLabel}>{sc.sysCostLabel}</Text>
            <TextInput
              style={styles.input}
              keyboardType="number-pad"
              placeholder={sc.costPh}
              placeholderTextColor={palette.isDark ? "#64748B" : "#9CA3AF"}
              value={sysCostDraft}
              onChangeText={setSysCostDraft}
            />
          </View>
          <View>
            <Text style={styles.inputLabel}>{sc.subsidyLabel}</Text>
            <TextInput
              style={styles.input}
              keyboardType="number-pad"
              placeholder="0"
              placeholderTextColor={palette.isDark ? "#64748B" : "#9CA3AF"}
              value={subsidyDraft}
              onChangeText={setSubsidyDraft}
              onFocus={() => scrollSheetTo(capitalSheetScrollRef, 80)}
            />
          </View>
          <View style={styles.readonlyBox}>
            <Text style={styles.kvLabel}>{sc.netInvLabel}</Text>
            <Text style={[styles.readonlyBoxText, { color: palette.positiveColor }]}>
              {draftNetCapex != null ? `₹${draftNetCapex.toLocaleString("en-IN")}` : sc.costNotSet}
            </Text>
          </View>
          <SpringPressable
            onPress={handleSaveCapitalCost}
            disabled={savingSection === "capital"}
            style={[styles.savePrimaryBtn, { backgroundColor: palette.accentColor }]}
          >
            <Text style={styles.savePrimaryText}>
              {savingSection === "capital" ? sc.savingBtn : sc.saveLockBtn}
            </Text>
          </SpringPressable>
          </View>
        </ScrollView>
      </AnimatedBottomSheet>

      {/* SHEET 3: INVERTER & ARRAY SPECS */}
      <AnimatedBottomSheet
        visible={activeSheet === "plant"}
        onClose={closeActiveSheet}
        keyboardAvoiding
        isDark={palette.isDark}
      >
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>{sc.plantFinCap}</Text>
          <SpringPressable onPress={closeActiveSheet} style={styles.sheetCloseBtn}>
            <X size={18} color={palette.textMuted} />
          </SpringPressable>
        </View>
        <ScrollView
          ref={plantSheetScrollRef}
          style={{ maxHeight: sheetScrollMaxH }}
          contentContainerStyle={{ paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.sheetForm}>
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
            <View>
              <Text style={styles.inputLabel}>
                {sc.dcPanelsLabel}
                {dcAcRatio ? ` · DC/AC ${dcAcRatio}×` : ""}
              </Text>
              <TextInput
                style={styles.input}
                keyboardType="decimal-pad"
                value={dcCapDraft}
                onChangeText={setDcCapDraft}
                onFocus={() => scrollSheetTo(plantSheetScrollRef, 40)}
              />
            </View>
            <View>
              <Text style={styles.inputLabel}>{sc.acInvLabel}</Text>
              <TextInput
                style={styles.input}
                keyboardType="decimal-pad"
                value={acCapDraft}
                onChangeText={setAcCapDraft}
                onFocus={() => scrollSheetTo(plantSheetScrollRef, 95)}
              />
            </View>
            <View>
              <Text style={styles.inputLabel}>{sc.tiltLabel}</Text>
              <TextInput
                style={styles.input}
                keyboardType="decimal-pad"
                value={tiltDraft}
                onChangeText={setTiltDraft}
                onFocus={() => scrollSheetTo(plantSheetScrollRef, 160)}
              />
            </View>
            <View>
              <Text style={styles.inputLabel}>{sc.azimuthLabel}</Text>
              <TextInput
                style={styles.input}
                keyboardType="numbers-and-punctuation"
                value={azimuthDraft}
                onChangeText={setAzimuthDraft}
                onFocus={() => scrollSheetTo(plantSheetScrollRef, 225)}
              />
              <View style={styles.presetChipRow}>
                {[
                  { deg: "0", lbl: isHi ? "दक्षिण 0°" : "South 0°" },
                  { deg: "-90", lbl: isHi ? "पूर्व -90°" : "East -90°" },
                  { deg: "90", lbl: isHi ? "पश्चिम 90°" : "West +90°" },
                ].map((opt) => {
                  const active = azimuthDraft.trim() === opt.deg;
                  return (
                    <SpringPressable
                      key={opt.deg}
                      onPress={() => setAzimuthDraft(opt.deg)}
                      style={[
                        styles.quickChipBtn,
                        active && { backgroundColor: palette.accentColor, borderColor: palette.accentColor },
                      ]}
                    >
                      <Text style={[styles.quickChipText, active && { color: palette.pillText }]}>
                        {opt.lbl}
                      </Text>
                    </SpringPressable>
                  );
                })}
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
        </ScrollView>
      </AnimatedBottomSheet>

      {/* SHEET 4: ROOFTOP SITE LOCATION */}
      <AnimatedBottomSheet
        visible={activeSheet === "location"}
        onClose={closeActiveSheet}
        keyboardAvoiding
        isDark={palette.isDark}
      >
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>{sc.locCap}</Text>
          <SpringPressable onPress={closeActiveSheet} style={styles.sheetCloseBtn}>
            <X size={18} color={palette.textMuted} />
          </SpringPressable>
        </View>
        <ScrollView
          style={{ maxHeight: sheetScrollMaxH }}
          contentContainerStyle={{ paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.sheetForm}>
          {settings && settings.locationConfigured !== false && settings.plantLocation ? (
            <View style={styles.readonlyBox}>
              <Text style={styles.kvLabel}>{settings.plantLocation.name}</Text>
              <Text numeric style={styles.readonlyBoxText}>
                {Number(settings.plantLocation.lat).toFixed(3)}°N, {Number(settings.plantLocation.lon).toFixed(3)}°E
              </Text>
            </View>
          ) : null}

          <View>
            <Text style={styles.inputLabel}>{sc.locPh}</Text>
            <View style={styles.locInputWrap}>
              <Search size={16} color={palette.textMuted} style={{ marginRight: 8 }} />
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
          </View>

          {locStatus ? (
            <Text style={[styles.subCaption, { color: palette.positiveColor }]}>{locStatus}</Text>
          ) : null}

          {settings?.locationConfigured === false &&
          settings.plantLocation?.name &&
          settings.plantLocation.name !== "Solar Site" ? (
            <SpringPressable
              onPress={() =>
                void commitPartialSettings("location", { plantLocation: settings.plantLocation })
              }
              style={[
                styles.copyIdLocBtn,
                { backgroundColor: palette.isDark ? "rgba(16, 185, 129, 0.16)" : "#ECFDF5" },
              ]}
            >
              <Text style={[styles.copyIdLocText, { color: palette.positiveColor }]}>
                {sc.copyId1Loc} ({settings.plantLocation.name})
              </Text>
            </SpringPressable>
          ) : null}

          <SpringPressable
            onPress={handleLookupAndSaveLocation}
            disabled={savingSection === "location"}
            style={[styles.savePrimaryBtn, { backgroundColor: palette.accentColor }]}
          >
            <Text style={styles.savePrimaryText}>
              {savingSection === "location" ? "..." : sc.setSite}
            </Text>
          </SpringPressable>
          </View>
        </ScrollView>
      </AnimatedBottomSheet>

      {/* SHEET 5: WASH & ALERT THRESHOLDS */}
      <AnimatedBottomSheet
        visible={activeSheet === "wash"}
        onClose={closeActiveSheet}
        keyboardAvoiding
        isDark={palette.isDark}
      >
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>{sc.washCap}</Text>
          <SpringPressable onPress={closeActiveSheet} style={styles.sheetCloseBtn}>
            <X size={18} color={palette.textMuted} />
          </SpringPressable>
        </View>
        <ScrollView
          ref={washSheetScrollRef}
          style={{ maxHeight: sheetScrollMaxH }}
          contentContainerStyle={{ paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.sheetForm}>
          <View>
            <Text style={styles.inputLabel}>{sc.washThresholdLabel}</Text>
            <View style={styles.stepperBox}>
              <SpringPressable
                onPress={() => setWashTriggerDraft((v) => Math.max(1, +(v - 0.5).toFixed(1)))}
                style={styles.stepMiniBtn}
              >
                <Text style={styles.stepMiniChar}>−</Text>
              </SpringPressable>
              <Text numeric style={styles.stepMiniVal}>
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

          <View>
            <Text style={styles.inputLabel}>{sc.offlineDelayLabel}</Text>
            <View style={styles.stepperBox}>
              <SpringPressable
                onPress={() => setOfflineDelayDraft((v) => Math.max(5, v - 5))}
                style={styles.stepMiniBtn}
              >
                <Text style={styles.stepMiniChar}>−</Text>
              </SpringPressable>
              <Text numeric style={styles.stepMiniVal}>
                {offlineDelayDraft}m
              </Text>
              <SpringPressable
                onPress={() => setOfflineDelayDraft((v) => Math.min(240, v + 5))}
                style={styles.stepMiniBtn}
              >
                <Text style={styles.stepMiniChar}>+</Text>
              </SpringPressable>
            </View>
          </View>

          <View>
            <Text style={styles.inputLabel}>{sc.washCostLabel}</Text>
            <TextInput
              style={styles.input}
              keyboardType="number-pad"
              value={washCostDraft}
              onChangeText={setWashCostDraft}
              onFocus={() => scrollSheetTo(washSheetScrollRef, 120)}
            />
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
        </ScrollView>
      </AnimatedBottomSheet>

      {/* SHEET 6: PUSH DIAGNOSTICS, TEST & LOGS */}
      <AnimatedBottomSheet
        visible={activeSheet === "pushDiag"}
        onClose={closeActiveSheet}
        isDark={palette.isDark}
      >
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>{sc.alertsCap}</Text>
          <SpringPressable onPress={closeActiveSheet} style={styles.sheetCloseBtn}>
            <X size={18} color={palette.textMuted} />
          </SpringPressable>
        </View>
        <ScrollView style={{ maxHeight: sheetScrollMaxH }} showsVerticalScrollIndicator={false}>
          <View style={styles.notifDiagBox}>
            <Text style={styles.diagText}>
              {notifDiag?.permissionGranted ? `✓ ${sc.diagReady}` : `⚠ ${sc.diagNeedPerm}`}
              {serverDevicesCount > 0 ? (
                <Text numeric> ({serverDevicesCount} {isHi ? "फ़ोन" : "device"})</Text>
              ) : null}
            </Text>
            <Text style={styles.diagSub}>
              {sc.diagLastCheck}:{" "}
              {lastAutoTickIso ? (
                <Text numeric>{formatDateTimeIST(lastAutoTickIso)}</Text>
              ) : isHi ? (
                "इंतज़ार में"
              ) : (
                "Waiting for cron"
              )}
            </Text>
            {lastPushError ? (
              <Text style={styles.diagErrorText}>
                {isHi ? "पुश त्रुटि:" : "Push error:"} {lastPushError.message}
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

          {/* Stacked Full-Width Push Test Buttons (zero EN/HI button clipping) */}
          <View style={{ gap: 10 }}>
            <SpringPressable
              onPress={() => handleTestNotification(0)}
              disabled={sendingTestPush || delayCountdownSec !== null}
              style={[styles.testBtnFullPrimary, { backgroundColor: palette.accentColor }]}
            >
              <Text style={styles.testBtnPrimaryText} numberOfLines={1}>
                {sendingTestPush ? sc.sendingTest : sc.testNotif}
              </Text>
            </SpringPressable>

            <SpringPressable
              onPress={() => handleTestNotification(5)}
              disabled={sendingTestPush || delayCountdownSec !== null}
              style={styles.testBtnFullSecondary}
            >
              <Text style={styles.testBtnSecondaryText} numberOfLines={1}>
                {delayCountdownSec !== null
                  ? `${delayCountdownSec}s — ${isHi ? "लॉक / होम" : "Lock/Home"}`
                  : sc.testDelayedBtn}
              </Text>
            </SpringPressable>
          </View>

          {delayCountdownSec !== null ? (
            <Text
              style={[
                styles.subCaption,
                { color: palette.positiveColor, fontWeight: "700", marginTop: 8 },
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
              alertHistory.slice(0, 8).map((item) => {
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
                      <Text numeric style={[styles.alertItemTime, { marginTop: 3 }]}>
                        {formatDateTimeIST(item.createdAtMs || item.createdAtIso || item.ymd)}
                      </Text>
                    </View>
                    <Text style={[styles.alertStatusTag, { color: statusColor }]}>{statusLabel}</Text>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      </AnimatedBottomSheet>

      {/* SHEET 7: RENAME PLANT */}
      <AnimatedBottomSheet
        visible={activeSheet === "rename"}
        onClose={() => {
          setRenamingSid(null);
          setActiveSheet(null);
        }}
        keyboardAvoiding
        isDark={palette.isDark}
      >
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>{sc.renameBtn}</Text>
          <SpringPressable
            onPress={() => {
              setRenamingSid(null);
              setActiveSheet(null);
            }}
            style={styles.sheetCloseBtn}
          >
            <X size={18} color={palette.textMuted} />
          </SpringPressable>
        </View>
        <View style={styles.sheetForm}>
          <View>
            <Text style={styles.inputLabel}>{sc.plantNameLabel}</Text>
            <TextInput
              style={styles.input}
              value={renameDraft}
              onChangeText={setRenameDraft}
              placeholder={sc.plantNamePh}
              placeholderTextColor={palette.isDark ? "#64748B" : "#9CA3AF"}
              autoFocus
            />
          </View>
          <SpringPressable
            onPress={handleSaveRename}
            disabled={renamingBusy}
            style={[styles.savePrimaryBtn, { backgroundColor: palette.accentColor }]}
          >
            <Text style={styles.savePrimaryText}>
              {renamingBusy ? sc.savingBtn : copy.common.save}
            </Text>
          </SpringPressable>
        </View>
      </AnimatedBottomSheet>
    </>
  );
  }
);

const makeSettingsStyles = (palette: AtmospherePalette, lang: "en" | "hi") =>
  StyleSheet.create({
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
    container: {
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
    subtitleLine: {
      fontSize: 13,
      lineHeight: 18,
      fontWeight: "400",
      color: "#64748B",
    },
    scopeBarWrap: {
      marginBottom: 14,
      gap: 6,
    },
    sectionGroupTitle: {
      fontSize: 13,
      fontWeight: "600",
      color: "#64748B",
      letterSpacing: -0.1,
      marginTop: 6,
      marginBottom: 8,
      paddingHorizontal: 4,
    },
    sectionHeaderInline: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 6,
      marginBottom: 8,
      paddingHorizontal: 4,
    },
    sectionGroupTitleInline: {
      fontSize: 13,
      fontWeight: "600",
      color: "#64748B",
      letterSpacing: -0.1,
    },
    statusInlineText: {
      fontSize: 12.5,
      fontWeight: "600",
    },
    headerTextAction: {
      fontSize: 13,
      fontWeight: "500",
      color: "#2563EB",
    },
    heroCard: {
      borderRadius: 16,
      backgroundColor: "#FFFFFF",
      padding: 16,
      marginBottom: 14,
      shadowColor: "#0F172A",
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.025,
      shadowRadius: 8,
      elevation: 1,
    },
    setupCard: {
      borderRadius: 16,
      backgroundColor: "#FFFBEB",
      padding: 16,
      marginBottom: 14,
    },
    setupEyebrow: {
      fontSize: 12,
      fontWeight: "600",
      color: "#B45309",
      flex: 1,
    },
    setupFinishBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 99,
      backgroundColor: "#2563EB",
    },
    setupFinishText: {
      fontSize: 11.5,
      fontWeight: "600",
      color: "#FFFFFF",
      includeFontPadding: false,
    },
    setupBarTrack: {
      height: 5,
      borderRadius: 99,
      backgroundColor: "rgba(180, 83, 9, 0.14)",
      marginVertical: 8,
      overflow: "hidden",
    },
    setupBarFill: {
      height: "100%",
      backgroundColor: "#D97706",
      borderRadius: 99,
    },
    setupStepsLine: {
      fontSize: 12,
      fontWeight: "400",
      color: "#92400E",
    },
    groupCard: {
      borderRadius: 16,
      backgroundColor: "#FFFFFF",
      marginBottom: 14,
      overflow: "hidden",
      shadowColor: "#0F172A",
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.025,
      shadowRadius: 8,
      elevation: 1,
    },
    summaryRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 15,
      paddingVertical: 13,
      gap: 11,
      minHeight: 56,
    },
    bareRowIcon: {
      width: 24,
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
    summaryRowMid: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    summaryTitleLine: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    summaryRowTitle: {
      fontSize: 15,
      fontWeight: "500",
      color: "#0F172A",
      flexShrink: 1,
    },
    summaryRowSub: {
      fontSize: 12.5,
      fontWeight: "400",
      color: "#64748B",
    },
    iosRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 15,
      paddingVertical: 12.5,
      gap: 11,
      minHeight: 50,
    },
    rowBottomBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: "rgba(15, 23, 42, 0.08)",
    },
    iosLinkRow: {
      paddingHorizontal: 15,
      paddingVertical: 14,
      justifyContent: "center",
    },
    iosLinkActionText: {
      fontSize: 15,
      fontWeight: "500",
      color: "#2563EB",
    },
    iosCenterActionRow: {
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 15,
    },
    connNoticeRow: {
      paddingHorizontal: 15,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: "rgba(15, 23, 42, 0.08)",
    },
    inlineRenameAction: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingVertical: 4,
      paddingHorizontal: 4,
    },
    heroDockDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: "rgba(15, 23, 42, 0.08)",
      marginBottom: 12,
    },
    notifDiagBox: {
      marginBottom: 14,
      padding: 12,
      borderRadius: 14,
      backgroundColor: "#F8FAFC",
      borderWidth: 1,
      borderColor: "rgba(15, 23, 42, 0.06)",
      gap: 4,
    },
    diagText: {
      fontSize: 13,
      fontWeight: "700",
      color: "#0F172A",
    },
    diagSub: {
      fontSize: 12,
      fontWeight: "500",
      color: "#64748B",
    },
    diagErrorText: {
      fontSize: 12,
      fontWeight: "600",
      color: "#DC2626",
      marginTop: 2,
    },
    diagWarnText: {
      fontSize: 12,
      fontWeight: "600",
      color: "#B45309",
      marginTop: 2,
    },
    testBtnFullPrimary: {
      height: 46,
      borderRadius: 13,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 14,
    },
    testBtnPrimaryText: {
      color: "#FFFFFF",
      fontSize: 13.5,
      fontWeight: "700",
    },
    testBtnFullSecondary: {
      height: 44,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: "rgba(15, 23, 42, 0.08)",
      backgroundColor: "#F8FAFC",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 14,
    },
    testBtnSecondaryText: {
      color: "#0F172A",
      fontSize: 13,
      fontWeight: "700",
    },
    alertStatusTag: {
      fontSize: 11.5,
      fontWeight: "700",
    },
    bioInlineBlock: {
      marginTop: 14,
      paddingTop: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: "rgba(15, 23, 42, 0.08)",
    },
    heroTopRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      marginBottom: 12,
    },
    heroPlantName: {
      fontSize: 16.5,
      fontWeight: "600",
      color: "#0F172A",
      flex: 1,
      minWidth: 0,
    },
    heroLocBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 4.5,
      borderRadius: 99,
      backgroundColor: "#EFF6FF",
      maxWidth: "48%",
    },
    heroLocBadgeAmber: {
      backgroundColor: "#FFFBEB",
    },
    heroLocText: {
      fontSize: 12,
      fontWeight: "600",
      color: "#1E40AF",
      flexShrink: 1,
    },
    heroColsBox: {
      flexDirection: "row",
      alignItems: "stretch",
    },
    heroCol: {
      flex: 1,
      minWidth: 0,
      paddingHorizontal: 6,
      alignItems: "center",
      justifyContent: "center",
      gap: 2,
    },
    heroColLabel: {
      fontSize: 11,
      fontWeight: "400",
      color: "#64748B",
      includeFontPadding: false,
    },
    heroColVal: {
      fontSize: 15.5,
      fontWeight: "600",
      color: "#0F172A",
    },
    colDivider: {
      width: StyleSheet.hairlineWidth,
      backgroundColor: "rgba(15, 23, 42, 0.08)",
      marginVertical: 2,
    },
    eyebrow: {
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 0.3,
      color: "#64748B",
      marginBottom: 6,
    },
    savedChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 99,
      backgroundColor: "#ECFDF5",
    },
    savedChipText: {
      fontSize: 11,
      fontWeight: "700",
      color: "#059669",
    },
    lockActionPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 99,
      backgroundColor: "#EFF6FF",
      borderWidth: 1,
      borderColor: "rgba(37, 99, 235, 0.22)",
    },
    editActionText: {
      fontSize: 12,
      fontWeight: "700",
    },
    sheetHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 14,
    },
    sheetTitle: {
      fontSize: 18,
      fontWeight: "800",
      color: palette.textPrimary,
      flex: 1,
      marginRight: 10,
    },
    sheetCloseBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: palette.subSurfaceBg,
      alignItems: "center",
      justifyContent: "center",
    },
    sheetForm: {
      gap: 14,
      paddingBottom: 6,
    },
    inputLabel: {
      fontSize: 12.5,
      fontWeight: "700",
      color: palette.textSecondary,
      marginBottom: 6,
    },
    input: {
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
      color: palette.textPrimary,
      borderRadius: 13,
      height: 48,
      paddingHorizontal: 14,
      fontSize: 15.5,
      ...fontRole(lang, "bold"),
    },
    presetChipRow: {
      flexDirection: "row",
      gap: 8,
      marginTop: 8,
    },
    quickChipBtn: {
      flex: 1,
      height: 36,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.subSurfaceBg,
      alignItems: "center",
      justifyContent: "center",
    },
    quickChipText: {
      fontSize: 12.5,
      fontWeight: "700",
      color: palette.textPrimary,
    },
    readonlyBox: {
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.subSurfaceBg,
      borderRadius: 13,
      paddingHorizontal: 14,
      paddingVertical: 11,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    kvLabel: {
      fontSize: 12.5,
      fontWeight: "600",
      color: palette.textMuted,
    },
    readonlyBoxText: {
      fontSize: 15,
      fontWeight: "800",
      color: palette.textSecondary,
    },
    stepperBox: {
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
      borderRadius: 13,
      height: 48,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 8,
    },
    stepMiniBtn: {
      width: 36,
      height: 36,
      borderRadius: 10,
      backgroundColor: palette.subSurfaceBg,
      alignItems: "center",
      justifyContent: "center",
    },
    stepMiniChar: {
      fontSize: 20,
      fontWeight: "600",
      color: palette.textPrimary,
    },
    stepMiniVal: {
      fontSize: 15,
      fontWeight: "800",
      color: palette.textPrimary,
    },
    advancedLinkRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 4,
    },
    mountRow: {
      flexDirection: "row",
      gap: 10,
    },
    mountChip: {
      flex: 1,
      height: 44,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
      alignItems: "center",
      justifyContent: "center",
    },
    mountChipText: {
      fontSize: 13,
      fontWeight: "700",
      color: palette.textPrimary,
    },
    savePrimaryBtn: {
      marginTop: 2,
      height: 48,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
    },
    savePrimaryText: {
      color: "#FFFFFF",
      fontSize: 14.5,
      fontWeight: "700",
    },
    locInputWrap: {
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor: palette.cardBorder,
      backgroundColor: palette.inputBg,
      borderRadius: 13,
      height: 48,
      paddingHorizontal: 13,
    },
    locInput: {
      flex: 1,
      fontSize: 15,
      color: palette.textPrimary,
      ...fontRole(lang, "semibold"),
    },
    copyIdLocBtn: {
      alignSelf: "flex-start",
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 99,
    },
    copyIdLocText: {
      fontSize: 12.5,
      fontWeight: "700",
    },
    rowBetween: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      gap: 10,
    },
    rowTitle: {
      fontSize: 15,
      fontWeight: "500",
      color: "#0F172A",
    },
    subCaption: {
      fontSize: 12.5,
      fontWeight: "400",
      color: "#64748B",
      marginTop: 2,
      lineHeight: 17,
    },
    actionLink: {
      fontSize: 13,
      fontWeight: "500",
    },
    accountRow: {
      paddingHorizontal: 15,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: "rgba(15, 23, 42, 0.08)",
      flexDirection: "column",
      alignItems: "stretch",
    },
    accUser: {
      fontSize: 14.5,
      fontWeight: "600",
      color: "#0F172A",
    },
    accStationLine: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 6,
      gap: 10,
    },
    accPlants: {
      fontSize: 13,
      fontWeight: "400",
      color: "#64748B",
    },
    unlinkText: {
      fontSize: 13,
      fontWeight: "500",
      color: "#DC2626",
      marginLeft: 10,
    },
    connResultText: {
      fontSize: 12.5,
      fontWeight: "500",
    },
    serverFlagsList: {
      paddingHorizontal: 15,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: "rgba(15, 23, 42, 0.08)",
      backgroundColor: "#FAFBFE",
      gap: 13,
    },
    flagRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    flagLabel: {
      fontSize: 13.5,
      fontWeight: "400",
      color: "#334155",
      flex: 1,
      minWidth: 0,
    },
    alertHistoryBox: {
      marginTop: 18,
      gap: 6,
    },
    alertHistoryTitle: {
      fontSize: 13,
      fontWeight: "700",
      color: palette.textSecondary,
      marginBottom: 2,
    },
    alertHistoryRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: 10,
      paddingTop: 9,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    alertItemTitle: {
      fontSize: 13,
      fontWeight: "700",
      color: palette.textPrimary,
    },
    alertItemBody: {
      fontSize: 12,
      color: palette.textMuted,
      marginTop: 2,
      lineHeight: 17,
    },
    alertItemTime: {
      fontSize: 11.5,
      fontWeight: "600",
      color: palette.textMuted,
    },
    softLogoutText: {
      fontSize: 15,
      fontWeight: "500",
      color: "#0F172A",
    },
    forgetText: {
      fontSize: 15,
      fontWeight: "500",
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
