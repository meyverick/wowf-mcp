// Upstream pipeline against a fake fetch and fake clock: routing,
// namespace pinning, locale defaults, every retry class, timeout and
// network failure, cache behaviour, telemetry shape, secret hygiene,
// and the seeded passthrough/idempotency properties. No real network.

import { describe, expect, test } from "bun:test";

import type { Config } from "../src/config.ts";
import { toErrorResult, WowfError } from "../src/errors.ts";
import { type RequestSpec, requestToResult, toTextResult, Upstream } from "../src/upstream.ts";

const CLIENT_ID = "test-client-id";
const SECRET = "test-secret-value";
const APP_TOKEN = "tok-app-123";
const USER_TOKEN = "user-tok-xyz";

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    clientId: CLIENT_ID,
    clientSecret: SECRET,
    userToken: USER_TOKEN,
    region: "eu",
    locale: "en_GB",
    localeExplicit: false,
    ...overrides,
  };
}

interface RecordedCall {
  url: string;
  headers: Headers;
  signal: AbortSignal | undefined;
}

type ApiHandler = (call: RecordedCall, index: number) => Response | Promise<Response>;
type TokenHandler = (index: number) => Response | Promise<Response>;

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function errorBody(status: number, detail: string): Record<string, unknown> {
  return { code: status, type: "BLZTEST", detail };
}

class Harness {
  t = 0;
  readonly sleeps: number[] = [];
  readonly stderrLines: string[] = [];
  readonly apiCalls: RecordedCall[] = [];
  readonly tokenCalls: RecordedCall[] = [];
  readonly timeoutMsSeen: number[] = [];
  abortTimeouts = false;

  constructor(
    readonly config: Config,
    public apiHandler: ApiHandler = () => jsonResponse({ ok: true }),
    public tokenHandler: TokenHandler = () =>
      Response.json({ access_token: APP_TOKEN, expires_in: 3600 }),
  ) {}

  now = (): number => this.t;

  sleep = async (ms: number): Promise<void> => {
    this.sleeps.push(ms);
    this.t += ms;
  };

  timeoutSignal = (ms: number): AbortSignal => {
    this.timeoutMsSeen.push(ms);
    const controller = new AbortController();
    if (this.abortTimeouts) {
      queueMicrotask(() => controller.abort());
    }
    return controller.signal;
  };

  fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const call: RecordedCall = {
      url,
      headers: new Headers(init?.headers),
      signal: init?.signal ?? undefined,
    };
    const oauthUrl = this.config.oauthUrlOverride ?? "https://oauth.battle.net/token";
    if (url === oauthUrl) {
      this.tokenCalls.push(call);
      return this.tokenHandler(this.tokenCalls.length - 1);
    }
    this.apiCalls.push(call);
    return this.apiHandler(call, this.apiCalls.length - 1);
  };

  upstream(): Upstream {
    return new Upstream(this.config, {
      fetch: this.fetchImpl as typeof fetch,
      now: this.now,
      sleep: this.sleep,
      timeoutSignal: this.timeoutSignal,
      stderr: (line) => {
        this.stderrLines.push(line);
      },
    });
  }

  telemetry(): Array<Record<string, unknown>> {
    return this.stderrLines.map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}

async function capture(promise: Promise<unknown>): Promise<WowfError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(WowfError);
  return error as WowfError;
}

const ITEM_SPEC: RequestSpec = { path: "/data/wow/item/19019", namespace: "static", auth: "app" };

