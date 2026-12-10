// wowf_follow pipeline (Upstream.requestUrl): href allowlist refusals
// with zero fetches, namespace header from the href query, token choice
// by path, locale handling, cache behaviour — all against fake fetch.

import { describe, expect, test } from "bun:test";

import type { Config } from "../src/config.ts";
import { WowfError } from "../src/errors.ts";
import { Upstream } from "../src/upstream.ts";

const APP_TOKEN = "tok-app-123";
const USER_TOKEN = "user-tok-xyz";

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    clientId: "test-client-id",
    clientSecret: "test-secret-value",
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
}

class Harness {
  private t = 0;
  readonly apiCalls: RecordedCall[] = [];
  readonly tokenCalls: RecordedCall[] = [];
  readonly stderrLines: string[] = [];

  constructor(
    readonly config: Config,
    private readonly apiHandler: (call: RecordedCall) => Response = () =>
      Response.json({ ok: true }),
  ) {}

  private fetchImpl = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const call: RecordedCall = { url: String(input), headers: new Headers(init?.headers) };
    if (call.url.includes("oauth")) {
      this.tokenCalls.push(call);
      return Response.json({ access_token: APP_TOKEN, expires_in: 3600 });
    }
    this.apiCalls.push(call);
    return this.apiHandler(call);
  };

  upstream(): Upstream {
    return new Upstream(this.config, {
      fetch: this.fetchImpl as typeof fetch,
      now: () => this.t,
      sleep: async (ms) => {
        this.t += ms;
      },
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("requestUrl (wowf_follow pipeline)", () => {
  test("a valid href is fetched with the namespace header taken from its query (and removed)", async () => {
    const h = new Harness(makeConfig(), () => jsonResponse({ id: 19019 }));
    const body = await h
      .upstream()
      .requestUrl(
        "https://eu.api.blizzard.com/data/wow/item/19019?namespace=static-1.60.1_70399-forever-eu&locale=en_GB",
      );
    expect(body).toEqual({ id: 19019 });
    expect(h.apiCalls).toHaveLength(1);
    const url = new URL(h.apiCalls[0]?.url ?? "");
    expect(url.hostname).toBe("eu.api.blizzard.com");
    expect(url.searchParams.has("namespace")).toBe(false);
    expect(url.searchParams.get("locale")).toBe("en_GB");
    expect(h.apiCalls[0]?.headers.get("Battlenet-Namespace")).toBe(
      "static-1.60.1_70399-forever-eu",
    );
    expect(h.apiCalls[0]?.headers.get("Authorization")).toBe(`Bearer ${APP_TOKEN}`);
  });

  test("followed app hrefs are cached like catalog requests", async () => {
    const h = new Harness(makeConfig(), () => jsonResponse({ id: 1 }));
    const upstream = h.upstream();
    const href = "https://eu.api.blizzard.com/data/wow/item/1?namespace=static-forever-eu";
    await upstream.requestUrl(href);
    await upstream.requestUrl(href);
    expect(h.apiCalls).toHaveLength(1);
    expect(h.telemetry().map((l) => l.cache)).toEqual(["miss", "hit"]);
  });

  test("the href locale is kept; an explicit locale option overrides it", async () => {
    const h = new Harness(makeConfig());
    const upstream = h.upstream();
    await upstream.requestUrl(
      "https://eu.api.blizzard.com/data/wow/item/1?namespace=static-forever-eu&locale=de_DE",
    );
    expect(new URL(h.apiCalls[0]?.url ?? "").searchParams.get("locale")).toBe("de_DE");
    await upstream.requestUrl(
      "https://eu.api.blizzard.com/data/wow/item/1?namespace=static-forever-eu&locale=de_DE",
      { locale: "fr_FR" },
    );
    expect(new URL(h.apiCalls[1]?.url ?? "").searchParams.get("locale")).toBe("fr_FR");
  });

  test("a /profile/user/ href uses the user token, is not cached, and needs no app token", async () => {
    const h = new Harness(makeConfig(), () => jsonResponse({ summary: true }));
    const upstream = h.upstream();
    const href = "https://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu";
    await upstream.requestUrl(href);
    await upstream.requestUrl(href);
    expect(h.apiCalls).toHaveLength(2);
    expect(h.tokenCalls).toHaveLength(0);
    expect(h.apiCalls[0]?.headers.get("Authorization")).toBe(`Bearer ${USER_TOKEN}`);
    expect(h.telemetry().map((l) => l.cache)).toEqual(["bypass", "bypass"]);
  });

  test("refusals are validation errors with zero fetches", async () => {
    const cases: Array<{ href: string; options?: { region?: string }; substrings: string[] }> = [
      {
        href: "https://example.com/data/wow/item/1?namespace=static-forever-eu",
        substrings: ["example.com", "refusing"],
      },
      {
        href: "http://eu.api.blizzard.com/data/wow/item/1?namespace=static-forever-eu",
        substrings: ["https"],
      },
      {
        href: "https://user:pass@eu.api.blizzard.com/data/wow/item/1?namespace=static-forever-eu",
        substrings: ["userinfo"],
      },
      {
        href: "https://eu.api.blizzard.com:8443/data/wow/item/1?namespace=static-forever-eu",
        substrings: ["port"],
      },
      {
        href: "https://eu.api.blizzard.com/data/wow/item/1?namespace=static-forever-eu",
        options: { region: "us" },
        substrings: ["us.api.blizzard.com"],
      },
      {
        href: "https://cn.api.blizzard.com/data/wow/item/1?namespace=static-forever-cn",
        options: { region: "cn" },
        substrings: ["China needs its own API client"],
      },
      {
        href: "https://eu.api.blizzard.com/data/wow/item/1",
        substrings: ["namespace"],
      },
      {
        href: "https://eu.api.blizzard.com/data/wow/item/1?namespace=static-forever-eu&locale=xx_XX",
        substrings: ["locale", "en_US"],
      },
      { href: "not a url", substrings: ["valid absolute URL"] },
    ];
    for (const testCase of cases) {
      const h = new Harness(makeConfig());
      const error = await capture(h.upstream().requestUrl(testCase.href, testCase.options ?? {}));
      expect(error.code, testCase.href).toBe("validation");
      for (const substring of testCase.substrings) {
        expect(error.message, testCase.href).toContain(substring);
      }
      expect(h.apiCalls, testCase.href).toHaveLength(0);
      expect(h.tokenCalls, testCase.href).toHaveLength(0);
      expect(h.stderrLines, testCase.href).toHaveLength(0);
    }
  });

  test("a userinfo password never appears in the refusal message", async () => {
    const h = new Harness(makeConfig());
    const error = await capture(
      h
        .upstream()
        .requestUrl("https://user:hunter2@eu.api.blizzard.com/data?namespace=static-forever-eu"),
    );
    expect(error.message).not.toContain("hunter2");
  });

  test("a 404 through follow is not_found with the generic Forever hint", async () => {
    const h = new Harness(makeConfig(), () =>
      jsonResponse({ code: 404, type: "BLZTEST", detail: "gone" }, 404),
    );
    const error = await capture(
      h
        .upstream()
        .requestUrl("https://eu.api.blizzard.com/data/wow/item/999?namespace=static-forever-eu"),
    );
    expect(error.code).toBe("not_found");
    expect(error.status).toBe(404);
    expect(error.message).toContain("gone");
    expect(error.hint).toContain("Forever");
  });
});
