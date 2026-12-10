// Tool layer over the SDK in-memory transport: request-shape table for
// every catalog resource, search mapping, validation failures as
// WowfError results with no upstream call, annotations, the 14-tool
// list, and a seeded passthrough property. The upstream is a structural
// fake capturing RequestSpecs; no network anywhere.

import { describe, expect, test } from "bun:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import {
  CATALOG,
  entryPaths,
  type ResourceEntry,
  TOOL_NAMES,
  type ToolName,
} from "../src/catalog.ts";
import type { Config } from "../src/config.ts";
import { WowfError } from "../src/errors.ts";
import { createServer, READ_ONLY_ANNOTATIONS } from "../src/server.ts";
import type { RequestSpec } from "../src/upstream.ts";

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    clientId: "test-client-id",
    clientSecret: "test-secret-value",
    userToken: "user-tok-xyz",
    region: "eu",
    locale: "en_GB",
    localeExplicit: false,
    ...overrides,
  };
}

class FakeUpstream {
  readonly specs: RequestSpec[] = [];
  body: unknown = { ok: true };
  failure: unknown = undefined;

  async request(spec: RequestSpec): Promise<unknown> {
    this.specs.push(spec);
    if (this.failure !== undefined) throw this.failure;
    return this.body;
  }
}

async function withClient<T>(
  fake: FakeUpstream,
  config: Config,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const server = createServer(config, { upstream: fake });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test-client", version: "1" });
  await client.connect(clientTransport);
  try {
    return await fn(client);
  } finally {
    await client.close();
    await server.close();
  }
}

interface CallOutcome {
  isError: boolean;
  text: string;
}

async function callTool(
  client: Client,
  name: ToolName,
  args: Record<string, unknown>,
): Promise<CallOutcome> {
  const raw = (await client.callTool({ name, arguments: args })) as unknown as {
    content: Array<{ type: string; text?: string }>;
    isError?: boolean;
  };
  const first = raw.content[0];
  return {
    isError: raw.isError ?? false,
    text: first !== undefined && first.type === "text" ? (first.text ?? "") : "",
  };
}

function expectErrorCode(text: string, code: string): Record<string, unknown> {
  const payload = JSON.parse(text) as { error: Record<string, unknown> };
  expect(payload.error.code).toBe(code);
  return payload.error;
}

/** Minimal valid detail/index/search arguments for one catalog resource. */
function minimalArgs(entry: ResourceEntry): Record<string, unknown> {
  if (entry.detailPath === undefined) return { resource: entry.resource };
  if (entry.identity === "string-id") return { resource: entry.resource, id: "test-id-1" };
  if (entry.identity === "id+sub_id") return { resource: entry.resource, id: 101, sub_id: 202 };
  return { resource: entry.resource, id: 101 };
}

function expectedTemplate(entry: ResourceEntry): string {
  // Detail when an identity is given, else search, else index — the mode
  // minimalArgs selects; guild_crest (index-only) and the media search
  // resource fall through their single template.
  if (entry.detailPath !== undefined) return entry.detailPath;
  if (entry.searchPath !== undefined) return entry.searchPath;
  return entry.indexPath ?? "";
}

function expectedPath(entry: ResourceEntry): string {
  const args = minimalArgs(entry);
  return expectedTemplate(entry).replace(/\{(id|sub_id)\}/g, (_m, name: string) =>
    encodeURIComponent(String(args[name])),
  );
}

describe("tools/list", () => {
  test("lists exactly the 14 catalog tools with read-only annotations", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const listed = await client.listTools();
      expect(listed.tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
      expect(listed.tools).toHaveLength(14);
      for (const tool of listed.tools) {
        expect(tool.annotations, tool.name).toEqual({ ...READ_ONLY_ANNOTATIONS });
        expect(tool.description, tool.name).toBeTruthy();
      }
    });
  });
});

