import {
  calculateFinalScoreFromShards,
  DEFAULT_AUDIENCE_WEIGHT,
  DEFAULT_JUDGE_WEIGHT,
  sortLeaderboardEntries,
  type JudgeScoreRecord,
} from '../src/shared/scoring';
import {
  canCompletePerformanceState,
  computeSessionEndsAtMs,
  isSessionActive,
  VOTING_DURATION_SECONDS,
} from '../src/shared/session';
import type {
  AdminDeleteAllDataResponse,
  AdminJudgeRecord,
  AdminJudgesResponse,
  AdminPerformanceRow,
  AdminPerformancesResponse,
  AdminStatusResponse,
  AdminVerifyJudgeResponse,
  ApiErrorCode,
  AudienceStatusResponse,
  AudienceVoteResponse,
  CompletePerformanceResponse,
  EventConfigSummary,
  EventStateCurrent,
  JudgeRosterParticipant,
  JudgeRosterResponse,
  LeaderboardEntry,
  LeaderboardResponse,
  MeResponse,
  ParticipantResultResponse,
  PerformanceStatus,
  RegisterRoleResponse,
  StartVotingResponse,
  SubmitJudgeScoreResponse,
  UserProfile,
  UserRole,
  VotingSessionStatus,
} from '../src/shared/types';
import {
  extractRollNumber,
  isExactKiitEmail,
  isValidEmailFormat,
  normalizeEmail,
  validateIntegerScore,
} from '../src/shared/validation';
import {
  getShardId,
  hashAdminSecret,
  hashEmail,
  timingSafeEqualStrings,
  verifyScryptSecret,
} from './cryptoUtils';
import type { LeaseOptions } from './concurrency';

export const DEFAULT_EVENT_ID = 'nss-scse-kiit-2026';
export const DEFAULT_EVENT_NAME =
  'National Service Scheme School of Computer Science Engineering KIIT University';

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: ApiErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface VerifiedTokenIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  photoURL?: string;
}

export interface StoredIdentityClaim {
  uid: string;
  role: UserRole;
  emailHash: string;
  claimedAtMs: number;
}

export interface StoredPerformance {
  performanceId: string;
  eventId: string;
  participantUid: string;
  participantName: string;
  rollNumber: string;
  status: PerformanceStatus;
  audienceSessionId: string | null;
  judgeScoreCount: number;
  judgeAverage: number | null;
  audienceVoteCount: number;
  audienceAverage: number | null;
  finalScore: number | null;
  createdAtMs: number;
  startedAtMs: number | null;
  completedAtMs: number | null;
  publishedAtMs: number | null;
  completedByUid: string | null;
}

export interface StoredJudgeScore {
  judgeUid: string;
  score: number;
  submittedAtMs: number;
  updatedAtMs: number;
}

export interface StoredAudienceVote {
  audienceUid: string;
  score: number;
  votingSessionId: string;
  submittedAtMs: number;
}

export interface StoredVoteShard {
  count: number;
  sum: number;
}

export interface StoredVotingSession {
  sessionId: string;
  eventId: string;
  performanceId: string;
  participantUid: string;
  participantName: string;
  rollNumber: string;
  startedByUid: string;
  startedAtMs: number;
  endsAtMs: number;
  status: VotingSessionStatus;
  closedAtMs: number | null;
  createdAtMs: number;
}

export interface StoredPublicParticipant {
  participantUid: string;
  displayName: string;
  rollNumber: string;
}

export interface StoredPublicLeaderboardEntry {
  participantUid: string;
  displayName: string;
  rollNumber: string;
  finalScore: number | null;
}

