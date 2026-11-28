import React, { useEffect, useRef, useState, useCallback, startTransition } from "react";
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

interface TabDockItemProps {
  id: TabId;
  idx: number;
  label: string;
  Icon: TabItemDef["Icon"];
  isActive: boolean;
  isDark: boolean;
  scaleAnim: Animated.Value;
  onPressIn: (idx: number) => void;
  onPressOut: (idx: number) => void;
  onPress: (id: TabId, idx: number) => void;
}

const TabDockItem: React.FC<TabDockItemProps> = React.memo(
  ({
    id,
    idx,
    label,
    Icon,
    isActive,
    isDark,
    scaleAnim,
    onPressIn,
    onPressOut,
    onPress,
  }) => {
    const activeInk = "#FFFFFF";
    const inactiveInk = isDark ? "#9CA3AF" : "#6B7280";

    const handleIn = useCallback(() => onPressIn(idx), [onPressIn, idx]);
    const handleOut = useCallback(() => onPressOut(idx), [onPressOut, idx]);
    const handleTap = useCallback(() => onPress(id, idx), [onPress, id, idx]);

    return (
      <Pressable
        style={styles.tabItem}
        hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
        onPressIn={handleIn}
        onPressOut={handleOut}
        onPress={handleTap}
      >
        <Animated.View
          style={[
            styles.tabInner,
            { transform: [{ scale: scaleAnim }] },
          ]}
        >
          <Icon size={19} color={isActive ? activeInk : inactiveInk} />
          <Text
            style={[
              styles.label,
              {
                color: isActive ? activeInk : inactiveInk,
              },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </Animated.View>
      </Pressable>
    );
  }
);

/**
 * Apple Liquid-Glass Floating Capsule Dock:
 * UI-thread native spring capsule glide decoupled from scene transition by 1 vsync,
 * constant font-weight typography (zero Android text relayout), and GPU layer caching.
 */
export const FloatingPillTabBar: React.FC<FloatingPillTabBarProps> = React.memo(
  ({ activeTab, onSelect, tabs, isDark = false }) => {
    const insets = useSafeAreaInsets();
    const bottomMargin = Math.max(insets.bottom, 12);
    const [rowWidth, setRowWidth] = useState(0);
    // Optimistic local tab indicator so the dock updates instantaneously even before transition commits
    const [visualTab, setVisualTab] = useState<TabId>(activeTab);

    useEffect(() => {
      setVisualTab(activeTab);
    }, [activeTab]);

    const activeIdx = Math.max(
      0,
      tabs.findIndex((t) => t.id === visualTab)
    );
    const slideAnim = useRef(new Animated.Value(0)).current;
    const scaleAnims = useRef(tabs.map(() => new Animated.Value(1))).current;
    const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
    const lastItemWidthRef = useRef<number>(0);
    const lastTargetIdxRef = useRef<number>(activeIdx);
    const pendingSelectRafRef = useRef<number | null>(null);
    const visualTabRef = useRef<TabId>(visualTab);
    visualTabRef.current = visualTab;

    const padX = 5;
    const itemWidth =
      rowWidth > padX * 2 && tabs.length > 0 ? (rowWidth - padX * 2) / tabs.length : 0;

    useEffect(() => {
      return () => {
        if (pendingSelectRafRef.current != null) {
          cancelAnimationFrame(pendingSelectRafRef.current);
        }
      };
    }, []);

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
        runCapsuleSlide(slideAnim, activeIdx * itemWidth, activeAnimRef);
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
          duration: 40,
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
          duration: 75,
          useNativeDriver: true,
        }).start();
      },
      [scaleAnims]
    );

    const handlePress = useCallback(
      (id: TabId, idx: number) => {
        if (id === visualTabRef.current) return;
        triggerHaptic("light");
        visualTabRef.current = id;
        setVisualTab(id);
        lastTargetIdxRef.current = idx;
        if (itemWidth > 0) {
          runCapsuleSlide(slideAnim, idx * itemWidth, activeAnimRef);
        }
        if (pendingSelectRafRef.current != null) {
          cancelAnimationFrame(pendingSelectRafRef.current);
        }
        // Let frame 0 commit the native spring pill motion cleanly, then reveal target tab on next vsync
        pendingSelectRafRef.current = requestAnimationFrame(() => {
          pendingSelectRafRef.current = null;
          startTransition(() => {
            onSelect(id);
          });
        });
      },
      [itemWidth, slideAnim, onSelect]
    );

    const innerContent = (
      <View onLayout={handleLayout} style={styles.dockRow}>
        {itemWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            renderToHardwareTextureAndroid
            shouldRasterizeIOS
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

        {tabs.map(({ id, label, Icon }, idx) => (
          <TabDockItem
            key={id}
            id={id}
            idx={idx}
            label={label}
            Icon={Icon}
            isActive={visualTab === id}
            isDark={isDark}
            scaleAnim={scaleAnims[idx] || scaleAnims[0]}
            onPressIn={handlePressIn}
            onPressOut={handlePressOut}
            onPress={handlePress}
          />
        ))}
      </View>
    );

    return (
      <View
        pointerEvents="box-none"
        style={[styles.outerWrap, { bottom: bottomMargin }]}
      >
        <View
          renderToHardwareTextureAndroid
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
    fontWeight: "600",
    marginTop: 2.5,
    letterSpacing: 0.1,
  },
});