describe("routing: host, query, namespace, pin", () => {
  test("static request goes to the region host with locale, bearer and namespace", async () => {
    const h = new Harness(makeConfig(), () => jsonResponse({ id: 19019 }));
    const body = await h.upstream().request(ITEM_SPEC);

    expect(body).toEqual({ id: 19019 });
    expect(h.apiCalls).toHaveLength(1);
    const call = h.apiCalls[0];
    expect(call?.url.startsWith("https://eu.api.blizzard.com/data/wow/item/19019?")).toBe(true);
    expect(new URL(call?.url ?? "").searchParams.get("locale")).toBe("en_GB");
    expect(call?.headers.get("Authorization")).toBe(`Bearer ${APP_TOKEN}`);
    expect(call?.headers.get("Battlenet-Namespace")).toBe("static-forever-eu");
  });

  test("dynamic and profile namespaces use their forever headers", async () => {
    const h = new Harness(makeConfig());
    const upstream = h.upstream();
    await upstream.request({
      path: "/data/wow/ruleset/2/auctions/",
      namespace: "dynamic",
      auth: "app",
    });
    await upstream.request({
      path: "/profile/wow/character/anduin-wrynn",
      namespace: "profile",
      auth: "app",
    });
    expect(h.apiCalls[0]?.headers.get("Battlenet-Namespace")).toBe("dynamic-forever-eu");
    expect(h.apiCalls[1]?.headers.get("Battlenet-Namespace")).toBe("profile-forever-eu");
  });

  test("a static version pin applies only to the static namespace", async () => {
    const h = new Harness(makeConfig({ staticVersion: "1.60.1_70399" }));
    const upstream = h.upstream();
    await upstream.request(ITEM_SPEC);
    await upstream.request({
      path: "/data/wow/ruleset/2/auctions/",
      namespace: "dynamic",
      auth: "app",
    });
    await upstream.request({
      path: "/profile/wow/character/anduin-wrynn",
      namespace: "profile",
      auth: "app",
    });
    expect(h.apiCalls[0]?.headers.get("Battlenet-Namespace")).toBe(
      "static-1.60.1_70399-forever-eu",
    );
    expect(h.apiCalls[1]?.headers.get("Battlenet-Namespace")).toBe("dynamic-forever-eu");
    expect(h.apiCalls[2]?.headers.get("Battlenet-Namespace")).toBe("profile-forever-eu");
  });

  test("query parameters are sent sorted by key, locale included", async () => {
    const h = new Harness(makeConfig());
    await h.upstream().request({
      ...ITEM_SPEC,
      query: { b: "2", _page: 2, a: "1" },
    });
    const url = new URL(h.apiCalls[0]?.url ?? "");
    expect([...url.searchParams.keys()]).toEqual(["_page", "a", "b", "locale"]);
    expect(url.searchParams.get("_page")).toBe("2");
  });

  test("per-call region override changes host and namespace, locale follows the region by default", async () => {
    const h = new Harness(makeConfig());
    await h.upstream().request({ ...ITEM_SPEC, region: "us" });
    const url = new URL(h.apiCalls[0]?.url ?? "");
    expect(url.host).toBe("us.api.blizzard.com");
    expect(h.apiCalls[0]?.headers.get("Battlenet-Namespace")).toBe("static-forever-us");
    expect(url.searchParams.get("locale")).toBe("en_US");
  });

  test("a kr-configured server sends the kr main locale by default", async () => {
    const h = new Harness(makeConfig({ region: "kr", locale: "ko_KR" }));
    await h.upstream().request(ITEM_SPEC);
    const url = new URL(h.apiCalls[0]?.url ?? "");
    expect(url.host).toBe("kr.api.blizzard.com");
    expect(url.searchParams.get("locale")).toBe("ko_KR");
  });

  test("a per-call locale overrides the configured one", async () => {
    const h = new Harness(makeConfig());
    await h.upstream().request({ ...ITEM_SPEC, locale: "fr_FR" });
    expect(new URL(h.apiCalls[0]?.url ?? "").searchParams.get("locale")).toBe("fr_FR");
  });

  test("with no explicit locale, a per-call region switch takes that region's main locale", async () => {
    const h = new Harness(makeConfig()); // eu server, localeExplicit false
    await h.upstream().request({ ...ITEM_SPEC, region: "kr" });
    const url = new URL(h.apiCalls[0]?.url ?? "");
    expect(url.host).toBe("kr.api.blizzard.com");
    expect(url.searchParams.get("locale")).toBe("ko_KR");
  });

  test("an explicitly configured locale is kept across a per-call region switch", async () => {
    const h = new Harness(makeConfig({ locale: "en_US", localeExplicit: true }));
    await h.upstream().request({ ...ITEM_SPEC, region: "kr" });
    const url = new URL(h.apiCalls[0]?.url ?? "");
    expect(url.host).toBe("kr.api.blizzard.com");
    expect(url.searchParams.get("locale")).toBe("en_US");
  });

  test("a blank per-call region falls back to the configured region", async () => {
    const h = new Harness(makeConfig());
    await h.upstream().request({ ...ITEM_SPEC, region: "  " });
    expect(new URL(h.apiCalls[0]?.url ?? "").host).toBe("eu.api.blizzard.com");
  });
});

