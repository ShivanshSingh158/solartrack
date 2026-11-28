import * as BackgroundTask from "expo-background-task";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";

export const SOLAR_BACKGROUND_TASK_ID = "solartrack-periodic-telemetry-sync";

// Notifications are driven by the backend server cron + FCM/Expo Push (zero client battery drain or spam).
// Keep task defined safely in case OS triggers any previously scheduled job, cleanly cancelling old local schedules.
TaskManager.defineTask(SOLAR_BACKGROUND_TASK_ID, async () => {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Success;
  }
});

/**
 * Unregister legacy client-side background polling tasks and purge obsolete local daily schedules.
 */
export async function registerSolarBackgroundTask(): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
    const isReg = await TaskManager.isTaskRegisteredAsync(SOLAR_BACKGROUND_TASK_ID);
    if (isReg) {
      await BackgroundTask.unregisterTaskAsync(SOLAR_BACKGROUND_TASK_ID);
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
