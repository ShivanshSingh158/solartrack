import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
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
import Svg, { Path, Circle, Defs, LinearGradient as SvgGrad, Stop } from "react-native-svg";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from "lucide-react-native";
import { solarClient, UserProfile } from "../api/solarClient";
import { SavedQuickProfile, secureVault, triggerHaptic } from "../api/secureVault";
import { openInAppBrowser } from "../services/solarShareService";
import { APPLE_OFFWHITE_LOGIN_PALETTE, TABULAR_NUMS } from "../theme/solarTheme";
import { useAppLanguage } from "../context/LanguageContext";
import { AtmosphericBackground } from "../components/AtmosphericBackground";
import { AppleSwitch, configureNextEase, FadeSlideIn, SpringPressable } from "../components/AppleMotion";
import { LanguageSwitchPill } from "../components/LanguageSwitchPill";
import { RollingNumber } from "../components/RollingNumber";

interface LoginScreenProps {
  onLoginSuccess: (user: UserProfile) => void;
}

const SolarBrandEmblem: React.FC = React.memo(() => (
  <View style={styles.emblemOuter}>
    <LinearGradient
      colors={["#FFFBEB", "#F6F6F3", "#ECFDF5"]}
      start={{ x: 0.2, y: 0 }}
      end={{ x: 0.8, y: 1 }}
      style={styles.emblemFill}
    >
      <Svg width={40} height={40} viewBox="0 0 36 36" fill="none">
        <Defs>
          <SvgGrad id="sunMark" x1="0.2" y1="0" x2="0.8" y2="1">
            <Stop offset="0%" stopColor="#FBBF24" />
            <Stop offset="100%" stopColor="#D97706" />
          </SvgGrad>
          <SvgGrad id="horizonWing" x1="0" y1="0" x2="1" y2="0.5">
            <Stop offset="0%" stopColor="#022C22" />
            <Stop offset="50%" stopColor="#064E3B" />
            <Stop offset="100%" stopColor="#022C22" />
          </SvgGrad>
        </Defs>
        {/* Three crisp Option-2 capsule rays */}
        <Path
          d="M18 4.4V7.8M9.3 8.1L11.6 10.4M26.7 8.1L24.4 10.4"
          stroke="#E5920A"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        {/* Golden-amber rising sun orb clipped cleanly above horizon */}
        <Circle cx="18" cy="20.2" r="7.4" fill="url(#sunMark)" />
        {/* Crisp emerald highlight lip + dark emerald horizon wing */}
        <Path
          d="M5.4 26.8C12.2 21.8 23.8 21.8 30.6 26.8C24.4 24.4 11.6 24.4 5.4 26.8Z"
          fill="#10B981"
        />
        <Path
          d="M5.4 27.1C12.2 22.8 23.8 22.8 30.6 27.1C24.2 25.1 11.8 25.1 5.4 27.1Z"
          fill="url(#horizonWing)"
        />
      </Svg>
    </LinearGradient>
  </View>
));

function getInitials(name: string): string {
  const parts = String(name || "S").trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return parts[0].slice(0, 2).toUpperCase();
}

