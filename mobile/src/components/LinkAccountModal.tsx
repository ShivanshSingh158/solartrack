import React, { useState, useCallback, useRef } from "react";
import {
  Animated,
  View,
  TextInput,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { Text } from "./SolarText";
import { LinearGradient } from "expo-linear-gradient";
import { AlertCircle, X } from "lucide-react-native";
import { solarClient, UserProfile } from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { useAppLanguage } from "../context/LanguageContext";
import { AnimatedBottomSheet } from "./AnimatedBottomSheet";
import { configureNextEase, runErrorShake, SpringPressable } from "./AppleMotion";
import { PasswordInputField } from "./PasswordInputField";
import { showSolarToast } from "./SolarToastHud";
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
    const { lang, copy } = useAppLanguage();
    const mc = copy.modals;
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const shakeAnim = useRef(new Animated.Value(0)).current;
    const passInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);

    const handleSubmit = useCallback(async () => {
      if (!username.trim() || !password.trim()) {
        configureNextEase("snappy");
        triggerHaptic("error");
        setError(copy.login.enterBothErr);
        runErrorShake(shakeAnim);
        return;
      }
      setLoading(true);
      configureNextEase("snappy");
      setError(null);
      const res = await solarClient.linkAccount(username, password);
      setLoading(false);
      if (res.ok && res.user) {
        triggerHaptic("success");
        showSolarToast({
          message: lang === "hi" ? "नया वाारी सिस्टम लिंक हुआ" : "System linked",
          tone: "success",
          durationMs: 2400,
        });
        setUsername("");
        setPassword("");
        onLinked(res.user);
        onClose();
      } else {
        configureNextEase("snappy");
        triggerHaptic("error");
        setError(res.error || "Could not verify Waaree credentials.");
        runErrorShake(shakeAnim);
        passInputRef.current?.focus();
      }
    }, [username, password, onLinked, onClose, lang, copy.login.enterBothErr, shakeAnim]);

    const handleClose = useCallback(() => {
      if (!loading) {
        setError(null);
        onClose();
      }
    }, [loading, onClose]);

    const ink = palette?.textPrimary || (isDark ? "#F8FAFC" : "#111827");
    const mutedInk = palette?.textMuted || (isDark ? "#94A3B8" : "#6B7280");
    const labelInk = palette?.textSecondary || (isDark ? "#CBD5E1" : "#374151");
    const boxBg = palette?.cardBg || (isDark ? "#111B2E" : "#FFFFFF");
    const boxBorder = error
      ? "rgba(220, 38, 38, 0.36)"
      : palette?.cardBorder || (isDark ? "rgba(255,255,255,0.12)" : "rgba(15, 23, 42, 0.08)");
    const divBg = palette?.hairline || (isDark ? "rgba(255,255,255,0.09)" : "rgba(15, 23, 42, 0.08)");
    const btnGrad = palette?.accentGradient || (["#1E40AF", "#2563EB"] as const);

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

        {error ? (
          <View style={styles.errorBanner}>
            <AlertCircle size={15} color="#DC2626" style={{ marginTop: 1, flexShrink: 0 }} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <Animated.View
          style={[
            styles.groupedBox,
            { backgroundColor: boxBg, borderColor: boxBorder, transform: [{ translateX: shakeAnim }] },
          ]}
        >
          <View style={styles.insetRow}>
            <Text style={[styles.insetLabel, { color: labelInk }]}>{mc.accLabel}</Text>
            <TextInput
              style={[styles.input, { color: ink, fontFamily: FONT_FAMILY.en.medium }]}
              placeholder={mc.accPh}
              placeholderTextColor={isDark ? "#64748B" : "#9CA3AF"}
              cursorColor="#2563EB"
              selectionColor="rgba(37, 99, 235, 0.22)"
              value={username}
              onChangeText={(val) => {
                if (error) setError(null);
                setUsername(val);
              }}
              autoComplete="off"
              importantForAutofill="no"
              textContentType="none"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              onSubmitEditing={() => passInputRef.current?.focus()}
            />
          </View>

          <View style={[styles.divider, { backgroundColor: divBg }]} />

          <View style={styles.insetRow}>
            <Text style={[styles.insetLabel, { color: labelInk }]}>{mc.passLabel}</Text>
            <PasswordInputField
              inputRef={passInputRef}
              value={password}
              onChangeText={(val) => {
                if (error) setError(null);
                setPassword(val);
              }}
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
        </Animated.View>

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
    fontSize: 19,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.35,
  },
  subtitle: {
    fontSize: 13,
    color: "#64748B",
    marginTop: 4,
    lineHeight: 18,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(15, 23, 42, 0.06)",
    alignItems: "center",
    justifyContent: "center",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderColor: "rgba(220, 38, 38, 0.24)",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 13,
    marginBottom: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: "#B91C1C",
    fontWeight: "500",
  },
  groupedBox: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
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
    fontWeight: "500",
    color: "#334155",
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
