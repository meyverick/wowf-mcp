// Governor invariants under a fake clock: sleeps advance time instantly,
// so pacing is asserted exactly, with no real waits.

import { describe, expect, test } from "bun:test";

import { Governor, Semaphore, TokenBucket } from "../src/limiter.ts";

class FakeClock {
  t = 0;
  readonly sleepCalls: number[] = [];

  now = (): number => this.t;

  sleep = async (ms: number): Promise<void> => {
    this.sleepCalls.push(ms);
    this.t += ms;
  };
}

/** No half-open one-second window [t, t+1000) holds more than 20 sends. */
function expectRollingSecondCap(sortedStarts: number[]): void {
  for (let i = 0; i + 20 < sortedStarts.length; i++) {
    const span = (sortedStarts[i + 20] ?? 0) - (sortedStarts[i] ?? 0);
    expect(
      span,
      `21 sends starting at index ${i} must span at least 1000 ms`,
    ).toBeGreaterThanOrEqual(1000);
  }
  const inFirstWindow = sortedStarts.filter((t) => t >= 0 && t < 1000).length;
  expect(inFirstWindow).toBeLessThanOrEqual(20);
}

describe("TokenBucket", () => {
  test("60 simultaneous takes never exceed 20 sends per rolling second", async () => {
    const clock = new FakeClock();
    const bucket = new TokenBucket({ now: clock.now, sleep: clock.sleep });
    const starts: number[] = [];

    await Promise.all(
      Array.from({ length: 60 }, async () => {
        await bucket.take();
        starts.push(clock.t);
      }),
    );

    const sorted = [...starts].sort((a, b) => a - b);
    expect(sorted).toHaveLength(60);
    expect(sorted[0]).toBe(0);
    expectRollingSecondCap(sorted);
    // Capacity 1 paces strictly: consecutive sends are never closer than 50 ms.
    for (let i = 1; i < sorted.length; i++) {
      expect((sorted[i] ?? 0) - (sorted[i - 1] ?? 0)).toBeGreaterThanOrEqual(50);
    }
  });
});

describe("Semaphore", () => {
  test("30 pending workers never exceed 8 in flight", async () => {
    const semaphore = new Semaphore(8);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inFlight = 0;
    let maxInFlight = 0;
    let completed = 0;

    const workers = Array.from({ length: 30 }, () =>
      semaphore.use(async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await gate;
        inFlight -= 1;
        completed += 1;
      }),
    );

    // Let every worker run up to the gate before asserting the bound.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(inFlight).toBe(8);
    expect(maxInFlight).toBe(8);

    release();
    await Promise.all(workers);
    expect(completed).toBe(30);
    expect(maxInFlight).toBe(8);

    // Permits were all returned: the semaphore is reusable afterwards.
    await semaphore.use(async () => {
      completed += 1;
    });
    expect(completed).toBe(31);
  });

  test("use always releases, even when the work throws", async () => {
    const semaphore = new Semaphore(1);
    await expect(
      semaphore.use(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    let ran = false;
    await semaphore.use(async () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });
});

describe("Governor", () => {
  test("60 simultaneous runs are paced to at most 20 per rolling second", async () => {
    const clock = new FakeClock();
    const governor = new Governor({ now: clock.now, sleep: clock.sleep });
    const starts: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;

    await Promise.all(
      Array.from({ length: 60 }, () =>
        governor.run(async () => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          starts.push(clock.t);
          inFlight -= 1;
        }),
      ),
    );

    const sorted = [...starts].sort((a, b) => a - b);
    expect(sorted).toHaveLength(60);
    expectRollingSecondCap(sorted);
    expect(maxInFlight).toBeLessThanOrEqual(8);
  });

  test("a throwing run still releases its permit", async () => {
    const clock = new FakeClock();
    const governor = new Governor({ now: clock.now, sleep: clock.sleep });

    await expect(
      governor.run(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    let ran = false;
    await governor.run(async () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });
});
