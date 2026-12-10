// MCP tool surface: the twenty domain tools (design D1/D2), registered
// from the catalog plus the two local tools (wowf_follow, wowf_status).
// Every handler validates with the full schema (WowfError results, not
// protocol errors), builds a RequestSpec from the catalog entry, and
// returns the upstream JSON verbatim as text content.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ZodRawShape } from "zod";
import {
  argsKindOf,
  CATALOG,
  characterSlug,
  fillPath,
  guildSlug,
  isSearchable,
  type ResourceEntry,
  resourceEntry,
  type ToolEntry,
  type ToolName,
  toolEntry,
} from "./catalog.ts";
import { type Config, type Locale, REGIONS, type Region } from "./config.ts";
import { TOOL_DESCRIPTIONS } from "./descriptions.ts";
import { toErrorResult, WowfError } from "./errors.ts";
import {
  hasSearchParams,
  type ParsedAccountArgs,
  type ParsedAuctionsArgs,
  type ParsedCharacterArgs,
  type ParsedGuildArgs,
  type ParsedToolArgs,
  parseAccountArgs,
  parseAuctionsArgs,
  parseCharacterArgs,
  parseFollowArgs,
  parseGuildArgs,
  parseToolArgs,
} from "./params.ts";
import {
  accountInputShape,
  auctionsInputShape,
  characterInputShape,
  followInputShape,
  guildInputShape,
  toolInputShape,
} from "./schemas.ts";
import {
  effectiveLocale,
  type RequestSpec,
  requestToResult,
  type TextResult,
  toTextResult,
  Upstream,
} from "./upstream.ts";
import { VERSION } from "./version.ts";

export const SERVER_NAME = "wowf";
export const SERVER_INSTRUCTIONS =
  "WoW Forever data from Blizzard's Battle.net API: game data, rulesets and auction houses, public character and guild profiles, and account collections. Pass an id for a detail record; omit it for the index, or use search parameters where the resource supports search. Results are verbatim JSON from the Blizzard API.";

export const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export interface CreateServerDeps {
  /** Structural upstream so tests can inject a fake without subclassing. */
  upstream?: Pick<Upstream, "request" | "requestUrl">;
}

function detailTemplate(entry: ResourceEntry): string {
  if (entry.detailPath === undefined) {
    throw new WowfError(
      "validation",
      `No endpoint for resource "${entry.resource}": pass an id or search parameters.`,
    );
  }
  return entry.detailPath;
}

/**
 * Builds the catalog-driven RequestSpec for one validated generic call:
 * detail when an id is present, search when search parameters are given
 * (or the resource has no index), otherwise the index. Search `name`
 * maps to the `name.<effectiveLocale>` filter; `fields` merge underneath.
 */
export function buildRequestSpec(
  tool: ToolName,
  parsed: ParsedToolArgs,
  config: Config,
): RequestSpec {
  const entry: ResourceEntry = resourceEntry(tool, parsed.resource);
  const template = selectTemplate(entry, parsed);
  const query =
    template === entry.searchPath && entry.searchPath !== undefined
      ? searchQuery(parsed, config)
      : {};
  const values: Record<string, string | number> = {};
  if (parsed.id !== undefined) values.id = parsed.id;
  if (parsed.sub_id !== undefined) values.sub_id = parsed.sub_id;
  return {
    path: fillPath(template, values),
    query,
    namespace: entry.namespace,
    auth: entry.auth ?? "app",
    region: parsed.region,
    locale: parsed.locale,
    hintKey: `${tool}:${parsed.resource}`,
  };
}

function selectTemplate(entry: ResourceEntry, parsed: ParsedToolArgs): string {
  if (parsed.id !== undefined && entry.detailPath !== undefined) return entry.detailPath;
  if (isSearchable(entry) && (hasSearchParams(parsed) || entry.indexPath === undefined)) {
    // isSearchable guarantees searchPath is set.
    return entry.searchPath ?? "";
  }
  if (entry.indexPath !== undefined) return entry.indexPath;
  // Unreachable: parseToolArgs rejects calls with no usable mode.
  throw new WowfError(
    "validation",
    `No endpoint for resource "${entry.resource}": pass an id or search parameters.`,
  );
}

function searchQuery(parsed: ParsedToolArgs, config: Config): Record<string, string | number> {
  const query: Record<string, string | number> = { ...parsed.fields };
  if (parsed.name !== undefined) {
    query[`name.${effectiveLocale(config, parsed.region, parsed.locale)}`] = parsed.name;
  }
  if (parsed.order_by !== undefined) query.orderby = parsed.order_by;
  if (parsed.page !== undefined) query._page = parsed.page;
  if (parsed.page_size !== undefined) query._pageSize = parsed.page_size;
  return query;
}

export function buildAuctionsSpec(parsed: ParsedAuctionsArgs): RequestSpec {
  const entry = resourceEntry("wowf_auctions", parsed.resource);
  const values: Record<string, string | number> = { ruleset_id: parsed.ruleset_id };
  if (parsed.house_id !== undefined) values.house_id = parsed.house_id;
  return {
    path: fillPath(detailTemplate(entry), values),
    query: {},
    namespace: entry.namespace,
    auth: entry.auth ?? "app",
    region: parsed.region,
    locale: parsed.locale,
    hintKey: `wowf_auctions:${parsed.resource}`,
  };
}

