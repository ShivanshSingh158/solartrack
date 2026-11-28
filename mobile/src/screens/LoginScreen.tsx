import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  TouchableOpacity,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import Svg, { Path, Circle, Defs, LinearGradient as SvgGrad, Stop } from "react-native-svg";
import { Eye, EyeOff, ArrowRight, Check, X } from "lucide-react-native";
import { solarClient, UserProfile } from "../api/solarClient";
import { SavedQuickProfile, secureVault, triggerHaptic } from "../api/secureVault";
import { openInAppBrowser } from "../services/solarShareService";
import { APPLE_OFFWHITE_LOGIN_PALETTE, TABULAR_NUMS } from "../theme/solarTheme";
import { useAppLanguage } from "../context/LanguageContext";
import { AtmosphericBackground } from "../components/AtmosphericBackground";
import { AppleSwitch, FadeSlideIn, SpringPressable } from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { RollingNumber } from "../components/RollingNumber";

interface LoginScreenProps {
  onLoginSuccess: (user: UserProfile) => void;
}

const SolarBrandEmblem: React.FC = React.memo(() => (
  <View style={styles.emblemOuter}>
    <BlurView
      intensity={75}
      tint="light"
      experimentalBlurMethod="dimezisBlurView"
      style={styles.emblemBlur}
    >
      <LinearGradient
        colors={["#FFFFFF", "#FEFCE8"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.emblemFill}
      >
        <Svg width={28} height={28} viewBox="0 0 28 28" fill="none">
          <Defs>
            <SvgGrad id="sunMark" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0%" stopColor="#F59E0B" />
              <Stop offset="100%" stopColor="#D97706" />
            </SvgGrad>
          </Defs>
          <Circle cx="14" cy="13.5" r="5" fill="url(#sunMark)" />
          <Path
            d="M4.5 20.5C7.2 18.2 10.4 17 14 17C17.6 17 20.8 18.2 23.5 20.5"
            stroke="#111827"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <Path
            d="M14 3.5V5.5M6.9 6.4L8.3 7.8M21.1 6.4L19.7 7.8"
            stroke="#D97706"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </Svg>
      </LinearGradient>
    </BlurView>
  </View>
));

function getInitials(name: string): string {
  const parts = String(name || "S").trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return parts[0].slice(0, 2).toUpperCase();
}

export const LoginScreen: React.FC<LoginScreenProps> = React.memo(({ onLoginSuccess }) => {
  const palette = APPLE_OFFWHITE_LOGIN_PALETTE;
  const insets = useSafeAreaInsets();
  const { copy } = useAppLanguage();
  const lc = copy.login;

  const [savedQuick, setSavedQuick] = useState<SavedQuickProfile | null>(null);
  const [checkingSaved, setCheckingSaved] = useState(true);
  const [useManualForm, setUseManualForm] = useState(false);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverHostInput, setServerHostInput] = useState("");
  const [activeHostLabel, setActiveHostLabel] = useState("");

  useEffect(() => {
    setActiveHostLabel(solarClient.getDisplayHost());
    setServerHostInput(solarClient.getOrigin());
    secureVault.getQuickSignIn().then((res) => {
      if (res?.profile) {
        setSavedQuick(res.profile);
      }
      setCheckingSaved(false);
    });
  }, []);

  const handleQuickSignIn = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await solarClient.quickSignIn();
    setLoading(false);
    if (res.ok && res.user) {
      triggerHaptic("success");
      onLoginSuccess(res.user);
    } else {
      setError(res.error || "One-click sign-in could not complete.");
      if (
        res.error?.toLowerCase().includes("expired") ||
        res.error?.toLowerCase().includes("forgotten")
      ) {
        setSavedQuick(null);
        setUseManualForm(true);
      }
    }
  }, [onLoginSuccess]);

  const handleForgetSaved = useCallback(() => {
    Alert.alert(
      lc.forgetConfirmTitle,
      lc.forgetConfirmMsg,
      [
        { text: copy.common.cancel, style: "cancel" },
        {
          text: lc.forgetDevice,
          style: "destructive",
          onPress: async () => {
            await solarClient.logout(true);
            setSavedQuick(null);
            setUseManualForm(true);
            setError(null);
          },
        },
      ]
    );
  }, [lc, copy.common.cancel]);

  const handleManualSubmit = useCallback(async () => {
    if (!username.trim() || !password.trim()) {
      setError(lc.enterBothErr);
      return;
    }
    setLoading(true);
    setError(null);
    const res = await solarClient.login(username, password, rememberMe);
    setActiveHostLabel(solarClient.getDisplayHost());
    setLoading(false);
    if (res.ok && res.user) {
      triggerHaptic("success");
      onLoginSuccess(res.user);
    } else {
      setError(res.error || "Invalid Waaree username or password.");
    }
  }, [username, password, rememberMe, onLoginSuccess]);

  const handleSaveServerHost = useCallback(() => {
    const trimmed = serverHostInput.trim();
    if (!trimmed) {
      solarClient.resetToCloudUrl();
    } else {
      const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      solarClient.setBaseUrl(withScheme);
    }
    setActiveHostLabel(solarClient.getDisplayHost());
    setServerHostInput(solarClient.getOrigin());
    setShowServerConfig(false);
    setError(null);
  }, [serverHostInput]);

  const handleForgotPasswordInfo = useCallback(() => {
    Alert.alert(
      lc.forgotTitle,
      lc.forgotMsg,
      [
        { text: lc.close, style: "cancel" },
        {
          text: lc.openWaaree,
          onPress: () => openInAppBrowser("https://digital.waaree.com"),
        },
      ]
    );
  }, [lc]);

  const showQuickView = Boolean(savedQuick && !useManualForm);

  return (
    <AtmosphericBackground mode="sunny">
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 24 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Upper Language Switcher Row */}
          <View style={styles.langRow}>
            <LanguageSwitchPill />
          </View>

          {/* Apple Editorial Header */}
          <FadeSlideIn delay={0} distance={12} style={styles.heroBlock}>
            <SolarBrandEmblem />
            <Text style={[styles.heroTitle, { color: palette.textPrimary }]}>
              {showQuickView ? lc.welcomeBack : "SolarTrack"}
            </Text>
            <Text style={[styles.heroSub, { color: palette.textMuted }]}>
              {showQuickView ? lc.subtitleQuick : lc.subtitleManual}
            </Text>
          </FadeSlideIn>

          {error ? (
            <FadeSlideIn delay={0} distance={6} style={styles.errorGlass}>
              <Text style={styles.errorText}>{error}</Text>
            </FadeSlideIn>
          ) : null}

          {checkingSaved ? (
            <ActivityIndicator color={palette.accentColor} style={{ marginTop: 36 }} />
          ) : showQuickView && savedQuick ? (
            <FadeSlideIn delay={70} distance={16}>
              {/* Frosted Sage Identity Card */}
              <View style={styles.glassCardOuter}>
                <BlurView
                  intensity={75}
                  tint="light"
                  experimentalBlurMethod="dimezisBlurView"
                  style={styles.glassCardBlur}
                >
                  <View style={styles.quickProfileRow}>
                    <LinearGradient
                      colors={["#111827", "#374151"]}
                      style={styles.avatarCircle}
                    >
                      <Text style={styles.avatarInitials}>
                        {getInitials(savedQuick.displayName)}
                      </Text>
                    </LinearGradient>
                    <View style={styles.quickIdentity}>
                      <Text style={[styles.profileName, { color: palette.textPrimary }]}>
                        {savedQuick.displayName}
                      </Text>
                      <View style={styles.profileStatsLine}>
                        <RollingNumber
                          value={savedQuick.plantCount}
                          style={[styles.profileStatNum, { color: palette.solarGoldColor }]}
                        />
                        <Text style={[styles.profileMeta, { color: palette.textMuted }]}>
                          {savedQuick.plantCount === 1
                            ? ` ${lc.systemSingle} · `
                            : ` ${lc.systemPlural} · `}
                        </Text>
                        <RollingNumber
                          value={savedQuick.capacityKwp.toFixed(2)}
                          style={[styles.profileStatNum, { color: palette.textPrimary }]}
                          suffix=" kWp"
                          suffixStyle={[styles.profileMeta, { color: palette.textMuted }]}
                        />
                      </View>
                    </View>
                  </View>

                  {savedQuick.linkedUsernames.length > 0 && (
                    <View style={styles.linkedIdsWrap}>
                      {savedQuick.linkedUsernames.map((uname) => (
                        <View key={uname} style={styles.linkedIdBadge}>
                          <Check size={12} color={palette.positiveColor} />
                          <Text style={styles.linkedIdText}>{uname}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </BlurView>
              </View>

              <SpringPressable
                onPress={handleQuickSignIn}
                disabled={loading}
                haptic="medium"
                style={styles.ctaShadowWrap}
              >
                <LinearGradient
                  colors={palette.accentGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.primaryCta}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <View style={styles.ctaContent}>
                      <Text style={styles.primaryCtaText}>
                        {savedQuick.linkedUsernames.length > 1
                          ? lc.oneClickAll
                          : lc.oneClickSingle}
                      </Text>
                      <ArrowRight size={18} color="#FFFFFF" style={{ marginLeft: 8 }} />
                    </View>
                  )}
                </LinearGradient>
              </SpringPressable>

              <View style={styles.quickActionsBar}>
                <SpringPressable
                  onPress={() => setUseManualForm(true)}
                  style={styles.quietLinkBtn}
                >
                  <Text style={[styles.quietLinkText, { color: palette.textSecondary }]}>
                    {lc.useAnotherId}
                  </Text>
                </SpringPressable>
                <SpringPressable onPress={handleForgetSaved} style={styles.quietLinkBtn}>
                  <Text style={[styles.quietLinkText, { color: palette.dangerColor }]}>
                    {lc.forgetDevice}
                  </Text>
                </SpringPressable>
              </View>
            </FadeSlideIn>
          ) : (
            <FadeSlideIn delay={70} distance={16}>
              {/* Apple Inset Grouped Frosted Glass Form */}
              <View style={styles.glassCardOuter}>
                <BlurView
                  intensity={76}
                  tint="light"
                  experimentalBlurMethod="dimezisBlurView"
                  style={styles.groupedFormBlur}
                >
                  {/* Row 1: Username / Mobile */}
                  <View style={styles.insetRow}>
                    <Text style={styles.insetFieldLabel}>{lc.accountLabel}</Text>
                    <TextInput
                      style={styles.insetTextInput}
                      placeholder={lc.accountPh}
                      placeholderTextColor="#9CA3AF"
                      cursorColor={palette.accentColor}
                      selectionColor="rgba(17, 24, 39, 0.22)"
                      value={username}
                      onChangeText={setUsername}
                      autoComplete="off"
                      importantForAutofill="no"
                      textContentType="none"
                      autoCapitalize="none"
                      autoCorrect={false}
                      returnKeyType="next"
                    />
                    {username.length > 0 && (
                      <TouchableOpacity onPress={() => setUsername("")} hitSlop={8}>
                        <X size={16} color="#9CA3AF" />
                      </TouchableOpacity>
                    )}
                  </View>

                  <View style={styles.insetDivider} />

                  {/* Row 2: Password (unrestricted screenshot/recording via monospace mask) */}
                  <View style={styles.insetRow}>
                    <Text style={styles.insetFieldLabel}>{lc.passwordLabel}</Text>
                    <View style={styles.passInputBox}>
                      {!showPassword && password.length > 0 && (
                        <Text
                          style={styles.maskedOverlay}
                          numberOfLines={1}
                          pointerEvents="none"
                        >
                          {"*".repeat(password.length)}
                        </Text>
                      )}
                      <TextInput
                        style={[
                          styles.insetPassInput,
                          {
                            color:
                              showPassword || password.length === 0
                                ? palette.textPrimary
                                : "transparent",
                          },
                        ]}
                        placeholder={lc.passwordPh}
                        placeholderTextColor="#9CA3AF"
                        cursorColor={palette.accentColor}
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
                        returnKeyType="done"
                        onSubmitEditing={handleManualSubmit}
                      />
                    </View>
                    <TouchableOpacity onPress={() => setShowPassword((v) => !v)} hitSlop={10}>
                      {showPassword ? (
                        <EyeOff size={18} color="#6B7280" />
                      ) : (
                        <Eye size={18} color="#6B7280" />
                      )}
                    </TouchableOpacity>
                  </View>
                </BlurView>
              </View>

              {/* Soft Translucent Remember Me Glass Tray */}
              <View style={styles.rememberGlassRow}>
                <View style={styles.rememberCopy}>
                  <Text style={[styles.rememberTitle, { color: palette.textPrimary }]}>
                    {lc.rememberTitle}
                  </Text>
                  <Text style={[styles.rememberSub, { color: palette.textMuted }]}>
                    {lc.rememberSub}
                  </Text>
                </View>
                <AppleSwitch value={rememberMe} onValueChange={setRememberMe} />
              </View>

              {/* Primary Button */}
              <SpringPressable
                onPress={handleManualSubmit}
                disabled={loading}
                haptic="medium"
                style={styles.ctaShadowWrap}
              >
                <LinearGradient
                  colors={palette.accentGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.primaryCta}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <View style={styles.ctaContent}>
                      <Text style={styles.primaryCtaText}>{lc.signInBtn}</Text>
                      <ArrowRight size={18} color="#FFFFFF" style={{ marginLeft: 8 }} />
                    </View>
                  )}
                </LinearGradient>
              </SpringPressable>

              <View style={styles.subLinksRow}>
                <SpringPressable onPress={handleForgotPasswordInfo}>
                  <Text style={[styles.forgotLink, { color: palette.accentColor }]}>
                    {lc.forgotPwd}
                  </Text>
                </SpringPressable>

                {savedQuick ? (
                  <SpringPressable onPress={() => setUseManualForm(false)}>
                    <Text style={[styles.forgotLink, { color: palette.textSecondary }]}>
                      {lc.backToOneClick} ({savedQuick.displayName})
                    </Text>
                  </SpringPressable>
                ) : null}
              </View>
            </FadeSlideIn>
          )}

          {/* Minimal Gateway Connection Pill */}
          <FadeSlideIn delay={140} distance={10} style={styles.gatewayFooter}>
            <SpringPressable
              onPress={() => setShowServerConfig((v) => !v)}
              style={styles.gatewayPill}
            >
              <View style={[styles.gatewayDot, { backgroundColor: palette.positiveColor }]} />
              <Text style={[styles.gatewayLabel, TABULAR_NUMS, { color: palette.textMuted }]}>
                {activeHostLabel || "solartrack-j9wx.onrender.com"}
              </Text>
              <Text style={[styles.gatewayChange, { color: palette.accentColor }]}>
                {showServerConfig ? lc.close : lc.change}
              </Text>
            </SpringPressable>

            {showServerConfig && (
              <View style={styles.serverDrawer}>
                <TextInput
                  style={styles.serverInput}
                  value={serverHostInput}
                  onChangeText={setServerHostInput}
                  placeholder="https://solartrack-j9wx.onrender.com"
                  placeholderTextColor="#95A49C"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <View style={styles.serverBtnRow}>
                  <SpringPressable
                    onPress={() => {
                      solarClient.resetToCloudUrl();
                      setServerHostInput(solarClient.getOrigin());
                      setActiveHostLabel(solarClient.getDisplayHost());
                      setShowServerConfig(false);
                    }}
                  >
                    <Text style={[styles.serverPreset, { color: palette.textSecondary }]}>
                      {lc.cloudDefault}
                    </Text>
                  </SpringPressable>
                  <SpringPressable onPress={handleSaveServerHost}>
                    <Text style={[styles.serverPreset, { color: palette.accentColor }]}>
                      {lc.applyGateway}
                    </Text>
                  </SpringPressable>
                </View>
              </View>
            )}
          </FadeSlideIn>
        </ScrollView>
      </KeyboardAvoidingView>
    </AtmosphericBackground>
  );
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  langRow: {
    alignItems: "flex-end",
    marginBottom: 14,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingTop: 48,
    paddingBottom: 32,
  },
  heroBlock: {
    alignItems: "center",
    marginBottom: 28,
  },
  emblemOuter: {
    width: 60,
    height: 60,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.96)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 18,
    elevation: 4,
    marginBottom: 18,
  },
  emblemBlur: {
    flex: 1,
  },
  emblemFill: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: {
    fontSize: 32,
    fontWeight: "700",
    letterSpacing: -0.9,
    textAlign: "center",
  },
  heroSub: {
    fontSize: 15,
    marginTop: 7,
    lineHeight: 21,
    textAlign: "center",
    maxWidth: 300,
    letterSpacing: -0.2,
  },
  errorGlass: {
    backgroundColor: "rgba(254, 242, 242, 0.88)",
    borderColor: "rgba(200, 75, 75, 0.22)",
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 15,
    paddingVertical: 11,
    marginBottom: 16,
  },
  errorText: {
    color: "#B43C3C",
    fontSize: 13.5,
    fontWeight: "500",
    textAlign: "center",
  },
  glassCardOuter: {
    borderRadius: 22,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(17, 24, 39, 0.06)",
    backgroundColor:
      Platform.OS === "ios" ? "rgba(255, 255, 255, 0.65)" : "rgba(255, 255, 255, 0.88)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.05,
    shadowRadius: 22,
    elevation: 3,
  },
  glassCardBlur: {
    padding: 18,
  },
  groupedFormBlur: {
    paddingVertical: 2,
  },
  insetRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 54,
    paddingHorizontal: 18,
  },
  insetFieldLabel: {
    width: 82,
    fontSize: 14.5,
    fontWeight: "600",
    color: "#374151",
    letterSpacing: -0.2,
  },
  insetTextInput: {
    flex: 1,
    fontSize: 15.5,
    color: "#111827",
    paddingVertical: 12,
    paddingRight: 8,
  },
  passInputBox: {
    flex: 1,
    justifyContent: "center",
    height: 50,
    marginRight: 8,
    overflow: "hidden",
  },
  maskedOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    fontFamily: Platform.OS === "ios" ? "Courier" : "monospace",
    fontSize: 15,
    color: "#111827",
    includeFontPadding: false,
  },
  insetPassInput: {
    flex: 1,
    fontFamily: Platform.OS === "ios" ? "Courier" : "monospace",
    fontSize: 15,
    paddingHorizontal: 0,
    paddingVertical: 0,
    includeFontPadding: false,
  },
  insetDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 18,
    backgroundColor: "rgba(17, 24, 39, 0.08)",
  },
  rememberGlassRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(17, 24, 39, 0.06)",
  },
  rememberCopy: {
    flex: 1,
    marginRight: 12,
  },
  rememberTitle: {
    fontSize: 14.5,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  rememberSub: {
    fontSize: 12,
    marginTop: 2,
  },
  ctaShadowWrap: {
    marginTop: 18,
    borderRadius: 17,
    shadowColor: "#111827",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 4,
  },
  primaryCta: {
    height: 54,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaContent: {
    flexDirection: "row",
    alignItems: "center",
  },
  primaryCtaText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  subLinksRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 20,
    marginTop: 18,
  },
  forgotLink: {
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  quickProfileRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  avatarCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.4)",
  },
  avatarInitials: {
    fontSize: 17,
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: -0.3,
  },
  quickIdentity: {
    flex: 1,
  },
  profileName: {
    fontSize: 19,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  profileStatsLine: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 3,
  },
  profileStatNum: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  profileMeta: {
    fontSize: 13.5,
    fontWeight: "500",
  },
  linkedIdsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(17, 24, 39, 0.08)",
  },
  linkedIdBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: "rgba(17, 24, 39, 0.05)",
  },
  linkedIdText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#111827",
  },
  quickActionsBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 16,
    paddingHorizontal: 8,
  },
  quietLinkBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  quietLinkText: {
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  gatewayFooter: {
    marginTop: 28,
    alignItems: "center",
  },
  gatewayPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: "rgba(255, 255, 255, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(17, 24, 39, 0.06)",
  },
  gatewayDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  gatewayLabel: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  gatewayChange: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  serverDrawer: {
    width: "100%",
    marginTop: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.90)",
    borderWidth: 1,
    borderColor: "rgba(17, 24, 39, 0.07)",
  },
  serverInput: {
    backgroundColor: "rgba(241, 242, 239, 0.95)",
    borderRadius: 11,
    height: 40,
    paddingHorizontal: 12,
    fontSize: 13,
    color: "#111827",
  },
  serverBtnRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 12,
    paddingHorizontal: 4,
  },
  serverPreset: {
    fontSize: 13,
    fontWeight: "700",
  },
});
