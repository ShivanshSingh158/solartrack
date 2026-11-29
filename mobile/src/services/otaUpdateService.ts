import * as Updates from "expo-updates";
import * as Application from "expo-application";
import * as Haptics from "expo-haptics";
import { AppState, AppStateStatus } from "react-native";

export interface OtaUpdateInfo {
  isEnabled: boolean;
  isEmbeddedLaunch: boolean;
  updateId: string | null;
  channel: string | null;
  runtimeVersion: string | null;
  createdAt: Date | null;
  appVersion: string;
  nativeBuildVersion: string;
}

export type OtaManualStatus = "idle" | "checking" | "downloading" | "ready";

let _activeOtaPromise: Promise<boolean> | null = null;
let _lastCheckTimestamp = 0;
let _pendingUpdateDownloaded = false;
const _pendingListeners = new Set<() => void>();
const CHECK_COOLDOWN_MS = 15 * 60 * 1000;

export function isPendingOtaUpdateReady(): boolean {
  return _pendingUpdateDownloaded;
}

export function subscribePendingOtaUpdate(listener: () => void): () => void {
  _pendingListeners.add(listener);
  return () => {
    _pendingListeners.delete(listener);
  };
}

function markPendingUpdateReady(): void {
  if (_pendingUpdateDownloaded) return;
  _pendingUpdateDownloaded = true;
  _pendingListeners.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
}

export function getOTAUpdateInfo(): OtaUpdateInfo {
  const appVersion = Application.nativeApplicationVersion || "1.0.0";
  const nativeBuildVersion = Application.nativeBuildVersion || "1";
  try {
    return {
      isEnabled: Updates.isEnabled,
      isEmbeddedLaunch: Updates.isEmbeddedLaunch,
      updateId: Updates.updateId ?? null,
      channel: Updates.channel ?? null,
      runtimeVersion: Updates.runtimeVersion ?? null,
      createdAt: Updates.createdAt ?? null,
      appVersion,
      nativeBuildVersion,
    };
  } catch {
    return {
      isEnabled: false,
      isEmbeddedLaunch: true,
      updateId: null,
      channel: null,
      runtimeVersion: null,
      createdAt: null,
      appVersion,
      nativeBuildVersion,
    };
  }
}

/**
 * Checks for and downloads any newly published EAS Update in the background.
 * Runs off-interaction to avoid competing with UI transitions or telemetry charts.
 */
export async function syncOtaUpdateInBackground(silent = true): Promise<boolean> {
  if (__DEV__ || !Updates.isEnabled) {
    return false;
  }
  if (_activeOtaPromise) return _activeOtaPromise;
  _lastCheckTimestamp = Date.now();

  _activeOtaPromise = (async () => {
    try {
      const check = await Updates.checkForUpdateAsync();
      if (check.isAvailable || check.isRollBackToEmbedded) {
        const fetchResult = await Updates.fetchUpdateAsync();
        const ready = Boolean(fetchResult?.isNew || check.isRollBackToEmbedded);
        if (ready) markPendingUpdateReady();
        return ready;
      }
      return false;
    } catch (err: any) {
      if (!silent) {
        console.warn("[OTA] Background update check skipped:", err?.message);
      }
      return false;
    } finally {
      _activeOtaPromise = null;
    }
  })();

  return _activeOtaPromise;
}

/**
 * Registers deferred background OTA check:
 * - Waits 7s after boot so splash, login, and initial Cockpit frames render cleanly
 * - Re-checks silently on app resume after a 15-minute cooldown
 */
export function registerDeferredOtaSync(): () => void {
  if (__DEV__ || !Updates.isEnabled) {
    return () => {};
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  let resumeTimer: ReturnType<typeof setTimeout> | null = null;
  const rafId = requestAnimationFrame(() => {
    timer = setTimeout(() => {
      syncOtaUpdateInBackground(true).catch(() => {});
    }, 7000);
  });

  const sub = AppState.addEventListener("change", (nextState: AppStateStatus) => {
    if (nextState === "active" && Date.now() - _lastCheckTimestamp > CHECK_COOLDOWN_MS) {
      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        syncOtaUpdateInBackground(true).catch(() => {});
      }, 1200);
    }
  });

  return () => {
    cancelAnimationFrame(rafId);
    if (timer) clearTimeout(timer);
    if (resumeTimer) clearTimeout(resumeTimer);
    sub.remove();
  };
}