export function buildCharacterSpec(parsed: ParsedCharacterArgs): RequestSpec {
  const entry = resourceEntry("wowf_character", parsed.section);
  return {
    path: fillPath(detailTemplate(entry), { slug: characterSlug(parsed.name, parsed.surname) }),
    query: {},
    namespace: entry.namespace,
    auth: entry.auth ?? "app",
    region: parsed.region,
    locale: parsed.locale,
    hintKey: `wowf_character:${parsed.section}`,
  };
}

export function buildGuildSpec(parsed: ParsedGuildArgs): RequestSpec {
  const entry = resourceEntry("wowf_guild", parsed.section);
  return {
    path: fillPath(detailTemplate(entry), { slug: guildSlug(parsed.slug) }),
    query: {},
    namespace: entry.namespace,
    auth: entry.auth ?? "app",
    region: parsed.region,
    locale: parsed.locale,
    hintKey: `wowf_guild:${parsed.section}`,
  };
}

export function buildAccountSpec(parsed: ParsedAccountArgs): RequestSpec {
  const entry = resourceEntry("wowf_account", parsed.section);
  return {
    path: fillPath(detailTemplate(entry)),
    query: {},
    namespace: entry.namespace,
    auth: entry.auth ?? "app",
    region: parsed.region,
    locale: parsed.locale,
    hintKey: `wowf_account:${parsed.section}`,
  };
}

export interface StatusPayload {
  server: string;
  version: string;
  region: Region;
  locale: Locale;
  static_version: string | null;
  credentials_configured: boolean;
  user_token_configured: boolean;
  supported_regions: readonly Region[];
  unsupported_regions: readonly ["cn"];
}

/** Local status (no upstream call exists on this path): booleans only, never values. */
export function statusPayload(config: Config): StatusPayload {
  return {
    server: SERVER_NAME,
    version: VERSION,
    region: config.region,
    locale: effectiveLocale(config),
    static_version: config.staticVersion ?? null,
    credentials_configured:
      config.clientId.trim().length > 0 && config.clientSecret.trim().length > 0,
    user_token_configured: config.userToken !== undefined,
    supported_regions: REGIONS,
    unsupported_regions: ["cn"],
  };
}

function inputShapeFor(tool: ToolEntry): ZodRawShape {
  switch (argsKindOf(tool)) {
    case "auctions":
      return auctionsInputShape();
    case "character":
      return characterInputShape();
    case "guild":
      return guildInputShape();
    case "account":
      return accountInputShape();
    default:
      return toolInputShape(toolEntry(tool.tool));
  }
}

/** Builds the MCP server: registration only, no transport. */
export function createServer(config: Config, deps: CreateServerDeps = {}): McpServer {
  const upstream: Pick<Upstream, "request" | "requestUrl"> = deps.upstream ?? new Upstream(config);
  const server = new McpServer(
    { name: SERVER_NAME, version: VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );

  const run = async (build: () => RequestSpec): Promise<TextResult> => {
    try {
      return await requestToResult(upstream, build());
    } catch (error) {
      return toErrorResult(error);
    }
  };

  for (const tool of CATALOG) {
    let handler: (args: Record<string, unknown>) => Promise<TextResult>;
    switch (argsKindOf(tool)) {
      case "auctions":
        handler = (args) => run(() => buildAuctionsSpec(parseAuctionsArgs(args)));
        break;
      case "character":
        handler = (args) => run(() => buildCharacterSpec(parseCharacterArgs(args)));
        break;
      case "guild":
        handler = (args) => run(() => buildGuildSpec(parseGuildArgs(args)));
        break;
      case "account":
        handler = (args) => run(() => buildAccountSpec(parseAccountArgs(args)));
        break;
      default:
        handler = (args) =>
          run(() => buildRequestSpec(tool.tool, parseToolArgs(tool.tool, args), config));
    }
    server.registerTool(
      tool.tool,
      {
        description: TOOL_DESCRIPTIONS[tool.tool],
        inputSchema: inputShapeFor(tool),
        annotations: READ_ONLY_ANNOTATIONS,
      },
      handler,
    );
  }

  server.registerTool(
    "wowf_follow",
    {
      description: TOOL_DESCRIPTIONS.wowf_follow,
      inputSchema: followInputShape(),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args: Record<string, unknown>): Promise<TextResult> => {
      try {
        const parsed = parseFollowArgs(args);
        const body = await upstream.requestUrl(parsed.href, {
          region: parsed.region,
          locale: parsed.locale,
        });
        return toTextResult(body);
      } catch (error) {
        return toErrorResult(error);
      }
    },
  );

  server.registerTool(
    "wowf_status",
    { description: TOOL_DESCRIPTIONS.wowf_status, annotations: READ_ONLY_ANNOTATIONS },
    async (): Promise<TextResult> => toTextResult(statusPayload(config)),
  );

  return server;
}
