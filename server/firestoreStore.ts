import { Timestamp, type Firestore, type Transaction } from 'firebase-admin/firestore';
import type { EventConfigSummary, EventStateCurrent, UserProfile } from '../src/shared/types';
import type {
  DataStore,
  StoredAdminSecretConfig,
  StoredAudienceVote,
  StoredIdentityClaim,
  StoredJudgeScore,
  StoredPerformance,
  StoredPublicLeaderboardEntry,
  StoredPublicParticipant,
  StoredVoteShard,
  StoredVotingSession,
  TransactionContext,
  TransactionOptions,
} from './votingService';
import {
  LeaseCoordinator,
  LeaseUnavailableError,
  type LeaseBackend,
  type LeaseOptions,
} from './concurrency';

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (val && typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function nullableTsToMs(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  return tsToMs(val);
}

function docToUser(data: FirebaseFirestore.DocumentData): UserProfile {
  return {
    uid: String(data.uid),
    role: data.role,
    email: String(data.email),
    displayName: String(data.displayName),
    ...(data.photoURL ? { photoURL: String(data.photoURL) } : {}),
    ...(data.rollNumber ? { rollNumber: String(data.rollNumber) } : {}),
    ...(typeof data.judgeVerified === 'boolean' ? { judgeVerified: data.judgeVerified } : {}),
    createdAtMs: tsToMs(data.createdAt),
    updatedAtMs: tsToMs(data.updatedAt),
  };
}

function docToPerformance(id: string, data: FirebaseFirestore.DocumentData): StoredPerformance {
  return {
    performanceId: id,
    eventId: String(data.eventId),
    participantUid: String(data.participantUid),
    participantName: String(data.participantName),
    rollNumber: String(data.rollNumber),
    status: data.status,
    audienceSessionId: data.audienceSessionId ?? null,
    judgeScoreCount: Number(data.judgeScoreCount ?? 0),
    judgeAverage: typeof data.judgeAverage === 'number' ? data.judgeAverage : null,
    audienceVoteCount: Number(data.audienceVoteCount ?? 0),
    audienceAverage: typeof data.audienceAverage === 'number' ? data.audienceAverage : null,
    finalScore: typeof data.finalScore === 'number' ? data.finalScore : null,
    createdAtMs: tsToMs(data.createdAt),
    startedAtMs: nullableTsToMs(data.startedAt),
    completedAtMs: nullableTsToMs(data.completedAt),
    publishedAtMs: nullableTsToMs(data.publishedAt),
    completedByUid: data.completedByUid ?? null,
  };
}

function docToEventState(data: FirebaseFirestore.DocumentData): EventStateCurrent {
  return {
    eventId: String(data.eventId),
    activeSessionId: data.activeSessionId ?? null,
    performanceId: data.performanceId ?? null,
    participantUid: data.participantUid ?? null,
    participantName: data.participantName ?? null,
    rollNumber: data.rollNumber ?? null,
    startedAtMs: nullableTsToMs(data.startedAt),
    endsAtMs: nullableTsToMs(data.endsAt),
    version: Number(data.version ?? 0),
    updatedAtMs: tsToMs(data.updatedAt),
  };
}

function docToSession(id: string, data: FirebaseFirestore.DocumentData): StoredVotingSession {
  return {
    sessionId: id,
    eventId: String(data.eventId),
    performanceId: String(data.performanceId),
    participantUid: String(data.participantUid),
    participantName: String(data.participantName),
    rollNumber: String(data.rollNumber),
    startedByUid: String(data.startedByUid),
    startedAtMs: tsToMs(data.startedAt),
    endsAtMs: tsToMs(data.endsAt),
    status: data.status,
    closedAtMs: nullableTsToMs(data.closedAt),
    createdAtMs: tsToMs(data.createdAt),
  };
}

class FirestoreTransactionContext implements TransactionContext {
  constructor(
    private readonly db: Firestore,
    private readonly tx: Transaction,
  ) {}

  async getUser(uid: string): Promise<UserProfile | null> {
    const snap = await this.tx.get(this.db.collection('users').doc(uid));
    return snap.exists ? docToUser(snap.data()!) : null;
  }

  async setUser(user: UserProfile): Promise<void> {
    this.tx.set(this.db.collection('users').doc(user.uid), {
      uid: user.uid,
      role: user.role,
      email: user.email,
      displayName: user.displayName,
      ...(user.photoURL ? { photoURL: user.photoURL } : {}),
      ...(user.rollNumber ? { rollNumber: user.rollNumber } : {}),
      ...(typeof user.judgeVerified === 'boolean' ? { judgeVerified: user.judgeVerified } : {}),
      createdAt: Timestamp.fromMillis(user.createdAtMs),
      updatedAt: Timestamp.fromMillis(user.updatedAtMs),
    });
  }

  async getIdentityClaim(emailHash: string): Promise<StoredIdentityClaim | null> {
    const snap = await this.tx.get(this.db.collection('identityClaims').doc(emailHash));
    if (!snap.exists) return null;
    const data = snap.data()!;
    return {
      uid: String(data.uid),
      role: data.role,
      emailHash: String(data.emailHash),
      claimedAtMs: tsToMs(data.claimedAt),
    };
  }

  async setIdentityClaim(claim: StoredIdentityClaim): Promise<void> {
    this.tx.set(this.db.collection('identityClaims').doc(claim.emailHash), {
      uid: claim.uid,
      role: claim.role,
      emailHash: claim.emailHash,
      claimedAt: Timestamp.fromMillis(claim.claimedAtMs),
    });
  }

  async getEventConfig(eventId: string): Promise<EventConfigSummary | null> {
    const snap = await this.tx.get(this.db.collection('eventConfig').doc(eventId));
    if (!snap.exists) return null;
    const d = snap.data()!;
    return {
      eventId,
      eventName: String(d.eventName),
      isOpen: Boolean(d.isOpen),
      audienceVotingEnabled: Boolean(d.audienceVotingEnabled),
      votingDurationSeconds: Number(d.votingDurationSeconds ?? 90),
      judgeWeight: Number(d.judgeWeight ?? 0.8),
      audienceWeight: Number(d.audienceWeight ?? 0.2),
    };
  }

  async setEventConfig(config: EventConfigSummary): Promise<void> {
    const now = Timestamp.now();
    this.tx.set(this.db.collection('eventConfig').doc(config.eventId), {
      eventName: config.eventName,
      isOpen: config.isOpen,
      audienceVotingEnabled: config.audienceVotingEnabled,
      votingDurationSeconds: config.votingDurationSeconds,
      judgeWeight: config.judgeWeight,
      audienceWeight: config.audienceWeight,
      createdAt: now,
      updatedAt: now,
    });
  }

  async getEventStateCurrent(): Promise<EventStateCurrent | null> {
    const snap = await this.tx.get(this.db.collection('eventState').doc('current'));
    return snap.exists ? docToEventState(snap.data()!) : null;
  }

  async setEventStateCurrent(state: EventStateCurrent): Promise<void> {
    this.tx.set(this.db.collection('eventState').doc('current'), {
      eventId: state.eventId,
      activeSessionId: state.activeSessionId,
      performanceId: state.performanceId,
      participantUid: state.participantUid,
      participantName: state.participantName,
      rollNumber: state.rollNumber,
      startedAt: state.startedAtMs !== null ? Timestamp.fromMillis(state.startedAtMs) : null,
      endsAt: state.endsAtMs !== null ? Timestamp.fromMillis(state.endsAtMs) : null,
      version: state.version,
      updatedAt: Timestamp.fromMillis(state.updatedAtMs),
    });
  }

  async getAdminSecretConfig(): Promise<StoredAdminSecretConfig | null> {
    const snap = await this.tx.get(this.db.collection('adminConfig').doc('secret'));
    if (!snap.exists) return null;
    const d = snap.data()!;
    return {
      saltHex: String(d.saltHex),
      hashHex: String(d.hashHex),
      createdAtMs: tsToMs(d.createdAt),
      updatedAtMs: tsToMs(d.updatedAt),
    };
  }

  async setAdminSecretConfig(config: StoredAdminSecretConfig): Promise<void> {
    this.tx.set(this.db.collection('adminConfig').doc('secret'), {
      saltHex: config.saltHex,
      hashHex: config.hashHex,
      createdAt: Timestamp.fromMillis(config.createdAtMs),
      updatedAt: Timestamp.fromMillis(config.updatedAtMs),
    });
  }

  async getPerformance(performanceId: string): Promise<StoredPerformance | null> {
    const snap = await this.tx.get(this.db.collection('performances').doc(performanceId));
    return snap.exists ? docToPerformance(snap.id, snap.data()!) : null;
  }

  async setPerformance(perf: StoredPerformance): Promise<void> {
    this.tx.set(this.db.collection('performances').doc(perf.performanceId), {
      eventId: perf.eventId,
      participantUid: perf.participantUid,
      participantName: perf.participantName,
      rollNumber: perf.rollNumber,
      status: perf.status,
      audienceSessionId: perf.audienceSessionId,
      judgeScoreCount: perf.judgeScoreCount,
      judgeAverage: perf.judgeAverage,
      audienceVoteCount: perf.audienceVoteCount,
      audienceAverage: perf.audienceAverage,
      finalScore: perf.finalScore,
      createdAt: Timestamp.fromMillis(perf.createdAtMs),
      startedAt: perf.startedAtMs !== null ? Timestamp.fromMillis(perf.startedAtMs) : null,
      completedAt: perf.completedAtMs !== null ? Timestamp.fromMillis(perf.completedAtMs) : null,
      publishedAt: perf.publishedAtMs !== null ? Timestamp.fromMillis(perf.publishedAtMs) : null,
      completedByUid: perf.completedByUid,
    });
  }

  async getJudgeScore(performanceId: string, judgeUid: string): Promise<StoredJudgeScore | null> {
    const ref = this.db
      .collection('performances')
      .doc(performanceId)
      .collection('judgeScores')
      .doc(judgeUid);
    const snap = await this.tx.get(ref);
    if (!snap.exists) return null;
    const d = snap.data()!;
    return {
      judgeUid: String(d.judgeUid),
      score: Number(d.score),
      submittedAtMs: tsToMs(d.submittedAt),
      updatedAtMs: tsToMs(d.updatedAt),
    };
  }

  async listJudgeScores(performanceId: string): Promise<StoredJudgeScore[]> {
    const colRef = this.db
      .collection('performances')
      .doc(performanceId)
      .collection('judgeScores');
    const snap = await this.tx.get(colRef);
    return snap.docs.map((doc) => {
      const d = doc.data();
      return {
        judgeUid: String(d.judgeUid),
        score: Number(d.score),
        submittedAtMs: tsToMs(d.submittedAt),
        updatedAtMs: tsToMs(d.updatedAt),
      };
    });
  }

  async setJudgeScore(performanceId: string, score: StoredJudgeScore): Promise<void> {
    const ref = this.db
      .collection('performances')
      .doc(performanceId)
      .collection('judgeScores')
      .doc(score.judgeUid);
    this.tx.set(ref, {
      judgeUid: score.judgeUid,
      score: score.score,
      submittedAt: Timestamp.fromMillis(score.submittedAtMs),
      updatedAt: Timestamp.fromMillis(score.updatedAtMs),
    });
  }

  async getAudienceVote(performanceId: string, audienceUid: string): Promise<StoredAudienceVote | null> {
    const ref = this.db
      .collection('performances')
      .doc(performanceId)
      .collection('audienceVotes')
      .doc(audienceUid);
    const snap = await this.tx.get(ref);
    if (!snap.exists) return null;
    const d = snap.data()!;
    return {
      audienceUid: String(d.audienceUid),
      score: Number(d.score),
      votingSessionId: String(d.votingSessionId),
      submittedAtMs: tsToMs(d.submittedAt),
    };
  }

  async setAudienceVote(performanceId: string, vote: StoredAudienceVote): Promise<void> {
    const ref = this.db
      .collection('performances')
      .doc(performanceId)
      .collection('audienceVotes')
      .doc(vote.audienceUid);
    this.tx.set(ref, {
      audienceUid: vote.audienceUid,
      score: vote.score,
      votingSessionId: vote.votingSessionId,
      submittedAt: Timestamp.fromMillis(vote.submittedAtMs),
    });
  }

  async getVoteShard(performanceId: string, shardId: string): Promise<StoredVoteShard | null> {
    const ref = this.db
      .collection('performances')
      .doc(performanceId)
      .collection('audienceVoteShards')
      .doc(shardId);
    const snap = await this.tx.get(ref);
    if (!snap.exists) return null;
    const d = snap.data()!;
    return {
      count: Number(d.count ?? 0),
      sum: Number(d.sum ?? 0),
    };
  }

  async listVoteShards(performanceId: string): Promise<StoredVoteShard[]> {
    const colRef = this.db
      .collection('performances')
      .doc(performanceId)
      .collection('audienceVoteShards');
    const snap = await this.tx.get(colRef);
    return snap.docs.map((doc) => {
      const d = doc.data();
      return {
        count: Number(d.count ?? 0),
        sum: Number(d.sum ?? 0),
      };
    });
  }

  async setVoteShard(performanceId: string, shardId: string, shard: StoredVoteShard): Promise<void> {
    const ref = this.db
      .collection('performances')
      .doc(performanceId)
      .collection('audienceVoteShards')
      .doc(shardId);
    this.tx.set(ref, {
      count: shard.count,
      sum: shard.sum,
    });
  }

  async getVotingSession(sessionId: string): Promise<StoredVotingSession | null> {
    const snap = await this.tx.get(this.db.collection('votingSessions').doc(sessionId));
    return snap.exists ? docToSession(snap.id, snap.data()!) : null;
  }

  async setVotingSession(session: StoredVotingSession): Promise<void> {
    this.tx.set(this.db.collection('votingSessions').doc(session.sessionId), {
      eventId: session.eventId,
      performanceId: session.performanceId,
      participantUid: session.participantUid,
      participantName: session.participantName,
      rollNumber: session.rollNumber,
      startedByUid: session.startedByUid,
      startedAt: Timestamp.fromMillis(session.startedAtMs),
      endsAt: Timestamp.fromMillis(session.endsAtMs),
      status: session.status,
      closedAt: session.closedAtMs !== null ? Timestamp.fromMillis(session.closedAtMs) : null,
      createdAt: Timestamp.fromMillis(session.createdAtMs),
    });
  }

  async setPublicParticipant(participant: StoredPublicParticipant): Promise<void> {
    this.tx.set(this.db.collection('publicParticipants').doc(participant.participantUid), {
      participantUid: participant.participantUid,
      displayName: participant.displayName,
      rollNumber: participant.rollNumber,
    });
  }

  async setPublicLeaderboardEntry(entry: StoredPublicLeaderboardEntry): Promise<void> {
    this.tx.set(this.db.collection('publicLeaderboard').doc(entry.participantUid), {
      displayName: entry.displayName,
      rollNumber: entry.rollNumber,
      finalScore: entry.finalScore,
    });
  }
}

export class FirestoreDataStore implements DataStore {
  private readonly leaseCoordinator: LeaseCoordinator;
  private readonly lockSweepTimer: ReturnType<typeof setInterval>;
  private lockSweepRunning = false;

  constructor(private readonly db: Firestore) {
    const backend: LeaseBackend = {
      acquireOnce: (ownerId, lockKeys, nowMs, leaseMs) =>
        this.acquireLocksOnce(ownerId, lockKeys, nowMs, leaseMs),
      release: (ownerId, lockKeys) => this.releaseLocks(ownerId, lockKeys),
    };
    this.leaseCoordinator = new LeaseCoordinator(backend);
    this.lockSweepTimer = setInterval(() => {
      void this.sweepExpiredLocks();
    }, 15_000);
    (this.lockSweepTimer as unknown as { unref?: () => void }).unref?.();
  }

  nowMs(): number {
    return Date.now();
  }

  async runTransaction<T>(
    fn: (tx: TransactionContext) => Promise<T>,
    options: TransactionOptions = {},
  ): Promise<T> {
    return this.leaseCoordinator.withLeases(
      options.lockKeys ?? [],
      () =>
        this.db.runTransaction(async (tx) => {
          const ctx = new FirestoreTransactionContext(this.db, tx);
          return fn(ctx);
        }),
      options,
    );
  }

  async runExclusive<T>(
    lockKeys: string[],
    fn: () => Promise<T>,
    options?: LeaseOptions,
  ): Promise<T> {
    return this.leaseCoordinator.withLeases(lockKeys, fn, options);
  }

  private lockRef(lockKey: string) {
    return this.db.collection('concurrencyLocks').doc(encodeURIComponent(lockKey));
  }

  private async acquireLocksOnce(
    ownerId: string,
    lockKeys: string[],
    nowMs: number,
    leaseMs: number,
  ): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const refs = lockKeys.map((key) => this.lockRef(key));
      const snapshots = await Promise.all(refs.map((ref) => tx.get(ref)));
      const blocked = snapshots.find((snapshot) => {
        if (!snapshot.exists) return false;
        const expiresAt = snapshot.data()?.expiresAt;
        const expiresAtMs = expiresAt instanceof Timestamp ? expiresAt.toMillis() : Number(expiresAt);
        return Number.isFinite(expiresAtMs) && expiresAtMs > nowMs && snapshot.data()?.ownerId !== ownerId;
      });
      if (blocked) {
        const expiresAt = blocked.data()?.expiresAt;
        const expiresAtMs = expiresAt instanceof Timestamp ? expiresAt.toMillis() : nowMs + 100;
        throw new LeaseUnavailableError(lockKeys, Math.max(1, expiresAtMs - nowMs));
      }

      for (let index = 0; index < refs.length; index += 1) {
        tx.set(refs[index], {
          resource: lockKeys[index],
          ownerId,
          acquiredAt: Timestamp.fromMillis(nowMs),
          expiresAt: Timestamp.fromMillis(nowMs + leaseMs),
        });
      }
    });
  }

  private async releaseLocks(ownerId: string, lockKeys: string[]): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const refs = lockKeys.map((key) => this.lockRef(key));
      const snapshots = await Promise.all(refs.map((ref) => tx.get(ref)));
      snapshots.forEach((snapshot, index) => {
        if (snapshot.exists && snapshot.data()?.ownerId === ownerId) tx.delete(refs[index]);
      });
    });
  }

  private async sweepExpiredLocks(): Promise<void> {
    if (this.lockSweepRunning) return;
    this.lockSweepRunning = true;
    try {
      const nowMs = Date.now();
      const snapshot = await this.db
        .collection('concurrencyLocks')
        .where('expiresAt', '<=', Timestamp.fromMillis(nowMs))
        .limit(100)
        .get();
      await Promise.all(
        snapshot.docs.map(async (doc) => {
          await this.db.runTransaction(async (tx) => {
            const current = await tx.get(doc.ref);
            if (!current.exists) return;
            const expiresAt = current.data()?.expiresAt;
            const expiresAtMs = expiresAt instanceof Timestamp ? expiresAt.toMillis() : Number(expiresAt);
            if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) tx.delete(doc.ref);
          });
        }),
      );
    } catch {
      // Cleanup is best-effort. Any future acquirer also reclaims expired leases.
    } finally {
      this.lockSweepRunning = false;
    }
  }

  async getUser(uid: string): Promise<UserProfile | null> {
    const snap = await this.db.collection('users').doc(uid).get();
    return snap.exists ? docToUser(snap.data()!) : null;
  }

  async listJudges(): Promise<UserProfile[]> {
    const snap = await this.db.collection('users').where('role', '==', 'JUDGE').get();
    return snap.docs.map((doc) => docToUser(doc.data()));
  }

  async getAdminSecretConfig(): Promise<StoredAdminSecretConfig | null> {
    const snap = await this.db.collection('adminConfig').doc('secret').get();
    if (!snap.exists) return null;
    const d = snap.data()!;
    return {
      saltHex: String(d.saltHex),
      hashHex: String(d.hashHex),
      createdAtMs: tsToMs(d.createdAt),
      updatedAtMs: tsToMs(d.updatedAt),
    };
  }

  async getEventConfig(eventId: string): Promise<EventConfigSummary | null> {
    const snap = await this.db.collection('eventConfig').doc(eventId).get();
    if (!snap.exists) return null;
    const d = snap.data()!;
    return {
      eventId,
      eventName: String(d.eventName),
      isOpen: Boolean(d.isOpen),
      audienceVotingEnabled: Boolean(d.audienceVotingEnabled),
      votingDurationSeconds: Number(d.votingDurationSeconds ?? 90),
      judgeWeight: Number(d.judgeWeight ?? 0.8),
      audienceWeight: Number(d.audienceWeight ?? 0.2),
    };
  }

  async getEventStateCurrent(): Promise<EventStateCurrent | null> {
    const snap = await this.db.collection('eventState').doc('current').get();
    return snap.exists ? docToEventState(snap.data()!) : null;
  }

  async getPerformance(performanceId: string): Promise<StoredPerformance | null> {
    const snap = await this.db.collection('performances').doc(performanceId).get();
    return snap.exists ? docToPerformance(snap.id, snap.data()!) : null;
  }

  async listPerformancesByEvent(eventId: string): Promise<StoredPerformance[]> {
    const snap = await this.db
      .collection('performances')
      .where('eventId', '==', eventId)
      .get();
    return snap.docs.map((doc) => docToPerformance(doc.id, doc.data()));
  }

  async listJudgeScoresForJudge(
    performanceIds: string[],
    judgeUid: string,
  ): Promise<Map<string, StoredJudgeScore>> {
    const result = new Map<string, StoredJudgeScore>();
    if (performanceIds.length === 0) return result;

    const refs = performanceIds.map((pid) =>
      this.db.collection('performances').doc(pid).collection('judgeScores').doc(judgeUid),
    );
    const snaps = await this.db.getAll(...refs);
    snaps.forEach((snap, idx) => {
      if (snap.exists) {
        const d = snap.data()!;
        result.set(performanceIds[idx], {
          judgeUid: String(d.judgeUid),
          score: Number(d.score),
          submittedAtMs: tsToMs(d.submittedAt),
          updatedAtMs: tsToMs(d.updatedAt),
        });
      }
    });
    return result;
  }

  async listAllJudgeScoresByPerformance(
    performanceIds: string[],
  ): Promise<Map<string, StoredJudgeScore[]>> {
    const result = new Map<string, StoredJudgeScore[]>();
    if (performanceIds.length === 0) return result;

    await Promise.all(
      performanceIds.map(async (pid) => {
        const snap = await this.db
          .collection('performances')
          .doc(pid)
          .collection('judgeScores')
          .get();
        const scores: StoredJudgeScore[] = snap.docs.map((doc) => {
          const d = doc.data();
          return {
            judgeUid: String(d.judgeUid),
            score: Number(d.score),
            submittedAtMs: tsToMs(d.submittedAt),
            updatedAtMs: tsToMs(d.updatedAt),
          };
        });
        result.set(pid, scores);
      }),
    );
    return result;
  }

  async listVotingSessionsByIds(sessionIds: string[]): Promise<Map<string, StoredVotingSession>> {
    const result = new Map<string, StoredVotingSession>();
    if (sessionIds.length === 0) return result;

    const uniqueIds = Array.from(new Set(sessionIds));
    const refs = uniqueIds.map((sid) => this.db.collection('votingSessions').doc(sid));
    const snaps = await this.db.getAll(...refs);
    snaps.forEach((snap) => {
      if (snap.exists) {
        result.set(snap.id, docToSession(snap.id, snap.data()!));
      }
    });
    return result;
  }

  async getAudienceVote(
    performanceId: string,
    audienceUid: string,
  ): Promise<StoredAudienceVote | null> {
    const snap = await this.db
      .collection('performances')
      .doc(performanceId)
      .collection('audienceVotes')
      .doc(audienceUid)
      .get();
    if (!snap.exists) return null;
    const d = snap.data()!;
    return {
      audienceUid: String(d.audienceUid),
      score: Number(d.score),
      votingSessionId: String(d.votingSessionId),
      submittedAtMs: tsToMs(d.submittedAt),
    };
  }

  async listPublicLeaderboard(): Promise<StoredPublicLeaderboardEntry[]> {
    const snap = await this.db.collection('publicLeaderboard').limit(1000).get();
    return snap.docs.map((doc) => {
      const d = doc.data();
      return {
        participantUid: doc.id,
        displayName: String(d.displayName),
        rollNumber: String(d.rollNumber),
        finalScore: typeof d.finalScore === 'number' ? d.finalScore : null,
      };
    });
  }

  async deleteAllData(): Promise<{ deletedDocuments: number; deletedCollections: string[] }> {
    const knownRootCollections = [
      'users',
      'identityClaims',
      'eventConfig',
      'eventState',
      'performances',
      'votingSessions',
      'publicParticipants',
      'publicLeaderboard',
      'adminConfig',
    ];

    const discoveredRefs = await this.db.listCollections();
    const rootCollectionMap = new Map<string, FirebaseFirestore.CollectionReference>();
    for (const ref of discoveredRefs) {
      rootCollectionMap.set(ref.id, ref);
    }
    for (const name of knownRootCollections) {
      if (!rootCollectionMap.has(name)) {
        rootCollectionMap.set(name, this.db.collection(name));
      }
    }

    const collectRefsInCollection = async (
      colRef: FirebaseFirestore.CollectionReference,
      out: FirebaseFirestore.DocumentReference[],
    ): Promise<void> => {
      const docRefs = await colRef.listDocuments();
      for (const docRef of docRefs) {
        const subcollections = await docRef.listCollections();
        for (const subCol of subcollections) {
          await collectRefsInCollection(subCol, out);
        }
        out.push(docRef);
      }
    };

    const deletedCollections: string[] = [];
    const allRefsToDelete: FirebaseFirestore.DocumentReference[] = [];

    for (const [collectionId, colRef] of rootCollectionMap.entries()) {
      // Lease documents are intentionally preserved while a maintenance lease is held;
      // deleting them would open a race with in-flight writers. Expired leases are
      // reclaimed by the scheduler instead.
      if (collectionId === 'concurrencyLocks') continue;
      const startLen = allRefsToDelete.length;
      await collectRefsInCollection(colRef, allRefsToDelete);
      if (allRefsToDelete.length > startLen) {
        deletedCollections.push(collectionId);
      }
    }

    const BATCH_LIMIT = 400;
    for (let i = 0; i < allRefsToDelete.length; i += BATCH_LIMIT) {
      const chunk = allRefsToDelete.slice(i, i + BATCH_LIMIT);
      const batch = this.db.batch();
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    return {
      deletedDocuments: allRefsToDelete.length,
      deletedCollections: deletedCollections.sort(),
    };
  }
}
