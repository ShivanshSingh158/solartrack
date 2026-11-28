import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { syncSolarAlertSchedules, getNotificationsPreference } from "./solarNotifications";

export const SOLAR_BACKGROUND_TASK_ID = "solartrack-periodic-telemetry-sync";

// Top-level definition required by TaskManager before React tree mounts
TaskManager.defineTask(SOLAR_BACKGROUND_TASK_ID, async () => {
  try {
    const alertsEnabled = await getNotificationsPreference();
    if (!alertsEnabled) {
      return BackgroundTask.BackgroundTaskResult.Success;
    }

    // Check cached context overview for wash state without waking heavy radio unproductively
    const ctx = (await AsyncStorage.getItem("solartrack_context_v2")) || "combined";
    const cachedRaw = await AsyncStorage.getItem(`solartrack_swr_v2_overview_${ctx}`);
    if (cachedRaw) {
      const ov = JSON.parse(cachedRaw);
      await syncSolarAlertSchedules({
        enabled: true,
        needsWash: Boolean(ov?.panelHygiene?.needsWash),
        cleanlinessScorePct: ov?.panelHygiene?.cleanlinessScorePct,
        heavyStartLabel: ov?.heavyLoadWindow?.startLabel,
      });
    }

    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/**
 * Registers OS-managed background periodic task (WorkManager on Android / BGTaskScheduler on iOS).
 */
export async function registerSolarBackgroundTask(): Promise<void> {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
    const isReg = await TaskManager.isTaskRegisteredAsync(SOLAR_BACKGROUND_TASK_ID);
    if (!isReg) {
      await BackgroundTask.registerTaskAsync(SOLAR_BACKGROUND_TASK_ID, {
        minimumInterval: 60, // minutes
      });
    }
  } catch {
    // Graceful no-op in simulators / Expo Go
  }
}

export async function unregisterSolarBackgroundTask(): Promise<void> {
  try {
    const isReg = await TaskManager.isTaskRegisteredAsync(SOLAR_BACKGROUND_TASK_ID);
    if (isReg) {
      await BackgroundTask.unregisterTaskAsync(SOLAR_BACKGROUND_TASK_ID);
    }
  } catch {}
}
