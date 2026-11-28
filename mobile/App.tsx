import React, { useState, useEffect, useCallback, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar as ExpoStatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import * as SystemUI from "expo-system-ui";
import { Sun, TrendingUp, Activity, IndianRupee, Settings } from "lucide-react-native";
import "./src/services/backgroundSolarTask";
import { registerDeferredOtaSync } from "./src/services/otaUpdateService";
import { ensureSolarNotificationChannels } from "./src/services/solarNotifications";
import { registerSolarBackgroundTask } from "./src/services/backgroundSolarTask";
import { solarClient, UserProfile } from "./src/api/solarClient";
import { LanguageProvider, useAppLanguage } from "./src/context/LanguageContext";
import { SolarAppProvider, useSolarApp } from "./src/context/SolarAppContext";
import { LoginScreen } from "./src/screens/LoginScreen";
import { CockpitScreen } from "./src/screens/CockpitScreen";
import { HistoryScreen } from "./src/screens/HistoryScreen";
import { DiagnosticsScreen } from "./src/screens/DiagnosticsScreen";
import { SavingsScreen } from "./src/screens/SavingsScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { ContextSwitcherModal } from "./src/components/ContextSwitcherModal";
import { LinkAccountModal } from "./src/components/LinkAccountModal";
import { FloatingPillTabBar, TabId, TabItemDef } from "./src/components/FloatingPillTabBar";
import { getAtmospherePalette } from "./src/theme/solarTheme";

SplashScreen.preventAutoHideAsync().catch(() => {});
SystemUI.setBackgroundColorAsync("#F6F6F3").catch(() => {});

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
    <View
      collapsable={false}
      style={[
        styles.tabScreen,
        active ? styles.tabScreenActive : styles.tabScreenInactive,
      ]}
      pointerEvents={active ? "auto" : "none"}
    >
      {children}
    </View>
  );
});

const MainShell: React.FC = React.memo(() => {
  const { user, activeContext, setActiveContext, updateUserProfile, atmosphereMode } = useSolarApp();
  const { copy } = useAppLanguage();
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

  // Stagger-mount remaining tab scenes right after Frame #1 so subsequent tab switches are 0ms instant
  useEffect(() => {
    const timer = setTimeout(() => {
      setMountedTabs({
        cockpit: true,
        history: true,
        diagnostics: true,
        savings: true,
        settings: true,
      });
    }, 90);
    return () => clearTimeout(timer);
  }, []);

  const tabs = useMemo<TabItemDef[]>(
    () => TAB_ICONS.map((t) => ({ id: t.id, label: copy.tabs[t.id], Icon: t.Icon })),
    [copy]
  );

  const handleSelectTab = useCallback((tab: TabId) => {
    setMountedTabs((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
    setActiveTab(tab);
  }, []);

  const handleNavigateHistory = useCallback(() => {
    handleSelectTab("history");
  }, [handleSelectTab]);

  const handleOpenSwitcher = useCallback(() => setSwitcherOpen(true), []);
  const handleCloseSwitcher = useCallback(() => setSwitcherOpen(false), []);
  const handleOpenLink = useCallback(() => setLinkOpen(true), []);
  const handleCloseLink = useCallback(() => setLinkOpen(false), []);

  const palette = getAtmospherePalette(atmosphereMode);

  return (
    <View style={[styles.root, { backgroundColor: palette.canvasGradient[0] }]}>
      <ExpoStatusBar style="dark" />
      <View style={styles.screenArea}>
        {/* All 5 tab modules stay mounted & static edge-to-edge for instant 0ms switching */}
        <TabSceneContainer active={activeTab === "cockpit"} mounted={mountedTabs.cockpit}>
          <CockpitScreen
            onNavigateHistory={handleNavigateHistory}
            onOpenContextSwitcher={handleOpenSwitcher}
            onOpenLinkAccount={handleOpenLink}
          />
        </TabSceneContainer>

        <TabSceneContainer active={activeTab === "history"} mounted={mountedTabs.history}>
          <HistoryScreen />
        </TabSceneContainer>

        <TabSceneContainer active={activeTab === "diagnostics"} mounted={mountedTabs.diagnostics}>
          <DiagnosticsScreen />
        </TabSceneContainer>

        <TabSceneContainer active={activeTab === "savings"} mounted={mountedTabs.savings}>
          <SavingsScreen />
        </TabSceneContainer>

        <TabSceneContainer active={activeTab === "settings"} mounted={mountedTabs.settings}>
          <SettingsScreen onOpenLinkAccount={handleOpenLink} />
        </TabSceneContainer>
      </View>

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
  },
  tabScreen: {
    ...StyleSheet.absoluteFill,
  },
  tabScreenActive: {
    zIndex: 2,
    opacity: 1,
  },
  tabScreenInactive: {
    zIndex: 0,
    opacity: 0,
  },
});
