import React, { useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { Globe } from "lucide-react-native";
import { useAppLanguage } from "../context/LanguageContext";

interface LanguageSwitchPillProps {
  compact?: boolean;
}

/**
 * Apple iOS animated sliding-capsule language switcher (EN <-> हिंदी).
 * Uses solid pearl-glass track and high-contrast pure white active capsule
 * so both scripts remain crisp and legible over any backdrop.
 */
export const LanguageSwitchPill: React.FC<LanguageSwitchPillProps> = React.memo(({ compact = false }) => {
  const { lang, setLang, toggleLang } = useAppLanguage();
  const isHindi = lang === "hi";
  const segWidth = compact ? 42 : 49;
  const trackPadding = 3;

  const slideAnim = useRef(new Animated.Value(isHindi ? segWidth : 0)).current;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: isHindi ? segWidth : 0,
      tension: 300,
      friction: 24,
      useNativeDriver: true,
    }).start();
  }, [isHindi, segWidth, slideAnim]);

  return (
    <View style={[styles.outerShell, compact && styles.outerShellCompact]}>
      {!compact && (
        <View style={styles.globeWrap}>
          <Globe size={13.5} color="#059669" />
        </View>
      )}

      <View
        style={[
          styles.track,
          {
            padding: trackPadding,
            height: compact ? 30 : 34,
          },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.activeCapsule,
            {
              width: segWidth,
              top: trackPadding,
              bottom: trackPadding,
              left: trackPadding,
              transform: [{ translateX: slideAnim }],
            },
          ]}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch language to English"
          onPress={() => (isHindi ? setLang("en") : toggleLang())}
          style={[styles.segmentBtn, { width: segWidth }]}
          hitSlop={4}
        >
          <Text
            style={[
              styles.label,
              compact && styles.labelCompact,
              !isHindi ? styles.labelActive : styles.labelInactive,
            ]}
            numberOfLines={1}
          >
            EN
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch language to Hindi"
          onPress={() => (isHindi ? toggleLang() : setLang("hi"))}
          style={[styles.segmentBtn, { width: segWidth }]}
          hitSlop={4}
        >
          <Text
            style={[
              styles.label,
              compact && styles.labelCompact,
              isHindi ? styles.labelActive : styles.labelInactive,
            ]}
            numberOfLines={1}
          >
            हिंदी
          </Text>
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  outerShell: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
    paddingLeft: 9,
    paddingRight: 3,
    paddingVertical: 3,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 2,
  },
  outerShellCompact: {
    paddingLeft: 2,
    paddingRight: 2,
    paddingVertical: 2,
  },
  globeWrap: {
    marginRight: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  track: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(15, 23, 42, 0.055)",
    borderRadius: 999,
    position: "relative",
  },
  activeCapsule: {
    position: "absolute",
    backgroundColor: "#FFFFFF",
    borderRadius: 999,
    borderWidth: 0.5,
    borderColor: "rgba(15, 23, 42, 0.06)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 2,
  },
  segmentBtn: {
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1,
  },
  label: {
    fontSize: 12,
    letterSpacing: -0.1,
    includeFontPadding: false,
  },
  labelCompact: {
    fontSize: 11.5,
  },
  labelActive: {
    color: "#0F172A",
    fontWeight: "700",
  },
  labelInactive: {
    color: "#475569",
    fontWeight: "600",
  },
});
