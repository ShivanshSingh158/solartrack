import React, { useEffect, useMemo, useRef, useCallback, useState } from "react";
import {
  AccessibilityProps,
  Animated,
  Easing,
  Insets,
  LayoutAnimation,
  Platform,
  Pressable,
  UIManager,
  View,
  StyleSheet,
  StyleProp,
  ViewStyle,
  TextStyle,
  LayoutChangeEvent,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "./SolarText";
import { HapticKind, triggerHaptic } from "../api/secureVault";

let _androidLayoutEnabled = false;
export function enableAndroidLayoutAnimations(): void {
  if (_androidLayoutEnabled) return;
  _androidLayoutEnabled = true;
  if (Platform.OS === "android" && typeof UIManager.setLayoutAnimationEnabledExperimental === "function") {
    try {
      UIManager.setLayoutAnimationEnabledExperimental(true);
    } catch {}
  }
}

/**
 * Configures smooth native LayoutAnimation transitions for accordions, edit forms, and chips.
 */
export function configureNextEase(preset: "spring" | "ease" | "snappy" = "spring"): void {
  try {
    enableAndroidLayoutAnimations();
    if (preset === "snappy") {
      LayoutAnimation.configureNext({
        duration: 180,
        create: { type: LayoutAnimation.Types.easeOut, property: LayoutAnimation.Properties.opacity },
        update: { type: LayoutAnimation.Types.easeInEaseOut },
        delete: { type: LayoutAnimation.Types.easeIn, property: LayoutAnimation.Properties.opacity },
      });
      return;
    }
    if (preset === "ease") {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      return;
    }
    LayoutAnimation.configureNext({
      duration: 240,
      create: { type: LayoutAnimation.Types.easeOut, property: LayoutAnimation.Properties.opacity },
      update: { type: LayoutAnimation.Types.spring, springDamping: 0.86 },
      delete: { type: LayoutAnimation.Types.easeIn, property: LayoutAnimation.Properties.opacity },
    });
  } catch {}
}

/**
 * Defers heavy background work briefly until after the urgent UI commit frame settles cleanly.
 */
export function afterTabTransition(fn: () => void, delayMs = 40): { cancel: () => void } {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const raf = requestAnimationFrame(() => {
    if (cancelled) return;
    timer = setTimeout(() => {
      if (!cancelled) fn();
    }, delayMs);
  });
  return {
    cancel: () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    },
  };
}

/**
 * Interrupt-safe Cupertino spring glide on native UI thread for segmented/dock indicator pills.
 */
export const TAB_SWITCH_SPRING_CONFIG = {
  stiffness: 480,
  damping: 34,
  mass: 0.72,
  overshootClamping: true,
  useNativeDriver: true,
} as const;

export function runCapsuleSlide(
  anim: Animated.Value,
  toValue: number,
  activeRef?: React.MutableRefObject<Animated.CompositeAnimation | null>,
  _duration = 120
): void {
  if (activeRef?.current) {
    activeRef.current.stop();
  }
  const composite = Animated.spring(anim, {
    toValue,
    ...TAB_SWITCH_SPRING_CONFIG,
  });
  if (activeRef) {
    activeRef.current = composite;
  }
  composite.start(() => {
    if (activeRef?.current === composite) {
      activeRef.current = null;
    }
  });
}

/**
 * Crisp horizontal iOS lock-screen shake on validation or wrong-password errors.
 */
export function runErrorShake(anim: Animated.Value): void {
  anim.setValue(0);
  Animated.sequence([
    Animated.timing(anim, { toValue: 8, duration: 46, useNativeDriver: true }),
    Animated.timing(anim, { toValue: -8, duration: 46, useNativeDriver: true }),
    Animated.timing(anim, { toValue: 6, duration: 42, useNativeDriver: true }),
    Animated.timing(anim, { toValue: -6, duration: 42, useNativeDriver: true }),
    Animated.timing(anim, { toValue: 3, duration: 38, useNativeDriver: true }),
    Animated.timing(anim, { toValue: 0, duration: 38, useNativeDriver: true }),
  ]).start();
}

