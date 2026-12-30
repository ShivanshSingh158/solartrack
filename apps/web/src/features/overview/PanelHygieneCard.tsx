import React, { useState } from 'react';
import { ArrowUpRight, Calendar, ChevronDown, Droplets, X } from 'lucide-react';
import type { IstClockParts, SolarIntelligenceReport } from '@solar-track/core';

interface PanelHygieneCardProps {
  report: SolarIntelligenceReport | null;
  currentSurfaceLossPct: number;
  pm10Real: number;
  dustReal: number;
  usAqiReal: number;
  weatherAod?: number | null;
  istNow: IstClockParts;
  plantCommissioningYmd: string;
  isCleaningSaving: boolean;
  onLogWash: (targetDateYmd?: string, note?: string, targetStationId?: string) => Promise<boolean>;
  onOpenIntelligenceModal: () => void;
  washTargets?: Array<{
    stationId: string;
    plantName: string;
    cleanlinessScorePct: number;
    powerLossPct: number;
    needsWash: boolean;
  }>;
  activeContext?: string;
}

export const PanelHygieneCard: React.FC<PanelHygieneCardProps> = ({
  report,
  currentSurfaceLossPct,
  pm10Real: _pm10Real,
  dustReal: _dustReal,
  usAqiReal,
  weatherAod: _weatherAod,
  istNow,
  plantCommissioningYmd,
  isCleaningSaving,
  onLogWash,
  onOpenIntelligenceModal,
  washTargets = [],
  activeContext = 'combined',
}) => {
  const [isWashPopoverOpen, setIsWashPopoverOpen] = useState(false);
  const [washDateInput, setWashDateInput] = useState<string>(() => istNow.ymd);
  const [selectedWashTargetId, setSelectedWashTargetId] = useState<string>('combined');

  const isMultiWash = washTargets.length >= 2 && activeContext === 'combined';

  const soiling = report?.soiling ?? null;
  const surfaceLossPct = soiling?.surfaceLossPct ?? currentSurfaceLossPct;
  const actionState = soiling?.actionState ?? 'CLEAN';
  const aqiVal = Math.round(soiling?.currentSnapshot.usAqi ?? usAqiReal);

  const handleSubmitWash = async (targetDate?: string, note?: string) => {
    const sid = isMultiWash ? selectedWashTargetId : activeContext;
    const ok = await onLogWash(targetDate, note, sid);
    if (ok) setIsWashPopoverOpen(false);
  };

  const cleanScorePct = Math.max(0, Math.min(100, Math.round(100 - surfaceLossPct)));

  return (
    <article className="ux-surface-card p-5 sm:p-6 flex flex-col justify-between space-y-4 relative">
      {/* Header: Unified clean title & Log Wash button */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-2xl bg-sky-500/10 flex items-center justify-center text-sky-600 shrink-0">
            <Droplets className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[14.5px] font-bold text-slate-900 tracking-tight truncate">
              Panel Cleanliness
            </h3>
            <p className="text-[11px] text-slate-400 font-medium truncate">
              {soiling?.lastClean
                ? `Washed ${soiling.lastClean.shortLabel} (${soiling.lastClean.daysAgo}d ago)`
                : 'Awaiting wash log'}
            </p>
          </div>
        </div>

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setIsWashPopoverOpen((prev) => !prev)}
            disabled={isCleaningSaving}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 rounded-full border border-slate-200/80 transition cursor-pointer"
          >
            <Calendar className="w-3.5 h-3.5 text-slate-500" />
            <span>{isCleaningSaving ? 'Saving...' : 'Log Wash'}</span>
          </button>

          {isWashPopoverOpen && (
            <div className="absolute right-0 top-full mt-2 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 p-3.5 z-30 space-y-2.5 animate-in fade-in zoom-in-95 duration-100">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">Record Panel Cleaning</span>
                <button
                  type="button"
                  onClick={() => setIsWashPopoverOpen(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {isMultiWash && (
                <div className="space-y-1">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase block">
                    Which Panels Were Washed?
                  </span>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedWashTargetId('combined')}
                      className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                        selectedWashTargetId === 'combined'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      Both Roofs
                    </button>
                    {washTargets.map((wt) => (
                      <button
                        key={wt.stationId}
                        type="button"
                        onClick={() => setSelectedWashTargetId(wt.stationId)}
                        className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer truncate max-w-[110px] ${
                          selectedWashTargetId === wt.stationId
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                        title={wt.plantName}
                      >
                        {wt.plantName}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={() => handleSubmitWash(istNow.ymd, 'Washed panels today')}
                disabled={isCleaningSaving}
                className="w-full py-1.5 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer shadow-2xs"
              >
                ✓ Mark Washed Today ({istNow.shortLabel})
              </button>
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <span className="text-[10px] font-semibold text-slate-400 uppercase block">
                  Or Backdate Previous Date
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={washDateInput}
                    min={plantCommissioningYmd}
                    max={istNow.ymd}
                    onChange={(e) => setWashDateInput(e.target.value)}
                    className="flex-1 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleSubmitWash(washDateInput)}
                    disabled={isCleaningSaving || !washDateInput}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Hero Cleanliness Score + Micro Track */}
      <div className="space-y-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl sm:text-[34px] font-extrabold text-slate-900 tabular-nums tracking-tight leading-none">
              {cleanScorePct}%
            </span>
            <span className="text-xs font-bold text-emerald-700">Clean</span>
          </div>
          <span className="text-[11.5px] font-semibold text-slate-500 tabular-nums">
            -{surfaceLossPct.toFixed(1)}% dust loss
          </span>
        </div>

        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              actionState === 'WASH_NOW' ? 'bg-amber-500' : 'bg-sky-500'
            }`}
            style={{ width: `${cleanScorePct}%` }}
          />
        </div>

        <div className="flex items-center gap-2 text-[12px] font-medium text-slate-600 pt-0.5">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              actionState === 'WASH_NOW' ? 'bg-rose-500' : 'bg-emerald-500'
            }`}
          />
          <span className="truncate">
            {soiling?.actionHeadline || 'Normal dust level · Next wash in ~5 days'}
          </span>
        </div>
      </div>

      {/* Progressive Disclosure for technical soiling chemistry */}
      <details className="ux-disclosure rounded-2xl bg-slate-50/70 px-3.5 py-2.5 text-xs">
        <summary className="flex items-center justify-between font-semibold text-slate-600 hover:text-slate-900">
          <span>Dust &amp; Rain Details (AQI {aqiVal})</span>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 ux-disclosure-chevron" />
        </summary>
        <div className="mt-2.5 pt-2.5 border-t border-slate-200/70 space-y-2 text-[11.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Dew &amp; Grime Bond</span>
            <span className="font-bold text-slate-800 tabular-nums">
              {soiling?.statsSinceWash?.dewNightsCount
                ? `${soiling.statsSinceWash.dewNightsCount} dew nights · ${soiling.stickyFilmActive ? 'Cemented film' : 'Loose layer'}`
                : soiling?.stickyFilmActive
                  ? 'Cemented grime film'
                  : 'Dry loose layer'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Wash Timing</span>
            <span className="font-bold text-slate-800 tabular-nums text-right">
              {soiling?.incomingRainHold
                ? `Rain ${soiling.incomingRainHold.shortLabel} (~${soiling.incomingRainHold.rainMm.toFixed(1)} mm) · Hold`
                : soiling?.estimatedNextWashLabel
                  ? `Next ~${soiling.estimatedNextWashLabel}`
                  : 'Rinse before 07:30 AM'}
            </span>
          </div>
        </div>
      </details>

      {/* Bottom Audit Link */}
      {report && (
        <button
          type="button"
          onClick={onOpenIntelligenceModal}
          className="w-full py-2.5 px-4 rounded-2xl bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 hover:text-slate-900 transition flex items-center justify-between cursor-pointer group"
        >
          <span>7-Day Performance &amp; Weather Audit</span>
          <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 transition" />
        </button>
      )}
    </article>
  );
};
