import React, { createContext, useContext, useEffect, useMemo, useRef } from "react";
import { Animated, Easing, DimensionValue, View, ViewStyle } from "react-native";
import { useIsTabActive } from "../context/TabActiveContext";

interface ShimmerContextValue {
  opacity: Animated.Value;
  isDark: boolean;
}

const ShimmerContext = createContext<ShimmerContextValue | null>(null);

interface ShimmerHostProps {
  isDark?: boolean;
  active?: boolean;
  children: React.ReactNode;
  style?: ViewStyle;
}

/**
 * Synchronized native-driver shimmer phase host (ZenFit pattern).
 * Shares a single Animated.loop clock across child SkeletonBox placeholders,
 * and stops completely when active=false or enclosing tab is backgrounded.
 */
export const ShimmerHost: React.FC<ShimmerHostProps> = React.memo(
  ({ isDark = false, active = true, children, style }) => {
    const isTabActive = useIsTabActive();
    const effectiveActive = active && isTabActive;
    const opacity = useRef(new Animated.Value(isDark ? 0.35 : 0.45)).current;

    useEffect(() => {
      if (!effectiveActive) {
        opacity.setValue(isDark ? 0.52 : 0.65);
        return;
      }
      const anim = Animated.loop(
        Animated.sequence([
          Animated.timing(opacity, {
            toValue: isDark ? 0.72 : 0.92,
            duration: 780,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: isDark ? 0.32 : 0.44,
            duration: 780,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      );
      anim.start();
      return () => anim.stop();
    }, [isDark, effectiveActive, opacity]);

    const ctx = useMemo(() => ({ opacity, isDark }), [opacity, isDark]);

    return (
      <ShimmerContext.Provider value={ctx}>
        <View style={style}>{children}</View>
      </ShimmerContext.Provider>
    );
  }
);

interface SkeletonBoxProps {
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  isDark?: boolean;
  style?: ViewStyle;
}

/**
 * Inline shimmer skeleton hovering strictly inside an unhydrated data slot
 * while keeping the surrounding static UI headers, labels, and layout intact.
 */
export const SkeletonBox: React.FC<SkeletonBoxProps> = React.memo(
  ({ width = 76, height = 18, borderRadius = 8, isDark = false, style }) => {
    const parentCtx = useContext(ShimmerContext);
    const localOpacity = useRef(new Animated.Value(0.65)).current;

    useEffect(() => {
      if (parentCtx) return;
      const anim = Animated.loop(
        Animated.sequence([
          Animated.timing(localOpacity, {
            toValue: 0.92,
            duration: 780,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(localOpacity, {
            toValue: 0.44,
            duration: 780,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      );
      anim.start();
      return () => anim.stop();
    }, [parentCtx, localOpacity]);

    const resolvedDark = parentCtx ? parentCtx.isDark : isDark;
    const opacityVal = parentCtx ? parentCtx.opacity : localOpacity;
    const baseFill = resolvedDark ? "rgba(255, 255, 255, 0.14)" : "rgba(17, 24, 39, 0.08)";

    return (
      <Animated.View
        pointerEvents="none"
        style={[
          {
            width,
            height,
            borderRadius,
            backgroundColor: baseFill,
            opacity: opacityVal,
          },
          style,
        ]}
      />
    );
  }
);
