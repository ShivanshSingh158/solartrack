import React, { Suspense, lazy, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Alert, Animated, BackHandler, Easing, Pressable, StyleSheet, Text as RNText, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar as ExpoStatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import * as SystemUI from "expo-system-ui";
import * as Updates from "expo-updates";
import { useFonts } from "expo-font";
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from "@expo-google-fonts/plus-jakarta-sans";
import {
  NotoSansDevanagari_400Regular,
  NotoSansDevanagari_500Medium,
  NotoSansDevanagari_600SemiBold,
  NotoSansDevanagari_700Bold,
} from "@expo-google-fonts/noto-sans-devanagari";
import { Sun, TrendingUp, Activity, IndianRupee, Settings } from "lucide-react-native";
import "./src/services/backgroundSolarTask";
import {
  registerDeferredOtaSync,
  subscribePendingOtaUpdate,
} from "./src/services/otaUpdateService";
import {
  ensureSolarNotificationChannels,
  subscribeNotificationAutoCleanup,
  subscribeNotificationTapDeepLink,
  syncPushDeviceWithServer,
} from "./src/services/solarNotifications";
import { registerSolarBackgroundTask } from "./src/services/backgroundSolarTask";
import { solarClient, UserProfile } from "./src/api/solarClient";
import { LanguageProvider, useAppLanguage } from "./src/context/LanguageContext";
import { SolarAppProvider, useSolarActions, useSolarMeta } from "./src/context/SolarAppContext";
import { TabActiveContext, emitTabScrollToTop } from "./src/context/TabActiveContext";
import { CockpitScreen } from "./src/screens/CockpitScreen";
import { LoginScreen } from "./src/screens/LoginScreen";
import { enableAndroidLayoutAnimations } from "./src/components/AppleMotion";
import { FloatingPillTabBar, TabId, TabItemDef } from "./src/components/FloatingPillTabBar";
import { SolarToastHudHost } from "./src/components/SolarToastHud";
import { triggerHaptic } from "./src/api/secureVault";
import { FIXED_LIGHT_TAB_PALETTE } from "./src/theme/solarTheme";
import type { PendingSettingsAction } from "./src/screens/SettingsScreen";

const HistoryScreen = lazy(() =>
  import("./src/screens/HistoryScreen").then((m) => ({ default: m.HistoryScreen }))
);
const DiagnosticsScreen = lazy(() =>
  import("./src/screens/DiagnosticsScreen").then((m) => ({ default: m.DiagnosticsScreen }))
);
const SavingsScreen = lazy(() =>
  import("./src/screens/SavingsScreen").then((m) => ({ default: m.SavingsScreen }))
);
const SettingsScreen = lazy(() =>
  import("./src/screens/SettingsScreen").then((m) => ({ default: m.SettingsScreen }))
);
const ContextSwitcherModal = lazy(() =>
  import("./src/components/ContextSwitcherModal").then((m) => ({ default: m.ContextSwitcherModal }))
);
const LinkAccountModal = lazy(() =>
  import("./src/components/LinkAccountModal").then((m) => ({ default: m.LinkAccountModal }))
);

function warmLazyTabChunks(): void {
  void import("./src/screens/HistoryScreen");
  void import("./src/screens/DiagnosticsScreen");
  void import("./src/screens/SavingsScreen");
  void import("./src/screens/SettingsScreen");
}

SplashScreen.preventAutoHideAsync().catch(() => {});
SystemUI.setBackgroundColorAsync("#F4F6FA").catch(() => {});
enableAndroidLayoutAnimations();

const TAB_ICONS: Array<{ id: TabId; Icon: TabItemDef["Icon"] }> = [
  { id: "cockpit", Icon: Sun },
  { id: "history", Icon: TrendingUp },
  { id: "diagnostics", Icon: Activity },
  { id: "savings", Icon: IndianRupee },
  { id: "settings", Icon: Settings },
];

const TabSceneContainer: React.FC<{
  active: boolean;
  mounted: boolean;
  children: React.ReactNode;
}> = React.memo(({ active, mounted, children }) => {
  if (!mounted && !active) return null;

  return (
    <TabActiveContext.Provider value={active}>
      <View
        collapsable={false}
        style={[
          styles.tabScreen,
          active ? styles.tabScreenActive : styles.tabScreenInactive,
        ]}
        pointerEvents={active ? "auto" : "none"}
        accessibilityElementsHidden={!active}
        importantForAccessibility={active ? "auto" : "no-hide-descendants"}
      >
        {children}
      </View>
    </TabActiveContext.Provider>
  );
});

const MainShell: React.FC = React.memo(() => {
  const { user, activeContext } = useSolarMeta();
  const { setActiveContext, updateUserProfile, dispatchBackPress } = useSolarActions();
  const { lang, copy } = useAppLanguage();
  const [activeTab, setActiveTab] = useState<TabId>("cockpit");
  const activeTabRef = useRef<TabId>(activeTab);
  activeTabRef.current = activeTab;
  const [mountedTabs, setMountedTabs] = useState<Record<TabId, boolean>>({
    cockpit: true,
    history: false,
    diagnostics: false,
    savings: false,
    settings: false,
  });
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [hasOpenedSwitcher, setHasOpenedSwitcher] = useState(false);
  const [hasOpenedLink, setHasOpenedLink] = useState(false);
  const [cockpitHeaderLight, setCockpitHeaderLight] = useState(true);
  const [pendingSettingsAction, setPendingSettingsAction] =
    useState<PendingSettingsAction | null>(null);

  // Pre-warm lazy tab JS bundles shortly after initial render without mounting offscreen trees early.
  useEffect(() => {
    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      timerId = setTimeout(() => {
        if (!cancelled) warmLazyTabChunks();
      }, 500);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (timerId) clearTimeout(timerId);
    };
  }, []);

  const tabs = useMemo<TabItemDef[]>(
    () => TAB_ICONS.map((t) => ({ id: t.id, label: copy.tabs[t.id], Icon: t.Icon })),
    [copy]
  );

  const handleSelectTab = useCallback((nextTab: TabId) => {
    if (nextTab === activeTabRef.current) return;
    setMountedTabs((prev) => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));
    setActiveTab(nextTab);
  }, []);

  useEffect(() => {
    syncPushDeviceWithServer({
      lang,
      context: activeContext,
    }).catch(() => {});
  }, [lang, activeContext, user.profileId]);

  useEffect(() => {
    const unsubTap = subscribeNotificationTapDeepLink((targetTab, data) => {
      if (data?.stationId && typeof data.stationId === "string" && data.stationId !== "test") {
        setActiveContext(data.stationId);
      }
      handleSelectTab(targetTab);
    });
    const unsubCleanup = subscribeNotificationAutoCleanup();
    return () => {
      unsubTap();
      unsubCleanup();
    };
  }, [handleSelectTab, setActiveContext]);

  // Native Android hardware back button/gesture support:
  // 1) close open bottom sheets -> 2) clear screen sub-states -> 3) return to Cockpit -> 4) exit app
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (linkOpen) {
        setLinkOpen(false);
        return true;
      }
      if (switcherOpen) {
        setSwitcherOpen(false);
        return true;
      }
      if (dispatchBackPress()) {
        return true;
      }
      if (activeTab !== "cockpit") {
        triggerHaptic("light");
        handleSelectTab("cockpit");
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [linkOpen, switcherOpen, activeTab, dispatchBackPress, handleSelectTab]);

  const handleNavigateHistory = useCallback(() => {
    handleSelectTab("history");
  }, [handleSelectTab]);

  const handleNavigateDiagnostics = useCallback(() => {
    handleSelectTab("diagnostics");
  }, [handleSelectTab]);

  const handleNavigateSavings = useCallback(() => {
    handleSelectTab("savings");
  }, [handleSelectTab]);

  const handleOpenSwitcher = useCallback(() => {
    setHasOpenedSwitcher(true);
    setSwitcherOpen(true);
  }, []);
  const handleCloseSwitcher = useCallback(() => setSwitcherOpen(false), []);
  const handleOpenLink = useCallback(() => {
    setHasOpenedLink(true);
    setLinkOpen(true);
  }, []);
  const handleCloseLink = useCallback(() => setLinkOpen(false), []);

  // Memoized scene elements keep TabSceneContainer's React.memo valid on untouched tabs
  const cockpitScene = useMemo(
    () => (
      <CockpitScreen
        onNavigateHistory={handleNavigateHistory}
        onNavigateDiagnostics={handleNavigateDiagnostics}
        onNavigateSavings={handleNavigateSavings}
        onOpenContextSwitcher={handleOpenSwitcher}
        onOpenLinkAccount={handleOpenLink}
        onHeaderLightChange={setCockpitHeaderLight}
      />
    ),
    [
      handleNavigateHistory,
      handleNavigateDiagnostics,
      handleNavigateSavings,
      handleOpenSwitcher,
      handleOpenLink,
    ]
  );
  const historyScene = useMemo(
    () => (
      <Suspense fallback={null}>
        <HistoryScreen onOpenContextSwitcher={handleOpenSwitcher} />
      </Suspense>
    ),
    [handleOpenSwitcher]
  );
  const handleOpenSettingsForStation = useCallback(
    (sid?: string) => {
      setPendingSettingsAction({
        stationId: sid,
        sheet: "capital",
        seq: Date.now(),
      });
      handleSelectTab("settings");
    },
    [handleSelectTab]
  );

  const handleConsumePendingSettingsAction = useCallback(() => {
    setPendingSettingsAction(null);
  }, []);

  const diagnosticsScene = useMemo(
    () => (
      <Suspense fallback={null}>
        <DiagnosticsScreen onOpenContextSwitcher={handleOpenSwitcher} />
      </Suspense>
    ),
    [handleOpenSwitcher]
  );
  const savingsScene = useMemo(
    () => (
      <Suspense fallback={null}>
        <SavingsScreen
          onOpenContextSwitcher={handleOpenSwitcher}
          onOpenSettingsForStation={handleOpenSettingsForStation}
        />
      </Suspense>
    ),
    [handleOpenSwitcher, handleOpenSettingsForStation]
  );
  const settingsScene = useMemo(
    () => (
      <Suspense fallback={null}>
        <SettingsScreen
          onOpenContextSwitcher={handleOpenSwitcher}
          onOpenLinkAccount={handleOpenLink}
          pendingAction={pendingSettingsAction}
          onConsumePendingAction={handleConsumePendingSettingsAction}
        />
      </Suspense>
    ),
    [
      handleOpenSwitcher,
      handleOpenLink,
      pendingSettingsAction,
      handleConsumePendingSettingsAction,
    ]
  );

  const palette = FIXED_LIGHT_TAB_PALETTE;

  useEffect(() => {
    SystemUI.setBackgroundColorAsync("#F4F6FA").catch(() => {});
  }, []);

  useEffect(() => {
    let promptShown = false;
    return subscribePendingOtaUpdate(() => {
      if (promptShown) return;
      promptShown = true;
      const isHi = lang === "hi";
      Alert.alert(
        isHi ? "नया अपडेट तैयार है" : "Update Downloaded",
        isHi
          ? "SolarTrack का नया वर्जन डाउनलोड हो गया है। अभी लागू करने के लिए रीस्टार्ट करें?"
          : "A new update was downloaded in the background. Restart SolarTrack to apply it?",
        [
          { text: isHi ? "बाद में" : "Later", style: "cancel" },
          {
            text: isHi ? "रीस्टार्ट करें" : "Restart Now",
            onPress: () => {
              Updates.reloadAsync().catch(() => {});
            },
          },
        ]
      );
    });
  }, [lang]);

  return (
    <View style={[styles.root, { backgroundColor: "#F4F6FA" }]}>
      <ExpoStatusBar
        style={activeTab === "cockpit" ? (cockpitHeaderLight ? "dark" : "light") : "dark"}
      />
      <View style={styles.screenArea}>
        <TabSceneContainer
          active={activeTab === "cockpit"}
          mounted={mountedTabs.cockpit}
        >
          {cockpitScene}
        </TabSceneContainer>

        <TabSceneContainer
          active={activeTab === "history"}
          mounted={mountedTabs.history}
        >
          {historyScene}
        </TabSceneContainer>

        <TabSceneContainer
          active={activeTab === "diagnostics"}
          mounted={mountedTabs.diagnostics}
        >
          {diagnosticsScene}
        </TabSceneContainer>

        <TabSceneContainer
          active={activeTab === "savings"}
          mounted={mountedTabs.savings}
        >
          {savingsScene}
        </TabSceneContainer>

        <TabSceneContainer
          active={activeTab === "settings"}
          mounted={mountedTabs.settings}
        >
          {settingsScene}
        </TabSceneContainer>
      </View>

      <FloatingPillTabBar
        activeTab={activeTab}
        onSelect={handleSelectTab}
        onReselect={emitTabScrollToTop}
        tabs={tabs}
        isDark={false}
      />

      <SolarToastHudHost />

      {hasOpenedSwitcher ? (
        <Suspense fallback={null}>
          <ContextSwitcherModal
            visible={switcherOpen}
            plants={user.plants || []}
            activeContext={activeContext}
            isDark={false}
            palette={palette}
            onSelect={setActiveContext}
            onAddAccount={handleOpenLink}
            onClose={handleCloseSwitcher}
          />
        </Suspense>
      ) : null}

      {hasOpenedLink ? (
        <Suspense fallback={null}>
          <LinkAccountModal
            visible={linkOpen}
            isDark={false}
            palette={palette}
            onClose={handleCloseLink}
            onLinked={updateUserProfile}
          />
        </Suspense>
      ) : null}
    </View>
  );
});

