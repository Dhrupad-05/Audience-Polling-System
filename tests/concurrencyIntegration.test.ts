import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EVENT_ID, VotingService } from '../server/votingService';
import { VOTING_DURATION_MS } from '../src/shared/session';
import { MemoryDataStore } from './memoryStore';

test('concurrent judge writes and audience votes preserve exact counts and sums', async () => {
  const store = new MemoryDataStore();
  const service = new VotingService(store);
  const nowMs = store.nowMs();
  const performanceId = `${DEFAULT_EVENT_ID}__participant-1`;
  const sessionId = 'session-1';

  store.eventConfigs.set(DEFAULT_EVENT_ID, {
    eventId: DEFAULT_EVENT_ID,
    eventName: 'Concurrency test',
    isOpen: true,
    audienceVotingEnabled: true,
    votingDurationSeconds: 180,
    judgeWeight: 0.8,
    audienceWeight: 0.2,
  });
  store.eventStateCurrent = {
    eventId: DEFAULT_EVENT_ID,
    activeSessionId: sessionId,
    performanceId,
    participantUid: 'participant-1',
    participantName: 'Participant One',
    rollNumber: '1',
    startedAtMs: nowMs,
    endsAtMs: nowMs + VOTING_DURATION_MS,
    version: 1,
    updatedAtMs: nowMs,
  };
  store.performances.set(performanceId, {
    performanceId,
    eventId: DEFAULT_EVENT_ID,
    participantUid: 'participant-1',
    participantName: 'Participant One',
    rollNumber: '1',
    status: 'REGISTERED',
    audienceSessionId: sessionId,
    judgeScoreCount: 0,
    judgeAverage: null,
    audienceVoteCount: 0,
    audienceAverage: null,
    finalScore: 0,
    createdAtMs: nowMs,
    startedAtMs: null,
    completedAtMs: null,
    publishedAtMs: null,
    completedByUid: null,
  });
  store.votingSessions.set(sessionId, {
    sessionId,
    eventId: DEFAULT_EVENT_ID,
    performanceId,
    participantUid: 'participant-1',
    participantName: 'Participant One',
    rollNumber: '1',
    startedByUid: 'admin',
    startedAtMs: nowMs,
    endsAtMs: nowMs + VOTING_DURATION_MS,
    status: 'ACTIVE',
    closedAtMs: null,
    createdAtMs: nowMs,
  });

  const judgeUids = Array.from({ length: 12 }, (_, index) => `judge-${index}`);
  for (const uid of judgeUids) {
    store.users.set(uid, {
      uid,
      role: 'JUDGE',
      email: `${uid}@example.com`,
      displayName: uid,
      judgeVerified: true,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    });
  }
  await Promise.all(
    judgeUids.map((uid, index) => service.submitJudgeScore(uid, performanceId, (index % 10) + 1)),
  );

  const audienceUids = Array.from({ length: 128 }, (_, index) => `audience-${index}`);
  for (const uid of audienceUids) {
    store.users.set(uid, {
      uid,
      role: 'AUDIENCE',
      email: `${uid}@kiit.ac.in`,
      displayName: uid,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    });
  }
  await Promise.all(
    audienceUids.map((uid, index) => service.submitAudienceVote(uid, sessionId, (index % 10) + 1)),
  );

  const storedVotes = store.audienceVotes.get(performanceId) ?? new Map();
  const shardCount = Array.from(store.voteShards.get(performanceId)?.values() ?? []).reduce(
    (total, shard) => total + shard.count,
    0,
  );
  const shardSum = Array.from(store.voteShards.get(performanceId)?.values() ?? []).reduce(
    (total, shard) => total + shard.sum,
    0,
  );
  const expectedSum = audienceUids.reduce((total, _uid, index) => total + ((index % 10) + 1), 0);

  assert.equal(storedVotes.size, audienceUids.length);
  assert.equal(shardCount, audienceUids.length);
  assert.equal(shardSum, expectedSum);
});

