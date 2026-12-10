// One test per Forever 404 hint (spec: wowf-upstream-resilience),
// sourced from the reference notes checked 2026-12-01, unverified live.

import { describe, expect, test } from "bun:test";

import { hintFor } from "../src/hints.ts";

describe("hintFor 404 hints", () => {
  test("character profile: level 10, logout and the privacy setting", () => {
    const hint = hintFor("character:profile", 404) ?? "";
    expect(hint).toContain("level 10");
    expect(hint).toContain("logout");
    expect(hint).toContain("Community Sites and Apps");
    expect(hint).toContain("privacy");
  });

  test("other character sections carry the same explanation", () => {
    const hint = hintFor("character:equipment", 404) ?? "";
    expect(hint).toContain("level 10");
    expect(hint).toContain("logout");
    expect(hint).toContain("Community Sites and Apps");
  });

  test("hunter pets exist only for hunters", () => {
    const hint = hintFor("character:hunter_pets", 404) ?? "";
    expect(hint).toContain("only");
    expect(hint).toContain("hunter");
    // The specific rule wins over the generic character text.
    expect(hint).not.toContain("level 10");
  });

  test("character media can lag the profile by hours", () => {
    const hint = hintFor("character:media", 404) ?? "";
    expect(hint).toContain("lag");
    expect(hint).toContain("hours");
    expect(hint).toContain("retry later");
    expect(hint).not.toContain("level 10");
  });

  test("guilds are found by name slug (lowercase, spaces as hyphens)", () => {
    for (const key of ["guild:profile", "guild:roster", "guild:activity"]) {
      const hint = hintFor(key, 404) ?? "";
      expect(hint, key).toContain("slug");
      expect(hint, key).toContain("lowercase");
      expect(hint, key).toContain("hyphens");
    }
  });

  test("auctions: valid ruleset, shared houses, some houses empty", () => {
    for (const key of ["auctions:houses", "auctions:auctions", "auctions:commodities"]) {
      const hint = hintFor(key, 404) ?? "";
      expect(hint, key).toContain("ruleset");
      expect(hint, key).toContain("share the same auction houses");
      expect(hint, key).toContain("empty");
    }
  });

  test("known-empty indexes are empty or not served in Forever", () => {
    for (const key of [
      "collectibles:heirloom",
      "journal:expansion",
      "journal:instance",
      "journal:encounter",
      "collectibles:pet_ability",
    ]) {
      const hint = hintFor(key, 404) ?? "";
      expect(hint, key).toContain("empty or not served in WoW Forever");
    }
  });

  test("realm-style endpoints are not served (realmless lookups)", () => {
    const hint = hintFor("realm:connected_realm", 404) ?? "";
    expect(hint).toContain("not served in WoW Forever");
    expect(hint).toContain("realmless");
  });

  test("other detail 404s fall back to missing Forever data", () => {
    const hint = hintFor("items:item", 404) ?? "";
    expect(hint).toContain("missing from Forever data");
  });

  test("wowf_-prefixed tool keys resolve through the same tables", () => {
    expect(hintFor("wowf_journal:expansion", 404)).toContain("empty or not served");
    expect(hintFor("wowf_collectibles:heirloom", 404)).toContain("empty or not served");
    const media = hintFor("wowf_character:media", 404) ?? "";
    expect(media).toContain("lag");
    expect(media).not.toContain("level 10");
    expect(hintFor("wowf_character:hunter_pets", 404)).toContain("hunter");
    expect(hintFor("wowf_guild:roster", 404)).toContain("slug");
    expect(hintFor("wowf_auctions:houses", 404)).toContain("share the same auction houses");
  });

  test("a missing hint key still gets the generic 404 hint", () => {
    const hint = hintFor(undefined, 404) ?? "";
    expect(hint.length).toBeGreaterThan(0);
    expect(hint).toContain("Forever");
  });
});

describe("hintFor non-404 statuses", () => {
  test("only 404 is explained", () => {
    for (const status of [200, 400, 401, 429, 500]) {
      expect(hintFor("character:profile", status)).toBeUndefined();
      expect(hintFor(undefined, status)).toBeUndefined();
    }
  });
});
