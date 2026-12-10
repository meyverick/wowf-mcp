// Endpoint catalog as data (design D1): every game-data and ruleset
// resource of the WoW Forever API, grouped by domain tool. Tool
// registration, zod schemas, descriptions and the contract test are all
// derived from this table; adding or fixing an endpoint is a data
// change. Path templates use {id} / {sub_id} placeholders, filled (and
// percent-encoded) by fillPath. Templates were extracted from
// references/blizzard-api (src/wow_forever/index.ts exports and the
// Retail functions they bind) on 2026-12-01 notes; test/fixtures/
// reference-paths.ts pins the same list as a contract.

export type CatalogNamespace = "static" | "dynamic";

/**
 * Identity a detail lookup needs: none (index/search-only resource),
 * id, id+sub_id (two identifiers), or string-id (the API takes a string
 * identifier such as a slot type or reputation id).
 */
export type IdentityKind = "none" | "id" | "id+sub_id" | "string-id";

export interface ResourceEntry {
  resource: string;
  namespace: CatalogNamespace;
  identity: IdentityKind;
  /** Detail path template; absent on index/search-only resources. */
  detailPath?: string;
  /** Index path template; absent where the API has no index. */
  indexPath?: string;
  /** Search path template (`/data/wow/search/<kind>`); see searchKind. */
  searchPath?: string;
  /** Search kind segment, present exactly when searchPath is. */
  searchKind?: string;
}

