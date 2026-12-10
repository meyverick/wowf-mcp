// MCP tool surface: the fourteen game-data and ruleset tools of this
// wave, registered from the catalog (design D1/D2). Every handler
// validates with the full schema (WowfError results, not protocol
// errors), builds a RequestSpec from the catalog entry, and returns
// the upstream JSON verbatim as text content.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import {
  CATALOG,
  fillPath,
  isSearchable,
  type ResourceEntry,
  resourceEntry,
  type ToolName,
  toolEntry,
} from "./catalog.ts";
import type { Config } from "./config.ts";
import { TOOL_DESCRIPTIONS } from "./descriptions.ts";
import { toErrorResult, WowfError } from "./errors.ts";
import { hasSearchParams, type ParsedToolArgs, parseToolArgs } from "./params.ts";
import { toolInputShape } from "./schemas.ts";
import {
  effectiveLocale,
  type RequestSpec,
  requestToResult,
  type TextResult,
  Upstream,
} from "./upstream.ts";
import { VERSION } from "./version.ts";

export const SERVER_NAME = "wowf";
export const SERVER_INSTRUCTIONS =
  "WoW Forever data from Blizzard's Battle.net API: game data (items, appearances, spells, creatures, quests, professions, classes, talents, collectibles, achievements, reputations, journal, media) and rulesets/regions. Pass an id for a detail record; omit it for the index, or use search parameters where the resource supports search. Results are verbatim JSON from the Blizzard API.";

export const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export interface CreateServerDeps {
  /** Structural upstream so tests can inject a fake without subclassing. */
  upstream?: Pick<Upstream, "request">;
}

/**
 * Builds the catalog-driven RequestSpec for one validated call: detail
 * when an id is present, search when search parameters are given (or
 * the resource has no index), otherwise the index. Search `name` maps
 * to the `name.<effectiveLocale>` filter; `fields` merge underneath it.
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
  return {
    path: fillPath(template, parsed.id, parsed.sub_id),
    query,
    namespace: entry.namespace,
    auth: "app",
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

/** Builds the MCP server: registration only, no transport. */
export function createServer(config: Config, deps: CreateServerDeps = {}): McpServer {
  const upstream: Pick<Upstream, "request"> = deps.upstream ?? new Upstream(config);
  const server = new McpServer(
    { name: SERVER_NAME, version: VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );

  for (const tool of CATALOG) {
    const handler = async (args: Record<string, unknown>): Promise<TextResult> => {
      try {
        const parsed = parseToolArgs(tool.tool, args);
        return await requestToResult(upstream, buildRequestSpec(tool.tool, parsed, config));
      } catch (error) {
        return toErrorResult(error);
      }
    };
    server.registerTool(
      tool.tool,
      {
        description: TOOL_DESCRIPTIONS[tool.tool],
        inputSchema: toolInputShape(toolEntry(tool.tool)),
        annotations: READ_ONLY_ANNOTATIONS,
      },
      handler,
    );
  }
  return server;
}
