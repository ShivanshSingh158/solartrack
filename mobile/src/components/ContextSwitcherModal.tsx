import React, { useRef, useCallback } from "react";
import { View, StyleSheet } from "react-native";
import { Text } from "./SolarText";
import { Check, Plus, X } from "lucide-react-native";
import { LinkedPlantInfo } from "../api/solarClient";
import { useAppLanguage } from "../context/LanguageContext";
import { AtmospherePalette, TABULAR_NUMS } from "../theme/solarTheme";
import { AnimatedBottomSheet } from "./AnimatedBottomSheet";
import { SpringPressable } from "./AppleMotion";

interface ContextSwitcherModalProps {
  visible: boolean;
  plants: LinkedPlantInfo[];
  activeContext: string;
  isDark?: boolean;
  palette?: AtmospherePalette;
  onSelect: (ctx: string) => void;
  onAddAccount: () => void;
  onClose: () => void;
}

export const ContextSwitcherModal: React.FC<ContextSwitcherModalProps> = React.memo(
  ({ visible, plants, activeContext, isDark = false, palette, onSelect, onAddAccount, onClose }) => {
    const { copy } = useAppLanguage();
    const mc = copy.modals;
    const totalCap = plants.reduce((s, p) => s + (p.capacityKwp || 3.0), 0);
    const pendingAddRef = useRef(false);

    const handleDismissed = useCallback(() => {
      if (pendingAddRef.current) {
        pendingAddRef.current = false;
        onAddAccount();
      }
    }, [onAddAccount]);

    const ink = palette?.textPrimary || (isDark ? "#F8FAFC" : "#111827");
    const mutedInk = palette?.textMuted || (isDark ? "#94A3B8" : "#6B7280");
    const boxBg = palette?.cardBg || (isDark ? "#111B2E" : "rgba(255, 255, 255, 0.88)");
    const boxBorder = palette?.cardBorder || (isDark ? "rgba(255,255,255,0.12)" : "rgba(17, 24, 39, 0.06)");
    const divBg = palette?.hairline || (isDark ? "rgba(255,255,255,0.09)" : "rgba(17, 24, 39, 0.08)");
    const accent = palette?.accentColor || (isDark ? "#0EA5E9" : "#111827");

    return (
      <AnimatedBottomSheet visible={visible} isDark={isDark} onClose={onClose} onDismissed={handleDismissed}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: ink }]}>{mc.selectSystem}</Text>
          <SpringPressable
            onPress={onClose}
            hitSlop={10}
            accessibilityLabel={copy.common.close}
            style={[styles.closeBtn, isDark && { backgroundColor: "rgba(255,255,255,0.1)" }]}
          >
            <X size={18} color={isDark ? "#CBD5E1" : "#374151"} />
          </SpringPressable>
        </View>

        <View style={[styles.groupedRows, { backgroundColor: boxBg, borderColor: boxBorder }]}>
          {plants.length > 1 && (
            <>
              <SpringPressable
                onPress={() => {
                  onSelect("combined");
                  onClose();
                }}
                style={[
                  styles.row,
                  activeContext === "combined" && (isDark ? { backgroundColor: "rgba(255,255,255,0.06)" } : styles.rowSelected),
                ]}
              >
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, { color: ink }]}>
                    {mc.combinedFleet} ({plants.length})
                  </Text>
                  <Text style={[styles.rowSub, { color: mutedInk }, TABULAR_NUMS]}>
                    {totalCap.toFixed(2)} {mc.totalCapacity}
                  </Text>
                </View>
                {activeContext === "combined" && <Check size={18} color={accent} />}
              </SpringPressable>
              <View style={[styles.divider, { backgroundColor: divBg }]} />
            </>
          )}

          {plants.map((p, idx) => {
            const selected = activeContext === p.stationId;
            return (
              <React.Fragment key={p.stationId}>
                <SpringPressable
                  onPress={() => {
                    onSelect(p.stationId);
                    onClose();
                  }}
                  style={[
                    styles.row,
                    selected && (isDark ? { backgroundColor: "rgba(255,255,255,0.06)" } : styles.rowSelected),
                  ]}
                >
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: ink }]}>{p.plantName}</Text>
                    <Text style={[styles.rowSub, { color: mutedInk }, TABULAR_NUMS]}>
                      {p.capacityKwp.toFixed(2)} kWp · @{p.username || "Waaree ID"}
                    </Text>
                  </View>
                  {selected && <Check size={18} color={accent} />}
                </SpringPressable>
                {idx < plants.length - 1 && <View style={[styles.divider, { backgroundColor: divBg }]} />}
              </React.Fragment>
            );
          })}
        </View>

        <SpringPressable
          style={[styles.addBtn, { backgroundColor: accent }]}
          onPress={() => {
            pendingAddRef.current = true;
            onClose();
          }}
        >
          <Plus size={16} color="#FFFFFF" />
          <Text style={styles.addBtnText}>{mc.linkIdBtn}</Text>
        </SpringPressable>
      </AnimatedBottomSheet>
    );
  }
);

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 19,
    fontWeight: "700",
    color: "#111827",
    letterSpacing: -0.4,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(17, 24, 39, 0.07)",
    alignItems: "center",
    justifyContent: "center",
  },
  groupedRows: {
    backgroundColor: "rgba(255, 255, 255, 0.88)",
    borderRadius: 20,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(17, 24, 39, 0.06)",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  rowSelected: {
    backgroundColor: "rgba(17, 24, 39, 0.04)",
  },
  rowText: {
    flex: 1,
    marginRight: 10,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#111827",
    letterSpacing: -0.2,
  },
  rowSub: {
    fontSize: 12.5,
    color: "#6B7280",
    marginTop: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
    backgroundColor: "rgba(17, 24, 39, 0.08)",
  },
  addBtn: {
    marginTop: 18,
    height: 50,
    borderRadius: 16,
    backgroundColor: "#111827",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  addBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
});
