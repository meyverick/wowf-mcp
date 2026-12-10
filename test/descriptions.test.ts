// Description coverage: every tool has a non-empty description naming
// all of its catalog selector values, so descriptions cannot drift
// from the catalog (design D11).

import { describe, expect, test } from "bun:test";

import { CATALOG } from "../src/catalog.ts";
import { TOOL_DESCRIPTIONS } from "../src/descriptions.ts";

describe("tool descriptions", () => {
  test("every catalog tool has a non-empty description with its selectors", () => {
    for (const tool of CATALOG) {
      const description = TOOL_DESCRIPTIONS[tool.tool];
      expect(description.length, tool.tool).toBeGreaterThan(50);
      for (const resource of tool.resources) {
        expect(description, `${tool.tool} should name ${resource.resource}`).toContain(
          resource.resource,
        );
      }
      expect(description.toLowerCase(), tool.tool).toContain("verbatim");
      expect(description, tool.tool).toContain("region");
      expect(description, tool.tool).toContain("locale");
    }
  });

  test("descriptions document the known empty Forever indexes", () => {
    expect(TOOL_DESCRIPTIONS.wowf_collectibles).toContain("heirloom");
    expect(TOOL_DESCRIPTIONS.wowf_collectibles).toContain("pet_ability");
    expect(TOOL_DESCRIPTIONS.wowf_collectibles).toContain("empty");
    expect(TOOL_DESCRIPTIONS.wowf_journal).toContain("empty or not served");
  });
});
