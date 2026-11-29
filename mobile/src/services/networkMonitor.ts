import NetInfo, { NetInfoState } from "@react-native-community/netinfo";

export type NetworkChangeCallback = (isConnected: boolean, state: NetInfoState) => void;

export async function fetchNetworkConnected(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    return Boolean(state.isConnected && state.isInternetReachable !== false);
  } catch {
    return true;
  }
}

/**
 * Real-time OS network listener so Cockpit detects Wi-Fi/5G loss & recovery instantly.
 */
export function subscribeToNetworkStatus(onChange: NetworkChangeCallback): () => void {
  let prevConnected: boolean | null = null;
  const unsub = NetInfo.addEventListener((state) => {
    const connected = Boolean(state.isConnected && state.isInternetReachable !== false);
    if (prevConnected !== connected) {
      prevConnected = connected;
      onChange(connected, state);
    }
  });
  return () => unsub();
}
