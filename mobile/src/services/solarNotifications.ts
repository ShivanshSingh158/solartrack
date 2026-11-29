import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AppState, Platform } from "react-native";
import { solarClient, TestPushResponse } from "../api/solarClient";

export const SOLAR_ALERTS_CHANNEL_ID = "solar-alerts";
export const SOLAR_MAINTENANCE_CHANNEL_ID = "solar-maintenance";
export const SOLAR_HARDWARE_CHANNEL_ID = "solar-hardware";

const STORAGE_KEYS = {
  PUSH_TOKEN: "solartrack_expo_push_token_v1",
  ALERTS_ENABLED: "solartrack_notifications_enabled_v1",
};

// Show banner & sound in foreground for explicit test alerts;
// suppress foreground popups for silent DISMISS control frames and regular background alerts while open.
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = notification?.request?.content?.data as Record<string, unknown> | undefined;
    const action = String(data?.action || "");
    if (action === "DISMISS" || data?.dismissIncidentId) {
      return {
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: false,
        shouldShowList: false,
      };
    }
    const type = String(data?.type || "");
    const isTest = type === "TEST_PUSH_ALERT" || type === "LOCAL_TEST_ALERT";
    const show = isTest || AppState.currentState !== "active";
    return {
      shouldShowAlert: show,
      shouldPlaySound: show,
      shouldSetBadge: false,
      shouldShowBanner: show,
      shouldShowList: true,
    };
  },
});

/**
 * Dismisses any OS tray notifications matching an explicit incident ID (or obsolete incident).
 */
export async function dismissTrayNotificationsByIncidentId(incidentId: string): Promise<void> {
  const cleanId = String(incidentId || "").trim();
  if (!cleanId) return;
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    for (const item of presented) {
      const data = item?.request?.content?.data as Record<string, unknown> | undefined;
      const itemInc = String(data?.incidentId || data?.tag || "");
      if (itemInc === cleanId && item.request.identifier) {
        await Notifications.dismissNotificationAsync(item.request.identifier).catch(() => {});
      }
    }
  } catch {}
}

/**
 * Reconciles the OS notification tray against the server's active incidents so resolved faults auto-vanish.
 */
export async function reconcilePresentedIncidents(
  activeIncidents: Array<{ incidentId?: string }>
): Promise<void> {
  try {
    const activeSet = new Set(
      (activeIncidents || []).map((i) => String(i?.incidentId || "")).filter(Boolean)
    );
    const presented = await Notifications.getPresentedNotificationsAsync();
    for (const item of presented) {
      const data = item?.request?.content?.data as Record<string, unknown> | undefined;
      const incId = String(data?.incidentId || "");
      const action = String(data?.action || "");
      if (
        (action === "DISMISS" || (incId && !activeSet.has(incId))) &&
        item.request.identifier
      ) {
        await Notifications.dismissNotificationAsync(item.request.identifier).catch(() => {});
      }
    }
  } catch {}
}

/**
 * Subscribes to foreground/background incoming push frames and automatically clears resolved tray alerts.
 */
export function subscribeNotificationAutoCleanup(
  onDismissReceived?: (incidentId: string) => void
): () => void {
  const sub = Notifications.addNotificationReceivedListener((notification) => {
    const data = notification?.request?.content?.data as Record<string, unknown> | undefined;
    const action = String(data?.action || "");
    const dismissId = String(data?.dismissIncidentId || data?.incidentId || "");
    if (action === "DISMISS" && dismissId) {
      if (notification.request.identifier) {
        void Notifications.dismissNotificationAsync(notification.request.identifier).catch(() => {});
      }
      void dismissTrayNotificationsByIncidentId(dismissId);
      onDismissReceived?.(dismissId);
    }
  });
  return () => sub.remove();
}

let _channelsPromise: Promise<void> | null = null;

export function isRunningInExpoGo(): boolean {
  const execEnv = (Constants as unknown as { executionEnvironment?: string })?.executionEnvironment;
  return execEnv === "storeClient" || Constants.appOwnership === "expo";
}

/**
 * Configures Android notification channels for sunset generation summaries and hardware alerts.
 */
