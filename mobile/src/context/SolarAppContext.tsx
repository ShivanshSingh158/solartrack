import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from "react";
import { AppState, AppStateStatus } from "react-native";
import {
  solarClient,
  LinkedPlantInfo,
  OverviewPayload,
  UserProfile,
} from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { subscribeToNetworkStatus } from "../services/networkMonitor";
import { unregisterPushDeviceFromServer } from "../services/solarNotifications";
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
  isForeground: boolean;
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
  registerBackInterceptor: (handler: () => boolean) => () => void;
  dispatchBackPress: () => boolean;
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

function deriveInstantOverview(
  source: OverviewPayload | null,
  targetCtx: string,
  plants: LinkedPlantInfo[]
): OverviewPayload | null {
  const cached = solarClient.readMemCache<OverviewPayload>(`overview_${targetCtx}`);
  if (cached) return cached;
  if (!source) return null;

  const rows = source.plantsBreakdown || [];
  const tariff = Number(source.energy?.tariffPerKwh) || 7.35;

  if (targetCtx === "combined") {
    if (rows.length <= 1) return null;
    const totalCap =
      rows.reduce((s, r) => s + (Number(r.capacityKwp) || 0), 0) || source.meta.capacityKwp;
    const totalLive = rows.reduce((s, r) => s + (Number(r.liveKw) || 0), 0);
    const totalToday = rows.reduce((s, r) => s + (Number(r.todayKwh) || 0), 0);
    const totalMonth = rows.reduce((s, r) => s + (Number(r.monthKwh) || 0), 0);
    const totalLife = rows.reduce((s, r) => s + (Number(r.lifetimeKwh) || 0), 0);
    const onlineCount = rows.filter((r) => r.isOnline).length;
    const ratio = source.meta.capacityKwp > 0 ? totalCap / source.meta.capacityKwp : 1;

    return {
      ...source,
      context: "combined",
      isCombined: true,
      plantCount: rows.length,
      fleetPlantCount: rows.length,
      onlineCount,
      meta: {
        ...source.meta,
        stationId: rows[0]?.stationId || source.meta.stationId,
        plantName: `Combined Fleet (${rows.length})`,
        capacityKwp: parseFloat(totalCap.toFixed(2)),
      },
      liveDial: {
        ...source.liveDial,
        currentPowerKw: parseFloat(totalLive.toFixed(2)),
        expectedPowerNowKw: parseFloat((source.liveDial.expectedPowerNowKw * ratio).toFixed(2)),
        peakTodayKw: parseFloat((source.liveDial.peakTodayKw * ratio).toFixed(2)),
      },
      energy: {
        ...source.energy,
        todayKwh: parseFloat(totalToday.toFixed(2)),
        monthKwh: parseFloat(totalMonth.toFixed(1)),
        lifetimeKwh: parseFloat(totalLife.toFixed(1)),
        todaySavingsInr: Math.round(totalToday * tariff),
        monthSavingsInr: Math.round(totalMonth * tariff),
        lifetimeSavingsInr: Math.round(totalLife * tariff),
        co2PreventedKg: parseFloat((totalLife * 0.85).toFixed(1)),
      },
    };
  }

  const row = rows.find((r) => r.stationId === targetCtx);
  const pMeta = plants.find((p) => p.stationId === targetCtx);
  if (!row && !pMeta) return null;

  const targetCap =
    Number(row?.capacityKwp ?? pMeta?.capacityKwp ?? source.meta.capacityKwp) || 3.0;
  const ratio = source.meta.capacityKwp > 0 ? targetCap / source.meta.capacityKwp : 1;
  const todayKwh = row ? Number(row.todayKwh) : parseFloat((source.energy.todayKwh * ratio).toFixed(2));
  const monthKwh = row ? Number(row.monthKwh) : parseFloat((source.energy.monthKwh * ratio).toFixed(1));
  const lifetimeKwh = row
    ? Number(row.lifetimeKwh)
    : parseFloat((source.energy.lifetimeKwh * ratio).toFixed(1));
  const liveKw = row
    ? Number(row.liveKw)
    : parseFloat((source.liveDial.currentPowerKw * ratio).toFixed(2));

  return {
    ...source,
    context: targetCtx,
    isCombined: false,
    plantCount: 1,
    onlineCount: row ? (row.isOnline ? 1 : 0) : source.onlineCount,
    meta: {
      ...source.meta,
      stationId: targetCtx,
      plantName: row?.plantName || pMeta?.plantName || source.meta.plantName,
      primaryUsername: row?.username || pMeta?.username || source.meta.primaryUsername,
      capacityKwp: parseFloat(targetCap.toFixed(2)),
      lastUpdateDate: row?.lastUpdateDate || source.meta.lastUpdateDate,
    },
    liveDial: {
      ...source.liveDial,
      currentPowerKw: parseFloat(liveKw.toFixed(2)),
      expectedPowerNowKw: parseFloat((source.liveDial.expectedPowerNowKw * ratio).toFixed(2)),
      peakTodayKw: parseFloat((source.liveDial.peakTodayKw * ratio).toFixed(2)),
    },
    energy: {
      ...source.energy,
      todayKwh: parseFloat(todayKwh.toFixed(2)),
      monthKwh: parseFloat(monthKwh.toFixed(1)),
      lifetimeKwh: parseFloat(lifetimeKwh.toFixed(1)),
      todaySavingsInr: Math.round(todayKwh * tariff),
      monthSavingsInr: Math.round(monthKwh * tariff),
      lifetimeSavingsInr: Math.round(lifetimeKwh * tariff),
      co2PreventedKg: parseFloat((lifetimeKwh * 0.85).toFixed(1)),
    },
  };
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
  const [isForeground, setIsForeground] = useState<boolean>(AppState.currentState === "active");
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number | null>(() =>
    solarClient.readSwrUpdatedAt(`overview_${initialCtx}`)
  );
  const [dataVersion, setDataVersion] = useState<number>(0);
  const [atmosphereOverride, setAtmosphereOverride] = useState<EffectiveAtmosphereMode | null>(null);

  const lastFetchRef = useRef<number>(0);
  const lastYieldSigRef = useRef<string>("");
  const sseSigRef = useRef<Map<string, string>>(new Map());
  const prefetchedCtxRef = useRef<string>("");
  const isForegroundRef = useRef<boolean>(true);
  const backInterceptorsRef = useRef<Set<() => boolean>>(new Set());
  const mountedRef = useRef<boolean>(true);
  const activeContextRef = useRef<string>(initialCtx);
  const overviewRef = useRef<OverviewPayload | null>(overview);
  overviewRef.current = overview;

  const computeOverviewSig = (ov: OverviewPayload | null | undefined) => {
    if (!ov) return "";
    return `${ov.energy?.todayKwh ?? 0}|${ov.energy?.yesterdayKwh ?? 0}|${ov.energy?.monthKwh ?? 0}|${ov.liveDial?.currentPowerKw ?? 0}|${ov.meta?.lastUpdateDate ?? ""}`;
  };

  if (overview && !lastYieldSigRef.current) {
    lastYieldSigRef.current = computeOverviewSig(overview);
  }

  useEffect(() => {
    mountedRef.current = true;
    solarClient.getSavedContext().then((savedCtx) => {
      if (!mountedRef.current) return;
      const validIds = new Set((initialUser.plants || []).map((p) => p.stationId));
      if (savedCtx === "combined" && (initialUser.plants?.length || 0) > 1) {
        activeContextRef.current = "combined";
        setActiveContextState("combined");
      } else if (validIds.has(savedCtx)) {
        activeContextRef.current = savedCtx;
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
      if (!mountedRef.current || activeContextRef.current !== ctx) return;
      if (cached) {
        setOverview((prev) => (prev && prev.context === ctx ? prev : cached));
        const cachedTs = solarClient.readSwrUpdatedAt(`overview_${ctx}`);
        if (cachedTs) {
          setLastSyncedAtMs((prev) => prev ?? cachedTs);
        }
      }

      // 2. Async live fetch in background
      setIsSyncing(true);
      const fresh = await solarClient.getOverview(ctx, force);
      if (!mountedRef.current || activeContextRef.current !== ctx) return;
      setIsSyncing(false);

      if (fresh) {
        const nextSig = computeOverviewSig(fresh);
        const changed = Boolean(lastYieldSigRef.current && nextSig !== lastYieldSigRef.current);
        lastYieldSigRef.current = nextSig;

        setOverview(fresh);
        setIsOffline(false);
        const now = Date.now();
        setLastSyncedAtMs(now);
        lastFetchRef.current = now;

        if (changed) {
          await solarClient.clearHistorySwrCache().catch(() => {});
          if (mountedRef.current) setDataVersion((v) => v + 1);
        }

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
          }, 180);
        }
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

  // Live Foreground SSE Stream: instant refresh when Website receives new Waaree / backfill data
  useEffect(() => {
    if (!isForeground || isOffline || !user?.stationId) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let settled = true;
    const warmTimer = setTimeout(() => {
      settled = false;
    }, 1500);

    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        if (!mountedRef.current || !isForegroundRef.current) return;
        await solarClient.clearHistorySwrCache().catch(() => {});
        await hydrateFromSwrAndServer(activeContextRef.current, false);
        if (mountedRef.current) setDataVersion((v) => v + 1);
      }, 650);
    };

    const unsub = solarClient.subscribeV2Stream(activeContext, {
      onSnapshot: (snap) => {
        const sid = String(snap?.stationId || "default");
        const sum = snap?.waaree?.summary || {};
        const sig = `${sum.generationToday ?? 0}|${sum.generationMonth ?? 0}|${sum.lastUpdateDate ?? ""}|${snap?.waaree?.todayRaw?.length ?? 0}|${snap?.waaree?.yesterdayRaw?.length ?? 0}`;
        const prev = sseSigRef.current.get(sid);
        sseSigRef.current.set(sid, sig);
        if (settled && !prev) return; // Initial cached replay on SSE connect
        if (prev && prev === sig) return;
        scheduleRefresh();
      },
      onSettingsUpdated: () => {
        scheduleRefresh();
      },
    });

    return () => {
      clearTimeout(warmTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  }, [activeContext, isForeground, isOffline, user?.stationId, hydrateFromSwrAndServer]);

  // AppState foreground/background & live NetInfo listener
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      const active = nextState === "active";
      isForegroundRef.current = active;
      if (mountedRef.current) setIsForeground(active);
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

  const setActiveContext = useCallback(
    (ctx: string) => {
      if (activeContextRef.current === ctx) return;
      triggerHaptic("light");
      activeContextRef.current = ctx;
      const instantOverview = deriveInstantOverview(
        overviewRef.current,
        ctx,
        user.plants || []
      );
      if (instantOverview) {
        setOverview(instantOverview);
        const ts = solarClient.readSwrUpdatedAt(`overview_${ctx}`);
        if (ts) setLastSyncedAtMs(ts);
      }
      setActiveContextState(ctx);
      solarClient.saveContext(ctx);
    },
    [user.plants]
  );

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
      activeContextRef.current = nextCtx;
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
      if (forgetDevice) {
        await unregisterPushDeviceFromServer().catch(() => {});
      }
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

  const registerBackInterceptor = useCallback((handler: () => boolean) => {
    backInterceptorsRef.current.add(handler);
    return () => {
      backInterceptorsRef.current.delete(handler);
    };
  }, []);

  const dispatchBackPress = useCallback(() => {
    const handlers = Array.from(backInterceptorsRef.current);
    for (let i = handlers.length - 1; i >= 0; i--) {
      if (handlers[i]()) return true;
    }
    return false;
  }, []);

  const isAtmospherePreview = atmosphereOverride !== null;

  const value = useMemo<SolarAppContextValue>(
    () => ({
      user,
      activeContext,
      setActiveContext,
      overview,
      isSyncing,
      isOffline,
      isForeground,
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
      registerBackInterceptor,
      dispatchBackPress,
    }),
    [
      user,
      activeContext,
      setActiveContext,
      overview,
      isSyncing,
      isOffline,
      isForeground,
      lastSyncedAtMs,
      dataVersion,
      atmosphereMode,
      atmosphereOverride,
      isAtmospherePreview,
      refreshOverview,
      invalidateAndSyncAll,
      updateUserProfile,
      onLogout,
      registerBackInterceptor,
      dispatchBackPress,
    ]
  );

  return <SolarAppContext.Provider value={value}>{children}</SolarAppContext.Provider>;
};
