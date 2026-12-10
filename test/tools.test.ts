// Tool layer over the SDK in-memory transport: request-shape table for
// every catalog resource, search mapping, validation failures as
// WowfError results with no upstream call, annotations, the 14-tool
// list, and a seeded passthrough property. The upstream is a structural
// fake capturing RequestSpecs; no network anywhere.

import { describe, expect, test } from "bun:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import {
  argsKindOf,
  CATALOG,
  entryPaths,
  type ResourceEntry,
  TOOL_NAMES,
  type ToolName,
} from "../src/catalog.ts";
import type { Config } from "../src/config.ts";
import { WowfError } from "../src/errors.ts";
import { hintFor } from "../src/hints.ts";
import { createServer, READ_ONLY_ANNOTATIONS } from "../src/server.ts";
import { type RequestSpec, Upstream } from "../src/upstream.ts";
import { VERSION } from "../src/version.ts";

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
  readonly urlCalls: Array<{ href: string; options?: { region?: string; locale?: string } }> = [];
  body: unknown = { ok: true };
  failure: unknown = undefined;

  async request(spec: RequestSpec): Promise<unknown> {
    this.specs.push(spec);
    if (this.failure !== undefined) throw this.failure;
    return this.body;
  }

  async requestUrl(href: string, options?: { region?: string; locale?: string }): Promise<unknown> {
    this.urlCalls.push({ href, options });
    if (this.failure !== undefined) throw this.failure;
    return this.body;
  }
}

async function withClient<T>(
  fake: Pick<Upstream, "request" | "requestUrl">,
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
  test("lists exactly the 20 spec tools with read-only annotations", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const listed = await client.listTools();
      expect(listed.tools.map((t) => t.name).sort()).toEqual(
        [
          "wowf_account",
          "wowf_achievements",
          "wowf_appearances",
          "wowf_auctions",
          "wowf_character",
          "wowf_classes",
          "wowf_collectibles",
          "wowf_creatures",
          "wowf_follow",
          "wowf_guild",
          "wowf_items",
          "wowf_journal",
          "wowf_media",
          "wowf_professions",
          "wowf_quests",
          "wowf_reputations",
          "wowf_rulesets",
          "wowf_spells",
          "wowf_status",
          "wowf_talents",
        ].sort(),
      );
      expect(listed.tools).toHaveLength(20);
      expect(new Set(listed.tools.map((t) => t.name))).toEqual(new Set(TOOL_NAMES));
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
      for (const tool of CATALOG.filter((entry) => argsKindOf(entry) === "generic")) {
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

// --- Wave 5 tools: auctions, character, guild, account, follow, status ---

describe("wowf_auctions", () => {
  test("every resource maps to its ruleset path (trailing slash on houses), dynamic namespace", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const rows: Array<[Record<string, unknown>, string]> = [
        [{ ruleset_id: 2 }, "/data/wow/ruleset/2/auctions/"],
        [{ resource: "houses", ruleset_id: 2 }, "/data/wow/ruleset/2/auctions/"],
        [{ resource: "auctions", ruleset_id: 2, house_id: 6 }, "/data/wow/ruleset/2/auctions/6"],
        [
          { resource: "commodities", ruleset_id: 2, house_id: 6 },
          "/data/wow/ruleset/2/auctions/6/commodities",
        ],
      ];
      for (const [args, path] of rows) {
        fake.specs.length = 0;
        const outcome = await callTool(client, "wowf_auctions", args);
        expect(outcome.isError, JSON.stringify(args)).toBe(false);
        expect(fake.specs[0]?.path).toBe(path);
        expect(fake.specs[0]?.namespace).toBe("dynamic");
        expect(fake.specs[0]?.auth).toBe("app");
      }
    });
  });

  test("commodities without house_id and missing ruleset_id are validation errors naming the param", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const commodities = await callTool(client, "wowf_auctions", {
        resource: "commodities",
        ruleset_id: 2,
      });
      expect(commodities.isError).toBe(true);
      expect(String(expectErrorCode(commodities.text, "validation").message)).toContain("house_id");

      const missingRuleset = await callTool(client, "wowf_auctions", {});
      expect(missingRuleset.isError).toBe(true);
      expect(String(expectErrorCode(missingRuleset.text, "validation").message)).toContain(
        "ruleset_id",
      );
      expect(fake.specs).toHaveLength(0);
    });
  });
});

