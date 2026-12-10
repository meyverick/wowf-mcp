// Forever-specific 404 explanations (design D7/D12), keyed by
// 'tool:selector' (for example 'character:profile'). The contents come
// from the reference client's notes (references/blizzard-api, checked
// 2026-12-01) and are NOT yet verified against the live API; the live
// smoke run (task 7.2) confirms or corrects them. Hints are advisory
// text attached to not_found errors, never control flow.

const CHARACTER_HINT =
  "Characters appear only from level 10 and after a logout, and are hidden " +
  "when the player disabled 'Community Sites and Apps' in the Battle.net " +
  "privacy settings.";

const HUNTER_PETS_HINT =
  "Hunter pets only work for hunters: this endpoint exists only for hunter characters.";

const MEDIA_HINT = "Character media can lag the profile by hours; retry later.";

const GUILD_HINT =
  "Guilds are looked up by name slug alone: lowercase, with spaces as " + "hyphens, and no realm.";

const AUCTIONS_HINT =
  "The ruleset id must be valid; all rulesets currently share the same " +
  "auction houses, and some houses are empty.";

const EMPTY_INDEX_HINT = "This index is known to be empty or not served in WoW Forever.";

const REALM_HINT =
  "Realm-style endpoints are not served in WoW Forever: lookups are " +
  "realmless and take no realm parameter.";

const GENERIC_HINT =
  "This record may be missing from WoW Forever data (many items are " +
  "missing from Forever data) or the endpoint is not served for Forever.";

/** Selectors whose index is known empty or unserved in Forever. */
const EMPTY_INDEX_TOOLS = new Set(["journal"]);
const EMPTY_INDEX_SELECTORS = new Set(["heirloom", "pet_ability"]);

/**
 * The hint for a failed request, or undefined when the status carries no
 * explanation. Only 404 is explained; the most specific rule wins
 * (hunter pets and media before the generic character text).
 */
export function hintFor(hintKey: string | undefined, status: number): string | undefined {
  if (status !== 404) return undefined;

  const separator = hintKey?.indexOf(":") ?? -1;
  const rawTool = separator >= 0 ? hintKey?.slice(0, separator) : undefined;
  // Tool names carry the wowf_ prefix ('wowf_character:profile'); the
  // hint tables below are keyed by the bare tool name.
  const tool = rawTool?.startsWith("wowf_") ? rawTool.slice("wowf_".length) : rawTool;
  const selector = separator >= 0 ? hintKey?.slice(separator + 1) : undefined;

  if (selector === "hunter_pets") return HUNTER_PETS_HINT;
  if (tool === "character" && selector === "media") return MEDIA_HINT;
  if (tool === "character") return CHARACTER_HINT;
  if (tool === "guild") return GUILD_HINT;
  if (tool === "auctions") return AUCTIONS_HINT;
  if (
    (tool !== undefined && EMPTY_INDEX_TOOLS.has(tool)) ||
    (selector !== undefined && EMPTY_INDEX_SELECTORS.has(selector))
  ) {
    return EMPTY_INDEX_HINT;
  }
  if (tool?.includes("realm") || selector?.includes("realm")) {
    return REALM_HINT;
  }
  return GENERIC_HINT;
}
