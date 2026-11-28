import React, { useState, useEffect, useCallback, useMemo, useRef, startTransition } from "react";
import { Animated, BackHandler, Easing, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar as ExpoStatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import * as SystemUI from "expo-system-ui";
import { Sun, TrendingUp, Activity, IndianRupee, Settings } from "lucide-react-native";
import "./src/services/backgroundSolarTask";
import { registerDeferredOtaSync } from "./src/services/otaUpdateService";
import {
  ensureSolarNotificationChannels,
  subscribeNotificationTapDeepLink,
  syncPushDeviceWithServer,
} from "./src/services/solarNotifications";
import { registerSolarBackgroundTask } from "./src/services/backgroundSolarTask";
import { solarClient, UserProfile } from "./src/api/solarClient";
import { LanguageProvider, useAppLanguage } from "./src/context/LanguageContext";
import { SolarAppProvider, useSolarApp } from "./src/context/SolarAppContext";
import { TabActiveContext } from "./src/context/TabActiveContext";
import { LoginScreen } from "./src/screens/LoginScreen";
import { CockpitScreen } from "./src/screens/CockpitScreen";
import { HistoryScreen } from "./src/screens/HistoryScreen";
import { DiagnosticsScreen } from "./src/screens/DiagnosticsScreen";
import { SavingsScreen } from "./src/screens/SavingsScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { AtmosphericBackground } from "./src/components/AtmosphericBackground";
import { enableAndroidLayoutAnimations } from "./src/components/AppleMotion";
import { ContextSwitcherModal } from "./src/components/ContextSwitcherModal";
import { LinkAccountModal } from "./src/components/LinkAccountModal";
import { FloatingPillTabBar, TabId, TabItemDef } from "./src/components/FloatingPillTabBar";
import { triggerHaptic } from "./src/api/secureVault";
import { getAtmospherePalette } from "./src/theme/solarTheme";

SplashScreen.preventAutoHideAsync().catch(() => {});
SystemUI.setBackgroundColorAsync("#F6F6F3").catch(() => {});
enableAndroidLayoutAnimations();

const TAB_ICONS: Array<{ id: TabId; Icon: TabItemDef["Icon"] }> = [
  { id: "cockpit", Icon: Sun },
  { id: "history", Icon: TrendingUp },
  { id: "diagnostics", Icon: Activity },
  { id: "savings", Icon: IndianRupee },
  { id: "settings", Icon: Settings },
];

const STAGGERED_BG_TABS: TabId[] = ["history", "savings", "diagnostics", "settings"];

const TabSceneContainer: React.FC<{
  active: boolean;
  mounted: boolean;
  children: React.ReactNode;
}> = React.memo(({ active, mounted, children }) => {
  const fadeAnim = useRef(new Animated.Value(active ? 1 : 0.25)).current;
  const liftAnim = useRef(new Animated.Value(0)).current;
  const prevActiveRef = useRef<boolean>(active);

  useEffect(() => {
    if (active && !prevActiveRef.current) {
      fadeAnim.setValue(0.25);
      liftAnim.setValue(6);
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 145,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.spring(liftAnim, {
          toValue: 0,
          stiffness: 400,
          damping: 32,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (!active && prevActiveRef.current) {
      fadeAnim.setValue(0.25);
    }
    prevActiveRef.current = active;
  }, [active, fadeAnim, liftAnim]);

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
        importantForAccessibility={active ? "auto" : "no-hide-descendants"}
      >
        <Animated.View
          collapsable={false}
          style={{
            flex: 1,
            opacity: fadeAnim,
            transform: [{ translateY: liftAnim }],
          }}
        >
          {children}
        </Animated.View>
      </View>
    </TabActiveContext.Provider>
  );
});

const MainShell: React.FC = React.memo(() => {
  const { user, activeContext, setActiveContext, updateUserProfile, atmosphereMode, dispatchBackPress } =
    useSolarApp();
  const { lang, copy } = useAppLanguage();
  const [activeTab, setActiveTab] = useState<TabId>("cockpit");
  const [mountedTabs, setMountedTabs] = useState<Record<TabId, boolean>>({
    cockpit: true,
    history: false,
    diagnostics: false,
    savings: false,
    settings: false,
  });
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);

  // Stagger-mount remaining tabs sequentially inside low-priority transitions so boot
  // stays fluid and subsequent tab switches hit zero-mount overhead.
  useEffect(() => {
    let cancelled = false;
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      STAGGERED_BG_TABS.forEach((tabId, index) => {
        const t = setTimeout(() => {
          if (cancelled) return;
          startTransition(() => {
            setMountedTabs((prev) => (prev[tabId] ? prev : { ...prev, [tabId]: true }));
          });
        }, 420 + 220 * index);
        timers.push(t);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      timers.forEach(clearTimeout);
    };
  }, []);

  const tabs = useMemo<TabItemDef[]>(
    () => TAB_ICONS.map((t) => ({ id: t.id, label: copy.tabs[t.id], Icon: t.Icon })),
    [copy]
  );

  const handleSelectTab = useCallback((tab: TabId) => {
    setMountedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
    setActiveTab(tab);
  }, []);

  useEffect(() => {
    syncPushDeviceWithServer({
      lang,
      context: activeContext,
    }).catch(() => {});
  }, [lang, activeContext, user.profileId]);

  useEffect(() => {
    return subscribeNotificationTapDeepLink((targetTab) => {
      handleSelectTab(targetTab);
    });
  }, [handleSelectTab]);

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

  const handleOpenSwitcher = useCallback(() => setSwitcherOpen(true), []);
  const handleCloseSwitcher = useCallback(() => setSwitcherOpen(false), []);
  const handleOpenLink = useCallback(() => setLinkOpen(true), []);
  const handleCloseLink = useCallback(() => setLinkOpen(false), []);

  // Memoized scene elements keep TabSceneContainer's React.memo valid on untouched tabs
  const cockpitScene = useMemo(
    () => (
      <CockpitScreen
        onNavigateHistory={handleNavigateHistory}
        onOpenContextSwitcher={handleOpenSwitcher}
        onOpenLinkAccount={handleOpenLink}
      />
    ),
    [handleNavigateHistory, handleOpenSwitcher, handleOpenLink]
  );
  const historyScene = useMemo(() => <HistoryScreen />, []);
  const diagnosticsScene = useMemo(() => <DiagnosticsScreen />, []);
  const savingsScene = useMemo(() => <SavingsScreen />, []);
  const settingsScene = useMemo(
    () => <SettingsScreen onOpenLinkAccount={handleOpenLink} />,
    [handleOpenLink]
  );

  const palette = getAtmospherePalette(atmosphereMode);

  return (
    <View style={[styles.root, { backgroundColor: palette.canvasGradient[0] }]}>
      <ExpoStatusBar style="dark" />
      <AtmosphericBackground mode={atmosphereMode}>
        <View style={styles.screenArea}>
          <TabSceneContainer active={activeTab === "cockpit"} mounted={mountedTabs.cockpit}>
            {cockpitScene}
          </TabSceneContainer>

          <TabSceneContainer active={activeTab === "history"} mounted={mountedTabs.history}>
            {historyScene}
          </TabSceneContainer>

          <TabSceneContainer active={activeTab === "diagnostics"} mounted={mountedTabs.diagnostics}>
            {diagnosticsScene}
          </TabSceneContainer>

          <TabSceneContainer active={activeTab === "savings"} mounted={mountedTabs.savings}>
            {savingsScene}
          </TabSceneContainer>

          <TabSceneContainer active={activeTab === "settings"} mounted={mountedTabs.settings}>
            {settingsScene}
          </TabSceneContainer>
        </View>
      </AtmosphericBackground>

      <FloatingPillTabBar
        activeTab={activeTab}
        onSelect={handleSelectTab}
        tabs={tabs}
        isDark={palette.isDark}
      />

      <ContextSwitcherModal
        visible={switcherOpen}
        plants={user.plants || []}
        activeContext={activeContext}
        onSelect={setActiveContext}
        onAddAccount={handleOpenLink}
        onClose={handleCloseSwitcher}
      />

      <LinkAccountModal
        visible={linkOpen}
        onClose={handleCloseLink}
        onLinked={updateUserProfile}
      />
    </View>
  );
});

export default function App() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);

  useEffect(() => {
    const cleanupOta = registerDeferredOtaSync();
    ensureSolarNotificationChannels().catch(() => {});
    registerSolarBackgroundTask().catch(() => {});

    (async () => {
      await solarClient.init();
      const savedUser = await solarClient.getSavedUser();
      if (savedUser && solarClient.getToken()) {
        await solarClient.preloadSwrCache();
        setUser(savedUser);
        setLoading(false);
        SplashScreen.hideAsync().catch(() => {});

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
      SplashScreen.hideAsync().catch(() => {});
    })();

    return cleanupOta;
  }, []);

  const handleLoginSuccess = useCallback((loggedInUser: UserProfile) => {
    setUser(loggedInUser);
  }, []);

  const handleLogoutComplete = useCallback(async (forgetDevice: boolean) => {
    await solarClient.logout(forgetDevice);
    setUser(null);
  }, []);

  if (loading) {
    return (
      <SafeAreaProvider>
        <View style={[styles.bootScreen, { backgroundColor: "#F6F6F3" }]} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <LanguageProvider>
        {!user ? (
          <View style={[styles.root, { backgroundColor: "#F6F6F3" }]}>
            <ExpoStatusBar style="dark" />
            <LoginScreen onLoginSuccess={handleLoginSuccess} />
          </View>
        ) : (
          <SolarAppProvider initialUser={user} onLogoutComplete={handleLogoutComplete}>
            <MainShell />
          </SolarAppProvider>
        )}
      </LanguageProvider>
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
    display: "flex",
    zIndex: 2,
  },
  tabScreenInactive: {
    display: "none",
    zIndex: 0,
  },
});