describe("per-call validation makes no request", () => {
  test("cn is rejected explaining China needs its own API client", async () => {
    const h = new Harness(makeConfig());
    const error = await capture(h.upstream().request({ ...ITEM_SPEC, region: "cn" }));
    expect(error.code).toBe("validation");
    expect(error.message).toContain("China needs its own API client");
    expect(h.apiCalls).toHaveLength(0);
    expect(h.tokenCalls).toHaveLength(0);
    expect(h.stderrLines).toHaveLength(0);
  });

  test("an unknown region is rejected listing the accepted regions", async () => {
    const h = new Harness(makeConfig());
    const error = await capture(h.upstream().request({ ...ITEM_SPEC, region: "moon" }));
    expect(error.code).toBe("validation");
    expect(error.message).toContain("us, eu, kr, tw");
    expect(h.apiCalls).toHaveLength(0);
    expect(h.tokenCalls).toHaveLength(0);
  });

  test("an unknown locale is rejected listing the accepted locales", async () => {
    const h = new Harness(makeConfig());
    const error = await capture(h.upstream().request({ ...ITEM_SPEC, locale: "xx_XX" }));
    expect(error.code).toBe("validation");
    expect(error.message).toContain("en_US");
    expect(error.message).toContain("zh_CN");
    expect(h.apiCalls).toHaveLength(0);
  });
});

describe("app-token flow", () => {
  test("401 refreshes the token once and the retry uses the new token", async () => {
    const tokens = ["tok-old", "tok-new"];
    const h = new Harness(
      makeConfig(),
      (_call, i) =>
        i === 0 ? jsonResponse(errorBody(401, "expired"), 401) : jsonResponse({ ok: true }),
      (i) => Response.json({ access_token: tokens[i] ?? "tok-extra", expires_in: 3600 }),
    );
    const body = await h.upstream().request(ITEM_SPEC);

    expect(body).toEqual({ ok: true });
    expect(h.tokenCalls).toHaveLength(2);
    expect(h.apiCalls).toHaveLength(2);
    expect(h.apiCalls[0]?.headers.get("Authorization")).toBe("Bearer tok-old");
    expect(h.apiCalls[1]?.headers.get("Authorization")).toBe("Bearer tok-new");
    const lines = h.telemetry();
    expect(lines.map((l) => l.attempt)).toEqual([1, 2]);
    expect(lines.map((l) => l.status)).toEqual([401, 200]);
  });

  test("a second 401 is unauthorized without any credential value", async () => {
    const tokens = ["tok-old", "tok-new"];
    const h = new Harness(
      makeConfig(),
      () => jsonResponse(errorBody(401, "still bad"), 401),
      (i) => Response.json({ access_token: tokens[i] ?? "tok-extra", expires_in: 3600 }),
    );
    const error = await capture(h.upstream().request(ITEM_SPEC));

    expect(error.code).toBe("unauthorized");
    expect(error.status).toBe(401);
    expect(h.apiCalls).toHaveLength(2);
    expect(h.tokenCalls).toHaveLength(2);
    for (const value of [SECRET, CLIENT_ID, "tok-old", "tok-new"]) {
      expect(error.message).not.toContain(value);
    }
  });

  test("a token endpoint rejection surfaces as unauthorized before any data request", async () => {
    const h = new Harness(makeConfig(), undefined, () =>
      Response.json({ error: "invalid_client" }, { status: 401 }),
    );
    const error = await capture(h.upstream().request(ITEM_SPEC));
    expect(error.code).toBe("unauthorized");
    expect(error.message).not.toContain(SECRET);
    expect(h.tokenCalls).toHaveLength(1);
    expect(h.apiCalls).toHaveLength(0);
  });
});

