import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from "react";
import { AppState, AppStateStatus } from "react-native";
import {
  solarClient,
  ActiveIncident,
  LinkedPlantInfo,
  OverviewPayload,
  UserProfile,
} from "../api/solarClient";
import { triggerHaptic } from "../api/secureVault";
import { fetchNetworkConnected, subscribeToNetworkStatus } from "../services/networkMonitor";
import {
  reconcilePresentedIncidents,
  unregisterPushDeviceFromServer,
} from "../services/solarNotifications";
import { getTodayIstParts } from "../utils/indianFormat";
import {
  AtmosphereMode,
  EffectiveAtmosphereMode,
  normalizeAtmosphereMode,
} from "../theme/solarTheme";

function extractIstYmd(iso?: string | null): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(dt);
    const pick = (t: string) => parts.find((p) => p.type === t)?.value || "";
    const y = pick("year");
    const m = pick("month");
    const d = pick("day");
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {}
  return null;
}

interface SolarMetaContextValue {
  user: UserProfile;
  activeContext: string;
  atmosphereMode: EffectiveAtmosphereMode;
  atmosphereOverride: EffectiveAtmosphereMode | null;
  isAtmospherePreview: boolean;
  isForeground: boolean;
  istYmd: string;
  dataVersion: number;
  hasOverview: boolean;
  activeIncidents: ActiveIncident[];
}

interface SolarSyncStatusContextValue {
  isSyncing: boolean;
  isOffline: boolean;
  isDeviceOffline: boolean;
  syncFailureCount: number;
  lastSyncedAtMs: number | null;
}

interface SolarActionsContextValue {
  setActiveContext: (ctx: string) => void;
  setAtmosphereOverride: React.Dispatch<React.SetStateAction<EffectiveAtmosphereMode | null>>;
  invalidateAndSyncAll: (forceSync?: boolean) => Promise<void>;
  updateUserProfile: (nextUser: UserProfile) => void;
  onLogout: (forgetDevice?: boolean) => Promise<void>;
  registerBackInterceptor: (handler: () => boolean) => () => void;
  dispatchBackPress: () => boolean;
}

interface SolarAppContextValue
  extends SolarMetaContextValue,
    SolarSyncStatusContextValue,
    SolarActionsContextValue {
  overview: OverviewPayload | null;
}

const SolarMetaContext = createContext<SolarMetaContextValue | null>(null);
const SolarOverviewContext = createContext<OverviewPayload | null | undefined>(undefined);
const SolarSyncStatusContext = createContext<SolarSyncStatusContextValue | null>(null);
const SolarActionsContext = createContext<SolarActionsContextValue | null>(null);

export function useSolarMeta(): SolarMetaContextValue {
  const ctx = useContext(SolarMetaContext);
  if (!ctx) throw new Error("useSolarMeta must be used inside SolarAppProvider");
  return ctx;
}

export function useSolarOverview(): OverviewPayload | null {
  const ctx = useContext(SolarOverviewContext);
  if (ctx === undefined) throw new Error("useSolarOverview must be used inside SolarAppProvider");
  return ctx;
}

export function useSolarSyncStatus(): SolarSyncStatusContextValue {
  const ctx = useContext(SolarSyncStatusContext);
  if (!ctx) throw new Error("useSolarSyncStatus must be used inside SolarAppProvider");
  return ctx;
}

export function useSolarActions(): SolarActionsContextValue {
  const ctx = useContext(SolarActionsContext);
  if (!ctx) throw new Error("useSolarActions must be used inside SolarAppProvider");
  return ctx;
}

