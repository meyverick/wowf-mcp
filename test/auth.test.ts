// Token lifecycle: per-region caching, early renewal, one shared request
// for concurrent callers, and secret-free failures. All fetch is fake.

import { describe, expect, test } from "bun:test";

import { TokenManager } from "../src/auth.ts";
import type { Config } from "../src/config.ts";
import { WowfError } from "../src/errors.ts";

const SECRET = "test-secret-value";

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    clientId: "test-client-id",
    clientSecret: SECRET,
    region: "eu",
    locale: "en_GB",
    localeExplicit: false,
    ...overrides,
  };
}

interface RecordedCall {
  url: string;
  init: RequestInit | undefined;
}

function tokenResponse(token = "tok-app-123", expiresIn = 3600): Response {
  return Response.json({ access_token: token, token_type: "bearer", expires_in: expiresIn });
}

function fakeFetch(handler: (call: RecordedCall, index: number) => Response | Promise<Response>) {
  const calls: RecordedCall[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input), init };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

async function capture(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

describe("TokenManager", () => {
  test("obtains a token with a Basic-auth client-credentials POST", async () => {
    const { calls, fetchImpl } = fakeFetch(() => tokenResponse());
    const manager = new TokenManager(makeConfig(), { fetch: fetchImpl, now: () => 0 });

    await expect(manager.getToken("eu")).resolves.toBe("tok-app-123");

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://oauth.battle.net/token");
    expect(calls[0]?.init?.method).toBe("POST");
    const headers = new Headers(calls[0]?.init?.headers);
    const expectedBasic = Buffer.from(`test-client-id:${SECRET}`, "utf8").toString("base64");
    expect(headers.get("Authorization")).toBe(`Basic ${expectedBasic}`);
    expect(headers.get("Content-Type")).toBe("application/x-www-form-urlencoded");
    expect(calls[0]?.init?.body).toBe("grant_type=client_credentials");
  });

  test("honours the oauth-url override", async () => {
    const { calls, fetchImpl } = fakeFetch(() => tokenResponse());
    const manager = new TokenManager(
      makeConfig({ oauthUrlOverride: "http://127.0.0.1:9999/token" }),
      {
        fetch: fetchImpl,
        now: () => 0,
      },
    );

    await manager.getToken("us");
    expect(calls[0]?.url).toBe("http://127.0.0.1:9999/token");
  });

  test("reuses the cached token within its validity", async () => {
    let now = 0;
    const { calls, fetchImpl } = fakeFetch(() => tokenResponse());
    const manager = new TokenManager(makeConfig(), { fetch: fetchImpl, now: () => now });

    expect(await manager.getToken("eu")).toBe("tok-app-123");
    now = 1000;
    expect(await manager.getToken("eu")).toBe("tok-app-123");
    expect(calls).toHaveLength(1);
  });

  test("renews once inside the 60 s margin, not before", async () => {
    let now = 0;
    let sequence = 0;
    const { calls, fetchImpl } = fakeFetch(() => tokenResponse(`tok-${++sequence}`));
    const manager = new TokenManager(makeConfig(), { fetch: fetchImpl, now: () => now });

    expect(await manager.getToken("eu")).toBe("tok-1"); // expiresAt = 3_600_000
    now = 3_600_000 - 60_001;
    expect(await manager.getToken("eu")).toBe("tok-1");
    expect(calls).toHaveLength(1);

    now = 3_600_000 - 60_000;
    expect(await manager.getToken("eu")).toBe("tok-2");
    expect(calls).toHaveLength(2);
  });

  test("five concurrent callers share exactly one token request", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { calls, fetchImpl } = fakeFetch(async () => {
      await gate;
      return tokenResponse();
    });
    const manager = new TokenManager(makeConfig(), { fetch: fetchImpl, now: () => 0 });

    const pending = Array.from({ length: 5 }, () => manager.getToken("eu"));
    expect(calls).toHaveLength(1);

    release();
    await expect(Promise.all(pending)).resolves.toEqual([
      "tok-app-123",
      "tok-app-123",
      "tok-app-123",
      "tok-app-123",
      "tok-app-123",
    ]);
    expect(calls).toHaveLength(1);
  });

  test("tokens are cached per region and invalidate only that region", async () => {
    let sequence = 0;
    const { calls, fetchImpl } = fakeFetch(() => tokenResponse(`tok-${++sequence}`));
    const manager = new TokenManager(makeConfig(), { fetch: fetchImpl, now: () => 0 });

    expect(await manager.getToken("eu")).toBe("tok-1");
    expect(await manager.getToken("us")).toBe("tok-2");
    expect(await manager.getToken("eu")).toBe("tok-1");
    expect(calls).toHaveLength(2);

    manager.invalidate("eu");
    expect(await manager.getToken("eu")).toBe("tok-3");
    expect(await manager.getToken("us")).toBe("tok-2");
    expect(calls).toHaveLength(3);
  });

  test("a rejected token endpoint is unauthorized naming the client problem, never the secret", async () => {
    const { fetchImpl } = fakeFetch(() =>
      Response.json({ error: "invalid_client" }, { status: 401 }),
    );
    const manager = new TokenManager(makeConfig(), { fetch: fetchImpl, now: () => 0 });

    const error = await capture(manager.getToken("eu"));
    expect(error).toBeInstanceOf(WowfError);
    const failure = error as WowfError;
    expect(failure.code).toBe("unauthorized");
    expect(failure.status).toBe(401);
    expect(failure.message).toContain("client");
    expect(failure.message).not.toContain(SECRET);
  });

  test("a token response without an access token is unauthorized", async () => {
    const { fetchImpl } = fakeFetch(() => Response.json({ token_type: "bearer" }));
    const manager = new TokenManager(makeConfig(), { fetch: fetchImpl, now: () => 0 });

    const error = (await capture(manager.getToken("eu"))) as WowfError;
    expect(error).toBeInstanceOf(WowfError);
    expect(error.code).toBe("unauthorized");
    expect(error.message).not.toContain(SECRET);
  });

  test("a network failure reaching the token endpoint names only the host", async () => {
    const { fetchImpl } = fakeFetch(() => {
      throw new Error(`connection reset while sending ${SECRET}`);
    });
    const manager = new TokenManager(makeConfig(), { fetch: fetchImpl, now: () => 0 });

    const error = (await capture(manager.getToken("eu"))) as WowfError;
    expect(error).toBeInstanceOf(WowfError);
    expect(error.code).toBe("network");
    expect(error.message).toContain("oauth.battle.net");
    expect(error.message).not.toContain(SECRET);
  });
});