interface SpringPressableProps extends AccessibilityProps {
  onPress?: () => void;
  disabled?: boolean;
  scaleTo?: number;
  haptic?: HapticKind;
  hitSlop?: Insets | number;
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

const DEFAULT_PRESSABLE_HIT_SLOP = { top: 4, bottom: 4, left: 4, right: 4 } as const;

/**
 * Cupertino-style tactile spring button/row wrapper.
 * Scales smoothly to ~0.965 on touch down and rebounds with an iOS spring curve.
 */
export const SpringPressable: React.FC<SpringPressableProps> = React.memo(
  ({
    onPress,
    disabled = false,
    scaleTo = 0.968,
    haptic = "light",
    hitSlop,
    style,
    containerStyle,
    accessibilityRole = "button",
    accessibilityLabel,
    accessibilityHint,
    accessibilityState,
    children,
    ...restA11y
  }) => {
    const scale = useRef(new Animated.Value(1)).current;
    const opacity = useRef(new Animated.Value(1)).current;
    const outerStyle = useMemo(() => {
      const flatStyle = StyleSheet.flatten(style) || {};
      const pressableFlexStyle: Record<string, unknown> = {};
      if (flatStyle.flex !== undefined) pressableFlexStyle.flex = flatStyle.flex;
      if (flatStyle.flexGrow !== undefined) pressableFlexStyle.flexGrow = flatStyle.flexGrow;
      if (flatStyle.flexShrink !== undefined) pressableFlexStyle.flexShrink = flatStyle.flexShrink;
      if (flatStyle.flexBasis !== undefined) pressableFlexStyle.flexBasis = flatStyle.flexBasis;
      if (flatStyle.alignSelf !== undefined) pressableFlexStyle.alignSelf = flatStyle.alignSelf;
      return containerStyle
        ? [pressableFlexStyle as ViewStyle, containerStyle]
        : (pressableFlexStyle as ViewStyle);
    }, [style, containerStyle]);
    const innerStyle = useMemo(
      () => [style, { transform: [{ scale }], opacity }],
      [style, scale, opacity]
    );
    const mergedAccessibilityState = useMemo(
      () => (accessibilityState ? { ...accessibilityState, disabled } : { disabled }),
      [accessibilityState, disabled]
    );

    const handlePressIn = useCallback(() => {
      if (disabled) return;
      Animated.parallel([
        Animated.spring(scale, {
          toValue: scaleTo,
          tension: 520,
          friction: 26,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.86,
          duration: 40,
          useNativeDriver: true,
        }),
      ]).start();
    }, [disabled, scaleTo, scale, opacity]);

    const handlePressOut = useCallback(() => {
      Animated.parallel([
        Animated.spring(scale, {
          toValue: 1,
          tension: 440,
          friction: 24,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 80,
          useNativeDriver: true,
        }),
      ]).start();
    }, [scale, opacity]);

    const handlePress = useCallback(() => {
      if (disabled || !onPress) return;
      if (haptic !== "none") triggerHaptic(haptic);
      onPress();
    }, [disabled, onPress, haptic]);

    return (
      <Pressable
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={handlePress}
        disabled={disabled}
        hitSlop={hitSlop ?? DEFAULT_PRESSABLE_HIT_SLOP}
        accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={mergedAccessibilityState}
        {...restA11y}
        style={outerStyle}
      >
        <Animated.View style={innerStyle}>
          {children}
        </Animated.View>
      </Pressable>
    );
  }
);

interface IosRowPressableProps extends AccessibilityProps {
  onPress?: () => void;
  disabled?: boolean;
  isDark?: boolean;
  haptic?: HapticKind;
  hitSlop?: Insets | number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Native iOS UITableViewCell press feedback: subtle press highlight tint with zero rubber-band scale.
 */
export const IosRowPressable: React.FC<IosRowPressableProps> = React.memo(
  ({
    onPress,
    disabled = false,
    isDark = false,
    haptic = "light",
    hitSlop,
    style,
    accessibilityRole = "button",
    accessibilityLabel,
    accessibilityHint,
    accessibilityState,
    children,
    ...restA11y
  }) => {
    const mergedAccessibilityState = useMemo(
      () => (accessibilityState ? { ...accessibilityState, disabled } : { disabled }),
      [accessibilityState, disabled]
    );
    const highlightBg = isDark ? "#1E293B" : "#F1F5F9";

    const handlePress = useCallback(() => {
      if (disabled || !onPress) return;
      if (haptic !== "none") triggerHaptic(haptic);
      onPress();
    }, [disabled, onPress, haptic]);

    return (
      <Pressable
        onPress={handlePress}
        disabled={disabled}
        hitSlop={hitSlop}
        accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={mergedAccessibilityState}
        {...restA11y}
        style={({ pressed }) => [
          style,
          pressed && !disabled ? { backgroundColor: highlightBg } : null,
        ]}
      >
        {children}
      </Pressable>
    );
  }
);

export function scrollAnimatedToTop(scrollRef: React.RefObject<any>): void {
  const node = scrollRef?.current;
  if (!node) return;
  if (typeof node.scrollTo === "function") {
    node.scrollTo({ y: 0, animated: true });
    return;
  }
  const inner = typeof node.getNode === "function" ? node.getNode() : null;
  if (inner && typeof inner.scrollTo === "function") {
    inner.scrollTo({ y: 0, animated: true });
  }
}

interface FadeSlideInProps {
  delay?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Calm iOS entrance animation for screen hero & sheet sections.
 */
export const FadeSlideIn: React.FC<FadeSlideInProps> = React.memo(
  ({ delay = 0, distance = 14, style, children }) => {
    const opacity = useRef(new Animated.Value(0)).current;
    const translateY = useRef(new Animated.Value(distance)).current;

    useEffect(() => {
      const timer = setTimeout(() => {
        Animated.parallel([
          Animated.timing(opacity, {
            toValue: 1,
            duration: 380,
            useNativeDriver: true,
          }),
          Animated.spring(translateY, {
            toValue: 0,
            tension: 110,
            friction: 16,
            useNativeDriver: true,
          }),
        ]).start();
      }, delay);
      return () => clearTimeout(timer);
    }, [delay, opacity, translateY]);

    return (
      <Animated.View style={[style, { opacity, transform: [{ translateY }] }]}>
        {children}
      </Animated.View>
    );
  }
);

interface AppleSwitchProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  activeTrackColor?: string;
  inactiveTrackColor?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

/**
 * Authentic 51x31 Apple UISwitch with spring-sliding thumb and accessible switch semantics.
 */
export const AppleSwitch: React.FC<AppleSwitchProps> = React.memo(
  ({
    value,
    onValueChange,
    disabled = false,
    activeTrackColor = "#111827",
    inactiveTrackColor = "rgba(148, 163, 184, 0.30)",
    accessibilityLabel,
    accessibilityHint,
  }) => {
    const slide = useRef(new Animated.Value(value ? 1 : 0)).current;

    useEffect(() => {
      Animated.spring(slide, {
        toValue: value ? 1 : 0,
        tension: 420,
        friction: 26,
        useNativeDriver: true,
      }).start();
    }, [value, slide]);

    const thumbTranslate = slide.interpolate({
      inputRange: [0, 1],
      outputRange: [2, 22],
    });

    return (
      <Pressable
        disabled={disabled}
        accessibilityRole="switch"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ checked: value, disabled }}
        onPress={() => {
          if (disabled) return;
          triggerHaptic("light");
          onValueChange(!value);
        }}
        hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
        style={[
          styles.switchTrack,
          {
            backgroundColor: value ? activeTrackColor : inactiveTrackColor,
            opacity: disabled ? 0.45 : 1,
          },
        ]}
      >
        <Animated.View
          style={[
            styles.switchThumb,
            { transform: [{ translateX: thumbTranslate }] },
          ]}
        />
      </Pressable>
    );
  }
);

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
}

