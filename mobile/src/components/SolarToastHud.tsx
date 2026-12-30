import React, { useEffect, useRef, useState, useCallback } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AlertCircle, CheckCircle2, Info } from "lucide-react-native";
import { Text } from "./SolarText";
import { triggerHaptic } from "../api/secureVault";

export interface SolarToastPayload {
  message: string;
  tone?: "success" | "info" | "error";
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  durationMs?: number;
}

type ToastListener = (payload: SolarToastPayload | null) => void;
const toastListeners = new Set<ToastListener>();

export function showSolarToast(payload: SolarToastPayload): void {
  toastListeners.forEach((fn) => {
    try {
      fn(payload);
    } catch {}
  });
}

export function hideSolarToast(): void {
  toastListeners.forEach((fn) => {
    try {
      fn(null);
    } catch {}
  });
}

/**
 * Floating iOS HUD status pill hovering above the bottom dock with optional 1-tap Undo/action.
 */
export const SolarToastHudHost: React.FC = React.memo(() => {
  const insets = useSafeAreaInsets();
  const bottomOffset = Math.max(insets.bottom, 12) + 70;
  const [toast, setToast] = useState<(SolarToastPayload & { id: number }) | null>(null);
  const seqRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const actionBusyRef = useRef(false);

  const dismissNow = useCallback(
    (id?: number) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      Animated.timing(anim, {
        toValue: 0,
        duration: 150,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setToast((curr) => (id == null || curr?.id === id ? null : curr));
        }
      });
    },
    [anim]
  );

  useEffect(() => {
    const listener: ToastListener = (payload) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (!payload) {
        dismissNow();
        return;
      }
      const nextId = ++seqRef.current;
      actionBusyRef.current = false;
      setToast({ ...payload, id: nextId });
      anim.stopAnimation();
      anim.setValue(0);
      Animated.spring(anim, {
        toValue: 1,
        stiffness: 420,
        damping: 28,
        mass: 0.78,
        useNativeDriver: true,
      }).start();
      const ms = payload.durationMs ?? (payload.actionLabel ? 4600 : 3200);
      timerRef.current = setTimeout(() => {
        dismissNow(nextId);
      }, ms);
    };

    toastListeners.add(listener);
    return () => {
      toastListeners.delete(listener);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [anim, dismissNow]);

  if (!toast) return null;

  const tone = toast.tone || "success";
  const IconComp =
    tone === "error" ? AlertCircle : tone === "info" ? Info : CheckCircle2;
  const iconColor =
    tone === "error" ? "#F87171" : tone === "info" ? "#60A5FA" : "#34D399";

  return (
    <View pointerEvents="box-none" style={[styles.hostWrap, { bottom: bottomOffset }]}>
      <Animated.View
        style={[
          styles.pill,
          {
            opacity: anim,
            transform: [
              {
                translateY: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [14, 0],
                }),
              },
              {
                scale: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.95, 1],
                }),
              },
            ],
          },
        ]}
      >
        <Pressable onPress={() => dismissNow(toast.id)} style={styles.mainTap}>
          <IconComp size={16} color={iconColor} strokeWidth={2.2} />
          <Text style={styles.msgText} numberOfLines={2}>
            {toast.message}
          </Text>
        </Pressable>

        {toast.actionLabel && toast.onAction ? (
          <Pressable
            hitSlop={10}
            onPress={() => {
              if (actionBusyRef.current) return;
              actionBusyRef.current = true;
              triggerHaptic("medium");
              const fn = toast.onAction;
              dismissNow(toast.id);
              void fn?.();
            }}
            style={styles.actionBtn}
          >
            <Text style={styles.actionText}>{toast.actionLabel}</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  hostWrap: {
    position: "absolute",
    left: 18,
    right: 18,
    alignItems: "center",
    zIndex: 1050,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: "100%",
    backgroundColor: "#111827",
    borderRadius: 999,
    paddingVertical: 9,
    paddingLeft: 14,
    paddingRight: 14,
    gap: 10,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
    elevation: 9,
  },
  mainTap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
  },
  msgText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: "500",
    color: "#FFFFFF",
    flexShrink: 1,
  },
  actionBtn: {
    paddingLeft: 10,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: "rgba(255, 255, 255, 0.22)",
  },
  actionText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: "600",
    color: "#60A5FA",
  },
});
