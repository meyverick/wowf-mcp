// Argument validation rules (catalog-driven cross-field checks in
// schemas.ts, adapted by params.ts): every failure is a WowfError
// `validation` whose message names the offending parameter.

import { describe, expect, test } from "bun:test";

import {
  argsKindOf,
  CATALOG,
  primaryResource,
  type ResourceEntry,
  TOOL_NAMES,
  type ToolName,
  toolEntry,
} from "../src/catalog.ts";
import { WowfError } from "../src/errors.ts";
import { hasSearchParams, type ParsedToolArgs, parseToolArgs } from "../src/params.ts";

function expectOk(tool: ToolName, args: unknown): ParsedToolArgs {
  return parseToolArgs(tool, args);
}

function expectValidation(tool: ToolName, args: unknown, ...substrings: string[]): WowfError {
  let caught: unknown = null;
  try {
    parseToolArgs(tool, args);
  } catch (error) {
    caught = error;
  }
  expect(caught, `expected validation failure for ${tool} ${JSON.stringify(args)}`).toBeInstanceOf(
    WowfError,
  );
  const failure = caught as WowfError;
  expect(failure.code).toBe("validation");
  for (const substring of substrings) {
    expect(failure.message, `message should mention ${substring}`).toContain(substring);
  }
  return failure;
}

/** Minimal valid arguments for one catalog resource, by its identity kind. */
function minimalArgs(entry: ResourceEntry): Record<string, unknown> {
  if (entry.detailPath === undefined) return { resource: entry.resource };
  if (entry.identity === "string-id") return { resource: entry.resource, id: "test-id-1" };
  if (entry.identity === "id+sub_id") return { resource: entry.resource, id: 101, sub_id: 202 };
  return { resource: entry.resource, id: 101 };
}

describe("defaults and catalog coverage", () => {
  test("omitting resource selects the primary resource of every generic tool", () => {
    for (const tool of TOOL_NAMES) {
      const entry = CATALOG.find((candidate) => candidate.tool === tool);
      if (entry === undefined || argsKindOf(entry) !== "generic") continue;
      const parsed = expectOk(tool, {});
      expect(parsed.resource, tool).toBe(primaryResource(toolEntry(tool)).resource);
      expect(parsed.region).toBeUndefined();
      expect(parsed.locale).toBeUndefined();
    }
  });

  test("minimal valid arguments parse for every generic catalog resource", () => {
    for (const tool of CATALOG.filter((entry) => argsKindOf(entry) === "generic")) {
      for (const entry of tool.resources) {
        const parsed = expectOk(tool.tool, minimalArgs(entry));
        expect(parsed.resource, `${tool.tool}:${entry.resource}`).toBe(entry.resource);
      }
    }
  });

  test("hasSearchParams reflects the search fields", () => {
    expect(hasSearchParams({ resource: "item" })).toBe(false);
    expect(hasSearchParams(expectOk("wowf_items", { name: "Sword" }))).toBe(true);
    expect(hasSearchParams(expectOk("wowf_items", { page: 2 }))).toBe(true);
    expect(hasSearchParams(expectOk("wowf_items", { id: 1 }))).toBe(false);
  });
});

describe("numeric boundaries", () => {
  test("id must be an integer >= 1", () => {
    expect(expectOk("wowf_items", { id: 1 }).id).toBe(1);
    expectValidation("wowf_items", { id: 0 }, "id");
    expectValidation("wowf_items", { id: 1.5 }, "id");
    expectValidation("wowf_items", { id: -3 }, "id");
  });

  test("sub_id must be an integer >= 1", () => {
    expect(
      expectOk("wowf_professions", { resource: "skill_tier", id: 164, sub_id: 1 }).sub_id,
    ).toBe(1);
    expectValidation("wowf_professions", { resource: "skill_tier", id: 164, sub_id: 0 }, "sub_id");
  });

  test("page >= 1 and page_size within 1..1000", () => {
    expectOk("wowf_spells", { name: "Fireball", page: 1, page_size: 1 });
    expectOk("wowf_spells", { name: "Fireball", page_size: 1000 });
    expectValidation("wowf_spells", { name: "Fireball", page: 0 }, "page");
    expectValidation("wowf_spells", { name: "Fireball", page_size: 0 }, "page_size");
    expectValidation("wowf_spells", { name: "Fireball", page_size: 1001 }, "page_size");
    expectValidation("wowf_spells", { name: "Fireball", page: 1.5 }, "page");
  });
});