describe("wowf_character", () => {
  test("every section maps to its suffix under the realmless slug", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const sections = CATALOG.find((t) => t.tool === "wowf_character")?.resources ?? [];
      expect(sections).toHaveLength(26);
      for (const entry of sections) {
        fake.specs.length = 0;
        const outcome = await callTool(client, "wowf_character", {
          name: "Anduin",
          surname: "Wrynn",
          section: entry.resource,
        });
        expect(outcome.isError, entry.resource).toBe(false);
        expect(fake.specs[0]?.path, entry.resource).toBe(
          (entry.detailPath ?? "").replace("{slug}", "anduin-wrynn"),
        );
        expect(fake.specs[0]?.namespace).toBe("profile");
        expect(fake.specs[0]?.auth).toBe("app");
        expect(fake.specs[0]?.hintKey).toBe(`wowf_character:${entry.resource}`);
      }
      // Default section is profile.
      fake.specs.length = 0;
      await callTool(client, "wowf_character", { name: "Anduin", surname: "Wrynn" });
      expect(fake.specs[0]?.path).toBe("/profile/wow/character/anduin-wrynn");
    });
  });

  test("accented names are percent-encoded; missing surname/name are validation errors", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      await callTool(client, "wowf_character", {
        name: "Pröudmoore",
        surname: "Test",
        section: "equipment",
      });
      expect(fake.specs[0]?.path).toBe("/profile/wow/character/pr%C3%B6udmoore-test/equipment");

      fake.specs.length = 0;
      const noSurname = await callTool(client, "wowf_character", { name: "Anduin" });
      expect(noSurname.isError).toBe(true);
      expect(String(expectErrorCode(noSurname.text, "validation").message)).toContain("surname");
      const noName = await callTool(client, "wowf_character", { surname: "Wrynn" });
      expect(String(expectErrorCode(noName.text, "validation").message)).toContain("name");
      expect(fake.specs).toHaveLength(0);
    });
  });

  test("no realm parameter exists on the character tool schema", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const listed = await client.listTools();
      const character = listed.tools.find((t) => t.name === "wowf_character");
      const properties = (
        character?.inputSchema as { properties?: Record<string, unknown> } | undefined
      )?.properties;
      expect(properties).toBeDefined();
      expect(Object.keys(properties ?? {})).not.toContain("realm");
      expect(Object.keys(properties ?? {})).toContain("surname");
    });
  });

  test("404 hints for character sections flow through the tool layer", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const cases: Array<[string, string]> = [
        ["profile", "level 10"],
        ["hunter_pets", "hunter"],
        ["media", "lag"],
      ];
      for (const [section, substring] of cases) {
        fake.failure = new WowfError("not_found", "gone", {
          status: 404,
          hint: hintFor(`wowf_character:${section}`, 404),
        });
        const outcome = await callTool(client, "wowf_character", {
          name: "Anduin",
          surname: "Wrynn",
          section,
        });
        expect(outcome.isError, section).toBe(true);
        const error = expectErrorCode(outcome.text, "not_found");
        expect(String(error.hint), section).toContain(substring);
      }
    });
  });
});

describe("wowf_guild", () => {
  test("sections map under the normalized slug (trim, lowercase, spaces to hyphens)", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const rows: Array<[Record<string, unknown>, string]> = [
        [{ slug: "  Unbound Legion " }, "/data/wow/guild/unbound-legion"],
        [{ slug: "Unbound Legion", section: "roster" }, "/data/wow/guild/unbound-legion/roster"],
        [
          { slug: "Unbound Legion", section: "activity" },
          "/data/wow/guild/unbound-legion/activity",
        ],
        [
          { slug: "Unbound Legion", section: "achievements" },
          "/data/wow/guild/unbound-legion/achievements",
        ],
      ];
      for (const [args, path] of rows) {
        fake.specs.length = 0;
        const outcome = await callTool(client, "wowf_guild", args);
        expect(outcome.isError, JSON.stringify(args)).toBe(false);
        expect(fake.specs[0]?.path).toBe(path);
        expect(fake.specs[0]?.namespace).toBe("profile");
        expect(fake.specs[0]?.hintKey).toMatch(/^wowf_guild:/);
      }
    });
  });
});

describe("wowf_account", () => {
  test("every section is user-auth profile namespace at its fixed path", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const sections = CATALOG.find((t) => t.tool === "wowf_account")?.resources ?? [];
      expect(sections).toHaveLength(7);
      for (const entry of sections) {
        fake.specs.length = 0;
        const outcome = await callTool(client, "wowf_account", { section: entry.resource });
        expect(outcome.isError, entry.resource).toBe(false);
        expect(fake.specs[0]?.path).toBe(entry.detailPath);
        expect(fake.specs[0]?.auth).toBe("user");
        expect(fake.specs[0]?.namespace).toBe("profile");
      }
      fake.specs.length = 0;
      await callTool(client, "wowf_account", {});
      expect(fake.specs[0]?.path).toBe("/profile/user/wow");
    });
  });
});

