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
