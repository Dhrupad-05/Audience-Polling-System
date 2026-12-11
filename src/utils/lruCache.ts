export interface LruCacheOptions {
  maxSize?: number;
  defaultTtlMs?: number;
  now?: () => number;
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

/**
 * Client-side Least Recently Used (LRU) Cache with strict TTL expiration
 * and prefix-based invalidation to avoid redundant API/DB reads while preserving consistency.
 */
export class LruCache<K extends string, V> {
  private readonly maxSize: number;
  private readonly defaultTtlMs: number;
  private readonly now: () => number;
  private readonly store = new Map<K, CacheEntry<V>>();

  constructor(options: LruCacheOptions = {}) {
    this.maxSize = Math.max(1, options.maxSize ?? 100);
    this.defaultTtlMs = Math.max(1, options.defaultTtlMs ?? 15_000);
    this.now = options.now ?? (() => Date.now());
  }

  get(key: K): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;

    if (this.now() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }

    // Refresh recency: delete and re-insert so Map keeps LRU order (oldest first)
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, ttlMs: number = this.defaultTtlMs): void {
    const safeTtl = Math.max(1, ttlMs);
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxSize) {
      // Evict expired entries first if any, otherwise evict oldest (first key)
      this.pruneExpired();
      if (this.store.size >= this.maxSize) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey !== undefined) {
          this.store.delete(oldestKey);
        }
      }
    }

    this.store.set(key, {
      value,
      expiresAt: this.now() + safeTtl,
    });
  }

  has(key: K): boolean {
    return this.get(key) !== undefined;
  }

  invalidate(key: K): boolean {
    return this.store.delete(key);
  }

  invalidatePrefix(prefix: string): number {
    let removed = 0;
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
  }

  pruneExpired(): number {
    const current = this.now();
    let removed = 0;
    for (const [key, entry] of this.store.entries()) {
      if (current >= entry.expiresAt) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  get size(): number {
    this.pruneExpired();
    return this.store.size;
  }
}
