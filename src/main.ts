#!/usr/bin/env bun

// CLI entrypoint: resolve argv + env, then start the stdio transport.
// MCP owns stdout, so every diagnostic here goes to stderr.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { resolveConfig } from "./config.ts";
import { createServer } from "./server.ts";

async function main(argv: string[]): Promise<number> {
  const resolved = resolveConfig(argv, process.env);
  if (!resolved.ok) {
    if (resolved.action === "help" || resolved.action === "version") {
      process.stdout.write(resolved.message);
      return 0;
    }
    console.error(resolved.message);
    return 1;
  }

  const server = createServer(resolved.config);
  await server.connect(new StdioServerTransport());
  return 0;
}

if (import.meta.main) {
  const code = await main(Bun.argv.slice(2));
  // The transport keeps the process alive while connected; only standalone
  // exits (help, version, configuration failures) reach this point.
  if (code !== 0) process.exitCode = code;
}
