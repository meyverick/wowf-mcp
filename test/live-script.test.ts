// Offline test of the live smoke script: run it as a subprocess against
// a local Bun.serve stub (OAuth + data) wired through BLIZZARD_BASE_URL
// and BLIZZARD_OAUTH_URL. The stub stays instant; the only real time
// spent is the governor's 20/s pacing inside the script.

import { describe, expect, test } from "bun:test";

import { scrubbedEnv } from "./harness.ts";

const ROOT = `${import.meta.dir}/..`;

type StubMode = "ok" | "notfound" | "error-first";

function startStub(mode: StubMode) {
  const requests: string[] = [];
  let dataCount = 0;
  const server = Bun.serve({
    port: 0,
    fetch(request: Request) {
      const url = new URL(request.url);
      requests.push(`${request.method} ${url.pathname}`);
      if (url.pathname === "/token") {
        return Response.json({ access_token: "tok-app-123", expires_in: 3600 });
      }
      dataCount += 1;
      if (mode === "error-first" && dataCount <= 2) {
        return Response.json(
          { code: 500, type: "BLZTEST", detail: "stub failure" },
          { status: 500 },
        );
      }
      if (mode === "notfound") {
        return Response.json(
          { code: 404, type: "BLZTEST", detail: "not here in stub" },
          { status: 404 },
        );
      }
      if (url.pathname.endsWith("/index")) {
        return Response.json({ entries: [{ id: 101 }] });
      }
      if (url.pathname.startsWith("/data/wow/search/")) {
        return Response.json({ results: [] });
      }
      return Response.json({ id: 101, ok: true });
    },
  });
  if (server.port === undefined) throw new Error("stub server has no port");
  return { server, requests, port: server.port };
}

async function runLive(overlay: Record<string, string | undefined>) {
  const proc = Bun.spawn(["bun", "test/live/live.ts"], {
    cwd: ROOT,
    env: scrubbedEnv(overlay),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, code };
}

function stubEnv(port: number, extra: Record<string, string | undefined> = {}) {
  return {
    BLIZZARD_CLIENT_ID: "test-client-id",
    BLIZZARD_CLIENT_SECRET: "test-secret-value",
    BLIZZARD_USER_TOKEN: "user-tok-xyz",
    BLIZZARD_BASE_URL: `http://127.0.0.1:${port}`,
    BLIZZARD_OAUTH_URL: `http://127.0.0.1:${port}/token`,
    ...extra,
  };
}

describe("live smoke script against a local stub", () => {
  test("all-OK run exits 0 and walks indexes, details, auctions and account sections", async () => {
    const { server, requests, port } = startStub("ok");
    try {
      const run = await runLive(stubEnv(port));
      expect(run.code, run.stderr).toBe(0);
      expect(run.stdout).toContain("0 UNEXPECTED");
      expect(run.stdout).toContain("\tOK");
      // Character/guild are SKIPped without their env vars; account ran (token set).
      expect(run.stdout).toContain("SKIP");
      expect(requests.some((r) => r === "POST /token")).toBe(true);
      expect(requests.some((r) => r.includes("/data/wow/ruleset/101/auctions/"))).toBe(true);
      expect(requests.some((r) => r.includes("/profile/user/wow/collections/mounts"))).toBe(true);
      expect(requests.some((r) => r.includes("/data/wow/search/item"))).toBe(true);
    } finally {
      server.stop(true);
    }
  }, 60_000);

  test("hinted 404s are DOC-404 and still exit 0", async () => {
    const { server, port } = startStub("notfound");
    try {
      const run = await runLive(stubEnv(port));
      expect(run.code, run.stderr).toBe(0);
      expect(run.stdout).toContain("DOC-404");
      expect(run.stdout).not.toMatch(/\tUNEXPECTED\n/);
      expect(run.stdout).toContain("0 UNEXPECTED");
    } finally {
      server.stop(true);
    }
  }, 60_000);

  test("a 500 on the first probe is UNEXPECTED and exits 1", async () => {
    const { server, port } = startStub("error-first");
    try {
      const run = await runLive(stubEnv(port));
      expect(run.code).toBe(1);
      expect(run.stdout).toMatch(/\tUNEXPECTED\n/);
      expect(run.stdout).toMatch(/[1-9]\d* UNEXPECTED/);
    } finally {
      server.stop(true);
    }
  }, 60_000);

  test("without credentials it refuses with exit 2 and zero requests", async () => {
    const { server, requests, port } = startStub("ok");
    try {
      const run = await runLive({
        BLIZZARD_BASE_URL: `http://127.0.0.1:${port}`,
        BLIZZARD_OAUTH_URL: `http://127.0.0.1:${port}/token`,
      });
      expect(run.code).toBe(2);
      expect(run.stderr).toContain("BLIZZARD_CLIENT_ID");
      expect(run.stderr).toContain("BLIZZARD_CLIENT_SECRET");
      expect(requests).toHaveLength(0);
    } finally {
      server.stop(true);
    }
  }, 60_000);
});