export const TOOL_NAMES = [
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
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export interface ToolEntry {
  tool: ToolName;
  /** Selector values in spec order; the first is the default resource. */
  resources: readonly ResourceEntry[];
}

export const CATALOG: readonly ToolEntry[] = [
  {
    tool: "wowf_items",
    resources: [
      {
        resource: "item",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/item/{id}",
        searchPath: "/data/wow/search/item",
        searchKind: "item",
      },
      {
        resource: "class",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/item-class/{id}",
        indexPath: "/data/wow/item-class/index",
      },
      {
        resource: "subclass",
        namespace: "static",
        identity: "id+sub_id",
        detailPath: "/data/wow/item-class/{id}/item-subclass/{sub_id}",
      },
      {
        resource: "set",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/item-set/{id}",
        indexPath: "/data/wow/item-set/index",
      },
      {
        resource: "media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/item/{id}",
      },
    ],
  },
  {
    tool: "wowf_appearances",
    resources: [
      {
        resource: "appearance",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/item-appearance/{id}",
        searchPath: "/data/wow/search/item-appearance",
        searchKind: "item-appearance",
      },
      {
        resource: "set",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/item-appearance/set/{id}",
        indexPath: "/data/wow/item-appearance/set/index",
      },
      {
        resource: "slot",
        namespace: "static",
        identity: "string-id",
        detailPath: "/data/wow/item-appearance/slot/{id}",
        indexPath: "/data/wow/item-appearance/slot/index",
      },
    ],
  },
  {
    tool: "wowf_spells",
    resources: [
      {
        resource: "spell",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/spell/{id}",
        searchPath: "/data/wow/search/spell",
        searchKind: "spell",
      },
      {
        resource: "media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/spell/{id}",
      },
    ],
  },
  {
    tool: "wowf_creatures",
    resources: [
      {
        resource: "creature",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/creature/{id}",
        searchPath: "/data/wow/search/creature",
        searchKind: "creature",
      },
      {
        resource: "family",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/creature-family/{id}",
        indexPath: "/data/wow/creature-family/index",
      },
      {
        resource: "family_media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/creature-family/{id}",
      },
      {
        resource: "type",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/creature-type/{id}",
        indexPath: "/data/wow/creature-type/index",
      },
      {
        resource: "display_media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/creature-display/{id}",
      },
    ],
  },
  {
    tool: "wowf_quests",
    resources: [
      {
        resource: "quest",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/quest/{id}",
        indexPath: "/data/wow/quest/index",
      },
      {
        resource: "area",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/quest/area/{id}",
        indexPath: "/data/wow/quest/area/index",
      },
      {
        resource: "category",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/quest/category/{id}",
        indexPath: "/data/wow/quest/category/index",
      },
      {
        resource: "type",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/quest/type/{id}",
        indexPath: "/data/wow/quest/type/index",
      },
    ],
  },
  {
    tool: "wowf_professions",
    resources: [
      {
        resource: "profession",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/profession/{id}",
        indexPath: "/data/wow/profession/index",
      },
      {
        resource: "skill_tier",
        namespace: "static",
        identity: "id+sub_id",
        detailPath: "/data/wow/profession/{id}/skill-tier/{sub_id}",
      },
      {
        resource: "recipe",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/recipe/{id}",
      },
      {
        resource: "profession_media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/profession/{id}",
      },
      {
        resource: "recipe_media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/recipe/{id}",
      },
    ],
  },
  {
    tool: "wowf_classes",
    resources: [
      {
        resource: "class",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/playable-class/{id}",
        indexPath: "/data/wow/playable-class/index",
      },
      {
        resource: "class_media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/playable-class/{id}",
      },
      {
        resource: "race",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/playable-race/{id}",
        indexPath: "/data/wow/playable-race/index",
      },
      {
        resource: "specialization",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/playable-specialization/{id}",
        indexPath: "/data/wow/playable-specialization/index",
      },
      {
        resource: "specialization_media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/playable-specialization/{id}",
      },
      {
        resource: "power_type",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/power-type/{id}",
        indexPath: "/data/wow/power-type/index",
      },
    ],
  },
  {
    tool: "wowf_talents",
    resources: [
      {
        resource: "talent",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/talent/{id}",
        indexPath: "/data/wow/talent/index",
      },
      {
        resource: "tree",
        namespace: "static",
        identity: "id+sub_id",
        detailPath: "/data/wow/talent-tree/{id}/playable-specialization/{sub_id}",
        indexPath: "/data/wow/talent-tree/index",
      },
      {
        resource: "tree_nodes",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/talent-tree/{id}",
      },
    ],
  },
  {
    tool: "wowf_collectibles",
    resources: [
      {
        resource: "mount",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/mount/{id}",
        indexPath: "/data/wow/mount/index",
        searchPath: "/data/wow/search/mount",
        searchKind: "mount",
      },
      {
        resource: "pet",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/pet/{id}",
        indexPath: "/data/wow/pet/index",
      },
      {
        resource: "pet_ability",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/pet-ability/{id}",
        indexPath: "/data/wow/pet-ability/index",
      },
      {
        resource: "pet_media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/pet/{id}",
      },
      {
        resource: "pet_ability_media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/pet-ability/{id}",
      },
      {
        resource: "toy",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/toy/{id}",
        indexPath: "/data/wow/toy/index",
      },
      {
        resource: "heirloom",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/heirloom/{id}",
        indexPath: "/data/wow/heirloom/index",
      },
      {
        resource: "title",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/title/{id}",
        indexPath: "/data/wow/title/index",
      },
    ],
  },
  {
    tool: "wowf_achievements",
    resources: [
      {
        resource: "achievement",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/achievement/{id}",
        indexPath: "/data/wow/achievement/index",
      },
      {
        resource: "category",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/achievement-category/{id}",
        indexPath: "/data/wow/achievement-category/index",
      },
      {
        resource: "media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/achievement/{id}",
      },
    ],
  },
  {
    tool: "wowf_reputations",
    resources: [
      {
        resource: "faction",
        namespace: "static",
        identity: "string-id",
        detailPath: "/data/wow/reputation-faction/{id}",
        indexPath: "/data/wow/reputation-faction/index",
      },
      {
        resource: "tiers",
        namespace: "static",
        identity: "string-id",
        detailPath: "/data/wow/reputation-tiers/{id}",
        indexPath: "/data/wow/reputation-tiers/index",
      },
    ],
  },
  {
    tool: "wowf_journal",
    resources: [
      {
        resource: "expansion",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/journal-expansion/{id}",
        indexPath: "/data/wow/journal-expansion/index",
      },
      {
        resource: "instance",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/journal-instance/{id}",
        indexPath: "/data/wow/journal-instance/index",
      },
      {
        resource: "instance_media",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/journal-instance/{id}",
      },
      {
        resource: "encounter",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/journal-encounter/{id}",
        indexPath: "/data/wow/journal-encounter/index",
        searchPath: "/data/wow/search/journal-encounter",
        searchKind: "journal-encounter",
      },
    ],
  },
  {
    tool: "wowf_media",
    resources: [
      {
        resource: "search",
        namespace: "static",
        identity: "none",
        searchPath: "/data/wow/search/media",
        searchKind: "media",
      },
      {
        resource: "guild_crest",
        namespace: "static",
        identity: "none",
        indexPath: "/data/wow/guild-crest/index",
      },
      {
        resource: "crest_border",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/guild-crest/border/{id}",
      },
      {
        resource: "crest_emblem",
        namespace: "static",
        identity: "id",
        detailPath: "/data/wow/media/guild-crest/emblem/{id}",
      },
    ],
  },
  {
    tool: "wowf_rulesets",
    resources: [
      {
        resource: "ruleset",
        namespace: "dynamic",
        identity: "id",
        detailPath: "/data/wow/ruleset/{id}",
        indexPath: "/data/wow/ruleset/index",
      },
      {
        resource: "region",
        namespace: "dynamic",
        identity: "id",
        detailPath: "/data/wow/region/{id}",
        indexPath: "/data/wow/region/index",
      },
    ],
  },
];

/** The catalog entry for a tool name. Throws on an unknown tool (internal invariant). */
export function toolEntry(tool: ToolName): ToolEntry {
  const entry = CATALOG.find((candidate) => candidate.tool === tool);
  if (entry === undefined) throw new Error(`unknown tool ${tool}`);
  return entry;
}

/** The first-listed resource of a tool: its default selector value. */
export function primaryResource(tool: ToolEntry): ResourceEntry {
  const primary = tool.resources[0];
  if (primary === undefined) throw new Error(`tool ${tool.tool} has no resources`);
  return primary;
}

/** The entry for one selector value of a tool. Throws on an unknown resource. */
export function resourceEntry(tool: ToolName, resource: string): ResourceEntry {
  const entry = toolEntry(tool).resources.find((candidate) => candidate.resource === resource);
  if (entry === undefined) throw new Error(`unknown resource ${resource} for ${tool}`);
  return entry;
}

/** Every path template a resource covers, in detail/index/search order. */
export function entryPaths(entry: ResourceEntry): string[] {
  const paths: string[] = [];
  if (entry.detailPath !== undefined) paths.push(entry.detailPath);
  if (entry.indexPath !== undefined) paths.push(entry.indexPath);
  if (entry.searchPath !== undefined) paths.push(entry.searchPath);
  return paths;
}

/** Whether the resource can be searched (its no-id mode is the search endpoint). */
export function isSearchable(entry: ResourceEntry): boolean {
  return entry.searchPath !== undefined;
}

/**
 * Fills a path template, percent-encoding each identifier as a single
 * path segment. Callers guarantee the identifiers the template needs.
 */
export function fillPath(template: string, id?: number | string, subId?: number): string {
  return template.replace(/\{(id|sub_id)\}/g, (_match, name: string) =>
    encodeURIComponent(String(name === "id" ? id : subId)),
  );
}
