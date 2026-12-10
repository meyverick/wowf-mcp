// MCP server surface: the stdio server named `wowf`. This wave registers
// no tools yet (the twenty domain tools land in later waves); the config
// is accepted now so registration can use it without changing the shape.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

import type { Config } from "./config.ts";
import { VERSION } from "./version.ts";

export const SERVER_NAME = "wowf";
export const SERVER_INSTRUCTIONS =
  "WoW Forever data from Blizzard's Battle.net API: game data, rulesets and auctions, public character and guild profiles, and account collections. Results are verbatim JSON from the Blizzard API.";

/** Builds the MCP server: registration only, no transport. */
export function createServer(config: Config): McpServer {
  // Tools are registered in later waves; config is retained for them.
  void config;
  const server = new McpServer(
    { name: SERVER_NAME, version: VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );
  // TRANSITIONAL (zero tools): the SDK installs its tools/list handler on
  // the first registerTool call, so with no tools a client listing tools
  // would get "Method not found" instead of an empty list. Register the
  // empty handler explicitly for now; remove these two lines when the
  // first tool is registered (the SDK handler would clash with this one).
  server.server.registerCapabilities({ tools: {} });
  server.server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [] }));
  return server;
}
