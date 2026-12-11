import crypto from 'node:crypto';
import { normalizeEmail } from '../src/shared/validation';

export const SHARD_COUNT = 32;

/**
 * Deterministic SHA-256 hash of normalized email for identityClaims doc ID.
 */
export function hashEmail(email: string): string {
  const normalized = normalizeEmail(email);
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

/**
 * Deterministic shard ID ("shard_00" .. "shard_31") from Audience UID.
 */
export function getShardIndex(uid: string, shardCount: number = SHARD_COUNT): number {
  const hash = crypto.createHash('sha256').update(uid, 'utf8').digest();
  const num = hash.readUInt32BE(0);
  return num % shardCount;
}

export function getShardId(uid: string, shardCount: number = SHARD_COUNT): string {
  const index = getShardIndex(uid, shardCount);
  return `shard_${String(index).padStart(2, '0')}`;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function hashAdminSecret(secret: string): { saltHex: string; hashHex: string } {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashHex = crypto.scryptSync(secret, saltHex, 64).toString('hex');
  return { saltHex, hashHex };
}

export function verifyScryptSecret(
  secret: string,
  saltHex: string,
  expectedHashHex: string,
): boolean {
  const expectedBuf = Buffer.from(expectedHashHex, 'hex');
  const derivedBuf = crypto.scryptSync(secret, saltHex, 64);
  if (derivedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

export function signAdminSessionToken(
  signingKey: Buffer,
  nowMs: number = Date.now(),
  ttlMs: number = 4 * 60 * 60 * 1000,
): { token: string; expiresAtMs: number } {
  const expiresAtMs = nowMs + ttlMs;
  const payload = Buffer.from(
    JSON.stringify({ role: 'ADMIN', iat: nowMs, exp: expiresAtMs }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', signingKey).update(payload, 'utf8').digest('base64url');
  return { token: `${payload}.${sig}`, expiresAtMs };
}

export function verifyAdminSessionToken(
  token: string,
  signingKey: Buffer,
  nowMs: number = Date.now(),
): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', signingKey)
    .update(payload, 'utf8')
    .digest('base64url');
  if (!timingSafeEqualStrings(sig, expectedSig)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return (
      parsed.role === 'ADMIN' &&
      typeof parsed.exp === 'number' &&
      Number.isFinite(parsed.exp) &&
      nowMs < parsed.exp
    );
  } catch {
    return false;
  }
}

