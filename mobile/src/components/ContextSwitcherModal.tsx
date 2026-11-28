import React from "react";
import { Modal, View, Text, TouchableOpacity, StyleSheet, Platform } from "react-native";
import { BlurView } from "expo-blur";
import { Check, Plus, X } from "lucide-react-native";
import { LinkedPlantInfo } from "../api/solarClient";
import { useAppLanguage } from "../context/LanguageContext";
import { TABULAR_NUMS } from "../theme/solarTheme";
import { SpringPressable } from "./AppleMotion";

interface ContextSwitcherModalProps {
  visible: boolean;
  plants: LinkedPlantInfo[];
  activeContext: string;
  onSelect: (ctx: string) => void;
  onAddAccount: () => void;
  onClose: () => void;
}

export const ContextSwitcherModal: React.FC<ContextSwitcherModalProps> = React.memo(
  ({ visible, plants, activeContext, onSelect, onAddAccount, onClose }) => {
    const { copy } = useAppLanguage();
    const mc = copy.modals;
    const totalCap = plants.reduce((s, p) => s + (p.capacityKwp || 3.0), 0);

    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
          <View style={styles.sheetClip} onStartShouldSetResponder={() => true}>
            <BlurView
              intensity={85}
              tint="light"
              experimentalBlurMethod="dimezisBlurView"
              style={styles.sheetBlur}
            >
              <View style={styles.grabber} />
              <View style={styles.header}>
                <Text style={styles.title}>{mc.selectSystem}</Text>
                <SpringPressable onPress={onClose} style={styles.closeBtn}>
                  <X size={18} color="#374151" />
                </SpringPressable>
              </View>

              <View style={styles.groupedRows}>
                {plants.length > 1 && (
                  <>
                    <SpringPressable
                      onPress={() => {
                        onSelect("combined");
                        onClose();
                      }}
                      style={[
                        styles.row,
                        activeContext === "combined" && styles.rowSelected,
                      ]}
                    >
                      <View style={styles.rowText}>
                        <Text style={styles.rowTitle}>
                          {mc.combinedFleet} ({plants.length})
                        </Text>
                        <Text style={[styles.rowSub, TABULAR_NUMS]}>
                          {totalCap.toFixed(2)} {mc.totalCapacity}
                        </Text>
                      </View>
                      {activeContext === "combined" && <Check size={18} color="#111827" />}
                    </SpringPressable>
                    <View style={styles.divider} />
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
                        style={[styles.row, selected && styles.rowSelected]}
                      >
                        <View style={styles.rowText}>
                          <Text style={styles.rowTitle}>{p.plantName}</Text>
                          <Text style={[styles.rowSub, TABULAR_NUMS]}>
                            {p.capacityKwp.toFixed(2)} kWp · @{p.username || "Waaree ID"}
                          </Text>
                        </View>
                        {selected && <Check size={18} color="#111827" />}
                      </SpringPressable>
                      {idx < plants.length - 1 && <View style={styles.divider} />}
                    </React.Fragment>
                  );
                })}
              </View>

              <SpringPressable
                style={styles.addBtn}
                onPress={() => {
                  onClose();
                  onAddAccount();
                }}
              >
                <Plus size={16} color="#FFFFFF" />
                <Text style={styles.addBtnText}>{mc.linkIdBtn}</Text>
              </SpringPressable>
            </BlurView>
          </View>
        </TouchableOpacity>
      </Modal>
    );
  }
);

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(17, 24, 39, 0.35)",
    justifyContent: "flex-end",
  },
  sheetClip: {
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    overflow: "hidden",
    backgroundColor:
      Platform.OS === "ios" ? "rgba(246, 246, 244, 0.88)" : "rgba(246, 246, 244, 0.96)",
    borderTopWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.96)",
  },
  sheetBlur: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 34,
  },
  grabber: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(17, 24, 39, 0.16)",
    marginBottom: 14,
  },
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
    backgroundColor: "rgba(17, 24, 39, 0.05)",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
    backgroundColor: "rgba(17, 24, 39, 0.08)",
  },
  rowText: {
    flex: 1,
    marginRight: 8,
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
  addBtn: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 50,
    borderRadius: 16,
    backgroundColor: "#111827",
    gap: 7,
  },
  addBtnText: {
    fontSize: 14.5,
    fontWeight: "600",
    color: "#FFFFFF",
    letterSpacing: -0.2,
  },
});
