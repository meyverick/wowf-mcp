// Zod schemas for tool arguments (design D2). Two layers exist on
// purpose: the full schema enforces every bound and cross-field rule
// and runs inside the tool handler, so failures return WowfError
// `validation` results; the advertised input shape registered with the
// SDK is permissive (the SDK validates it before the handler and would
// otherwise turn failures into protocol errors). Rules are catalog-
// driven: identity, index/search availability and identifier types all
// come from the resource entry, never from per-tool hand-written checks.

import { z } from "zod";

import {
  argsKindOf,
  CATALOG,
  isSearchable,
  primaryResource,
  type ResourceEntry,
  type ToolEntry,
  type ToolName,
  toolEntry,
} from "./catalog.ts";
import { LOCALES, REGIONS } from "./config.ts";

export interface ToolArgsInput {
  resource?: string;
  id?: number | string;
  sub_id?: number;
  name?: string;
  fields?: Record<string, string | number>;
  order_by?: string;
  page?: number;
  page_size?: number;
  region?: string;
  locale?: string;
}

const SEARCH_PARAM_KEYS = ["name", "fields", "order_by", "page", "page_size"] as const;
export type SearchParamKey = (typeof SEARCH_PARAM_KEYS)[number];

/** The first search parameter present, in a fixed order, if any. */
export function firstSearchParam(args: ToolArgsInput): SearchParamKey | undefined {
  for (const key of SEARCH_PARAM_KEYS) {
    if (args[key] !== undefined) return key;
  }
  return undefined;
}

type IssueSink = (path: string, message: string) => void;

function searchableResources(tool: ToolEntry): string {
  const names = tool.resources.filter(isSearchable).map((r) => r.resource);
  return names.length === 0 ? "none" : names.join(", ");
}

/** Region/locale validation shared by every tool's arguments. */
export function validateRegionLocale(
  args: { region?: unknown; locale?: unknown },
  addIssue: IssueSink,
): void {
  const rawRegion = args.region;
  if (typeof rawRegion === "string") {
    const region = rawRegion.trim().toLowerCase();
    if (region === "cn") {
      addIssue(
        "region",
        `unsupported region "cn": China needs its own API client; supported regions are ${REGIONS.join(", ")}`,
      );
    } else if (!(REGIONS as readonly string[]).includes(region)) {
      addIssue(
        "region",
        `unknown region "${rawRegion}": supported regions are ${REGIONS.join(", ")}`,
      );
    }
  }
  const rawLocale = args.locale;
  if (typeof rawLocale === "string" && !(LOCALES as readonly string[]).includes(rawLocale.trim())) {
    addIssue(
      "locale",
      `unknown locale "${rawLocale}": supported locales are ${LOCALES.join(", ")}`,
    );
  }
}

/**
 * All catalog-driven cross-field rules for one tool call. Every issue
 * names the offending parameter so the composed validation message
 * tells the caller exactly what to fix.
 */
export function validateToolArgs(args: ToolArgsInput, tool: ToolEntry, addIssue: IssueSink): void {
  let entry: ResourceEntry | undefined;
  if (args.resource !== undefined) {
    entry = tool.resources.find((candidate) => candidate.resource === args.resource);
    if (entry === undefined) {
      addIssue(
        "resource",
        `unknown resource "${args.resource}" for ${tool.tool}: supported resources are ` +
          tool.resources.map((r) => r.resource).join(", "),
      );
      return;
    }
  } else {
    entry = primaryResource(tool);
  }

  validateRegionLocale(args, addIssue);

  const searchParam = firstSearchParam(args);
  const searchable = isSearchable(entry);

  if (args.sub_id !== undefined && entry.identity !== "id+sub_id") {
    addIssue(
      "sub_id",
      `\`sub_id\` is only accepted on resources with two identifiers (subclass, skill_tier, tree); ` +
        `resource "${entry.resource}" takes none`,
    );
  }

  if (searchParam !== undefined) {
    if (args.id !== undefined || args.sub_id !== undefined) {
      addIssue(
        "id",
        `\`id\` and search parameter \`${searchParam}\` are mutually exclusive: ` +
          "pass an identity or search parameters, not both",
      );
    } else if (!searchable) {
      addIssue(
        searchParam,
        `\`${searchParam}\` is only supported on search-capable resources ` +
          `(${searchableResources(tool)}); resource "${entry.resource}" is not searchable`,
      );
    }
  }

  if (entry.detailPath === undefined && args.id !== undefined) {
    addIssue(
      "id",
      `\`id\` is not accepted for resource "${entry.resource}": it has no detail endpoint`,
    );
  }

  if (args.id !== undefined) {
    if (entry.identity === "string-id" && typeof args.id !== "string") {
      addIssue("id", `\`id\` must be a string for resource "${entry.resource}"`);
    } else if (
      (entry.identity === "id" || entry.identity === "id+sub_id") &&
      typeof args.id !== "number"
    ) {
      addIssue("id", `\`id\` must be a number for resource "${entry.resource}"`);
    }
  }

  if (entry.detailPath !== undefined && searchParam === undefined) {
    const noListMode = entry.indexPath === undefined && !searchable;
    if (entry.identity === "id+sub_id") {
      if (args.id !== undefined && args.sub_id === undefined) {
        addIssue(
          "sub_id",
          `\`sub_id\` is required together with \`id\` for resource "${entry.resource}"`,
        );
      } else if (args.id === undefined && args.sub_id !== undefined) {
        addIssue(
          "id",
          `\`id\` is required together with \`sub_id\` for resource "${entry.resource}"`,
        );
      } else if (args.id === undefined && args.sub_id === undefined && noListMode) {
        addIssue(
          "id",
          `\`id\` and \`sub_id\` are required for resource "${entry.resource}": it has no index or search mode`,
        );
      }
    } else if (entry.identity === "id" || entry.identity === "string-id") {
      if (args.id === undefined && noListMode) {
        addIssue(
          "id",
          `\`id\` is required for resource "${entry.resource}": it has no index or search mode`,
        );
      }
    }
  }
}

