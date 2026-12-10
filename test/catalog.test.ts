// Catalog contract: the data table must cover exactly the reference
// templates pinned in the fixture (game data, rulesets/regions,
// auctions, guild, character, account) — every reference template in
// exactly one catalog entry, every catalog entry in the fixture. Also
// pins the spec's tool/selector lists, primaries, namespaces, search
// kinds and identity kinds. wowf_follow/wowf_status are local tools
// with no catalog endpoints.

import { describe, expect, test } from "bun:test";

import {
  argsKindOf,
  CATALOG,
  entryPaths,
  fillPath,
  isSearchable,
  primaryResource,
  TOOL_NAMES,
  type ToolName,
  toolEntry,
} from "../src/catalog.ts";
import { REFERENCE_PATHS } from "./fixtures/reference-paths.ts";

/** Spec selector lists (wowf-mcp-server: Complete Forever endpoint coverage). */
const EXPECTED_RESOURCES: Record<ToolName, string[]> = {
  wowf_items: ["item", "class", "subclass", "set", "media"],
  wowf_appearances: ["appearance", "set", "slot"],
  wowf_spells: ["spell", "media"],
  wowf_creatures: ["creature", "family", "family_media", "type", "display_media"],
  wowf_quests: ["quest", "area", "category", "type"],
  wowf_professions: ["profession", "skill_tier", "recipe", "profession_media", "recipe_media"],
  wowf_classes: [
    "class",
    "class_media",
    "race",
    "specialization",
    "specialization_media",
    "power_type",
  ],
  wowf_talents: ["talent", "tree", "tree_nodes"],
  wowf_collectibles: [
    "mount",
    "pet",
    "pet_ability",
    "pet_media",
    "pet_ability_media",
    "toy",
    "heirloom",
    "title",
  ],
  wowf_achievements: ["achievement", "category", "media"],
  wowf_reputations: ["faction", "tiers"],
  wowf_journal: ["expansion", "instance", "instance_media", "encounter"],
  wowf_media: ["search", "guild_crest", "crest_border", "crest_emblem"],
  wowf_rulesets: ["ruleset", "region"],
  wowf_auctions: ["houses", "auctions", "commodities"],
  wowf_character: [
    "profile",
    "status",
    "achievements",
    "achievement_statistics",
    "appearance",
    "collections",
    "mounts",
    "pets",
    "toys",
    "heirlooms",
    "transmogs",
    "encounters",
    "dungeons",
    "raids",
    "equipment",
    "hunter_pets",
    "media",
    "mythic_keystone",
    "professions",
    "pvp_summary",
    "quests",
    "completed_quests",
    "reputations",
    "specializations",
    "statistics",
    "titles",
  ],
  wowf_guild: ["profile", "roster", "activity", "achievements"],
  wowf_account: ["summary", "collections", "heirlooms", "mounts", "pets", "toys", "transmogs"],
  wowf_follow: [],
  wowf_status: [],
};