interface AppleSegmentedControlProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  selectedId: T;
  onSelect: (id: T) => void;
  isDark?: boolean;
  variant?: "default" | "glass";
  accentColor?: string;
  glassTrackBg?: string;
  glassTrackBorder?: string;
  glassActiveInk?: string;
  glassInactiveInk?: string;
}

/**
 * Genuine iOS sliding frosted capsule UISegmentedControl.
 * Starts capsule glide immediately on press without waiting for parent re-render.
 */
export function AppleSegmentedControl<T extends string>({
  options,
  selectedId,
  onSelect,
  isDark = false,
  variant = "default",
  glassTrackBg,
  glassTrackBorder,
  glassActiveInk,
  glassInactiveInk,
}: AppleSegmentedControlProps<T>) {
  const isGlass = variant === "glass";
  const [trackWidth, setTrackWidth] = useState(0);
  const [visualSelectedId, setVisualSelectedId] = useState<T>(selectedId);
  useEffect(() => {
    setVisualSelectedId(selectedId);
  }, [selectedId]);

  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.id === visualSelectedId)
  );
  const slideAnim = useRef(new Animated.Value(0)).current;
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const lastThumbWidthRef = useRef<number>(0);
  const lastTargetIdxRef = useRef<number>(activeIdx);

  const padding = 3;
  const thumbWidth =
    trackWidth > padding * 2 && options.length > 0
      ? (trackWidth - padding * 2) / options.length
      : 0;

  useEffect(() => {
    if (thumbWidth <= 0) return;
    if (lastThumbWidthRef.current !== thumbWidth) {
      lastThumbWidthRef.current = thumbWidth;
      lastTargetIdxRef.current = activeIdx;
      slideAnim.setValue(activeIdx * thumbWidth);
      return;
    }
    if (lastTargetIdxRef.current !== activeIdx) {
      lastTargetIdxRef.current = activeIdx;
      runCapsuleSlide(slideAnim, activeIdx * thumbWidth, activeAnimRef, 120);
    }
  }, [activeIdx, thumbWidth, slideAnim]);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) setTrackWidth(w);
  }, []);

  return (
    <View
      onLayout={handleLayout}
      accessibilityRole="tablist"
          style={[
            styles.segTrack,
            {
              backgroundColor: isGlass
                ? glassTrackBg || "rgba(255, 255, 255, 0.16)"
                : isDark
                ? "rgba(255, 255, 255, 0.08)"
                : "rgba(17, 24, 39, 0.06)",
              borderColor: isGlass
                ? glassTrackBorder || "rgba(255, 255, 255, 0.24)"
                : isDark
                ? "rgba(255, 255, 255, 0.07)"
                : "rgba(17, 24, 39, 0.05)",
            },
            isGlass && { borderRadius: 999 },
          ]}
        >
          {thumbWidth > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.segThumb,
                {
                  width: thumbWidth,
                  backgroundColor: isGlass
                    ? "#FFFFFF"
                    : isDark
                    ? "rgba(31, 41, 55, 0.94)"
                    : "rgba(255, 255, 255, 0.98)",
                  borderColor: isGlass
                    ? "rgba(255, 255, 255, 0.4)"
                    : isDark
                    ? "rgba(255, 255, 255, 0.14)"
                    : "rgba(17, 24, 39, 0.07)",
                  transform: [{ translateX: slideAnim }],
                },
                isGlass && { borderRadius: 999, elevation: 0, shadowOpacity: 0.06 },
              ]}
            />
          )}
      {options.map((opt, idx) => {
        const isActive = opt.id === visualSelectedId;
        return (
          <Pressable
            key={opt.id}
            style={styles.segItem}
            hitSlop={6}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={opt.label}
            onPress={() => {
              if (!isActive) {
                triggerHaptic("selection");
                setVisualSelectedId(opt.id);
                lastTargetIdxRef.current = idx;
                if (thumbWidth > 0) {
                  runCapsuleSlide(slideAnim, idx * thumbWidth, activeAnimRef);
                }
                onSelect(opt.id);
              }
            }}
          >
            <Text
              style={[
                styles.segLabel as TextStyle,
                {
                  color: isGlass
                    ? isActive
                      ? glassActiveInk || "#0F172A"
                      : glassInactiveInk || "rgba(255, 255, 255, 0.88)"
                    : isActive
                    ? isDark
                      ? "#F9FAFB"
                      : "#111827"
                    : isDark
                    ? "#CBD5E1"
                    : "#475569",
                  fontWeight: isActive ? "600" : "500",
                },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              maxFontSizeMultiplier={1.16}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

interface AnimatedSubTabPaneProps {
  visible: boolean;
  children: React.ReactNode;
}

/**
 * Instant keep-alive sub-tab pane: lazily mounts on first visit, keeps SVG charts in memory,
 * and adds a crisp 140ms UI-thread opacity + 6px lift when switching sub-modes.
 */
export const AnimatedSubTabPane: React.FC<AnimatedSubTabPaneProps> = React.memo(
  ({ visible, children }) => {
    const hasMountedRef = useRef<boolean>(visible);
    const wasVisibleRef = useRef<boolean>(visible);
    if (visible) hasMountedRef.current = true;

    const fadeAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;
    const liftAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
      if (visible && !wasVisibleRef.current) {
        fadeAnim.setValue(0.82);
        liftAnim.setValue(2);
        Animated.parallel([
          Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 75,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.spring(liftAnim, {
            toValue: 0,
            stiffness: 520,
            damping: 36,
            useNativeDriver: true,
          }),
        ]).start();
      }
      wasVisibleRef.current = visible;
    }, [visible, fadeAnim, liftAnim]);

    if (!hasMountedRef.current) return null;

    return (
      <View
        collapsable={false}
        pointerEvents={visible ? "auto" : "none"}
        accessibilityElementsHidden={!visible}
        importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
        style={visible ? undefined : styles.hiddenPane}
      >
        <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: liftAnim }] }}>
          {children}
        </Animated.View>
      </View>
    );
  }
);

