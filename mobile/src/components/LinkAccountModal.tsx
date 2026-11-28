import React, { useState, useCallback } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import { Eye, EyeOff, X } from "lucide-react-native";
import { solarClient, UserProfile } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import { SpringPressable } from "./AppleMotion";

interface LinkAccountModalProps {
  visible: boolean;
  onClose: () => void;
  onLinked: (updatedUser: UserProfile) => void;
}

export const LinkAccountModal: React.FC<LinkAccountModalProps> = React.memo(
  ({ visible, onClose, onLinked }) => {
    const { copy } = useAppLanguage();
    const mc = copy.modals;
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = useCallback(async () => {
      if (!username.trim() || !password.trim()) {
        setError("Enter both Waaree username and password.");
        return;
      }
      setLoading(true);
      setError(null);
      const res = await solarClient.linkAccount(username, password);
      setLoading(false);
      if (res.ok && res.user) {
        triggerHaptic("success");
        setUsername("");
        setPassword("");
        onLinked(res.user);
        onClose();
      } else {
        setError(res.error || "Could not verify Waaree credentials.");
      }
    }, [username, password, onLinked, onClose]);

    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
        <KeyboardAvoidingView
          style={styles.backdrop}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View style={styles.sheetClip}>
            <BlurView
              intensity={85}
              tint="light"
              experimentalBlurMethod="dimezisBlurView"
              style={styles.sheetBlur}
            >
              <View style={styles.grabber} />
              <View style={styles.headerRow}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={styles.title}>{mc.linkModalTitle}</Text>
                  <Text style={styles.subtitle}>{mc.linkModalSub}</Text>
                </View>
                <SpringPressable onPress={onClose} style={styles.closeBtn}>
                  <X size={18} color="#374151" />
                </SpringPressable>
              </View>

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <View style={styles.groupedBox}>
                <View style={styles.insetRow}>
                  <Text style={styles.insetLabel}>{mc.accLabel}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder={mc.accPh}
                    placeholderTextColor="#9CA3AF"
                    value={username}
                    onChangeText={setUsername}
                    autoComplete="off"
                    importantForAutofill="no"
                    textContentType="none"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>

                <View style={styles.divider} />

                <View style={styles.insetRow}>
                  <Text style={styles.insetLabel}>{mc.passLabel}</Text>
                  <View style={styles.passInputBox}>
                    {!showPass && password.length > 0 && (
                      <Text style={styles.maskedOverlay} numberOfLines={1} pointerEvents="none">
                        {"*".repeat(password.length)}
                      </Text>
                    )}
                    <TextInput
                      style={[
                        styles.passInput,
                        { color: showPass || password.length === 0 ? "#111827" : "transparent" },
                      ]}
                      placeholder={mc.passPh}
                      placeholderTextColor="#9CA3AF"
                      cursorColor="#111827"
                      selectionColor="rgba(17, 24, 39, 0.22)"
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry={false}
                      autoComplete="off"
                      importantForAutofill="no"
                      textContentType="none"
                      spellCheck={false}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  </View>
                  <TouchableOpacity onPress={() => setShowPass((v) => !v)} hitSlop={8}>
                    {showPass ? (
                      <EyeOff size={18} color="#6B7280" />
                    ) : (
                      <Eye size={18} color="#6B7280" />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              <SpringPressable
                onPress={handleSubmit}
                disabled={loading}
                haptic="medium"
                style={styles.btnShadow}
              >
                <LinearGradient
                  colors={["#111827", "#1F2937"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.submitBtn}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.submitText}>{mc.linkSubmit}</Text>
                  )}
                </LinearGradient>
              </SpringPressable>
            </BlurView>
          </View>
        </KeyboardAvoidingView>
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
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 34,
  },
  grabber: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(17, 24, 39, 0.16)",
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 18,
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    color: "#111827",
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 13,
    color: "#6B7280",
    marginTop: 4,
    lineHeight: 18,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(17, 24, 39, 0.07)",
    alignItems: "center",
    justifyContent: "center",
  },
  errorText: {
    fontSize: 13,
    color: "#B43C3C",
    backgroundColor: "rgba(254, 242, 242, 0.9)",
    padding: 11,
    borderRadius: 13,
    marginBottom: 12,
    fontWeight: "500",
  },
  groupedBox: {
    backgroundColor: "rgba(255, 255, 255, 0.9)",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(17, 24, 39, 0.07)",
    overflow: "hidden",
  },
  insetRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    paddingHorizontal: 16,
  },
  insetLabel: {
    width: 78,
    fontSize: 14,
    fontWeight: "600",
    color: "#374151",
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: "#111827",
    paddingVertical: 10,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
    backgroundColor: "rgba(17, 24, 39, 0.08)",
  },
  passInputBox: {
    flex: 1,
    justifyContent: "center",
    height: 48,
    marginRight: 8,
    overflow: "hidden",
  },
  maskedOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    fontFamily: Platform.OS === "ios" ? "Courier" : "monospace",
    fontSize: 14.5,
    includeFontPadding: false,
    color: "#111827",
  },
  passInput: {
    flex: 1,
    fontFamily: Platform.OS === "ios" ? "Courier" : "monospace",
    fontSize: 14.5,
    paddingHorizontal: 0,
    paddingVertical: 0,
    includeFontPadding: false,
    color: "#111827",
  },
  btnShadow: {
    marginTop: 20,
    borderRadius: 16,
    shadowColor: "#111827",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
    elevation: 4,
  },
  submitBtn: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  submitText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
});
