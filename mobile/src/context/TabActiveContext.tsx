import React, { createContext, useContext, useEffect, useRef } from "react";

export const TabActiveContext = createContext<boolean>(true);

/**
 * Returns whether the enclosing tab screen is currently visible/active.
 * Used by leaf animations (`TachometerGauge`, `LiveSunBeacon`, `ShimmerHost`) and zero-DOM observers
 * so parent screens stay memoized across tab switches with zero full-tree re-renders.
 */
export function useIsTabActive(): boolean {
  return useContext(TabActiveContext);
}

/**
 * Zero-DOM child observer that fires `onFocus` whenever the enclosing tab becomes active,
 * preventing the entire parent screen component from re-rendering on tab switches.
 */
export const TabFocusObserver: React.FC<{ onFocus: () => void }> = React.memo(({ onFocus }) => {
  const isTabActive = useIsTabActive();
  const prevRef = useRef<boolean>(isTabActive);
  const onFocusRef = useRef(onFocus);
  onFocusRef.current = onFocus;

  useEffect(() => {
    const justFocused = isTabActive && !prevRef.current;
    prevRef.current = isTabActive;
    if (justFocused) {
      onFocusRef.current();
    }
  }, [isTabActive]);

  return null;
});

/**
 * Zero-DOM child gate that registers a native back interceptor only while `enabled` AND the tab is active.
 */
export const TabBackInterceptorGate: React.FC<{
  enabled: boolean;
  register: (handler: () => boolean) => () => void;
  onBack: () => boolean;
}> = React.memo(({ enabled, register, onBack }) => {
  const isTabActive = useIsTabActive();
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!isTabActive || !enabled) return;
    return register(() => onBackRef.current());
  }, [isTabActive, enabled, register]);

  return null;
});

/**
 * Zero-DOM sync gate that runs `onSync` when `syncKey` changes while the enclosing tab is active
 * (or on initial hydrate before cached data exists), avoiding top-level parent re-renders on tab switches.
 */
export const TabActiveSyncGate: React.FC<{
  enabled: boolean;
  syncKey: string;
  hasData: boolean;
  delayMs?: number;
  onSync: () => void;
}> = React.memo(({ enabled, syncKey, hasData, delayMs = 0, onSync }) => {
  const isTabActive = useIsTabActive();
  const onSyncRef = useRef(onSync);
  onSyncRef.current = onSync;
  const hasDataRef = useRef(hasData);
  hasDataRef.current = hasData;
  const lastRunKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (!isTabActive && hasDataRef.current) return;
    if (lastRunKeyRef.current === syncKey) return;
    lastRunKeyRef.current = syncKey;
    if (delayMs > 0) {
      let cancelled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const raf = requestAnimationFrame(() => {
        if (cancelled) return;
        timer = setTimeout(() => {
          if (!cancelled) onSyncRef.current();
        }, delayMs);
      });
      return () => {
        cancelled = true;
        cancelAnimationFrame(raf);
        if (timer) clearTimeout(timer);
      };
    }
    onSyncRef.current();
  }, [enabled, syncKey, isTabActive, delayMs]);

  return null;
});

/**
 * Zero-DOM retry timer active only while `enabled` AND enclosing tab is visible.
 */
export const TabErrorRetryGate: React.FC<{
  enabled: boolean;
  delayMs?: number;
  onRetry: () => void;
}> = React.memo(({ enabled, delayMs = 6000, onRetry }) => {
  const isTabActive = useIsTabActive();
  const onRetryRef = useRef(onRetry);
  onRetryRef.current = onRetry;

  useEffect(() => {
    if (!enabled || !isTabActive) return;
    const retryTimer = setTimeout(() => {
      onRetryRef.current();
    }, delayMs);
    return () => clearTimeout(retryTimer);
  }, [enabled, isTabActive, delayMs]);

  return null;
});

const scrollTopListeners = new Map<string, Set<() => void>>();

export function emitTabScrollToTop(tabId: string): void {
  const set = scrollTopListeners.get(tabId);
  if (!set) return;
  set.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
}

/**
 * Zero-DOM gate that triggers `onScrollTop` when the user re-taps the already active tab icon.
 */
export const TabScrollToTopGate: React.FC<{
  tabId: string;
  onScrollTop: () => void;
}> = React.memo(({ tabId, onScrollTop }) => {
  const onScrollTopRef = useRef(onScrollTop);
  onScrollTopRef.current = onScrollTop;

  useEffect(() => {
    let set = scrollTopListeners.get(tabId);
    if (!set) {
      set = new Set();
      scrollTopListeners.set(tabId, set);
    }
    const listener = () => onScrollTopRef.current();
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        scrollTopListeners.delete(tabId);
      }
    };
  }, [tabId]);

  return null;
});
