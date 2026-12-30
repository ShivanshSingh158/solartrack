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
      className="ux-surface-card p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-2xl bg-emerald-500/10 flex items-center justify-center text-emerald-700 shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h3 id={headingId} className="text-[15px] font-bold text-slate-900 tracking-tight">
              Side-by-Side Health Check · {fleetHealth?.fleetSummary.onlineCount}/{fleetHealth?.fleetSummary.totalInverters} Online
            </h3>
            <p className="text-[11.5px] text-slate-400 font-medium">
              Conversion efficiency, thermal headroom, grid voltage, and 14-day packet continuity
            </p>
          </div>
        </div>
      </div>

      {/* 2-by-2 Health Comparison Cards (Clean Gestalt cards) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {records.map((rec, idx) => {
          const isInspected = activeStationId === rec.stationId;
          const accentDot = idx === 0 ? 'bg-emerald-500' : 'bg-sky-500';
          return (
            <article
              key={rec.stationId}
              className={`rounded-2xl p-4 sm:p-5 border transition-all space-y-4 ${
                isInspected
                  ? 'bg-white border-emerald-500/60 ring-2 ring-emerald-500/15 shadow-xs'
                  : 'bg-slate-50/60 border-slate-200/70 hover:bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                    <span className={`w-2 h-2 rounded-full ${accentDot}`} />
                    <span>
                      ID {idx + 1} · {rec.capacityKwp.toFixed(1)} kWp · {rec.statusLabel || rec.inverter.status}
                    </span>
                  </div>
                  <h4 className="text-[15px] font-extrabold text-slate-900 mt-1 truncate tracking-tight">
                    {rec.plantName}
                  </h4>
                  <p className="text-[11px] text-slate-400 truncate">
                    {rec.inverter.model} {rec.inverter.deviceSN ? `· SN ${rec.inverter.deviceSN}` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectStation(rec.stationId)}
                  className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold cursor-pointer transition shrink-0 ${
                    isInspected
                      ? 'bg-emerald-700 text-white'
                      : 'bg-white hover:bg-slate-100 border border-slate-200 text-slate-800'
                  }`}
                >
                  {isInspected ? 'Inspecting' : 'Inspect'}
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2 pt-3 border-t border-slate-200/60 text-center">
                <div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center justify-center gap-1">
                    <Zap className="w-3 h-3" /> Eff
                  </div>
                  <div className="text-[14px] font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {rec.inverter.efficiencyPct != null ? `${rec.inverter.efficiencyPct}%` : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center justify-center gap-1">
                    <Thermometer className="w-3 h-3" /> Temp
                  </div>
                  <div className="text-[14px] font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {rec.inverter.temperatureC != null ? `${rec.inverter.temperatureC}°C` : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Grid</div>
                  <div className="text-[14px] font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {rec.grid.voltageV != null ? `${Math.round(rec.grid.voltageV)}V` : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center justify-center gap-1">
                    <Cpu className="w-3 h-3" /> MPPT
                  </div>
                  <div className="text-[14px] font-extrabold text-slate-900 tabular-nums mt-0.5">
                    {rec.mppt.length}
                  </div>
                </div>
              </div>

              {/* 14-Day Packet Connection Bar */}
              <div>
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-400 mb-1.5">
                  <span>14-Day Continuity</span>
                  <span>{rec.thermalSafety?.isoStatus || 'Monitoring'}</span>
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
                        className={`h-2 rounded-full ${bg}`}
                      />
                    );
                  })}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Combined Fault Feed: single calm status line when clear, clean list only when incidents exist */}
      {alarms.length === 0 ? (
        <div className="px-4 py-2.5 rounded-full bg-emerald-50/70 text-[12px] text-emerald-800 font-semibold inline-flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Both inverters healthy with zero active faults.</span>
        </div>
      ) : (
        <div className="rounded-2xl bg-amber-50/70 border border-amber-200/70 p-4 space-y-2">
          <div className="text-[12px] font-bold text-amber-950 flex items-center justify-between">
            <span>Recent Faults &amp; Grid Events Across Both IDs</span>
            <span className="text-[11px] font-semibold text-amber-800">{alarms.length} recorded</span>
          </div>
          <div className="space-y-1.5">
            {alarms.slice(0, 6).map((al, i) => (
              <div
                key={`${al.stationId}-${i}`}
                className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] bg-white rounded-xl px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="font-bold text-slate-700">{al.plantName}:</span>
                  <span className="font-medium text-slate-800 truncate">{al.content}</span>
                </div>
                <span className="text-slate-400 font-medium tabular-nums shrink-0">{al.time}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
