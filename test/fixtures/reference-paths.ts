// Reference endpoint templates, extracted ONCE from the read-only
// reference client and pinned here as a contract fixture. Sources
// (references/blizzard-api, extracted 2026-12-10): the game-data and
// ruleset functions exported from src/wow_forever/index.ts — direct
// Retail binds in src/wow/game_data/{achievement,creature,guild_crest,
// heirloom,item,item_appearance,journal,media_search,mount,pet,
// playable_class,playable_race,playable_specialization,power_type,
// profession,quest,region,reputations,spell,talent,title,toy}.ts
// (search paths via src/wow/search.ts), the Forever-typed delegates in
// src/wow_forever/game_data.ts (same paths, optional-field types),
// src/wow_forever/ruleset.ts, and (wave 5) src/wow_forever/
// {auction_house,guild,character,account}.ts plus the account
// collections in src/wow/profile/account_profile.ts. Character and
// guild templates carry the {slug} placeholder the catalog fills from
// name+surname (character) or the normalized guild slug.

export const REFERENCE_PATHS = {
  /** Game-data templates (static namespace), grouped by tool. */
  gameData: [
    // wowf_items
    "/data/wow/item/{id}",
    "/data/wow/search/item",
    "/data/wow/item-class/{id}",
    "/data/wow/item-class/index",
    "/data/wow/item-class/{id}/item-subclass/{sub_id}",
    "/data/wow/item-set/{id}",
    "/data/wow/item-set/index",
    "/data/wow/media/item/{id}",
    // wowf_appearances
    "/data/wow/item-appearance/{id}",
    "/data/wow/search/item-appearance",
    "/data/wow/item-appearance/set/{id}",
    "/data/wow/item-appearance/set/index",
    "/data/wow/item-appearance/slot/{id}",
    "/data/wow/item-appearance/slot/index",
    // wowf_spells
    "/data/wow/spell/{id}",
    "/data/wow/search/spell",
    "/data/wow/media/spell/{id}",
    // wowf_creatures
    "/data/wow/creature/{id}",
    "/data/wow/search/creature",
    "/data/wow/creature-family/{id}",
    "/data/wow/creature-family/index",
    "/data/wow/media/creature-family/{id}",
    "/data/wow/creature-type/{id}",
    "/data/wow/creature-type/index",
    "/data/wow/media/creature-display/{id}",
    // wowf_quests
    "/data/wow/quest/{id}",
    "/data/wow/quest/index",
    "/data/wow/quest/area/{id}",
    "/data/wow/quest/area/index",
    "/data/wow/quest/category/{id}",
    "/data/wow/quest/category/index",
    "/data/wow/quest/type/{id}",
    "/data/wow/quest/type/index",
    // wowf_professions
    "/data/wow/profession/{id}",
    "/data/wow/profession/index",
    "/data/wow/profession/{id}/skill-tier/{sub_id}",
    "/data/wow/recipe/{id}",
    "/data/wow/media/profession/{id}",
    "/data/wow/media/recipe/{id}",
    // wowf_classes
    "/data/wow/playable-class/{id}",
    "/data/wow/playable-class/index",
    "/data/wow/media/playable-class/{id}",
    "/data/wow/playable-race/{id}",
    "/data/wow/playable-race/index",
    "/data/wow/playable-specialization/{id}",
    "/data/wow/playable-specialization/index",
    "/data/wow/media/playable-specialization/{id}",
    "/data/wow/power-type/{id}",
    "/data/wow/power-type/index",
    // wowf_talents
    "/data/wow/talent/{id}",
    "/data/wow/talent/index",
    "/data/wow/talent-tree/{id}/playable-specialization/{sub_id}",
    "/data/wow/talent-tree/index",
    "/data/wow/talent-tree/{id}",
    // wowf_collectibles
    "/data/wow/mount/{id}",
    "/data/wow/mount/index",
    "/data/wow/search/mount",
    "/data/wow/pet/{id}",
    "/data/wow/pet/index",
    "/data/wow/pet-ability/{id}",
    "/data/wow/pet-ability/index",
    "/data/wow/media/pet/{id}",
    "/data/wow/media/pet-ability/{id}",
    "/data/wow/toy/{id}",
    "/data/wow/toy/index",
    "/data/wow/heirloom/{id}",
    "/data/wow/heirloom/index",
    "/data/wow/title/{id}",
    "/data/wow/title/index",
    // wowf_achievements
    "/data/wow/achievement/{id}",
    "/data/wow/achievement/index",
    "/data/wow/achievement-category/{id}",
    "/data/wow/achievement-category/index",
    "/data/wow/media/achievement/{id}",
    // wowf_reputations
    "/data/wow/reputation-faction/{id}",
    "/data/wow/reputation-faction/index",
    "/data/wow/reputation-tiers/{id}",
    "/data/wow/reputation-tiers/index",
    // wowf_journal
    "/data/wow/journal-expansion/{id}",
    "/data/wow/journal-expansion/index",
    "/data/wow/journal-instance/{id}",
    "/data/wow/journal-instance/index",
    "/data/wow/media/journal-instance/{id}",
    "/data/wow/journal-encounter/{id}",
    "/data/wow/journal-encounter/index",
    "/data/wow/search/journal-encounter",
    // wowf_media
    "/data/wow/search/media",
    "/data/wow/guild-crest/index",
    "/data/wow/media/guild-crest/border/{id}",
    "/data/wow/media/guild-crest/emblem/{id}",
  ],
  /** Ruleset and region templates (dynamic namespace). */
  rulesetsAndRegions: [
    "/data/wow/ruleset/{id}",
    "/data/wow/ruleset/index",
    "/data/wow/region/{id}",
    "/data/wow/region/index",
  ],
  /** Auction houses per ruleset (dynamic namespace; trailing slash kept). */
  auctions: [
    "/data/wow/ruleset/{ruleset_id}/auctions/",
    "/data/wow/ruleset/{ruleset_id}/auctions/{house_id}",
    "/data/wow/ruleset/{ruleset_id}/auctions/{house_id}/commodities",
  ],
  /** Guild sections by name slug (profile namespace). */
  guild: [
    "/data/wow/guild/{slug}",
    "/data/wow/guild/{slug}/roster",
    "/data/wow/guild/{slug}/activity",
    "/data/wow/guild/{slug}/achievements",
  ],
  /** Character sections by realmless slug (profile namespace). */
  character: [
    "/profile/wow/character/{slug}",
    "/profile/wow/character/{slug}/status",
    "/profile/wow/character/{slug}/achievements",
    "/profile/wow/character/{slug}/achievements/statistics",
    "/profile/wow/character/{slug}/appearance",
    "/profile/wow/character/{slug}/collections",
    "/profile/wow/character/{slug}/collections/mounts",
    "/profile/wow/character/{slug}/collections/pets",
    "/profile/wow/character/{slug}/collections/toys",
    "/profile/wow/character/{slug}/collections/heirlooms",
    "/profile/wow/character/{slug}/collections/transmogs",
    "/profile/wow/character/{slug}/encounters",
    "/profile/wow/character/{slug}/encounters/dungeons",
    "/profile/wow/character/{slug}/encounters/raids",
    "/profile/wow/character/{slug}/equipment",
    "/profile/wow/character/{slug}/hunter-pets",
    "/profile/wow/character/{slug}/character-media",
    "/profile/wow/character/{slug}/mythic-keystone-profile",
    "/profile/wow/character/{slug}/professions",
    "/profile/wow/character/{slug}/pvp-summary",
    "/profile/wow/character/{slug}/quests",
    "/profile/wow/character/{slug}/quests/completed",
    "/profile/wow/character/{slug}/reputations",
    "/profile/wow/character/{slug}/specializations",
    "/profile/wow/character/{slug}/statistics",
    "/profile/wow/character/{slug}/titles",
  ],
  /** Account sections (profile namespace, user token). */
  account: [
    "/profile/user/wow",
    "/profile/user/wow/collections",
    "/profile/user/wow/collections/heirlooms",
    "/profile/user/wow/collections/mounts",
    "/profile/user/wow/collections/pets",
    "/profile/user/wow/collections/toys",
    "/profile/user/wow/collections/transmogs",
  ],
} as const;

export type ReferencePathsArea = keyof typeof REFERENCE_PATHS;
