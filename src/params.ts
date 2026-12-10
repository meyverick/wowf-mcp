// Argument parsing for tool calls: run the tool's full schema and turn
// any failure into a WowfError `validation` result whose message names
// the offending parameter(s). Zod bounds (int ranges) and the catalog-
// driven cross-field rules live in schemas.ts; this module only adapts
// the parsed output (selector defaults, region/locale normalization).
// The non-generic tools (auctions, character, guild, account, follow)
// have their own small parsers with the same contract.

import type { ZodType } from "zod";

import { primaryResource, type ToolName, toolEntry } from "./catalog.ts";
import type { Locale, Region } from "./config.ts";
import { WowfError } from "./errors.ts";
import {
  ACCOUNT_SCHEMA,
  AUCTIONS_SCHEMA,
  CHARACTER_SCHEMA,
  FOLLOW_SCHEMA,
  firstSearchParam,
  GUILD_SCHEMA,
  TOOL_SCHEMAS,
} from "./schemas.ts";

export interface ParsedToolArgs {
  /** Always resolved: the requested resource or the tool's primary. */
  resource: string;
  id?: number | string;
  sub_id?: number;
  name?: string;
  fields?: Record<string, string | number>;
  order_by?: string;
  page?: number;
  page_size?: number;
  region?: Region;
  locale?: Locale;
}

export interface ParsedAuctionsArgs {
  resource: string;
  ruleset_id: number;
  house_id?: number;
  region?: Region;
  locale?: Locale;
}

export interface ParsedCharacterArgs {
  name: string;
  surname: string;
  section: string;
  region?: Region;
  locale?: Locale;
}

export interface ParsedGuildArgs {
  slug: string;
  section: string;
  region?: Region;
  locale?: Locale;
}

export interface ParsedAccountArgs {
  section: string;
  region?: Region;
  locale?: Locale;
}

export interface ParsedFollowArgs {
  href: string;
  region?: Region;
  locale?: Locale;
}

/** Whether any search parameter (name/fields/order_by/page/page_size) is present. */
export function hasSearchParams(args: ParsedToolArgs): boolean {
  return firstSearchParam(args) !== undefined;
}

function parseWith<T>(tool: ToolName, schema: ZodType<T>, args: unknown): T {
  if (typeof args !== "object" || args === null || Array.isArray(args)) {
    throw new WowfError("validation", `Invalid arguments for ${tool}: arguments must be an object`);
  }
  const result = schema.safeParse(args);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join(".") || "arguments"}: ${issue.message}`)
      .join("; ");
    throw new WowfError("validation", `Invalid arguments for ${tool}: ${detail}`);
  }
  return result.data;
}

function normalizeRegionLocale(data: { region?: string; locale?: string }): {
  region?: Region;
  locale?: Locale;
} {
  // Validation has already accepted only known values (any case or
  // surrounding whitespace for region); normalize to canonical form.
  return {
    region: data.region === undefined ? undefined : (data.region.trim().toLowerCase() as Region),
    locale: data.locale === undefined ? undefined : (data.locale.trim() as Locale),
  };
}

/**
 * Validates raw arguments for a generic catalog tool against its full
 * schema. Throws WowfError(`validation`) naming every offending parameter.
 */
export function parseToolArgs(tool: ToolName, args: unknown): ParsedToolArgs {
  const schema = TOOL_SCHEMAS[tool];
  if (schema === undefined) {
    throw new Error(`parseToolArgs called for non-generic tool ${tool}`);
  }
  const data = parseWith(tool, schema, args);
  return {
    resource: data.resource ?? primaryResource(toolEntry(tool)).resource,
    id: data.id,
    sub_id: data.sub_id,
    name: data.name,
    fields: data.fields,
    order_by: data.order_by,
    page: data.page,
    page_size: data.page_size,
    ...normalizeRegionLocale(data),
  };
}

export function parseAuctionsArgs(args: unknown): ParsedAuctionsArgs {
  const data = parseWith("wowf_auctions", AUCTIONS_SCHEMA, args);
  return {
    resource: data.resource ?? primaryResource(toolEntry("wowf_auctions")).resource,
    ruleset_id: data.ruleset_id,
    house_id: data.house_id,
    ...normalizeRegionLocale(data),
  };
}

export function parseCharacterArgs(args: unknown): ParsedCharacterArgs {
  const data = parseWith("wowf_character", CHARACTER_SCHEMA, args);
  return {
    name: data.name,
    surname: data.surname,
    section: data.section ?? primaryResource(toolEntry("wowf_character")).resource,
    ...normalizeRegionLocale(data),
  };
}

export function parseGuildArgs(args: unknown): ParsedGuildArgs {
  const data = parseWith("wowf_guild", GUILD_SCHEMA, args);
  return {
    slug: data.slug,
    section: data.section ?? primaryResource(toolEntry("wowf_guild")).resource,
    ...normalizeRegionLocale(data),
  };
}

export function parseAccountArgs(args: unknown): ParsedAccountArgs {
  const data = parseWith("wowf_account", ACCOUNT_SCHEMA, args);
  return {
    section: data.section ?? primaryResource(toolEntry("wowf_account")).resource,
    ...normalizeRegionLocale(data),
  };
}

export function parseFollowArgs(args: unknown): ParsedFollowArgs {
  const data = parseWith("wowf_follow", FOLLOW_SCHEMA, args);
  return {
    href: data.href,
    ...normalizeRegionLocale(data),
  };
}
