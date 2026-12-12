import type {
  AdminAuthResponse,
  AdminDeleteAllDataResponse,
  AdminJudgesResponse,
  AdminPerformancesResponse,
  AdminStatusResponse,
  AdminVerifyJudgeResponse,
  ApiErrorBody,
  ApiErrorCode,
  ApiSuccessBody,
  AudienceStatusResponse,
  AudienceVoteResponse,
  CompletePerformanceResponse,
  JudgeRosterResponse,
  LeaderboardResponse,
  MeResponse,
  ParticipantResultResponse,
  RegisterRoleResponse,
  StartVotingResponse,
  SubmitJudgeScoreResponse,
  UserRole,
} from '../shared/types';
import { LruCache } from '../utils/lruCache';
import { auth } from './firebase';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly requestId?: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    requestId?: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

// Client-side LRU Cache with TTL to eliminate redundant API & DB reads while staying consistent
export const apiCache = new LruCache<string, unknown>({
  maxSize: 120,
  defaultTtlMs: 12_000,
});

let serverClockOffsetMs = 0;

export function getEstimatedServerNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

function syncServerClock(serverNowMs?: number): void {
  if (typeof serverNowMs === 'number' && Number.isFinite(serverNowMs)) {
    serverClockOffsetMs = serverNowMs - Date.now();
  }
}

async function getBearerToken(forceRefresh = false): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new ApiClientError(401, 'UNAUTHENTICATED', 'Please sign in with Google first.');
  }
  return user.getIdToken(forceRefresh);
}