interface AnimatedProgressFillProps {
  progress: number;
  height?: number;
  borderRadius?: number;
  trackColor?: string;
  colors: readonly [string, string, ...string[]];
  style?: StyleProp<ViewStyle>;
}

/**
 * Smooth native-driver progress track using clip + GPU translateX spring (zero layout thrash).
 */
export const AnimatedProgressFill: React.FC<AnimatedProgressFillProps> = React.memo(
  ({
    progress,
    height = 8,
    borderRadius = 4,
    trackColor = "rgba(15, 23, 42, 0.08)",
    colors,
    style,
  }) => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
    const [trackW, setTrackW] = useState(0);
    const animProg = useRef(new Animated.Value(clamped)).current;

    useEffect(() => {
      Animated.spring(animProg, {
        toValue: clamped,
        stiffness: 220,
        damping: 26,
        mass: 0.9,
        useNativeDriver: true,
      }).start();
    }, [clamped, animProg]);

    const handleLayout = useCallback((e: LayoutChangeEvent) => {
      const w = e.nativeEvent.layout.width;
      if (w > 0) setTrackW(w);
    }, []);

    const translateX =
      trackW > 0
        ? animProg.interpolate({
            inputRange: [0, 1],
            outputRange: [-trackW, 0],
          })
        : 0;

    return (
      <View
        onLayout={handleLayout}
        style={[
          {
            height,
            borderRadius,
            backgroundColor: trackColor,
            overflow: "hidden",
          },
          style,
        ]}
      >
        {trackW > 0 ? (
          <Animated.View
            style={{
              width: trackW,
              height,
              borderRadius,
              overflow: "hidden",
              transform: [{ translateX }],
            }}
          >
            <LinearGradient
              colors={colors}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={{ flex: 1, borderRadius }}
            />
          </Animated.View>
        ) : null}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  switchTrack: {
    width: 51,
    height: 31,
    borderRadius: 16,
    justifyContent: "center",
  },
  switchThumb: {
    width: 27,
    height: 27,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 3,
    elevation: 2,
  },
  segTrack: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    padding: 3,
    borderWidth: 1,
    position: "relative",
  },
  segThumb: {
    position: "absolute",
    top: 3,
    left: 3,
    bottom: 3,
    borderRadius: 11,
    borderWidth: 0.5,
    shadowColor: "#12261D",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
    elevation: 2,
  },
  segItem: {
    flex: 1,
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    zIndex: 1,
  },
  segLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    letterSpacing: -0.2,
  },
  hiddenPane: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    opacity: 0,
    zIndex: -1,
  },
});
