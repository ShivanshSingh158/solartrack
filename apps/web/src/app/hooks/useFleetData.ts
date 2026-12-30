import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiService,
  apiUrl,
  type FleetActiveIncident,
  type FleetHealthPayload,
  type FleetHistoryPayload,
  type FleetOverviewPayload,
  type FleetSavingsPayload,
} from '../../shared/api/solarApi';
import type { TimescaleMode } from '@solar-track/core';

interface UseFleetDataArgs {
  authenticated: boolean;
  effectiveContext: string;
  activeTab: string;
  timescale: TimescaleMode;
  selectedDate: string;
  selectedMonth: string;
  selectedYear: number;
  syncedAtIso?: string;
  onFleetChanged?: () => void | Promise<void>;
  onSettingsUpdatedFromServer?: (settings: any) => void;
}

/**
 * Fetches unified multi-station Fleet Overview, History, Health, Savings,
 * and subscribes to real-time SSE fleet/incident lifecycle events.
 */
export function useFleetData({
  authenticated,
  effectiveContext,
  activeTab,
  timescale,
  selectedDate,
  selectedMonth,
  selectedYear,
  syncedAtIso,
  onFleetChanged,
  onSettingsUpdatedFromServer,
}: UseFleetDataArgs) {
  const [fleetOverview, setFleetOverview] = useState<FleetOverviewPayload | null>(null);
  const [fleetHistory, setFleetHistory] = useState<FleetHistoryPayload | null>(null);
  const [fleetHealth, setFleetHealth] = useState<FleetHealthPayload | null>(null);
  const [fleetSavings, setFleetSavings] = useState<FleetSavingsPayload | null>(null);
  const [activeIncidents, setActiveIncidents] = useState<FleetActiveIncident[]>([]);
  const [isFleetHistoryLoading, setIsFleetHistoryLoading] = useState(false);

  const onFleetChangedRef = useRef(onFleetChanged);
  const onSettingsRef = useRef(onSettingsUpdatedFromServer);
  useEffect(() => {
    onFleetChangedRef.current = onFleetChanged;
    onSettingsRef.current = onSettingsUpdatedFromServer;
  }, [onFleetChanged, onSettingsUpdatedFromServer]);

  const refreshOverview = useCallback(async () => {
    if (!authenticated) return;
    const data = await ApiService.getFleetOverview(effectiveContext || 'combined');
    if (data) {
      setFleetOverview(data);
      if (Array.isArray(data.activeIncidents)) {
        setActiveIncidents(data.activeIncidents);
      }
    }
  }, [authenticated, effectiveContext]);

  const refreshHistory = useCallback(async () => {
    if (!authenticated) return;
    setIsFleetHistoryLoading(true);
    try {
      const data = await ApiService.getFleetHistory({
        context: effectiveContext || 'combined',
        mode: timescale,
        date: selectedDate,
        ym: selectedMonth,
        year: selectedYear,
      });
      if (data) setFleetHistory(data);
    } finally {
      setIsFleetHistoryLoading(false);
    }
  }, [authenticated, effectiveContext, timescale, selectedDate, selectedMonth, selectedYear]);

  const refreshHealth = useCallback(async () => {
    if (!authenticated) return;
    const sid = effectiveContext !== 'combined' ? effectiveContext : undefined;
    const data = await ApiService.getFleetHealth(sid, effectiveContext || 'combined');
    if (data) setFleetHealth(data);
  }, [authenticated, effectiveContext]);

  const refreshSavings = useCallback(async () => {
    if (!authenticated) return;
    const data = await ApiService.getFleetSavings(effectiveContext || 'combined');
    if (data) setFleetSavings(data);
  }, [authenticated, effectiveContext]);

  // Overview always stays warm (supplies fleet breakdown + live incidents across tabs)
  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview, syncedAtIso]);

  useEffect(() => {
    if (activeTab === 'performance' || activeTab === 'home') {
      void refreshHistory();
    }
  }, [activeTab, refreshHistory, syncedAtIso]);

  useEffect(() => {
    if (activeTab === 'health') {
      void refreshHealth();
    }
  }, [activeTab, refreshHealth, syncedAtIso]);

  useEffect(() => {
    if (activeTab === 'savings') {
      void refreshSavings();
    }
  }, [activeTab, refreshSavings, syncedAtIso]);

  // Subscribe to multi-station SSE events (`incident_opened`, `incident_resolved`, `fleet_updated`, `settings_updated`)
  // Pause connection while browser tab is hidden to avoid burning idle Render bandwidth.
  useEffect(() => {
    if (!authenticated || typeof EventSource === 'undefined') return;
    let es: EventSource | null = null;
    let disposed = false;

    const handleIncidentOpened = (ev: MessageEvent) => {
      try {
        const inc = JSON.parse(ev.data) as FleetActiveIncident;
        if (!inc?.incidentId) return;
        setActiveIncidents((prev) => [inc, ...prev.filter((x) => x.incidentId !== inc.incidentId)]);
      } catch {}
    };

    const handleIncidentResolved = (ev: MessageEvent) => {
      try {
        const inc = JSON.parse(ev.data) as { incidentId?: string };
        if (!inc?.incidentId) return;
        setActiveIncidents((prev) => prev.filter((x) => x.incidentId !== inc.incidentId));
      } catch {}
    };

    const handleFleetUpdated = () => {
      void onFleetChangedRef.current?.();
      void refreshOverview();
      void refreshHealth();
      void refreshSavings();
      void refreshHistory();
    };

    const handleSettingsUpdated = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed?.settings && onSettingsRef.current) {
          onSettingsRef.current(parsed.settings);
        }
      } catch {}
      void refreshOverview();
      void refreshSavings();
    };

    const handleLiveSync = () => {
      void refreshOverview();
      if (activeTab === 'health') void refreshHealth();
      if (activeTab === 'savings') void refreshSavings();
    };

    const closeStream = () => {
      if (es) {
        es.close();
        es = null;
      }
    };

    const openStream = () => {
      if (disposed || es || document.visibilityState !== 'visible') return;
      const next = new EventSource(apiUrl('/api/live/stream?stationID=combined'));
      next.addEventListener('incident_opened', handleIncidentOpened as EventListener);
      next.addEventListener('incident_resolved', handleIncidentResolved as EventListener);
      next.addEventListener('fleet_updated', handleFleetUpdated);
      next.addEventListener('settings_updated', handleSettingsUpdated as EventListener);
      next.addEventListener('live_sync', handleLiveSync);
      es = next;
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        openStream();
        void refreshOverview();
      } else {
        closeStream();
      }
    };

    openStream();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      closeStream();
    };
  }, [authenticated, activeTab, refreshOverview, refreshHealth, refreshSavings, refreshHistory]);

  return {
    fleetOverview,
    fleetHistory,
    fleetHealth,
    fleetSavings,
    activeIncidents,
    isFleetHistoryLoading,
    refreshOverview,
    refreshHistory,
    refreshHealth,
    refreshSavings,
  };
}
