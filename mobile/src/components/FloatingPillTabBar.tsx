import React, { useRef, useCallback } from "react";
import {
  View,
  Pressable,
  StyleSheet,
  Platform,
  useWindowDimensions,
} from "react-native";
import { Text } from "./SolarText";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { triggerHaptic } from "../api/secureVault";

export type TabId = "cockpit" | "history" | "diagnostics" | "savings" | "settings";

export interface TabItemDef {
  id: TabId;
  label: string;
  Icon: React.ComponentType<{ size: number; color: string }>;
}

interface FloatingPillTabBarProps {
  activeTab: TabId;
  onSelect: (id: TabId) => void;
  onReselect?: (id: TabId) => void;
  tabs: TabItemDef[];
  isDark?: boolean;
}

interface TabDockItemProps {
  id: TabId;
  label: string;
  Icon: TabItemDef["Icon"];
  isActive: boolean;
  isDark: boolean;
  onPress: (id: TabId) => void;
}

const TabDockItem: React.FC<TabDockItemProps> = React.memo(
  ({ id, label, Icon, isActive, isDark, onPress }) => {
    const activeInk = "#FFFFFF";
    const inactiveInk = isDark ? "#9CA3AF" : "#6B7280";
    const activePillBg = isDark ? "rgba(255, 255, 255, 0.14)" : "#111827";
    const activePillBorder = isDark ? "rgba(255, 255, 255, 0.22)" : "#111827";

    const handleTap = useCallback(() => onPress(id), [onPress, id]);

    return (
      <Pressable
        style={[
          styles.tabItem,
          isActive && {
            backgroundColor: activePillBg,
            borderColor: activePillBorder,
          },
        ]}
        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
        accessibilityRole="tab"
        accessibilityState={{ selected: isActive }}
        accessibilityLabel={label}
        onPress={handleTap}
      >
        <View style={styles.tabInner}>
          <Icon size={19} color={isActive ? activeInk : inactiveInk} />
          <Text
            style={[
              styles.label,
              {
                color: isActive ? activeInk : inactiveInk,
                fontWeight: isActive ? "600" : "500",
              },
            ]}
            numberOfLines={1}
            maxFontSizeMultiplier={1.1}
          >
            {label}
          </Text>
        </View>
      </Pressable>
    );
  }
);

/**
 * Floating Capsule Dock with instant 1-frame tab switching (zero animation lag).
 */
export const FloatingPillTabBar: React.FC<FloatingPillTabBarProps> = React.memo(
  ({ activeTab, onSelect, onReselect, tabs, isDark = false }) => {
    const insets = useSafeAreaInsets();
    const { width: winWidth } = useWindowDimensions();
    const bottomMargin = Math.max(insets.bottom, 12);
    const sideInset = winWidth < 365 ? 8 : 14;
    const activeTabRef = useRef<TabId>(activeTab);
    activeTabRef.current = activeTab;

    const handlePress = useCallback(
      (id: TabId) => {
        if (id === activeTabRef.current) {
          triggerHaptic("selection");
          onReselect?.(id);
          return;
        }
        activeTabRef.current = id;
        onSelect(id);
        triggerHaptic("light");
      },
      [onSelect, onReselect]
    );

    const innerContent = (
      <View style={styles.dockRow} accessibilityRole="tablist">
        {tabs.map(({ id, label, Icon }) => (
          <TabDockItem
            key={id}
            id={id}
            label={label}
            Icon={Icon}
            isActive={activeTab === id}
            isDark={isDark}
            onPress={handlePress}
          />
        ))}
      </View>
    );

    return (
      <View
        pointerEvents="box-none"
        style={[
          styles.outerWrap,
          { bottom: bottomMargin, left: sideInset, right: sideInset },
        ]}
      >
        <View
          style={[
            styles.capsule,
            {
              backgroundColor:
                Platform.OS === "ios"
                  ? isDark
                    ? "rgba(15, 23, 42, 0.78)"
                    : "rgba(255, 255, 255, 0.68)"
                  : isDark
                  ? "rgba(15, 23, 42, 0.94)"
                  : "rgba(255, 255, 255, 0.96)",
              borderColor: isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(17, 24, 39, 0.08)",
            },
          ]}
        >
          {Platform.OS === "ios" ? (
            <BlurView intensity={84} tint={isDark ? "dark" : "light"} style={styles.blurFill}>
              <LinearGradient
                colors={
                  isDark
                    ? ["rgba(255,255,255,0.0)", "rgba(255,255,255,0.20)", "rgba(255,255,255,0.0)"]
                    : ["rgba(255,255,255,0.0)", "rgba(255,255,255,0.95)", "rgba(255,255,255,0.0)"]
                }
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
                colors={
                  isDark
                    ? ["rgba(255,255,255,0.0)", "rgba(255,255,255,0.16)", "rgba(255,255,255,0.0)"]
                    : ["rgba(255,255,255,0.0)", "rgba(255,255,255,0.95)", "rgba(255,255,255,0.0)"]
                }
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
    left: 12,
    right: 12,
    zIndex: 999,
  },
  capsule: {
    borderRadius: 30,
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
  tabItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    paddingHorizontal: 2,
    minHeight: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "transparent",
    zIndex: 1,
  },
  tabInner: {
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontSize: 11,
    fontWeight: "500",
    marginTop: 2,
  },
});