describe("catalog shape", () => {
  test("exactly the 20 spec tools; the 18 endpoint tools are catalogued", () => {
    expect([...TOOL_NAMES]).toEqual([
      "wowf_status",
      "wowf_follow",
      "wowf_items",
      "wowf_appearances",
      "wowf_spells",
      "wowf_creatures",
      "wowf_quests",
      "wowf_professions",
      "wowf_classes",
      "wowf_talents",
      "wowf_collectibles",
      "wowf_achievements",
      "wowf_reputations",
      "wowf_journal",
      "wowf_media",
      "wowf_rulesets",
      "wowf_auctions",
      "wowf_character",
      "wowf_guild",
      "wowf_account",
    ]);
    expect(CATALOG.map((entry) => entry.tool)).toEqual(
      [...TOOL_NAMES].filter((name) => name !== "wowf_status" && name !== "wowf_follow"),
    );
    expect(CATALOG).toHaveLength(18);
  });

  test("every catalogued tool's selector values match the spec lists exactly", () => {
    for (const tool of CATALOG) {
      expect(
        toolEntry(tool.tool).resources.map((r) => r.resource),
        tool.tool,
      ).toEqual(EXPECTED_RESOURCES[tool.tool]);
    }
  });

  test("the primary resource is the first-listed one per catalogued tool", () => {
    for (const tool of CATALOG) {
      expect(primaryResource(toolEntry(tool.tool)).resource).toBe(
        EXPECTED_RESOURCES[tool.tool][0] ?? "<missing>",
      );
    }
  });

  test("only wowf_rulesets and wowf_auctions use the dynamic namespace", () => {
    for (const tool of CATALOG) {
      for (const resource of tool.resources) {
        const expected =
          tool.tool === "wowf_rulesets" || tool.tool === "wowf_auctions"
            ? "dynamic"
            : tool.tool === "wowf_character" ||
                tool.tool === "wowf_guild" ||
                tool.tool === "wowf_account"
              ? "profile"
              : "static";
        expect(resource.namespace, `${tool.tool}:${resource.resource}`).toBe(expected);
      }
    }
  });

  test("identity kinds are coherent with the paths present", () => {
    for (const tool of CATALOG) {
      for (const entry of tool.resources) {
        const label = `${tool.tool}:${entry.resource}`;
        if (entry.identity === "id+sub_id") {
          expect(entry.detailPath, label).toContain("{sub_id}");
        }
        if (entry.detailPath?.includes("{sub_id}")) {
          expect(entry.identity, label).toBe("id+sub_id");
        }
        if (entry.identity === "string-id") {
          expect(entry.detailPath, label).toContain("{id}");
        }
        if (entry.identity === "none" && argsKindOf(tool) === "generic") {
          expect(entry.detailPath, label).toBeUndefined();
        }
        if (isSearchable(entry)) {
          expect(entry.searchKind, label).toBe(entry.searchPath?.replace("/data/wow/search/", ""));
        } else {
          expect(entry.searchKind, label).toBeUndefined();
        }
        // Every entry covers at least one endpoint.
        expect(entryPaths(entry).length, label).toBeGreaterThan(0);
        // Resource names are unique within a tool.
        const names = tool.resources.map((r) => r.resource);
        expect(new Set(names).size, tool.tool).toBe(names.length);
      }
    }
  });

  test("string-id resources are exactly slot, faction and tiers", () => {
    const stringIds: string[] = [];
    for (const tool of CATALOG) {
      for (const entry of tool.resources) {
        if (entry.identity === "string-id") stringIds.push(`${tool.tool}:${entry.resource}`);
      }
    }
    expect(stringIds.sort()).toEqual([
      "wowf_appearances:slot",
      "wowf_reputations:faction",
      "wowf_reputations:tiers",
    ]);
  });

  test("searchable resources are exactly the spec's search-capable set", () => {
    const searchable: string[] = [];
    for (const tool of CATALOG) {
      for (const entry of tool.resources) {
        if (isSearchable(entry)) searchable.push(`${tool.tool}:${entry.resource}`);
      }
    }
    expect(searchable.sort()).toEqual([
      "wowf_appearances:appearance",
      "wowf_collectibles:mount",
      "wowf_creatures:creature",
      "wowf_items:item",
      "wowf_journal:encounter",
      "wowf_media:search",
      "wowf_spells:spell",
    ]);
  });
});

describe("reference contract", () => {
  const catalogPaths = CATALOG.flatMap((tool) => tool.resources.flatMap(entryPaths));
  const fixturePaths: string[] = [
    ...REFERENCE_PATHS.gameData,
    ...REFERENCE_PATHS.rulesetsAndRegions,
    ...REFERENCE_PATHS.auctions,
    ...REFERENCE_PATHS.guild,
    ...REFERENCE_PATHS.character,
    ...REFERENCE_PATHS.account,
  ];

  test("catalog covers every reference template (no missing)", () => {
    const missing = fixturePaths.filter((path) => !catalogPaths.includes(path));
    expect(missing).toEqual([]);
  });

  test("every catalog template appears in the fixture (no extra)", () => {
    const extra = catalogPaths.filter((path) => !fixturePaths.includes(path));
    expect(extra).toEqual([]);
  });

  test("each template appears in exactly one catalog entry and once in the fixture", () => {
    expect(new Set(catalogPaths).size).toBe(catalogPaths.length);
    expect(new Set(fixturePaths).size).toBe(fixturePaths.length);
    expect(catalogPaths).toHaveLength(fixturePaths.length);
  });

  test("catalog size: 18 tools, 96 resources, 134 path templates", () => {
    const resources = CATALOG.reduce((sum, tool) => sum + tool.resources.length, 0);
    expect(resources).toBe(96);
    expect(catalogPaths).toHaveLength(134);
    expect(fixturePaths).toHaveLength(134);
  });

  test("account sections are user-auth and profile-namespace; others default to app", () => {
    for (const tool of CATALOG) {
      for (const entry of tool.resources) {
        if (tool.tool === "wowf_account") {
          expect(entry.auth, entry.resource).toBe("user");
        } else {
          expect(entry.auth, `${tool.tool}:${entry.resource}`).toBeUndefined();
        }
      }
    }
  });
});

describe("fillPath", () => {
  test("fills and percent-encodes identifiers as single segments", () => {
    expect(fillPath("/data/wow/item/{id}", { id: 19019 })).toBe("/data/wow/item/19019");
    expect(fillPath("/data/wow/item-class/{id}/item-subclass/{sub_id}", { id: 2, sub_id: 3 })).toBe(
      "/data/wow/item-class/2/item-subclass/3",
    );
    expect(fillPath("/data/wow/item-appearance/slot/{id}", { id: "a/b c" })).toBe(
      "/data/wow/item-appearance/slot/a%2Fb%20c",
    );
    expect(() => fillPath("/data/wow/item/{id}", {})).toThrow("missing value");
  });
});
