import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { ApiErrorBody } from '../src/shared/types';
import {
  AdminDeleteAllBodySchema,
  AdminSecretBodySchema,
  AudienceVoteBodySchema,
  JudgeScoreBodySchema,
  RegisterRoleSchema,
  SafeIdSchema,
} from '../src/shared/validation';
import { signAdminSessionToken, verifyAdminSessionToken } from './cryptoUtils';
import { createRateLimiter } from './rateLimit';
import { LeaseUnavailableError } from './concurrency';
import {
  AppError,
  type VerifiedTokenIdentity,
  type VotingService,
} from './votingService';

export type TokenVerifier = (idToken: string) => Promise<VerifiedTokenIdentity>;

export interface AuthenticatedRequest extends Request {
  requestId: string;
  authIdentity?: VerifiedTokenIdentity;
  authUid?: string;
}

function sendError(
  res: Response,
  statusCode: number,
  body: Omit<ApiErrorBody, 'ok'>,
) {
  res.status(statusCode).json({
    ok: false,
    ...body,
  });
}

const fallbackProcessAdminKey = crypto.randomBytes(32);

function resolveSigningKey(explicitKey?: Buffer): Buffer {
  if (explicitKey) return explicitKey;
  const envSessionSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (envSessionSecret) {
    return crypto.createHash('sha256').update(envSessionSecret, 'utf8').digest();
  }
  return fallbackProcessAdminKey;
}

