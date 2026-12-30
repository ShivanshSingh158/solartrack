import React, { useEffect, useRef, useCallback } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./SolarText";
import { Globe } from "lucide-react-native";
import { useAppLanguage } from "../context/LanguageContext";
import { runCapsuleSlide } from "./AppleMotion";

interface LanguageSwitchPillProps {
  compact?: boolean;
  isDark?: boolean;
  variant?: "default" | "glass";
  glassBgColor?: string;
  lightBlend?: Animated.AnimatedInterpolation<number>;
  isLightSky?: boolean;
  skySurfaceBg?: string;
  skyBorderColor?: string;
}

/**
 * Apple iOS animated sliding-capsule language switcher (EN <-> हिंदी).
 * Slides immediately on click with deterministic segment selection.
 */
export const LanguageSwitchPill: React.FC<LanguageSwitchPillProps> = React.memo(
  ({
    compact = false,
    isDark = false,
    variant = "default",
    glassBgColor,
    lightBlend,
    isLightSky = false,
    skySurfaceBg,
    skyBorderColor,
  }) => {
    const { lang, setLang } = useAppLanguage();
    const isHindi = lang === "hi";
    const isGlass = variant === "glass";
    const hasLightMorph = isGlass && Boolean(lightBlend);
    const skyCapsuleBg = isLightSky ? "#0F172A" : "#FFFFFF";
    const skyActiveInk = isLightSky ? "#FFFFFF" : "#0F172A";
    const skyInactiveInk = isLightSky ? "#475569" : "rgba(255, 255, 255, 0.85)";
    const resolvedSkyBg = skySurfaceBg || "rgba(255, 255, 255, 0.16)";
    const resolvedSkyBorder = skyBorderColor || "rgba(255, 255, 255, 0.26)";
    const glassOpacity = lightBlend
      ? lightBlend.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 0],
        })
      : undefined;
    const segWidth = isGlass ? 48 : compact ? 48 : 52;
    const trackPadding = isGlass ? 0 : 2;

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
        isDark &&
          !isGlass && {
            backgroundColor: "rgba(17, 27, 46, 0.92)",
            borderColor: "rgba(255, 255, 255, 0.14)",
          },
        isGlass && [
          styles.outerShellGlass,
          hasLightMorph && { backgroundColor: "transparent", borderWidth: 0 },
          !hasLightMorph &&
            (glassBgColor || skySurfaceBg) && {
              backgroundColor: glassBgColor || resolvedSkyBg,
              borderColor: resolvedSkyBorder,
            },
        ],
      ]}
    >
      {hasLightMorph ? (
        <>
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.morphShellSky,
              {
                backgroundColor: resolvedSkyBg,
                borderColor: resolvedSkyBorder,
                opacity: glassOpacity,
              },
            ]}
          />
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.morphShellLight,
              { opacity: lightBlend },
            ]}
          />
        </>
      ) : null}

      {!compact && !isGlass && (
        <View style={styles.globeWrap}>
          <Globe size={13.5} color={isDark ? "#60A5FA" : "#2563EB"} />
        </View>
      )}

      <View
        style={[
          styles.track,
          {
            padding: trackPadding,
            height: isGlass ? 28 : compact ? 30 : 34,
          },
          isDark && !isGlass && { backgroundColor: "rgba(255, 255, 255, 0.08)" },
          isGlass && { backgroundColor: "transparent" },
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
              overflow: "hidden",
            },
            isDark &&
              !isGlass && {
                backgroundColor: "rgba(255, 255, 255, 0.16)",
                borderColor: "rgba(255, 255, 255, 0.18)",
              },
            isGlass && {
              backgroundColor: hasLightMorph ? "transparent" : skyCapsuleBg,
              borderWidth: 0,
              elevation: hasLightMorph ? 0 : 2,
            },
          ]}
        >
          {hasLightMorph ? (
            <>
              <Animated.View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: skyCapsuleBg, borderRadius: 999, opacity: glassOpacity },
                ]}
              />
              <Animated.View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: "#111827", borderRadius: 999, opacity: lightBlend },
                ]}
              />
            </>
          ) : null}
        </Animated.View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch language to English"
          accessibilityState={{ selected: !isHindi }}
          onPress={() => handleSelect("en")}
          style={[styles.segmentBtn, { width: segWidth }]}
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 2 }}
        >
          {hasLightMorph ? (
            <View style={styles.morphTextWrap}>
              <Animated.View style={{ opacity: glassOpacity }}>
                <Text
                  maxFontSizeMultiplier={1.15}
                  style={[
                    styles.label,
                    compact && styles.labelCompact,
                    !isHindi
                      ? [styles.labelActive, { color: skyActiveInk }]
                      : [styles.labelInactive, { color: skyInactiveInk }],
                  ]}
                  numberOfLines={1}
                >
                  EN
                </Text>
              </Animated.View>
              <Animated.View
                pointerEvents="none"
                style={[styles.morphTextOverlay, { opacity: lightBlend }]}
              >
                <Text
                  maxFontSizeMultiplier={1.15}
                  style={[
                    styles.label,
                    compact && styles.labelCompact,
                    !isHindi
                      ? [styles.labelActive, { color: "#FFFFFF" }]
                      : [styles.labelInactive, { color: "#64748B" }],
                  ]}
                  numberOfLines={1}
                >
                  EN
                </Text>
              </Animated.View>
            </View>
          ) : (
            <Text
              maxFontSizeMultiplier={1.15}
              style={[
                styles.label,
                compact && styles.labelCompact,
                !isHindi
                  ? [
                      styles.labelActive,
                      isGlass
                        ? { color: skyActiveInk }
                        : isDark && { color: "#F8FAFC" },
                    ]
                  : [
                      styles.labelInactive,
                      isGlass
                        ? { color: skyInactiveInk }
                        : isDark && { color: "#94A3B8" },
                    ],
              ]}
              numberOfLines={1}
            >
              EN
            </Text>
          )}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch language to Hindi"
          accessibilityState={{ selected: isHindi }}
          onPress={() => handleSelect("hi")}
          style={[styles.segmentBtn, { width: segWidth }]}
          hitSlop={{ top: 8, bottom: 8, left: 2, right: 4 }}
        >
          {hasLightMorph ? (
            <View style={[styles.morphTextWrap, { minWidth: segWidth }]}>
              <Animated.View style={{ opacity: glassOpacity }}>
                <Text
                  maxFontSizeMultiplier={1.12}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  style={[
                    styles.label,
                    compact && styles.labelCompact,
                    isHindi
                      ? [styles.labelActive, { color: skyActiveInk }]
                      : [styles.labelInactive, { color: skyInactiveInk }],
                  ]}
                  numberOfLines={1}
                >
                  हिंदी
                </Text>
              </Animated.View>
              <Animated.View
                pointerEvents="none"
                style={[styles.morphTextOverlay, { opacity: lightBlend }]}
              >
                <Text
                  maxFontSizeMultiplier={1.12}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  style={[
                    styles.label,
                    compact && styles.labelCompact,
                    isHindi
                      ? [styles.labelActive, { color: "#FFFFFF" }]
                      : [styles.labelInactive, { color: "#64748B" }],
                  ]}
                  numberOfLines={1}
                >
                  हिंदी
                </Text>
              </Animated.View>
            </View>
          ) : (
            <Text
              maxFontSizeMultiplier={1.12}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              style={[
                styles.label,
                compact && styles.labelCompact,
                isHindi
                  ? [
                      styles.labelActive,
                      isGlass
                        ? { color: skyActiveInk }
                        : isDark && { color: "#F8FAFC" },
                    ]
                  : [
                      styles.labelInactive,
                      isGlass
                        ? { color: skyInactiveInk }
                        : isDark && { color: "#94A3B8" },
                    ],
              ]}
              numberOfLines={1}
            >
              हिंदी
            </Text>
          )}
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
    height: 36,
    paddingLeft: 2,
    paddingRight: 2,
    paddingVertical: 2,
  },
  outerShellGlass: {
    height: 36,
    paddingLeft: 3,
    paddingRight: 3,
    paddingVertical: 3,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    borderColor: "rgba(255, 255, 255, 0.26)",
    shadowOpacity: 0,
    elevation: 0,
  },
  morphShellSky: {
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    borderColor: "rgba(255, 255, 255, 0.26)",
  },
  morphShellLight: {
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderColor: "rgba(15, 23, 42, 0.08)",
  },
  morphTextWrap: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  morphTextOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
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
    lineHeight: 16,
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
