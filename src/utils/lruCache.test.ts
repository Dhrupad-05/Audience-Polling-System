import test from 'node:test';
import assert from 'node:assert/strict';
import { LruCache } from './lruCache';

test('LruCache stores, retrieves, and expires entries by TTL', () => {
  let clock = 1000;
  const cache = new LruCache<string, string>({
    maxSize: 3,
    defaultTtlMs: 500,
    now: () => clock,
  });

  cache.set('k1', 'v1');
  assert.equal(cache.get('k1'), 'v1');

  clock += 499;
  assert.equal(cache.get('k1'), 'v1');

  clock += 1;
  assert.equal(cache.get('k1'), undefined);
});

test('LruCache evicts least-recently-used key when full', () => {
  let clock = 1000;
  const cache = new LruCache<string, number>({
    maxSize: 2,
    defaultTtlMs: 5000,
    now: () => clock,
  });

  cache.set('a', 1);
  cache.set('b', 2);
  // Access 'a' so 'b' becomes LRU
  assert.equal(cache.get('a'), 1);

  cache.set('c', 3);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
});

test('LruCache invalidatePrefix removes matching keys immediately', () => {
  const cache = new LruCache<string, number>({ maxSize: 10, defaultTtlMs: 10000 });
  cache.set('leaderboard:all', 1);
  cache.set('judge:roster:u1', 2);
  cache.set('judge:roster:u2', 3);

  const count = cache.invalidatePrefix('judge:roster:');
  assert.equal(count, 2);
  assert.equal(cache.get('judge:roster:u1'), undefined);
  assert.equal(cache.get('leaderboard:all'), 1);
});