describe("user-token flow", () => {
  const ACCOUNT_SPEC: RequestSpec = {
    path: "/profile/user/wow",
    namespace: "profile",
    auth: "user",
  };

  test("account requests carry the user token and never fetch an app token", async () => {
    const h = new Harness(makeConfig(), () => jsonResponse({ summary: true }));
    await h.upstream().request(ACCOUNT_SPEC);
    expect(h.apiCalls[0]?.headers.get("Authorization")).toBe(`Bearer ${USER_TOKEN}`);
    expect(h.tokenCalls).toHaveLength(0);
  });

  test("the /profile/user/ path selects user auth even when auth says app", async () => {
    const h = new Harness(makeConfig());
    await h.upstream().request({
      path: "/profile/user/wow/collections/mounts",
      namespace: "profile",
      auth: "app",
    });
    expect(h.apiCalls[0]?.headers.get("Authorization")).toBe(`Bearer ${USER_TOKEN}`);
    expect(h.tokenCalls).toHaveLength(0);
  });

  test("without a user token the call fails before any fetch or telemetry", async () => {
    const h = new Harness(makeConfig({ userToken: undefined }));
    const error = await capture(h.upstream().request(ACCOUNT_SPEC));
    expect(error.code).toBe("user_token_missing");
    expect(error.message).toContain("BLIZZARD_USER_TOKEN");
    expect(h.apiCalls).toHaveLength(0);
    expect(h.tokenCalls).toHaveLength(0);
    expect(h.stderrLines).toHaveLength(0);
  });

  test("401 and 403 on the user token are user_token_invalid with no retry", async () => {
    for (const status of [401, 403]) {
      const h = new Harness(makeConfig(), () =>
        jsonResponse(errorBody(status, "bad user token"), status),
      );
      const error = await capture(h.upstream().request(ACCOUNT_SPEC));
      expect(error.code).toBe("user_token_invalid");
      expect(error.status).toBe(status);
      expect(error.message).toContain("one day");
      expect(error.message).not.toContain(USER_TOKEN);
      expect(h.apiCalls).toHaveLength(1);
      expect(h.tokenCalls).toHaveLength(0);
    }
  });
});

describe("retry policy", () => {
  test("429 with a short Retry-After sleeps then retries once", async () => {
    const h = new Harness(makeConfig(), (_call, i) =>
      i === 0
        ? jsonResponse(errorBody(429, "slow down"), 429, { "Retry-After": "2" })
        : jsonResponse({ ok: true }),
    );
    const body = await h.upstream().request(ITEM_SPEC);
    expect(body).toEqual({ ok: true });
    expect(h.apiCalls).toHaveLength(2);
    expect(h.sleeps).toContain(2000);
    expect(h.telemetry().map((l) => l.attempt)).toEqual([1, 2]);
  });

  test("429 with a long Retry-After fails fast as rate_limit stating the wait", async () => {
    const h = new Harness(makeConfig(), () =>
      jsonResponse(errorBody(429, "slow down"), 429, { "Retry-After": "120" }),
    );
    const error = await capture(h.upstream().request(ITEM_SPEC));
    expect(error.code).toBe("rate_limit");
    expect(error.status).toBe(429);
    expect(error.message).toContain("120");
    expect(h.apiCalls).toHaveLength(1);
    expect(h.sleeps).not.toContain(120_000);
  });

  test("a second consecutive 429 is rate_limit after exactly one retry", async () => {
    const h = new Harness(makeConfig(), () =>
      jsonResponse(errorBody(429, "slow down"), 429, { "Retry-After": "1" }),
    );
    const error = await capture(h.upstream().request(ITEM_SPEC));
    expect(error.code).toBe("rate_limit");
    expect(h.apiCalls).toHaveLength(2);
    expect(h.sleeps.filter((ms) => ms === 1000)).toHaveLength(1);
  });

  test("429 without Retry-After fails fast as rate_limit", async () => {
    const h = new Harness(makeConfig(), () => jsonResponse(errorBody(429, "slow down"), 429));
    const error = await capture(h.upstream().request(ITEM_SPEC));
    expect(error.code).toBe("rate_limit");
    expect(error.message).toContain("no Retry-After");
    expect(h.apiCalls).toHaveLength(1);
  });

  test("a transient 503 recovers after one 500 ms retry", async () => {
    const h = new Harness(makeConfig(), (_call, i) =>
      i === 0 ? jsonResponse(errorBody(503, "booting"), 503) : jsonResponse({ ok: true }),
    );
    const body = await h.upstream().request(ITEM_SPEC);
    expect(body).toEqual({ ok: true });
    expect(h.apiCalls).toHaveLength(2);
    expect(h.sleeps).toContain(500);
  });

  test("a persistent 502 is an upstream error carrying the status and quoted body", async () => {
    const h = new Harness(makeConfig(), () =>
      jsonResponse(errorBody(502, "bad gateway upstream"), 502),
    );
    const error = await capture(h.upstream().request(ITEM_SPEC));
    expect(error.code).toBe("upstream");
    expect(error.status).toBe(502);
    expect(error.message).toContain("bad gateway upstream");
    expect(error.message).toContain("code=502");
    expect(h.apiCalls).toHaveLength(2);
  });
});

