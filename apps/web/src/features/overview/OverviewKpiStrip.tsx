import React from 'react';
import { Leaf } from 'lucide-react';
import type { CanonicalSolarSnapshot, IstClockParts } from '@solar-track/core';

interface OverviewKpiStripProps {
  snap: CanonicalSolarSnapshot;
  istNow: IstClockParts;
  yesterdayIst: { upperLabel: string; shortLabel: string };
  isTodayConfirmed: boolean;
  isYesterdayConfirmed: boolean;
  isYesterdayUnloggedOutage: boolean;
  isPreSunrise: boolean;
  isPostSunset: boolean;
  isScrubbing?: boolean;
  todayOutputKwh: string;
  todayProgressPct: number;
  todayHardwarePeak: { peakKw: number; peakTimeLabel: string } | null;
  todaySatFullDayEst: number;
  todaySunriseText: string;
  todaySunsetText: string;
  yesterdayConfirmedYield: number;
  yesterdayEstYield: number;
  yesterdayPeakInfo: { peakKw: number; peakTimeLabel: string } | null;
  lastSyncedBenchmarkLabel: string;
  lastSyncedBenchmarkYield: number;
  monthSyncedLabel: string;
  offlinePendingDaysCount: number;
  monthHeadlineKwh: number;
  monthHeadlineSavingsInr: number;
  monthCloudBaseKwh: number;
  monthBufferDeltaKwh: number;
  monthHardwareSynced: boolean;
  resolvedMonthCueKind: 'confirmed' | 'estimated' | 'through';
  resolvedMonthCueLabel: string;
  confirmedActiveDaysCount: number;
  monthHeadlineAvgDaily: number;
  lifetimeHeadlineKwh: number;
  lifetimeHeadlineSavingsFormatted: string;
  lifetimeBufferDeltaKwh: number;
  lifetimeHardwareSynced: boolean;
  lifetimeHeadlineEnv: CanonicalSolarSnapshot['environmental']['lifetime'];
  syncAtIstLabel?: string;
  onOpenPhysicsModal: () => void;
}

