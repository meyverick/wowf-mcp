// Local rate governor (design D4): a strict token bucket at 20 requests
// per second with capacity 1 so no rolling one-second window exceeds the
// ceiling, plus a counting semaphore bounding in-flight requests to 8.
// Excess work queues; it is never rejected. Clock and sleep are
// injectable so pacing can be tested without real waits.

export const REQUESTS_PER_SECOND = 20;
export const MAX_IN_FLIGHT = 8;

/** Monotonic milliseconds; wall-clock changes must not refill the bucket. */
const monotonicNow = (): number => performance.now();

const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export interface TokenBucketOptions {
  /** Requests per second the bucket refills at. Defaults to 20. */
  requestsPerSecond?: number;
  /**
   * Tokens held for a burst. Defaults to 1: strictly paced, one token
   * per slot, so sends are never closer than the refill interval.
   */
  capacity?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Monotonic clock; injectable so pacing can be tested without waiting. */
  now?: () => number;
}

/**
 * Waits until a token is available, then spends it. Takes are serialized
 * on a promise chain: each caller computes its wait only after every
 * earlier caller has taken its token, so concurrent callers (and a fake
 * clock advanced by sleep) cannot observe the same token twice.
 */
export class TokenBucket {
  private tokens: number;
  private last: number;
  private readonly refillPerMs: number;
  private readonly capacity: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly clock: () => number;
  private tail: Promise<void> = Promise.resolve();

  constructor(options: TokenBucketOptions = {}) {
    const requestsPerSecond = options.requestsPerSecond ?? REQUESTS_PER_SECOND;
    this.refillPerMs = requestsPerSecond / 1000;
    this.capacity = options.capacity ?? 1;
    this.tokens = this.capacity;
    this.clock = options.now ?? monotonicNow;
    this.last = this.clock();
    this.sleep = options.sleep ?? realSleep;
  }

  take(): Promise<void> {
    const run = this.tail.then(async () => {
      for (;;) {
        const current = this.clock();
        const refill = (current - this.last) * this.refillPerMs;
        this.tokens = Math.min(this.capacity, this.tokens + refill);
        this.last = current;
        if (this.tokens >= 1) {
          this.tokens -= 1;
          return;
        }
        await this.sleep(Math.ceil((1 - this.tokens) / this.refillPerMs));
      }
    });
    // The chain carries on even if one take fails (for example a sleep
    // that rejects); the failure still reaches that caller via `run`.
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

/** Bounded concurrency; `use` always releases, including on throw. */
export class Semaphore {
  private available: number;
  private readonly waiting: Array<() => void> = [];

  constructor(permits: number) {
    this.available = permits;
  }

  async acquire(): Promise<void> {
    if (this.available > 0) {
      this.available -= 1;
      return;
    }
    await new Promise<void>((resolve) => {
      // `release` hands this waiter the permit it just freed, so the count
      // must not move here; adjusting it on handoff would leak a permit
      // per pass and slowly deadlock the queue.
      this.waiting.push(resolve);
    });
  }

  release(): void {
    const next = this.waiting.shift();
    if (next) {
      next();
      return;
    }
    this.available += 1;
  }

  async use<T>(work: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await work();
    } finally {
      this.release();
    }
  }
}

export interface GovernorDeps {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * The combined governor the upstream pipeline runs every fetch attempt
 * through: take an in-flight permit first, then pace with the bucket, so
 * a token is spent only just before the send it pays for (a caller that
 * queued for a permit never bursts tokens accumulated while waiting).
 */
export class Governor {
  private readonly bucket: TokenBucket;
  private readonly semaphore: Semaphore;

  constructor(deps: GovernorDeps = {}) {
    this.bucket = new TokenBucket({ now: deps.now, sleep: deps.sleep });
    this.semaphore = new Semaphore(MAX_IN_FLIGHT);
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    await this.semaphore.acquire();
    try {
      await this.bucket.take();
      return await work();
    } finally {
      this.semaphore.release();
    }
  }
}
