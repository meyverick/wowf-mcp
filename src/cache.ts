// Bounded response cache (design D6): successful non-account responses
// only, keyed by method, region, namespace header, locale and the
// normalized path + sorted query. Entries live at most 60 seconds and
// the map holds at most 500; the oldest entry is evicted past the cap.
// Errors are never stored (the upstream pipeline only sets successes),
// and account paths bypass the cache entirely.

export const CACHE_TTL_MS = 60_000;
export const CACHE_MAX_ENTRIES = 500;

/** How a request related to the cache, recorded on its telemetry line. */
export type CacheOutcome = "hit" | "miss" | "bypass";

/** Monotonic milliseconds; wall-clock changes must not extend entries. */
const monotonicNow = (): number => performance.now();

export interface CacheOptions {
  ttlMs?: number;
  maxEntries?: number;
  /** Monotonic clock; injectable so expiry can be tested without waiting. */
  now?: () => number;
}

export interface CacheKeyParams {
  region: string;
  namespaceHeader: string;
  locale: string;
  path: string;
  query?: Record<string, string | number>;
}

/**
 * The cache key: `GET|region|namespaceHeader|locale|path?sortedQuery`
 * with query entries sorted by key and percent-encoded, so logically
 * equal requests always produce the identical key.
 */
export function cacheKeyFor(params: CacheKeyParams): string {
  const query = params.query ?? {};
  const sorted = Object.keys(query)
    .sort()
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(query[key]))}`)
    .join("&");
  return `GET|${params.region}|${params.namespaceHeader}|${params.locale}|${params.path}?${sorted}`;
}

/** Account (`/profile/user/`) responses are personal and never cached. */
export function isCacheBypassPath(path: string): boolean {
  return path.startsWith("/profile/user/");
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

export class ResponseCache<V = unknown> {
  private readonly entries = new Map<string, CacheEntry<V>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly clock: () => number;

  constructor(options: CacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? CACHE_TTL_MS;
    this.maxEntries = options.maxEntries ?? CACHE_MAX_ENTRIES;
    this.clock = options.now ?? monotonicNow;
  }

  /** The stored value, or undefined when absent or expired (and evicted). */
  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) return undefined;
    if (this.clock() >= entry.expiresAt) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  /** Stores a value, evicting oldest-inserted entries past the cap. */
  set(key: string, value: V): void {
    // Re-setting a key refreshes both its expiry and its age position.
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.clock() + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
