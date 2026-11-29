import React from 'react';
import { AlertTriangle, BellRing, CheckCircle2, Droplets, KeyRound, ShieldAlert } from 'lucide-react';
import type { FleetActiveIncident } from '../../shared/api/solarApi';

interface FleetIncidentBannerProps {
  incidents: FleetActiveIncident[];
  onInspectHealth: (stationId?: string) => void;
  onInspectSettings: (stationId?: string) => void;
  onQuickLogWash?: (stationId: string) => void;
}

/**
 * Self-clearing active incident banner ("Come & Go"): automatically appears when an issue
 * opens via server state/SSE and vanishes cleanly as soon as the issue resolves.
 */
export const FleetIncidentBanner: React.FC<FleetIncidentBannerProps> = ({
  incidents,
  onInspectHealth,
  onInspectSettings,
  onQuickLogWash,
}) => {
  const liveAnnouncement =
    incidents.length === 0
      ? 'All solar systems are clear with zero active incidents.'
      : `Alert for ${incidents[0].plantName || 'Solar System'}: ${incidents[0].title}. ${incidents[0].body}`;

  if (!incidents || incidents.length === 0) {
    return (
      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>
    );
  }

  return (
    <section
      role="region"
      aria-label="Active solar system alerts"
      className="max-w-[1600px] mx-auto w-full px-4 sm:px-6 lg:px-7 mb-3 space-y-2"
    >
      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {incidents.map((inc) => {
        const isCritical = inc.severity === 'critical';
        const isWash = inc.type === 'PANEL_WASH_NEEDED';
        const isAuth = inc.type === 'AUTH_EXPIRED';

        const palette = isCritical
          ? 'bg-rose-50/95 border-rose-200/90 text-rose-950'
          : isWash
          ? 'bg-sky-50/95 border-sky-200/90 text-sky-950'
          : 'bg-amber-50/95 border-amber-200/90 text-amber-950';

        const IconComponent = isCritical
          ? ShieldAlert
          : isWash
          ? Droplets
          : isAuth
          ? KeyRound
          : AlertTriangle;

        const openedTime = inc.openedAtIso
          ? new Date(inc.openedAtIso).toLocaleTimeString('en-IN', {
              hour: 'numeric',
              minute: '2-digit',
              hour12: true,
              timeZone: 'Asia/Kolkata',
            })
          : null;

        return (
          <div
            key={inc.incidentId}
            className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs transition-all animate-in fade-in duration-200 ${palette}`}
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-xl bg-white/85 border border-black/5 flex items-center justify-center shrink-0">
                <IconComponent className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-white/80 border border-black/10">
                    {inc.plantName || 'Solar System'}
                  </span>
                  <span className="text-[13px] font-extrabold tracking-tight">{inc.title}</span>
                  {openedTime && (
                    <span className="text-[11px] font-semibold opacity-75">Since {openedTime}</span>
                  )}
                </div>
                <p className="text-[12px] font-medium opacity-90 mt-0.5 leading-snug">{inc.body}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isWash && onQuickLogWash && inc.stationId && (
                <button
                  type="button"
                  onClick={() => onQuickLogWash(inc.stationId)}
                  className="px-3 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Mark Washed
                </button>
              )}
              {isAuth ? (
                <button
                  type="button"
                  onClick={() => onInspectSettings(inc.stationId)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  Reconnect Account
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onInspectHealth(inc.stationId)}
                  className="px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-black/10 text-[11.5px] font-bold cursor-pointer shadow-2xs transition"
                >
                  Inspect Health
                </button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
};