describe("identity rules", () => {
  test("resources without an index or search require their identity", () => {
    expectValidation("wowf_professions", { resource: "recipe" }, "`id` is required");
    expectValidation("wowf_items", { resource: "media" }, "`id` is required");
    expectValidation("wowf_talents", { resource: "tree_nodes" }, "`id` is required");
    expectValidation("wowf_items", { resource: "subclass" }, "`id`");
  });

  test("two-identifier resources require both halves together", () => {
    expectValidation(
      "wowf_professions",
      { resource: "skill_tier", id: 164 },
      "sub_id",
      "required together",
    );
    expectValidation(
      "wowf_professions",
      { resource: "skill_tier", sub_id: 2 },
      "`id` is required together",
    );
    expectOk("wowf_professions", { resource: "skill_tier", id: 164, sub_id: 2 });
    expectValidation("wowf_items", { resource: "subclass", id: 2 }, "sub_id");
  });

  test("talent tree: either both identifiers (detail) or neither (index)", () => {
    expectOk("wowf_talents", { resource: "tree" });
    expectOk("wowf_talents", { resource: "tree", id: 10, sub_id: 3 });
    expectValidation("wowf_talents", { resource: "tree", id: 10 }, "sub_id");
    expectValidation("wowf_talents", { resource: "tree", sub_id: 3 }, "`id` is required together");
  });

  test("index and search modes need no identity", () => {
    expectOk("wowf_professions", {});
    expectOk("wowf_items", {});
    expectOk("wowf_appearances", {});
    expectOk("wowf_collectibles", { resource: "mount" });
    expectOk("wowf_media", { resource: "guild_crest" });
    expectOk("wowf_media", { resource: "search" });
  });

  test("id is forbidden on index-only and search-only resources", () => {
    expectValidation(
      "wowf_media",
      { resource: "guild_crest", id: 1 },
      "`id`",
      "no detail endpoint",
    );
    expectValidation("wowf_media", { resource: "search", id: 1 }, "`id`", "no detail endpoint");
  });

  test("sub_id is forbidden where the endpoint has one identifier", () => {
    expectValidation("wowf_items", { id: 1, sub_id: 2 }, "sub_id");
    expectValidation("wowf_collectibles", { resource: "mount", id: 1, sub_id: 2 }, "sub_id");
    expectValidation("wowf_quests", { sub_id: 2 }, "sub_id");
  });

  test("string-id resources require a string id; numeric resources a number", () => {
    expectOk("wowf_reputations", { resource: "faction", id: "23560" });
    expectOk("wowf_reputations", { resource: "tiers", id: "1" });
    expectOk("wowf_appearances", { resource: "slot", id: "HEAD" });
    expectValidation("wowf_reputations", { resource: "faction", id: 23560 }, "id", "string");
    expectValidation("wowf_appearances", { resource: "slot", id: 5 }, "id", "string");
    expectValidation("wowf_items", { id: "19019" }, "id", "number");
  });
});

describe("search rules", () => {
  test("id and search parameters are mutually exclusive, naming both", () => {
    expectValidation("wowf_items", { id: 1, name: "Sword" }, "id", "name", "mutually exclusive");
    expectValidation("wowf_items", { id: 1, fields: { a: "b" } }, "fields");
    expectValidation("wowf_items", { id: 1, order_by: "name.en_US" }, "order_by");
    expectValidation("wowf_items", { id: 1, page: 2 }, "page");
    expectValidation("wowf_items", { id: 1, page_size: 10 }, "page_size");
    expectValidation(
      "wowf_professions",
      { resource: "skill_tier", id: 164, sub_id: 2, name: "x" },
      "mutually exclusive",
    );
  });

  test("search parameters on non-searchable resources name the parameter", () => {
    expectValidation("wowf_quests", { name: "x" }, "name", "search");
    expectValidation("wowf_professions", { page: 1 }, "page", "search");
    expectValidation("wowf_items", { resource: "class", name: "x" }, "name", "search");
    expectValidation("wowf_talents", { resource: "tree", name: "x" }, "name", "search");
  });

  test("search-capable resources accept the full search field set", () => {
    const parsed = expectOk("wowf_spells", {
      name: "Fireball",
      fields: { "powerType.id": 1 },
      order_by: "name.en_US",
      page: 2,
      page_size: 50,
    });
    expect(parsed.name).toBe("Fireball");
    expect(parsed.fields).toEqual({ "powerType.id": 1 });
    expect(parsed.order_by).toBe("name.en_US");
    expect(parsed.page).toBe(2);
    expect(parsed.page_size).toBe(50);

    expectOk("wowf_items", { name: "Sword" });
    expectOk("wowf_appearances", { name: "x" });
    expectOk("wowf_creatures", { name: "x" });
    expectOk("wowf_collectibles", { name: "Invincible" });
    expectOk("wowf_journal", { resource: "encounter", name: "x" });
    expectOk("wowf_media", { name: "x" });
  });
});

describe("region and locale", () => {
  test("cn is rejected with the China-specific client message", () => {
    for (const region of ["cn", "CN", " cn "]) {
      expectValidation("wowf_items", { id: 1, region }, "region", "China needs its own API client");
    }
  });

  test("unknown regions list the accepted ones; valid ones normalize", () => {
    expectValidation("wowf_items", { id: 1, region: "moon" }, "region", "us, eu, kr, tw");
    expect(expectOk("wowf_items", { id: 1, region: "US" }).region).toBe("us");
    expect(expectOk("wowf_items", { id: 1, region: " eu " }).region).toBe("eu");
  });

  test("unknown locales list the accepted ones; valid ones are kept trimmed", () => {
    expectValidation("wowf_items", { id: 1, locale: "xx_XX" }, "locale", "en_US", "zh_CN");
    expect(expectOk("wowf_items", { id: 1, locale: "fr_FR" }).locale).toBe("fr_FR");
    expect(expectOk("wowf_items", { id: 1, locale: " fr_FR " }).locale).toBe("fr_FR");
  });
});

describe("malformed input", () => {
  test("an unknown resource lists the supported selectors", () => {
    expectValidation("wowf_items", { resource: "nope" }, "resource", "item", "subclass");
  });

  test("non-object arguments are a validation error", () => {
    expectValidation("wowf_items", "nope", "arguments");
    expectValidation("wowf_items", null, "arguments");
    expectValidation("wowf_items", [1, 2], "arguments");
  });

  test("a blank search name is rejected naming name", () => {
    expectValidation("wowf_items", { name: "   " }, "name");
  });
});
