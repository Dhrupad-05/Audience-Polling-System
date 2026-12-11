import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { getEstimatedServerNowMs } from '../lib/apiClient';
import { computeRemainingMs, formatCountdownMmSs, VOTING_DURATION_MS } from '../shared/session';

interface SharedCountdownProps {
  endsAtMs: number;
  totalDurationMs?: number;
  onExpire?: () => void;
  compact?: boolean;
}

export function SharedCountdown({
  endsAtMs,
  totalDurationMs = VOTING_DURATION_MS,
  onExpire,
  compact = false,
}: SharedCountdownProps) {
  const [remainingMs, setRemainingMs] = useState(() =>
    computeRemainingMs(endsAtMs, getEstimatedServerNowMs()),
  );

  useEffect(() => {
    let expiredFired = false;
    const update = () => {
      const next = computeRemainingMs(endsAtMs, getEstimatedServerNowMs());
      setRemainingMs(next);
      if (next === 0 && !expiredFired) {
        expiredFired = true;
        onExpire?.();
      }
    };

    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [endsAtMs, onExpire]);

  const progressPct = Math.min(100, Math.max(0, (remainingMs / totalDurationMs) * 100));
  const isUrgent = remainingMs > 0 && remainingMs <= 15_000;
  const isExpired = remainingMs === 0;

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 font-mono-tabular text-xs font-semibold ${
          isExpired
            ? 'text-[#6E6E73]'
            : isUrgent
              ? 'text-[#D92B2B]'
              : 'text-[#282D78]'
        }`}
      >
        <Clock className="size-3.5" />
        {formatCountdownMmSs(remainingMs)}
      </span>
    );
  }

  return (
    <div className="w-full">
      <div className="flex items-center justify-between gap-4 mb-2">
        <span className="inline-flex items-center gap-2 text-xs font-medium text-[#6E6E73]">
          <Clock className="size-4 text-[#282D78]" />
          {isExpired ? 'Voting window closed' : 'Server-synced time remaining'}
        </span>
        <span
          data-testid="shared-countdown-value"
          className={`font-mono-tabular text-2xl sm:text-3xl font-bold tracking-tight ${
            isExpired
              ? 'text-[#6E6E73]'
              : isUrgent
                ? 'text-[#D92B2B]'
                : 'text-[#1D1D1F]'
          }`}
        >
          {formatCountdownMmSs(remainingMs)}
        </span>
      </div>
      <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
        <div
          className={`h-full transition-[width] duration-200 ease-linear ${
            isExpired ? 'bg-slate-400' : isUrgent ? 'bg-[#D92B2B]' : 'bg-[#282D78]'
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}
