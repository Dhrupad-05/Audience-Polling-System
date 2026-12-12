import type { PerformanceStatus } from './types';

export const VOTING_DURATION_SECONDS = 180;
export const VOTING_DURATION_MS = VOTING_DURATION_SECONDS * 1000;

/**
 * Server-authoritative remaining time. At serverNowMs >= endsAtMs, returns 0.
 */
export function computeRemainingMs(endsAtMs: number | null | undefined, serverNowMs: number): number {
  if (typeof endsAtMs !== 'number' || !Number.isFinite(endsAtMs)) {
    return 0;
  }
  return Math.max(0, endsAtMs - serverNowMs);
}

/**
 * A voting session is strictly active only while serverNowMs < endsAtMs.
 * At exact deadline (serverNowMs === endsAtMs) or after, it is expired.
 */
export function isSessionActive(endsAtMs: number | null | undefined, serverNowMs: number): boolean {
  if (typeof endsAtMs !== 'number' || !Number.isFinite(endsAtMs)) {
    return false;
  }
  return serverNowMs < endsAtMs;
}

export function computeSessionEndsAtMs(startedAtMs: number, durationSeconds: number = VOTING_DURATION_SECONDS): number {
  return startedAtMs + durationSeconds * 1000;
}

export function formatCountdownMmSs(remainingMs: number): string {
  const totalSeconds = Math.ceil(Math.max(0, remainingMs) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function canCompletePerformanceState(params: {
  status: PerformanceStatus;
  verifiedJudgeScoreCount: number;
  activeSessionEndsAtMs: number | null;
  serverNowMs: number;
}): { allowed: boolean; reason?: 'PERFORMANCE_COMPLETED' | 'NO_JUDGE_SCORES' | 'VOTING_STILL_ACTIVE' } {
  if (params.status === 'COMPLETED') {
    return { allowed: false, reason: 'PERFORMANCE_COMPLETED' };
  }
  if (params.verifiedJudgeScoreCount <= 0) {
    return { allowed: false, reason: 'NO_JUDGE_SCORES' };
  }
  if (isSessionActive(params.activeSessionEndsAtMs, params.serverNowMs)) {
    return { allowed: false, reason: 'VOTING_STILL_ACTIVE' };
  }
  return { allowed: true };
}