export interface StoredAdminSecretConfig {
  saltHex: string;
  hashHex: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface TransactionContext {
  getUser(uid: string): Promise<UserProfile | null>;
  setUser(user: UserProfile): Promise<void>;

  getIdentityClaim(emailHash: string): Promise<StoredIdentityClaim | null>;
  setIdentityClaim(claim: StoredIdentityClaim): Promise<void>;

  getEventConfig(eventId: string): Promise<EventConfigSummary | null>;
  setEventConfig(config: EventConfigSummary): Promise<void>;

  getEventStateCurrent(): Promise<EventStateCurrent | null>;
  setEventStateCurrent(state: EventStateCurrent): Promise<void>;

  getAdminSecretConfig(): Promise<StoredAdminSecretConfig | null>;
  setAdminSecretConfig(config: StoredAdminSecretConfig): Promise<void>;

  getPerformance(performanceId: string): Promise<StoredPerformance | null>;
  setPerformance(performance: StoredPerformance): Promise<void>;

  getJudgeScore(performanceId: string, judgeUid: string): Promise<StoredJudgeScore | null>;
  listJudgeScores(performanceId: string): Promise<StoredJudgeScore[]>;
  setJudgeScore(performanceId: string, score: StoredJudgeScore): Promise<void>;

  getAudienceVote(performanceId: string, audienceUid: string): Promise<StoredAudienceVote | null>;
  setAudienceVote(performanceId: string, vote: StoredAudienceVote): Promise<void>;

  getVoteShard(performanceId: string, shardId: string): Promise<StoredVoteShard | null>;
  listVoteShards(performanceId: string): Promise<StoredVoteShard[]>;
  setVoteShard(performanceId: string, shardId: string, shard: StoredVoteShard): Promise<void>;

  getVotingSession(sessionId: string): Promise<StoredVotingSession | null>;
  setVotingSession(session: StoredVotingSession): Promise<void>;

  setPublicParticipant(participant: StoredPublicParticipant): Promise<void>;
  setPublicLeaderboardEntry(entry: StoredPublicLeaderboardEntry): Promise<void>;
}

export interface TransactionOptions extends LeaseOptions {
  lockKeys?: string[];
}

export interface DataStore {
  runTransaction<T>(
    fn: (tx: TransactionContext) => Promise<T>,
    options?: TransactionOptions,
  ): Promise<T>;
  runExclusive<T>(lockKeys: string[], fn: () => Promise<T>, options?: LeaseOptions): Promise<T>;
  getUser(uid: string): Promise<UserProfile | null>;
  listJudges(): Promise<UserProfile[]>;
  getAdminSecretConfig(): Promise<StoredAdminSecretConfig | null>;
  getEventConfig(eventId: string): Promise<EventConfigSummary | null>;
  getEventStateCurrent(): Promise<EventStateCurrent | null>;
  getPerformance(performanceId: string): Promise<StoredPerformance | null>;
  listPerformancesByEvent(eventId: string): Promise<StoredPerformance[]>;
  listJudgeScoresForJudge(performanceIds: string[], judgeUid: string): Promise<Map<string, StoredJudgeScore>>;
  listAllJudgeScoresByPerformance(performanceIds: string[]): Promise<Map<string, StoredJudgeScore[]>>;
  listVotingSessionsByIds(sessionIds: string[]): Promise<Map<string, StoredVotingSession>>;
  getAudienceVote(performanceId: string, audienceUid: string): Promise<StoredAudienceVote | null>;
  listPublicLeaderboard(): Promise<StoredPublicLeaderboardEntry[]>;
  deleteAllData(): Promise<{ deletedDocuments: number; deletedCollections: string[] }>;
  nowMs(): number;
}

export function buildPerformanceId(eventId: string, participantUid: string): string {
  return `${eventId}__${participantUid}`;
}

export function buildSessionId(performanceId: string): string {
  return `vs_${performanceId}`;
}

function defaultEventConfig(eventId: string = DEFAULT_EVENT_ID): EventConfigSummary {
  return {
    eventId,
    eventName: DEFAULT_EVENT_NAME,
    isOpen: true,
    audienceVotingEnabled: true,
    votingDurationSeconds: VOTING_DURATION_SECONDS,
    judgeWeight: DEFAULT_JUDGE_WEIGHT,
    audienceWeight: DEFAULT_AUDIENCE_WEIGHT,
  };
}

function defaultEventState(eventId: string = DEFAULT_EVENT_ID, nowMs: number): EventStateCurrent {
  return {
    eventId,
    activeSessionId: null,
    performanceId: null,
    participantUid: null,
    participantName: null,
    rollNumber: null,
    startedAtMs: null,
    endsAtMs: null,
    version: 0,
    updatedAtMs: nowMs,
  };
}

export class VotingService {
  constructor(private readonly store: DataStore) {}

  async getMe(identity: VerifiedTokenIdentity): Promise<MeResponse> {
    const profile = await this.store.getUser(identity.uid);
    if (!profile) {
      return {
        authenticated: true,
        registered: false,
        uid: identity.uid,
        email: normalizeEmail(identity.email),
        displayName: identity.displayName,
        photoURL: identity.photoURL,
        profile: null,
        nextRoute: '/',
      };
    }

    if (profile.role === 'JUDGE') {
      const judgeStatus = profile.judgeVerified === true ? 'APPROVED' : 'PENDING_APPROVAL';
      return {
        authenticated: true,
        registered: true,
        uid: profile.uid,
        email: profile.email,
        displayName: profile.displayName,
        photoURL: profile.photoURL,
        profile,
        judgeStatus,
        nextRoute: '/judge',
      };
    }

    return {
      authenticated: true,
      registered: true,
      uid: profile.uid,
      email: profile.email,
      displayName: profile.displayName,
      photoURL: profile.photoURL,
      profile,
      nextRoute: profile.role === 'AUDIENCE' ? '/audience' : '/participant',
    };
  }

