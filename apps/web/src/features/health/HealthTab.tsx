import React, { useMemo, useState } from 'react';
import { Wrench } from 'lucide-react';
import { Tabs, TabsList, TabsTab } from '@ui-sdk/react/tabs';
import {
  buildSystemHealthReport,
  type CanonicalSolarSnapshot,
  type LiveFlowData,
  type LiveSyncLastSyncedDay,
  type PersistedAppSettings,
  type RawSeries,
  type SolarIntelligenceReport,
  type SolarWeatherResponse,
} from '@solar-track/core';
import { HealthCockpitStage, type HealthStageView } from './HealthCockpitStage';
import { FleetHealthMatrixCard } from './FleetHealthMatrixCard';
import type { FleetHealthPayload } from '../../shared/api/solarApi';

export interface HealthTabProps {
  canonicalSnapshot: CanonicalSolarSnapshot;
  todayRawSeries?: RawSeries[];
  yesterdayRawSeries?: RawSeries[];
  lastSyncedDay?: LiveSyncLastSyncedDay | null;
  liveFlow?: LiveFlowData | null;
  weatherData?: SolarWeatherResponse | null;
  intelligenceReport?: SolarIntelligenceReport | null;
  syncMeta: {
    syncedAtIso: string;
    syncedAtIstLabel: string;
    trigger: string;
    sseConnected: boolean;
    nextPollInSec: number;
    inBackoff: boolean;
    backoffRemainingSec: number;
  };
  stationId?: string;
  alertSettings: Pick<
    PersistedAppSettings,
    | 'alertOfflineDelay'
    | 'alertMorningYield'
    | 'alertUnderperformance'
    | 'alertVoltageSpike'
    | 'offlineDelayMinutes'
    | 'underperformanceThresholdPct'
    | 'packetAlertsEnabled'
  >;
  onInspectDayInPerformance: (ymd: string) => void;
  onNavigateToSettings: () => void;
  fleetHealth?: FleetHealthPayload | null;
  onSelectStationContext?: (stationId: string) => void;
}

const STATUS_DOT: Record<string, string> = {
  optimal: 'bg-emerald-500',
  watch: 'bg-amber-500',
  offline: 'bg-rose-500',
  fault: 'bg-rose-600',
  standby: 'bg-slate-400',
};

/**
 * System Health & Telemetry Integrity tab: Inverter MPPT conversion curve,
 * 14-day datalogger packet health, runtime channels, and hardware protection guards.
 */