interface ErrorBoundaryState {
  hasError: boolean;
  errorMsg: string;
}

class SolarErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, errorMsg: "" };

  static getDerivedStateFromError(err: Error): ErrorBoundaryState {
    return { hasError: true, errorMsg: err?.message || "Unexpected render error" };
  }

  handleReload = async () => {
    try {
      if (Updates.isEnabled) {
        await Updates.reloadAsync();
        return;
      }
    } catch {}
    this.setState({ hasError: false, errorMsg: "" });
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <View style={styles.errorContainer}>
        <RNText style={styles.errorTitle}>SolarTrack</RNText>
        <RNText style={styles.errorSub}>
          Something hit an unexpected snag. Tap below to reload safely without losing your saved login.
        </RNText>
        {this.state.errorMsg ? (
          <RNText style={styles.errorDetail} numberOfLines={3}>
            {this.state.errorMsg}
          </RNText>
        ) : null}
        <Pressable onPress={this.handleReload} style={styles.errorBtn}>
          <RNText style={styles.errorBtnText}>Reload SolarTrack</RNText>
        </Pressable>
      </View>
    );
  }
}

const AuthTransitionStage: React.FC<{
  routeKey: "auth" | "app";
  children: React.ReactNode;
}> = React.memo(({ routeKey, children }) => {
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const prevKeyRef = useRef(routeKey);

  useEffect(() => {
    if (prevKeyRef.current !== routeKey) {
      prevKeyRef.current = routeKey;
      fadeAnim.setValue(0.2);
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
  }, [routeKey, fadeAnim]);

  return <Animated.View style={[styles.root, { opacity: fadeAnim }]}>{children}</Animated.View>;
});

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    NotoSansDevanagari_400Regular,
    NotoSansDevanagari_500Medium,
    NotoSansDevanagari_600SemiBold,
    NotoSansDevanagari_700Bold,
  });
  const [fontTimedOut, setFontTimedOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const bootFade = useRef(new Animated.Value(0)).current;

  const fontsReady = fontsLoaded || Boolean(fontError) || fontTimedOut;

  useEffect(() => {
    const t = setTimeout(() => setFontTimedOut(true), 1000);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!loading && fontsReady) {
      SplashScreen.hideAsync().catch(() => {});
      Animated.timing(bootFade, {
        toValue: 1,
        duration: 150,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start();
    }
  }, [loading, fontsReady, bootFade]);

  useEffect(() => {
    const cleanupOta = registerDeferredOtaSync();
    const unsubSessionExpired = solarClient.subscribeSessionExpired(() => {
      void solarClient.logout(false).finally(() => {
        setUser(null);
      });
    });
    const taskTimer = setTimeout(() => {
      ensureSolarNotificationChannels().catch(() => {});
      registerSolarBackgroundTask().catch(() => {});
    }, 350);

    (async () => {
      const [token, savedUser] = await Promise.all([
        solarClient.init(),
        solarClient.getSavedUser(),
        solarClient.preloadSwrCache(),
      ]);
      if (savedUser && (token || solarClient.getToken())) {
        setUser(savedUser);
        setLoading(false);

        // Non-blocking background verification & auto-heal (never blanks screen when offline/slow)
        const status = await solarClient.getStatus();
        if (status.authenticated) {
          if (status.user) setUser(status.user);
        } else if (!status.networkError) {
          const restored = await solarClient.trySilentQuickReauth();
          if (restored) {
            setUser(restored);
          } else {
            await solarClient.logout(false);
            setUser(null);
          }
        }
        return;
      }
      setLoading(false);
    })();

    return () => {
      clearTimeout(taskTimer);
      unsubSessionExpired();
      cleanupOta();
    };
  }, []);

  const handleLoginSuccess = useCallback((loggedInUser: UserProfile) => {
    setUser(loggedInUser);
  }, []);

  const handleLogoutComplete = useCallback(async (forgetDevice: boolean) => {
    await solarClient.logout(forgetDevice);
    setUser(null);
  }, []);

  if (loading || !fontsReady) {
    return (
      <SafeAreaProvider>
        <View style={[styles.bootScreen, { backgroundColor: "#F4F6FA" }]} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SolarErrorBoundary>
        <LanguageProvider>
          <Animated.View style={[styles.root, { opacity: bootFade }]}>
            <AuthTransitionStage routeKey={user ? "app" : "auth"}>
              {!user ? (
                <View style={[styles.root, { backgroundColor: "#F4F6FA" }]}>
                  <ExpoStatusBar style="dark" />
                  <LoginScreen onLoginSuccess={handleLoginSuccess} />
                </View>
              ) : (
                <SolarAppProvider initialUser={user} onLogoutComplete={handleLogoutComplete}>
                  <MainShell />
                </SolarAppProvider>
              )}
            </AuthTransitionStage>
          </Animated.View>
        </LanguageProvider>
      </SolarErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  bootScreen: {
    flex: 1,
  },
  errorContainer: {
    flex: 1,
    backgroundColor: "#FAF9F4",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  errorTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0F172A",
    marginBottom: 8,
  },
  errorSub: {
    fontSize: 14,
    color: "#475569",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 12,
  },
  errorDetail: {
    fontSize: 12,
    color: "#DC2626",
    textAlign: "center",
    marginBottom: 18,
  },
  errorBtn: {
    backgroundColor: "#0F172A",
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  errorBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  screenArea: {
    flex: 1,
    position: "relative",
    overflow: "hidden",
  },
  tabScreen: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  tabScreenActive: {
    opacity: 1,
    zIndex: 2,
  },
  tabScreenInactive: {
    opacity: 0,
    zIndex: 0,
  },
});