export function ensureSolarNotificationChannels(): Promise<void> {
  if (Platform.OS !== "android") return Promise.resolve();
  if (_channelsPromise) return _channelsPromise;

  _channelsPromise = (async () => {
    try {
      await Notifications.setNotificationChannelAsync(SOLAR_ALERTS_CHANNEL_ID, {
        name: "Post-Sunset Generation Alerts",
        description: "End-of-day confirmed solar generation summary and performance alerts",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 150, 250],
        lightColor: "#D97706",
        sound: "default",
      });

      await Notifications.setNotificationChannelAsync(SOLAR_MAINTENANCE_CHANNEL_ID, {
        name: "Panel Maintenance",
        description: "Panel cleanliness & upkeep advisories",
        importance: Notifications.AndroidImportance.DEFAULT,
        lightColor: "#10B981",
        sound: "default",
      });

      await Notifications.setNotificationChannelAsync(SOLAR_HARDWARE_CHANNEL_ID, {
        name: "Inverter, Grid & Wi-Fi Faults",
        description: "Daytime Wi-Fi outages, power cuts, high voltage spikes, and inverter faults",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 400, 200, 400],
        lightColor: "#DC2626",
        sound: "default",
      });
    } catch {
      // Safe fallback on simulators / unsupported runtimes
    }
  })();

  return _channelsPromise;
}

export async function getNotificationsPreference(): Promise<boolean> {
  try {
    const val = await AsyncStorage.getItem(STORAGE_KEYS.ALERTS_ENABLED);
    return val === "true";
  } catch {
    return false;
  }
}

export async function getSavedPushToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(STORAGE_KEYS.PUSH_TOKEN);
  } catch {
    return null;
  }
}

export async function getNotificationPermissionStatus(): Promise<"granted" | "denied" | "undetermined"> {
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (perm.granted) return "granted";
    return perm.canAskAgain ? "undetermined" : "denied";
  } catch {
    return "denied";
  }
}

/**
 * Prompts OS permission (Android 13+ / iOS), ensures channels exist,
 * and resolves Expo Push Token for server-driven FCM/APNs delivery.
 */
export async function requestAndRegisterNotifications(): Promise<{
  granted: boolean;
  pushToken: string | null;
  isExpoGo: boolean;
  error?: string;
}> {
  const inExpoGo = isRunningInExpoGo();
  try {
    await ensureSolarNotificationChannels();

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== "granted") {
      await AsyncStorage.setItem(STORAGE_KEYS.ALERTS_ENABLED, "false").catch(() => {});
      return {
        granted: false,
        pushToken: null,
        isExpoGo: inExpoGo,
        error: "Notification permission declined. Enable it in Android/iOS Settings to receive alerts.",
      };
    }

    await AsyncStorage.setItem(STORAGE_KEYS.ALERTS_ENABLED, "true").catch(() => {});

    let pushToken: string | null = await getSavedPushToken();
    const skipExpoGoAndroid = inExpoGo && Platform.OS === "android";
    if (Device.isDevice && !skipExpoGoAndroid) {
      const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
      if (projectId) {
        try {
          const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
          if (tokenRes?.data) {
            pushToken = tokenRes.data;
            await AsyncStorage.setItem(STORAGE_KEYS.PUSH_TOKEN, pushToken).catch(() => {});
          }
        } catch (err: any) {
          return {
            granted: true,
            pushToken,
            isExpoGo: inExpoGo,
            error: err?.message || "Push token registration requires EAS build + Firebase setup.",
          };
        }
      }
    }

    return {
      granted: true,
      pushToken,
      isExpoGo: inExpoGo,
      ...(skipExpoGoAndroid
        ? { error: "Remote push requires EAS APK build (Expo Go on Android does not support FCM push)." }
        : {}),
    };
  } catch (err: any) {
    return {
      granted: false,
      pushToken: null,
      isExpoGo: inExpoGo,
      error: err?.message || "Could not initialize notifications.",
    };
  }
}

/**
 * Registers or refreshes the device's Expo Push Token and language with the backend server.
 */
export async function syncPushDeviceWithServer(opts?: {
  lang?: "en" | "hi";
  context?: string;
  forcePrompt?: boolean;
}): Promise<{ synced: boolean; granted: boolean; pushToken: string | null; isExpoGo: boolean }> {
  try {
    const rawPref = await AsyncStorage.getItem(STORAGE_KEYS.ALERTS_ENABLED);
    if (rawPref === "false" && !opts?.forcePrompt) {
      return { synced: false, granted: false, pushToken: null, isExpoGo: isRunningInExpoGo() };
    }

    const reg = await requestAndRegisterNotifications();
    if (!reg.granted || !reg.pushToken) {
      return {
        synced: false,
        granted: reg.granted,
        pushToken: reg.pushToken,
        isExpoGo: reg.isExpoGo,
      };
    }

    const ok = await solarClient.registerPushToken({
      expoPushToken: reg.pushToken,
      platform: Platform.OS,
      deviceLabel: Device.modelName || Device.deviceName || "SolarTrack Mobile",
      lang: opts?.lang === "hi" ? "hi" : "en",
      enabled: true,
      context: opts?.context || "combined",
    });

    return {
      synced: ok,
      granted: true,
      pushToken: reg.pushToken,
      isExpoGo: reg.isExpoGo,
    };
  } catch {
    return { synced: false, granted: false, pushToken: null, isExpoGo: isRunningInExpoGo() };
  }
}