describe("wowf_follow (tool layer passes href and overrides through)", () => {
  test("href, region and locale reach requestUrl; body returned verbatim", async () => {
    const fake = new FakeUpstream();
    fake.body = { followed: true };
    await withClient(fake, makeConfig(), async (client) => {
      const href = "https://eu.api.blizzard.com/data/wow/item/19019?namespace=static-forever-eu";
      const outcome = await callTool(client, "wowf_follow", {
        href,
        region: "eu",
        locale: "fr_FR",
      });
      expect(outcome.isError).toBe(false);
      expect(outcome.text).toBe(JSON.stringify({ followed: true }));
      expect(fake.urlCalls).toEqual([{ href, options: { region: "eu", locale: "fr_FR" } }]);
      expect(fake.specs).toHaveLength(0);
    });
  });
});

describe("wowf_status", () => {
  test("returns the status payload with zero upstream calls and no secret values", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig(), async (client) => {
      const outcome = await callTool(client, "wowf_status", {});
      expect(outcome.isError).toBe(false);
      const payload = JSON.parse(outcome.text) as Record<string, unknown>;
      expect(payload).toEqual({
        server: "wowf",
        version: VERSION,
        region: "eu",
        locale: "en_GB",
        static_version: null,
        credentials_configured: true,
        user_token_configured: true,
        supported_regions: ["us", "eu", "kr", "tw"],
        unsupported_regions: ["cn"],
      });
      for (const secret of ["test-secret-value", "test-client-id", "user-tok-xyz"]) {
        expect(outcome.text).not.toContain(secret);
      }
      expect(fake.specs).toHaveLength(0);
      expect(fake.urlCalls).toHaveLength(0);
    });
  });

  test("without a user token it reports user_token_configured false", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig({ userToken: undefined }), async (client) => {
      const outcome = await callTool(client, "wowf_status", {});
      const payload = JSON.parse(outcome.text) as Record<string, unknown>;
      expect(payload.user_token_configured).toBe(false);
      expect(payload.credentials_configured).toBe(true);
    });
  });

  test("a pinned static version is reported", async () => {
    const fake = new FakeUpstream();
    await withClient(fake, makeConfig({ staticVersion: "1.60.1_70399" }), async (client) => {
      const outcome = await callTool(client, "wowf_status", {});
      const payload = JSON.parse(outcome.text) as Record<string, unknown>;
      expect(payload.static_version).toBe("1.60.1_70399");
    });
  });
});

describe("real upstream through the tool layer (account token, follow refusal)", () => {
  function countingFetch() {
    const calls: Array<{ url: string; headers: Headers }> = [];
    let dataCalls = 0;
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: new Headers(init?.headers) });
      if (url.includes("oauth")) {
        return Response.json({ access_token: "tok-app-123", expires_in: 3600 });
      }
      dataCalls += 1;
      return Response.json({ ok: true });
    }) as typeof fetch;
    return { calls, fetchImpl, dataCalls: () => dataCalls };
  }

  test("account call uses the user token as bearer and never fetches an app token", async () => {
    const config = makeConfig();
    const { calls, fetchImpl } = countingFetch();
    const upstream = new Upstream(config, {
      fetch: fetchImpl,
      sleep: async () => {},
      stderr: () => {},
    });
    await withClient(upstream, config, async (client) => {
      const outcome = await callTool(client, "wowf_account", { section: "mounts" });
      expect(outcome.isError).toBe(false);
    });
    const oauthCalls = calls.filter((c) => c.url.includes("oauth"));
    const dataCall = calls.find((c) => c.url.includes("/profile/user/wow/collections/mounts"));
    expect(oauthCalls).toHaveLength(0);
    expect(dataCall?.headers.get("Authorization")).toBe("Bearer user-tok-xyz");
  });

  test("account call without a user token fails user_token_missing with zero fetches", async () => {
    const config = makeConfig({ userToken: undefined });
    const { calls, fetchImpl } = countingFetch();
    const upstream = new Upstream(config, {
      fetch: fetchImpl,
      sleep: async () => {},
      stderr: () => {},
    });
    await withClient(upstream, config, async (client) => {
      const outcome = await callTool(client, "wowf_account", {});
      expect(outcome.isError).toBe(true);
      expectErrorCode(outcome.text, "user_token_missing");
    });
    expect(calls).toHaveLength(0);
  });

  test("follow refuses a foreign host through the tool layer with zero fetches", async () => {
    const config = makeConfig();
    const { calls, fetchImpl } = countingFetch();
    const upstream = new Upstream(config, {
      fetch: fetchImpl,
      sleep: async () => {},
      stderr: () => {},
    });
    await withClient(upstream, config, async (client) => {
      const outcome = await callTool(client, "wowf_follow", {
        href: "https://example.com/data/wow/item/1?namespace=static-forever-eu",
      });
      expect(outcome.isError).toBe(true);
      expectErrorCode(outcome.text, "validation");
    });
    expect(calls).toHaveLength(0);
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
