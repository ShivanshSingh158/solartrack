import React, { useMemo } from 'react';
import {
  formatINR,
  type DiscomCycleBreakdown,
  type ReconciledCashPnlDay,
  type ReconciledCashPnlSummary,
} from '@solar-track/core';

interface FinancialsCycleStageProps {
  discom: DiscomCycleBreakdown;
  cyclePnlSummary: ReconciledCashPnlSummary;
  boxWidth: number;
  hoveredDayIdx: number | null;
  onHoverDayIdx: (idx: number | null) => void;
}

/**
 * DISCOM Cycle billing view: Confirmed vs Pending Sync breakdown,
 * executive donut hub, and clean daily billing credit capsule bars.
 */
export const FinancialsCycleStage: React.FC<FinancialsCycleStageProps> = ({
  discom,
  cyclePnlSummary,
  boxWidth,
  hoveredDayIdx,
  onHoverDayIdx,
}) => {
  const isCompact = boxWidth < 520;
  const svgW = Math.max(300, boxWidth);
  const svgH = isCompact ? 250 : 292;
  const padL = isCompact ? 46 : 58;
  const padR = isCompact ? 16 : 24;
  const padT = 22;
  const padB = 34;
  const plotW = Math.max(80, svgW - padL - padR);
  const plotH = Math.max(80, svgH - padT - padB);

  // Guarantee strict chronological ascending date ordering (e.g. Day 1, 2 ... 20)
  const cycleRows: ReconciledCashPnlDay[] = useMemo(() => {
    return [...cyclePnlSummary.dailyRows].sort((a, b) => a.ymd.localeCompare(b.ymd));
  }, [cyclePnlSummary.dailyRows]);

  const count = Math.max(1, cycleRows.length);
  const colW = plotW / count;
  const barW = Math.max(6, Math.min(26, colW * 0.58));
  const maxY = Math.max(
    20,
    ...cycleRows.map((r) => Math.max(r.earnedInr + r.pendingOutageInr, r.idealPotentialInr * 0.9)),
    80,
  );
  const hoveredCycle = hoveredDayIdx !== null ? cycleRows[hoveredDayIdx] ?? null : null;

  const projTarget = Math.max(1, discom.projectedCycleInr, discom.accruedPlusPendingInr);
  const confBarPct = Math.min(100, (discom.confirmedInr / projTarget) * 100);
  const pendBarPct = Math.min(100 - confBarPct, (discom.pendingInr / projTarget) * 100);

  const remainingUnitsKwh = Math.max(
    0,
    discom.projectedCycleUnitsKwh - discom.confirmedUnitsKwh - discom.pendingUnitsKwh,
  );
  const remainingInr = Math.max(
    0,
    discom.projectedCycleInr - discom.confirmedInr - discom.pendingInr,
  );

  const pieSeriesData = useMemo(() => {
    return [
      {
        id: 'confirmed',
        value: Math.max(0.1, Number(discom.confirmedUnitsKwh.toFixed(1))),
        label: 'Confirmed Credit',
        color: '#107C41',
      },
      ...(discom.pendingUnitsKwh > 0.05
        ? [
            {
              id: 'pending',
              value: Number(discom.pendingUnitsKwh.toFixed(1)),
              label: 'Pending Sync Buffer',
              color: '#F59E0B',
            },
          ]
        : []),
      ...(remainingUnitsKwh > 0.05
        ? [
            {
              id: 'remaining',
              value: Number(remainingUnitsKwh.toFixed(1)),
              label: 'Projected Remainder',
              color: '#E2E8F0',
            },
          ]
        : []),
    ];
  }, [discom.confirmedUnitsKwh, discom.pendingUnitsKwh, remainingUnitsKwh]);

  return (
    <div className="px-4 sm:px-6 pt-3 pb-4">
      {/* Executive Billing & Energy Allocation Donut Hub */}
      <div className="mb-4 p-3.5 rounded-2xl bg-gradient-to-r from-slate-50/80 via-emerald-50/20 to-amber-50/20 border border-slate-200/70 shadow-2xs">
        <div className="flex flex-col lg:flex-row items-center justify-between gap-4">
          {/* Donut Chart (pure SVG — replaces @mui/x-charts) */}
          <div className="flex items-center gap-3.5 shrink-0">
            <div className="relative w-[130px] h-[130px] flex items-center justify-center shrink-0">
              {(() => {
                const total = Math.max(
                  0.001,
                  pieSeriesData.reduce((acc, s) => acc + Math.max(0, s.value), 0),
                );
                const radius = 51;
                const strokeWidth = 18;
                const circumference = 2 * Math.PI * radius;
                const gapPx = pieSeriesData.length > 1 ? 3 : 0;
                let offset = 0;
                return (
                  <svg width={130} height={130} viewBox="0 0 130 130" className="-rotate-90" role="img" aria-label="DISCOM energy allocation donut">
                    {pieSeriesData.map((seg) => {
                      const rawLen = (Math.max(0, seg.value) / total) * circumference;
                      const dashLen = Math.max(0, rawLen - gapPx);
                      const dashOffset = -offset;
                      offset += rawLen;
                      return (
                        <circle
                          key={seg.id}
                          cx={65}
                          cy={65}
                          r={radius}
                          fill="none"
                          stroke={seg.color}
                          strokeWidth={strokeWidth}
                          strokeDasharray={`${dashLen} ${circumference}`}
                          strokeDashoffset={dashOffset}
                          strokeLinecap="round"
                        >
                          <title>{`${seg.label}: ${seg.value.toFixed(1)} kWh`}</title>
                        </circle>
                      );
                    })}
                  </svg>
                );
              })()}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
                <span className="text-[13px] font-extrabold text-slate-900 tabular-nums leading-none">
                  {formatINR(discom.projectedCycleInr)}
                </span>
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">
                  Cycle Proj
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                DISCOM Energy Distribution
              </div>
              <div className="text-[13px] font-extrabold text-slate-900">
                {discom.cyclePeriodText}
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                {discom.daysElapsedInCycle} of {discom.cycleTotalDays} days elapsed ({discom.daysRemainingInCycle} days left)
              </div>
            </div>
          </div>

          {/* Allocation Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full lg:w-auto flex-1 text-[11.5px]">
            {/* Confirmed Credit */}
            <div className="p-2.5 rounded-xl bg-white/95 border border-slate-200/70 shadow-2xs">
              <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <span className="flex items-center gap-1 text-[#107C41]">
                  <span className="w-2 h-2 rounded-full bg-[#107C41]" />
                  Confirmed Credit
                </span>
                <span className="tabular-nums font-semibold text-slate-500">{confBarPct.toFixed(0)}%</span>
              </div>
              <div className="text-[15px] font-extrabold text-slate-900 mt-0.5 tabular-nums">
                {discom.confirmedFormatted}
              </div>
              <div className="text-[10.5px] font-medium text-slate-500 tabular-nums">
                {discom.confirmedUnitsKwh.toFixed(1)} kWh verified
              </div>
            </div>

            {/* Pending Sync Buffer */}
            <div className="p-2.5 rounded-xl bg-white/95 border border-slate-200/70 shadow-2xs">
              <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <span className="flex items-center gap-1 text-amber-700">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  Pending / Buffer
                </span>
                <span className="tabular-nums font-semibold text-slate-500">{pendBarPct.toFixed(0)}%</span>
              </div>
              <div className="text-[15px] font-extrabold text-amber-900 mt-0.5 tabular-nums">
                +{formatINR(discom.pendingInr)}
              </div>
              <div className="text-[10.5px] font-medium text-slate-500 tabular-nums">
                {discom.pendingUnitsKwh.toFixed(1)} kWh live est.
              </div>
            </div>

            {/* Cycle Remainder Proj */}
            <div className="p-2.5 rounded-xl bg-white/95 border border-slate-200/70 shadow-2xs">
              <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <span className="flex items-center gap-1 text-slate-600">
                  <span className="w-2 h-2 rounded-full bg-slate-300" />
                  Remaining Proj
                </span>
                <span className="tabular-nums font-semibold text-slate-500">
                  {(100 - confBarPct - pendBarPct).toFixed(0)}%
                </span>
              </div>
              <div className="text-[15px] font-extrabold text-slate-700 mt-0.5 tabular-nums">
                ~{formatINR(remainingInr)}
              </div>
              <div className="text-[10.5px] font-medium text-slate-500 tabular-nums">
                ~{remainingUnitsKwh.toFixed(1)} kWh over {discom.daysRemainingInCycle}d
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="relative w-full select-none">
        {cycleRows.length === 0 ? (
          <div className="h-[225px] flex items-center justify-center text-xs font-semibold text-slate-400">
            Awaiting billing cycle telemetry for {discom.cyclePeriodText}...
          </div>
        ) : (
          <svg width={svgW} height={svgH} className="block overflow-visible" onMouseLeave={() => onHoverDayIdx(null)}>
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = padT + plotH - frac * plotH;
              return (
                <g key={frac}>
                  <line
                    x1={padL}
                    x2={padL + plotW}
                    y1={y}
                    y2={y}
                    stroke="#E2E8F0"
                    strokeDasharray={frac === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-semibold tabular-nums"
                  >
                    ₹{Math.round(maxY * frac)}
                  </text>
                </g>
              );
            })}

            {cycleRows.map((r, i) => {
              const cx = padL + (i + 0.5) * colW;
              const x = cx - barW / 2;
              const confInr = Math.max(0, r.earnedInr);
              const pendInr = Math.max(0, r.pendingOutageInr);
              const confH = confInr > 0 ? Math.min(plotH, Math.max(3, (confInr / maxY) * plotH)) : 0;
              const confY = padT + plotH - confH;
              const pendH = pendInr > 0 ? Math.min(plotH - confH, Math.max(2, (pendInr / maxY) * plotH)) : 0;
              const pendY = confY - pendH;
              const isHovered = hoveredDayIdx === i;
              const showTick = !isCompact || i % 2 === 0 || i === cycleRows.length - 1;
              const radius = Math.min(5, barW / 2);

              return (
                <g key={r.ymd} className="cursor-pointer" onMouseEnter={() => onHoverDayIdx(i)}>
                  {/* Apple subtle hover highlight column */}
                  {isHovered && (
                    <rect
                      x={padL + i * colW + 1}
                      y={padT}
                      width={colW - 2}
                      height={plotH}
                      fill="#F1F5F9"
                      rx={6}
                    />
                  )}

                  {/* Confirmed Credit Capsule */}
                  {confH > 0 && (
                    <rect
                      x={x}
                      y={confY}
                      width={barW}
                      height={confH}
                      rx={pendH > 0 ? 1 : radius}
                      fill="#107C41"
                      fillOpacity={0.92}
                    />
                  )}

                  {/* Pending Sync Buffer Capsule Cap */}
                  {pendH > 0 && (
                    <rect
                      x={x}
                      y={pendY}
                      width={barW}
                      height={pendH}
                      rx={confH > 0 ? radius : radius}
                      fill="#F59E0B"
                      fillOpacity={0.88}
                    />
                  )}

                  {confH === 0 && pendH === 0 && (
                    <rect
                      x={x}
                      y={padT + plotH - 3}
                      width={barW}
                      height={3}
                      rx={1.5}
                      fill="#E2E8F0"
                    />
                  )}

                  {/* Natural ascending day of month tick */}
                  {showTick && (
                    <text
                      x={cx}
                      y={padT + plotH + 16}
                      textAnchor="middle"
                      className={`text-[9.5px] font-semibold tabular-nums ${
                        isHovered ? 'fill-slate-900 font-bold' : 'fill-slate-400'
                      }`}
                    >
                      {r.shortLabel.replace(/^[A-Za-z]+ /, '')}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}

        {hoveredCycle && hoveredDayIdx !== null && (
          <div
            className="pointer-events-none absolute top-2 z-20 rounded-xl bg-slate-900/95 text-white px-3.5 py-2.5 shadow-xl text-[11px] min-w-[215px]"
            style={{
              left: Math.min(
                Math.max(8, padL + (hoveredDayIdx + 0.5) * (plotW / Math.max(1, cycleRows.length)) - 107),
                Math.max(8, svgW - 230),
              ),
            }}
          >
            <div className="flex items-center justify-between gap-2 font-bold">
              <span>{hoveredCycle.shortLabel}</span>
              <span
                className={
                  hoveredCycle.pendingOutageInr > 0.5
                    ? 'text-amber-300'
                    : hoveredCycle.isConfirmed
                      ? 'text-emerald-300'
                      : 'text-amber-300'
                }
              >
                {hoveredCycle.isConfirmed && hoveredCycle.pendingOutageInr > 0.5
                  ? 'Confirmed + Buffer'
                  : hoveredCycle.isConfirmed
                    ? 'Confirmed Credit'
                    : 'Pending Sync'}
              </span>
            </div>
            <div className="text-slate-200 mt-1.5 space-y-1 tabular-nums">
              {hoveredCycle.earnedInr > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-emerald-300">Meter Confirmed</span>
                  <span className="font-semibold">
                    {formatINR(hoveredCycle.earnedInr)} ({hoveredCycle.realKwh?.toFixed(2) ?? '0.00'} kWh)
                  </span>
                </div>
              )}
              {hoveredCycle.pendingOutageInr > 0.5 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-amber-300">Pending Sync Buffer</span>
                  <span className="font-semibold">+{formatINR(hoveredCycle.pendingOutageInr)}</span>
                </div>
              )}
              {hoveredCycle.earnedInr > 0 && hoveredCycle.pendingOutageInr > 0.5 && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10 font-bold text-white">
                  <span>Total Bill Credit</span>
                  <span>{formatINR(hoveredCycle.earnedInr + hoveredCycle.pendingOutageInr)}</span>
                </div>
              )}
            </div>
            {hoveredCycle.dipReasonLabel && (
              <div className="text-[10px] text-slate-400 mt-1">{hoveredCycle.dipReasonLabel}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
