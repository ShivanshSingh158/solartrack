import React from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { RefreshCw } from "lucide-react-native";
import { Text } from "./SolarText";
import { SpringPressable } from "./AppleMotion";

interface OfflineRetryCardProps {
  message: string;
  retryLabel: string;
  onRetry: () => void;
  busy?: boolean;
  variant?: "card" | "stage";
  cardBg?: string;
  textMuted?: string;
}

/**
 * Shared 1-tap offline recovery notice used across all 5 tabs when empty cache fails to load.
 */
export const OfflineRetryCard: React.FC<OfflineRetryCardProps> = React.memo(
  ({
    message,
    retryLabel,
    onRetry,
    busy = false,
    variant = "card",
    cardBg = "#FFFFFF",
    textMuted = "#64748B",
  }) => {
    if (variant === "stage") {
      return (
        <View style={styles.stageWrap}>
          <Text style={[styles.stageText, { color: textMuted }]}>{message}</Text>
          <SpringPressable
            onPress={onRetry}
            disabled={busy}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={retryLabel}
            style={[styles.retryPill, busy && { opacity: 0.65 }]}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#1E40AF" />
            ) : (
              <RefreshCw size={13} color="#1E40AF" strokeWidth={2.3} />
            )}
            <Text style={styles.retryPillText}>{retryLabel}</Text>
          </SpringPressable>
        </View>
      );
    }

    return (
      <View style={[styles.cardWrap, { backgroundColor: cardBg }]}>
        <Text style={[styles.cardText, { color: textMuted }]}>{message}</Text>
        <SpringPressable
          onPress={onRetry}
          disabled={busy}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={retryLabel}
          style={[styles.retryPill, busy && { opacity: 0.65 }]}
        >
          {busy ? (
            <ActivityIndicator size="small" color="#1E40AF" />
          ) : (
            <RefreshCw size={13} color="#1E40AF" strokeWidth={2.3} />
          )}
          <Text style={styles.retryPillText}>{retryLabel}</Text>
        </SpringPressable>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  cardWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.025,
    shadowRadius: 8,
    elevation: 1,
  },
  cardText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "500",
    lineHeight: 18,
  },
  stageWrap: {
    minHeight: 182,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    gap: 12,
  },
  stageText: {
    fontSize: 13,
    fontWeight: "500",
    textAlign: "center",
    lineHeight: 19,
  },
  retryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#EFF6FF",
    flexShrink: 0,
  },
  retryPillText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#1E40AF",
    includeFontPadding: false,
  },
});
