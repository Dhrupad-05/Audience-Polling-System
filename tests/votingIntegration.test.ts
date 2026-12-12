import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { createApiRouter } from '../server/app';
import { DEFAULT_EVENT_ID, VotingService, type VerifiedTokenIdentity } from '../server/votingService';
import { VOTING_DURATION_MS } from '../src/shared/session';
import { MemoryDataStore } from './memoryStore';

const TOKENS: Record<string, VerifiedTokenIdentity> = {
  'tok-judge-gmail': {
    uid: 'judge_1',
    email: 'chief.judge@gmail.com',
    emailVerified: true,
    displayName: 'Prof. Ananya Sharma',
  },
  'tok-judge-2': {
    uid: 'judge_2',
    email: 'judge2@kiit.ac.in',
    emailVerified: true,
    displayName: 'Dr. Vikram Rao',
  },
  'tok-judge-revoked': {
    uid: 'judge_revoked',
    email: 'revoked.judge@gmail.com',
    emailVerified: true,
    displayName: 'Revoked Judge',
  },
  'tok-part-1': {
    uid: 'part_1',
    email: '22051001@kiit.ac.in',
    emailVerified: true,
    displayName: 'Aarav Mishra',
  },
  'tok-part-2': {
    uid: 'part_2',
    email: '22051002@kiit.ac.in',
    emailVerified: true,
    displayName: 'Diya Sengupta',
  },
  'tok-part-gmail': {
    uid: 'part_bad_domain',
    email: 'student@gmail.com',
    emailVerified: true,
    displayName: 'Outsider',
  },
  'tok-part-lookalike': {
    uid: 'part_lookalike',
    email: '2205999@kiit.ac.in.attacker.example',
    emailVerified: true,
    displayName: 'Attacker',
  },
  'tok-aud-1': {
    uid: 'aud_1',
    email: '23052001@kiit.ac.in',
    emailVerified: true,
    displayName: 'Rohan Das',
  },
  'tok-aud-2': {
    uid: 'aud_2',
    email: '23052002@kiit.ac.in',
    emailVerified: true,
    displayName: 'Sneha Patel',
  },
  'tok-unverified': {
    uid: 'unverified_1',
    email: '23059999@kiit.ac.in',
    emailVerified: false,
    displayName: 'Unverified',
  },
  'tok-judge-faculty': {
    uid: 'judge_faculty',
    email: 'ananya.faculty@kiit.ac.in',
    emailVerified: true,
    displayName: 'Prof. Ananya Faculty',
  },
  'tok-judge-bad-email': {
    uid: 'judge_bad_email',
    email: 'invalid-email-format',
    emailVerified: true,
    displayName: 'Bad Email',
  },
};

