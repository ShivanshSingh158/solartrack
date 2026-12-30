import React, { useId } from 'react';
import { ArrowRight, CheckCircle2, Droplets, GitCompareArrows } from 'lucide-react';
import type { FleetOverviewPayload } from '../../shared/api/solarApi';

interface FleetOverviewCompareMatrixProps {
  overview: FleetOverviewPayload;
  activeContext: string;
  onSelectContext: (context: string) => void;
  onLogWashForStation?: (stationId: string) => void;
}

/**
 * 2-by-2 Fleet Overview Comparison Grid & Responsive Summary Table.
 * Strictly visible only when 2+ solar IDs/plants are connected.
 */
export const FleetOverviewCompareMatrix: React.FC<FleetOverviewCompareMatrixProps> = ({
  overview,
  activeContext,
  onSelectContext,
  onLogWashForStation,
}) => {
  const tableTitleId = useId();
  const plants = overview.plantsBreakdown || [];
  if (plants.length < 2) return null;

  return (
    <section
      aria-labelledby={tableTitleId}
      className="ux-surface-card p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-2xl bg-emerald-500/10 flex items-center justify-center text-emerald-700 shrink-0">
            <GitCompareArrows className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 id={tableTitleId} className="text-[15px] font-bold text-slate-900 tracking-tight">
              Panel 1 vs Panel 2 — Fleet Snapshot
            </h3>
            <p className="text-[11.5px] text-slate-400 font-medium">
              Live output, today yield per kWp, and panel cleanliness side-by-side
            </p>
          </div>
        </div>

        {activeContext !== 'combined' && (
          <button
            type="button"
            onClick={() => onSelectContext('combined')}
            className="px-3.5 py-1.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[11.5px] font-bold cursor-pointer transition shadow-2xs"
          >
            All Systems
          </button>
        )}
      </div>

      {/* 2-by-2 Side-by-Side Tiles (uxpeak Gestalt grouping, zero layout-shift borders) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {plants.map((p, idx) => {
          const isFocused = activeContext === p.stationId;
          const accentDot = idx === 0 ? 'bg-emerald-500' : 'bg-sky-500';
          const accentText = idx === 0 ? 'text-emerald-700' : 'text-sky-700';

          return (
            <article
              key={p.stationId}
              className={`rounded-2xl p-4 sm:p-5 border transition-all flex flex-col justify-between gap-4 ${
                isFocused
                  ? 'bg-white border-emerald-500/60 ring-2 ring-emerald-500/15 shadow-xs'
                  : 'bg-slate-50/60 border-slate-200/70 hover:bg-white'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                    <span className={`w-2 h-2 rounded-full ${accentDot}`} />
                    <span>
                      ID {idx + 1} · {p.capacityKwp.toFixed(2)} kWp · {p.statusLabel || (p.isOnline ? 'Live' : 'Standby')}
                    </span>
                    {p.setupStatus && !p.setupStatus.isFullyConfigured && (
                      <span className="text-amber-700">· Setup needed</span>
                    )}
                  </div>
                  <h4 className="text-[16px] font-extrabold text-slate-900 mt-1 truncate tracking-tight">
                    {p.plantName}
                  </h4>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">
                    Synced {p.lastUpdateDate}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <div className={`text-[24px] font-black tabular-nums leading-none ${accentText}`}>
                    {p.liveKw.toFixed(2)}
                    <span className="text-[11.5px] font-semibold text-slate-400 ml-1">kW</span>
                  </div>
                  <div className="text-[11px] font-medium text-slate-400 tabular-nums mt-1">
                    Exp {Number(p.expectedNowKw ?? 0).toFixed(2)} kW
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-200/60">
                <div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Today</div>
                  <div className="text-[14px] font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {p.todayKwh.toFixed(1)} kWh
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Saved</div>
                  <div className="text-[14px] font-extrabold text-emerald-700 tabular-nums mt-0.5">
                    ₹{Number(p.todaySavingsInr ?? 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Cleanliness</div>
                  <div
                    className={`text-[14px] font-extrabold tabular-nums mt-0.5 ${
                      p.needsWash ? 'text-amber-700' : 'text-slate-900'
                    }`}
                  >
                    {p.cleanlinessScorePct ?? 100}%
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                {p.washConfigured === false ? (
                  <button
                    type="button"
                    onClick={() => onLogWashForStation?.(p.stationId)}
                    className="px-3 py-1.5 rounded-full bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
                  >
                    <Droplets className="w-3.5 h-3.5 text-sky-600" />
                    Log First Wash
                  </button>
                ) : p.needsWash && onLogWashForStation ? (
                  <button
                    type="button"
                    onClick={() => onLogWashForStation(p.stationId)}
                    className="px-3 py-1.5 rounded-full bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
                  >
                    <Droplets className="w-3.5 h-3.5" />
                    Wash Due ({p.daysSinceClean ?? 0}d)
                  </button>
                ) : (
                  <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Optimal
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => onSelectContext(isFocused ? 'combined' : p.stationId)}
                  className="px-3.5 py-1.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
                >
                  <span>{isFocused ? 'Reset to All' : 'Inspect 1-by-1'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Accessible Responsive Comparison Table */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={tableTitleId}
        className="fleet-table-region fleet-table-stackable rounded-2xl border border-slate-200/80 bg-white/70"
      >
        <table className="text-[12px] text-left">
          <caption className="sr-only">Side-by-side fleet plant output and efficiency metrics</caption>
          <thead>
            <tr className="border-b border-slate-200/80 text-[10.5px] font-bold text-slate-500 uppercase">
              <th scope="col" className="px-3.5 py-2.5">System</th>
              <th scope="col" className="px-3 py-2.5 text-right">Live kW</th>
              <th scope="col" className="px-3 py-2.5 text-right">Today kWh</th>
              <th scope="col" className="px-3 py-2.5 text-right">Month kWh</th>
              <th scope="col" className="px-3 py-2.5 text-right">Lifetime kWh</th>
              <th scope="col" className="px-3 py-2.5 text-right">Output/kW</th>
              <th scope="col" className="px-3 py-2.5 text-right">Sun Match</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {plants.map((p) => (
              <tr key={p.stationId} className="hover:bg-slate-50/70">
                <th scope="row" className="px-3.5 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                  {p.plantName} ({p.capacityKwp.toFixed(1)} kW)
                </th>
                <td data-col-label="Live kW" className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900">
                  {p.liveKw.toFixed(2)} kW
                </td>
                <td data-col-label="Today kWh" className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900">
                  {p.todayKwh.toFixed(1)}
                </td>
                <td data-col-label="Month kWh" className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-700">
                  {p.monthKwh.toFixed(1)}
                </td>
                <td data-col-label="Lifetime kWh" className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-700">
                  {p.lifetimeKwh.toLocaleString('en-IN')}
                </td>
                <td data-col-label="Output/kW" className="px-3 py-2.5 text-right font-bold tabular-nums text-emerald-700">
                  {Number(p.specificYieldToday ?? 0).toFixed(2)}
                </td>
                <td data-col-label="Sun Match" className="px-3 py-2.5 text-right font-bold tabular-nums text-sky-700">
                  {p.performanceRatioPct ? `${p.performanceRatioPct}%` : 'Standby'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
