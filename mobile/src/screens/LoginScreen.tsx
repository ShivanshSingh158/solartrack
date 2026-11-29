import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Animated,
  Easing,
  Image,
  View,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  TouchableOpacity,
} from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Trash2,
  UserPlus,
  X,
} from "lucide-react-native";
import { solarClient, UserProfile } from "../api/solarClient";
import { SavedQuickProfile, secureVault, triggerHaptic } from "../api/secureVault";
import { APPLE_OFFWHITE_LOGIN_PALETTE, FONT_FAMILY } from "../theme/solarTheme";
import { useAppLanguage } from "../context/LanguageContext";
import { AtmosphericBackground } from "../components/AtmosphericBackground";
import { AppleSwitch, configureNextEase, FadeSlideIn, SpringPressable } from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { PasswordInputField } from "../components/PasswordInputField";
import { RollingNumber } from "../components/RollingNumber";

const APP_LOGO_SRC = require("../../assets/icon.png");

interface LoginScreenProps {
  onLoginSuccess: (user: UserProfile) => void;
}

/** Renders the official SolarTrack app icon inside a crisp elevated squircle frame with gentle breath. */
const SolarBrandLogo: React.FC = React.memo(() => {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 2600,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 2600,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const scale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.03],
  });

  return (
    <Animated.View style={[styles.logoOuter, { transform: [{ scale }] }]}>
      <Image
        source={APP_LOGO_SRC}
        style={styles.logoImage}
        resizeMode="cover"
        accessibilityLabel="SolarTrack"
      />
    </Animated.View>
  );
});

function getInitials(name: string): string {
  const parts = String(name || "S").trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return parts[0].slice(0, 2).toUpperCase();
}

interface SecondAccountCardProps {
  badge?: string;
  title?: string;
  subtitle: string;
  accountLabel: string;
  accountPh: string;
  passwordLabel: string;
  passwordPh: string;
  cancelLabel?: string;
  username: string;
  password: string;
  showPassword: boolean;
  textPrimary: string;
  onChangeUsername: (v: string) => void;
  onChangePassword: (v: string) => void;
  onToggleShowPassword: () => void;
  onSubmit: () => void;
  onCancel?: () => void;
}

