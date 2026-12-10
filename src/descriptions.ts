// One description per tool (design D2): selector values, identity and
// filter parameters, search usage, and the known Forever quirks that
// affect the tool. A test pins that every catalog selector value of a
// tool appears in its description, so the text cannot drift from the
// catalog. Results are verbatim JSON for every tool.

import type { ToolName } from "./catalog.ts";

const REGION_LOCALE =
  "Optional `region` (us, eu, kr, tw) and `locale` arguments override the server's region and locale for this call.";

const VERBATIM = "Results are verbatim JSON from the Blizzard API.";

const SEARCH =
  "Search parameters `name`, `fields` (extra filters as key/value pairs), `order_by`, `page` and `page_size` apply where noted.";

const LOCALIZED_NULL = "Localized names may be null outside English.";

export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  wowf_items:
    `Items and related game data. \`resource\` is one of \`item\`, \`class\`, \`subclass\`, \`set\`, \`media\`. ` +
    "Pass `id` for one record (for `subclass` also pass `sub_id`, the item subclass within its class); " +
    "without `id`, `class` and `set` return their index and `item` is searched instead (it has no index). " +
    `Search works on \`item\`. ${SEARCH} ${LOCALIZED_NULL} ${REGION_LOCALE} ${VERBATIM}`,
  wowf_appearances:
    `Item appearances. \`resource\` is one of \`appearance\`, \`set\`, \`slot\`. ` +
    "Pass `id` for one record; for `slot` the `id` is a string slot type (see the `slot` index for values). " +
    "Without `id`, `set` and `slot` return their index and `appearance` is searched instead (it has no index). " +
    `Search works on \`appearance\`. ${SEARCH} ${REGION_LOCALE} ${VERBATIM}`,
  wowf_spells:
    `Spells and spell media. \`resource\` is one of \`spell\`, \`media\`. ` +
    "Pass `id` for one spell (or spell media); without `id`, `spell` is searched instead (it has no index). " +
    `Search works on \`spell\`. ${SEARCH} ${LOCALIZED_NULL} ${REGION_LOCALE} ${VERBATIM}`,
  wowf_creatures:
    `Creatures, families and types. \`resource\` is one of \`creature\`, \`family\`, \`family_media\`, \`type\`, \`display_media\`. ` +
    "Pass `id` for one record; without `id`, `family` and `type` return their index and `creature` is searched instead (it has no index). " +
    `Search works on \`creature\`. ${SEARCH} ${LOCALIZED_NULL} ${REGION_LOCALE} ${VERBATIM}`,
  wowf_quests:
    `Quests, areas, categories and types. \`resource\` is one of \`quest\`, \`area\`, \`category\`, \`type\`. ` +
    "Pass `id` for one record; without `id` each resource returns its index. " +
    `${LOCALIZED_NULL} ${REGION_LOCALE} ${VERBATIM}`,
  wowf_professions:
    `Professions, skill tiers and recipes. \`resource\` is one of \`profession\`, \`skill_tier\`, \`recipe\`, \`profession_media\`, \`recipe_media\`. ` +
    "Pass `id` for one record (for `skill_tier` also pass `sub_id`: the skill tier within its profession); " +
    "without `id`, `profession` returns its index (`skill_tier` and `recipe` have no index and need an identity). " +
    `${REGION_LOCALE} ${VERBATIM}`,
  wowf_classes:
    `Playable classes, races, specializations and power types. \`resource\` is one of \`class\`, \`class_media\`, \`race\`, \`specialization\`, \`specialization_media\`, \`power_type\`. ` +
    "Pass `id` for one record; without `id`, `class`, `race`, `specialization` and `power_type` return their index. " +
    `${LOCALIZED_NULL} ${REGION_LOCALE} ${VERBATIM}`,
  wowf_talents:
    `Talents and talent trees. \`resource\` is one of \`talent\`, \`tree\`, \`tree_nodes\`. ` +
    "Pass `id` for one talent; for `tree` pass `id` (talent tree) together with `sub_id` (playable specialization) for the tree detail, " +
    "or neither for the tree index; `tree_nodes` takes the talent tree `id` alone. " +
    `${REGION_LOCALE} ${VERBATIM}`,
  wowf_collectibles:
    `Collectibles: mounts, pets, toys, heirlooms and titles. \`resource\` is one of \`mount\`, \`pet\`, \`pet_ability\`, \`pet_media\`, \`pet_ability_media\`, \`toy\`, \`heirloom\`, \`title\`. ` +
    "Pass `id` for one record; without `id` most resources return their index. " +
    "Known Forever quirks: the `heirloom` and `pet_ability` indexes are known empty or not served in WoW Forever. " +
    `Search works on \`mount\`. ${SEARCH} ${LOCALIZED_NULL} ${REGION_LOCALE} ${VERBATIM}`,
  wowf_achievements:
    `Achievements and categories. \`resource\` is one of \`achievement\`, \`category\`, \`media\`. ` +
    "Pass `id` for one record; without `id`, `achievement` and `category` return their index. " +
    `${REGION_LOCALE} ${VERBATIM}`,
  wowf_reputations:
    `Reputation factions and tiers. \`resource\` is one of \`faction\`, \`tiers\`. ` +
    "The `id` is a string for both resources; without `id` each returns its index. " +
    `${REGION_LOCALE} ${VERBATIM}`,
  wowf_journal:
    `Dungeon journal: expansions, instances and encounters. \`resource\` is one of \`expansion\`, \`instance\`, \`instance_media\`, \`encounter\`. ` +
    "Pass `id` for one record; without `id` each resource returns its index, although the `expansion`, `instance` and `encounter` " +
    "indexes are known empty or not served in WoW Forever. " +
    `Search works on \`encounter\`. ${SEARCH} ${LOCALIZED_NULL} ${REGION_LOCALE} ${VERBATIM}`,
  wowf_media:
    `Media search and guild crest media. \`resource\` is one of \`search\`, \`guild_crest\`, \`crest_border\`, \`crest_emblem\`. ` +
    "The `search` resource performs a media search (with no arguments it returns the first page); " +
    "`guild_crest` is an index only and takes no `id`; `crest_border` and `crest_emblem` take an `id`. " +
    `${SEARCH} ${REGION_LOCALE} ${VERBATIM}`,
  wowf_rulesets:
    `Rulesets and regions (dynamic namespace). \`resource\` is one of \`ruleset\`, \`region\`. ` +
    "Pass `id` for one ruleset or region record; without `id` each returns its index. " +
    "Note the `region` resource lists Blizzard region entries by numeric id, while the optional `region` argument selects which API region to query. " +
    `${REGION_LOCALE} ${VERBATIM}`,
};
