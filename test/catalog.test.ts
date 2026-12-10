// Catalog contract: the data table must cover exactly the reference
// game-data and ruleset/region templates pinned in the fixture — every
// reference template in exactly one catalog entry, every catalog entry
// in the fixture. Also pins the spec's tool/selector lists, primaries,
// namespaces, search kinds and identity kinds.

import { describe, expect, test } from "bun:test";

import {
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
};

describe("catalog shape", () => {
  test("exactly the 14 game-data/ruleset tools, in order", () => {
    expect(CATALOG.map((entry) => entry.tool)).toEqual([...TOOL_NAMES]);
    expect(TOOL_NAMES).toHaveLength(14);
  });

  test("every tool's selector values match the spec lists exactly", () => {
    for (const tool of TOOL_NAMES) {
      expect(
        toolEntry(tool).resources.map((r) => r.resource),
        tool,
      ).toEqual(EXPECTED_RESOURCES[tool]);
    }
  });

  test("the primary resource is the first-listed one per tool", () => {
    for (const tool of TOOL_NAMES) {
      expect(primaryResource(toolEntry(tool)).resource).toBe(
        EXPECTED_RESOURCES[tool][0] ?? "<missing>",
      );
    }
  });

  test("only wowf_rulesets uses the dynamic namespace", () => {
    for (const tool of CATALOG) {
      for (const resource of tool.resources) {
        expect(resource.namespace, `${tool.tool}:${resource.resource}`).toBe(
          tool.tool === "wowf_rulesets" ? "dynamic" : "static",
        );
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
        if (entry.identity === "none") {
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

  test("catalog size: 56 resources, 94 path templates", () => {
    const resources = CATALOG.reduce((sum, tool) => sum + tool.resources.length, 0);
    expect(resources).toBe(56);
    expect(catalogPaths).toHaveLength(94);
    expect(fixturePaths).toHaveLength(94);
  });
});

describe("fillPath", () => {
  test("fills and percent-encodes identifiers as single segments", () => {
    expect(fillPath("/data/wow/item/{id}", 19019)).toBe("/data/wow/item/19019");
    expect(fillPath("/data/wow/item-class/{id}/item-subclass/{sub_id}", 2, 3)).toBe(
      "/data/wow/item-class/2/item-subclass/3",
    );
    expect(fillPath("/data/wow/item-appearance/slot/{id}", "a/b c")).toBe(
      "/data/wow/item-appearance/slot/a%2Fb%20c",
    );
  });
});