async function createTestServer(options?: { getAdminSecret?: () => string | undefined }) {
  const store = new MemoryDataStore();
  const votingService = new VotingService(store);
  const app = express();
  app.use(
    '/api',
    createApiRouter({
      votingService,
      getAdminSecret: options?.getAdminSecret,
      verifyIdToken: async (token) => {
        const identity = TOKENS[token];
        if (!identity) throw new Error('INVALID_TOKEN');
        return identity;
      },
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function req(
    method: string,
    path: string,
    token?: string,
    body?: unknown,
  ): Promise<{ status: number; json: any }> {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  }

  return { store, req, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

test('Full end-to-end NSS SCSE voting, security, 3-minute timer, Admin controls, and privacy suite', async () => {
  const { store, req, close } = await createTestServer({
    getAdminSecret: () => 'test-organizer-secret',
  });
  try {
    const adminLogin = await req('POST', '/api/admin/login', undefined, {
      secret: 'test-organizer-secret',
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.json.data.token as string;

    // 1. Unauthenticated requests are rejected
    const unauth = await req('GET', '/api/me');
    assert.equal(unauth.status, 401);
    assert.equal(unauth.json.code, 'UNAUTHENTICATED');

    // 2. Gmail Judge registers -> pending approval, cannot fetch roster or score
    const j1Reg = await req('POST', '/api/auth/register-role', 'tok-judge-gmail', {
      requestedRole: 'JUDGE',
    });
    assert.equal(j1Reg.status, 200);
    assert.equal(j1Reg.json.data.judgeStatus, 'PENDING_APPROVAL');
    assert.equal(j1Reg.json.data.profile.judgeVerified, false);

    const pendingRoster = await req('GET', '/api/participants', 'tok-judge-gmail');
    assert.equal(pendingRoster.status, 403);
    assert.equal(pendingRoster.json.code, 'JUDGE_PENDING_APPROVAL');

    // 3. Domain enforcement for Participant & Audience (reject gmail, lookalike, unverified)
    const badPart = await req('POST', '/api/auth/register-role', 'tok-part-gmail', {
      requestedRole: 'PARTICIPANT',
    });
    assert.equal(badPart.status, 403);
    assert.equal(badPart.json.code, 'KIIT_EMAIL_REQUIRED');

    const lookalikePart = await req('POST', '/api/auth/register-role', 'tok-part-lookalike', {
      requestedRole: 'AUDIENCE',
    });
    assert.equal(lookalikePart.status, 403);
    assert.equal(lookalikePart.json.code, 'KIIT_EMAIL_REQUIRED');

    const unverifiedEmail = await req('POST', '/api/auth/register-role', 'tok-unverified', {
      requestedRole: 'PARTICIPANT',
    });
    assert.equal(unverifiedEmail.status, 403);
    assert.equal(unverifiedEmail.json.code, 'EMAIL_NOT_VERIFIED');

    // 4. Register Participant 1 & Participant 2 -> appear immediately with score 0 in leaderboard & "You haven't performed yet."
    const p1Reg = await req('POST', '/api/auth/register-role', 'tok-part-1', {
      requestedRole: 'PARTICIPANT',
    });
    assert.equal(p1Reg.status, 200);
    assert.equal(p1Reg.json.data.profile.rollNumber, '22051001');

    await req('POST', '/api/auth/register-role', 'tok-part-2', {
      requestedRole: 'PARTICIPANT',
    });

    const p1Initial = await req('GET', '/api/participant/my-result', 'tok-part-1');
    assert.equal(p1Initial.status, 200);
    assert.equal(p1Initial.json.data.status, 'REGISTERED');
    assert.equal(p1Initial.json.data.message, "You haven't performed yet.");

    const initialLeaderboard = await req('GET', '/api/leaderboard');
    assert.equal(initialLeaderboard.status, 200);
    assert.equal(initialLeaderboard.json.data.entries.length, 2);
    assert.deepEqual(Object.keys(initialLeaderboard.json.data.entries[0]).sort(), [
      'name',
      'rollNumber',
      'score',
    ]);
    assert.equal(initialLeaderboard.json.data.entries[0].score, 0);

    // 5. Same email cannot register under two roles (including concurrent requests)
    const conflict = await req('POST', '/api/auth/register-role', 'tok-part-1', {
      requestedRole: 'AUDIENCE',
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.json.code, 'ROLE_CONFLICT');

    const [c1, c2] = await Promise.all([
      req('POST', '/api/auth/register-role', 'tok-aud-1', { requestedRole: 'AUDIENCE' }),
      req('POST', '/api/auth/register-role', 'tok-aud-1', { requestedRole: 'PARTICIPANT' }),
    ]);
    const codes = [c1.status, c2.status].sort();
    assert.deepEqual(codes, [200, 409]);

    await req('POST', '/api/auth/register-role', 'tok-aud-2', { requestedRole: 'AUDIENCE' });
    const aud2Again = await req('POST', '/api/auth/register-role', 'tok-aud-2', {
      requestedRole: 'AUDIENCE',
    });
    assert.equal(aud2Again.status, 200);

    // 6. Approve Judge 1 and Judge 2 (and test revoked judge exclusion)
    const j1User = store.users.get('judge_1')!;
    store.users.set('judge_1', { ...j1User, judgeVerified: true });

    await req('POST', '/api/auth/register-role', 'tok-judge-2', { requestedRole: 'JUDGE' });
    store.users.set('judge_2', { ...store.users.get('judge_2')!, judgeVerified: true });

    await req('POST', '/api/auth/register-role', 'tok-judge-revoked', { requestedRole: 'JUDGE' });
    store.users.set('judge_revoked', { ...store.users.get('judge_revoked')!, judgeVerified: true });

    const rosterRes = await req('GET', '/api/participants', 'tok-judge-gmail');
    assert.equal(rosterRes.status, 200);
    assert.equal(rosterRes.json.data.participants.length, 2);
    const p1PerfId = rosterRes.json.data.participants[0].performanceId;
    const p2PerfId = rosterRes.json.data.participants[1].performanceId;

    // 7. Score validation & judge scoring
    for (const invalid of [0, 11, 2.5, '8', null]) {
      const badScore = await req(
        'PUT',
        `/api/judge/performances/${p1PerfId}/score`,
        'tok-judge-gmail',
        { score: invalid },
      );
      assert.equal(badScore.status, 400);
      assert.equal(badScore.json.code, 'INVALID_SCORE');
    }

    // Participant and Audience cannot submit judge scores
    const partJudgeAttempt = await req(
      'PUT',
      `/api/judge/performances/${p1PerfId}/score`,
      'tok-part-1',
      { score: 10 },
    );
    assert.equal(partJudgeAttempt.status, 403);

    // Judge 1 scores 6, then updates to 8 (replaces, doesn't duplicate)
    await req('PUT', `/api/judge/performances/${p1PerfId}/score`, 'tok-judge-gmail', { score: 6 });
    await req('PUT', `/api/judge/performances/${p1PerfId}/score`, 'tok-judge-gmail', { score: 8 });
    // Judge 2 scores 10 (avg = 9.0)
    await req('PUT', `/api/judge/performances/${p1PerfId}/score`, 'tok-judge-2', { score: 10 });
    // Revoked judge scores 1, then gets revoked before completion -> excluded from average!
    await req('PUT', `/api/judge/performances/${p1PerfId}/score`, 'tok-judge-revoked', { score: 1 });
    store.users.set('judge_revoked', {
      ...store.users.get('judge_revoked')!,
      judgeVerified: false,
    });
    const revokedAttempt = await req(
      'PUT',
      `/api/judge/performances/${p1PerfId}/score`,
      'tok-judge-revoked',
      { score: 2 },
    );
    assert.equal(revokedAttempt.status, 403);
    assert.equal(revokedAttempt.json.code, 'JUDGE_PENDING_APPROVAL');

    // Judges CANNOT call start-voting or complete directly (restricted to Admin)
    const judgeStartDenied = await req(
      'POST',
      `/api/judge/performances/${p1PerfId}/start-voting`,
      'tok-judge-gmail',
    );
    assert.equal(judgeStartDenied.status, 403);
    assert.equal(judgeStartDenied.json.code, 'FORBIDDEN_ROLE');

    const judgeCompleteDenied = await req(
      'POST',
      `/api/judge/performances/${p1PerfId}/complete`,
      'tok-judge-gmail',
    );
    assert.equal(judgeCompleteDenied.status, 403);
    assert.equal(judgeCompleteDenied.json.code, 'FORBIDDEN_ROLE');

    // Admin sees 2 verified judge marks (revoked judge excluded on list) without seeing raw scores
    const adminListBeforeVote = await req('GET', '/api/admin/performances', adminToken);
    assert.equal(adminListBeforeVote.status, 200);
    const adminP1Row = adminListBeforeVote.json.data.performances.find(
      (p: any) => p.performanceId === p1PerfId,
    );
    assert.equal(adminP1Row.judgeScoreCount, 2);
    assert.equal(adminP1Row.canComplete, true);
    assert.equal(adminP1Row.myScore, undefined);

    // Participant during IN_PROGRESS sees neutral status (no partial scores!)
    const p1InProgress = await req('GET', '/api/participant/my-result', 'tok-part-1');
    assert.equal(p1InProgress.status, 200);
    assert.equal(p1InProgress.json.data.status, 'IN_PROGRESS');
    assert.equal(p1InProgress.json.data.finalScore, undefined);
    assert.equal(p1InProgress.json.data.judgeAverage, undefined);

    // 8. Admin starts 3-minute (180s) shared voting session
    const startRes = await req(
      'POST',
      `/api/admin/performances/${p1PerfId}/start-voting`,
      adminToken,
    );
    assert.equal(startRes.status, 200);
    const { sessionId, startedAtMs, endsAtMs } = startRes.json.data;
    assert.equal(endsAtMs - startedAtMs, VOTING_DURATION_MS);
    assert.equal(VOTING_DURATION_MS, 180_000);

    // Retrying Start Vote on same active participant returns exact same deadline
    store.advanceTime(15_000);
    const retryStart = await req(
      'POST',
      `/api/admin/performances/${p1PerfId}/start-voting`,
      adminToken,
    );
    assert.equal(retryStart.status, 200);
    assert.equal(retryStart.json.data.endsAtMs, endsAtMs);

    // Starting another participant while active fails with ACTIVE_SESSION_EXISTS
    const collision = await req(
      'POST',
      `/api/admin/performances/${p2PerfId}/start-voting`,
      adminToken,
    );
    assert.equal(collision.status, 409);
    assert.equal(collision.json.code, 'ACTIVE_SESSION_EXISTS');

    // Admin roster shows canComplete: false while live voting is running
    const adminListDuringVote = await req('GET', '/api/admin/performances', adminToken);
    const p1LiveRow = adminListDuringVote.json.data.performances.find(
      (p: any) => p.performanceId === p1PerfId,
    );
    assert.equal(p1LiveRow.audienceSessionState, 'ACTIVE');
    assert.equal(p1LiveRow.canComplete, false);

    // Admin cannot finalize while voting window is active
    const earlyComplete = await req(
      'POST',
      `/api/admin/performances/${p1PerfId}/complete`,
      adminToken,
    );
    assert.equal(earlyComplete.status, 409);
    assert.equal(earlyComplete.json.code, 'VOTING_STILL_ACTIVE');

    // 9. Audience voting & concurrency
    const partVote = await req('POST', '/api/audience/vote', 'tok-part-1', { sessionId, score: 10 });
    assert.equal(partVote.status, 403);
    const judgeVote = await req('POST', '/api/audience/vote', 'tok-judge-gmail', {
      sessionId,
      score: 10,
    });
    assert.equal(judgeVote.status, 403);

    const [v1, v2] = await Promise.all([
      req('POST', '/api/audience/vote', 'tok-aud-1', { sessionId, score: 7 }),
      req('POST', '/api/audience/vote', 'tok-aud-1', { sessionId, score: 10 }),
    ]);
    assert.deepEqual([v1.status, v2.status].sort(), [200, 409]);

    const aud1StoredScore = store.audienceVotes.get(p1PerfId)!.get('aud_1')!.score;
    store.setNow(endsAtMs - 1);
    const justInTime = await req('POST', '/api/audience/vote', 'tok-aud-2', {
      sessionId,
      score: 9,
    });
    assert.equal(justInTime.status, 200);

    // Audience status must never leak scores or vote counts
    const audStatus = await req('GET', '/api/audience/status', 'tok-aud-1');
    assert.equal(audStatus.status, 200);
    assert.equal(audStatus.json.data.hasVotedForActiveSession, true);
    assert.equal(audStatus.json.data.judgeAverage, undefined);
    assert.equal(audStatus.json.data.audienceAverage, undefined);
    assert.equal(audStatus.json.data.voteCount, undefined);

    // Advance to exact deadline -> expired vote rejected, cannot restart session
    store.setNow(endsAtMs);
    const expiredVote = await req('POST', '/api/audience/vote', 'tok-aud-2', {
      sessionId,
      score: 10,
    });
    assert.equal(expiredVote.status, 409);

    const restartSession = await req(
      'POST',
      `/api/admin/performances/${p1PerfId}/start-voting`,
      adminToken,
    );
    assert.equal(restartSession.status, 409);
    assert.equal(restartSession.json.code, 'SESSION_ALREADY_USED');

    // 10. Admin finalizes performance 1 -> exact 80/20 weighted score (judge avg 9.0, aud avg (aud1+9)/2)
    const complete1 = await req(
      'POST',
      `/api/admin/performances/${p1PerfId}/complete`,
      adminToken,
    );
    assert.equal(complete1.status, 200);
    const expectedAudAvg = (aud1StoredScore + 9) / 2;
    const expectedFinal = 0.8 * 9.0 + 0.2 * expectedAudAvg;
    assert.ok(Math.abs(complete1.json.data.finalScore - expectedFinal) < 1e-9);

    // Idempotent second completion returns same result
    const complete1Again = await req(
      'POST',
      `/api/admin/performances/${p1PerfId}/complete`,
      adminToken,
    );
    assert.equal(complete1Again.status, 200);
    assert.equal(complete1Again.json.data.alreadyCompleted, true);
    assert.equal(complete1Again.json.data.finalScore, complete1.json.data.finalScore);

    // Completed performance blocks further judge scoring
    const postCompleteScore = await req(
      'PUT',
      `/api/judge/performances/${p1PerfId}/score`,
      'tok-judge-gmail',
      { score: 1 },
    );
    assert.equal(postCompleteScore.status, 409);
    assert.equal(postCompleteScore.json.code, 'PERFORMANCE_COMPLETED');

    // Participant 1 result contains ONLY finalScore
    const p1Done = await req('GET', '/api/participant/my-result', 'tok-part-1');
    assert.equal(p1Done.status, 200);
    assert.equal(p1Done.json.data.status, 'COMPLETED');
    assert.ok(Math.abs(p1Done.json.data.finalScore - expectedFinal) < 1e-9);
    assert.equal(p1Done.json.data.judgeAverage, undefined);
    assert.equal(p1Done.json.data.audienceAverage, undefined);

    // 11. Disable audience voting globally -> blocks Admin Start Vote on p2, allows Admin Complete with 0 audience avg
    const cfg = store.eventConfigs.get(DEFAULT_EVENT_ID)!;
    store.eventConfigs.set(DEFAULT_EVENT_ID, { ...cfg, audienceVotingEnabled: false });

    const disabledStart = await req(
      'POST',
      `/api/admin/performances/${p2PerfId}/start-voting`,
      adminToken,
    );
    assert.equal(disabledStart.status, 409);
    assert.equal(disabledStart.json.code, 'AUDIENCE_VOTING_DISABLED');

    // Cannot complete p2 without any judge score
    const noScoreComplete = await req(
      'POST',
      `/api/admin/performances/${p2PerfId}/complete`,
      adminToken,
    );
    assert.equal(noScoreComplete.status, 409);
    assert.equal(noScoreComplete.json.code, 'NO_JUDGE_SCORES');

    // Score p2 = 7.5 -> Final = 0.8 * 7.5 + 0 = 6.0
    await req('PUT', `/api/judge/performances/${p2PerfId}/score`, 'tok-judge-gmail', { score: 5 });
    await req('PUT', `/api/judge/performances/${p2PerfId}/score`, 'tok-judge-2', { score: 10 });
    const complete2 = await req(
      'POST',
      `/api/admin/performances/${p2PerfId}/complete`,
      adminToken,
    );
    assert.equal(complete2.status, 200);
    assert.ok(Math.abs(complete2.json.data.finalScore - 6.0) < 1e-9);

    // Leaderboard exposes strictly 3 fields sorted descending
    const finalLeaderboard = await req('GET', '/api/leaderboard');
    assert.equal(finalLeaderboard.status, 200);
    assert.equal(finalLeaderboard.json.data.entries.length, 2);
    assert.equal(finalLeaderboard.json.data.entries[0].rollNumber, '22051001');
    assert.equal(finalLeaderboard.json.data.entries[1].rollNumber, '22051002');
    for (const entry of finalLeaderboard.json.data.entries) {
      assert.deepEqual(Object.keys(entry).sort(), ['name', 'rollNumber', 'score']);
    }
  } finally {
    await close();
  }
});

test('Hidden /admin secret gate, env override, judge listing, and automatic verification flow', async () => {
  let envSecret: string | undefined = undefined;
  const { req, close } = await createTestServer({
    getAdminSecret: () => envSecret,
  });

  try {
    // 1. Unauthenticated admin routes are rejected
    const unauthJudges = await req('GET', '/api/admin/judges');
    assert.equal(unauthJudges.status, 401);
    const unauthPerfs = await req('GET', '/api/admin/performances');
    assert.equal(unauthPerfs.status, 401);
    const badBearer = await req('GET', '/api/admin/judges', 'forged.admin.token');
    assert.equal(badBearer.status, 401);

    // 2. Register a pending judge, a participant, and an audience user
    await req('POST', '/api/auth/register-role', 'tok-judge-gmail', { requestedRole: 'JUDGE' });
    await req('POST', '/api/auth/register-role', 'tok-judge-2', { requestedRole: 'JUDGE' });
    await req('POST', '/api/auth/register-role', 'tok-part-1', { requestedRole: 'PARTICIPANT' });
    await req('POST', '/api/auth/register-role', 'tok-aud-1', { requestedRole: 'AUDIENCE' });

    const beforeVerify = await req('GET', '/api/participants', 'tok-judge-gmail');
    assert.equal(beforeVerify.status, 403);
    assert.equal(beforeVerify.json.code, 'JUDGE_PENDING_APPROVAL');

    // 3. When ADMIN_SECRET env is unset and DB has no secret, /api/admin/status reports needsSetup: true
    const initStatus = await req('GET', '/api/admin/status');
    assert.equal(initStatus.status, 200);
    assert.equal(initStatus.json.data.envConfigured, false);
    assert.equal(initStatus.json.data.needsSetup, true);

    // Reject weak initial secret
    const weakSetup = await req('POST', '/api/admin/setup', undefined, { secret: '123' });
    assert.equal(weakSetup.status, 400);

    // Claim initial secret succeeds once and locks future claims
    const setupRes = await req('POST', '/api/admin/setup', undefined, { secret: 'nss-initial-secret' });
    assert.equal(setupRes.status, 200);
    assert.ok(typeof setupRes.json.data.token === 'string');

    const secondSetup = await req('POST', '/api/admin/setup', undefined, { secret: 'another-secret' });
    assert.equal(secondSetup.status, 409);

    const statusAfterSetup = await req('GET', '/api/admin/status');
    assert.equal(statusAfterSetup.json.data.needsSetup, false);

    // Wrong login rejected, claimed secret accepted
    const wrongLogin = await req('POST', '/api/admin/login', undefined, { secret: 'wrong-pass' });
    assert.equal(wrongLogin.status, 401);

    const claimedLogin = await req('POST', '/api/admin/login', undefined, {
      secret: 'nss-initial-secret',
    });
    assert.equal(claimedLogin.status, 200);

    // 4. Setting ADMIN_SECRET env overrides the claimed secret
    envSecret = 'env-kiit-secret-2026';
    const envStatus = await req('GET', '/api/admin/status');
    assert.equal(envStatus.json.data.envConfigured, true);
    assert.equal(envStatus.json.data.needsSetup, false);

    const oldSecretLogin = await req('POST', '/api/admin/login', undefined, {
      secret: 'nss-initial-secret',
    });
    assert.equal(oldSecretLogin.status, 401);

    const envLogin = await req('POST', '/api/admin/login', undefined, {
      secret: 'env-kiit-secret-2026',
    });
    assert.equal(envLogin.status, 200);
    const adminToken = envLogin.json.data.token as string;

    // 5. Admin judge listing returns strictly Judges (no participants or audience)
    const listRes = await req('GET', '/api/admin/judges', adminToken);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.data.judges.length, 2);
    const emails = listRes.json.data.judges.map((j: any) => j.email).sort();
    assert.deepEqual(emails, ['chief.judge@gmail.com', 'judge2@kiit.ac.in']);
    assert.equal(listRes.json.data.judges[0].judgeVerified, false);

    // Attempting to verify a non-judge UID returns 404
    const verifyParticipant = await req('POST', '/api/admin/judges/part_1/verify', adminToken);
    assert.equal(verifyParticipant.status, 404);

    // 6. Verify judge_1 -> automatically unlocks Judge panel without manual DB edits
    const verifyRes = await req('POST', '/api/admin/judges/judge_1/verify', adminToken);
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.json.data.judge.uid, 'judge_1');
    assert.equal(verifyRes.json.data.judge.judgeVerified, true);

    const afterVerify = await req('GET', '/api/participants', 'tok-judge-gmail');
    assert.equal(afterVerify.status, 200);
    assert.equal(afterVerify.json.data.participants.length, 1);

    // Verify list now shows judge_1 verified and judge_2 still pending
    const listAfter = await req('GET', '/api/admin/judges', adminToken);
    const j1Row = listAfter.json.data.judges.find((j: any) => j.uid === 'judge_1');
    const j2Row = listAfter.json.data.judges.find((j: any) => j.uid === 'judge_2');
    assert.equal(j1Row.judgeVerified, true);
    assert.equal(j2Row.judgeVerified, false);
  } finally {
    await close();
  }
});

test('PERMISSION_DENIED returns 503 naming the active runtime service account and project', async () => {
  const brokenStore = new MemoryDataStore();
  brokenStore.listPublicLeaderboard = async () => {
    const err: any = new Error('7 PERMISSION_DENIED: Missing or insufficient permissions.');
    err.code = 7;
    throw err;
  };
  const app = express();
  app.use(
    '/api',
    createApiRouter({
      votingService: new VotingService(brokenStore),
      verifyIdToken: async () => TOKENS['tok-aud-1'],
      resolveServiceAccountEmail: async () => 'example-runtime-sa@project.iam.gserviceaccount.com',
      projectId: 'audience-voting-platform',
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/leaderboard`);
    assert.equal(res.status, 503);
    const body = (await res.json()) as any;
    assert.equal(body.code, 'INTERNAL_ERROR');
    assert.match(body.message, /roles\/datastore\.user/);
    assert.match(body.message, /example-runtime-sa@project\.iam\.gserviceaccount\.com/);
    assert.match(body.message, /audience-voting-platform/);
    assert.match(body.message, /Missing or insufficient permissions/);
    assert.equal(body.details.serviceAccount, 'example-runtime-sa@project.iam.gserviceaccount.com');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Faculty non-roll @kiit.ac.in judge registration, Admin skip-voting complete with 0 audience score, and cross-judge lock', async () => {
  const { store, req, close } = await createTestServer({
    getAdminSecret: () => 'test-organizer-secret',
  });
  try {
    const adminLogin = await req('POST', '/api/admin/login', undefined, {
      secret: 'test-organizer-secret',
    });
    const adminToken = adminLogin.json.data.token as string;

    // 1. Malformed email rejected; teacher non-roll @kiit.ac.in email & gmail accepted for JUDGE
    const badEmail = await req('POST', '/api/auth/register-role', 'tok-judge-bad-email', {
      requestedRole: 'JUDGE',
    });
    assert.equal(badEmail.status, 400);

    const facReg = await req('POST', '/api/auth/register-role', 'tok-judge-faculty', {
      requestedRole: 'JUDGE',
    });
    assert.equal(facReg.status, 200);
    assert.equal(facReg.json.data.profile.role, 'JUDGE');
    assert.equal(facReg.json.data.profile.rollNumber, undefined);

    const gReg = await req('POST', '/api/auth/register-role', 'tok-judge-gmail', {
      requestedRole: 'JUDGE',
    });
    assert.equal(gReg.status, 200);

    // Approve both judges
    store.users.set('judge_faculty', { ...store.users.get('judge_faculty')!, judgeVerified: true });
    store.users.set('judge_1', { ...store.users.get('judge_1')!, judgeVerified: true });

    // Register participant
    await req('POST', '/api/auth/register-role', 'tok-part-1', { requestedRole: 'PARTICIPANT' });

    // Before marks are entered, Admin sees judgeScoreCount=0 and canComplete=false
    const adminBefore = await req('GET', '/api/admin/performances', adminToken);
    const adminRow0 = adminBefore.json.data.performances[0];
    assert.equal(adminRow0.judgeScoreCount, 0);
    assert.equal(adminRow0.canComplete, false);
    const perfId = adminRow0.performanceId;

    // Faculty judge scores 9, Gmail judge scores 7 -> judge mean = 8.0
    await req('PUT', `/api/judge/performances/${perfId}/score`, 'tok-judge-faculty', { score: 9 });
    await req('PUT', `/api/judge/performances/${perfId}/score`, 'tok-judge-gmail', { score: 7 });

    const adminAfterScore = await req('GET', '/api/admin/performances', adminToken);
    assert.equal(adminAfterScore.json.data.performances[0].judgeScoreCount, 2);
    assert.equal(adminAfterScore.json.data.performances[0].canComplete, true);
    assert.equal(adminAfterScore.json.data.performances[0].audienceSessionState, 'NONE');

    // Judges cannot complete directly
    const judgeCompleteDenied = await req(
      'POST',
      `/api/judge/performances/${perfId}/complete`,
      'tok-judge-faculty',
    );
    assert.equal(judgeCompleteDenied.status, 403);

    const prevVersion = store.eventStateCurrent?.version ?? 0;

    // Admin completes WITHOUT starting audience voting -> audienceScore = 0, final = 0.8 * 8.0 + 0 = 6.40
    const completeRes = await req(
      'POST',
      `/api/admin/performances/${perfId}/complete`,
      adminToken,
    );
    assert.equal(completeRes.status, 200);
    assert.ok(Math.abs(completeRes.json.data.finalScore - 6.4) < 1e-9);

    // eventState/current version bumped so connected Judge panels auto-refresh and lock
    assert.ok((store.eventStateCurrent?.version ?? 0) > prevVersion);

    // Voting is now permanently disabled and scores are locked across ALL judges
    const lateVote = await req(
      'POST',
      `/api/admin/performances/${perfId}/start-voting`,
      adminToken,
    );
    assert.equal(lateVote.status, 409);
    assert.equal(lateVote.json.code, 'PERFORMANCE_COMPLETED');

    const judge1Edit = await req('PUT', `/api/judge/performances/${perfId}/score`, 'tok-judge-faculty', { score: 1 });
    assert.equal(judge1Edit.status, 409);
    assert.equal(judge1Edit.json.code, 'PERFORMANCE_COMPLETED');

    const judge2Edit = await req('PUT', `/api/judge/performances/${perfId}/score`, 'tok-judge-gmail', { score: 10 });
    assert.equal(judge2Edit.status, 409);
    assert.equal(judge2Edit.json.code, 'PERFORMANCE_COMPLETED');

    const rosterAfterLock = await req('GET', '/api/participants', 'tok-judge-gmail');
    assert.equal(rosterAfterLock.json.data.participants[0].status, 'COMPLETED');
    assert.equal(rosterAfterLock.json.data.participants[0].canComplete, false);
  } finally {
    await close();
  }
});

test('Admin DELETE /api/admin/data requires auth and confirmation, then wipes every collection and allows clean re-testing', async () => {
  const { store, req, close } = await createTestServer({
    getAdminSecret: () => 'env-wipe-secret-2026',
  });
  try {
    const adminLogin = await req('POST', '/api/admin/login', undefined, {
      secret: 'env-wipe-secret-2026',
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.json.data.token as string;

    // 1. Seed data across every collection & subcollection (users, claims, eventConfig, eventState,
    // performances, judgeScores, audienceVotes, voteShards, votingSessions, publicParticipants,
    // publicLeaderboard, and adminConfig)
    await req('POST', '/api/auth/register-role', 'tok-judge-gmail', { requestedRole: 'JUDGE' });
    await req('POST', '/api/auth/register-role', 'tok-part-1', { requestedRole: 'PARTICIPANT' });
    await req('POST', '/api/auth/register-role', 'tok-aud-1', { requestedRole: 'AUDIENCE' });
    await req('POST', '/api/admin/judges/judge_1/verify', adminToken);

    const roster = await req('GET', '/api/participants', 'tok-judge-gmail');
    const perfId = roster.json.data.participants[0].performanceId as string;

    await req('PUT', `/api/judge/performances/${perfId}/score`, 'tok-judge-gmail', { score: 9 });
    const startVote = await req(
      'POST',
      `/api/admin/performances/${perfId}/start-voting`,
      adminToken,
    );
    const sessionId = startVote.json.data.sessionId as string;
    await req('POST', '/api/audience/vote', 'tok-aud-1', { sessionId, score: 8 });
    store.setNow(startVote.json.data.endsAtMs);
    await req('POST', `/api/admin/performances/${perfId}/complete`, adminToken);

    // Also seed a fallback adminConfig doc to prove nothing is kept
    store.adminSecretConfig = {
      saltHex: 'aa',
      hashHex: 'bb',
      createdAtMs: store.nowMs(),
      updatedAtMs: store.nowMs(),
    };

    assert.equal(store.users.size, 3);
    assert.equal(store.identityClaims.size, 3);
    assert.equal(store.performances.size, 1);
    assert.equal(store.votingSessions.size, 1);
    assert.equal(store.publicLeaderboard.size, 1);
    assert.ok(store.adminSecretConfig !== null);

    // 2. Reject unauthenticated or unconfirmed requests
    const unauthDelete = await req('DELETE', '/api/admin/data', undefined, {
      confirm: 'DELETE_ALL_DATA',
    });
    assert.equal(unauthDelete.status, 401);

    const missingConfirm = await req('DELETE', '/api/admin/data', adminToken, {});
    assert.equal(missingConfirm.status, 400);
    assert.equal(missingConfirm.json.code, 'INVALID_REQUEST');

    const wrongConfirm = await req('DELETE', '/api/admin/data', adminToken, {
      confirm: 'WRONG',
    });
    assert.equal(wrongConfirm.status, 400);

    // Verify nothing was deleted by rejected attempts
    assert.equal(store.users.size, 3);

    // 3. Confirmed admin delete wipes every single collection and subcollection
    const deleteRes = await req('DELETE', '/api/admin/data', adminToken, {
      confirm: 'DELETE_ALL_DATA',
    });
    assert.equal(deleteRes.status, 200);
    assert.ok(deleteRes.json.data.deletedDocuments > 10);
    assert.deepEqual(deleteRes.json.data.deletedCollections, [
      'adminConfig',
      'eventConfig',
      'eventState',
      'identityClaims',
      'performances',
      'publicLeaderboard',
      'publicParticipants',
      'users',
      'votingSessions',
    ]);

    assert.equal(store.users.size, 0);
    assert.equal(store.identityClaims.size, 0);
    assert.equal(store.eventConfigs.size, 0);
    assert.equal(store.eventStateCurrent, null);
    assert.equal(store.performances.size, 0);
    assert.equal(store.judgeScores.size, 0);
    assert.equal(store.audienceVotes.size, 0);
    assert.equal(store.voteShards.size, 0);
    assert.equal(store.votingSessions.size, 0);
    assert.equal(store.publicParticipants.size, 0);
    assert.equal(store.publicLeaderboard.size, 0);
    assert.equal(store.adminSecretConfig, null);

    // 4. All read endpoints reflect a completely clean database
    const lbAfter = await req('GET', '/api/leaderboard');
    assert.equal(lbAfter.status, 200);
    assert.equal(lbAfter.json.data.entries.length, 0);

    const judgesAfter = await req('GET', '/api/admin/judges', adminToken);
    assert.equal(judgesAfter.status, 200);
    assert.equal(judgesAfter.json.data.judges.length, 0);

    const perfsAfter = await req('GET', '/api/admin/performances', adminToken);
    assert.equal(perfsAfter.status, 200);
    assert.equal(perfsAfter.json.data.performances.length, 0);

    const meAfter = await req('GET', '/api/me', 'tok-part-1');
    assert.equal(meAfter.status, 200);
    assert.equal(meAfter.json.data.registered, false);

    // 5. Previously registered user can re-register cleanly (even under a different role!)
    const reReg = await req('POST', '/api/auth/register-role', 'tok-part-1', {
      requestedRole: 'AUDIENCE',
    });
    assert.equal(reReg.status, 200);
    assert.equal(reReg.json.data.profile.role, 'AUDIENCE');

    // 6. Calling delete-all again on an empty database returns 0 safely
    await req('DELETE', '/api/admin/data', adminToken, { confirm: 'DELETE_ALL_DATA' });
    const emptyAgain = await req('DELETE', '/api/admin/data', adminToken, {
      confirm: 'DELETE_ALL_DATA',
    });
    assert.equal(emptyAgain.status, 200);
    assert.equal(emptyAgain.json.data.deletedDocuments, 0);
    assert.deepEqual(emptyAgain.json.data.deletedCollections, []);
  } finally {
    await close();
  }
});