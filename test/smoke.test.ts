// stdout belongs to the protocol. A stray `console.log` corrupts the
// handshake silently, so this test spawns the real entrypoint and
// inspects both streams, with credentials scrubbed from the environment.

import { describe, expect, test } from "bun:test";

import { TOOL_NAMES } from "../src/catalog.ts";
import { VERSION } from "../src/version.ts";
import { openSession, scrubbedEnv } from "./harness.ts";

const ROOT = `${import.meta.dir}/..`;

function spawn(args: string[], overlay: Record<string, string | undefined> = {}) {
  return Bun.spawnSync(["bun", "src/main.ts", ...args], {
    cwd: ROOT,
    env: scrubbedEnv(overlay),
  });
}

interface InitializeReply {
  result: { serverInfo: { name: string; version: string } };
}

interface ToolsListReply {
  result: { tools: Array<{ name: string }> };
}

describe("stdio smoke", () => {
  test("initialize reports serverInfo.name wowf and stdout carries only JSON-RPC frames", async () => {
    const session = openSession([], {
      BLIZZARD_CLIENT_ID: "test-client-id",
      BLIZZARD_CLIENT_SECRET: "test-secret-value",
    });
    try {
      const init = (await session.initialize()) as unknown as InitializeReply;
      expect(init.result.serverInfo.name).toBe("wowf");
      expect(init.result.serverInfo.version).toBe(VERSION);

      const list = (await session.request("tools/list", {})) as unknown as ToolsListReply;
      expect(list.result.tools.map((tool) => tool.name).sort()).toEqual([...TOOL_NAMES].sort());

      const lines = session
        .stdout()
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      expect(lines.length).toBeGreaterThanOrEqual(2);
      for (const line of lines) {
        const frame = JSON.parse(line) as { jsonrpc?: string };
        expect(frame.jsonrpc, `non-protocol line on stdout: ${line}`).toBe("2.0");
      }
      expect(session.stdout()).not.toContain("test-secret-value");
      expect(session.stderr()).not.toContain("test-secret-value");
      expect(session.stderr()).not.toContain("test-client-id");
    } finally {
      session.stop();
    }
  }, 30_000);

  test("--help exits 0 without credentials and lists the variables", () => {
    const help = spawn(["--help"]);
    expect(help.exitCode).toBe(0);
    const stdout = help.stdout.toString();
    expect(stdout).toContain("BLIZZARD_CLIENT_ID");
    expect(stdout).toContain("BLIZZARD_CLIENT_SECRET");
    expect(stdout).toContain("bunx");
    expect(stdout).toContain("wowf-mcp");
  }, 30_000);

  test("--version exits 0 without credentials", () => {
    const version = spawn(["--version"]);
    expect(version.exitCode).toBe(0);
    expect(version.stdout.toString()).toBe(`wowf ${VERSION}\n`);
  }, 30_000);

  test("no credentials exits 1 naming the variables, stdout stays empty", () => {
    const run = spawn([]);
    expect(run.exitCode).toBe(1);
    const stderr = run.stderr.toString();
    expect(stderr).toContain("BLIZZARD_CLIENT_ID");
    expect(stderr).toContain("BLIZZARD_CLIENT_SECRET");
    expect(stderr).toContain("--client-id");
    expect(stderr).toContain("--client-secret");
    expect(run.stdout.toString()).toBe("");
  }, 30_000);

  test("a lone client ID never appears in the missing-secret failure", () => {
    const run = spawn(["--client-id", "test-client-id"]);
    expect(run.exitCode).toBe(1);
    const stderr = run.stderr.toString();
    expect(stderr).toContain("BLIZZARD_CLIENT_SECRET");
    expect(stderr).not.toContain("test-client-id");
    expect(run.stdout.toString()).not.toContain("test-client-id");
  }, 30_000);

  test("a lone client secret never appears in the missing-ID failure", () => {
    const run = spawn(["--client-secret", "test-secret-value"]);
    expect(run.exitCode).toBe(1);
    const stderr = run.stderr.toString();
    expect(stderr).toContain("BLIZZARD_CLIENT_ID");
    expect(stderr).not.toContain("test-secret-value");
    expect(run.stdout.toString()).not.toContain("test-secret-value");
  }, 30_000);

  test("the cn region is rejected at startup without printing the secret", () => {
    const run = spawn([], {
      BLIZZARD_CLIENT_ID: "test-client-id",
      BLIZZARD_CLIENT_SECRET: "test-secret-value",
      BLIZZARD_REGION: "cn",
    });
    expect(run.exitCode).toBe(1);
    const stderr = run.stderr.toString();
    expect(stderr).toContain("China needs its own API client");
    expect(stderr).not.toContain("test-secret-value");
    expect(stderr).not.toContain("test-client-id");
    expect(run.stdout.toString()).toBe("");
  }, 30_000);
});
