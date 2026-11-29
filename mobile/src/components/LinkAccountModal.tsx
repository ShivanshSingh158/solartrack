import React, { useState, useCallback } from "react";
import {
  View,
  TextInput,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { Text } from "./SolarText";
import { LinearGradient } from "expo-linear-gradient";
import { X } from "lucide-react-native";
import { solarClient, UserProfile } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import { AnimatedBottomSheet } from "./AnimatedBottomSheet";
import { configureNextEase, SpringPressable } from "./AppleMotion";
import { PasswordInputField } from "./PasswordInputField";
import { AtmospherePalette, FONT_FAMILY } from "../theme/solarTheme";

interface LinkAccountModalProps {
  visible: boolean;
  isDark?: boolean;
  palette?: AtmospherePalette;
  onClose: () => void;
  onLinked: (updatedUser: UserProfile) => void;
}

export const LinkAccountModal: React.FC<LinkAccountModalProps> = React.memo(
  ({ visible, isDark = false, palette, onClose, onLinked }) => {
    const { copy } = useAppLanguage();
    const mc = copy.modals;
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = useCallback(async () => {
      if (!username.trim() || !password.trim()) {
        configureNextEase("snappy");
        setError("Enter both Waaree username and password.");
        return;
      }
      setLoading(true);
      configureNextEase("snappy");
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
        configureNextEase("snappy");
        setError(res.error || "Could not verify Waaree credentials.");
      }
    }, [username, password, onLinked, onClose]);

    const handleClose = useCallback(() => {
      if (!loading) {
        setError(null);
        onClose();
      }
    }, [loading, onClose]);

    const ink = palette?.textPrimary || (isDark ? "#F8FAFC" : "#111827");
    const mutedInk = palette?.textMuted || (isDark ? "#94A3B8" : "#6B7280");
    const labelInk = palette?.textSecondary || (isDark ? "#CBD5E1" : "#374151");
    const boxBg = palette?.cardBg || (isDark ? "#111B2E" : "rgba(255, 255, 255, 0.9)");
    const boxBorder = palette?.cardBorder || (isDark ? "rgba(255,255,255,0.12)" : "rgba(17, 24, 39, 0.07)");
    const divBg = palette?.hairline || (isDark ? "rgba(255,255,255,0.09)" : "rgba(17, 24, 39, 0.08)");
    const btnGrad = palette?.accentGradient || (["#111827", "#064E3B"] as const);

    return (
      <AnimatedBottomSheet visible={visible} isDark={isDark} onClose={handleClose} keyboardAvoiding>
        <View style={styles.headerRow}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Text style={[styles.title, { color: ink }]}>{mc.linkModalTitle}</Text>
            <Text style={[styles.subtitle, { color: mutedInk }]}>{mc.linkModalSub}</Text>
          </View>
          <SpringPressable
            onPress={handleClose}
            hitSlop={10}
            accessibilityLabel={copy.common.close}
            style={[styles.closeBtn, isDark && { backgroundColor: "rgba(255,255,255,0.1)" }]}
          >
            <X size={18} color={isDark ? "#CBD5E1" : "#374151"} />
          </SpringPressable>
        </View>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <View style={[styles.groupedBox, { backgroundColor: boxBg, borderColor: boxBorder }]}>
          <View style={styles.insetRow}>
            <Text style={[styles.insetLabel, { color: labelInk }]}>{mc.accLabel}</Text>
            <TextInput
              style={[styles.input, { color: ink, fontFamily: FONT_FAMILY.en.medium }]}
              placeholder={mc.accPh}
              placeholderTextColor={isDark ? "#64748B" : "#9CA3AF"}
              cursorColor="#059669"
              selectionColor="rgba(5, 150, 105, 0.22)"
              value={username}
              onChangeText={setUsername}
              autoComplete="off"
              importantForAutofill="no"
              textContentType="none"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
            />
          </View>

          <View style={[styles.divider, { backgroundColor: divBg }]} />

          <View style={styles.insetRow}>
            <Text style={[styles.insetLabel, { color: labelInk }]}>{mc.passLabel}</Text>
            <PasswordInputField
              value={password}
              onChangeText={setPassword}
              placeholder={mc.passPh}
              placeholderTextColor={isDark ? "#64748B" : "#9CA3AF"}
              textColor={ink}
              iconColor={mutedInk}
              showPassword={showPass}
              onToggleShowPassword={() => setShowPass((v) => !v)}
              onSubmitEditing={handleSubmit}
              returnKeyType="done"
            />
          </View>
        </View>

        <SpringPressable
          onPress={handleSubmit}
          disabled={loading}
          haptic="medium"
          style={styles.btnShadow}
        >
          <LinearGradient
            colors={btnGrad}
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
      </AnimatedBottomSheet>
    );
  }
);

const styles = StyleSheet.create({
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
    includeFontPadding: false,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
    backgroundColor: "rgba(17, 24, 39, 0.08)",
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