  async registerRole(
    identity: VerifiedTokenIdentity,
    requestedRole: UserRole,
  ): Promise<RegisterRoleResponse> {
    if (!identity.emailVerified) {
      throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Your Google email address must be verified.');
    }

    const normalizedEmail = normalizeEmail(identity.email);
    if (!normalizedEmail || !isValidEmailFormat(normalizedEmail)) {
      throw new AppError(400, 'INVALID_REQUEST', 'A valid Google email address is required.');
    }

    const displayName = identity.displayName?.trim();
    if (!displayName) {
      throw new AppError(
        400,
        'DISPLAY_NAME_REQUIRED',
        'Your Google account does not expose a display name. Please update your Google profile name and try again.',
      );
    }

    if (requestedRole === 'PARTICIPANT' || requestedRole === 'AUDIENCE') {
      if (!isExactKiitEmail(normalizedEmail)) {
        throw new AppError(
          403,
          'KIIT_EMAIL_REQUIRED',
          `${requestedRole === 'PARTICIPANT' ? 'Participant' : 'Audience'} registration requires an institutional @kiit.ac.in Google account.`,
        );
      }
    }

    const rollNumber =
      requestedRole === 'PARTICIPANT' ? extractRollNumber(normalizedEmail) : undefined;
    const emailHash = hashEmail(normalizedEmail);
    const nowMs = this.store.nowMs();

    const profile = await this.store.runTransaction(async (tx) => {
      // Phase 1: Execute ALL Firestore transaction reads before ANY writes
      const [existingUser, existingClaim, existingConfig, existingState] = await Promise.all([
        tx.getUser(identity.uid),
        tx.getIdentityClaim(emailHash),
        tx.getEventConfig(DEFAULT_EVENT_ID),
        tx.getEventStateCurrent(),
      ]);

      const participantPerfId =
        requestedRole === 'PARTICIPANT'
          ? buildPerformanceId(DEFAULT_EVENT_ID, existingUser?.uid ?? identity.uid)
          : null;
      const existingPerf = participantPerfId
        ? await tx.getPerformance(participantPerfId)
        : null;

      // Validate role locks after reads
      if (existingUser) {
        if (existingUser.role !== requestedRole) {
          throw new AppError(
            409,
            'ROLE_CONFLICT',
            `This account is already registered as ${existingUser.role} and cannot register as ${requestedRole}.`,
          );
        }
        if (requestedRole === 'PARTICIPANT' && !existingPerf) {
          await this.createParticipantRecordsTx(tx, existingUser, nowMs);
        }
        return existingUser;
      }

      if (existingClaim) {
        if (existingClaim.uid !== identity.uid) {
          throw new AppError(
            409,
            'IDENTITY_ALREADY_CLAIMED',
            'This email address is already claimed by another user record.',
          );
        }
        if (existingClaim.role !== requestedRole) {
          throw new AppError(
            409,
            'ROLE_CONFLICT',
            `This email address is already registered as ${existingClaim.role} and cannot register as ${requestedRole}.`,
          );
        }
      }

      // Phase 2: Execute ALL writes strictly after all reads
      if (!existingConfig) {
        await tx.setEventConfig(defaultEventConfig(DEFAULT_EVENT_ID));
      }
      if (!existingState) {
        await tx.setEventStateCurrent(defaultEventState(DEFAULT_EVENT_ID, nowMs));
      }

      const newUser: UserProfile = {
        uid: identity.uid,
        role: requestedRole,
        email: normalizedEmail,
        displayName,
        ...(identity.photoURL ? { photoURL: identity.photoURL } : {}),
        ...(rollNumber ? { rollNumber } : {}),
        ...(requestedRole === 'JUDGE' ? { judgeVerified: false } : {}),
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };

      await tx.setUser(newUser);
      await tx.setIdentityClaim({
        uid: identity.uid,
        role: requestedRole,
        emailHash,
        claimedAtMs: nowMs,
      });

      if (requestedRole === 'PARTICIPANT' && !existingPerf) {
        await this.createParticipantRecordsTx(tx, newUser, nowMs);
      }

      return newUser;
    }, {
      lockKeys: [
        `user:${identity.uid}`,
        `identity:${emailHash}`,
        `event-config:${DEFAULT_EVENT_ID}`,
        'event-state:current',
      ],
    });

    if (profile.role === 'JUDGE') {
      return {
        profile,
        judgeStatus: profile.judgeVerified === true ? 'APPROVED' : 'PENDING_APPROVAL',
        nextRoute: '/judge',
      };
    }

    return {
      profile,
      nextRoute: profile.role === 'AUDIENCE' ? '/audience' : '/participant',
    };
  }

  private async createParticipantRecordsTx(
    tx: TransactionContext,
    user: UserProfile,
    nowMs: number,
  ): Promise<void> {
    const rollNumber = user.rollNumber ?? extractRollNumber(user.email);
    const performanceId = buildPerformanceId(DEFAULT_EVENT_ID, user.uid);

    await tx.setPerformance({
      performanceId,
      eventId: DEFAULT_EVENT_ID,
      participantUid: user.uid,
      participantName: user.displayName,
      rollNumber,
      status: 'REGISTERED',
      audienceSessionId: null,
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

    await tx.setPublicParticipant({
      participantUid: user.uid,
      displayName: user.displayName,
      rollNumber,
    });

    await tx.setPublicLeaderboardEntry({
      participantUid: user.uid,
      displayName: user.displayName,
      rollNumber,
      finalScore: 0,
    });
  }

  private async requireVerifiedJudge(uid: string): Promise<UserProfile> {
    const user = await this.store.getUser(uid);
    if (!user) {
      throw new AppError(403, 'FORBIDDEN_ROLE', 'Please complete Judge registration first.');
    }
    if (user.role !== 'JUDGE') {
      throw new AppError(403, 'FORBIDDEN_ROLE', 'Only approved Judges may perform this action.');
    }
    if (user.judgeVerified !== true) {
      throw new AppError(
        403,
        'JUDGE_PENDING_APPROVAL',
        'Your Judge account is awaiting manual organizer verification in Firestore.',
      );
    }
    return user;
  }

  private async loadValidatedEventConfig(
    source: { getEventConfig(id: string): Promise<EventConfigSummary | null> },
  ): Promise<EventConfigSummary> {
    const config = (await source.getEventConfig(DEFAULT_EVENT_ID)) ?? defaultEventConfig(DEFAULT_EVENT_ID);
    if (Math.abs(config.judgeWeight + config.audienceWeight - 1.0) > 1e-6) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Invalid event scoring weight configuration.');
    }
    if (!config.isOpen) {
      throw new AppError(409, 'EVENT_CLOSED', 'The scoring event is currently closed.');
    }
    return config;
  }

  async getJudgeRoster(judgeUid: string): Promise<JudgeRosterResponse> {
    await this.requireVerifiedJudge(judgeUid);
    const serverNowMs = this.store.nowMs();
    const config =
      (await this.store.getEventConfig(DEFAULT_EVENT_ID)) ?? defaultEventConfig(DEFAULT_EVENT_ID);
    const activeSession = await this.store.getEventStateCurrent();
    const performances = await this.store.listPerformancesByEvent(DEFAULT_EVENT_ID);

    const perfIds = performances.map((p) => p.performanceId);
    const sessionIds = performances
      .map((p) => p.audienceSessionId)
      .filter((id): id is string => Boolean(id));

    const [myScoresMap, sessionsMap] = await Promise.all([
      this.store.listJudgeScoresForJudge(perfIds, judgeUid),
      this.store.listVotingSessionsByIds(sessionIds),
    ]);

    const participants: JudgeRosterParticipant[] = performances
      .map((perf) => {
        const myScore = myScoresMap.get(perf.performanceId)?.score ?? null;
        const session = perf.audienceSessionId
          ? sessionsMap.get(perf.audienceSessionId) ?? null
          : null;

        let audienceSessionState: 'NONE' | 'ACTIVE' | 'USED' = 'NONE';
        let audienceSessionEndsAtMs: number | null = null;
        if (session) {
          audienceSessionEndsAtMs = session.endsAtMs;
          audienceSessionState =
            session.status === 'ACTIVE' && isSessionActive(session.endsAtMs, serverNowMs)
              ? 'ACTIVE'
              : 'USED';
        }

        const hasActiveVoting = audienceSessionState === 'ACTIVE';
        const canComplete =
          perf.status !== 'COMPLETED' && myScore !== null && !hasActiveVoting;

        return {
          performanceId: perf.performanceId,
          participantUid: perf.participantUid,
          rollNumber: perf.rollNumber,
          name: perf.participantName,
          status: perf.status,
          myScore,
          audienceSessionId: perf.audienceSessionId,
          audienceSessionState,
          audienceSessionEndsAtMs,
          canComplete,
          finalScore: perf.status === 'COMPLETED' ? perf.finalScore : null,
        };
      })
      .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));