export async function applyDownloadedOTAUpdate(): Promise<{ success: boolean; message: string }> {
  try {
    if (__DEV__ || !Updates.isEnabled) {
      return {
        success: false,
        message: "OTA updates reload only inside EAS preview/production standalone builds.",
      };
    }
    await Updates.reloadAsync();
    return { success: true, message: "Restarting SolarTrack..." };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Could not restart app. Reopen SolarTrack manually to apply.",
    };
  }
}

/**
 * Manual OTA update check for the Settings screen with progress callback.
 */
export async function checkAndApplyOTAUpdate(
  onStatusChange?: (status: OtaManualStatus) => void,
  confirmRestart?: () => Promise<boolean>,
  lang: "en" | "hi" = "en"
): Promise<{ success: boolean; updated: boolean; pendingRestart?: boolean; message: string }> {
  const isHi = lang === "hi";
  try {
    if (__DEV__ || !Updates.isEnabled) {
      return {
        success: true,
        updated: false,
        message: isHi
          ? "यह टेस्ट वर्जन है। नया फोन ऐप इंस्टॉल करने पर क्लाउड अपडेट अपने-आप मिलेंगी।"
          : "Test mode active. Installed app builds get live updates automatically.",
      };
    }

    if (_activeOtaPromise) {
      onStatusChange?.("checking");
      const downloaded = await _activeOtaPromise;
      if (downloaded) {
        onStatusChange?.("ready");
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        if (confirmRestart && (await confirmRestart())) {
          await Updates.reloadAsync().catch(() => {});
          return {
            success: true,
            updated: true,
            pendingRestart: false,
            message: isHi ? "ऐप फिर से शुरू हुआ।" : "App restarted.",
          };
        }
        return {
          success: true,
          updated: true,
          pendingRestart: true,
          message: isHi
            ? "अपडेट तैयार है! लागू करने के लिए ऐप बंद करके खोलें।"
            : "Update ready! Restart SolarTrack to apply.",
        };
      }
    }

    onStatusChange?.("checking");
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable && !check.isRollBackToEmbedded) {
      onStatusChange?.("idle");
      return {
        success: true,
        updated: false,
        message: isHi
          ? "आपका SolarTrack ऐप पहले से सबसे नए वर्जन पर है।"
          : "Your SolarTrack app is already up to date.",
      };
    }

    onStatusChange?.("downloading");
    const fetchResult = await Updates.fetchUpdateAsync();
    onStatusChange?.("ready");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

    if (confirmRestart && (await confirmRestart())) {
      await Updates.reloadAsync().catch(() => {});
      return {
        success: true,
        updated: true,
        pendingRestart: false,
        message: isHi ? "ऐप फिर से शुरू हुआ।" : "App restarted.",
      };
    }

    return {
      success: true,
      updated: Boolean(fetchResult?.isNew || check.isRollBackToEmbedded),
      pendingRestart: true,
      message: isHi
        ? "नया अपडेट डाउनलोड हो गया! लागू करने के लिए ऐप फिर से खोलें।"
        : "Update downloaded! Restart SolarTrack to apply.",
    };
  } catch (err: any) {
    onStatusChange?.("idle");
    const msg = err?.message || "";
    const isNetwork =
      !msg ||
      msg.includes("Network") ||
      msg.includes("fetch") ||
      msg.includes("timeout") ||
      msg.includes("Unable to resolve host");
    return {
      success: false,
      updated: false,
      message: isNetwork
        ? isHi
          ? "अपडेट सर्वर से संपर्क नहीं हो पाया। इंटरनेट जांचें।"
          : "Could not reach update server. Check your internet connection."
        : msg || (isHi ? "अपडेट जांच नहीं हो सकी।" : "Could not check for updates."),
    };
  }
}
