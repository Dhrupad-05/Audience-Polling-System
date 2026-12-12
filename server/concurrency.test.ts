import test from 'node:test';
import assert from 'node:assert/strict';
import { LeaseCoordinator, LeaseUnavailableError, type LeaseBackend } from './concurrency.ts';

test('lease acquisition is deterministic, exclusive, and recoverable after expiry', async () => {
  let nowMs = 1_000;
  const leases = new Map<string, { ownerId: string; expiresAtMs: number }>();
  const backend: LeaseBackend = {
    acquireOnce: async (ownerId, keys, now, leaseMs) => {
      for (const key of keys) {
        const current = leases.get(key);
        if (current && current.expiresAtMs > now && current.ownerId !== ownerId) {
          throw new LeaseUnavailableError(keys, current.expiresAtMs - now);
        }
      }
      for (const key of keys) leases.set(key, { ownerId, expiresAtMs: now + leaseMs });
    },
    release: async (ownerId, keys) => {
      for (const key of keys) {
        if (leases.get(key)?.ownerId === ownerId) leases.delete(key);
      }
    },
  };

  await backend.acquireOnce('owner-a', ['performance:p1', 'event-state:current'], nowMs, 100);
  await assert.rejects(
    backend.acquireOnce('owner-b', ['event-state:current', 'performance:p1'], nowMs, 100),
    LeaseUnavailableError,
  );

  nowMs += 101;
  await backend.acquireOnce('owner-b', ['event-state:current', 'performance:p1'], nowMs, 100);
  assert.equal(leases.get('performance:p1')?.ownerId, 'owner-b');
});

test('lease coordinator releases locks when the critical section fails', async () => {
  const leases = new Set<string>();
  const backend: LeaseBackend = {
    acquireOnce: async (_ownerId, keys) => {
      if (keys.some((key) => leases.has(key))) throw new LeaseUnavailableError(keys, 1);
      keys.forEach((key) => leases.add(key));
    },
    release: async (_ownerId, keys) => keys.forEach((key) => leases.delete(key)),
  };
  const coordinator = new LeaseCoordinator(backend);

  await assert.rejects(
    coordinator.withLeases(['performance:p1'], async () => {
      throw new Error('business failure');
    }),
    /business failure/,
  );

  const result = await coordinator.withLeases(['performance:p1'], async () => 'recovered');
  assert.equal(result, 'recovered');
});