    return {
      eventConfig: config,
      activeSession,
      participants,
      serverNowMs,
    };
  }

  async submitJudgeScore(
    judgeUid: string,
    performanceId: string,
    rawScore: unknown,
  ): Promise<SubmitJudgeScoreResponse> {
    const score = validateIntegerScore(rawScore);
    if (score === null) {
      throw new AppError(
        400,
        'INVALID_SCORE',
        'Score must be an integer between 1 and 10.',
      );
    }

    const nowMs = this.store.nowMs();
    return this.store.runTransaction(async (tx) => {
      const judge = await tx.getUser(judgeUid);
      if (!judge || judge.role !== 'JUDGE') {
        throw new AppError(403, 'FORBIDDEN_ROLE', 'Only approved Judges may submit scores.');
      }
      if (judge.judgeVerified !== true) {
        throw new AppError(
          403,
          'JUDGE_PENDING_APPROVAL',
          'Your Judge account is awaiting manual organizer verification.',
        );
      }

      await this.loadValidatedEventConfig(tx);

      const perf = await tx.getPerformance(performanceId);
      if (!perf) {
        throw new AppError(404, 'PERFORMANCE_NOT_FOUND', 'Participant performance not found.');
      }
      if (perf.status === 'COMPLETED') {
        throw new AppError(
          409,
          'PERFORMANCE_COMPLETED',
          'All scoring and voting are already completed for this participant.',
        );
      }

      const existingScore = await tx.getJudgeScore(performanceId, judgeUid);
      await tx.setJudgeScore(performanceId, {
        judgeUid,
        score,
        submittedAtMs: existingScore?.submittedAtMs ?? nowMs,
        updatedAtMs: nowMs,
      });

      const nextStatus: PerformanceStatus =
        perf.status === 'REGISTERED' ? 'IN_PROGRESS' : perf.status;
      if (perf.status === 'REGISTERED') {
        await tx.setPerformance({
          ...perf,
          status: nextStatus,
          startedAtMs: perf.startedAtMs ?? nowMs,
        });
      }

      return {
        performanceId,
        score,
        status: nextStatus,
        updatedAtMs: nowMs,
      };
    }, { lockKeys: [`performance:${performanceId}`] });
  }

