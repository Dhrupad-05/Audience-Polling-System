import { z } from 'zod';

export const KIIT_DOMAIN = '@kiit.ac.in';

export const RegisterRoleSchema = z.object({
  requestedRole: z.enum(['JUDGE', 'AUDIENCE', 'PARTICIPANT']),
});

export const JudgeScoreBodySchema = z.object({
  score: z.unknown(),
});

export const AudienceVoteBodySchema = z.object({
  sessionId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  score: z.unknown(),
});

export const SafeIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/);

export const AdminSecretBodySchema = z.object({
  secret: z.string().min(1).max(256),
});

export const AdminDeleteAllBodySchema = z.object({
  confirm: z.literal('DELETE_ALL_DATA'),
});

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Validates standard email syntax (for Judges using gmail, faculty @kiit.ac.in, etc.)
 * without enforcing roll-number local parts or a specific domain.
 */
export function isValidEmailFormat(email: string): boolean {
  if (typeof email !== 'string') return false;
  const normalized = normalizeEmail(email);
  if (normalized.length === 0 || normalized.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
}

/**
 * Validates that the normalized email ends strictly at "@kiit.ac.in"
 * with a valid non-empty local part (no spaces, no lookalike suffix).
 */
export function isExactKiitEmail(email: string): boolean {
  if (typeof email !== 'string') return false;
  const normalized = normalizeEmail(email);
  if (normalized.length > 254) return false;
  return /^[^\s@]+@kiit\.ac\.in$/.test(normalized);
}

/**
 * Extracts roll number from the email local part before "@kiit.ac.in".
 * Throws if email does not match exact KIIT domain.
 */
export function extractRollNumber(email: string): string {
  const normalized = normalizeEmail(email);
  if (!isExactKiitEmail(normalized)) {
    throw new Error('KIIT_EMAIL_REQUIRED');
  }
  const atIndex = normalized.indexOf('@');
  const localPart = normalized.slice(0, atIndex).trim();
  if (!localPart) {
    throw new Error('KIIT_EMAIL_REQUIRED');
  }
  return localPart.toUpperCase();
}

/**
 * Validates a strict integer score in [1, 10].
 * Rejects decimals, strings, null, undefined, NaN, Infinity, 0, and 11.
 */
export function validateIntegerScore(value: unknown): number | null {
  if (typeof value !== 'number') return null;
  if (!Number.isFinite(value)) return null;
  if (!Number.isInteger(value)) return null;
  if (value < 1 || value > 10) return null;
  return value;
}
