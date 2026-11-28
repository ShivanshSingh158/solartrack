import React, { useEffect, useRef, useCallback, useState, startTransition } from "react";
import {
  Animated,
  Easing,
  Pressable,
  View,
  Text,
  StyleSheet,
  StyleProp,
  ViewStyle,
  TextStyle,
  LayoutChangeEvent,
} from "react-native";
import { triggerHaptic } from "../api/secureVault";

/**
 * Interrupt-safe Cupertino spring glide on native UI thread for segmented/dock indicator pills.
 */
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
    stiffness: 520,
    damping: 36,
    mass: 0.72,
    overshootClamping: true,
    useNativeDriver: true,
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

interface SpringPressableProps {
  onPress?: () => void;
  disabled?: boolean;
  scaleTo?: number;
  haptic?: "none" | "light" | "medium" | "success";
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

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
    style,
    containerStyle,
    children,
  }) => {
    const scale = useRef(new Animated.Value(1)).current;
    const opacity = useRef(new Animated.Value(1)).current;
    const flatStyle = StyleSheet.flatten(style) || {};
    const pressableFlexStyle: ViewStyle = {
      ...(flatStyle.flex !== undefined ? { flex: flatStyle.flex } : null),
      ...(flatStyle.flexGrow !== undefined ? { flexGrow: flatStyle.flexGrow } : null),
      ...(flatStyle.flexShrink !== undefined ? { flexShrink: flatStyle.flexShrink } : null),
      ...(flatStyle.flexBasis !== undefined ? { flexBasis: flatStyle.flexBasis } : null),
      ...(flatStyle.alignSelf !== undefined ? { alignSelf: flatStyle.alignSelf } : null),
    };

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
        style={[pressableFlexStyle, containerStyle]}
      >
        <Animated.View style={[style, { transform: [{ scale }], opacity }]}>
          {children}
        </Animated.View>
      </Pressable>
    );
  }
);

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
}

/**
 * Authentic 51x31 Apple UISwitch with spring-sliding thumb and botanical emerald active fill.
 */
export const AppleSwitch: React.FC<AppleSwitchProps> = React.memo(
  ({
    value,
    onValueChange,
    disabled = false,
    activeTrackColor = "#111827",
    inactiveTrackColor = "rgba(17, 24, 39, 0.16)",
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
        onPress={() => {
          if (disabled) return;
          triggerHaptic("light");
          onValueChange(!value);
        }}
        hitSlop={6}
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
  accentColor?: string;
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
}: AppleSegmentedControlProps<T>) {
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
  const pendingRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pendingRafRef.current != null) {
        cancelAnimationFrame(pendingRafRef.current);
      }
    };
  }, []);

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
      style={[
        styles.segTrack,
        {
          backgroundColor: isDark
            ? "rgba(255, 255, 255, 0.08)"
            : "rgba(17, 24, 39, 0.06)",
          borderColor: isDark
            ? "rgba(255, 255, 255, 0.07)"
            : "rgba(17, 24, 39, 0.05)",
        },
      ]}
    >
      {thumbWidth > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.segThumb,
            {
              width: thumbWidth,
              backgroundColor: isDark
                ? "rgba(31, 41, 55, 0.94)"
                : "rgba(255, 255, 255, 0.98)",
              borderColor: isDark
                ? "rgba(255, 255, 255, 0.14)"
                : "rgba(17, 24, 39, 0.07)",
              transform: [{ translateX: slideAnim }],
            },
          ]}
        />
      )}
      {options.map((opt, idx) => {
        const isActive = opt.id === visualSelectedId;
        return (
          <Pressable
            key={opt.id}
            style={styles.segItem}
            hitSlop={4}
            onPress={() => {
              if (!isActive) {
                triggerHaptic("light");
                setVisualSelectedId(opt.id);
                lastTargetIdxRef.current = idx;
                if (thumbWidth > 0) {
                  runCapsuleSlide(slideAnim, idx * thumbWidth, activeAnimRef);
                }
              }
              if (pendingRafRef.current != null) {
                cancelAnimationFrame(pendingRafRef.current);
              }
              pendingRafRef.current = requestAnimationFrame(() => {
                pendingRafRef.current = null;
                startTransition(() => {
                  onSelect(opt.id);
                });
              });
            }}
          >
            <Text
              style={[
                styles.segLabel as TextStyle,
                {
                  color: isActive
                    ? isDark
                      ? "#F9FAFB"
                      : "#111827"
                    : isDark
                    ? "#9CA3AF"
                    : "#6B7280",
                  fontWeight: "600",
                },
              ]}
              numberOfLines={1}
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
 * Instant keep-alive sub-tab pane: lazily mounts on first visit, then toggles
 * visibility in 0ms without unmounting or rebuilding SVG charts on tab clicks.
 */
export const AnimatedSubTabPane: React.FC<AnimatedSubTabPaneProps> = React.memo(
  ({ visible, children }) => {
    const hasMountedRef = useRef<boolean>(visible);
    if (visible) hasMountedRef.current = true;
    if (!hasMountedRef.current) return null;

    return (
      <View collapsable={false} style={visible ? undefined : styles.hiddenPane}>
        {children}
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
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    zIndex: 1,
  },
  segLabel: {
    fontSize: 12.5,
    letterSpacing: -0.2,
  },
  hiddenPane: {
    display: "none",
  },
});
