import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCompletePerformanceState,
  computeRemainingMs,
  computeSessionEndsAtMs,
  formatCountdownMmSs,
  isSessionActive,
  VOTING_DURATION_MS,
} from './session';

test('session is strictly active 1ms before deadline, expired at and after deadline', () => {
  const startedAt = 1_700_000_000_000;
  const endsAt = computeSessionEndsAtMs(startedAt);
  assert.equal(endsAt - startedAt, VOTING_DURATION_MS);

  assert.equal(isSessionActive(endsAt, endsAt - 1), true);
  assert.equal(computeRemainingMs(endsAt, endsAt - 1), 1);

  assert.equal(isSessionActive(endsAt, endsAt), false);
  assert.equal(computeRemainingMs(endsAt, endsAt), 0);

  assert.equal(isSessionActive(endsAt, endsAt + 5000), false);
  assert.equal(computeRemainingMs(endsAt, endsAt + 5000), 0);
});

test('formatCountdownMmSs formats 3-minute (180s) window cleanly', () => {
  assert.equal(formatCountdownMmSs(180_000), '03:00');
  assert.equal(formatCountdownMmSs(179_100), '03:00');
  assert.equal(formatCountdownMmSs(90_000), '01:30');
  assert.equal(formatCountdownMmSs(1_000), '00:01');
  assert.equal(formatCountdownMmSs(0), '00:00');
});

test('canCompletePerformanceState enforces judge score count and expired session', () => {
  assert.deepEqual(
    canCompletePerformanceState({
      status: 'IN_PROGRESS',
      verifiedJudgeScoreCount: 0,
      activeSessionEndsAtMs: null,
      serverNowMs: 1000,
    }),
    { allowed: false, reason: 'NO_JUDGE_SCORES' },
  );

  assert.deepEqual(
    canCompletePerformanceState({
      status: 'IN_PROGRESS',
      verifiedJudgeScoreCount: 2,
      activeSessionEndsAtMs: 2000,
      serverNowMs: 1500,
    }),
    { allowed: false, reason: 'VOTING_STILL_ACTIVE' },
  );

  assert.deepEqual(
    canCompletePerformanceState({
      status: 'IN_PROGRESS',
      verifiedJudgeScoreCount: 2,
      activeSessionEndsAtMs: 2000,
      serverNowMs: 2000,
    }),
    { allowed: true },
  );

  assert.deepEqual(
    canCompletePerformanceState({
      status: 'COMPLETED',
      verifiedJudgeScoreCount: 2,
      activeSessionEndsAtMs: null,
      serverNowMs: 3000,
    }),
    { allowed: false, reason: 'PERFORMANCE_COMPLETED' },
  );
});
