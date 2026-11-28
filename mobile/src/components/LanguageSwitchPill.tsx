import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useAppLanguage } from "../context/LanguageContext";
import { SpringPressable } from "./AppleMotion";

interface LanguageSwitchPillProps {
  compact?: boolean;
}

/**
 * Clean upper-corner language switcher toggle (English <-> हिंदी).
 * Keeps identical footprint so toggling never shifts headers or dates.
 */
export const LanguageSwitchPill: React.FC<LanguageSwitchPillProps> = React.memo(({ compact = false }) => {
  const { lang, toggleLang } = useAppLanguage();
  const isHindi = lang === "hi";

  return (
    <SpringPressable
      onPress={toggleLang}
      scaleTo={0.94}
      haptic="light"
      style={[
        styles.pill,
        compact && styles.pillCompact,
        {
          backgroundColor: "rgba(255, 255, 255, 0.86)",
          borderColor: "rgba(17, 24, 39, 0.10)",
        },
      ]}
    >
      <View style={[styles.badgeSide, !isHindi && styles.badgeSideActive]}>
        <Text style={[styles.badgeText, !isHindi && styles.badgeTextActive]}>EN</Text>
      </View>
      <View style={[styles.badgeSide, isHindi && styles.badgeSideActive]}>
        <Text style={[styles.badgeText, isHindi && styles.badgeTextActive]}>हिं</Text>
      </View>
    </SpringPressable>
  );
});

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 99,
    borderWidth: 1,
    padding: 2,
    gap: 2,
  },
  pillCompact: {
    padding: 2,
  },
  badgeSide: {
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 99,
  },
  badgeSideActive: {
    backgroundColor: "#111827",
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#6B7280",
    includeFontPadding: false,
  },
  badgeTextActive: {
    color: "#FFFFFF",
  },
});