describe("request-shape table (every catalog resource)", () => {
  test("each resource maps to its catalog path, namespace, app auth and hint key", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      for (const tool of CATALOG) {
        for (const entry of tool.resources) {
          fake.specs.length = 0;
          const outcome = await callTool(client, tool.tool, minimalArgs(entry));
          const label = `${tool.tool}:${entry.resource}`;
          expect(outcome.isError, label).toBe(false);
          expect(fake.specs, label).toHaveLength(1);
          const spec = fake.specs[0];
          expect(spec?.path, label).toBe(expectedPath(entry));
          expect(entryPaths(entry), label).toContain(expectedTemplate(entry));
          expect(spec?.namespace, label).toBe(entry.namespace);
          expect(spec?.auth, label).toBe("app");
          expect(spec?.hintKey, label).toBe(`${tool.tool}:${entry.resource}`);
          expect(spec?.query, label).toEqual({});
          expect(spec?.region, label).toBeUndefined();
          expect(spec?.locale, label).toBeUndefined();
        }
      }
    });
  });

  test("explicit literal rows pin mode selection and encoding", async () => {
    const fake = new FakeUpstream();
    const rows: Array<{ tool: ToolName; args: Record<string, unknown>; path: string }> = [
      { tool: "wowf_items", args: { id: 19019 }, path: "/data/wow/item/19019" },
      {
        tool: "wowf_items",
        args: { resource: "subclass", id: 2, sub_id: 3 },
        path: "/data/wow/item-class/2/item-subclass/3",
      },
      { tool: "wowf_items", args: { resource: "class" }, path: "/data/wow/item-class/index" },
      {
        tool: "wowf_professions",
        args: { resource: "skill_tier", id: 164, sub_id: 2 },
        path: "/data/wow/profession/164/skill-tier/2",
      },
      {
        tool: "wowf_talents",
        args: { resource: "tree", id: 10, sub_id: 3 },
        path: "/data/wow/talent-tree/10/playable-specialization/3",
      },
      {
        tool: "wowf_talents",
        args: { resource: "tree_nodes", id: 10 },
        path: "/data/wow/talent-tree/10",
      },
      { tool: "wowf_talents", args: { resource: "tree" }, path: "/data/wow/talent-tree/index" },
      {
        tool: "wowf_reputations",
        args: { resource: "faction", id: "23560" },
        path: "/data/wow/reputation-faction/23560",
      },
      {
        tool: "wowf_appearances",
        args: { resource: "slot", id: "HEAD" },
        path: "/data/wow/item-appearance/slot/HEAD",
      },
      {
        tool: "wowf_appearances",
        args: { resource: "slot", id: "a/b c" },
        path: "/data/wow/item-appearance/slot/a%2Fb%20c",
      },
      { tool: "wowf_collectibles", args: { resource: "mount" }, path: "/data/wow/mount/index" },
      {
        tool: "wowf_media",
        args: { resource: "guild_crest" },
        path: "/data/wow/guild-crest/index",
      },
      { tool: "wowf_rulesets", args: {}, path: "/data/wow/ruleset/index" },
      { tool: "wowf_rulesets", args: { resource: "region" }, path: "/data/wow/region/index" },
      { tool: "wowf_rulesets", args: { id: 2 }, path: "/data/wow/ruleset/2" },
    ];
    await withClient(fake, makeConfig(), async (client) => {
      for (const row of rows) {
        fake.specs.length = 0;
        const outcome = await callTool(client, row.tool, row.args);
        const label = `${row.tool} ${JSON.stringify(row.args)}`;
        expect(outcome.isError, label).toBe(false);
        expect(fake.specs[0]?.path, label).toBe(row.path);
      }
    });
  });

  test("ruleset resources use the dynamic namespace", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      await callTool(client, "wowf_rulesets", { id: 2 });
      expect(fake.specs[0]?.namespace).toBe("dynamic");
    });
  });

  test("region and locale overrides pass through to the spec", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      await callTool(client, "wowf_items", { id: 1, region: "us", locale: "fr_FR" });
      expect(fake.specs[0]?.region).toBe("us");
      expect(fake.specs[0]?.locale).toBe("fr_FR");
    });
  });
});

describe("search mapping", () => {
  test("name maps to name.<effectiveLocale>; pagination and order_by rename", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      await callTool(client, "wowf_spells", { name: "Fireball" });
      expect(fake.specs[0]?.path).toBe("/data/wow/search/spell");
      expect(fake.specs[0]?.query).toEqual({ "name.en_GB": "Fireball" });

      fake.specs.length = 0;
      await callTool(client, "wowf_items", { name: "Sword", page: 2, page_size: 50 });
      expect(fake.specs[0]?.path).toBe("/data/wow/search/item");
      expect(fake.specs[0]?.query).toEqual({
        "name.en_GB": "Sword",
        _page: 2,
        _pageSize: 50,
      });
    });
  });

  test("fields merge under the name filter; per-call locale drives the filter", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      await callTool(client, "wowf_creatures", {
        name: "Wolf",
        fields: { "type.id": 1 },
        order_by: "name.en_US",
        locale: "en_US",
      });
      expect(fake.specs[0]?.path).toBe("/data/wow/search/creature");
      expect(fake.specs[0]?.query).toEqual({
        "type.id": 1,
        "name.en_US": "Wolf",
        orderby: "name.en_US",
      });
    });
  });

  test("an explicitly configured locale drives name filters across regions", async () => {
    const fake = new FakeUpstream();
    const config = makeConfig({ locale: "de_DE", localeExplicit: true });
    await withClient(fake, config, async (client) => {
      await callTool(client, "wowf_items", { name: "Schwert", region: "kr" });
      expect(fake.specs[0]?.region).toBe("kr");
      expect(fake.specs[0]?.query).toEqual({ "name.de_DE": "Schwert" });
    });
  });

  test("mount, encounter and media searches route to their search kinds", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const rows: Array<[ToolName, Record<string, unknown>, string]> = [
        ["wowf_collectibles", { name: "Invincible" }, "/data/wow/search/mount"],
        [
          "wowf_journal",
          { resource: "encounter", name: "Boss" },
          "/data/wow/search/journal-encounter",
        ],
        ["wowf_media", { name: "crest" }, "/data/wow/search/media"],
        ["wowf_media", {}, "/data/wow/search/media"],
        ["wowf_appearances", { name: "x" }, "/data/wow/search/item-appearance"],
      ];
      for (const [tool, args, path] of rows) {
        fake.specs.length = 0;
        const outcome = await callTool(client, tool, args);
        expect(outcome.isError, tool).toBe(false);
        expect(fake.specs[0]?.path, tool).toBe(path);
      }
    });
  });
});

