// Response cache: key shape, TTL expiry at the boundary, locale
// separation, oldest-first eviction at the cap, and account bypass.

import { describe, expect, test } from "bun:test";

import { cacheKeyFor, isCacheBypassPath, ResponseCache } from "../src/cache.ts";

describe("cacheKeyFor", () => {
  test("builds GET|region|namespace|locale|path?sortedQuery", () => {
    expect(
      cacheKeyFor({
        region: "eu",
        namespaceHeader: "static-forever-eu",
        locale: "en_GB",
        path: "/data/wow/item/19019",
        query: { b: "2", _page: 2, a: "1" },
      }),
    ).toBe("GET|eu|static-forever-eu|en_GB|/data/wow/item/19019?_page=2&a=1&b=2");
  });

  test("keeps the trailing ? when the query is empty", () => {
    expect(
      cacheKeyFor({
        region: "eu",
        namespaceHeader: "static-forever-eu",
        locale: "en_GB",
        path: "/data/wow/item/19019",
      }),
    ).toBe("GET|eu|static-forever-eu|en_GB|/data/wow/item/19019?");
  });

  test("different locales produce different keys", () => {
    const base = { region: "eu", namespaceHeader: "static-forever-eu", path: "/data/wow/item/1" };
    expect(cacheKeyFor({ ...base, locale: "en_GB" })).not.toBe(
      cacheKeyFor({ ...base, locale: "fr_FR" }),
    );
  });
});

describe("ResponseCache", () => {
  test("hits return the stored value and misses return undefined", () => {
    let now = 0;
    const cache = new ResponseCache<string>({ now: () => now });
    expect(cache.get("k1")).toBeUndefined();
    cache.set("k1", "value");
    expect(cache.get("k1")).toBe("value");
    now = 59_999;
    expect(cache.get("k1")).toBe("value");
  });

  test("entries expire at the TTL boundary and are evicted on access", () => {
    let now = 0;
    const cache = new ResponseCache<string>({ now: () => now });
    cache.set("k1", "value");

    now = 60_000;
    expect(cache.get("k1")).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  test("re-setting a key refreshes its expiry", () => {
    let now = 0;
    const cache = new ResponseCache<string>({ now: () => now });
    cache.set("k1", "v1");
    now = 50_000;
    cache.set("k1", "v2");

    now = 100_000; // past the first write's expiry, inside the second's
    expect(cache.get("k1")).toBe("v2");
    expect(cache.size).toBe(1);
  });

  test("the same path under two locales is stored separately", () => {
    const now = 0;
    const cache = new ResponseCache<string>({ now: () => now });
    const enKey = cacheKeyFor({
      region: "eu",
      namespaceHeader: "static-forever-eu",
      locale: "en_GB",
      path: "/data/wow/item/1",
    });
    const frKey = cacheKeyFor({
      region: "eu",
      namespaceHeader: "static-forever-eu",
      locale: "fr_FR",
      path: "/data/wow/item/1",
    });
    cache.set(enKey, "english");
    expect(cache.get(frKey)).toBeUndefined();
    cache.set(frKey, "francais");
    expect(cache.get(enKey)).toBe("english");
    expect(cache.get(frKey)).toBe("francais");
  });

  test("evicts oldest-first beyond 500 entries", () => {
    const cache = new ResponseCache<number>({ now: () => 0 });
    for (let i = 0; i <= 500; i++) {
      cache.set(`k${i}`, i);
    }
    expect(cache.size).toBe(500);
    expect(cache.get("k0")).toBeUndefined();
    expect(cache.get("k1")).toBe(1);
    expect(cache.get("k500")).toBe(500);
  });

  test("clear empties the cache", () => {
    const cache = new ResponseCache<string>({ now: () => 0 });
    cache.set("k1", "v1");
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.get("k1")).toBeUndefined();
  });
});

describe("isCacheBypassPath", () => {
  test("account paths bypass, public paths do not", () => {
    expect(isCacheBypassPath("/profile/user/wow")).toBe(true);
    expect(isCacheBypassPath("/profile/user/wow/collections/mounts")).toBe(true);
    expect(isCacheBypassPath("/profile/wow/character/anduin-wrynn")).toBe(false);
    expect(isCacheBypassPath("/data/wow/item/19019")).toBe(false);
  });
});
