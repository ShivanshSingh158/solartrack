import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import * as LocalAuthentication from "expo-local-authentication";
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

const KEYS = {
  ACCESS_TOKEN: "solartrack_access_token_v2",
  QUICK_TOKEN: "solartrack_quick_signin_v2",
  SAVED_PROFILE: "solartrack_saved_profile_v2",
  BIOMETRICS_ENABLED: "solartrack_biometrics_v2",
  V1_CREDENTIAL: "solartrack_v1_cred_fallback_v2",
};

export interface SavedQuickProfile {
  profileId: string | null;
  displayName: string;
  primaryUsername: string;
  plantCount: number;
  capacityKwp: number;
  linkedUsernames: string[];
  savedAtIso: string;
}

async function setSecureItem(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    await AsyncStorage.setItem(key, value);
    return;
  }
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    await AsyncStorage.setItem(key, value);
  }
}

async function getSecureItem(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    return AsyncStorage.getItem(key);
  }
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return AsyncStorage.getItem(key);
  }
}

async function deleteSecureItem(key: string): Promise<void> {
  if (Platform.OS === "web") {
    await AsyncStorage.removeItem(key);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // ignore
  }
  await AsyncStorage.removeItem(key).catch(() => {});
}

export const secureVault = {
  async saveAccessToken(token: string): Promise<void> {
    await setSecureItem(KEYS.ACCESS_TOKEN, token);
  },

  async getAccessToken(): Promise<string | null> {
    return getSecureItem(KEYS.ACCESS_TOKEN);
  },

  async clearAccessToken(): Promise<void> {
    await deleteSecureItem(KEYS.ACCESS_TOKEN);
  },

  async saveQuickSignIn(token: string, profile: SavedQuickProfile): Promise<void> {
    await Promise.all([
      setSecureItem(KEYS.QUICK_TOKEN, token),
      setSecureItem(KEYS.SAVED_PROFILE, JSON.stringify(profile)),
    ]);
  },

  async updateSavedProfileSummary(profile: SavedQuickProfile): Promise<void> {
    const existingQuick = await getSecureItem(KEYS.QUICK_TOKEN);
    if (existingQuick) {
      await setSecureItem(KEYS.SAVED_PROFILE, JSON.stringify(profile));
    }
  },

  async getQuickSignIn(): Promise<{ token: string; profile: SavedQuickProfile } | null> {
    const [token, rawProfile] = await Promise.all([
      getSecureItem(KEYS.QUICK_TOKEN),
      getSecureItem(KEYS.SAVED_PROFILE),
    ]);
    if (!token || !rawProfile) return null;
    try {
      return { token, profile: JSON.parse(rawProfile) };
    } catch {
      return null;
    }
  },

  async clearQuickSignIn(): Promise<void> {
    await Promise.all([
      deleteSecureItem(KEYS.QUICK_TOKEN),
      deleteSecureItem(KEYS.SAVED_PROFILE),
      deleteSecureItem(KEYS.V1_CREDENTIAL),
    ]);
  },

  async saveV1Credential(username: string, password: string): Promise<void> {
    await setSecureItem(KEYS.V1_CREDENTIAL, JSON.stringify({ username, password }));
  },

  async getV1Credential(): Promise<{ username: string; password: string } | null> {
    const raw = await getSecureItem(KEYS.V1_CREDENTIAL);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.username && parsed?.password) return parsed;
    } catch {}
    return null;
  },

  async clearV1Credential(): Promise<void> {
    await deleteSecureItem(KEYS.V1_CREDENTIAL);
  },

  async setBiometricsEnabled(enabled: boolean): Promise<void> {
    await setSecureItem(KEYS.BIOMETRICS_ENABLED, enabled ? "1" : "0");
  },

  async isBiometricsEnabled(): Promise<boolean> {
    const val = await getSecureItem(KEYS.BIOMETRICS_ENABLED);
    return val === "1";
  },

  async canUseBiometrics(): Promise<boolean> {
    if (Platform.OS === "web") return false;
    try {
      const hasHw = await LocalAuthentication.hasHardwareAsync();
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      return hasHw && enrolled;
    } catch {
      return false;
    }
  },

  async promptBiometricAuth(promptMessage: string): Promise<boolean> {
    const available = await this.canUseBiometrics();
    if (!available) return true;
    try {
      const res = await LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel: "Cancel",
        fallbackLabel: "Use Device Passcode",
      });
      return res.success;
    } catch {
      return false;
    }
  },
};

export type HapticKind = "none" | "selection" | "light" | "medium" | "success" | "error";

export function triggerHaptic(type: Exclude<HapticKind, "none"> = "light"): void {
  if (Platform.OS === "web") return;
  try {
    if (type === "success") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else if (type === "error") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    } else if (type === "medium") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } else if (type === "selection") {
      Haptics.selectionAsync().catch(() => {});
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  } catch {
    // ignore
  }
}