export const OverviewKpiStrip: React.FC<OverviewKpiStripProps> = ({
  snap,
  istNow,
  yesterdayIst,
  isTodayConfirmed,
  isYesterdayConfirmed,
  isYesterdayUnloggedOutage: _isYesterdayUnloggedOutage,
  isPreSunrise: _isPreSunrise,
  isPostSunset: _isPostSunset,
  isScrubbing: _isScrubbing,
  todayOutputKwh,
  todayProgressPct,
  todayHardwarePeak,
  todaySatFullDayEst: _todaySatFullDayEst,
  todaySunriseText: _todaySunriseText,
  todaySunsetText,
  yesterdayConfirmedYield,
  yesterdayEstYield,
  yesterdayPeakInfo,
  lastSyncedBenchmarkLabel,
  lastSyncedBenchmarkYield: _lastSyncedBenchmarkYield,
  monthSyncedLabel: _monthSyncedLabel,
  offlinePendingDaysCount: _offlinePendingDaysCount,
  monthHeadlineKwh,
  monthHeadlineSavingsInr,
  monthCloudBaseKwh: _monthCloudBaseKwh,
  monthBufferDeltaKwh: _monthBufferDeltaKwh,
  monthHardwareSynced: _monthHardwareSynced,
  resolvedMonthCueKind: _resolvedMonthCueKind,
  resolvedMonthCueLabel: _resolvedMonthCueLabel,
  confirmedActiveDaysCount,
  monthHeadlineAvgDaily,
  lifetimeHeadlineKwh,
  lifetimeHeadlineSavingsFormatted,
  lifetimeBufferDeltaKwh: _lifetimeBufferDeltaKwh,
  lifetimeHardwareSynced: _lifetimeHardwareSynced,
  lifetimeHeadlineEnv,
  syncAtIstLabel: _syncAtIstLabel,
  onOpenPhysicsModal,
}) => {

  const todaySavedInr = Math.round(parseFloat(todayOutputKwh || '0') * (snap.config.tariffPerKwh || 7.35));
  const yesterdaySavedInr = Math.round(yesterdayConfirmedYield * (snap.config.tariffPerKwh || 7.35));
  const yesterdayPct = Math.min(100, Math.round((yesterdayConfirmedYield / Math.max(0.5, yesterdayEstYield)) * 100));

  return (
    <div className="space-y-3">
      {/* Compact inline status pill ONLY when inverter is offline / unsynced */}
      {(!isTodayConfirmed || !isYesterdayConfirmed) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-full bg-amber-50/75 border border-amber-200/70 text-[11.5px] text-amber-950">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                isTodayConfirmed ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'
              }`}
            />
            <span className="truncate font-medium">
              {isTodayConfirmed
                ? `Yesterday (${yesterdayIst.shortLabel}) Wi-Fi unlogged · Model ~${yesterdayEstYield.toFixed(1)} kWh`
                : `Inverter Standby (Last sync ${lastSyncedBenchmarkLabel}) · Today shows model estimate (~)`}
            </span>
          </div>
          {!isTodayConfirmed && (
            <button
              type="button"
              onClick={onOpenPhysicsModal}
              className="text-[11px] font-bold text-amber-900 hover:text-amber-700 underline decoration-amber-400/70 underline-offset-2 whitespace-nowrap cursor-pointer shrink-0"
            >
              How estimates work →
            </button>
          )}
        </div>
      )}

      {/* Strictly 3-level Senior Hierarchy per Card: Eyebrow -> Hero Number + Savings -> Micro Progress & Context */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* CARD 1: TODAY */}
        <article className="ux-surface-card p-5 sm:p-6 flex flex-col justify-between min-h-[154px]">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-slate-400 font-bold tracking-wider text-[10.5px] uppercase whitespace-nowrap inline-flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isTodayConfirmed ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              TODAY · {istNow.upperLabel}
            </span>
            <span className="text-[11px] font-semibold text-slate-400 tabular-nums shrink-0">
              {todayProgressPct}% day
            </span>
          </div>

          <div className="my-2.5">
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-[32px] sm:text-[34px] font-extrabold tracking-tight leading-none num ${
                  isTodayConfirmed ? 'text-slate-900' : 'text-amber-950'
                }`}
              >
                {!isTodayConfirmed ? `~${todayOutputKwh}` : todayOutputKwh}
              </span>
              <span className="text-xs font-semibold text-slate-400">kWh</span>
            </div>
            <div className="mt-1.5 text-[12.5px] font-semibold text-emerald-700 tabular-nums">
              ₹{todaySavedInr.toLocaleString('en-IN')} saved
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isTodayConfirmed
                    ? 'bg-emerald-500'
                    : 'bg-amber-400'
                }`}
                style={{ width: `${todayProgressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400 tabular-nums">
              <span className="truncate">
                {todayHardwarePeak
                  ? `Peak ${todayHardwarePeak.peakKw.toFixed(2)} kW @ ${todayHardwarePeak.peakTimeLabel}`
                  : isTodayConfirmed
                    ? 'Live synced'
                    : 'Satellite curve'}
              </span>
              <span className="shrink-0">Sets {todaySunsetText}</span>
            </div>
          </div>
        </article>

        {/* CARD 2: YESTERDAY */}
        <article className="ux-surface-card p-5 sm:p-6 flex flex-col justify-between min-h-[154px]">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-slate-400 font-bold tracking-wider text-[10.5px] uppercase whitespace-nowrap inline-flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isYesterdayConfirmed ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              YESTERDAY · {yesterdayIst.upperLabel}
            </span>
            <span className="text-[11px] font-semibold text-slate-400 tabular-nums shrink-0">
              {yesterdayPct}% model
            </span>
          </div>

          <div className="my-2.5">
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-[32px] sm:text-[34px] font-extrabold tracking-tight leading-none num ${
                  isYesterdayConfirmed ? 'text-slate-900' : 'text-amber-950'
                }`}
              >
                {yesterdayConfirmedYield.toFixed(1)}
              </span>
              <span className="text-xs font-semibold text-slate-400">kWh</span>
            </div>
            <div className="mt-1.5 text-[12.5px] font-semibold text-emerald-700 tabular-nums">
              ₹{yesterdaySavedInr.toLocaleString('en-IN')} saved
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isYesterdayConfirmed ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
                style={{ width: `${yesterdayPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400 tabular-nums">
              <span className="truncate">
                {yesterdayPeakInfo
                  ? `Peak ${yesterdayPeakInfo.peakKw.toFixed(2)} kW @ ${yesterdayPeakInfo.peakTimeLabel}`
                  : 'Day archived'}
              </span>
              <span className="shrink-0">Target ~{yesterdayEstYield.toFixed(1)}</span>
            </div>
          </div>
        </article>

        {/* CARD 3: THIS MONTH MTD */}
        <article className="ux-surface-card p-5 sm:p-6 flex flex-col justify-between min-h-[154px]">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-slate-400 font-bold tracking-wider text-[10.5px] uppercase whitespace-nowrap">
              THIS MONTH · {istNow.monthUpper}
            </span>
            <span className="text-[11px] font-semibold text-slate-400 tabular-nums shrink-0">
              Day {snap.clock.day}/{snap.clock.daysInMonth}
            </span>
          </div>

          <div className="my-2.5">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[32px] sm:text-[34px] font-extrabold tracking-tight text-slate-900 leading-none num">
                {monthHeadlineKwh.toFixed(1)}
              </span>
              <span className="text-xs font-semibold text-slate-400">kWh</span>
            </div>
            <div className="mt-1.5 text-[12.5px] font-semibold text-emerald-700 tabular-nums">
              ₹{monthHeadlineSavingsInr.toLocaleString('en-IN')} saved · {confirmedActiveDaysCount}d
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-sky-500 transition-all duration-500"
                style={{ width: `${snap.month.progressPctOfMonth}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400 tabular-nums">
              <span className="truncate">Avg {monthHeadlineAvgDaily.toFixed(1)} kWh/d</span>
              <span className="shrink-0">Proj ~{snap.month.projectedKwh}</span>
            </div>
          </div>
        </article>

        {/* CARD 4: LIFETIME TOTAL */}
        <article className="ux-surface-card p-5 sm:p-6 flex flex-col justify-between min-h-[154px]">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-slate-400 font-bold tracking-wider text-[10.5px] uppercase whitespace-nowrap">
              LIFETIME TOTAL
            </span>
            <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
              Net Metering
            </span>
          </div>

          <div className="my-2.5">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[32px] sm:text-[34px] font-extrabold tracking-tight text-slate-900 leading-none num">
                {lifetimeHeadlineKwh.toFixed(1)}
              </span>
              <span className="text-xs font-semibold text-slate-400">kWh</span>
            </div>
            <div className="mt-1.5 text-[12.5px] font-semibold text-emerald-700 tabular-nums">
              {lifetimeHeadlineSavingsFormatted} saved total
            </div>
          </div>

          <div className="flex items-center justify-between text-[11.5px] font-medium text-slate-500 pt-1">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Leaf className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{lifetimeHeadlineEnv.co2Kg} kg CO₂ offset</span>
            </span>
            <span className="text-slate-400 tabular-nums shrink-0">
              {snap.config.capacityKwp.toFixed(2)} kWp
            </span>
          </div>
        </article>
      </section>
    </div>
  );
};
