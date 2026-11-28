import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from "react";
import { AppState, AppStateStatus } from "react-native";
import {
  solarClient,
  OverviewPayload,
  UserProfile,
} from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { subscribeToNetworkStatus } from "../services/networkMonitor";
import {
  getNotificationsPreference,
  syncSolarAlertSchedules,
} from "../services/solarNotifications";
import {
  AtmosphereMode,
  EffectiveAtmosphereMode,
  normalizeAtmosphereMode,
} from "../theme/solarTheme";

interface SolarAppContextValue {
  user: UserProfile;
  activeContext: string;
  setActiveContext: (ctx: string) => void;
  overview: OverviewPayload | null;
  isSyncing: boolean;
  isOffline: boolean;
  lastSyncedAtMs: number | null;
  dataVersion: number;
  atmosphereMode: EffectiveAtmosphereMode;
  atmosphereOverride: EffectiveAtmosphereMode | null;
  isAtmospherePreview: boolean;
  setAtmosphereOverride: (mode: EffectiveAtmosphereMode | null) => void;
  refreshOverview: (force?: boolean) => Promise<void>;
  invalidateAndSyncAll: (forceSync?: boolean) => Promise<void>;
  updateUserProfile: (nextUser: UserProfile) => void;
  onLogout: (forgetDevice?: boolean) => Promise<void>;
}

const SolarAppContext = createContext<SolarAppContextValue | null>(null);

export function useSolarApp(): SolarAppContextValue {
  const ctx = useContext(SolarAppContext);
  if (!ctx) throw new Error("useSolarApp must be used inside SolarAppProvider");
  return ctx;
}

interface SolarAppProviderProps {
  initialUser: UserProfile;
  onLogoutComplete: (forgetDevice: boolean) => Promise<void>;
  children: React.ReactNode;
}