function buildToolSchema(tool: ToolEntry) {
  return z
    .object({
      resource: z.string().optional(),
      id: z.union([z.number().int().min(1), z.string().min(1)]).optional(),
      sub_id: z.number().int().min(1).optional(),
      name: z.string().trim().min(1).optional(),
      fields: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
      order_by: z.string().min(1).optional(),
      page: z.number().int().min(1).optional(),
      page_size: z.number().int().min(1).max(1000).optional(),
      region: z.string().optional(),
      locale: z.string().optional(),
    })
    .superRefine((args, ctx) => {
      validateToolArgs(args, tool, (path, message) => {
        ctx.addIssue({ code: "custom", message, path: [path] });
      });
    });
}

function buildAllSchemas(): Partial<Record<ToolName, ReturnType<typeof buildToolSchema>>> {
  const schemas: Partial<Record<ToolName, ReturnType<typeof buildToolSchema>>> = {};
  for (const tool of CATALOG) {
    if (argsKindOf(tool) === "generic") {
      schemas[tool.tool] = buildToolSchema(tool);
    }
  }
  return schemas;
}

/** The full validation schema per generic tool (bounds + cross-field rules). */
export const TOOL_SCHEMAS: Partial<Record<ToolName, ReturnType<typeof buildToolSchema>>> =
  buildAllSchemas();

/**
 * The permissive shape advertised to MCP clients: field names and types
 * (with the resource enum) for guidance, but no failing constraints —
 * the full schema runs in the handler via parseToolArgs so validation
 * failures come back as WowfError results, not protocol errors.
 */
export function toolInputShape(tool: ToolEntry): z.ZodRawShape {
  const resources = tool.resources.map((r) => r.resource) as [string, ...string[]];
  return {
    resource: z.enum(resources).optional(),
    id: z.union([z.number(), z.string()]).optional(),
    sub_id: z.number().optional(),
    name: z.string().optional(),
    fields: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    order_by: z.string().optional(),
    page: z.number().optional(),
    page_size: z.number().optional(),
    region: z.string().optional(),
    locale: z.string().optional(),
  };
}

// --- Non-generic tools (auctions, character, guild, account, follow) ---
// Their identity models do not fit the resource/id/search shape, so each
// carries its own full schema here (bounds in zod, cross-field rules in
// superRefine) plus a permissive advertised shape, mirroring the generic
// two-layer split above. Selector enums derive from the catalog.

function selectorEnum(tool: ToolName) {
  const values = toolEntry(tool).resources.map((r) => r.resource) as [string, ...string[]];
  return z.enum(values);
}

function withRegionLocale<T extends z.ZodRawShape>(shape: T) {
  return z
    .object({
      ...shape,
      region: z.string().optional(),
      locale: z.string().optional(),
    })
    .superRefine((args, ctx) => {
      validateRegionLocale(args, (path, message) => {
        ctx.addIssue({ code: "custom", message, path: [path] });
      });
    });
}

export const AUCTIONS_SCHEMA = withRegionLocale({
  resource: selectorEnum("wowf_auctions").optional(),
  ruleset_id: z.number().int().min(1),
  house_id: z.number().int().min(1).optional(),
}).superRefine((args, ctx) => {
  const resource = args.resource ?? "houses";
  if (resource !== "houses" && args.house_id === undefined) {
    ctx.addIssue({
      code: "custom",
      message: `\`house_id\` is required for resource "${resource}"`,
      path: ["house_id"],
    });
  }
});

export const CHARACTER_SCHEMA = withRegionLocale({
  name: z.string().trim().min(1),
  surname: z.string().trim().min(1),
  section: selectorEnum("wowf_character").optional(),
});

export const GUILD_SCHEMA = withRegionLocale({
  slug: z.string().trim().min(1),
  section: selectorEnum("wowf_guild").optional(),
});

export const ACCOUNT_SCHEMA = withRegionLocale({
  section: selectorEnum("wowf_account").optional(),
});

export const FOLLOW_SCHEMA = withRegionLocale({
  href: z.string().trim().min(1),
});

export function auctionsInputShape(): z.ZodRawShape {
  return {
    resource: selectorEnum("wowf_auctions").optional(),
    ruleset_id: z.number().optional(),
    house_id: z.number().optional(),
    region: z.string().optional(),
    locale: z.string().optional(),
  };
}

export function characterInputShape(): z.ZodRawShape {
  return {
    name: z.string().optional(),
    surname: z.string().optional(),
    section: selectorEnum("wowf_character").optional(),
    region: z.string().optional(),
    locale: z.string().optional(),
  };
}

export function guildInputShape(): z.ZodRawShape {
  return {
    slug: z.string().optional(),
    section: selectorEnum("wowf_guild").optional(),
    region: z.string().optional(),
    locale: z.string().optional(),
  };
}

export function accountInputShape(): z.ZodRawShape {
  return {
    section: selectorEnum("wowf_account").optional(),
    region: z.string().optional(),
    locale: z.string().optional(),
  };
}

export function followInputShape(): z.ZodRawShape {
  return {
    href: z.string().optional(),
    region: z.string().optional(),
    locale: z.string().optional(),
  };
}
