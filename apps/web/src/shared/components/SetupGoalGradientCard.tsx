import React from 'react';
import { ArrowRight, CheckCircle2, Circle, MapPin, Coins, Radio } from 'lucide-react';

interface SetupGoalGradientCardProps {
  plantName: string;
  hasLocation: boolean;
  hasCostAndTariff: boolean;
  onJumpToLocation?: () => void;
  onJumpToCost?: () => void;
  compact?: boolean;
}

/**
 * uxpeak Video #4 Goal-Gradient 3-step onboarding & partial-setup tracker.
 * Converts passive warning banners into an actionable progress timeline so newly
 * connected Waaree IDs smoothly reach 100% financial & physics accuracy.
 */
export const SetupGoalGradientCard: React.FC<SetupGoalGradientCardProps> = ({
  plantName,
  hasLocation,
  hasCostAndTariff,
  onJumpToLocation,
  onJumpToCost,
  compact = false,
}) => {
  if (hasLocation && hasCostAndTariff) return null;

  const steps = [
    {
      id: 'sync',
      label: 'Waaree Synced',
      detail: 'Live kW & kWh flowing',
      done: true,
      icon: Radio,
      action: undefined,
    },
    {
      id: 'location',
      label: 'Roof Location & kWp',
      detail: hasLocation ? 'Weather calibrated' : 'Unlocks clear-sky benchmark',
      done: hasLocation,
      icon: MapPin,
      action: !hasLocation ? onJumpToLocation : undefined,
      cta: 'Set Roof',
    },
    {
      id: 'cost',
      label: 'System Cost & Rate',
      detail: hasCostAndTariff ? 'Payback active' : 'Unlocks ROI & ₹ payback date',
      done: hasCostAndTariff,
      icon: Coins,
      action: !hasCostAndTariff ? onJumpToCost : undefined,
      cta: 'Set Cost',
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const pct = Math.round((completedCount / steps.length) * 100);
  const nextStep = steps.find((s) => !s.done);

  return (
    <section
      aria-label={`Setup progress for ${plantName}`}
      className={`ux-surface-card border border-amber-200/70 bg-gradient-to-br from-white via-white to-amber-50/45 ${
        compact ? 'p-4' : 'p-5 sm:p-6'
      } space-y-4`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-amber-700">
              New System Setup · {pct}% Complete
            </span>
          </div>
          <h3 className="text-[15px] font-extrabold text-slate-900 tracking-tight mt-0.5 truncate">
            Finish setting up {plantName}
          </h3>
          <p className="text-[12px] text-slate-500 font-medium mt-0.5">
            ID 1 parameters are kept strictly separate — complete only your own system values below.
          </p>
        </div>

        {nextStep?.action && (
          <button
            type="button"
            onClick={nextStep.action}
            className="px-4 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition shrink-0 shadow-xs"
          >
            <span>{nextStep.cta}</span>
            <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
          </button>
        )}
      </div>

      {/* Continuous Goal-Gradient Progress Bar */}
      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-amber-500 transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* 3 Clean Stepper Nodes */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {steps.map((step, idx) => {
          const isCurrent = !step.done && nextStep?.id === step.id;
          const Icon = step.icon;
          return (
            <button
              key={step.id}
              type="button"
              disabled={!step.action}
              onClick={step.action}
              className={`rounded-2xl p-3 text-left transition flex items-start gap-2.5 border ${
                step.done
                  ? 'bg-emerald-50/60 border-emerald-200/60 text-emerald-950'
                  : isCurrent
                    ? 'bg-white border-amber-300 shadow-2xs hover:border-amber-400 cursor-pointer'
                    : 'bg-slate-50/70 border-slate-200/70 text-slate-500'
              } ${step.action ? 'cursor-pointer' : 'cursor-default'}`}
            >
              <span className="mt-0.5 shrink-0">
                {step.done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Circle
                    className={`w-4 h-4 ${isCurrent ? 'text-amber-500 fill-amber-100' : 'text-slate-300'}`}
                  />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-slate-900">
                  <Icon className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="truncate">
                    {idx + 1}. {step.label}
                  </span>
                </div>
                <div className="text-[11px] font-medium text-slate-500 mt-0.5 truncate">
                  {step.detail}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
