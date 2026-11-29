import React, { useId } from 'react';
import { AlertCircle, Coins, PieChart } from 'lucide-react';
import type { FleetSavingsPayload } from '../../shared/api/solarApi';

interface FleetSavingsSplitCardProps {
  fleetSavings: FleetSavingsPayload | null;
  onConfigureStation?: (stationId: string) => void;
}

const formatInr = (n: number | null | undefined) =>
  `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

/**
 * Combined Fleet "One Data" Financial Scorecard + Panel 1 vs Panel 2 Contribution Split.
 */
export const FleetSavingsSplitCard: React.FC<FleetSavingsSplitCardProps> = ({
  fleetSavings,
  onConfigureStation,
}) => {
  const tableId = useId();
  const rows = fleetSavings?.plantsContribution || [];
  if (!fleetSavings || rows.length < 2) return null;
  const isPartial = Boolean(fleetSavings.payback?.partialSetup);
  const pendingNames = (fleetSavings.payback?.pendingFinancialPlants || []).map((p) => p.plantName).join(', ');

  return (
    <section
      aria-labelledby={tableId}
      className="apple-glass-static rounded-3xl p-4 sm:p-5 space-y-4 border border-slate-200/80"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-700 shrink-0">
            <PieChart className="w-4 h-4" />
          </div>
          <div>
            <h3 id={tableId} className="text-[14.5px] font-extrabold text-slate-900 tracking-tight">
              Combined Fleet Savings & System Contribution Split
            </h3>
            <p className="text-[11.5px] text-slate-500 font-medium">
              Unified returns across all connected meters, plus each rooftop&apos;s share
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-bold">
          <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 inline-flex items-center gap-1.5">
            <Coins className="w-3.5 h-3.5" />
            Fleet Saved: {formatInr(fleetSavings.savings.lifetimeInr)}
          </span>
          {fleetSavings.payback.lcoeInrPerKwh != null && (
            <span className="px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800">
              Solar Cost: ₹{fleetSavings.payback.lcoeInrPerKwh.toFixed(2)}/unit
            </span>
          )}
          {fleetSavings.payback.estimatedYears != null && (
            <span className="px-3 py-1 rounded-full bg-sky-50 border border-sky-200 text-sky-900">
              Combined Payback: {fleetSavings.payback.estimatedYears} yrs
            </span>
          )}
        </div>
      </div>

      {/* Unified KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white/90 border border-slate-200/80 p-3">
          <div className="text-[10.5px] font-bold text-slate-400 uppercase">Today Combined</div>
          <div className="text-[18px] font-black text-slate-900 tabular-nums mt-0.5">
            {formatInr(fleetSavings.savings.todayInr)}
          </div>
        </div>
        <div className="rounded-2xl bg-white/90 border border-slate-200/80 p-3">
          <div className="text-[10.5px] font-bold text-slate-400 uppercase">This Month</div>
          <div className="text-[18px] font-black text-emerald-700 tabular-nums mt-0.5">
            {formatInr(fleetSavings.savings.monthInr)}
          </div>
        </div>
        <div className="rounded-2xl bg-white/90 border border-slate-200/80 p-3">
          <div className="text-[10.5px] font-bold text-slate-400 uppercase">Projected Annual</div>
          <div className="text-[18px] font-black text-slate-900 tabular-nums mt-0.5">
            {formatInr(fleetSavings.savings.projectedAnnualInr)}/yr
          </div>
        </div>
        <div className="rounded-2xl bg-white/90 border border-slate-200/80 p-3">
          <div className="text-[10.5px] font-bold text-slate-400 uppercase">10-Yr Net Profit</div>
          <div className="text-[18px] font-black text-sky-700 tabular-nums mt-0.5">
            {fleetSavings.payback.netProfit10YrInr != null
              ? formatInr(fleetSavings.payback.netProfit10YrInr)
              : '--'}
          </div>
        </div>
      </div>

      {/* Partial Setup Transparency Notice (ID 1 Configured, New ID 2 Cost Pending) */}
      {isPartial && (
        <div className="rounded-2xl bg-amber-50/90 border border-amber-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-amber-950">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              <strong>
                Payback covers {fleetSavings.payback.configuredPlantsCount}/{fleetSavings.payback.totalPlantsCount}{' '}
                configured IDs ({fleetSavings.payback.configuredSystemsLabel}).
              </strong>{' '}
              Energy Cash Saved (₹) includes both rooftops; set System Cost for{' '}
              <strong>{pendingNames || 'your new ID'}</strong> to calculate combined payback.
            </span>
          </div>
          {onConfigureStation && fleetSavings.payback.pendingFinancialPlants?.[0] && (
            <button
              type="button"
              onClick={() => onConfigureStation(fleetSavings.payback.pendingFinancialPlants![0].stationId)}
              className="px-3 py-1 rounded-full bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer shrink-0 transition"
            >
              Set Cost for {fleetSavings.payback.pendingFinancialPlants[0].plantName}
            </button>
          )}
        </div>
      )}

      {/* Side-by-Side Split Table */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={tableId}
        className="fleet-table-region fleet-table-stackable rounded-2xl border border-slate-200/80 bg-white/80"
      >
        <table className="text-[12px] text-left">
          <caption className="sr-only">Financial savings breakdown per connected system</caption>
          <thead>
            <tr className="border-b border-slate-200/80 text-[10.5px] font-bold text-slate-500 uppercase">
              <th scope="col" className="px-3.5 py-2.5">System</th>
              <th scope="col" className="px-3 py-2.5 text-right">Rate</th>
              <th scope="col" className="px-3 py-2.5 text-right">Today</th>
              <th scope="col" className="px-3 py-2.5 text-right">Month</th>
              <th scope="col" className="px-3 py-2.5 text-right">Lifetime Saved</th>
              <th scope="col" className="px-3 py-2.5 text-right">Share</th>
              <th scope="col" className="px-3 py-2.5 text-right">Payback</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, idx) => (
              <tr key={r.stationId}>
                <th scope="row" className="px-3.5 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                  ID {idx + 1}: {r.plantName} ({r.capacityKwp.toFixed(1)} kW)
                </th>
                <td data-col-label="Rate" className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-700">
                  <div>₹{r.tariffPerKwh.toFixed(2)}/unit</div>
                  {r.usingDefaultTariff && (
                    <span className="text-[10px] font-semibold text-slate-400 block">Fleet rate</span>
                  )}
                </td>
                <td data-col-label="Today" className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900">
                  {formatInr(r.todayInr)}
                </td>
                <td data-col-label="Month" className="px-3 py-2.5 text-right font-bold tabular-nums text-emerald-700">
                  {formatInr(r.monthInr)}
                </td>
                <td data-col-label="Lifetime Saved" className="px-3 py-2.5 text-right font-extrabold tabular-nums text-slate-900">
                  {formatInr(r.lifetimeInr)}
                </td>
                <td data-col-label="Share" className="px-3 py-2.5 text-right font-bold tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-14 h-2 rounded-full bg-slate-100 overflow-hidden inline-block">
                      <span
                        className={`block h-full ${idx === 0 ? 'bg-emerald-500' : 'bg-sky-500'}`}
                        style={{ width: `${Math.min(100, r.sharePct)}%` }}
                      />
                    </span>
                    {r.sharePct}%
                  </span>
                </td>
                <td data-col-label="Payback" className="px-3 py-2.5 text-right font-bold tabular-nums text-sky-700">
                  {r.financialsConfigured === false ? (
                    onConfigureStation ? (
                      <button
                        type="button"
                        onClick={() => onConfigureStation(r.stationId)}
                        className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-bold hover:bg-amber-100 cursor-pointer"
                      >
                        Set Cost
                      </button>
                    ) : (
                      <span className="text-[11px] text-amber-700 font-bold">Cost Not Set</span>
                    )
                  ) : r.estimatedYears != null ? (
                    `${r.estimatedYears} yrs`
                  ) : (
                    '--'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
