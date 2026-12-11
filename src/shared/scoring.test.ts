import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateFinalScore,
  calculateFinalScoreFromShards,
  formatScoreTwoDecimals,
  sortLeaderboardEntries,
} from './scoring';

test('calculateFinalScore follows PRD exact vector: 5,7,8,10 judges + avg 8.0 audience = 7.60', () => {
  const result = calculateFinalScore(
    [
      { judgeUid: 'j1', score: 5 },
      { judgeUid: 'j2', score: 7 },
      { judgeUid: 'j3', score: 8 },
      { judgeUid: 'j4', score: 10 },
    ],
    [
      { audienceUid: 'a1', score: 8 },
      { audienceUid: 'a2', score: 8 },
    ],
  );
  assert.equal(result.judgeScoreCount, 4);
  assert.equal(result.judgeAverage, 7.5);
  assert.equal(result.audienceVoteCount, 2);
  assert.equal(result.audienceAverage, 8.0);
  assert.ok(Math.abs((result.finalScore ?? 0) - 7.6) < 1e-9);
});

test('calculateFinalScore handles zero audience votes -> 80% judgeAverage + 0', () => {
  const result = calculateFinalScore(
    [
      { judgeUid: 'j1', score: 5 },
      { judgeUid: 'j2', score: 10 },
    ],
    [],
  );
  assert.equal(result.judgeAverage, 7.5);
  assert.equal(result.audienceAverage, 0);
  assert.ok(Math.abs((result.finalScore ?? 0) - 6.0) < 1e-9);
});

test('calculateFinalScore excludes missing judge submissions and prevents publish if 0 valid judges', () => {
  const result = calculateFinalScore([], [{ audienceUid: 'a1', score: 9 }]);
  assert.equal(result.judgeScoreCount, 0);
  assert.equal(result.judgeAverage, null);
  assert.equal(result.audienceAverage, 9);
  assert.equal(result.finalScore, null);
});

test('calculateFinalScore deduplicates judgeUid and audienceUid', () => {
  const result = calculateFinalScore(
    [
      { judgeUid: 'j1', score: 4 },
      { judgeUid: 'j1', score: 8 }, // latest wins
    ],
    [
      { audienceUid: 'a1', score: 10 },
      { audienceUid: 'a1', score: 6 },
    ],
  );
  assert.equal(result.judgeScoreCount, 1);
  assert.equal(result.judgeAverage, 8);
  assert.equal(result.audienceVoteCount, 1);
  assert.equal(result.audienceAverage, 6);
  assert.ok(Math.abs((result.finalScore ?? 0) - (0.8 * 8 + 0.2 * 6)) < 1e-9);
});

test('calculateFinalScoreFromShards matches direct vote aggregation', () => {
  const res = calculateFinalScoreFromShards(
    [
      { judgeUid: 'j1', score: 9 },
      { judgeUid: 'j2', score: 8 },
    ],
    100,
    1000,
  );
  assert.equal(res.judgeAverage, 8.5);
  assert.equal(res.audienceAverage, 10);
  assert.ok(Math.abs((res.finalScore ?? 0) - 8.8) < 1e-9);
});

test('sortLeaderboardEntries puts higher scores first and 0/null at bottom', () => {
  const sorted = sortLeaderboardEntries([
    { rollNumber: '2205003', name: 'C', score: 0 },
    { rollNumber: '2205001', name: 'A', score: 8.5 },
    { rollNumber: '2205002', name: 'B', score: null },
    { rollNumber: '2205004', name: 'D', score: 9.2 },
  ]);
  assert.deepEqual(
    sorted.map((e) => e.rollNumber),
    ['2205004', '2205001', '2205003', '2205002'],
  );
  assert.equal(formatScoreTwoDecimals(7.6), '7.60');
});
