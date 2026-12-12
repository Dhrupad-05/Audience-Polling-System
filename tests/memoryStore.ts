import type { EventConfigSummary, EventStateCurrent, UserProfile } from '../src/shared/types';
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
} from '../server/votingService';
import {
  LeaseCoordinator,
  LeaseUnavailableError,
  type LeaseBackend,
  type LeaseOptions,
} from '../server/concurrency';

function clone<T>(val: T): T {
  return structuredClone(val);
}

/**
 * Transactional in-memory DataStore used exclusively in automated integration tests
 * to verify concurrency, 90-second server clock precision, and full HTTP API contracts.
 */
export class MemoryDataStore implements DataStore {
  public currentNowMs = 1_750_000_000_000;
  public users = new Map<string, UserProfile>();
  public identityClaims = new Map<string, StoredIdentityClaim>();
  public eventConfigs = new Map<string, EventConfigSummary>();
  public eventStateCurrent: EventStateCurrent | null = null;
  public performances = new Map<string, StoredPerformance>();
  public judgeScores = new Map<string, Map<string, StoredJudgeScore>>();
  public audienceVotes = new Map<string, Map<string, StoredAudienceVote>>();
  public voteShards = new Map<string, Map<string, StoredVoteShard>>();
  public votingSessions = new Map<string, StoredVotingSession>();
  public publicParticipants = new Map<string, StoredPublicParticipant>();
  public publicLeaderboard = new Map<string, StoredPublicLeaderboardEntry>();
  public adminSecretConfig: StoredAdminSecretConfig | null = null;

  private txQueue: Promise<unknown> = Promise.resolve();
  private readonly locks = new Map<string, { ownerId: string; expiresAtMs: number }>();
  private readonly leaseCoordinator: LeaseCoordinator;

  constructor() {
    const backend: LeaseBackend = {
      acquireOnce: async (ownerId, lockKeys, nowMs, leaseMs) => {
        for (const key of lockKeys) {
          const existing = this.locks.get(key);
          if (existing && existing.expiresAtMs > nowMs && existing.ownerId !== ownerId) {
            throw new LeaseUnavailableError(lockKeys, Math.max(1, existing.expiresAtMs - nowMs));
          }
        }
        for (const key of lockKeys) {
          this.locks.set(key, { ownerId, expiresAtMs: nowMs + leaseMs });
        }
      },
      release: async (ownerId, lockKeys) => {
        for (const key of lockKeys) {
          if (this.locks.get(key)?.ownerId === ownerId) this.locks.delete(key);
        }
      },
    };
    this.leaseCoordinator = new LeaseCoordinator(backend, () => this.currentNowMs);
  }

  nowMs(): number {
    return this.currentNowMs;
  }

  advanceTime(ms: number): void {
    this.currentNowMs += ms;
  }

  setNow(ms: number): void {
    this.currentNowMs = ms;
  }