async function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    requireAuth?: boolean;
    customBearerToken?: string;
    cacheKey?: string;
    cacheTtlMs?: number;
    bypassCache?: boolean;
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  if (method === 'GET' && options.cacheKey && !options.bypassCache) {
    const cached = apiCache.get(options.cacheKey);
    if (cached !== undefined) {
      return cached as T;
    }
  }

  const headers: Record<string, string> = {};
  if (options.customBearerToken) {
    headers.Authorization = `Bearer ${options.customBearerToken}`;
  } else if (options.requireAuth !== false) {
    const token = await getBearerToken();
    headers.Authorization = `Bearer ${token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await res.json()) as ApiSuccessBody<T> | ApiErrorBody;
  if ('serverNowMs' in payload && typeof payload.serverNowMs === 'number') {
    syncServerClock(payload.serverNowMs);
  }

  if (!res.ok || !payload.ok) {
    const errPayload = payload as ApiErrorBody;
    throw new ApiClientError(
      res.status,
      errPayload.code ?? 'INTERNAL_ERROR',
      errPayload.message ?? 'Request failed.',
      errPayload.requestId,
      errPayload.details,
    );
  }

  if (method === 'GET' && options.cacheKey) {
    apiCache.set(options.cacheKey, payload.data, options.cacheTtlMs ?? 12_000);
  }

  return payload.data;
}

export function clearAllClientCaches(): void {
  apiCache.clear();
}

export function invalidateSessionCaches(): void {
  apiCache.invalidatePrefix('judge:');
  apiCache.invalidatePrefix('audience:');
  apiCache.invalidatePrefix('leaderboard:');
  apiCache.invalidatePrefix('participant:');
}

export async function syncServerTime(): Promise<number> {
  const data = await requestJson<{ serverNowMs: number }>('/api/time', {
    requireAuth: false,
  });
  syncServerClock(data.serverNowMs);
  return data.serverNowMs;
}

export async function fetchMe(bypassCache = false): Promise<MeResponse> {
  const uid = auth.currentUser?.uid ?? 'anon';
  return requestJson<MeResponse>('/api/me', {
    requireAuth: true,
    cacheKey: `me:${uid}`,
    cacheTtlMs: 8_000,
    bypassCache,
  });
}

export async function registerRole(requestedRole: UserRole): Promise<RegisterRoleResponse> {
  const res = await requestJson<RegisterRoleResponse>('/api/auth/register-role', {
    method: 'POST',
    body: { requestedRole },
    requireAuth: true,
  });
  apiCache.clear();
  return res;
}

export async function fetchJudgeRoster(bypassCache = false): Promise<JudgeRosterResponse> {
  const uid = auth.currentUser?.uid ?? 'anon';
  return requestJson<JudgeRosterResponse>('/api/participants', {
    requireAuth: true,
    cacheKey: `judge:roster:${uid}`,
    cacheTtlMs: 10_000,
    bypassCache,
  });
}

export async function submitJudgeScore(
  performanceId: string,
  score: number,
): Promise<SubmitJudgeScoreResponse> {
  const res = await requestJson<SubmitJudgeScoreResponse>(
    `/api/judge/performances/${encodeURIComponent(performanceId)}/score`,
    {
      method: 'PUT',
      body: { score },
      requireAuth: true,
    },
  );
  apiCache.invalidatePrefix('judge:');
  return res;
}

export async function fetchAudienceStatus(bypassCache = false): Promise<AudienceStatusResponse> {
  const uid = auth.currentUser?.uid ?? 'anon';
  return requestJson<AudienceStatusResponse>('/api/audience/status', {
    requireAuth: true,
    cacheKey: `audience:status:${uid}`,
    cacheTtlMs: 6_000,
    bypassCache,
  });
}

export async function submitAudienceVote(
  sessionId: string,
  score: number,
): Promise<AudienceVoteResponse> {
  const res = await requestJson<AudienceVoteResponse>('/api/audience/vote', {
    method: 'POST',
    body: { sessionId, score },
    requireAuth: true,
  });
  apiCache.invalidatePrefix('audience:');
  return res;
}

export async function fetchParticipantResult(
  bypassCache = false,
): Promise<ParticipantResultResponse> {
  const uid = auth.currentUser?.uid ?? 'anon';
  return requestJson<ParticipantResultResponse>('/api/participant/my-result', {
    requireAuth: true,
    cacheKey: `participant:result:${uid}`,
    cacheTtlMs: 10_000,
    bypassCache,
  });
}

export async function fetchLeaderboard(bypassCache = false): Promise<LeaderboardResponse> {
  return requestJson<LeaderboardResponse>('/api/leaderboard', {
    requireAuth: false,
    cacheKey: 'leaderboard:all',
    cacheTtlMs: 10_000,
    bypassCache,
  });
}

export async function fetchAdminStatus(): Promise<AdminStatusResponse> {
  return requestJson<AdminStatusResponse>('/api/admin/status', {
    requireAuth: false,
  });
}

export async function claimAdminSecret(secret: string): Promise<AdminAuthResponse> {
  return requestJson<AdminAuthResponse>('/api/admin/setup', {
    method: 'POST',
    body: { secret },
    requireAuth: false,
  });
}

export async function loginAdminSecret(secret: string): Promise<AdminAuthResponse> {
  return requestJson<AdminAuthResponse>('/api/admin/login', {
    method: 'POST',
    body: { secret },
    requireAuth: false,
  });
}

export async function fetchAdminJudges(adminToken: string): Promise<AdminJudgesResponse> {
  return requestJson<AdminJudgesResponse>('/api/admin/judges', {
    requireAuth: false,
    customBearerToken: adminToken,
  });
}

export async function verifyAdminJudge(
  adminToken: string,
  judgeUid: string,
): Promise<AdminVerifyJudgeResponse> {
  return requestJson<AdminVerifyJudgeResponse>(
    `/api/admin/judges/${encodeURIComponent(judgeUid)}/verify`,
    {
      method: 'POST',
      requireAuth: false,
      customBearerToken: adminToken,
    },
  );
}

export async function fetchAdminPerformances(
  adminToken: string,
): Promise<AdminPerformancesResponse> {
  return requestJson<AdminPerformancesResponse>('/api/admin/performances', {
    requireAuth: false,
    customBearerToken: adminToken,
  });
}

export async function startAdminAudienceVoting(
  adminToken: string,
  performanceId: string,
): Promise<StartVotingResponse> {
  const res = await requestJson<StartVotingResponse>(
    `/api/admin/performances/${encodeURIComponent(performanceId)}/start-voting`,
    {
      method: 'POST',
      requireAuth: false,
      customBearerToken: adminToken,
    },
  );
  apiCache.invalidatePrefix('judge:');
  apiCache.invalidatePrefix('audience:');
  return res;
}

export async function completeAdminPerformance(
  adminToken: string,
  performanceId: string,
): Promise<CompletePerformanceResponse> {
  const res = await requestJson<CompletePerformanceResponse>(
    `/api/admin/performances/${encodeURIComponent(performanceId)}/complete`,
    {
      method: 'POST',
      requireAuth: false,
      customBearerToken: adminToken,
    },
  );
  invalidateSessionCaches();
  return res;
}

export async function deleteAllAdminData(
  adminToken: string,
): Promise<AdminDeleteAllDataResponse> {
  const res = await requestJson<AdminDeleteAllDataResponse>('/api/admin/data', {
    method: 'DELETE',
    body: { confirm: 'DELETE_ALL_DATA' },
    requireAuth: false,
    customBearerToken: adminToken,
  });
  clearAllClientCaches();
  return res;
}