export function useSolarApp(): SolarAppContextValue {
  const meta = useSolarMeta();
  const overview = useSolarOverview();
  const sync = useSolarSyncStatus();
  const actions = useSolarActions();
  return useMemo(
    () => ({
      ...meta,
      overview,
      ...sync,
      ...actions,
    }),
    [meta, overview, sync, actions]
  );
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
  const [isDeviceOffline, setIsDeviceOffline] = useState<boolean>(false);
  const [isServerUnreachable, setIsServerUnreachable] = useState<boolean>(false);
  const [syncFailureCount, setSyncFailureCount] = useState<number>(0);
  const [isForeground, setIsForeground] = useState<boolean>(AppState.currentState === "active");
  const [istYmd, setIstYmd] = useState<string>(() => getTodayIstParts().ymd);
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number | null>(() =>
    solarClient.readSwrUpdatedAt(`overview_${initialCtx}`)
  );
  const [dataVersion, setDataVersion] = useState<number>(0);
  const [atmosphereOverride, setAtmosphereOverride] = useState<EffectiveAtmosphereMode | null>(null);
  const [activeIncidents, setActiveIncidents] = useState<ActiveIncident[]>([]);

  const lastFetchRef = useRef<number>(0);
  const lastYieldSigRef = useRef<string>("");
  const sseSigRef = useRef<Map<string, string>>(new Map());
  const prefetchedCtxRef = useRef<string>("");
  const isForegroundRef = useRef<boolean>(AppState.currentState === "active");
  const isDeviceOfflineRef = useRef<boolean>(false);
  const isServerUnreachableRef = useRef<boolean>(false);
  const istYmdRef = useRef<string>(istYmd);
  const inFlightSyncsRef = useRef<number>(0);
  const serverPollMsRef = useRef<number | null>(null);
  const backInterceptorsRef = useRef<Set<() => boolean>>(new Set());
  const mountedRef = useRef<boolean>(true);
  const activeContextRef = useRef<string>(initialCtx);
  const overviewRef = useRef<OverviewPayload | null>(overview);
  overviewRef.current = overview;

  const isOffline = isDeviceOffline || isServerUnreachable;

  const computeOverviewSig = (ov: OverviewPayload | null | undefined) => {
    if (!ov) return "";
    return [
      ov.energy?.todayKwh ?? 0,
      ov.energy?.yesterdayKwh ?? 0,
      ov.energy?.monthKwh ?? 0,
      ov.energy?.lifetimeKwh ?? 0,
      ov.energy?.tariffPerKwh ?? 0,
      ov.liveDial?.currentPowerKw ?? 0,
      ov.liveDial?.expectedPowerNowKw ?? 0,
      ov.liveDial?.performanceRatioPct ?? 0,
      ov.meta?.dataState ?? "",
      ov.meta?.lastUpdateDate ?? "",
      ov.meta?.syncedAtIso ?? "",
      ov.systemStatus?.isNight ? 1 : 0,
      ov.systemStatus?.state ?? "",
      ov.panelHygiene?.powerLossPct ?? 0,
      ov.panelHygiene?.needsWash ? 1 : 0,
      ov.weather?.condition ?? "",
      ov.weather?.cloudCoverPct ?? 0,
      ov.alertBanner?.type ?? "",
      ov.alertBanner?.code ?? 0,
    ].join("|");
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

  const applyIstRolloverIfChanged = useCallback(async (nextYmdRaw?: string | null): Promise<boolean> => {
    const candidate = String(nextYmdRaw || getTodayIstParts().ymd).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return false;
    if (candidate <= istYmdRef.current) return false;
    istYmdRef.current = candidate;
    sseSigRef.current.clear();
    prefetchedCtxRef.current = "";
    if (mountedRef.current) setIstYmd(candidate);
    await solarClient.clearHistorySwrCache().catch(() => {});
    solarClient.invalidateTelemetryTimestamps();
    if (mountedRef.current) setDataVersion((v) => v + 1);
    return true;
  }, []);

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
      inFlightSyncsRef.current += 1;
      setIsSyncing(true);
      let fresh: OverviewPayload | null = null;
      try {
        fresh = await solarClient.getOverview(ctx, force);
      } catch {
        fresh = null;
      } finally {
        inFlightSyncsRef.current = Math.max(0, inFlightSyncsRef.current - 1);
        if (mountedRef.current) {
          setIsSyncing(inFlightSyncsRef.current > 0);
        }
      }

      if (!mountedRef.current || activeContextRef.current !== ctx) return;

      if (fresh) {
        const nextSig = computeOverviewSig(fresh);
        const changed = nextSig !== lastYieldSigRef.current;
        const recovered = isServerUnreachableRef.current;
        lastYieldSigRef.current = nextSig;

        setOverview(fresh);
        if (Array.isArray(fresh.activeIncidents)) {
          setActiveIncidents(fresh.activeIncidents);
          void reconcilePresentedIncidents(fresh.activeIncidents);
        }
        isDeviceOfflineRef.current = false;
        isServerUnreachableRef.current = false;
        setIsDeviceOffline((prev) => (prev ? false : prev));
        setIsServerUnreachable((prev) => (prev ? false : prev));
        setSyncFailureCount((prev) => (prev === 0 ? prev : 0));

        const now = Date.now();
        setLastSyncedAtMs(now);
        lastFetchRef.current = now;

        const rolledOver = await applyIstRolloverIfChanged(
          extractIstYmd(fresh.meta?.serverTime || fresh.meta?.syncedAtIso)
        );
        if (changed && !rolledOver) {
          await solarClient.clearHistorySwrCache().catch(() => {});
          if (mountedRef.current) setDataVersion((v) => v + 1);
        } else if (recovered && !changed && !rolledOver) {
          if (mountedRef.current) setDataVersion((v) => v + 1);
        }

        // Background-prefetch priority modules after initial frame settles (no burst on low-end phones)
        if (prefetchedCtxRef.current !== ctx) {
          prefetchedCtxRef.current = ctx;
          const sid = ctx !== "combined" ? ctx : user?.stationId;
          requestAnimationFrame(() => {
            setTimeout(() => {
              if (mountedRef.current) {
                solarClient.prefetchAllModules(ctx, sid, []).catch(() => {});
              }
            }, 450);
          });
        }
      } else {
        isServerUnreachableRef.current = true;
        setIsServerUnreachable((prev) => (prev ? prev : true));
        setSyncFailureCount((c) => Math.min(c + 1, 8));
      }
    },
    [applyIstRolloverIfChanged, user?.stationId]
  );

  // Sync on context change
  useEffect(() => {
    hydrateFromSwrAndServer(activeContext, false);
  }, [activeContext, hydrateFromSwrAndServer]);

  // Adaptive Foreground-Only Auto-Sync Polling (pauses in background & device offline, retries failures automatically)
  useEffect(() => {
    if (!isForeground || isDeviceOffline) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const scheduleNext = () => {
      if (stopped || !isForegroundRef.current || isDeviceOfflineRef.current) return;
      const isNight = overview?.systemStatus?.isNight ?? false;
      const intervalMs =
        syncFailureCount > 0
          ? Math.min(30000, 3000 * Math.pow(2, Math.max(0, syncFailureCount - 1)))
          : serverPollMsRef.current ?? (isNight ? 180000 : 45000);
      timer = setTimeout(async () => {
        if (!stopped && isForegroundRef.current && !isDeviceOfflineRef.current) {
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
  }, [
    activeContext,
    isForeground,
    isDeviceOffline,
    syncFailureCount,
    overview?.systemStatus?.isNight,
    hydrateFromSwrAndServer,
  ]);

  // Live Foreground SSE Stream: instant refresh when backend receives new Waaree / backfill / rollover / settings
  useEffect(() => {
    if (!isForeground || isDeviceOffline || !user?.stationId) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let settled = true;
    const warmTimer = setTimeout(() => {
      settled = false;
    }, 1500);

    const scheduleRefresh = (delayMs = 550) => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        if (!mountedRef.current || !isForegroundRef.current) return;
        await solarClient.clearHistorySwrCache().catch(() => {});
        solarClient.invalidateTelemetryTimestamps();
        await hydrateFromSwrAndServer(activeContextRef.current, false);
        if (mountedRef.current) setDataVersion((v) => v + 1);
      }, delayMs);
    };

    const unsub = solarClient.subscribeV2Stream(activeContext, {
      onSnapshot: (snap) => {
        if (isServerUnreachableRef.current) {
          isServerUnreachableRef.current = false;
          setIsServerUnreachable(false);
          setSyncFailureCount(0);
        }
        const sid = String(snap?.stationId || "default");
        const sum = snap?.waaree?.summary || {};
        const rt = snap?.realElectrical || {};
        const sh = snap?.syncHealth || {};
        if (typeof sh.nextPollInSec === "number" && sh.nextPollInSec >= 10) {
          serverPollMsRef.current = Math.min(300000, Math.max(15000, Math.round(sh.nextPollInSec * 1000)));
        }
        if (snap?.istClock?.ymd) {
          void applyIstRolloverIfChanged(snap.istClock.ymd);
        }

        const sig = [
          sum.generationToday ?? 0,
          sum.generationMonth ?? 0,
          sum.generationTotal ?? 0,
          sum.powerGeneration ?? 0,
          sum.lastUpdateDate ?? "",
          snap?.syncedAtIso ?? "",
          snap?.istClock?.ymd ?? "",
          snap?.isHardwareLive ? 1 : 0,
          snap?.liveFlowKw ?? 0,
          rt.efficiencyPct ?? 0,
          snap?.waaree?.todayRaw?.length ?? 0,
          snap?.waaree?.yesterdayRaw?.length ?? 0,
          snap?.alarms?.length ?? 0,
          snap?.weather?.condition ?? "",
        ].join("|");
        const prev = sseSigRef.current.get(sid);
        sseSigRef.current.set(sid, sig);

        if (settled && !prev) {
          const currentIso = overviewRef.current?.meta?.syncedAtIso || "";
          const snapIso = String(snap?.syncedAtIso || "");
          if (currentIso && snapIso && currentIso === snapIso) {
            return;
          }
          if (!overviewRef.current || (snapIso && snapIso !== currentIso)) {
            scheduleRefresh(250);
          }
          return;
        }
        if (prev && prev === sig) return;
        scheduleRefresh(550);
      },
      onSettingsUpdated: () => {
        solarClient.invalidateSettingsTimestamp();
        scheduleRefresh(350);
      },
      onDayRollover: (data) => {
        void applyIstRolloverIfChanged(data?.istYmd || getTodayIstParts().ymd).then(() => {
          scheduleRefresh(200);
        });
      },
      onIncidentOpened: (inc) => {
        if (!inc?.incidentId) return;
        setActiveIncidents((prev) => [inc, ...prev.filter((x) => x.incidentId !== inc.incidentId)]);
      },
      onIncidentResolved: (inc) => {
        if (!inc?.incidentId) return;
        setActiveIncidents((prev) => {
          const next = prev.filter((x) => x.incidentId !== inc.incidentId);
          void reconcilePresentedIncidents(next);
          return next;
        });
        scheduleRefresh(300);
      },
      onFleetUpdated: () => {
        void solarClient.getStatus().then((status) => {
          if (status.authenticated && status.user && mountedRef.current) setUser(status.user);
        });
        scheduleRefresh(250);
      },
    });

    return () => {
      clearTimeout(warmTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  }, [
    activeContext,
    isForeground,
    isDeviceOffline,
    user?.stationId,
    applyIstRolloverIfChanged,
    hydrateFromSwrAndServer,
  ]);

  // AppState foreground/background, live NetInfo listener, and automatic IST midnight rollover watcher
  useEffect(() => {
    void fetchNetworkConnected().then((connected) => {
      if (!mountedRef.current) return;
      isDeviceOfflineRef.current = !connected;
      setIsDeviceOffline(!connected);
    });

    const sub = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      const active = nextState === "active";
      isForegroundRef.current = active;
      if (mountedRef.current) setIsForeground(active);
      if (active) {
        void Promise.all([
          fetchNetworkConnected(),
          applyIstRolloverIfChanged(getTodayIstParts().ymd),
        ]).then(([connected, rolledOver]) => {
          if (!mountedRef.current) return;
          isDeviceOfflineRef.current = !connected;
          setIsDeviceOffline(!connected);
          if (
            connected &&
            (rolledOver ||
              isServerUnreachableRef.current ||
              Date.now() - lastFetchRef.current > 20000)
          ) {
            void hydrateFromSwrAndServer(activeContextRef.current, rolledOver);
          }
        });
      }
    });

    const unsubNet = subscribeToNetworkStatus((connected) => {
      if (!mountedRef.current) return;
      isDeviceOfflineRef.current = !connected;
      setIsDeviceOffline(!connected);
      if (
        connected &&
        (isServerUnreachableRef.current || Date.now() - lastFetchRef.current > 8000)
      ) {
        void hydrateFromSwrAndServer(activeContextRef.current, false);
      }
    });

    const rolloverTicker = setInterval(() => {
      if (!isForegroundRef.current) return;
      void applyIstRolloverIfChanged(getTodayIstParts().ymd).then((rolledOver) => {
        if (rolledOver && !isDeviceOfflineRef.current && mountedRef.current) {
          void hydrateFromSwrAndServer(activeContextRef.current, true);
        }
      });
    }, 30000);

    return () => {
      sub.remove();
      unsubNet();
      clearInterval(rolloverTicker);
    };
  }, [applyIstRolloverIfChanged, hydrateFromSwrAndServer]);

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
  const hasOverview = overview !== null;

  const metaValue = useMemo<SolarMetaContextValue>(
    () => ({
      user,
      activeContext,
      atmosphereMode,
      atmosphereOverride,
      isAtmospherePreview,
      isForeground,
      istYmd,
      dataVersion,
      hasOverview,
      activeIncidents,
    }),
    [
      user,
      activeContext,
      atmosphereMode,
      atmosphereOverride,
      isAtmospherePreview,
      isForeground,
      istYmd,
      dataVersion,
      hasOverview,
      activeIncidents,
    ]
  );

  const syncStatusValue = useMemo<SolarSyncStatusContextValue>(
    () => ({
      isSyncing,
      isOffline,
      isDeviceOffline,
      syncFailureCount,
      lastSyncedAtMs,
    }),
    [isSyncing, isOffline, isDeviceOffline, syncFailureCount, lastSyncedAtMs]
  );

  const actionsValue = useMemo<SolarActionsContextValue>(
    () => ({
      setActiveContext,
      setAtmosphereOverride,
      invalidateAndSyncAll,
      updateUserProfile,
      onLogout,
      registerBackInterceptor,
      dispatchBackPress,
    }),
    [
      setActiveContext,
      invalidateAndSyncAll,
      updateUserProfile,
      onLogout,
      registerBackInterceptor,
      dispatchBackPress,
    ]
  );

  return (
    <SolarActionsContext.Provider value={actionsValue}>
      <SolarMetaContext.Provider value={metaValue}>
        <SolarSyncStatusContext.Provider value={syncStatusValue}>
          <SolarOverviewContext.Provider value={overview}>{children}</SolarOverviewContext.Provider>
        </SolarSyncStatusContext.Provider>
      </SolarMetaContext.Provider>
    </SolarActionsContext.Provider>
  );
};