function getIstClockState(): { timeLabel: string; minuteOfDay: number } {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const pick = (t: string) => parseInt(parts.find((p) => p.type === t)?.value || "0", 10);
    const h = pick("hour") % 24;
    const m = pick("minute");
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 || 12;
    return {
      timeLabel: `${h12}:${String(m).padStart(2, "0")} ${ampm}`,
      minuteOfDay: h * 60 + m,
    };
  } catch {
    return { timeLabel: "12:00 PM", minuteOfDay: 720 };
  }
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
            style={styles.insetTextInput}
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
          <View style={styles.passInputBox}>
            {!showPassword && password.length > 0 && (
              <Text style={styles.maskedOverlay} numberOfLines={1} pointerEvents="none">
                {"*".repeat(password.length)}
              </Text>
            )}
            <TextInput
              style={[
                styles.insetPassInput,
                { color: showPassword || password.length === 0 ? textPrimary : "transparent" },
              ]}
              placeholder={passwordPh}
              placeholderTextColor="#9CA3AF"
              cursorColor="#059669"
              selectionColor="rgba(5, 150, 105, 0.22)"
              value={password}
              onChangeText={onChangePassword}
              secureTextEntry={false}
              autoComplete="off"
              importantForAutofill="no"
              textContentType="none"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={onSubmit}
            />
          </View>
          <TouchableOpacity onPress={onToggleShowPassword} hitSlop={10}>
            {showPassword ? (
              <EyeOff size={18} color="#6B7280" />
            ) : (
              <Eye size={18} color="#6B7280" />
            )}
          </TouchableOpacity>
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

  // Primary credentials (Manual mode)
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  // Optional 2nd Waaree ID (supported on BOTH 1-Click Quick view and Manual Sign-In)
  const [showSecondId, setShowSecondId] = useState(false);
  const [secondUsername, setSecondUsername] = useState("");
  const [secondPassword, setSecondPassword] = useState("");
  const [showSecondPassword, setShowSecondPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // If primary login passed but ID #2 failed validation, keep verified primary user so retrying ID #2 is instant
  const pendingPrimaryUserRef = useRef<UserProfile | null>(null);
  const [clockState, setClockState] = useState(getIstClockState);

  useEffect(() => {
    secureVault.getQuickSignIn().then((res) => {
      if (res?.profile) {
        setSavedQuick(res.profile);
      }
      setCheckingSaved(false);
    });
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      setClockState(getIstClockState());
    }, 30000);
    return () => clearInterval(id);
  }, []);

  const sunMeta = useMemo(() => {
    const min = clockState.minuteOfDay;
    const sunrise = 365;
    const sunset = 1100;
    const progress = Math.max(0, Math.min(1, (min - sunrise) / (sunset - sunrise)));
    const isNight = min < sunrise || min >= sunset;
    const phaseLabel =
      min < sunrise || min >= sunset
        ? lc.sunNight
        : min < 600
        ? lc.sunMorning
        : min < 840
        ? lc.sunPeak
        : min < 1000
        ? lc.sunAfternoon
        : lc.sunEvening;

    // Quadratic bezier point along M 8 22 Q 44 2 80 22
    const t = isNight ? 0.08 : progress;
    const sx = (1 - t) * (1 - t) * 8 + 2 * (1 - t) * t * 44 + t * t * 80;
    const sy = (1 - t) * (1 - t) * 22 + 2 * (1 - t) * t * 2 + t * t * 22;

    return { timeLabel: clockState.timeLabel, phaseLabel, isNight, sx, sy };
  }, [clockState, lc]);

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
      // Reuse just-verified primary session if retrying ID #2 password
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

  const handleForgotPasswordInfo = useCallback(() => {
    Alert.alert(lc.forgotTitle, lc.forgotMsg, [
      { text: lc.close, style: "cancel" },
      {
        text: lc.openWaaree,
        onPress: () => openInAppBrowser("https://digital.waaree.com"),
      },
    ]);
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
            {
              paddingTop: Math.max(insets.top + 16, 26),
              paddingBottom: Math.max(insets.bottom + 24, 30),
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Clean Top Bar: Brand Cloud Pill on Left + Upgraded EN/हिंदी Pill on Right */}
          <View style={styles.topHeaderBar}>
            <View style={styles.cloudBrandPill}>
              <View style={styles.cloudLiveDot} />
              <Text style={styles.cloudBrandText}>{lc.brandTag}</Text>
            </View>
            <LanguageSwitchPill />
          </View>

          {/* Hero Branding & Solar Arc Summary */}
          <FadeSlideIn delay={0} distance={10} style={styles.heroBlock}>
            <SolarBrandEmblem />
            <Text style={[styles.heroTitle, { color: palette.textPrimary }]}>
              {showQuickView ? lc.welcomeBack : "SolarTrack"}
            </Text>
            <Text style={[styles.heroSub, { color: palette.textMuted }]}>
              {showQuickView ? lc.subtitleQuick : lc.subtitleManual}
            </Text>

            {/* Compact Frosted Daylight Arc Strip */}
            <View style={styles.daylightStrip}>
              <View style={styles.daylightLeft}>
                <View
                  style={[
                    styles.daylightDot,
                    { backgroundColor: sunMeta.isNight ? "#64748B" : "#F59E0B" },
                  ]}
                />
                <Text style={styles.daylightPhase}>{sunMeta.phaseLabel}</Text>
              </View>

              <Svg width={88} height={26} viewBox="0 0 88 26">
                <Path
                  d="M8 22 Q44 2 80 22"
                  stroke="#E2E8F0"
                  strokeWidth={2}
                  strokeLinecap="round"
                  fill="none"
                />
                <Path
                  d="M8 22 Q44 2 80 22"
                  stroke={sunMeta.isNight ? "#94A3B8" : "#10B981"}
                  strokeWidth={2}
                  strokeOpacity={0.7}
                  strokeDasharray="3 3"
                  strokeLinecap="round"
                  fill="none"
                />
                <Circle
                  cx={sunMeta.sx}
                  cy={sunMeta.sy}
                  r={4.2}
                  fill={sunMeta.isNight ? "#64748B" : "#F59E0B"}
                  stroke="#FFFFFF"
                  strokeWidth={1.6}
                />
              </Svg>

              <Text style={[styles.daylightClock, TABULAR_NUMS]}>{sunMeta.timeLabel}</Text>
            </View>
          </FadeSlideIn>

          {error ? (
            <FadeSlideIn delay={0} distance={6} style={styles.errorGlass}>
              <Text style={styles.errorText}>{error}</Text>
            </FadeSlideIn>
          ) : null}

          {checkingSaved ? (
            <ActivityIndicator color={palette.accentColor} style={{ marginTop: 32 }} />
          ) : showQuickView && savedQuick ? (
            <FadeSlideIn delay={60} distance={14}>
              {/* Apple Wallet Style Saved Account Card */}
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

              {/* Inline 2nd Waaree Account Form (toggled right inside Mode A) */}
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

              {/* Primary Obsidian-Emerald Gradient CTA */}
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

              {/* Quick Secondary Bar: + Add 2nd Waaree ID (replacing "Use another ID") + Forget ID */}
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
              {/* Apple Inset Grouped Primary Form */}
              <View style={styles.glassCardOuter}>
                <View style={styles.groupedFormInner}>
                  <View style={styles.insetRow}>
                    <Text style={styles.insetFieldLabel}>{lc.accountLabel}</Text>
                    <TextInput
                      style={styles.insetTextInput}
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
                        cursorColor="#059669"
                        selectionColor="rgba(5, 150, 105, 0.22)"
                        value={password}
                        onChangeText={(val) => {
                          pendingPrimaryUserRef.current = null;
                          setPassword(val);
                        }}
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
                </View>
              </View>

              {/* Optional 2nd Waaree ID Accordion in Manual Sign-In */}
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

              {/* Remember Me Glass Row */}
              <View style={styles.rememberGlassRow}>
                <View style={styles.rememberCopy}>
                  <Text style={[styles.rememberTitle, { color: palette.textPrimary }]}>
                    {lc.rememberTitle}
                  </Text>
                  <Text style={[styles.rememberSub, { color: palette.textMuted }]}>
                    {lc.rememberSub}
                  </Text>
                </View>
                <AppleSwitch
                  value={rememberMe}
                  onValueChange={setRememberMe}
                  activeTrackColor="#059669"
                />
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
                      <Text style={styles.primaryCtaText}>
                        {wantsSecondAccount ? lc.signInBothBtn : lc.signInBtn}
                      </Text>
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
                  <SpringPressable
                    onPress={() => {
                      configureNextEase("spring");
                      pendingPrimaryUserRef.current = null;
                      setUseManualForm(false);
                      setError(null);
                    }}
                  >
                    <Text style={[styles.forgotLink, { color: "#059669" }]}>
                      {lc.backToOneClick} ({savedQuick.displayName})
                    </Text>
                  </SpringPressable>
                ) : null}
              </View>
            </FadeSlideIn>
          )}

          {/* Non-editable Privacy Footer (No server URL inputs) */}
          <View style={styles.trustFooterRow}>
            <ShieldCheck size={14} color="#059669" />
            <Text style={styles.trustFooterText}>{lc.trustFooter}</Text>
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
    justifyContent: "space-between",
    marginBottom: 24,
  },
  cloudBrandPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.90)",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  cloudLiveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#10B981",
  },
  cloudBrandText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
    letterSpacing: -0.1,
  },
  heroBlock: {
    alignItems: "center",
    marginBottom: 22,
  },
  emblemOuter: {
    width: 64,
    height: 64,
    borderRadius: 20,
    overflow: "hidden",
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
    shadowColor: "#D97706",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 5,
    marginBottom: 16,
  },
  emblemFill: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: {
    fontSize: 31,
    fontWeight: "800",
    letterSpacing: -0.9,
    textAlign: "center",
  },
  heroSub: {
    fontSize: 14.5,
    marginTop: 6,
    lineHeight: 20,
    textAlign: "center",
    maxWidth: 310,
    letterSpacing: -0.2,
  },
  daylightStrip: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.88)",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 1,
  },
  daylightLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  daylightDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  daylightPhase: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
  },
  daylightClock: {
    flex: 1,
    textAlign: "right",
    fontSize: 12,
    fontWeight: "700",
    color: "#0F172A",
  },
  errorGlass: {
    backgroundColor: "rgba(254, 242, 242, 0.96)",
    borderColor: "rgba(220, 38, 38, 0.24)",
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 15,
    paddingVertical: 11,
    marginBottom: 14,
  },
  errorText: {
    color: "#B91C1C",
    fontSize: 13.5,
    fontWeight: "600",
    textAlign: "center",
    lineHeight: 19,
  },
  glassCardOuter: {
    borderRadius: 22,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.07)",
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
    minHeight: 54,
    paddingHorizontal: 16,
  },
  insetFieldLabel: {
    width: 86,
    fontSize: 14,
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
    paddingVertical: 13,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.90)",
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.06)",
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
    marginTop: 16,
    borderRadius: 18,
    shadowColor: "#064E3B",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.20,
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
    flexWrap: "wrap",
    gap: 18,
    marginTop: 18,
  },
  forgotLink: {
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  trustFooterRow: {
    marginTop: "auto",
    paddingTop: 26,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  trustFooterText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#64748B",
    textAlign: "center",
  },
});