describe("failure classification", () => {
  test("a slow upstream times out naming the path, with a 15000 ms signal", async () => {
    const h = new Harness(makeConfig(), async (call) => {
      const signal = call.signal;
      return new Promise<Response>((_resolve, reject) => {
        const fail = () => reject(new DOMException("timed out", "TimeoutError"));
        if (signal?.aborted) {
          fail();
          return;
        }
        signal?.addEventListener("abort", fail, { once: true });
      });
    });
    h.abortTimeouts = true;

    const error = await capture(h.upstream().request(ITEM_SPEC));
    expect(error.code).toBe("timeout");
    expect(error.message).toContain("/data/wow/item/19019");
    expect(h.timeoutMsSeen).toContain(15_000);
    expect(h.telemetry()[0]?.status).toBe(0);
  });

  test("a fetch rejection is a network error naming host and path, without secrets", () => {
    return (async () => {
      const h = new Harness(makeConfig(), () => {
        throw new Error(`dial failed ${SECRET}`);
      });
      const error = await capture(h.upstream().request(ITEM_SPEC));
      expect(error.code).toBe("network");
      expect(error.message).toContain("eu.api.blizzard.com");
      expect(error.message).toContain("/data/wow/item/19019");
      expect(error.message).not.toContain(SECRET);
      expect(h.telemetry()[0]?.status).toBe(0);
    })();
  });

  test("400 is an upstream error quoting the Blizzard body", async () => {
    const h = new Harness(makeConfig(), () =>
      jsonResponse({ code: 400, type: "BLZ400", detail: "Bad request detail here" }, 400),
    );
    const error = await capture(h.upstream().request(ITEM_SPEC));
    expect(error.code).toBe("upstream");
    expect(error.status).toBe(400);
    expect(error.message).toContain("Bad request detail here");
    expect(error.message).toContain("type=BLZ400");
    expect(h.apiCalls).toHaveLength(1);
  });

  test("404 is not_found with the Forever hint for the hint key", async () => {
    const h = new Harness(makeConfig(), () =>
      jsonResponse(errorBody(404, "no such character"), 404),
    );
    const error = await capture(
      h.upstream().request({
        path: "/profile/wow/character/anduin-wrynn",
        namespace: "profile",
        auth: "app",
        hintKey: "character:profile",
      }),
    );
    expect(error.code).toBe("not_found");
    expect(error.status).toBe(404);
    expect(error.message).toContain("no such character");
    expect(error.hint).toContain("level 10");
    expect(error.hint).toContain("Community Sites and Apps");
  });

  test("an app-token 403 is upstream, not user_token_invalid", async () => {
    const h = new Harness(makeConfig(), () => jsonResponse(errorBody(403, "forbidden"), 403));
    const error = await capture(h.upstream().request(ITEM_SPEC));
    expect(error.code).toBe("upstream");
    expect(error.status).toBe(403);
    expect(h.apiCalls).toHaveLength(1);
  });

  test("a non-JSON success body is an upstream error with the status", async () => {
    const h = new Harness(makeConfig(), () => new Response("oops", { status: 200 }));
    const error = await capture(h.upstream().request(ITEM_SPEC));
    expect(error.code).toBe("upstream");
    expect(error.status).toBe(200);
    expect(error.message).toContain("non-JSON");
  });
});

