import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

export const SOLAR_ALERTS_CHANNEL_ID = "solar-alerts";
export const SOLAR_MAINTENANCE_CHANNEL_ID = "solar-maintenance";
export const SOLAR_HARDWARE_CHANNEL_ID = "solar-hardware";

const STORAGE_KEYS = {
  PUSH_TOKEN: "solartrack_expo_push_token_v1",
  ALERTS_ENABLED: "solartrack_notifications_enabled_v1",
};

// Show crisp notifications even while app is open in foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

let _channelsPromise: Promise<void> | null = null;

/**
 * Configures Android notification channels for daily yield, maintenance wash, and hardware alerts.
 */
export function ensureSolarNotificationChannels(): Promise<void> {
  if (Platform.OS !== "android") return Promise.resolve();
  if (_channelsPromise) return _channelsPromise;

  _channelsPromise = (async () => {
    try {
      await Notifications.setNotificationChannelAsync(SOLAR_ALERTS_CHANNEL_ID, {
        name: "Daily Solar Alerts",
        description: "Morning solar forecast, peak heavy-load window, and daily yield summaries",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 150, 250],
        lightColor: "#D97706",
        sound: "default",
      });

      await Notifications.setNotificationChannelAsync(SOLAR_MAINTENANCE_CHANNEL_ID, {
        name: "Panel Maintenance",
        description: "Dust soiling warnings and reminders to wash solar panels",
        importance: Notifications.AndroidImportance.DEFAULT,
        lightColor: "#10B981",
        sound: "default",
      });

      await Notifications.setNotificationChannelAsync(SOLAR_HARDWARE_CHANNEL_ID, {
        name: "Inverter & Grid Alerts",
        description: "Voltage spikes, offline Wi-Fi data logger alerts, and hardware faults",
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
 * and resolves Expo Push Token for future remote push notifications.
 */
export async function requestAndRegisterNotifications(): Promise<{
  granted: boolean;
  pushToken: string | null;
  error?: string;
}> {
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
        error: "Notification permission declined. Enable it in Android/iOS Settings to receive alerts.",
      };
    }

    await AsyncStorage.setItem(STORAGE_KEYS.ALERTS_ENABLED, "true").catch(() => {});

    let pushToken: string | null = null;
    if (Device.isDevice) {
      const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
      if (projectId) {
        try {
          const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
          pushToken = tokenRes.data;
          await AsyncStorage.setItem(STORAGE_KEYS.PUSH_TOKEN, pushToken).catch(() => {});
        } catch {
          // Local notifications still work cleanly even when offline or before FCM key upload
        }
      }
    }

    return { granted: true, pushToken };
  } catch (err: any) {
    return {
      granted: false,
      pushToken: null,
      error: err?.message || "Could not initialize notifications.",
    };
  }
}

export async function disableSolarNotifications(): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.ALERTS_ENABLED, "false").catch(() => {});
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
}

/**
 * Reconciles daily solar briefing and wash reminder schedules idempotently.
 */
export async function syncSolarAlertSchedules(params: {
  enabled: boolean;
  needsWash?: boolean;
  cleanlinessScorePct?: number;
  heavyStartLabel?: string;
}): Promise<void> {
  try {
    if (!params.enabled) {
      await Notifications.cancelAllScheduledNotificationsAsync();
      return;
    }

    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;

    await ensureSolarNotificationChannels();
    await Notifications.cancelAllScheduledNotificationsAsync();

    // 1. Daily 08:30 AM Morning Solar Outlook & Appliance Window Reminder
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "SolarTrack Morning Brief",
        body: params.heavyStartLabel
          ? `Peak free-solar window begins around ${params.heavyStartLabel}. Tap to check today's sky outlook.`
          : "Panels are waking up. Tap to view today's solar curve and savings.",
        data: { type: "MORNING_BRIEF" },
        ...(Platform.OS === "android" ? { channelId: SOLAR_ALERTS_CHANNEL_ID } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: 8,
        minute: 30,
      },
    });

    // 2. Next-morning 07:15 AM Panel Wash Reminder when dust loss crosses threshold
    if (params.needsWash) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: "Solar Panel Wash Recommended",
          body: `Panel cleanliness is at ${params.cleanlinessScorePct ?? 88}%. Early morning washing before 07:30 AM recovers lost output.`,
          data: { type: "WASH_REMINDER" },
          ...(Platform.OS === "android" ? { channelId: SOLAR_MAINTENANCE_CHANNEL_ID } : {}),
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: 7,
          minute: 15,
        },
      });
    }
  } catch {
    // Non-fatal
  }
}

/**
 * Sends an immediate local test notification so the user can verify sound & banner cleanly.
 */
export async function sendTestSolarNotification(): Promise<boolean> {
  try {
    const reg = await requestAndRegisterNotifications();
    if (!reg.granted) return false;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "SolarTrack Alerts Active",
        body: "Live solar peak reminders, wash alerts, and inverter warnings are enabled.",
        data: { type: "TEST_ALERT" },
        ...(Platform.OS === "android" ? { channelId: SOLAR_ALERTS_CHANNEL_ID } : {}),
      },
      trigger: null,
    });
    return true;
  } catch {
    return false;
  }
}