export function createApiRouter(deps: {
  votingService: VotingService;
  verifyIdToken: TokenVerifier;
  getAdminSecret?: () => string | undefined;
  adminSigningKey?: Buffer;
  resolveServiceAccountEmail?: () => Promise<string | null>;
  projectId?: string;
}) {
  const router = express.Router();
  router.use(express.json({ limit: '16kb' }));

  const readAdminSecret = () =>
    deps.getAdminSecret ? deps.getAdminSecret() : process.env.ADMIN_SECRET;
  const signingKey = resolveSigningKey(deps.adminSigningKey);

  // Request ID & safe structured logging (never logs Bearer tokens or raw PII)
  router.use((req: Request, res: Response, next: NextFunction) => {
    const authReq = req as AuthenticatedRequest;
    authReq.requestId = crypto.randomUUID().slice(0, 8);
    res.setHeader('X-Request-Id', authReq.requestId);
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const apiRateLimit = createRateLimiter({ windowMs: 60_000, maxRequests: 180 });
  const adminAuthRateLimit = createRateLimiter({ windowMs: 60_000, maxRequests: 15 });
  router.use(apiRateLimit);

  const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
    const authReq = req as AuthenticatedRequest;
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      sendError(res, 401, {
        code: 'UNAUTHENTICATED',
        message: 'Authentication required. Please sign in with Google.',
        requestId: authReq.requestId,
      });
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token || token.length > 8192) {
      sendError(res, 401, {
        code: 'UNAUTHENTICATED',
        message: 'Invalid authentication token.',
        requestId: authReq.requestId,
      });
      return;
    }

    try {
      const identity = await deps.verifyIdToken(token);
      authReq.authIdentity = identity;
      authReq.authUid = identity.uid;
      next();
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Token verification failed';
      console.warn(`[Auth Error][${authReq.requestId}] ${reason}`);
      sendError(res, 401, {
        code: 'UNAUTHENTICATED',
        message: 'Your session has expired or is invalid. Please sign in again.',
        requestId: authReq.requestId,
      });
    }
  };

  router.get('/health', (_req, res) => {
    res.json({ ok: true, data: { status: 'healthy' }, serverNowMs: Date.now() });
  });

  router.get('/time', (_req, res) => {
    res.json({ ok: true, data: { serverNowMs: Date.now() }, serverNowMs: Date.now() });
  });

  router.get('/leaderboard', async (_req, res, next) => {
    try {
      const data = await deps.votingService.getLeaderboard();
      res.json({ ok: true, data, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const data = await deps.votingService.getMe(authReq.authIdentity!);
      res.json({ ok: true, data, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/register-role', requireAuth, async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const parsed = RegisterRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_REQUEST', 'Invalid requested role.');
      }
      const data = await deps.votingService.registerRole(
        authReq.authIdentity!,
        parsed.data.requestedRole,
      );
      res.json({ ok: true, data, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  router.get('/participants', requireAuth, async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const me = await deps.votingService.getMe(authReq.authIdentity!);
      if (!me.profile) {
        throw new AppError(403, 'FORBIDDEN_ROLE', 'Please complete registration first.');
      }
      if (me.profile.role === 'JUDGE') {
        const data = await deps.votingService.getJudgeRoster(authReq.authIdentity!.uid);
        res.json({ ok: true, data, serverNowMs: data.serverNowMs });
        return;
      }
      if (me.profile.role === 'AUDIENCE') {
        const data = await deps.votingService.getAudienceStatus(authReq.authIdentity!.uid);
        res.json({ ok: true, data, serverNowMs: data.serverNowMs });
        return;
      }
      throw new AppError(403, 'FORBIDDEN_ROLE', 'Participants do not have access to this roster.');
    } catch (err) {
      next(err);
    }
  });

  router.get('/audience/status', requireAuth, async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const data = await deps.votingService.getAudienceStatus(authReq.authIdentity!.uid);
      res.json({ ok: true, data, serverNowMs: data.serverNowMs });
    } catch (err) {
      next(err);
    }
  });

  router.put('/judge/performances/:performanceId/score', requireAuth, async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const idCheck = SafeIdSchema.safeParse(req.params.performanceId);
      if (!idCheck.success) {
        throw new AppError(400, 'INVALID_REQUEST', 'Invalid performance identifier.');
      }
      const parsed = JudgeScoreBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_SCORE', 'Score must be an integer between 1 and 10.');
      }
      const data = await deps.votingService.submitJudgeScore(
        authReq.authIdentity!.uid,
        idCheck.data,
        parsed.data.score,
      );
      res.json({ ok: true, data, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/judge/performances/:performanceId/start-voting',
    requireAuth,
    (_req, _res, next) => {
      next(
        new AppError(
          403,
          'FORBIDDEN_ROLE',
          'Only the Organizer Admin may start audience voting or complete scoring.',
        ),
      );
    },
  );

  router.post(
    '/judge/performances/:performanceId/complete',
    requireAuth,
    (_req, _res, next) => {
      next(
        new AppError(
          403,
          'FORBIDDEN_ROLE',
          'Only the Organizer Admin may start audience voting or complete scoring.',
        ),
      );
    },
  );

  router.post('/audience/vote', requireAuth, async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const parsed = AudienceVoteBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_REQUEST', 'Invalid voting session or score.');
      }
      const data = await deps.votingService.submitAudienceVote(
        authReq.authIdentity!.uid,
        parsed.data.sessionId,
        parsed.data.score,
      );
      res.json({ ok: true, data, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    const authReq = req as AuthenticatedRequest;
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      sendError(res, 401, {
        code: 'UNAUTHENTICATED',
        message: 'Admin authentication required.',
        requestId: authReq.requestId,
      });
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token || token.length > 4096 || !verifyAdminSessionToken(token, signingKey, Date.now())) {
      sendError(res, 401, {
        code: 'UNAUTHENTICATED',
        message: 'Admin session expired or invalid. Please enter the admin secret again.',
        requestId: authReq.requestId,
      });
      return;
    }

    next();
  };

  router.get('/participant/my-result', requireAuth, async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const data = await deps.votingService.getParticipantResult(authReq.authIdentity!.uid);
      res.json({ ok: true, data, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/status', async (_req, res, next) => {
    try {
      const data = await deps.votingService.getAdminAuthState(readAdminSecret());
      res.json({ ok: true, data, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/setup', adminAuthRateLimit, async (req, res, next) => {
    try {
      const parsed = AdminSecretBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_REQUEST', 'Please provide an admin secret (at least 6 characters).');
      }
      await deps.votingService.claimInitialAdminSecret(parsed.data.secret, readAdminSecret());
      const session = signAdminSessionToken(signingKey, Date.now());
      res.json({ ok: true, data: session, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/login', adminAuthRateLimit, async (req, res, next) => {
    try {
      const parsed = AdminSecretBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_REQUEST', 'Please enter the admin secret.');
      }
      await deps.votingService.verifyAdminSecret(parsed.data.secret, readAdminSecret());
      const session = signAdminSessionToken(signingKey, Date.now());
      res.json({ ok: true, data: session, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/judges', requireAdmin, async (_req, res, next) => {
    try {
      const data = await deps.votingService.listAllJudgesForAdmin();
      res.json({ ok: true, data, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/judges/:uid/verify', requireAdmin, async (req, res, next) => {
    try {
      const idCheck = SafeIdSchema.safeParse(req.params.uid);
      if (!idCheck.success) {
        throw new AppError(400, 'INVALID_REQUEST', 'Invalid judge identifier.');
      }
      const data = await deps.votingService.verifyJudgeByAdmin(idCheck.data);
      res.json({ ok: true, data, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/performances', requireAdmin, async (_req, res, next) => {
    try {
      const data = await deps.votingService.getAdminPerformances();
      res.json({ ok: true, data, serverNowMs: data.serverNowMs });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/admin/performances/:performanceId/start-voting',
    requireAdmin,
    async (req, res, next) => {
      try {
        const idCheck = SafeIdSchema.safeParse(req.params.performanceId);
        if (!idCheck.success) {
          throw new AppError(400, 'INVALID_REQUEST', 'Invalid performance identifier.');
        }
        const data = await deps.votingService.startVotingByAdmin(idCheck.data);
        res.json({ ok: true, data, serverNowMs: data.serverNowMs });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/performances/:performanceId/complete',
    requireAdmin,
    async (req, res, next) => {
      try {
        const idCheck = SafeIdSchema.safeParse(req.params.performanceId);
        if (!idCheck.success) {
          throw new AppError(400, 'INVALID_REQUEST', 'Invalid performance identifier.');
        }
        const data = await deps.votingService.completePerformanceByAdmin(idCheck.data);
        res.json({ ok: true, data, serverNowMs: Date.now() });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/admin/data', adminAuthRateLimit, requireAdmin, async (req, res, next) => {
    try {
      const parsed = AdminDeleteAllBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'INVALID_REQUEST',
          'Explicit confirmation payload is required to delete all data.',
        );
      }
      const data = await deps.votingService.deleteAllDataByAdmin();
      res.json({ ok: true, data, serverNowMs: Date.now() });
    } catch (err) {
      next(err);
    }
  });

  // Centralized error handler — never leaks stack traces or credentials
  router.use(async (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const authReq = req as AuthenticatedRequest;
    const requestId = authReq.requestId ?? 'unknown';

    if (err instanceof AppError) {
      sendError(res, err.statusCode, {
        code: err.code,
        message: err.message,
        requestId,
        ...(err.details ? { details: err.details } : {}),
      });
      return;
    }

    if (err instanceof LeaseUnavailableError) {
      sendError(res, 409, {
        code: 'CONCURRENCY_CONFLICT',
        message: 'This operation is busy because another update is being committed. Please retry.',
        requestId,
        details: { retryAfterMs: err.retryAfterMs },
      });
      return;
    }

    const rawMsg = err instanceof Error ? err.message : String(err);
    const errCode = (err as { code?: number })?.code;
    const isPermissionDenied = rawMsg.includes('PERMISSION_DENIED') || errCode === 7;
    const isDatabaseMissing =
      errCode === 5 || rawMsg.includes('NOT_FOUND') || rawMsg.includes('does not exist');

    if (isPermissionDenied) {
      const saEmail = deps.resolveServiceAccountEmail
        ? await deps.resolveServiceAccountEmail().catch(() => null)
        : null;
      const projectHint = deps.projectId ? ` on Firebase project "${deps.projectId}"` : '';
      const saHint = saEmail
        ? ` to runtime service account "${saEmail}"`
        : ' to the active Cloud Run runtime service account';
      const safeReason = rawMsg.replace(/[\r\n]+/g, ' ').trim().slice(0, 220);
      console.error(`[API Error][${requestId}] PERMISSION_DENIED (sa=${saEmail ?? 'unknown'}):`, rawMsg);
      sendError(res, 503, {
        code: 'INTERNAL_ERROR',
        message: `Server database access requires Firebase IAM role "Cloud Datastore User" (roles/datastore.user) granted${saHint}${projectHint}. (${safeReason})`,
        requestId,
        details: {
          ...(saEmail ? { serviceAccount: saEmail } : {}),
          ...(deps.projectId ? { projectId: deps.projectId } : {}),
          reason: safeReason,
        },
      });
      return;
    }

    console.error(`[API Error][${requestId}]`, rawMsg);

    if (isDatabaseMissing) {
      sendError(res, 503, {
        code: 'INTERNAL_ERROR',
        message:
          'Cloud Firestore database was not found for this project. Create the (default) Firestore database in Firebase Console or verify its Database ID.',
        requestId,
      });
      return;
    }

    sendError(res, 500, {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred. Please try again.',
      requestId,
    });
  });

  return router;
}