export async function unregisterPushDeviceFromServer(): Promise<void> {
  try {
    const saved = await getSavedPushToken();
    if (saved) {
      await solarClient.unregisterPushToken(saved).catch(() => {});
    }
  } catch {}
}

export async function disableSolarNotifications(): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.ALERTS_ENABLED, "false").catch(() => {});
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  await unregisterPushDeviceFromServer();
}

/**
 * Purges legacy local scheduled notifications so all real alerts remain 100% server-driven.
 */
export async function syncSolarAlertSchedules(_params?: {
  enabled?: boolean;
  needsWash?: boolean;
  cleanlinessScorePct?: number;
  heavyStartLabel?: string;
}): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
}

export async function getNotificationDiagnostics(): Promise<{
  permissionGranted: boolean;
  isExpoGo: boolean;
  hasSavedToken: boolean;
}> {
  const inExpoGo = isRunningInExpoGo();
  try {
    const [perm, tok] = await Promise.all([
      Notifications.getPermissionsAsync(),
      AsyncStorage.getItem(STORAGE_KEYS.PUSH_TOKEN),
    ]);
    return {
      permissionGranted: perm.status === "granted",
      isExpoGo: inExpoGo,
      hasSavedToken: Boolean(tok && tok.startsWith("ExponentPushToken[")),
    };
  } catch {
    return { permissionGranted: false, isExpoGo: inExpoGo, hasSavedToken: false };
  }
}

/**
 * Requests the backend server to dispatch an immediate or delayed push notification to verify the full pipeline.
 */
export async function sendTestSolarNotification(opts?: {
  lang?: "en" | "hi";
  context?: string;
  delaySec?: number;
}): Promise<{
  ok: boolean;
  isExpoGo: boolean;
  scheduled?: boolean;
  delaySec?: number;
  serverResult?: TestPushResponse | null;
  error?: string;
}> {
  const reg = await requestAndRegisterNotifications();
  if (!reg.granted) {
    return { ok: false, isExpoGo: reg.isExpoGo, error: reg.error };
  }

  const serverRes = await solarClient.sendServerTestNotification({
    expoPushToken: reg.pushToken || undefined,
    platform: Platform.OS,
    deviceLabel: Device.modelName || Device.deviceName || "SolarTrack Mobile",
    lang: opts?.lang === "hi" ? "hi" : "en",
    context: opts?.context || "combined",
    delaySec: opts?.delaySec,
  });

  if (serverRes?.scheduled && (opts?.delaySec ?? 0) > 0) {
    return {
      ok: true,
      isExpoGo: reg.isExpoGo,
      scheduled: true,
      delaySec: serverRes.delaySec ?? opts?.delaySec,
      serverResult: serverRes,
    };
  }

  if (serverRes && ((serverRes.sentCount ?? 0) > 0 || serverRes.telegramSent)) {
    return { ok: true, isExpoGo: reg.isExpoGo, serverResult: serverRes };
  }

  const ticketErr = serverRes?.errors?.[0]?.message || serverRes?.errors?.[0]?.error;
  return {
    ok: false,
    isExpoGo: reg.isExpoGo,
    serverResult: serverRes,
    error: ticketErr || reg.error || serverRes?.error,
  };
}

export type DeepLinkTab = "cockpit" | "history" | "diagnostics" | "savings" | "settings";

const VALID_TABS = new Set<DeepLinkTab>([
  "cockpit",
  "history",
  "diagnostics",
  "savings",
  "settings",
]);

function extractScreenFromResponse(
  response: Notifications.NotificationResponse | null | undefined
): { screen: DeepLinkTab; data: Record<string, any> } | null {
  const rawData = response?.notification?.request?.content?.data;
  if (!rawData || typeof rawData !== "object") return null;
  const candidate = String((rawData as Record<string, unknown>).screen || "");
  if (VALID_TABS.has(candidate as DeepLinkTab)) {
    return { screen: candidate as DeepLinkTab, data: rawData as Record<string, any> };
  }
  return { screen: "cockpit", data: rawData as Record<string, any> };
}

/**
 * Listens for background/cold-start notification taps and routes the user to the target tab.
 */
export function subscribeNotificationTapDeepLink(
  onNavigate: (screen: DeepLinkTab, data?: Record<string, any>) => void
): () => void {
  let disposed = false;

  Notifications.getLastNotificationResponseAsync()
    .then((initial) => {
      if (disposed) return;
      const target = extractScreenFromResponse(initial);
      if (target) onNavigate(target.screen, target.data);
    })
    .catch(() => {});

  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    if (disposed) return;
    const target = extractScreenFromResponse(response);
    if (target) onNavigate(target.screen, target.data);
  });

  return () => {
    disposed = true;
    sub.remove();
  };
}
