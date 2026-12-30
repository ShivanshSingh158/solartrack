import React, { useState } from 'react';
import { AlertTriangle, BellRing, CheckCircle2, ChevronDown, Droplets, KeyRound, ShieldAlert } from 'lucide-react';
import type { FleetActiveIncident } from '../../shared/api/solarApi';

interface FleetIncidentBannerProps {
  incidents: FleetActiveIncident[];
  onInspectHealth: (stationId?: string) => void;
  onInspectSettings: (stationId?: string) => void;
  onQuickLogWash?: (stationId: string) => void;
}

/**
 * Compact, self-clearing active notice strip ("Come & Go"): renders at most one
 * single-row pill strip above the fold so multiple alerts never stack or push content down,
 * expanding cleanly on demand when additional notices exist.
 */
export const FleetIncidentBanner: React.FC<FleetIncidentBannerProps> = ({
  incidents,
  onInspectHealth,
  onInspectSettings,
  onQuickLogWash,
}) => {
  const [expanded, setExpanded] = useState(false);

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

  const primary = incidents[0];
  const extraCount = incidents.length - 1;

  const renderNoticeRow = (inc: FleetActiveIncident, isTopBar: boolean) => {
    const isCritical = inc.severity === 'critical';
    const isWash = inc.type === 'PANEL_WASH_NEEDED';
    const isAuth = inc.type === 'AUTH_EXPIRED';

    const dotClass = isCritical
      ? 'bg-rose-500'
      : isWash
        ? 'bg-sky-500'
        : 'bg-amber-500';

    const surfaceClass = isCritical
      ? 'bg-rose-50/90 border-rose-200/80 text-rose-950'
      : isWash
        ? 'bg-sky-50/90 border-sky-200/80 text-sky-950'
        : 'bg-amber-50/85 border-amber-200/80 text-amber-950';

    const IconComponent = isCritical
      ? ShieldAlert
      : isWash
        ? Droplets
        : isAuth
          ? KeyRound
          : AlertTriangle;

    return (
      <div
        key={inc.incidentId}
        className={`rounded-2xl border px-3.5 py-2 flex items-center justify-between gap-2.5 shadow-2xs transition-all ${surfaceClass}`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} aria-hidden="true" />
          <IconComponent className="w-3.5 h-3.5 shrink-0 opacity-80" />
          <div className="min-w-0 flex items-baseline gap-2 flex-wrap">
            <span className="text-[12px] font-bold tracking-tight truncate">
              {inc.plantName ? `${inc.plantName} · ` : ''}
              {inc.title}
            </span>
            <span className="hidden md:inline text-[11.5px] font-medium opacity-80 truncate">
              {inc.body}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isWash && onQuickLogWash && inc.stationId ? (
            <button
              type="button"
              onClick={() => onQuickLogWash(inc.stationId)}
              className="px-2.5 py-1 rounded-full bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
            >
              <CheckCircle2 className="w-3 h-3" />
              Wash
            </button>
          ) : isAuth ? (
            <button
              type="button"
              onClick={() => onInspectSettings(inc.stationId)}
              className="px-2.5 py-1 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
            >
              <BellRing className="w-3 h-3" />
              Reconnect
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onInspectHealth(inc.stationId)}
              className="px-2.5 py-1 rounded-full bg-white/90 hover:bg-white border border-black/10 text-[11px] font-bold cursor-pointer transition"
            >
              Check
            </button>
          )}

          {isTopBar && extraCount > 0 && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className="px-2 py-1 rounded-full bg-white/75 hover:bg-white border border-black/10 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
            >
              <span>+{extraCount}</span>
              <ChevronDown
                className={`w-3 h-3 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <section
      role="region"
      aria-label="Active solar system alerts"
      className="max-w-[1600px] mx-auto w-full px-4 sm:px-6 lg:px-7 mb-2.5 space-y-1.5"
    >
      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {renderNoticeRow(primary, true)}

      {expanded && incidents.slice(1).map((inc) => renderNoticeRow(inc, false))}
    </section>
  );
};
