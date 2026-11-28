import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Platform,
  Animated,
  LayoutChangeEvent,
} from "react-native";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { triggerHaptic } from "../api/secureVault";
import { runCapsuleSlide } from "./AppleMotion";

export type TabId = "cockpit" | "history" | "diagnostics" | "savings" | "settings";

export interface TabItemDef {
  id: TabId;
  label: string;
  Icon: React.ComponentType<{ size: number; color: string }>;
}

interface FloatingPillTabBarProps {
  activeTab: TabId;
  onSelect: (id: TabId) => void;
  tabs: TabItemDef[];
  isDark?: boolean;
}

/**
 * Apple Liquid-Glass Floating Capsule Dock:
 * Instant synchronous capsule glide on click with zero Android blur compositor drag.
 */
export const FloatingPillTabBar: React.FC<FloatingPillTabBarProps> = React.memo(
  ({ activeTab, onSelect, tabs, isDark = false }) => {
    const insets = useSafeAreaInsets();
    const bottomMargin = Math.max(insets.bottom, 12);
    const [rowWidth, setRowWidth] = useState(0);

    const activeIdx = Math.max(
      0,
      tabs.findIndex((t) => t.id === activeTab)
    );
    const slideAnim = useRef(new Animated.Value(0)).current;
    const scaleAnims = useRef(tabs.map(() => new Animated.Value(1))).current;
    const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
    const lastItemWidthRef = useRef<number>(0);
    const lastTargetIdxRef = useRef<number>(activeIdx);

    const padX = 5;
    const itemWidth =
      rowWidth > padX * 2 && tabs.length > 0 ? (rowWidth - padX * 2) / tabs.length : 0;

    useEffect(() => {
      if (itemWidth <= 0) return;
      if (lastItemWidthRef.current !== itemWidth) {
        lastItemWidthRef.current = itemWidth;
        lastTargetIdxRef.current = activeIdx;
        slideAnim.setValue(activeIdx * itemWidth);
        return;
      }
      if (lastTargetIdxRef.current !== activeIdx) {
        lastTargetIdxRef.current = activeIdx;
        runCapsuleSlide(slideAnim, activeIdx * itemWidth, activeAnimRef, 120);
      }
    }, [activeIdx, itemWidth, slideAnim]);

    const handleLayout = useCallback((e: LayoutChangeEvent) => {
      const nextWidth = e.nativeEvent.layout.width;
      if (nextWidth > 0) setRowWidth(nextWidth);
    }, []);

    const handlePressIn = useCallback(
      (idx: number) => {
        const s = scaleAnims[idx];
        if (!s) return;
        Animated.timing(s, {
          toValue: 0.94,
          duration: 45,
          useNativeDriver: true,
        }).start();
      },
      [scaleAnims]
    );

    const handlePressOut = useCallback(
      (idx: number) => {
        const s = scaleAnims[idx];
        if (!s) return;
        Animated.timing(s, {
          toValue: 1,
          duration: 85,
          useNativeDriver: true,
        }).start();
      },
      [scaleAnims]
    );

    const handlePress = useCallback(
      (id: TabId, idx: number) => {
        if (id !== activeTab) {
          triggerHaptic("light");
          lastTargetIdxRef.current = idx;
          if (itemWidth > 0) {
            runCapsuleSlide(slideAnim, idx * itemWidth, activeAnimRef, 120);
          }
          onSelect(id);
        }
      },
      [activeTab, itemWidth, slideAnim, onSelect]
    );

    const innerContent = (
      <View onLayout={handleLayout} style={styles.dockRow}>
        {itemWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.slidingPill,
              {
                width: itemWidth,
                backgroundColor: isDark
                  ? "rgba(255, 255, 255, 0.14)"
                  : "#111827",
                borderColor: isDark
                  ? "rgba(255, 255, 255, 0.22)"
                  : "#111827",
                transform: [{ translateX: slideAnim }],
              },
            ]}
          />
        )}

        {tabs.map(({ id, label, Icon }, idx) => {
          const isActive = activeTab === id;
          const activeInk = "#FFFFFF";
          const inactiveInk = isDark ? "#9CA3AF" : "#6B7280";

          return (
            <Pressable
              key={id}
              style={styles.tabItem}
              hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
              onPressIn={() => handlePressIn(idx)}
              onPressOut={() => handlePressOut(idx)}
              onPress={() => handlePress(id, idx)}
            >
              <Animated.View
                style={[
                  styles.tabInner,
                  { transform: [{ scale: scaleAnims[idx] || 1 }] },
                ]}
              >
                <Icon size={19} color={isActive ? activeInk : inactiveInk} />
                <Text
                  style={[
                    styles.label,
                    {
                      color: isActive ? activeInk : inactiveInk,
                      fontWeight: isActive ? "700" : "500",
                    },
                  ]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              </Animated.View>
            </Pressable>
          );
        })}
      </View>
    );

    return (
      <View
        pointerEvents="box-none"
        style={[styles.outerWrap, { bottom: bottomMargin }]}
      >
        <View
          style={[
            styles.capsule,
            {
              backgroundColor:
                Platform.OS === "ios"
                  ? "rgba(255, 255, 255, 0.68)"
                  : isDark
                  ? "rgba(17, 24, 39, 0.94)"
                  : "rgba(255, 255, 255, 0.96)",
              borderColor: isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(17, 24, 39, 0.08)",
            },
          ]}
        >
          {Platform.OS === "ios" ? (
            <BlurView intensity={84} tint="light" style={styles.blurFill}>
              <LinearGradient
                colors={["rgba(255,255,255,0.0)", "rgba(255,255,255,0.95)", "rgba(255,255,255,0.0)"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.specularRim}
                pointerEvents="none"
              />
              {innerContent}
            </BlurView>
          ) : (
            <View style={styles.blurFill}>
              <LinearGradient
                colors={["rgba(255,255,255,0.0)", "rgba(255,255,255,0.95)", "rgba(255,255,255,0.0)"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.specularRim}
                pointerEvents="none"
              />
              {innerContent}
            </View>
          )}
        </View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  outerWrap: {
    position: "absolute",
    left: 14,
    right: 14,
    zIndex: 999,
  },
  capsule: {
    borderRadius: 28,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.11,
    shadowRadius: 22,
    elevation: 8,
  },
  blurFill: {
    width: "100%",
  },
  specularRim: {
    position: "absolute",
    top: 0,
    left: 20,
    right: 20,
    height: 1,
    zIndex: 2,
  },
  dockRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 5,
    paddingVertical: 5,
    position: "relative",
  },
  slidingPill: {
    position: "absolute",
    left: 5,
    top: 5,
    bottom: 5,
    borderRadius: 23,
    borderWidth: 1,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    minHeight: 46,
    zIndex: 1,
  },
  tabInner: {
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontSize: 10,
    marginTop: 2.5,
    letterSpacing: 0.1,
  },
});