/** Shared inset card for entering a second Waaree ID during either Quick or Manual sign-in. */
const SecondAccountCard: React.FC<SecondAccountCardProps> = React.memo(
  ({
    badge,
    title,
    subtitle,
    accountLabel,
    accountPh,
    passwordLabel,
    passwordPh,
    cancelLabel,
    username,
    password,
    showPassword,
    textPrimary,
    onChangeUsername,
    onChangePassword,
    onToggleShowPassword,
    onSubmit,
    onCancel,
  }) => (
    <FadeSlideIn delay={0} distance={8} style={styles.secondCardWrap}>
      {(title || onCancel) && (
        <View style={styles.secondCardHeader}>
          <View style={styles.secondCardTitleGroup}>
            {badge ? (
              <View style={styles.secondIdBadge}>
                <Text style={styles.secondIdBadgeText}>{badge}</Text>
              </View>
            ) : null}
            {title ? <Text style={styles.secondCardTitle}>{title}</Text> : null}
          </View>
          {onCancel && cancelLabel ? (
            <SpringPressable onPress={onCancel}>
              <Text style={styles.cancelSecondText}>{cancelLabel}</Text>
            </SpringPressable>
          ) : null}
        </View>
      )}
      <Text style={styles.secondCardSub}>{subtitle}</Text>

      <View style={styles.secondGroupedBox}>
        <View style={styles.insetRow}>
          <Text style={styles.insetFieldLabel}>{accountLabel}</Text>
          <TextInput
            style={[styles.insetTextInput, { fontFamily: FONT_FAMILY.en.medium }]}
            placeholder={accountPh}
            placeholderTextColor="#9CA3AF"
            cursorColor="#059669"
            selectionColor="rgba(5, 150, 105, 0.22)"
            value={username}
            onChangeText={onChangeUsername}
            autoComplete="off"
            importantForAutofill="no"
            textContentType="none"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
          />
          {username.length > 0 && (
            <TouchableOpacity onPress={() => onChangeUsername("")} hitSlop={8}>
              <X size={16} color="#9CA3AF" />
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.insetDivider} />

        <View style={styles.insetRow}>
          <Text style={styles.insetFieldLabel}>{passwordLabel}</Text>
          <PasswordInputField
            value={password}
            onChangeText={onChangePassword}
            placeholder={passwordPh}
            textColor={textPrimary}
            showPassword={showPassword}
            onToggleShowPassword={onToggleShowPassword}
            onSubmitEditing={onSubmit}
            returnKeyType="done"
          />
        </View>
      </View>
    </FadeSlideIn>
  )
);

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

  const [showSecondId, setShowSecondId] = useState(false);
  const [secondUsername, setSecondUsername] = useState("");
  const [secondPassword, setSecondPassword] = useState("");
  const [showSecondPassword, setShowSecondPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pendingPrimaryUserRef = useRef<UserProfile | null>(null);

  useEffect(() => {
    secureVault.getQuickSignIn().then((res) => {
      if (res?.profile) {
        setSavedQuick(res.profile);
      }
      setCheckingSaved(false);
    });
  }, []);

  const wantsSecondAccount =
    showSecondId && (secondUsername.trim().length > 0 || secondPassword.trim().length > 0);

  const handleToggleSecondId = useCallback(() => {
    configureNextEase("spring");
    setError(null);
    setShowSecondId((prev) => {
      if (prev) {
        setSecondUsername("");
        setSecondPassword("");
        setShowSecondPassword(false);
      }
      return !prev;
    });
  }, []);

  const maybeLinkSecondAndFinish = useCallback(
    async (primaryUser: UserProfile) => {
      const u2 = secondUsername.trim();
      const p2 = secondPassword.trim();

      if (!showSecondId || (!u2 && !p2)) {
        pendingPrimaryUserRef.current = null;
        triggerHaptic("success");
        onLoginSuccess(primaryUser);
        return;
      }

      if (!u2 || !p2) {
        setError(lc.secondEnterBothErr);
        return;
      }

      const linkRes = await solarClient.linkAccount(u2, p2);
      if (linkRes.ok && linkRes.user) {
        pendingPrimaryUserRef.current = null;
        triggerHaptic("success");
        onLoginSuccess(linkRes.user);
      } else {
        setError(linkRes.error || "Could not verify the 2nd Waaree ID or password.");
      }
    },
    [showSecondId, secondUsername, secondPassword, lc.secondEnterBothErr, onLoginSuccess]
  );

  const handleQuickSignIn = useCallback(async () => {
    setError(null);
    const u2 = secondUsername.trim();
    const p2 = secondPassword.trim();

    if (showSecondId && ((u2 && !p2) || (!u2 && p2))) {
      setError(lc.secondEnterBothErr);
      return;
    }

    setLoading(true);
    try {
      let baseUser = pendingPrimaryUserRef.current;
      if (!baseUser || !solarClient.getToken()) {
        const res = await solarClient.quickSignIn();
        if (!res.ok || !res.user) {
          setError(res.error || "One-click sign-in could not complete.");
          if (
            res.error?.toLowerCase().includes("expired") ||
            res.error?.toLowerCase().includes("forgotten")
          ) {
            setSavedQuick(null);
            setUseManualForm(true);
          }
          return;
        }
        baseUser = res.user;
        pendingPrimaryUserRef.current = baseUser;
      }

      await maybeLinkSecondAndFinish(baseUser);
    } finally {
      setLoading(false);
    }
  }, [secondUsername, secondPassword, showSecondId, lc.secondEnterBothErr, maybeLinkSecondAndFinish]);

  const handleForgetSaved = useCallback(() => {
    Alert.alert(lc.forgetConfirmTitle, lc.forgetConfirmMsg, [
      { text: copy.common.cancel, style: "cancel" },
      {
        text: lc.forgetDevice,
        style: "destructive",
        onPress: async () => {
          pendingPrimaryUserRef.current = null;
          await solarClient.logout(true);
          setSavedQuick(null);
          setUseManualForm(true);
          setShowSecondId(false);
          setSecondUsername("");
          setSecondPassword("");
          setError(null);
        },
      },
    ]);
  }, [lc, copy.common.cancel]);

  const handleManualSubmit = useCallback(async () => {
    const u1 = username.trim();
    const p1 = password.trim();
    const u2 = secondUsername.trim();
    const p2 = secondPassword.trim();

    if (!pendingPrimaryUserRef.current && (!u1 || !p1)) {
      setError(lc.enterBothErr);
      return;
    }
    if (showSecondId && ((u2 && !p2) || (!u2 && p2))) {
      setError(lc.secondEnterBothErr);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      let baseUser = pendingPrimaryUserRef.current;
      if (!baseUser || !solarClient.getToken()) {
        const res = await solarClient.login(u1, p1, rememberMe);
        if (!res.ok || !res.user) {
          setError(res.error || "Invalid Waaree username or password.");
          return;
        }
        baseUser = res.user;
        pendingPrimaryUserRef.current = baseUser;
      }

      await maybeLinkSecondAndFinish(baseUser);
    } finally {
      setLoading(false);
    }
  }, [
    username,
    password,
    secondUsername,
    secondPassword,
    showSecondId,
    rememberMe,
    lc.enterBothErr,
    lc.secondEnterBothErr,
    maybeLinkSecondAndFinish,
  ]);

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
            {
              paddingTop: Math.max(insets.top + 14, 24),
              paddingBottom: Math.max(insets.bottom + 24, 28),
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Minimal Language Switcher Header */}
          <View style={styles.topHeaderBar}>
            <LanguageSwitchPill />
          </View>

          <View style={styles.centerStage}>
            {/* Brand Logo + Minimal Heading */}
            <FadeSlideIn delay={0} distance={10} style={styles.heroBlock}>
              <SolarBrandLogo />
              <Text style={[styles.heroTitle, { color: palette.textPrimary }]}>
                {showQuickView ? lc.welcomeBack : "SolarTrack"}
              </Text>
              <Text style={[styles.heroSub, { color: palette.textMuted }]}>
                {showQuickView ? lc.subtitleQuick : lc.subtitleManual}
              </Text>
            </FadeSlideIn>

            {error ? (
              <FadeSlideIn delay={0} distance={6} style={styles.errorGlass}>
                <AlertCircle size={16} color="#B91C1C" style={{ marginTop: 1, flexShrink: 0 }} />
                <Text style={styles.errorText}>{error}</Text>
              </FadeSlideIn>
            ) : null}

            {checkingSaved ? (
              <ActivityIndicator color={palette.accentColor} style={{ marginTop: 28 }} />
            ) : showQuickView && savedQuick ? (
              <FadeSlideIn delay={60} distance={14}>
                {/* Saved One-Click Profile Card */}
                <View style={styles.glassCardOuter}>
                  <LinearGradient
                    colors={["#FFFFFF", "#FAFBF9"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.glassCardInner}
                  >
                    <View style={styles.quickProfileRow}>
                      <View style={styles.avatarWrap}>
                        <LinearGradient
                          colors={["#0F172A", "#065F46"]}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 1, y: 1 }}
                          style={styles.avatarCircle}
                        >
                          <Text style={styles.avatarInitials}>
                            {getInitials(savedQuick.displayName)}
                          </Text>
                        </LinearGradient>
                        <View style={styles.avatarStatusDot} />
                      </View>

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
                            <Check size={12} color="#059669" strokeWidth={2.6} />
                            <Text style={styles.linkedIdText}>{uname}</Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </LinearGradient>
                </View>

                {showSecondId && (
                  <SecondAccountCard
                    badge={lc.secondCardBadge}
                    title={lc.secondCardTitle}
                    subtitle={lc.secondCardSub}
                    accountLabel={lc.secondAccountLabel}
                    accountPh={lc.secondAccountPh}
                    passwordLabel={lc.passwordLabel}
                    passwordPh={lc.secondPasswordPh}
                    cancelLabel={lc.cancelSecondId}
                    username={secondUsername}
                    password={secondPassword}
                    showPassword={showSecondPassword}
                    textPrimary={palette.textPrimary}
                    onChangeUsername={setSecondUsername}
                    onChangePassword={setSecondPassword}
                    onToggleShowPassword={() => setShowSecondPassword((v) => !v)}
                    onSubmit={handleQuickSignIn}
                    onCancel={handleToggleSecondId}
                  />
                )}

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
                          {wantsSecondAccount
                            ? lc.oneClickWithSecond
                            : savedQuick.linkedUsernames.length > 1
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
                    onPress={handleToggleSecondId}
                    style={[
                      styles.addSecondPill,
                      showSecondId && styles.addSecondPillActive,
                    ]}
                  >
                    <UserPlus size={14} color="#059669" />
                    <Text style={styles.addSecondPillText}>
                      {savedQuick.linkedUsernames.length >= 2 ? lc.addExtraIdBtn : lc.addSecondIdBtn}
                    </Text>
                    {showSecondId ? (
                      <ChevronUp size={14} color="#059669" />
                    ) : (
                      <ChevronDown size={14} color="#059669" />
                    )}
                  </SpringPressable>

                  <SpringPressable onPress={handleForgetSaved} style={styles.forgetPill}>
                    <Trash2 size={13} color="#64748B" />
                    <Text style={styles.forgetPillText}>{lc.forgetDevice}</Text>
                  </SpringPressable>
                </View>
              </FadeSlideIn>
            ) : (
              <FadeSlideIn delay={60} distance={14}>
                {/* Clean Manual Sign-In Form */}
                <View style={styles.glassCardOuter}>
                  <View style={styles.groupedFormInner}>
                    <View style={styles.insetRow}>
                      <Text style={styles.insetFieldLabel}>{lc.accountLabel}</Text>
                      <TextInput
                        style={[styles.insetTextInput, { fontFamily: FONT_FAMILY.en.medium }]}
                        placeholder={lc.accountPh}
                        placeholderTextColor="#9CA3AF"
                        cursorColor="#059669"
                        selectionColor="rgba(5, 150, 105, 0.22)"
                        value={username}
                        onChangeText={(val) => {
                          pendingPrimaryUserRef.current = null;
                          setUsername(val);
                        }}
                        autoComplete="off"
                        importantForAutofill="no"
                        textContentType="none"
                        autoCapitalize="none"
                        autoCorrect={false}
                        returnKeyType="next"
                      />
                      {username.length > 0 && (
                        <TouchableOpacity
                          onPress={() => {
                            pendingPrimaryUserRef.current = null;
                            setUsername("");
                          }}
                          hitSlop={8}
                        >
                          <X size={16} color="#9CA3AF" />
                        </TouchableOpacity>
                      )}
                    </View>

                    <View style={styles.insetDivider} />

                    <View style={styles.insetRow}>
                      <Text style={styles.insetFieldLabel}>{lc.passwordLabel}</Text>
                      <PasswordInputField
                        value={password}
                        onChangeText={(val) => {
                          pendingPrimaryUserRef.current = null;
                          setPassword(val);
                        }}
                        placeholder={lc.passwordPh}
                        textColor={palette.textPrimary}
                        showPassword={showPassword}
                        onToggleShowPassword={() => setShowPassword((v) => !v)}
                        onSubmitEditing={handleManualSubmit}
                        returnKeyType="done"
                      />
                    </View>
                  </View>
                </View>

                <SpringPressable
                  onPress={handleToggleSecondId}
                  style={[styles.manualSecondTrigger, showSecondId && styles.manualSecondTriggerActive]}
                >
                  <View style={styles.manualSecondLeft}>
                    <UserPlus size={15} color="#059669" />
                    <Text style={styles.manualSecondText}>{lc.addSecondIdManualBtn}</Text>
                  </View>
                  {showSecondId ? (
                    <ChevronUp size={16} color="#059669" />
                  ) : (
                    <ChevronDown size={16} color="#64748B" />
                  )}
                </SpringPressable>

                {showSecondId && (
                  <SecondAccountCard
                    subtitle={lc.secondCardSub}
                    accountLabel={lc.secondAccountLabel}
                    accountPh={lc.secondAccountPh}
                    passwordLabel={lc.passwordLabel}
                    passwordPh={lc.secondPasswordPh}
                    username={secondUsername}
                    password={secondPassword}
                    showPassword={showSecondPassword}
                    textPrimary={palette.textPrimary}
                    onChangeUsername={setSecondUsername}
                    onChangePassword={setSecondPassword}
                    onToggleShowPassword={() => setShowSecondPassword((v) => !v)}
                    onSubmit={handleManualSubmit}
                  />
                )}

                <View style={styles.rememberGlassRow}>
                  <Text style={[styles.rememberTitle, { color: palette.textPrimary }]}>
                    {lc.rememberTitle}
                  </Text>
                  <AppleSwitch
                    value={rememberMe}
                    onValueChange={setRememberMe}
                    activeTrackColor="#059669"
                    accessibilityLabel={lc.rememberTitle}
                  />
                </View>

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
                        <Text style={styles.primaryCtaText}>
                          {wantsSecondAccount ? lc.signInBothBtn : lc.signInBtn}
                        </Text>
                        <ArrowRight size={18} color="#FFFFFF" style={{ marginLeft: 8 }} />
                      </View>
                    )}
                  </LinearGradient>
                </SpringPressable>

                {savedQuick ? (
                  <View style={styles.subLinksRow}>
                    <SpringPressable
                      onPress={() => {
                        configureNextEase("spring");
                        pendingPrimaryUserRef.current = null;
                        setUseManualForm(false);
                        setError(null);
                      }}
                    >
                      <Text style={[styles.backQuickLink, { color: "#059669" }]}>
                        {lc.backToOneClick} ({savedQuick.displayName})
                      </Text>
                    </SpringPressable>
                  </View>
                ) : null}
              </FadeSlideIn>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </AtmosphericBackground>
  );
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 22,
  },
  topHeaderBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    marginBottom: 8,
  },
  centerStage: {
    flex: 1,
    justifyContent: "center",
    width: "100%",
    maxWidth: 420,
    alignSelf: "center",
    paddingVertical: 8,
  },
  heroBlock: {
    alignItems: "center",
    marginBottom: 24,
  },
  logoOuter: {
    width: 84,
    height: 84,
    borderRadius: 24,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "#FFFFFF",
    backgroundColor: "#FFFBEB",
    shadowColor: "#D97706",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 6,
    marginBottom: 16,
  },
  logoImage: {
    width: "100%",
    height: "100%",
  },
  heroTitle: {
    width: "100%",
    fontSize: 31,
    fontWeight: "800",
    letterSpacing: 0,
    textAlign: "center",
  },
  heroSub: {
    width: "100%",
    fontSize: 14,
    marginTop: 5,
    lineHeight: 20,
    textAlign: "center",
    fontWeight: "500",
    letterSpacing: 0,
    paddingHorizontal: 12,
  },
  errorGlass: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "rgba(254, 242, 242, 0.96)",
    borderColor: "rgba(220, 38, 38, 0.24)",
    borderWidth: 1,
    borderRadius: 15,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    color: "#B91C1C",
    fontSize: 13.5,
    fontWeight: "600",
    lineHeight: 19,
  },
  glassCardOuter: {
    borderRadius: 22,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.06,
    shadowRadius: 22,
    elevation: 3,
  },
  glassCardInner: {
    padding: 18,
  },
  groupedFormInner: {
    paddingVertical: 2,
    backgroundColor: "#FFFFFF",
  },
  insetRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    paddingHorizontal: 16,
  },
  insetFieldLabel: {
    width: 90,
    fontSize: 14,
    fontWeight: "600",
    color: "#334155",
    letterSpacing: -0.2,
  },
  insetTextInput: {
    flex: 1,
    fontSize: 15.5,
    color: "#0F172A",
    paddingVertical: 12,
    paddingRight: 8,
    includeFontPadding: false,
  },
  insetDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
  },
  secondCardWrap: {
    marginTop: 12,
    padding: 14,
    borderRadius: 20,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    borderWidth: 1,
    borderColor: "rgba(5, 150, 105, 0.24)",
    shadowColor: "#059669",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 14,
    elevation: 2,
  },
  secondCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  secondCardTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  secondIdBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  secondIdBadgeText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#059669",
  },
  secondCardTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.2,
  },
  cancelSecondText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#64748B",
  },
  secondCardSub: {
    fontSize: 12,
    color: "#64748B",
    marginBottom: 10,
    lineHeight: 16,
  },
  secondGroupedBox: {
    borderRadius: 16,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.07)",
    overflow: "hidden",
  },
  manualSecondTrigger: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.88)",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.07)",
  },
  manualSecondTriggerActive: {
    backgroundColor: "#ECFDF5",
    borderColor: "rgba(5, 150, 105, 0.28)",
  },
  manualSecondLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  manualSecondText: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#0F172A",
  },
  rememberGlassRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.90)",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
  },
  rememberTitle: {
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: -0.2,
    flex: 1,
    marginRight: 12,
  },
  ctaShadowWrap: {
    marginTop: 16,
    borderRadius: 18,
    shadowColor: "#064E3B",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 18,
    elevation: 5,
  },
  primaryCta: {
    height: 55,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaContent: {
    flexDirection: "row",
    alignItems: "center",
  },
  primaryCtaText: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  quickProfileRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  avatarWrap: {
    position: "relative",
    marginRight: 14,
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
  },
  avatarStatusDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 13,
    height: 13,
    borderRadius: 6.5,
    backgroundColor: "#10B981",
    borderWidth: 2,
    borderColor: "#FFFFFF",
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
    borderTopColor: "rgba(15, 23, 42, 0.08)",
  },
  linkedIdBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#D1FAE5",
  },
  linkedIdText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#065F46",
  },
  quickActionsBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 16,
    gap: 10,
  },
  addSecondPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.92)",
    borderWidth: 1,
    borderColor: "rgba(5, 150, 105, 0.25)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  addSecondPillActive: {
    backgroundColor: "#ECFDF5",
    borderColor: "#059669",
  },
  addSecondPillText: {
    fontSize: 13.5,
    fontWeight: "700",
    color: "#065F46",
  },
  forgetPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
  },
  forgetPillText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748B",
  },
  subLinksRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 16,
  },
  backQuickLink: {
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
});
