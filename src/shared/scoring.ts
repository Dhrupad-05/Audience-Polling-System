import type { LeaderboardEntry } from './types';
import { validateIntegerScore } from './validation';

export const DEFAULT_JUDGE_WEIGHT = 0.8;
export const DEFAULT_AUDIENCE_WEIGHT = 0.2;

export interface JudgeScoreRecord {
  judgeUid: string;
  score: number;
}

export interface AudienceVoteRecord {
  audienceUid: string;
  score: number;
}

export interface ScoreCalculationResult {
  judgeScoreCount: number;
  judgeAverage: number | null;
  audienceVoteCount: number;
  audienceAverage: number;
  finalScore: number | null;
}

/**
 * Pure scoring engine matching NSS SCSE KIIT University rules:
 * - Only verified judges' valid 1..10 scores count; deduplicated by judgeUid.
 * - Missing judge submissions are excluded (not zero-filled).
 * - Audience votes are deduplicated by audienceUid (or summed from shards).
 * - If no audience votes exist, audienceAverage = 0.
 * - If no valid judge scores exist, finalScore = null (cannot publish).
 * - Final Score = (0.80 * judgeAverage) + (0.20 * audienceAverage).
 */
export function calculateFinalScore(
  verifiedJudgeScores: JudgeScoreRecord[],
  validAudienceVotes: AudienceVoteRecord[],
  judgeWeight: number = DEFAULT_JUDGE_WEIGHT,
  audienceWeight: number = DEFAULT_AUDIENCE_WEIGHT,
): ScoreCalculationResult {
  if (Math.abs(judgeWeight + audienceWeight - 1.0) > 1e-9) {
    throw new Error('Score weights must sum to 1.0');
  }

  const uniqueJudgeMap = new Map<string, number>();
  for (const record of verifiedJudgeScores) {
    if (!record || typeof record.judgeUid !== 'string' || !record.judgeUid) continue;
    const valid = validateIntegerScore(record.score);
    if (valid !== null) {
      uniqueJudgeMap.set(record.judgeUid, valid);
    }
  }

  const uniqueAudienceMap = new Map<string, number>();
  for (const vote of validAudienceVotes) {
    if (!vote || typeof vote.audienceUid !== 'string' || !vote.audienceUid) continue;
    const valid = validateIntegerScore(vote.score);
    if (valid !== null) {
      uniqueAudienceMap.set(vote.audienceUid, valid);
    }
  }

  const audienceVoteCount = uniqueAudienceMap.size;
  let audienceSum = 0;
  for (const score of uniqueAudienceMap.values()) {
    audienceSum += score;
  }
  const audienceAverage = audienceVoteCount > 0 ? audienceSum / audienceVoteCount : 0;

  const judgeScoreCount = uniqueJudgeMap.size;
  if (judgeScoreCount === 0) {
    return {
      judgeScoreCount: 0,
      judgeAverage: null,
      audienceVoteCount,
      audienceAverage,
      finalScore: null,
    };
  }

  let judgeSum = 0;
  for (const score of uniqueJudgeMap.values()) {
    judgeSum += score;
  }
  const judgeAverage = judgeSum / judgeScoreCount;
  const finalScore = judgeWeight * judgeAverage + audienceWeight * audienceAverage;

  return {
    judgeScoreCount,
    judgeAverage,
    audienceVoteCount,
    audienceAverage,
    finalScore,
  };
}

/**
 * Computes final score from sharded audience totals and verified judge scores.
 */
export function calculateFinalScoreFromShards(
  verifiedJudgeScores: JudgeScoreRecord[],
  audienceVoteCount: number,
  audienceVoteSum: number,
  judgeWeight: number = DEFAULT_JUDGE_WEIGHT,
  audienceWeight: number = DEFAULT_AUDIENCE_WEIGHT,
): ScoreCalculationResult {
  if (Math.abs(judgeWeight + audienceWeight - 1.0) > 1e-9) {
    throw new Error('Score weights must sum to 1.0');
  }

  const uniqueJudgeMap = new Map<string, number>();
  for (const record of verifiedJudgeScores) {
    if (!record || typeof record.judgeUid !== 'string' || !record.judgeUid) continue;
    const valid = validateIntegerScore(record.score);
    if (valid !== null) {
      uniqueJudgeMap.set(record.judgeUid, valid);
    }
  }

  const safeCount = Number.isInteger(audienceVoteCount) && audienceVoteCount > 0 ? audienceVoteCount : 0;
  const safeSum = safeCount > 0 && Number.isFinite(audienceVoteSum) && audienceVoteSum >= safeCount ? audienceVoteSum : 0;
  const audienceAverage = safeCount > 0 ? safeSum / safeCount : 0;

  const judgeScoreCount = uniqueJudgeMap.size;
  if (judgeScoreCount === 0) {
    return {
      judgeScoreCount: 0,
      judgeAverage: null,
      audienceVoteCount: safeCount,
      audienceAverage,
      finalScore: null,
    };
  }

  let judgeSum = 0;
  for (const score of uniqueJudgeMap.values()) {
    judgeSum += score;
  }
  const judgeAverage = judgeSum / judgeScoreCount;
  const finalScore = judgeWeight * judgeAverage + audienceWeight * audienceAverage;

  return {
    judgeScoreCount,
    judgeAverage,
    audienceVoteCount: safeCount,
    audienceAverage,
    finalScore,
  };
}

export function formatScoreTwoDecimals(score: number | null | undefined): string {
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    return '0.00';
  }
  return score.toFixed(2);
}

/**
 * Sorts leaderboard entries by score descending (with null / 0 at the bottom),
 * then by rollNumber ascending for deterministic ordering.
 */
export function sortLeaderboardEntries(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    const aScore = typeof a.score === 'number' && Number.isFinite(a.score) ? a.score : -1;
    const bScore = typeof b.score === 'number' && Number.isFinite(b.score) ? b.score : -1;
    if (bScore !== aScore) {
      return bScore - aScore;
    }
    return a.rollNumber.localeCompare(b.rollNumber);
  });
}
