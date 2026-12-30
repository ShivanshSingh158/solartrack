import React from 'react';
import { Clock, Sun, CloudSun } from 'lucide-react';
import type { CanonicalSolarSnapshot, SolarIntelligenceReport } from '@solar-track/core';

interface TomorrowOutlookCardProps {
  report: SolarIntelligenceReport | null;
  snap: CanonicalSolarSnapshot;
  tomorrowShortLabel: string;
  tomorrowYieldEst: number;
  tomorrowSunshineHours: number;
  tomorrowMinTemp: number;
  tomorrowMaxTemp: number;
}

export const TomorrowOutlookCard: React.FC<TomorrowOutlookCardProps> = ({
  report,
  snap,
  tomorrowShortLabel,
  tomorrowYieldEst,
  tomorrowSunshineHours,
  tomorrowMinTemp,
  tomorrowMaxTemp,
}) => {
  const tmrw = report?.tomorrowOutlook ?? null;
  const peekDays = report?.extendedForecast?.slice(1, 4) ?? [];
  const tmrwKwh = tmrw ? tmrw.asIsExpectedKwh : snap?.tomorrow.expectedKwh ?? tomorrowYieldEst;
  const tmrwSunHrs = tmrw ? tmrw.sunshineHours : snap?.tomorrow.sunshineHours ?? tomorrowSunshineHours;
  const tempRangeStr = snap
    ? `${snap.tomorrow.tempMinFormatted.replace(/°[CF]$/, '')}° – ${snap.tomorrow.tempMaxFormatted}`
    : `${tomorrowMinTemp.toFixed(1)}° – ${tomorrowMaxTemp.toFixed(1)}°C`;

  const peakDayKwh = Math.max(1, ...peekDays.map((d) => d.asIsExpectedKwh));

  return (
    <article className="ux-surface-card p-5 sm:p-6 flex-1 flex flex-col justify-between space-y-4">
      {/* Header: Unified clean title & day label */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-600 shrink-0">
            <Sun className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[14.5px] font-bold text-slate-900 tracking-tight truncate">
              Tomorrow&apos;s Outlook
            </h3>
            <p className="text-[11px] text-slate-400 font-medium truncate">
              {tmrw ? `${tmrw.shortLabel} · ${tmrw.condition}` : tomorrowShortLabel}
            </p>
          </div>
        </div>

        <span className="text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">
          {tmrwSunHrs.toFixed(1)}h sun · {tempRangeStr}
        </span>
      </div>

      {/* Hero Forecast Metric + Compact Appliance Window */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-1.5">
          <span className="text-3xl sm:text-[34px] font-extrabold text-slate-900 tabular-nums tracking-tight leading-none">
            ~{tmrwKwh.toFixed(1)}
          </span>
          <span className="text-xs font-semibold text-slate-400">kWh est.</span>
        </div>

        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50/90 text-amber-950 text-[11.5px] font-bold tabular-nums shrink-0">
          <Clock className="w-3.5 h-3.5 text-amber-600" />
          <span>
            Peak {tmrw?.peakWindowStart && tmrw?.peakWindowEnd
              ? `${tmrw.peakWindowStart} – ${tmrw.peakWindowEnd}`
              : '09:16 AM – 02:41 PM'}
          </span>
        </span>
      </div>

      {/* Concise Contextual Subline */}
      <div className="text-[12px] font-medium text-slate-500 flex items-center justify-between gap-2">
        <span className="truncate">
          {tmrw
            ? `Heavy loads best during midday window (${tmrw.rainProbPct}% rain chance)`
            : 'Best window to run heavy appliances on solar'}
        </span>
        {tmrw && (
          <span className="font-semibold text-slate-600 tabular-nums shrink-0">
            ~{tmrw.peakKw.toFixed(1)} kW peak
          </span>
        )}
      </div>

      {/* 3-Day Visual Horizon (uxpeak relative mini-bars) */}
      {peekDays.length > 0 && (
        <div className="pt-2 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
              3-Day Horizon
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {peekDays.map((d) => {
              const fillPct = Math.max(18, Math.min(100, Math.round((d.asIsExpectedKwh / peakDayKwh) * 100)));
              return (
                <div
                  key={d.ymd}
                  className="p-3 rounded-2xl bg-slate-50/80 flex flex-col justify-between space-y-2"
                >
                  <div className="flex items-center justify-between gap-1 text-[11.5px] font-bold text-slate-700 truncate">
                    <span>{d.shortLabel}</span>
                    <CloudSun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  </div>
                  <div className="text-[15px] font-extrabold text-slate-900 tabular-nums leading-none">
                    ~{d.asIsExpectedKwh.toFixed(1)}
                    <span className="text-[10px] font-semibold text-slate-400 ml-0.5">kWh</span>
                  </div>
                  <div className="h-1 rounded-full bg-slate-200/70 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-amber-400"
                      style={{ width: `${fillPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
};
