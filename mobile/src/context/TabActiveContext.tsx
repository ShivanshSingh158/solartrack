import React, { createContext, useContext } from "react";

export const TabActiveContext = createContext<boolean>(true);

/**
 * Returns whether the enclosing tab screen is currently visible/active.
 * Used by heavy loops (TachometerGauge, LiveSunBeacon, ShimmerHost) to stay idle when backgrounded.
 */
export function useIsTabActive(): boolean {
  return useContext(TabActiveContext);
}