describe("cache behaviour through the pipeline", () => {
  test("a repeat request is served from cache with no second fetch", async () => {
    const h = new Harness(makeConfig(), () => jsonResponse({ id: 19019 }));
    const upstream = h.upstream();
    const first = await upstream.request(ITEM_SPEC);
    const second = await upstream.request(ITEM_SPEC);

    expect(second).toEqual(first);
    expect(h.apiCalls).toHaveLength(1);
    expect(h.tokenCalls).toHaveLength(1);
    expect(h.telemetry().map((l) => l.cache)).toEqual(["miss", "hit"]);
  });

  test("a different locale is a different cache entry", async () => {
    const h = new Harness(makeConfig());
    const upstream = h.upstream();
    await upstream.request(ITEM_SPEC);
    await upstream.request({ ...ITEM_SPEC, locale: "fr_FR" });
    await upstream.request({ ...ITEM_SPEC, locale: "fr_FR" });
    expect(h.apiCalls).toHaveLength(2);
    expect(h.telemetry().map((l) => l.cache)).toEqual(["miss", "miss", "hit"]);
  });

  test("account responses are never cached", async () => {
    const h = new Harness(makeConfig());
    const upstream = h.upstream();
    const spec: RequestSpec = { path: "/profile/user/wow", namespace: "profile", auth: "user" };
    await upstream.request(spec);
    await upstream.request(spec);
    expect(h.apiCalls).toHaveLength(2);
    expect(h.tokenCalls).toHaveLength(0);
    expect(h.telemetry().map((l) => l.cache)).toEqual(["bypass", "bypass"]);
  });

  test("errors are not cached: the next identical request goes upstream again", async () => {
    const h = new Harness(makeConfig(), (_call, i) =>
      i === 0 ? jsonResponse(errorBody(404, "gone"), 404) : jsonResponse({ ok: true }),
    );
    const upstream = h.upstream();
    const error = await capture(upstream.request(ITEM_SPEC));
    expect(error.code).toBe("not_found");
    await expect(upstream.request(ITEM_SPEC)).resolves.toEqual({ ok: true });
    expect(h.apiCalls).toHaveLength(2);
  });
});

describe("telemetry and secret hygiene", () => {
  test("each attempt emits exactly {method,path,status,duration_ms,cache,attempt}", async () => {
    const h = new Harness(makeConfig(), () => jsonResponse({ ok: true }));
    await h.upstream().request({ ...ITEM_SPEC, query: { secretish: "should-not-appear" } });

    const lines = h.telemetry();
    expect(lines).toHaveLength(1);
    expect(Object.keys(lines[0] ?? {}).sort()).toEqual([
      "attempt",
      "cache",
      "duration_ms",
      "method",
      "path",
      "status",
    ]);
    expect(lines[0]).toMatchObject({
      method: "GET",
      path: "/data/wow/item/19019",
      status: 200,
      cache: "miss",
      attempt: 1,
    });
    expect(typeof lines[0]?.duration_ms).toBe("number");
    expect(h.stderrLines.join("\n")).not.toContain("should-not-appear");
    expect(h.stderrLines.join("\n")).not.toContain(SECRET);
  });

  test("no secret or token value appears in any error text, result text or stderr line", async () => {
    const tokens = ["tok-old", "tok-new"];
    const h = new Harness(
      makeConfig(),
      (call) => {
        if (call.url.includes("/item/bad401")) return jsonResponse(errorBody(401, "bad"), 401);
        if (call.url.includes("/profile/user/wow")) {
          return jsonResponse(errorBody(401, "bad user"), 401);
        }
        if (call.url.includes("/item/network")) throw new Error(`boom ${SECRET} ${USER_TOKEN}`);
        return jsonResponse(errorBody(404, "gone"), 404);
      },
      (i) => Response.json({ access_token: tokens[i] ?? "tok-extra", expires_in: 3600 }),
    );
    const upstream = h.upstream();

    const errors: WowfError[] = [];
    errors.push(
      await capture(
        upstream.request({ path: "/data/wow/item/bad401", namespace: "static", auth: "app" }),
      ),
    );
    errors.push(
      await capture(
        upstream.request({ path: "/profile/user/wow", namespace: "profile", auth: "user" }),
      ),
    );
    errors.push(
      await capture(
        upstream.request({ path: "/data/wow/item/network", namespace: "static", auth: "app" }),
      ),
    );
    errors.push(
      await capture(
        upstream.request({ path: "/data/wow/item/gone", namespace: "static", auth: "app" }),
      ),
    );

    const surfaces = [
      h.stderrLines.join("\n"),
      ...errors.map((e) => e.message),
      ...errors.map((e) => toErrorResult(e).content[0]?.text ?? ""),
    ].join("\n");
    for (const value of [SECRET, CLIENT_ID, USER_TOKEN, APP_TOKEN, "tok-old", "tok-new"]) {
      expect(surfaces, `leaked value: ${value}`).not.toContain(value);
    }
  });
});

