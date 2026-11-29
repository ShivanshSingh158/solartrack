import React, { useId } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Cpu, Thermometer, Zap } from 'lucide-react';
import type { FleetHealthPayload } from '../../shared/api/solarApi';

interface FleetHealthMatrixCardProps {
  fleetHealth: FleetHealthPayload | null;
  activeStationId: string;
  onSelectStation: (stationId: string) => void;
}

/**
 * Side-by-side 2-by-2 System Health & Check Comparison Card + Plant-Tagged Alarms.
 */
export const FleetHealthMatrixCard: React.FC<FleetHealthMatrixCardProps> = ({
  fleetHealth,
  activeStationId,
  onSelectStation,
}) => {
  const headingId = useId();
  const records = fleetHealth?.plantsHealth || [];
  if (records.length < 2) return null;

  const alarms = fleetHealth?.combinedAlarms || [];

  return (
    <section
      aria-labelledby={headingId}
      className="apple-glass-static rounded-3xl p-4 sm:p-5 space-y-4 border border-slate-200/80"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-700 shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h3 id={headingId} className="text-[14.5px] font-extrabold text-slate-900 tracking-tight">
              2-by-2 Inverter Health Check ({fleetHealth?.fleetSummary.onlineCount}/{fleetHealth?.fleetSummary.totalInverters} Online)
            </h3>
            <p className="text-[11.5px] text-slate-500 font-medium">
              Compare conversion efficiency, grid voltage/frequency, temperatures, and 14-day packet logs
            </p>
          </div>
        </div>
      </div>

      {/* 2-by-2 Health Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {records.map((rec, idx) => {
          const isInspected = activeStationId === rec.stationId;
          return (
            <div
              key={rec.stationId}
              className={`rounded-2xl p-4 border transition-all space-y-3 ${
                isInspected
                  ? 'bg-white border-emerald-400 ring-2 ring-emerald-500/15 shadow-xs'
                  : 'bg-white/85 border-slate-200/90'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10.5px] font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      ID {idx + 1} · {rec.capacityKwp.toFixed(1)} kW
                    </span>
                    <span
                      className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full border ${
                        rec.isOnline
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      {rec.statusLabel || rec.inverter.status}
                    </span>
                  </div>
                  <h4 className="text-[14px] font-extrabold text-slate-900 mt-1 truncate">
                    {rec.plantName}
                  </h4>
                  <p className="text-[11px] text-slate-400 truncate">
                    {rec.inverter.model} {rec.inverter.deviceSN ? `· SN ${rec.inverter.deviceSN}` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectStation(rec.stationId)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer transition shrink-0 ${
                    isInspected
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                  }`}
                >
                  {isInspected ? 'Inspecting Below' : 'Inspect Details'}
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2">
                  <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center justify-center gap-1">
                    <Zap className="w-3 h-3" /> Eff
                  </div>
                  <div className="text-[13px] font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {rec.inverter.efficiencyPct != null ? `${rec.inverter.efficiencyPct}%` : '--'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2">
                  <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center justify-center gap-1">
                    <Thermometer className="w-3 h-3" /> Temp
                  </div>
                  <div className="text-[13px] font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {rec.inverter.temperatureC != null ? `${rec.inverter.temperatureC}°C` : '--'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Grid</div>
                  <div className="text-[12.5px] font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {rec.grid.voltageV != null ? `${Math.round(rec.grid.voltageV)}V` : '--'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2">
                  <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center justify-center gap-1">
                    <Cpu className="w-3 h-3" /> MPPT
                  </div>
                  <div className="text-[12.5px] font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {rec.mppt.length} strings
                  </div>
                </div>
              </div>

              {/* 14-Day Packet Connection Bar */}
              <div className="pt-1">
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-500 mb-1">
                  <span>14-Day Connection History</span>
                  <span>
                    Isolation: {rec.thermalSafety?.isoStatus || 'Monitoring'}
                  </span>
                </div>
                <div className="grid grid-cols-14 gap-1">
                  {rec.sync14Days.slice(-14).map((d) => {
                    const bg =
                      d.status === 'complete'
                        ? 'bg-emerald-500'
                        : d.status === 'recovered'
                        ? 'bg-sky-500'
                        : d.status === 'pending'
                        ? 'bg-amber-400'
                        : 'bg-slate-200';
                    return (
                      <div
                        key={d.ymd}
                        title={`${d.shortLabel}: ${d.kwh} kWh (${d.status})`}
                        className={`h-2.5 rounded-sm ${bg}`}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Combined Fault / Grid-Cut Feed */}
      <div className="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3.5 space-y-2">
        <div className="text-[11.5px] font-extrabold text-slate-800 flex items-center justify-between">
          <span>Recent Faults & Grid Events Across Both IDs</span>
          <span className="text-[11px] font-semibold text-slate-500">
            {alarms.length === 0 ? 'All Clear' : `${alarms.length} recorded`}
          </span>
        </div>
        {alarms.length === 0 ? (
          <div className="text-[12px] text-emerald-800 font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            Both inverters report normal operation with zero active faults.
          </div>
        ) : (
          <div className="space-y-1.5">
            {alarms.slice(0, 6).map((al, i) => (
              <div
                key={`${al.stationId}-${i}`}
                className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] bg-white rounded-xl px-3 py-2 border border-slate-200/70"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 font-bold text-slate-700 text-[10.5px]">
                    {al.plantName}
                  </span>
                  <span className="font-semibold text-slate-800 truncate">{al.content}</span>
                </div>
                <span className="text-slate-400 font-medium tabular-nums shrink-0">{al.time}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
