import React, { useEffect, useRef, useCallback } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./SolarText";
import { Globe } from "lucide-react-native";
import { useAppLanguage } from "../context/LanguageContext";
import { runCapsuleSlide } from "./AppleMotion";

interface LanguageSwitchPillProps {
  compact?: boolean;
  isDark?: boolean;
}

/**
 * Apple iOS animated sliding-capsule language switcher (EN <-> हिंदी).
 * Slides immediately on click with deterministic segment selection.
 */
export const LanguageSwitchPill: React.FC<LanguageSwitchPillProps> = React.memo(({ compact = false, isDark = false }) => {
  const { lang, setLang } = useAppLanguage();
  const isHindi = lang === "hi";
  const segWidth = compact ? 42 : 49;
  const trackPadding = 3;

  const slideAnim = useRef(new Animated.Value(isHindi ? segWidth : 0)).current;
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const lastTargetRef = useRef<"en" | "hi">(lang);
  const lastSegWidthRef = useRef<number>(segWidth);

  useEffect(() => {
    if (lastSegWidthRef.current !== segWidth) {
      lastSegWidthRef.current = segWidth;
      lastTargetRef.current = lang;
      slideAnim.setValue(isHindi ? segWidth : 0);
      return;
    }
    if (lastTargetRef.current !== lang) {
      lastTargetRef.current = lang;
      runCapsuleSlide(slideAnim, isHindi ? segWidth : 0, activeAnimRef, 115);
    }
  }, [lang, isHindi, segWidth, slideAnim]);

  const handleSelect = useCallback(
    (next: "en" | "hi") => {
      if (next === lang) return;
      lastTargetRef.current = next;
      runCapsuleSlide(slideAnim, next === "hi" ? segWidth : 0, activeAnimRef, 115);
      setLang(next);
    },
    [lang, segWidth, slideAnim, setLang]
  );

  return (
    <View
      style={[
        styles.outerShell,
        compact && styles.outerShellCompact,
        isDark && {
          backgroundColor: "rgba(17, 27, 46, 0.92)",
          borderColor: "rgba(255, 255, 255, 0.14)",
        },
      ]}
    >
      {!compact && (
        <View style={styles.globeWrap}>
          <Globe size={13.5} color={isDark ? "#34D399" : "#059669"} />
        </View>
      )}

      <View
        style={[
          styles.track,
          {
            padding: trackPadding,
            height: compact ? 30 : 34,
          },
          isDark && { backgroundColor: "rgba(255, 255, 255, 0.08)" },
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
            isDark && {
              backgroundColor: "rgba(255, 255, 255, 0.16)",
              borderColor: "rgba(255, 255, 255, 0.18)",
            },
          ]}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch language to English"
          accessibilityState={{ selected: !isHindi }}
          onPress={() => handleSelect("en")}
          style={[styles.segmentBtn, { width: segWidth }]}
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 2 }}
        >
          <Text
            maxFontSizeMultiplier={1.15}
            style={[
              styles.label,
              compact && styles.labelCompact,
              !isHindi
                ? [styles.labelActive, isDark && { color: "#F8FAFC" }]
                : [styles.labelInactive, isDark && { color: "#94A3B8" }],
            ]}
            numberOfLines={1}
          >
            EN
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch language to Hindi"
          accessibilityState={{ selected: isHindi }}
          onPress={() => handleSelect("hi")}
          style={[styles.segmentBtn, { width: segWidth }]}
          hitSlop={{ top: 8, bottom: 8, left: 2, right: 4 }}
        >
          <Text
            maxFontSizeMultiplier={1.15}
            style={[
              styles.label,
              compact && styles.labelCompact,
              isHindi
                ? [styles.labelActive, isDark && { color: "#F8FAFC" }]
                : [styles.labelInactive, isDark && { color: "#94A3B8" }],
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