export const HealthTab: React.FC<HealthTabProps> = ({
  canonicalSnapshot,
  todayRawSeries,
  yesterdayRawSeries,
  lastSyncedDay,
  liveFlow,
  weatherData,
  intelligenceReport,
  syncMeta,
  stationId,
  alertSettings,
  onInspectDayInPerformance,
  onNavigateToSettings,
  fleetHealth = null,
  onSelectStationContext,
}) => {
  const [stageView, setStageView] = useState<HealthStageView>('conversion');

  const report = useMemo(
    () =>
      buildSystemHealthReport({
        canonicalSnapshot,
        todayRaw: todayRawSeries,
        yesterdayRaw: yesterdayRawSeries,
        lastSyncedRaw: lastSyncedDay?.raw || null,
        liveFlow,
        weatherData,
        intelligenceReport,
        settings: alertSettings,
      }),
    [
      canonicalSnapshot,
      todayRawSeries,
      yesterdayRawSeries,
      lastSyncedDay,
      liveFlow,
      weatherData,
      intelligenceReport,
      alertSettings,
    ],
  );

  const etaVal = report.conversion.weightedEtaPct ?? report.conversion.liveEtaPct;
  const syncRate = report.logger.rawDeliveryPct ?? (report.statusLevel === 'offline' ? 20 : 100);
  const clearGuardsCount = report.guards.filter((g) => g.liveState !== 'Triggered').length;
  const totalGuardsCount = Math.max(1, report.guards.length);
  const guardsRatio = clearGuardsCount / totalGuardsCount;

  const healthScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        report.statusLevel === 'offline'
          ? Math.min(48, syncRate * 0.6 + guardsRatio * 35)
          : report.statusLevel === 'standby'
            ? syncRate * 0.55 + guardsRatio * 45
            : (etaVal ?? 95) * 0.4 + syncRate * 0.35 + guardsRatio * 25,
      ),
    ),
  );
  const arcR = 46;
  const arcCirc = 2 * Math.PI * arcR;
  const arcDash = (healthScore / 100) * arcCirc;
  const arcColor =
    report.statusLevel === 'offline' || report.statusLevel === 'fault'
      ? '#FB7185'
      : report.statusLevel === 'watch'
        ? '#FBBF24'
        : '#34D399';

  return (
    <div className="space-y-5 w-full pb-8 animate-in fade-in duration-300">
      {/* uxpeak Video #3 Atmospheric Health Hero Gauge + Unified Bottom/Right 3-Stat Dock */}
      <section className="rounded-[24px] bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-5 sm:p-7 shadow-lg relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none"
        />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            {/* Circular Radial Health Gauge */}
            <div className="relative w-[112px] h-[112px] shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 112 112" className="w-full h-full -rotate-90">
                <circle
                  cx="56"
                  cy="56"
                  r={arcR}
                  fill="none"
                  stroke="rgba(255,255,255,0.10)"
                  strokeWidth="9"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={arcR}
                  fill="none"
                  stroke={arcColor}
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={`${arcDash} ${arcCirc}`}
                  className="transition-all duration-700"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[32px] font-extrabold leading-none tracking-tight tabular-nums">
                  {healthScore}
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 mt-1">
                  / 100
                </span>
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                <span className={`w-2 h-2 rounded-full ${STATUS_DOT[report.statusLevel] || 'bg-slate-400'}`} />
                <span>{report.statusBadge}</span>
                {stationId && <span className="text-slate-400 font-medium">· {stationId.slice(0, 6)}</span>}
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                System Health &amp; Telemetry
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-300 max-w-xl leading-relaxed">
                {report.statusDetail}
              </p>
            </div>
          </div>

          {/* Grounded 3-Stat Dark Glass Dock (matching uxpeak Video #3 After card) */}
          <div className="ux-dock-dark grid grid-cols-3 divide-x divide-white/10 min-w-[290px] sm:min-w-[340px]">
            <div className="px-4 py-3 text-center">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Conversion
              </div>
              <div className="text-base sm:text-lg font-extrabold text-white tabular-nums mt-0.5">
                {etaVal !== null ? `${etaVal.toFixed(1)}%` : report.statusLevel === 'standby' ? 'Standby' : '--'}
              </div>
            </div>
            <div className="px-4 py-3 text-center">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                14d Sync
              </div>
              <div className="text-base sm:text-lg font-extrabold text-emerald-300 tabular-nums mt-0.5">
                {syncRate}%
              </div>
            </div>
            <div className="px-4 py-3 text-center">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Protection
              </div>
              <div className="text-base sm:text-lg font-extrabold text-white tabular-nums mt-0.5">
                {clearGuardsCount}/{totalGuardsCount} Clear
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="ux-surface-card overflow-hidden">
        {/* Clean Single-Row Subnav Bar */}
        <div className="px-5 sm:px-6 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
            <Wrench className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>Diagnostic Views</span>
          </div>

          <Tabs
            value={stageView}
            onValueChange={(val) => {
              if (val) setStageView(val as HealthStageView);
            }}
          >
            <TabsList
              aria-label="System health chart views"
              className="bg-slate-100/85 p-1 rounded-full inline-flex items-center self-start md:self-auto shrink-0"
            >
              {(
                [
                  { id: 'conversion', label: 'Efficiency' },
                  { id: 'sync14', label: '14-Day Log' },
                  { id: 'channels', label: 'Sensors' },
                  { id: 'alarms', label: 'Safety' },
                ] as const
              ).map((tab) => {
                const active = stageView === tab.id;
                return (
                  <TabsTab
                    key={tab.id}
                    value={tab.id}
                    className={`px-3.5 py-1.5 rounded-full text-[11.5px] font-bold transition cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {tab.label}
                  </TabsTab>
                );
              })}
            </TabsList>
          </Tabs>
        </div>

        {/* Cockpit Stage (Each view contains its own purpose-driven content) */}
        <HealthCockpitStage
          view={stageView}
          report={report}
          canonicalSnapshot={canonicalSnapshot}
          onInspectDayInPerformance={onInspectDayInPerformance}
          onNavigateToSettings={onNavigateToSettings}
          lastUpdateDate={canonicalSnapshot.truth.exactTimestampIST}
          syncMeta={syncMeta}
          stationId={stationId}
        />
      </section>

      {fleetHealth?.plantsHealth && fleetHealth.plantsHealth.length >= 2 && (
        <FleetHealthMatrixCard
          fleetHealth={fleetHealth}
          activeStationId={stationId || fleetHealth.selectedStationId || ''}
          onSelectStation={(sid) => onSelectStationContext?.(sid)}
        />
      )}
    </div>
  );
};