export const SolarAppProvider: React.FC<SolarAppProviderProps> = ({
  initialUser,
  onLogoutComplete,
  children,
}) => {
  const initialCtx = (() => {
    const count = initialUser.plants?.length || initialUser.plantCount || 1;
    return count > 1 ? "combined" : initialUser.stationId || "combined";
  })();

  const [user, setUser] = useState<UserProfile>(initialUser);
  const [activeContext, setActiveContextState] = useState<string>(initialCtx);
  const [overview, setOverview] = useState<OverviewPayload | null>(() =>
    solarClient.readMemCache<OverviewPayload>(`overview_${initialCtx}`)
  );
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number | null>(() =>
    solarClient.readSwrUpdatedAt(`overview_${initialCtx}`)
  );
  const [dataVersion, setDataVersion] = useState<number>(0);
  const [atmosphereOverride, setAtmosphereOverride] = useState<EffectiveAtmosphereMode | null>(null);

  const lastFetchRef = useRef<number>(0);
  const prefetchedCtxRef = useRef<string>("");
  const isForegroundRef = useRef<boolean>(true);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    solarClient.getSavedContext().then((savedCtx) => {
      if (!mountedRef.current) return;
      const validIds = new Set((initialUser.plants || []).map((p) => p.stationId));
      if (savedCtx === "combined" && (initialUser.plants?.length || 0) > 1) {
        setActiveContextState("combined");
      } else if (validIds.has(savedCtx)) {
        setActiveContextState(savedCtx);
      }
    });
    return () => {
      mountedRef.current = false;
    };
  }, [initialUser]);

  const hydrateFromSwrAndServer = useCallback(
    async (ctx: string, force = false) => {
      if (!mountedRef.current) return;
      // 1. Instant local SWR paint so switching contexts never leaves cards empty
      const cached =
        solarClient.readMemCache<OverviewPayload>(`overview_${ctx}`) ||
        (await solarClient.readSwrCache<OverviewPayload>(`overview_${ctx}`));
      if (cached && mountedRef.current) {
        setOverview((prev) => (prev && prev.context === ctx ? prev : cached));
        const cachedTs = solarClient.readSwrUpdatedAt(`overview_${ctx}`);
        if (cachedTs) {
          setLastSyncedAtMs((prev) => prev ?? cachedTs);
        }
      }

      // 2. Async live fetch in background
      setIsSyncing(true);
      const fresh = await solarClient.getOverview(ctx, force);
      if (!mountedRef.current) return;
      setIsSyncing(false);

      if (fresh) {
        setOverview(fresh);
        setIsOffline(false);
        const now = Date.now();
        setLastSyncedAtMs(now);
        lastFetchRef.current = now;

        // Background-prefetch History, Health, Savings, Settings & sibling plant overviews
        if (prefetchedCtxRef.current !== ctx) {
          prefetchedCtxRef.current = ctx;
          const sid = ctx !== "combined" ? ctx : user?.stationId;
          const siblingContexts = [
            ...((user?.plants || []).length > 1 ? ["combined"] : []),
            ...(user?.plants || []).map((p) => p.stationId),
          ];
          setTimeout(() => {
            if (mountedRef.current) {
              solarClient.prefetchAllModules(ctx, sid, siblingContexts).catch(() => {});
            }
          }, 120);
        }

        // Reconcile local daily morning solar & panel wash reminders silently
        getNotificationsPreference().then((enabled) => {
          if (enabled) {
            syncSolarAlertSchedules({
              enabled: true,
              needsWash: fresh.panelHygiene?.needsWash,
              cleanlinessScorePct: fresh.panelHygiene?.cleanlinessScorePct,
              heavyStartLabel: fresh.heavyLoadWindow?.startLabel,
            }).catch(() => {});
          }
        });
      } else {
        setIsOffline(true);
      }
    },
    []
  );

  // Sync on context change
  useEffect(() => {
    hydrateFromSwrAndServer(activeContext, false);
  }, [activeContext, hydrateFromSwrAndServer]);

  // Adaptive Foreground-Only Auto-Sync Polling (pauses completely in background!)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const scheduleNext = () => {
      if (stopped || !isForegroundRef.current) return;
      const isNight = overview?.systemStatus?.isNight ?? false;
      const intervalMs = isNight ? 180000 : 45000;
      timer = setTimeout(async () => {
        if (!stopped && isForegroundRef.current) {
          await hydrateFromSwrAndServer(activeContext, false);
          scheduleNext();
        }
      }, intervalMs);
    };

    scheduleNext();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeContext, overview?.systemStatus?.isNight, hydrateFromSwrAndServer]);

  // AppState foreground/background & live NetInfo listener
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      const active = nextState === "active";
      isForegroundRef.current = active;
      if (active && Date.now() - lastFetchRef.current > 20000) {
        hydrateFromSwrAndServer(activeContext, false);
      }
    });
    const unsubNet = subscribeToNetworkStatus((connected) => {
      if (!mountedRef.current) return;
      setIsOffline(!connected);
      if (connected && Date.now() - lastFetchRef.current > 8000) {
        hydrateFromSwrAndServer(activeContext, false);
      }
    });
    return () => {
      sub.remove();
      unsubNet();
    };
  }, [activeContext, hydrateFromSwrAndServer]);

  const setActiveContext = useCallback((ctx: string) => {
    triggerHaptic("light");
    const memCached = solarClient.readMemCache<OverviewPayload>(`overview_${ctx}`);
    if (memCached) {
      setOverview(memCached);
      const ts = solarClient.readSwrUpdatedAt(`overview_${ctx}`);
      if (ts) setLastSyncedAtMs(ts);
    }
    setActiveContextState(ctx);
    solarClient.saveContext(ctx);
  }, []);

  const refreshOverview = useCallback(
    async (force = false) => {
      if (force) triggerHaptic("light");
      await hydrateFromSwrAndServer(activeContext, force);
    },
    [activeContext, hydrateFromSwrAndServer]
  );

  const invalidateAndSyncAll = useCallback(
    async (forceSync = true) => {
      prefetchedCtxRef.current = "";
      setDataVersion((v) => v + 1);
      await hydrateFromSwrAndServer(activeContext, forceSync);
      const sid = activeContext !== "combined" ? activeContext : user?.stationId;
      await solarClient.prefetchAllModules(activeContext, sid).catch(() => {});
      setDataVersion((v) => v + 1);
    },
    [activeContext, hydrateFromSwrAndServer, user?.stationId]
  );

  const updateUserProfile = useCallback(
    (nextUser: UserProfile) => {
      setUser(nextUser);
      const plantCount = nextUser.plants?.length || nextUser.plantCount || 1;
      const nextCtx = plantCount > 1 ? "combined" : nextUser.stationId || "combined";
      setActiveContextState(nextCtx);
      solarClient.saveContext(nextCtx);
      prefetchedCtxRef.current = "";
      setDataVersion((v) => v + 1);
      hydrateFromSwrAndServer(nextCtx, true);
    },
    [hydrateFromSwrAndServer]
  );

  const onLogout = useCallback(
    async (forgetDevice = false) => {
      await onLogoutComplete(forgetDevice);
    },
    [onLogoutComplete]
  );

  const atmosphereMode = useMemo<EffectiveAtmosphereMode>(() => {
    if (atmosphereOverride) return atmosphereOverride;
    if (overview?.meta?.atmosphereMode) {
      return normalizeAtmosphereMode(overview.meta.atmosphereMode);
    }
    const hr = new Date().getHours();
    if (hr < 6 || hr >= 19) return "night";
    if (hr >= 17) return "sunset";
    return "sunny";
  }, [atmosphereOverride, overview?.meta?.atmosphereMode]);

  const isAtmospherePreview = atmosphereOverride !== null;

  const value = useMemo<SolarAppContextValue>(
    () => ({
      user,
      activeContext,
      setActiveContext,
      overview,
      isSyncing,
      isOffline,
      lastSyncedAtMs,
      dataVersion,
      atmosphereMode,
      atmosphereOverride,
      isAtmospherePreview,
      setAtmosphereOverride,
      refreshOverview,
      invalidateAndSyncAll,
      updateUserProfile,
      onLogout,
    }),
    [
      user,
      activeContext,
      setActiveContext,
      overview,
      isSyncing,
      isOffline,
      lastSyncedAtMs,
      dataVersion,
      atmosphereMode,
      atmosphereOverride,
      isAtmospherePreview,
      refreshOverview,
      invalidateAndSyncAll,
      updateUserProfile,
      onLogout,
    ]
  );

  return <SolarAppContext.Provider value={value}>{children}</SolarAppContext.Provider>;
};