  async getAdminPerformances(): Promise<AdminPerformancesResponse> {
    const serverNowMs = this.store.nowMs();
    const config =
      (await this.store.getEventConfig(DEFAULT_EVENT_ID)) ?? defaultEventConfig(DEFAULT_EVENT_ID);
    const activeSession = await this.store.getEventStateCurrent();
    const [performances, judges] = await Promise.all([
      this.store.listPerformancesByEvent(DEFAULT_EVENT_ID),
      this.store.listJudges(),
    ]);

    const verifiedJudgeUids = new Set(
      judges.filter((j) => j.judgeVerified === true).map((j) => j.uid),
    );
    const perfIds = performances.map((p) => p.performanceId);
    const sessionIds = performances
      .map((p) => p.audienceSessionId)
      .filter((id): id is string => Boolean(id));

    const [allScoresMap, sessionsMap] = await Promise.all([
      this.store.listAllJudgeScoresByPerformance(perfIds),
      this.store.listVotingSessionsByIds(sessionIds),
    ]);

    const rows: AdminPerformanceRow[] = performances
      .map((perf) => {
        const rawScores = allScoresMap.get(perf.performanceId) ?? [];
        const judgeScoreCount = rawScores.filter((s) => verifiedJudgeUids.has(s.judgeUid)).length;
        const session = perf.audienceSessionId
          ? sessionsMap.get(perf.audienceSessionId) ?? null
          : null;

        let audienceSessionState: 'NONE' | 'ACTIVE' | 'USED' = 'NONE';
        let audienceSessionEndsAtMs: number | null = null;
        if (session) {
          audienceSessionEndsAtMs = session.endsAtMs;
          audienceSessionState =
            session.status === 'ACTIVE' && isSessionActive(session.endsAtMs, serverNowMs)
              ? 'ACTIVE'
              : 'USED';
        }

        const canComplete =
          perf.status !== 'COMPLETED' && judgeScoreCount > 0 && audienceSessionState !== 'ACTIVE';

        return {
          performanceId: perf.performanceId,
          participantUid: perf.participantUid,
          rollNumber: perf.rollNumber,
          name: perf.participantName,
          status: perf.status,
          judgeScoreCount,
          audienceSessionId: perf.audienceSessionId,
          audienceSessionState,
          audienceSessionEndsAtMs,
          canComplete,
          finalScore: perf.status === 'COMPLETED' ? perf.finalScore : null,
        };
      })
      .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));

    return {
      eventConfig: config,
      activeSession,
      performances: rows,
      serverNowMs,
    };
  }

  async startVotingByAdmin(performanceId: string): Promise<StartVotingResponse> {
    return this.executeStartVoting('admin', performanceId, true);
  }

  async startVoting(judgeUid: string, performanceId: string): Promise<StartVotingResponse> {
    return this.executeStartVoting(judgeUid, performanceId, false);
  }

  private async executeStartVoting(
    actorUid: string,
    performanceId: string,
    isAdmin: boolean,
  ): Promise<StartVotingResponse> {
    const nowMs = this.store.nowMs();

    return this.store.runTransaction(async (tx) => {
      if (!isAdmin) {
        const judge = await tx.getUser(actorUid);
        if (!judge || judge.role !== 'JUDGE') {
          throw new AppError(403, 'FORBIDDEN_ROLE', 'Only approved Judges may start audience voting.');
        }
        if (judge.judgeVerified !== true) {
          throw new AppError(
            403,
            'JUDGE_PENDING_APPROVAL',
            'Your Judge account is awaiting organizer verification.',
          );
        }
      }

      const config = await this.loadValidatedEventConfig(tx);
      if (!config.audienceVotingEnabled) {
        throw new AppError(
          409,
          'AUDIENCE_VOTING_DISABLED',
          'Audience voting is currently disabled by event configuration.',
        );
      }

      const perf = await tx.getPerformance(performanceId);
      if (!perf) {
        throw new AppError(404, 'PERFORMANCE_NOT_FOUND', 'Participant performance not found.');
      }
      if (perf.status === 'COMPLETED') {
        throw new AppError(
          409,
          'PERFORMANCE_COMPLETED',
          'All scoring and voting are already completed for this participant.',
        );
      }

      const currentState =
        (await tx.getEventStateCurrent()) ?? defaultEventState(config.eventId, nowMs);

      // Check if this performance already has a voting session
      if (perf.audienceSessionId) {
        const existingSession = await tx.getVotingSession(perf.audienceSessionId);
        if (
          existingSession &&
          existingSession.status === 'ACTIVE' &&
          currentState.activeSessionId === existingSession.sessionId &&
          isSessionActive(existingSession.endsAtMs, nowMs)
        ) {
          // Idempotent return: NEVER reset the 3-minute clock
          return {
            sessionId: existingSession.sessionId,
            performanceId: existingSession.performanceId,
            participantUid: existingSession.participantUid,
            participantName: existingSession.participantName,
            rollNumber: existingSession.rollNumber,
            startedAtMs: existingSession.startedAtMs,
            endsAtMs: existingSession.endsAtMs,
            serverNowMs: nowMs,
          };
        }

        throw new AppError(
          409,
          'SESSION_ALREADY_USED',
          'Audience voting has already been completed for this participant.',
        );
      }

      // Check if another participant currently has an unexpired active session
      if (
        currentState.activeSessionId &&
        currentState.performanceId !== performanceId &&
        isSessionActive(currentState.endsAtMs, nowMs)
      ) {
        throw new AppError(
          409,
          'ACTIVE_SESSION_EXISTS',
          `Another voting session is already active for ${currentState.participantName ?? 'a participant'} (${currentState.rollNumber ?? ''}).`,
          {
            activeSessionId: currentState.activeSessionId,
            participantName: currentState.participantName,
            rollNumber: currentState.rollNumber,
            endsAtMs: currentState.endsAtMs,
          },
        );
      }

      // Close previous expired session if pointer still held one
      if (currentState.activeSessionId) {
        const prevSession = await tx.getVotingSession(currentState.activeSessionId);
        if (prevSession && prevSession.status === 'ACTIVE') {
          await tx.setVotingSession({
            ...prevSession,
            status: 'CLOSED',
            closedAtMs: nowMs,
          });
        }
      }

      const sessionId = buildSessionId(performanceId);
      const startedAtMs = nowMs;
      const endsAtMs = computeSessionEndsAtMs(startedAtMs, config.votingDurationSeconds);

      const newSession: StoredVotingSession = {
        sessionId,
        eventId: config.eventId,
        performanceId,
        participantUid: perf.participantUid,
        participantName: perf.participantName,
        rollNumber: perf.rollNumber,
        startedByUid: actorUid,
        startedAtMs,
        endsAtMs,
        status: 'ACTIVE',
        closedAtMs: null,
        createdAtMs: nowMs,
      };

      await tx.setVotingSession(newSession);
      await tx.setPerformance({
        ...perf,
        status: 'IN_PROGRESS',
        startedAtMs: perf.startedAtMs ?? nowMs,
        audienceSessionId: sessionId,
      });

      await tx.setEventStateCurrent({
        eventId: config.eventId,
        activeSessionId: sessionId,
        performanceId,
        participantUid: perf.participantUid,
        participantName: perf.participantName,
        rollNumber: perf.rollNumber,
        startedAtMs,
        endsAtMs,
        version: (currentState.version ?? 0) + 1,
        updatedAtMs: nowMs,
      });

      return {
        sessionId,
        performanceId,
        participantUid: perf.participantUid,
        participantName: perf.participantName,
        rollNumber: perf.rollNumber,
        startedAtMs,
        endsAtMs,
        serverNowMs: nowMs,
      };
    }, {
      lockKeys: [`performance:${performanceId}`, 'event-state:current'],
    });
  }

  async completePerformanceByAdmin(performanceId: string): Promise<CompletePerformanceResponse> {
    return this.executeCompletePerformance('admin', performanceId, true);
  }

  async completePerformance(
    judgeUid: string,
    performanceId: string,
  ): Promise<CompletePerformanceResponse> {
    return this.executeCompletePerformance(judgeUid, performanceId, false);
  }

  private async executeCompletePerformance(
    actorUid: string,
    performanceId: string,
    isAdmin: boolean,
  ): Promise<CompletePerformanceResponse> {
    const nowMs = this.store.nowMs();

    return this.store.runTransaction(async (tx) => {
      if (!isAdmin) {
        const judge = await tx.getUser(actorUid);
        if (!judge || judge.role !== 'JUDGE') {
          throw new AppError(403, 'FORBIDDEN_ROLE', 'Only approved Judges may publish results.');
        }
        if (judge.judgeVerified !== true) {
          throw new AppError(
            403,
            'JUDGE_PENDING_APPROVAL',
            'Your Judge account is awaiting organizer verification.',
          );
        }
      }

      const config = await this.loadValidatedEventConfig(tx);

      const perf = await tx.getPerformance(performanceId);
      if (!perf) {
        throw new AppError(404, 'PERFORMANCE_NOT_FOUND', 'Participant performance not found.');
      }

      if (perf.status === 'COMPLETED') {
        return {
          performanceId,
          status: 'COMPLETED',
          finalScore: perf.finalScore ?? 0,
          alreadyCompleted: true,
        };
      }

      // Load session if started and check expiry
      let activeSessionEndsAtMs: number | null = null;
      let existingSession: StoredVotingSession | null = null;
      if (perf.audienceSessionId) {
        existingSession = await tx.getVotingSession(perf.audienceSessionId);
        if (existingSession && existingSession.status === 'ACTIVE') {
          activeSessionEndsAtMs = existingSession.endsAtMs;
        }
      }

      // Re-read all judgeScores and verify each judge is STILL role=JUDGE && judgeVerified=true
      const allJudgeScores = await tx.listJudgeScores(performanceId);
      const verifiedJudgeScores: JudgeScoreRecord[] = [];
      for (const js of allJudgeScores) {
        const scorer = await tx.getUser(js.judgeUid);
        if (scorer && scorer.role === 'JUDGE' && scorer.judgeVerified === true) {
          verifiedJudgeScores.push({ judgeUid: js.judgeUid, score: js.score });
        }
      }

      const gate = canCompletePerformanceState({
        status: perf.status,
        verifiedJudgeScoreCount: verifiedJudgeScores.length,
        activeSessionEndsAtMs,
        serverNowMs: nowMs,
      });

      if (!gate.allowed) {
        if (gate.reason === 'NO_JUDGE_SCORES') {
          throw new AppError(
            409,
            'NO_JUDGE_SCORES',
            'At least one score from an approved Judge is required before finalizing.',
          );
        }
        if (gate.reason === 'VOTING_STILL_ACTIVE') {
          throw new AppError(
            409,
            'VOTING_STILL_ACTIVE',
            'Cannot finalize while the 3-minute audience voting window is still active.',
          );
        }
      }

      // Read eventState/current and vote shards BEFORE any writes
      const [currentState, shards] = await Promise.all([
        tx.getEventStateCurrent(),
        tx.listVoteShards(performanceId),
      ]);
      let audienceVoteCount = 0;
      let audienceVoteSum = 0;
      for (const shard of shards) {
        if (shard.count > 0) {
          audienceVoteCount += shard.count;
          audienceVoteSum += shard.sum;
        }
      }

      const calculated = calculateFinalScoreFromShards(
        verifiedJudgeScores,
        audienceVoteCount,
        audienceVoteSum,
        config.judgeWeight,
        config.audienceWeight,
      );

      if (calculated.finalScore === null) {
        throw new AppError(
          409,
          'NO_JUDGE_SCORES',
          'At least one score from an approved Judge is required before finalizing.',
        );
      }

      // Phase 2: All writes strictly after all reads
      await tx.setPerformance({
        ...perf,
        status: 'COMPLETED',
        judgeScoreCount: calculated.judgeScoreCount,
        judgeAverage: calculated.judgeAverage,
        audienceVoteCount: calculated.audienceVoteCount,
        audienceAverage: calculated.audienceAverage,
        finalScore: calculated.finalScore,
        completedAtMs: nowMs,
        publishedAtMs: nowMs,
        completedByUid: actorUid,
      });

      await tx.setPublicLeaderboardEntry({
        participantUid: perf.participantUid,
        displayName: perf.participantName,
        rollNumber: perf.rollNumber,
        finalScore: calculated.finalScore,
      });

      if (existingSession && existingSession.status === 'ACTIVE') {
        await tx.setVotingSession({
          ...existingSession,
          status: 'CLOSED',
          closedAtMs: nowMs,
        });
      }

      if (currentState && currentState.performanceId === performanceId) {
        await tx.setEventStateCurrent({
          eventId: currentState.eventId,
          activeSessionId: null,
          performanceId: null,
          participantUid: null,
          participantName: null,
          rollNumber: null,
          startedAtMs: null,
          endsAtMs: null,
          version: (currentState.version ?? 0) + 1,
          updatedAtMs: nowMs,
        });
      } else if (currentState) {
        await tx.setEventStateCurrent({
          ...currentState,
          version: (currentState.version ?? 0) + 1,
          updatedAtMs: nowMs,
        });
      } else {
        await tx.setEventStateCurrent({
          ...defaultEventState(config.eventId, nowMs),
          version: 1,
        });
      }

      return {
        performanceId,
        status: 'COMPLETED',
        finalScore: calculated.finalScore,
        alreadyCompleted: false,
      };
    }, {
      lockKeys: [`performance:${performanceId}`, 'event-state:current'],
    });
  }

  async getAudienceStatus(audienceUid: string): Promise<AudienceStatusResponse> {
    const user = await this.store.getUser(audienceUid);
    if (!user || user.role !== 'AUDIENCE') {
      throw new AppError(403, 'FORBIDDEN_ROLE', 'Audience registration is required.');
    }

    const serverNowMs = this.store.nowMs();
    const config =
      (await this.store.getEventConfig(DEFAULT_EVENT_ID)) ?? defaultEventConfig(DEFAULT_EVENT_ID);
    const activeState = await this.store.getEventStateCurrent();

    let hasVotedForActiveSession = false;
    if (
      activeState?.activeSessionId &&
      activeState.performanceId &&
      isSessionActive(activeState.endsAtMs, serverNowMs)
    ) {
      const existingVote = await this.store.getAudienceVote(
        activeState.performanceId,
        audienceUid,
      );
      hasVotedForActiveSession = existingVote !== null;
    }

    return {
      eventConfig: config,
      activeSession: activeState,
      hasVotedForActiveSession,
      serverNowMs,
    };
  }

  async submitAudienceVote(
    audienceUid: string,
    sessionId: string,
    rawScore: unknown,
  ): Promise<AudienceVoteResponse> {
    const score = validateIntegerScore(rawScore);
    if (score === null) {
      throw new AppError(400, 'INVALID_SCORE', 'Vote score must be an integer between 1 and 10.');
    }

    const nowMs = this.store.nowMs();

    return this.store.runTransaction(async (tx) => {
      const user = await tx.getUser(audienceUid);
      if (!user || user.role !== 'AUDIENCE') {
        throw new AppError(
          403,
          'FORBIDDEN_ROLE',
          'Only registered @kiit.ac.in Audience members may cast votes.',
        );
      }

      const config = await this.loadValidatedEventConfig(tx);
      if (!config.audienceVotingEnabled) {
        throw new AppError(
          409,
          'AUDIENCE_VOTING_DISABLED',
          'Audience voting is currently disabled.',
        );
      }

      const currentState = await tx.getEventStateCurrent();
      if (!currentState || currentState.activeSessionId !== sessionId) {
        throw new AppError(
          409,
          'SESSION_NOT_ACTIVE',
          'This voting session is not currently active.',
        );
      }

      const session = await tx.getVotingSession(sessionId);
      if (!session || session.status !== 'ACTIVE') {
        throw new AppError(
          409,
          'SESSION_NOT_ACTIVE',
          'This voting session is no longer active.',
        );
      }

      // Strictly reject at or after server deadline
      if (!isSessionActive(session.endsAtMs, nowMs)) {
        throw new AppError(
          409,
          'VOTING_EXPIRED',
          'The 3-minute audience voting window has closed.',
        );
      }

      const perf = await tx.getPerformance(session.performanceId);
      if (!perf) {
        throw new AppError(404, 'PERFORMANCE_NOT_FOUND', 'Performance record not found.');
      }
      if (perf.status === 'COMPLETED') {
        throw new AppError(
          409,
          'PERFORMANCE_COMPLETED',
          'This performance has already been finalized.',
        );
      }

      const existingVote = await tx.getAudienceVote(perf.performanceId, audienceUid);
      if (existingVote) {
        throw new AppError(
          409,
          'ALREADY_VOTED',
          'You have already voted for this participant.',
        );
      }

      const shardId = getShardId(audienceUid);
      const existingShard = (await tx.getVoteShard(perf.performanceId, shardId)) ?? {
        count: 0,
        sum: 0,
      };

      await tx.setAudienceVote(perf.performanceId, {
        audienceUid,
        score,
        votingSessionId: sessionId,
        submittedAtMs: nowMs,
      });

      await tx.setVoteShard(perf.performanceId, shardId, {
        count: existingShard.count + 1,
        sum: existingShard.sum + score,
      });

      return {
        sessionId,
        accepted: true,
        submittedAtMs: nowMs,
      };
    }, {
      lockKeys: [`vote-shard:${sessionId}:${getShardId(audienceUid)}`],
    });
  }

  async getParticipantResult(participantUid: string): Promise<ParticipantResultResponse> {
    const user = await this.store.getUser(participantUid);
    if (!user || user.role !== 'PARTICIPANT') {
      throw new AppError(
        403,
        'FORBIDDEN_ROLE',
        'Participant registration is required to view personal results.',
      );
    }

    const rollNumber = user.rollNumber ?? extractRollNumber(user.email);
    const performanceId = buildPerformanceId(DEFAULT_EVENT_ID, participantUid);
    const perf = await this.store.getPerformance(performanceId);

    if (!perf || perf.status === 'REGISTERED') {
      return {
        status: 'REGISTERED',
        rollNumber,
        name: user.displayName,
        message: "You haven't performed yet.",
      };
    }

    if (perf.status === 'IN_PROGRESS') {
      return {
        status: 'IN_PROGRESS',
        rollNumber,
        name: user.displayName,
        message: 'Your performance is recorded. Your result will appear after finalization.',
      };
    }

    return {
      status: 'COMPLETED',
      rollNumber,
      name: user.displayName,
      finalScore: perf.finalScore ?? 0,
    };
  }

  async getLeaderboard(): Promise<LeaderboardResponse> {
    const docs = await this.store.listPublicLeaderboard();
    const entries: LeaderboardEntry[] = sortLeaderboardEntries(
      docs.map((doc) => ({
        rollNumber: doc.rollNumber,
        name: doc.displayName,
        score: doc.finalScore,
      })),
    );
    return {
      entries,
      updatedAtMs: this.store.nowMs(),
    };
  }

  async getAdminAuthState(envAdminSecret?: string): Promise<AdminStatusResponse> {
    const envConfigured = Boolean(envAdminSecret && envAdminSecret.trim().length > 0);
    if (envConfigured) {
      return { envConfigured: true, needsSetup: false };
    }
    const stored = await this.store.getAdminSecretConfig();
    return { envConfigured: false, needsSetup: stored === null };
  }

  async claimInitialAdminSecret(secret: string, envAdminSecret?: string): Promise<void> {
    if (envAdminSecret && envAdminSecret.trim().length > 0) {
      throw new AppError(
        409,
        'INVALID_REQUEST',
        'Admin secret is already configured in server environment settings.',
      );
    }

    const trimmed = secret.trim();
    if (trimmed.length < 6) {
      throw new AppError(
        400,
        'INVALID_REQUEST',
        'Admin secret must be at least 6 characters.',
      );
    }

    const nowMs = this.store.nowMs();
    const { saltHex, hashHex } = hashAdminSecret(trimmed);

    await this.store.runTransaction(async (tx) => {
      const existing = await tx.getAdminSecretConfig();
      if (existing) {
        throw new AppError(409, 'INVALID_REQUEST', 'Admin secret has already been claimed.');
      }
      await tx.setAdminSecretConfig({
        saltHex,
        hashHex,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      });
    }, { lockKeys: ['admin-secret'] });
  }

  async verifyAdminSecret(secret: string, envAdminSecret?: string): Promise<void> {
    const configured = envAdminSecret?.trim();
    if (configured && configured.length > 0) {
      if (!timingSafeEqualStrings(secret.trim(), configured)) {
        throw new AppError(401, 'UNAUTHENTICATED', 'Incorrect admin secret.');
      }
      return;
    }

    const stored = await this.store.getAdminSecretConfig();
    if (!stored) {
      throw new AppError(
        409,
        'INVALID_REQUEST',
        'Admin secret is not configured yet. Please set it first.',
      );
    }
    if (!verifyScryptSecret(secret.trim(), stored.saltHex, stored.hashHex)) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Incorrect admin secret.');
    }
  }

  async listAllJudgesForAdmin(): Promise<AdminJudgesResponse> {
    const users = await this.store.listJudges();
    const judges: AdminJudgeRecord[] = users
      .map((u) => ({
        uid: u.uid,
        displayName: u.displayName,
        email: u.email,
        judgeVerified: u.judgeVerified === true,
        createdAtMs: u.createdAtMs,
      }))
      .sort((a, b) => {
        if (a.judgeVerified !== b.judgeVerified) {
          return a.judgeVerified ? 1 : -1;
        }
        return a.displayName.localeCompare(b.displayName);
      });
    return { judges };
  }

  async verifyJudgeByAdmin(judgeUid: string): Promise<AdminVerifyJudgeResponse> {
    const nowMs = this.store.nowMs();
    const updated = await this.store.runTransaction(async (tx) => {
      const user = await tx.getUser(judgeUid);
      if (!user || user.role !== 'JUDGE') {
        throw new AppError(404, 'INVALID_REQUEST', 'Judge account not found.');
      }
      if (user.judgeVerified === true) {
        return user;
      }
      const nextUser: UserProfile = {
        ...user,
        judgeVerified: true,
        updatedAtMs: nowMs,
      };
      await tx.setUser(nextUser);
      return nextUser;
    }, { lockKeys: [`user:${judgeUid}`] });

    return {
      judge: {
        uid: updated.uid,
        displayName: updated.displayName,
        email: updated.email,
        judgeVerified: updated.judgeVerified === true,
        createdAtMs: updated.createdAtMs,
      },
    };
  }

  async deleteAllDataByAdmin(): Promise<AdminDeleteAllDataResponse> {
    const result = await this.store.runExclusive(
      ['maintenance:data-wipe'],
      () => this.store.deleteAllData(),
      { leaseMs: 5 * 60 * 1000, maxWaitMs: 10_000 },
    );
    return {
      deletedDocuments: result.deletedDocuments,
      deletedCollections: result.deletedCollections,
      clearedAtMs: this.store.nowMs(),
    };
  }
}