describe("validation failures are results, not protocol errors, and never reach upstream", () => {
  test("cross-field, cn, locale, type and bound failures", async () => {
    const fake = new FakeUpstream();
    const cases: Array<{ tool: ToolName; args: Record<string, unknown>; substrings: string[] }> = [
      { tool: "wowf_professions", args: { resource: "recipe" }, substrings: ["id"] },
      { tool: "wowf_items", args: { id: 1, name: "Sword" }, substrings: ["mutually exclusive"] },
      { tool: "wowf_quests", args: { name: "x" }, substrings: ["name", "search"] },
      {
        tool: "wowf_items",
        args: { id: 1, region: "cn" },
        substrings: ["China needs its own API client"],
      },
      { tool: "wowf_items", args: { id: 1, locale: "xx_XX" }, substrings: ["locale", "en_US"] },
      { tool: "wowf_items", args: { id: "19019" }, substrings: ["id", "number"] },
      { tool: "wowf_spells", args: { name: "x", page_size: 1001 }, substrings: ["page_size"] },
      { tool: "wowf_media", args: { resource: "guild_crest", id: 1 }, substrings: ["id"] },
    ];
    await withClient(fake, makeConfig(), async (client) => {
      for (const testCase of cases) {
        const label = `${testCase.tool} ${JSON.stringify(testCase.args)}`;
        const outcome = await callTool(client, testCase.tool, testCase.args);
        expect(outcome.isError, label).toBe(true);
        const error = expectErrorCode(outcome.text, "validation");
        for (const substring of testCase.substrings) {
          expect(String(error.message), label).toContain(substring);
        }
        expect(fake.specs, label).toHaveLength(0);
      }
    });
  });
});

describe("result wrapping", () => {
  test("a WowfError from upstream becomes its structured error result", async () => {
    const fake = new FakeUpstream();
    fake.failure = new WowfError("not_found", "gone", { status: 404, hint: "try later" });
    await withClient(fake, makeConfig(), async (client) => {
      const outcome = await callTool(client, "wowf_items", { id: 1 });
      expect(outcome.isError).toBe(true);
      const error = expectErrorCode(outcome.text, "not_found");
      expect(error).toMatchObject({ status: 404, hint: "try later" });
    });
  });

  test("an unexpected upstream throw is sanitized to generic upstream", async () => {
    const fake = new FakeUpstream();
    fake.failure = new Error("boom test-secret-value");
    await withClient(fake, makeConfig(), async (client) => {
      const outcome = await callTool(client, "wowf_items", { id: 1 });
      expect(outcome.isError).toBe(true);
      const error = expectErrorCode(outcome.text, "upstream");
      expect(String(error.message)).not.toContain("boom");
      expect(String(error.message)).not.toContain("test-secret-value");
    });
  });
});

// --- Seeded passthrough property ---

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
  if (kind === 0) return `s${Math.floor(rand() * 1000)}é`;
  if (kind === 1) return Math.floor(rand() * 100_000) - 50_000;
  if (kind === 2) return rand() < 0.5;
  if (kind === 3)
    return Array.from({ length: Math.floor(rand() * 4) }, () => randomJson(rand, depth + 1));
  const object: Record<string, unknown> = {};
  for (let i = 0; i < Math.floor(rand() * 4); i++) {
    object[`k${i}`] = randomJson(rand, depth + 1);
  }
  return object;
}

describe("properties", () => {
  test("random JSON bodies are returned verbatim as the tool text", async () => {
    const fake = new FakeUpstream();
    const rand = mulberry32(99);
    await withClient(fake, makeConfig(), async (client) => {
      for (let i = 0; i < 25; i++) {
        const body = randomJson(rand);
        fake.body = body;
        const outcome = await callTool(client, "wowf_items", { id: 1 });
        expect(outcome.isError, `body #${i}`).toBe(false);
        expect(outcome.text, `body #${i}`).toBe(JSON.stringify(body));
        expect(JSON.parse(outcome.text), `body #${i}`).toEqual(body);
      }
    });
  });
});