describe("result helpers", () => {
  test("toTextResult is verbatim JSON.stringify of the body", () => {
    const result = toTextResult({ a: [1, 2], b: { c: null } });
    expect(result).toEqual({ content: [{ type: "text", text: '{"a":[1,2],"b":{"c":null}}' }] });
    expect(result.isError).toBeUndefined();
  });

  test("requestToResult wraps success and failure as MCP text results", async () => {
    const okHarness = new Harness(makeConfig(), () => jsonResponse({ id: 7 }));
    const ok = await requestToResult(okHarness.upstream(), ITEM_SPEC);
    expect(ok.isError).toBeUndefined();
    expect(JSON.parse(ok.content[0]?.text ?? "")).toEqual({ id: 7 });

    const badHarness = new Harness(makeConfig(), () => jsonResponse(errorBody(404, "gone"), 404));
    const bad = await requestToResult(badHarness.upstream(), ITEM_SPEC);
    expect(bad.isError).toBe(true);
    const payload = JSON.parse(bad.content[0]?.text ?? "") as { error: { code: string } };
    expect(payload.error.code).toBe("not_found");
  });
});

// --- Layer 2 properties (hand-rolled seeded generator, no dependency) ---

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomJson(rand: () => number, depth = 0): unknown {
  const kind = Math.floor(rand() * (depth >= 2 ? 3 : 5));
  if (kind === 0) {
    const alphabet = "abcXYZ019 é🚀_-";
    const length = Math.floor(rand() * 12);
    let text = "";
    for (let i = 0; i < length; i++) {
      text += alphabet[Math.floor(rand() * alphabet.length)] ?? "";
    }
    return text;
  }
  if (kind === 1) {
    return rand() < 0.5 ? Math.floor(rand() * 100_000) - 50_000 : Math.floor(rand() * 10_000) / 100;
  }
  if (kind === 2) return rand() < 0.5;
  if (kind === 3) {
    const length = Math.floor(rand() * 4);
    return Array.from({ length }, () => randomJson(rand, depth + 1));
  }
  const keys = ["id", "name", "_links", "x", "nested", "href"];
  const object: Record<string, unknown> = {};
  const count = Math.floor(rand() * 4);
  for (let i = 0; i < count; i++) {
    const key = keys[Math.floor(rand() * keys.length)] ?? "k";
    object[key] = randomJson(rand, depth + 1);
  }
  // Sometimes a top-level null payload.
  if (rand() < 0.05) return null;
  return object;
}

describe("properties", () => {
  test("passthrough identity: random JSON bodies come back deeply equal", async () => {
    const rand = mulberry32(42);
    for (let i = 0; i < 50; i++) {
      const body = randomJson(rand);
      const h = new Harness(makeConfig(), () => jsonResponse(body));
      const result = await h.upstream().request(ITEM_SPEC);
      expect(result, `body #${i}: ${JSON.stringify(body)}`).toEqual(body);
    }
  });

  test("cache idempotency: f(f(x)) returns the same payload with exactly one upstream fetch per path", async () => {
    const rand = mulberry32(7);
    let currentBody: unknown = null;
    const h = new Harness(makeConfig(), () => jsonResponse(currentBody));
    const upstream = h.upstream();

    for (let i = 0; i < 10; i++) {
      currentBody = randomJson(rand);
      const spec: RequestSpec = {
        path: `/data/wow/item/${1000 + i}`,
        namespace: "static",
        auth: "app",
      };
      const first = await upstream.request(spec);
      const second = await upstream.request(spec);
      expect(second).toEqual(first);
      expect(first).toEqual(currentBody);
    }
    expect(h.apiCalls).toHaveLength(10);
  });
});
