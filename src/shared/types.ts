export type UserRole = 'JUDGE' | 'AUDIENCE' | 'PARTICIPANT';

export type PerformanceStatus = 'REGISTERED' | 'IN_PROGRESS' | 'COMPLETED';

export type VotingSessionStatus = 'ACTIVE' | 'CLOSED';

export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'EMAIL_NOT_VERIFIED'
  | 'KIIT_EMAIL_REQUIRED'
  | 'DISPLAY_NAME_REQUIRED'
  | 'ROLE_CONFLICT'
  | 'IDENTITY_ALREADY_CLAIMED'
  | 'JUDGE_PENDING_APPROVAL'
  | 'FORBIDDEN_ROLE'
  | 'INVALID_SCORE'
  | 'INVALID_REQUEST'
  | 'PERFORMANCE_NOT_FOUND'
  | 'PERFORMANCE_COMPLETED'
  | 'AUDIENCE_VOTING_DISABLED'
  | 'ACTIVE_SESSION_EXISTS'
  | 'SESSION_ALREADY_USED'
  | 'SESSION_NOT_ACTIVE'
  | 'VOTING_EXPIRED'
  | 'ALREADY_VOTED'
  | 'NO_JUDGE_SCORES'
  | 'VOTING_STILL_ACTIVE'
  | 'EVENT_CLOSED'
  | 'RATE_LIMITED'
  | 'CONCURRENCY_CONFLICT'
  | 'INTERNAL_ERROR';

export interface ApiErrorBody {
  ok: false;
  code: ApiErrorCode;
  message: string;
  requestId?: string;
  details?: Record<string, unknown>;
}

export interface ApiSuccessBody<T> {
  ok: true;
  data: T;
  serverNowMs?: number;
}

export interface UserProfile {
  uid: string;
  role: UserRole;
  email: string;
  displayName: string;
  photoURL?: string;
  rollNumber?: string;
  judgeVerified?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MeResponse {
  authenticated: true;
  registered: boolean;
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  profile: UserProfile | null;
  judgeStatus?: 'PENDING_APPROVAL' | 'APPROVED';
  nextRoute: '/' | '/judge' | '/audience' | '/participant';
}

export interface RegisterRoleResponse {
  profile: UserProfile;
  judgeStatus?: 'PENDING_APPROVAL' | 'APPROVED';
  nextRoute: '/judge' | '/audience' | '/participant';
}

export interface EventConfigSummary {
  eventId: string;
  eventName: string;
  isOpen: boolean;
  audienceVotingEnabled: boolean;
  votingDurationSeconds: number;
  judgeWeight: number;
  audienceWeight: number;
}

export interface EventStateCurrent {
  eventId: string;
  activeSessionId: string | null;
  performanceId: string | null;
  participantUid: string | null;
  participantName: string | null;
  rollNumber: string | null;
  startedAtMs: number | null;
  endsAtMs: number | null;
  version: number;
  updatedAtMs: number;
}

export interface JudgeRosterParticipant {
  performanceId: string;
  participantUid: string;
  rollNumber: string;
  name: string;
  status: PerformanceStatus;
  myScore: number | null;
  audienceSessionId: string | null;
  audienceSessionState: 'NONE' | 'ACTIVE' | 'USED';
  audienceSessionEndsAtMs: number | null;
  canComplete: boolean;
  finalScore: number | null;
}

export interface JudgeRosterResponse {
  eventConfig: EventConfigSummary;
  activeSession: EventStateCurrent | null;
  participants: JudgeRosterParticipant[];
  serverNowMs: number;
}

export interface SubmitJudgeScoreResponse {
  performanceId: string;
  score: number;
  status: PerformanceStatus;
  updatedAtMs: number;
}

export interface StartVotingResponse {
  sessionId: string;
  performanceId: string;
  participantUid: string;
  participantName: string;
  rollNumber: string;
  startedAtMs: number;
  endsAtMs: number;
  serverNowMs: number;
}

export interface CompletePerformanceResponse {
  performanceId: string;
  status: 'COMPLETED';
  finalScore: number;
  alreadyCompleted: boolean;
}

export interface AudienceVoteResponse {
  sessionId: string;
  accepted: true;
  submittedAtMs: number;
}

export interface AudienceStatusResponse {
  eventConfig: EventConfigSummary;
  activeSession: EventStateCurrent | null;
  hasVotedForActiveSession: boolean;
  serverNowMs: number;
}

export type ParticipantResultResponse =
  | {
      status: 'REGISTERED';
      rollNumber: string;
      name: string;
      message: "You haven't performed yet.";
    }
  | {
      status: 'IN_PROGRESS';
      rollNumber: string;
      name: string;
      message: 'Your performance is recorded. Your result will appear after finalization.';
    }
  | {
      status: 'COMPLETED';
      rollNumber: string;
      name: string;
      finalScore: number;
    };

export interface LeaderboardEntry {
  rollNumber: string;
  name: string;
  score: number | null;
}

export interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  updatedAtMs: number;
}

export interface AdminStatusResponse {
  envConfigured: boolean;
  needsSetup: boolean;
}

export interface AdminAuthResponse {
  token: string;
  expiresAtMs: number;
}

export interface AdminJudgeRecord {
  uid: string;
  displayName: string;
  email: string;
  judgeVerified: boolean;
  createdAtMs: number;
}

export interface AdminJudgesResponse {
  judges: AdminJudgeRecord[];
}

export interface AdminVerifyJudgeResponse {
  judge: AdminJudgeRecord;
}

export interface AdminPerformanceRow {
  performanceId: string;
  participantUid: string;
  rollNumber: string;
  name: string;
  status: PerformanceStatus;
  judgeScoreCount: number;
  audienceSessionId: string | null;
  audienceSessionState: 'NONE' | 'ACTIVE' | 'USED';
  audienceSessionEndsAtMs: number | null;
  canComplete: boolean;
  finalScore: number | null;
}

export interface AdminPerformancesResponse {
  eventConfig: EventConfigSummary;
  activeSession: EventStateCurrent | null;
  performances: AdminPerformanceRow[];
  serverNowMs: number;
}

export interface AdminDeleteAllDataResponse {
  deletedDocuments: number;
  deletedCollections: string[];
  clearedAtMs: number;
}
