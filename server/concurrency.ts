import crypto from 'node:crypto';

export const DEFAULT_LEASE_MS = 30_000;
export const DEFAULT_LOCK_WAIT_MS = 4_000;
export const DEFAULT_LOCK_RETRY_MS = 40;

export interface LeaseOptions {
  leaseMs?: number;
  maxWaitMs?: number;
  retryMs?: number;
}

export interface LeaseBackend {
  acquireOnce(
    ownerId: string,
    lockKeys: string[],
    nowMs: number,
    leaseMs: number,
  ): Promise<void>;
  release(ownerId: string, lockKeys: string[]): Promise<void>;
}

export class LeaseUnavailableError extends Error {
  readonly lockKeys: string[];
  readonly retryAfterMs: number;

  constructor(lockKeys: string[], retryAfterMs: number) {
    super('A concurrent operation currently holds one or more required locks.');
    this.name = 'LeaseUnavailableError';
    this.lockKeys = lockKeys;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Strict two-phase lease coordinator with expiry as the crash-recovery fallback. */
export class LeaseCoordinator {
  private readonly backend: LeaseBackend;
  private readonly leaseClock: () => number;

  constructor(
    backend: LeaseBackend,
    leaseClock: () => number = () => Date.now(),
  ) {
    this.backend = backend;
    this.leaseClock = leaseClock;
  }

  async withLeases<T>(
    requestedKeys: string[],
    fn: () => Promise<T>,
    options: LeaseOptions = {},
  ): Promise<T> {
    const lockKeys = Array.from(new Set(requestedKeys.filter(Boolean))).sort();
    if (lockKeys.length === 0) return fn();

    const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
    const maxWaitMs = options.maxWaitMs ?? DEFAULT_LOCK_WAIT_MS;
    const retryMs = options.retryMs ?? DEFAULT_LOCK_RETRY_MS;
    const ownerId = `${process.pid}:${crypto.randomUUID()}`;
    const wallDeadline = Date.now() + maxWaitMs;

    while (true) {
      try {
        await this.backend.acquireOnce(ownerId, lockKeys, this.leaseClock(), leaseMs);
        break;
      } catch (error) {
        if (!(error instanceof LeaseUnavailableError) || Date.now() >= wallDeadline) {
          throw error;
        }
        const remainingMs = Math.max(1, wallDeadline - Date.now());
        const waitMs = Math.min(retryMs, remainingMs, Math.max(1, error.retryAfterMs));
        await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
      }
    }

    try {
      return await fn();
    } finally {
      // A release failure is recoverable because every lease has a hard expiry.
      await this.backend.release(ownerId, lockKeys).catch(() => undefined);
    }
  }
}