  async runTransaction<T>(
    fn: (tx: TransactionContext) => Promise<T>,
    options: TransactionOptions = {},
  ): Promise<T> {
    return this.leaseCoordinator.withLeases(
      options.lockKeys ?? [],
      async () => {
    // Serialize transactions with snapshot staging so concurrent Promise.all requests
    // experience true atomic read-modify-write semantics.
    const next = this.txQueue.then(async () => {
      const stagedUsers = new Map(this.users);
      const stagedClaims = new Map(this.identityClaims);
      const stagedConfigs = new Map(this.eventConfigs);
      let stagedState = this.eventStateCurrent ? clone(this.eventStateCurrent) : null;
      const stagedPerfs = new Map(this.performances);
      const stagedJudgeScores = new Map<string, Map<string, StoredJudgeScore>>();
      for (const [k, v] of this.judgeScores.entries()) stagedJudgeScores.set(k, new Map(v));
      const stagedVotes = new Map<string, Map<string, StoredAudienceVote>>();
      for (const [k, v] of this.audienceVotes.entries()) stagedVotes.set(k, new Map(v));
      const stagedShards = new Map<string, Map<string, StoredVoteShard>>();
      for (const [k, v] of this.voteShards.entries()) stagedShards.set(k, new Map(v));
      const stagedSessions = new Map(this.votingSessions);
      const stagedPublicParticipants = new Map(this.publicParticipants);
      const stagedPublicLeaderboard = new Map(this.publicLeaderboard);
      let stagedAdminSecret = this.adminSecretConfig ? clone(this.adminSecretConfig) : null;

      let hasWritten = false;
      const assertReadBeforeWrite = () => {
        if (hasWritten) {
          throw new Error('Firestore transactions require all reads to be executed before all writes.');
        }
      };

      const tx: TransactionContext = {
        getUser: async (uid) => {
          assertReadBeforeWrite();
          const u = stagedUsers.get(uid);
          return u ? clone(u) : null;
        },
        setUser: async (user) => {
          hasWritten = true;
          stagedUsers.set(user.uid, clone(user));
        },
        getIdentityClaim: async (hash) => {
          assertReadBeforeWrite();
          const c = stagedClaims.get(hash);
          return c ? clone(c) : null;
        },
        setIdentityClaim: async (claim) => {
          hasWritten = true;
          stagedClaims.set(claim.emailHash, clone(claim));
        },
        getEventConfig: async (id) => {
          assertReadBeforeWrite();
          const c = stagedConfigs.get(id);
          return c ? clone(c) : null;
        },
        setEventConfig: async (config) => {
          hasWritten = true;
          stagedConfigs.set(config.eventId, clone(config));
        },
        getEventStateCurrent: async () => {
          assertReadBeforeWrite();
          return stagedState ? clone(stagedState) : null;
        },
        setEventStateCurrent: async (state) => {
          hasWritten = true;
          stagedState = clone(state);
        },
        getAdminSecretConfig: async () => {
          assertReadBeforeWrite();
          return stagedAdminSecret ? clone(stagedAdminSecret) : null;
        },
        setAdminSecretConfig: async (config) => {
          hasWritten = true;
          stagedAdminSecret = clone(config);
        },
        getPerformance: async (id) => {
          assertReadBeforeWrite();
          const p = stagedPerfs.get(id);
          return p ? clone(p) : null;
        },
        setPerformance: async (perf) => {
          hasWritten = true;
          stagedPerfs.set(perf.performanceId, clone(perf));
        },
        getJudgeScore: async (perfId, judgeUid) => {
          assertReadBeforeWrite();
          const s = stagedJudgeScores.get(perfId)?.get(judgeUid);
          return s ? clone(s) : null;
        },
        listJudgeScores: async (perfId) => {
          assertReadBeforeWrite();
          return Array.from(stagedJudgeScores.get(perfId)?.values() ?? []).map(clone);
        },
        setJudgeScore: async (perfId, score) => {
          hasWritten = true;
          let m = stagedJudgeScores.get(perfId);
          if (!m) {
            m = new Map();
            stagedJudgeScores.set(perfId, m);
          }
          m.set(score.judgeUid, clone(score));
        },
        getAudienceVote: async (perfId, audienceUid) => {
          assertReadBeforeWrite();
          const v = stagedVotes.get(perfId)?.get(audienceUid);
          return v ? clone(v) : null;
        },
        setAudienceVote: async (perfId, vote) => {
          hasWritten = true;
          let m = stagedVotes.get(perfId);
          if (!m) {
            m = new Map();
            stagedVotes.set(perfId, m);
          }
          m.set(vote.audienceUid, clone(vote));
        },
        getVoteShard: async (perfId, shardId) => {
          assertReadBeforeWrite();
          const s = stagedShards.get(perfId)?.get(shardId);
          return s ? clone(s) : null;
        },
        listVoteShards: async (perfId) => {
          assertReadBeforeWrite();
          return Array.from(stagedShards.get(perfId)?.values() ?? []).map(clone);
        },
        setVoteShard: async (perfId, shardId, shard) => {
          hasWritten = true;
          let m = stagedShards.get(perfId);
          if (!m) {
            m = new Map();
            stagedShards.set(perfId, m);
          }
          m.set(shardId, clone(shard));
        },
        getVotingSession: async (sessionId) => {
          assertReadBeforeWrite();
          const s = stagedSessions.get(sessionId);
          return s ? clone(s) : null;
        },
        setVotingSession: async (session) => {
          hasWritten = true;
          stagedSessions.set(session.sessionId, clone(session));
        },
        setPublicParticipant: async (p) => {
          hasWritten = true;
          stagedPublicParticipants.set(p.participantUid, clone(p));
        },
        setPublicLeaderboardEntry: async (e) => {
          hasWritten = true;
          stagedPublicLeaderboard.set(e.participantUid, clone(e));
        },
      };

      const result = await fn(tx);

      // Commit staged maps atomically
      this.users = stagedUsers;
      this.identityClaims = stagedClaims;
      this.eventConfigs = stagedConfigs;
      this.eventStateCurrent = stagedState;
      this.performances = stagedPerfs;
      this.judgeScores = stagedJudgeScores;
      this.audienceVotes = stagedVotes;
      this.voteShards = stagedShards;
      this.votingSessions = stagedSessions;
      this.publicParticipants = stagedPublicParticipants;
      this.publicLeaderboard = stagedPublicLeaderboard;
      this.adminSecretConfig = stagedAdminSecret;

      return result;
    });

        this.txQueue = next.catch(() => undefined);
        return next;
      },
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

  async getUser(uid: string): Promise<UserProfile | null> {
    const u = this.users.get(uid);
    return u ? clone(u) : null;
  }

  async listJudges(): Promise<UserProfile[]> {
    return Array.from(this.users.values())
      .filter((u) => u.role === 'JUDGE')
      .map(clone);
  }

  async getAdminSecretConfig(): Promise<StoredAdminSecretConfig | null> {
    return this.adminSecretConfig ? clone(this.adminSecretConfig) : null;
  }

  async getEventConfig(eventId: string): Promise<EventConfigSummary | null> {
    const c = this.eventConfigs.get(eventId);
    return c ? clone(c) : null;
  }

  async getEventStateCurrent(): Promise<EventStateCurrent | null> {
    return this.eventStateCurrent ? clone(this.eventStateCurrent) : null;
  }

  async getPerformance(performanceId: string): Promise<StoredPerformance | null> {
    const p = this.performances.get(performanceId);
    return p ? clone(p) : null;
  }

  async listPerformancesByEvent(eventId: string): Promise<StoredPerformance[]> {
    return Array.from(this.performances.values())
      .filter((p) => p.eventId === eventId)
      .map(clone);
  }

  async listJudgeScoresForJudge(
    performanceIds: string[],
    judgeUid: string,
  ): Promise<Map<string, StoredJudgeScore>> {
    const out = new Map<string, StoredJudgeScore>();
    for (const pid of performanceIds) {
      const s = this.judgeScores.get(pid)?.get(judgeUid);
      if (s) out.set(pid, clone(s));
    }
    return out;
  }

  async listAllJudgeScoresByPerformance(
    performanceIds: string[],
  ): Promise<Map<string, StoredJudgeScore[]>> {
    const out = new Map<string, StoredJudgeScore[]>();
    for (const pid of performanceIds) {
      const scores = Array.from(this.judgeScores.get(pid)?.values() ?? []).map(clone);
      out.set(pid, scores);
    }
    return out;
  }

  async listVotingSessionsByIds(sessionIds: string[]): Promise<Map<string, StoredVotingSession>> {
    const out = new Map<string, StoredVotingSession>();
    for (const sid of sessionIds) {
      const s = this.votingSessions.get(sid);
      if (s) out.set(sid, clone(s));
    }
    return out;
  }

  async getAudienceVote(
    performanceId: string,
    audienceUid: string,
  ): Promise<StoredAudienceVote | null> {
    const v = this.audienceVotes.get(performanceId)?.get(audienceUid);
    return v ? clone(v) : null;
  }

  async listPublicLeaderboard(): Promise<StoredPublicLeaderboardEntry[]> {
    return Array.from(this.publicLeaderboard.values()).map(clone);
  }

  async deleteAllData(): Promise<{ deletedDocuments: number; deletedCollections: string[] }> {
    const next = this.txQueue.then(async () => {
      const deletedCollections: string[] = [];
      let deletedDocuments = 0;

      const countMap = (name: string, map: Map<unknown, unknown>) => {
        if (map.size > 0) {
          deletedDocuments += map.size;
          deletedCollections.push(name);
          map.clear();
        }
      };

      countMap('users', this.users);
      countMap('identityClaims', this.identityClaims);
      countMap('eventConfig', this.eventConfigs);

      if (this.eventStateCurrent !== null) {
        deletedDocuments += 1;
        deletedCollections.push('eventState');
        this.eventStateCurrent = null;
      }

      let perfTreeCount = this.performances.size;
      for (const scores of this.judgeScores.values()) perfTreeCount += scores.size;
      for (const votes of this.audienceVotes.values()) perfTreeCount += votes.size;
      for (const shards of this.voteShards.values()) perfTreeCount += shards.size;
      if (perfTreeCount > 0) {
        deletedDocuments += perfTreeCount;
        deletedCollections.push('performances');
      }
      this.performances.clear();
      this.judgeScores.clear();
      this.audienceVotes.clear();
      this.voteShards.clear();

      countMap('votingSessions', this.votingSessions);
      countMap('publicParticipants', this.publicParticipants);
      countMap('publicLeaderboard', this.publicLeaderboard);

      if (this.adminSecretConfig !== null) {
        deletedDocuments += 1;
        deletedCollections.push('adminConfig');
        this.adminSecretConfig = null;
      }

      return {
        deletedDocuments,
        deletedCollections: deletedCollections.sort(),
      };
    });

    this.txQueue = next.catch(() => undefined);
    return next;
  }
}
