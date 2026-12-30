import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Text } from "../components/SolarText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronRight,
  UserPlus,
  X,
} from "lucide-react-native";
import { solarClient, UserProfile } from "../api/solarClient";
import { SavedQuickProfile, secureVault, triggerHaptic } from "../api/secureVault";
import { APPLE_OFFWHITE_LOGIN_PALETTE, FONT_FAMILY } from "../theme/solarTheme";
import { useAppLanguage } from "../context/LanguageContext";
import { AnimatedBottomSheet } from "../components/AnimatedBottomSheet";
import {
  AppleSwitch,
  configureNextEase,
  FadeSlideIn,
  IosRowPressable,
  runErrorShake,
  SpringPressable,
} from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { PasswordInputField } from "../components/PasswordInputField";
import { RollingNumber } from "../components/RollingNumber";

const APP_LOGO_SRC = require("../../assets/icon.png");

interface LoginScreenProps {
  onLoginSuccess: (user: UserProfile) => void;
}

/** Renders the official SolarTrack app icon inside a crisp elevated squircle frame. */
const SolarBrandLogo: React.FC = React.memo(() => {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 2800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 2800,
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
    outputRange: [1, 1.025],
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

  // Clean sliding-sheet state for linking a 2nd Waaree ID
  const [secondSheetOpen, setSecondSheetOpen] = useState(false);
  const [secondUsername, setSecondUsername] = useState("");
  const [secondPassword, setSecondPassword] = useState("");
  const [showSecondPassword, setShowSecondPassword] = useState(false);

  // Separate error & loading feedback for main card vs 2nd-ID bottom sheet
  const [loading, setLoading] = useState(false);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [primaryError, setPrimaryError] = useState<string | null>(null);
  const [secondError, setSecondError] = useState<string | null>(null);

  // Non-null when primary ID already verified during a 2-ID sign-in where ID #2 failed
  const [verifiedPrimaryUser, setVerifiedPrimaryUser] = useState<UserProfile | null>(null);
  const pendingPrimaryUserRef = useRef<UserProfile | null>(null);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const primaryPassRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const secondPassRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);

  const primaryShake = useRef(new Animated.Value(0)).current;
  const secondShake = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    secureVault.getQuickSignIn().then((res) => {
      if (res?.profile) {
        setSavedQuick(res.profile);
      }
      setCheckingSaved(false);
    });
  }, []);

  const showQuickView = Boolean(savedQuick && !useManualForm);
  const stagedSecondUser = secondUsername.trim();
  const stagedSecondPass = secondPassword.trim();
  const hasStagedSecond = stagedSecondUser.length > 0 && stagedSecondPass.length > 0;

  const failPrimary = useCallback(
    (msg: string, focusPass = false) => {
      configureNextEase("snappy");
      triggerHaptic("error");
      setPrimaryError(msg);
      runErrorShake(primaryShake);
      if (focusPass) {
        setTimeout(() => {
          primaryPassRef.current?.focus();
          scrollRef.current?.scrollToEnd({ animated: true });
        }, 70);
      }
    },
    [primaryShake]
  );

  const failSecondSheet = useCallback(
    (msg: string, focusPass = false) => {
      configureNextEase("snappy");
      triggerHaptic("error");
      setSecondError(msg);
      setSecondSheetOpen(true);
      runErrorShake(secondShake);
      if (focusPass) {
        setTimeout(() => secondPassRef.current?.focus(), 180);
      }
    },
    [secondShake]
  );

  const finishWithUser = useCallback(
    (u: UserProfile) => {
      pendingPrimaryUserRef.current = null;
      setVerifiedPrimaryUser(null);
      setSecondSheetOpen(false);
      triggerHaptic("success");
      onLoginSuccess(u);
    },
    [onLoginSuccess]
  );

  const resetPrimaryVerification = useCallback(() => {
    configureNextEase("snappy");
    const wasVerified = Boolean(pendingPrimaryUserRef.current);
    pendingPrimaryUserRef.current = null;
    setVerifiedPrimaryUser(null);
    setPrimaryError(null);
    if (wasVerified) {
      void solarClient.logout(false);
    }
  }, []);

  const handleOpenSecondSheet = useCallback(() => {
    triggerHaptic("light");
    setPrimaryError(null);
    setSecondError(null);
    setSecondSheetOpen(true);
  }, []);

  const handleCloseSecondSheet = useCallback(() => {
    if (sheetLoading || loading) return;
    setSecondError(null);
    setSecondSheetOpen(false);
  }, [sheetLoading, loading]);

  const handleClearSecondId = useCallback(() => {
    triggerHaptic("selection");
    configureNextEase("snappy");
    setSecondUsername("");
    setSecondPassword("");
    setShowSecondPassword(false);
    setSecondError(null);
    setSecondSheetOpen(false);
  }, []);

  /**
   * Attempts linking 2nd Waaree account when primary session already exists, or saves credentials
   * for simultaneous submission alongside manual Primary credentials.
   */
  const handleSecondSheetSubmit = useCallback(async () => {
    const u2 = secondUsername.trim();
    const p2 = secondPassword.trim();

    if (!u2 || !p2) {
      failSecondSheet(lc.secondEnterBothErr, u2.length > 0 && p2.length === 0);
      return;
    }

    // Manual mode before primary verification: save 2nd ID cleanly and let user tap Sign In
    if (!showQuickView && !verifiedPrimaryUser) {
      triggerHaptic("success");
      configureNextEase("snappy");
      setSecondError(null);
      setSecondSheetOpen(false);
      return;
    }

    // One-Click mode OR verified primary waiting for 2nd ID: verify & combine live inside the sheet
    setSheetLoading(true);
    setSecondError(null);
    try {
      let baseUser = pendingPrimaryUserRef.current;
      if (!baseUser || !solarClient.getToken()) {
        const quickRes = await solarClient.quickSignIn();
        if (!quickRes.ok || !quickRes.user) {
          if (
            quickRes.error?.toLowerCase().includes("expired") ||
            quickRes.error?.toLowerCase().includes("forgotten")
          ) {
            setSavedQuick(null);
            setUseManualForm(true);
            setSecondSheetOpen(false);
            failPrimary(quickRes.error || "Saved sign-in expired. Please enter password.");
            return;
          }
          failSecondSheet(quickRes.error || "One-click sign-in could not complete.");
          return;
        }
        baseUser = quickRes.user;
        pendingPrimaryUserRef.current = baseUser;
        setVerifiedPrimaryUser(baseUser);
      }

      const linkRes = await solarClient.linkAccount(u2, p2);
      if (linkRes.ok && linkRes.user) {
        finishWithUser(linkRes.user);
      } else {
        failSecondSheet(linkRes.error || "Could not verify the 2nd Waaree ID or password.", true);
      }
    } finally {
      setSheetLoading(false);
    }
  }, [
    secondUsername,
    secondPassword,
    showQuickView,
    verifiedPrimaryUser,
    lc.secondEnterBothErr,
    failSecondSheet,
    failPrimary,
    finishWithUser,
  ]);

  const handleQuickSignIn = useCallback(async () => {
    setPrimaryError(null);
    setLoading(true);
    try {
      const baseUser = pendingPrimaryUserRef.current;
      if (baseUser && solarClient.getToken()) {
        if (hasStagedSecond) {
          const linkRes = await solarClient.linkAccount(stagedSecondUser, stagedSecondPass);
          if (linkRes.ok && linkRes.user) {
            finishWithUser(linkRes.user);
          } else {
            failSecondSheet(
              linkRes.error || "Could not verify the 2nd Waaree ID or password.",
              true
            );
          }
          return;
        }
        finishWithUser(baseUser);
        return;
      }

      const res = await solarClient.quickSignIn();
      if (!res.ok || !res.user) {
        failPrimary(res.error || "One-click sign-in could not complete.");
        if (
          res.error?.toLowerCase().includes("expired") ||
          res.error?.toLowerCase().includes("forgotten")
        ) {
          setSavedQuick(null);
          setUseManualForm(true);
        }
        return;
      }

      pendingPrimaryUserRef.current = res.user;
      if (hasStagedSecond) {
        setVerifiedPrimaryUser(res.user);
        const linkRes = await solarClient.linkAccount(stagedSecondUser, stagedSecondPass);
        if (linkRes.ok && linkRes.user) {
          finishWithUser(linkRes.user);
        } else {
          failSecondSheet(
            linkRes.error || "Could not verify the 2nd Waaree ID or password.",
            true
          );
        }
        return;
      }

      finishWithUser(res.user);
    } finally {
      setLoading(false);
    }
  }, [hasStagedSecond, stagedSecondUser, stagedSecondPass, failPrimary, failSecondSheet, finishWithUser]);

  const handleForgetSaved = useCallback(() => {
    triggerHaptic("light");
    Alert.alert(lc.forgetConfirmTitle, lc.forgetConfirmMsg, [
      { text: copy.common.cancel, style: "cancel" },
      {
        text: lc.forgetDevice,
        style: "destructive",
        onPress: async () => {
          pendingPrimaryUserRef.current = null;
          setVerifiedPrimaryUser(null);
          await solarClient.logout(true);
          configureNextEase("spring");
          setSavedQuick(null);
          setUseManualForm(true);
          setSecondUsername("");
          setSecondPassword("");
          setPrimaryError(null);
          setSecondError(null);
        },
      },
    ]);
  }, [lc, copy.common.cancel]);

  const handleManualSubmit = useCallback(async () => {
    const u1 = username.trim();
    const p1 = password.trim();

    if (!verifiedPrimaryUser && (!u1 || !p1)) {
      failPrimary(lc.enterBothErr, u1.length > 0 && p1.length === 0);
      return;
    }

    setLoading(true);
    setPrimaryError(null);
    setSecondError(null);
    try {
      let baseUser = verifiedPrimaryUser || pendingPrimaryUserRef.current;
      if (!baseUser || !solarClient.getToken()) {
        const res = await solarClient.login(u1, p1, rememberMe);
        if (!res.ok || !res.user) {
          failPrimary(res.error || "Invalid Waaree username or password.", true);
          return;
        }
        baseUser = res.user;
        pendingPrimaryUserRef.current = baseUser;
      }

      if (hasStagedSecond) {
        setVerifiedPrimaryUser(baseUser);
        const linkRes = await solarClient.linkAccount(stagedSecondUser, stagedSecondPass);
        if (linkRes.ok && linkRes.user) {
          finishWithUser(linkRes.user);
        } else {
          failSecondSheet(
            linkRes.error || "Could not verify the 2nd Waaree ID or password.",
            true
          );
        }
        return;
      }

      finishWithUser(baseUser);
    } finally {
      setLoading(false);
    }
  }, [
    username,
    password,
    verifiedPrimaryUser,
    rememberMe,
    lc.enterBothErr,
    hasStagedSecond,
    stagedSecondUser,
    stagedSecondPass,
    failPrimary,
    failSecondSheet,
    finishWithUser,
  ]);

  const handleContinuePrimaryOnly = useCallback(() => {
    const primary = verifiedPrimaryUser || pendingPrimaryUserRef.current;
    if (primary) {
      finishWithUser(primary);
    }
  }, [verifiedPrimaryUser, finishWithUser]);

  return (
    <View style={styles.screenRoot}>
      <LinearGradient
        colors={palette.canvasGradient}
        locations={[0, 0.55, 1]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <KeyboardAvoidingView
        style={styles.screenRoot}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          ref={scrollRef}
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
          {/* Minimal 36dp Language Switcher Header Matching App Tabs */}
          <View style={styles.topHeaderBar}>
            <LanguageSwitchPill compact />
          </View>

          <View style={styles.centerStage}>
            {/* Brand Logo + Clean Typographic Hierarchy */}
            <FadeSlideIn delay={0} distance={10} style={styles.heroBlock}>
              <SolarBrandLogo />
              <Text style={styles.heroTitle}>
                {showQuickView ? lc.welcomeBack : "SolarTrack"}
              </Text>
              <Text style={styles.heroSub}>
                {showQuickView ? lc.subtitleQuick : lc.subtitleManual}
              </Text>
            </FadeSlideIn>

            {checkingSaved ? (
              <ActivityIndicator color={palette.accentColor} style={{ marginTop: 28 }} />
            ) : showQuickView && savedQuick ? (
              <FadeSlideIn delay={50} distance={12}>
                {/* Pill-Free Grouped Account Card */}
                <Animated.View
                  style={[
                    styles.groupedCard,
                    primaryError && styles.groupedCardError,
                    { transform: [{ translateX: primaryShake }] },
                  ]}
                >
                  <View style={styles.quickProfileRow}>
                    <View style={styles.avatarWrap}>
                      <LinearGradient
                        colors={["#1E40AF", "#2563EB"]}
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
                      <Text style={styles.profileName} numberOfLines={1}>
                        {savedQuick.displayName}
                      </Text>
                      <View style={styles.profileStatsLine}>
                        <RollingNumber
                          value={savedQuick.plantCount}
                          style={styles.profileStatNum}
                        />
                        <Text style={styles.profileMeta}>
                          {savedQuick.plantCount === 1
                            ? ` ${lc.systemSingle} · `
                            : ` ${lc.systemPlural} · `}
                        </Text>
                        <RollingNumber
                          value={savedQuick.capacityKwp.toFixed(2)}
                          style={styles.profileStatNum}
                          suffix=" kWp"
                          suffixStyle={styles.profileMeta}
                        />
                      </View>
                    </View>
                  </View>

                  {savedQuick.linkedUsernames.map((uname) => (
                    <React.Fragment key={uname}>
                      <View style={styles.hairline} />
                      <View style={styles.savedIdRow}>
                        <Check size={15} color="#059669" strokeWidth={2.4} />
                        <Text style={styles.savedIdText} numberOfLines={1}>
                          {uname}
                        </Text>
                      </View>
                    </React.Fragment>
                  ))}

                  <View style={styles.hairline} />
                  <IosRowPressable
                    onPress={handleOpenSecondSheet}
                    style={styles.groupedActionRow}
                  >
                    <View style={styles.groupedActionLeft}>
                      <UserPlus size={16} color="#2563EB" />
                      <Text style={styles.groupedActionText}>
                        {savedQuick.linkedUsernames.length >= 2
                          ? lc.addExtraIdBtn
                          : lc.addSecondIdBtn}
                      </Text>
                    </View>
                    <ChevronRight size={16} color="#94A3B8" />
                  </IosRowPressable>

                  {primaryError ? (
                    <View style={styles.inlineErrorFooter}>
                      <AlertCircle size={15} color="#DC2626" style={{ marginTop: 1 }} />
                      <Text style={styles.inlineErrorText}>{primaryError}</Text>
                    </View>
                  ) : null}
                </Animated.View>

                {/* Dominant Cobalt Primary CTA */}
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

                {/* Clean Text-Only Utility Links (Zero Pills) */}
                <View style={styles.textLinksRow}>
                  <SpringPressable
                    onPress={() => {
                      configureNextEase("spring");
                      setPrimaryError(null);
                      setUseManualForm(true);
                    }}
                  >
                    <Text style={styles.linkBlue}>{lc.useAnotherId}</Text>
                  </SpringPressable>
                  <View style={styles.linkDotSep} />
                  <SpringPressable onPress={handleForgetSaved}>
                    <Text style={styles.linkMuted}>{lc.forgetDevice}</Text>
                  </SpringPressable>
                </View>
              </FadeSlideIn>
            ) : (
              <FadeSlideIn delay={50} distance={12}>
                {/* Unified Manual Account Grouped Card */}
                <Animated.View
                  style={[
                    styles.groupedCard,
                    primaryError && styles.groupedCardError,
                    { transform: [{ translateX: primaryShake }] },
                  ]}
                >
                  {verifiedPrimaryUser ? (
                    <View style={styles.verifiedAccountRow}>
                      <View style={styles.verifiedCheckCircle}>
                        <Check size={15} color="#059669" strokeWidth={2.5} />
                      </View>
                      <View style={styles.verifiedInfoCol}>
                        <Text style={styles.verifiedUsername} numberOfLines={1}>
                          {verifiedPrimaryUser.username}
                        </Text>
                        <Text style={styles.verifiedCaption}>{lc.verifiedLabel}</Text>
                      </View>
                      <SpringPressable onPress={resetPrimaryVerification} hitSlop={8}>
                        <Text style={styles.linkBlue}>{lc.editAction}</Text>
                      </SpringPressable>
                    </View>
                  ) : (
                    <>
                      <View style={styles.insetRow}>
                        <Text style={styles.insetFieldLabel}>{lc.accountLabel}</Text>
                        <View style={styles.insetInputLine}>
                          <TextInput
                            style={[styles.insetTextInput, { fontFamily: FONT_FAMILY.en.medium }]}
                            placeholder={lc.accountPh}
                            placeholderTextColor="#9CA3AF"
                            cursorColor="#2563EB"
                            selectionColor="rgba(37, 99, 235, 0.22)"
                            value={username}
                            onChangeText={(val) => {
                              pendingPrimaryUserRef.current = null;
                              if (primaryError) setPrimaryError(null);
                              setUsername(val);
                            }}
                            autoComplete="off"
                            importantForAutofill="no"
                            textContentType="none"
                            autoCapitalize="none"
                            autoCorrect={false}
                            returnKeyType="next"
                            onSubmitEditing={() => primaryPassRef.current?.focus()}
                          />
                          {username.length > 0 && (
                            <TouchableOpacity
                              onPress={() => {
                                pendingPrimaryUserRef.current = null;
                                if (primaryError) setPrimaryError(null);
                                setUsername("");
                              }}
                              hitSlop={8}
                            >
                              <X size={16} color="#9CA3AF" />
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>

                      <View style={styles.hairline} />

                      <View style={styles.insetRow}>
                        <Text style={styles.insetFieldLabel}>{lc.passwordLabel}</Text>
                        <View style={styles.insetInputLine}>
                          <PasswordInputField
                            inputRef={primaryPassRef}
                            value={password}
                            onChangeText={(val) => {
                              pendingPrimaryUserRef.current = null;
                              if (primaryError) setPrimaryError(null);
                              setPassword(val);
                            }}
                            onFocus={() => {
                              setTimeout(
                                () => scrollRef.current?.scrollToEnd({ animated: true }),
                                120
                              );
                            }}
                            placeholder={lc.passwordPh}
                            textColor="#0F172A"
                            showPassword={showPassword}
                            onToggleShowPassword={() => setShowPassword((v) => !v)}
                            onSubmitEditing={handleManualSubmit}
                            returnKeyType="done"
                          />
                        </View>
                      </View>

                      <View style={styles.hairline} />

                      <View style={styles.rememberInsetRow}>
                        <Text style={styles.rememberTitle}>{lc.rememberTitle}</Text>
                        <AppleSwitch
                          value={rememberMe}
                          onValueChange={setRememberMe}
                          activeTrackColor="#2563EB"
                          accessibilityLabel={lc.rememberTitle}
                        />
                      </View>
                    </>
                  )}

                  {primaryError ? (
                    <View style={styles.inlineErrorFooter}>
                      <AlertCircle size={15} color="#DC2626" style={{ marginTop: 1 }} />
                      <Text style={styles.inlineErrorText}>{primaryError}</Text>
                    </View>
                  ) : null}
                </Animated.View>

                {/* Single Clean Action Row Opening the Sliding 2nd-ID Bottom Sheet */}
                <View style={[styles.groupedCard, { marginTop: 12 }]}>
                  <IosRowPressable onPress={handleOpenSecondSheet} style={styles.groupedActionRow}>
                    <View style={styles.groupedActionLeft}>
                      {hasStagedSecond ? (
                        <Check size={16} color="#059669" strokeWidth={2.5} />
                      ) : (
                        <UserPlus size={16} color="#2563EB" />
                      )}
                      <View style={{ flex: 1 }}>
                        <Text style={styles.groupedActionText} numberOfLines={1}>
                          {hasStagedSecond ? stagedSecondUser : lc.addSecondIdManualBtn}
                        </Text>
                        {hasStagedSecond ? (
                          <Text style={styles.stagedSubText} numberOfLines={1}>
                            {lc.secondReadyTitle}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    {hasStagedSecond ? (
                      <Text style={styles.linkBlue}>{lc.editAction}</Text>
                    ) : (
                      <ChevronRight size={16} color="#94A3B8" />
                    )}
                  </IosRowPressable>
                </View>

                {/* Primary Cobalt Submit CTA */}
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
                          {hasStagedSecond ? lc.signInBothBtn : lc.signInBtn}
                        </Text>
                        <ArrowRight size={18} color="#FFFFFF" style={{ marginLeft: 8 }} />
                      </View>
                    )}
                  </LinearGradient>
                </SpringPressable>

                {savedQuick ? (
                  <View style={styles.textLinksRow}>
                    <SpringPressable
                      onPress={() => {
                        configureNextEase("spring");
                        resetPrimaryVerification();
                        setUseManualForm(false);
                      }}
                    >
                      <Text style={styles.linkBlue}>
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

      {/* Unified Sliding Bottom Sheet for Adding / Fixing 2nd Waaree ID */}
      <AnimatedBottomSheet
        visible={secondSheetOpen}
        onClose={handleCloseSecondSheet}
        isDark={false}
        keyboardAvoiding
      >
        <View style={styles.sheetHeaderRow}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Text style={styles.sheetTitle}>{lc.linkSheetTitle}</Text>
            <Text style={styles.sheetSubtitle}>{lc.linkSheetSub}</Text>
          </View>
          <SpringPressable
            onPress={handleCloseSecondSheet}
            hitSlop={10}
            accessibilityLabel={copy.common.close}
            style={styles.sheetCloseBtn}
          >
            <X size={18} color="#374151" />
          </SpringPressable>
        </View>

        {secondError ? (
          <View style={styles.sheetErrorBanner}>
            <AlertCircle size={15} color="#DC2626" style={{ marginTop: 1, flexShrink: 0 }} />
            <Text style={styles.sheetErrorText}>{secondError}</Text>
          </View>
        ) : null}

        <Animated.View
          style={[
            styles.sheetGroupedBox,
            secondError && styles.groupedCardError,
            { transform: [{ translateX: secondShake }] },
          ]}
        >
          <View style={styles.sheetInsetRow}>
            <Text style={styles.sheetFieldLabel}>{lc.secondAccountLabel}</Text>
            <TextInput
              style={[styles.sheetTextInput, { fontFamily: FONT_FAMILY.en.medium }]}
              placeholder={lc.secondAccountPh}
              placeholderTextColor="#9CA3AF"
              cursorColor="#2563EB"
              selectionColor="rgba(37, 99, 235, 0.22)"
              value={secondUsername}
              onChangeText={(val) => {
                if (secondError) setSecondError(null);
                setSecondUsername(val);
              }}
              autoComplete="off"
              importantForAutofill="no"
              textContentType="none"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              onSubmitEditing={() => secondPassRef.current?.focus()}
            />
            {secondUsername.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  if (secondError) setSecondError(null);
                  setSecondUsername("");
                }}
                hitSlop={8}
              >
                <X size={16} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.hairline} />

          <View style={styles.sheetInsetRow}>
            <Text style={styles.sheetFieldLabel}>{lc.passwordLabel}</Text>
            <PasswordInputField
              inputRef={secondPassRef}
              value={secondPassword}
              onChangeText={(val) => {
                if (secondError) setSecondError(null);
                setSecondPassword(val);
              }}
              placeholder={lc.secondPasswordPh}
              textColor="#0F172A"
              showPassword={showSecondPassword}
              onToggleShowPassword={() => setShowSecondPassword((v) => !v)}
              onSubmitEditing={handleSecondSheetSubmit}
              returnKeyType="done"
            />
          </View>
        </Animated.View>

        <SpringPressable
          onPress={handleSecondSheetSubmit}
          disabled={sheetLoading || loading}
          haptic="medium"
          style={styles.sheetSubmitShadow}
        >
          <LinearGradient
            colors={palette.accentGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.primaryCta}
          >
            {sheetLoading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryCtaText}>
                {showQuickView || verifiedPrimaryUser ? lc.verifySecondBtn : lc.saveSecondBtn}
              </Text>
            )}
          </LinearGradient>
        </SpringPressable>

        {verifiedPrimaryUser ? (
          <View style={styles.sheetFooterRow}>
            <SpringPressable onPress={handleContinuePrimaryOnly} hitSlop={8}>
              <Text style={styles.linkBlue}>{lc.skipSecondContinue}</Text>
            </SpringPressable>
          </View>
        ) : stagedSecondUser.length > 0 || stagedSecondPass.length > 0 ? (
          <View style={styles.sheetFooterRow}>
            <SpringPressable onPress={handleClearSecondId} hitSlop={8}>
              <Text style={styles.linkMuted}>{lc.cancelSecondId}</Text>
            </SpringPressable>
          </View>
        ) : null}
      </AnimatedBottomSheet>
    </View>
  );
});

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
    backgroundColor: "#F4F6FA",
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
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
    width: 80,
    height: 80,
    borderRadius: 22,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "#FFFFFF",
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.10,
    shadowRadius: 18,
    elevation: 5,
    marginBottom: 16,
  },
  logoImage: {
    width: "100%",
    height: "100%",
  },
  heroTitle: {
    width: "100%",
    fontSize: 30,
    fontWeight: "700",
    color: "#0F172A",
    letterSpacing: -0.5,
    textAlign: "center",
  },
  heroSub: {
    width: "100%",
    fontSize: 14,
    marginTop: 5,
    lineHeight: 20,
    color: "#64748B",
    textAlign: "center",
    fontWeight: "400",
    paddingHorizontal: 12,
  },
  groupedCard: {
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(15, 23, 42, 0.06)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 14,
    elevation: 2,
  },
  groupedCardError: {
    borderWidth: 1,
    borderColor: "rgba(220, 38, 38, 0.36)",
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
    backgroundColor: "rgba(15, 23, 42, 0.08)",
  },
  quickProfileRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  avatarWrap: {
    position: "relative",
    marginRight: 14,
  },
  avatarCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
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
    fontSize: 18,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.35,
  },
  profileStatsLine: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  profileStatNum: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#0F172A",
  },
  profileMeta: {
    fontSize: 13.5,
    fontWeight: "400",
    color: "#64748B",
  },
  savedIdRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  savedIdText: {
    flex: 1,
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.en.medium,
    color: "#0F172A",
  },
  groupedActionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    minHeight: 50,
    paddingVertical: 12,
  },
  groupedActionLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    gap: 10,
    marginRight: 8,
  },
  groupedActionText: {
    fontSize: 14.5,
    fontWeight: "500",
    color: "#0F172A",
  },
  stagedSubText: {
    fontSize: 12,
    color: "#059669",
    marginTop: 1,
    fontWeight: "500",
  },
  insetRow: {
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 6,
  },
  insetFieldLabel: {
    fontSize: 12.5,
    fontWeight: "500",
    color: "#64748B",
    marginBottom: 2,
  },
  insetInputLine: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 42,
  },
  insetTextInput: {
    flex: 1,
    fontSize: 16,
    color: "#0F172A",
    paddingVertical: 8,
    paddingRight: 8,
    includeFontPadding: false,
  },
  rememberInsetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  rememberTitle: {
    fontSize: 14.5,
    fontWeight: "500",
    color: "#0F172A",
    letterSpacing: -0.2,
    flex: 1,
    marginRight: 12,
  },
  verifiedAccountRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
    backgroundColor: "#F0FDF4",
  },
  verifiedCheckCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#DCFCE7",
    alignItems: "center",
    justifyContent: "center",
  },
  verifiedInfoCol: {
    flex: 1,
  },
  verifiedUsername: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.en.semibold,
    color: "#0F172A",
  },
  verifiedCaption: {
    fontSize: 12,
    color: "#059669",
    fontWeight: "500",
  },
  inlineErrorFooter: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(220, 38, 38, 0.22)",
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  inlineErrorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: "#B91C1C",
    fontWeight: "500",
  },
  ctaShadowWrap: {
    marginTop: 18,
    borderRadius: 16,
    shadowColor: "#1E3A8A",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 4,
  },
  primaryCta: {
    height: 52,
    borderRadius: 16,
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
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  textLinksRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 18,
    gap: 12,
  },
  linkDotSep: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: "#CBD5E1",
  },
  linkBlue: {
    fontSize: 14,
    fontWeight: "600",
    color: "#2563EB",
    letterSpacing: -0.15,
  },
  linkMuted: {
    fontSize: 14,
    fontWeight: "500",
    color: "#64748B",
    letterSpacing: -0.15,
  },
  sheetHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 19,
    fontWeight: "600",
    color: "#0F172A",
    letterSpacing: -0.35,
  },
  sheetSubtitle: {
    fontSize: 13,
    color: "#64748B",
    marginTop: 4,
    lineHeight: 18,
  },
  sheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(15, 23, 42, 0.06)",
    alignItems: "center",
    justifyContent: "center",
  },
  sheetErrorBanner: {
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
  sheetErrorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: "#B91C1C",
    fontWeight: "500",
  },
  sheetGroupedBox: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(15, 23, 42, 0.08)",
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  sheetInsetRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    paddingHorizontal: 16,
  },
  sheetFieldLabel: {
    width: 78,
    fontSize: 14,
    fontWeight: "500",
    color: "#334155",
  },
  sheetTextInput: {
    flex: 1,
    fontSize: 15,
    color: "#0F172A",
    paddingVertical: 10,
    paddingRight: 8,
    includeFontPadding: false,
  },
  sheetSubmitShadow: {
    marginTop: 18,
    borderRadius: 16,
    shadowColor: "#1E3A8A",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 4,
  },
  sheetFooterRow: {
    alignItems: "center",
    marginTop: 14,
  },
});
