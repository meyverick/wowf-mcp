// Live smoke run (task 7.1): walks every catalog endpoint through the
// real Upstream + catalog + spec-builder code path and prints a status
// table. Run with `bun run live`; it is NOT part of `bun test`.
//
// Requires BLIZZARD_CLIENT_ID + BLIZZARD_CLIENT_SECRET (exit 2, zero
// requests, when missing). Optional: BLIZZARD_USER_TOKEN (account
// section is SKIPped without it), BLIZZARD_REGION / BLIZZARD_LOCALE /
// BLIZZARD_BASE_URL / BLIZZARD_OAUTH_URL (via resolveConfig, so a local
// stub can stand in for Blizzard), WOWF_LIVE_CHARACTER='name surname'
// and WOWF_LIVE_GUILD='slug' (character/guild sections are SKIPped
// without them), and `--json <file>` to also write rows as JSON.
// Exits 1 when any probe is UNEXPECTED (a failure that is neither a
// success nor a hinted 404).

import { argsKindOf, CATALOG, type ResourceEntry, type ToolEntry } from "../../src/catalog.ts";
import { resolveConfig } from "../../src/config.ts";
import { WowfError } from "../../src/errors.ts";
import type { ParsedToolArgs } from "../../src/params.ts";
import {
  buildAccountSpec,
  buildAuctionsSpec,
  buildCharacterSpec,
  buildGuildSpec,
  buildRequestSpec,
} from "../../src/server.ts";
import { type RequestSpec, Upstream } from "../../src/upstream.ts";

type Verdict = "OK" | "DOC-404" | "UNEXPECTED" | "SKIP";

interface Row {
  tool: string;
  resource: string;
  status: number;
  verdict: Verdict;
}

interface Summary {
  ok: number;
  doc404: number;
  unexpected: number;
  skip: number;
  total: number;
}

/** Built-in fallback ids when an index yields none (tool:resource). */
const SAMPLE_IDS: Record<string, number | string> = {
  "wowf_items:item": 19019,
  "wowf_spells:spell": 133,
  "wowf_appearances:slot": "HEAD",
  "wowf_reputations:faction": "1",
  "wowf_reputations:tiers": "1",
};

function sampleId(tool: string, entry: ResourceEntry): number | string {
  return SAMPLE_IDS[`${tool}:${entry.resource}`] ?? (entry.identity === "string-id" ? "1" : 1);
}

/** First `id` (number or string) found depth-first in an index body. */
function findFirstId(value: unknown): number | string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findFirstId(item);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record.id === "number" || typeof record.id === "string") {
      return record.id;
    }
    for (const nested of Object.values(record)) {
      const found = findFirstId(nested);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

async function main(argv: string[]): Promise<number> {
  let jsonFile: string | undefined;
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json") {
      const next = argv[i + 1];
      if (next === undefined) {
        process.stderr.write("live: --json requires a file path\n");
        return 2;
      }
      jsonFile = next;
      i += 1;
    } else {
      rest.push(argv[i] ?? "");
    }
  }

  const resolved = resolveConfig(rest, process.env);
  if (!resolved.ok) {
    if (resolved.action === "help" || resolved.action === "version") {
      process.stdout.write(resolved.message);
      return 0;
    }
    process.stderr.write(`${resolved.message}\n`);
    return 2;
  }
  const config = resolved.config;
  const upstream = new Upstream(config);
  const rows: Row[] = [];

  const probe = async (tool: string, label: string, spec: RequestSpec): Promise<unknown> => {
    try {
      const body = await upstream.request(spec);
      rows.push({ tool, resource: label, status: 200, verdict: "OK" });
      return body;
    } catch (error) {
      if (error instanceof WowfError) {
        const status = error.status ?? 0;
        const verdict: Verdict =
          status === 404 && error.hint !== undefined ? "DOC-404" : "UNEXPECTED";
        rows.push({ tool, resource: label, status, verdict });
      } else {
        rows.push({ tool, resource: label, status: 0, verdict: "UNEXPECTED" });
      }
      return undefined;
    }
  };

  const skip = (tool: string, label: string): void => {
    rows.push({ tool, resource: label, status: 0, verdict: "SKIP" });
  };

  const walkGeneric = async (tool: ToolEntry, entry: ResourceEntry): Promise<void> => {
    let foundId: number | string | undefined;
    if (entry.indexPath !== undefined) {
      const indexBody = await probe(
        tool.tool,
        `${entry.resource}#index`,
        buildRequestSpec(tool.tool, { resource: entry.resource }, config),
      );
      foundId = findFirstId(indexBody);
      if (
        tool.tool === "wowf_rulesets" &&
        entry.resource === "ruleset" &&
        typeof foundId === "number"
      ) {
        rulesetId = foundId;
      }
    }
    if (entry.detailPath !== undefined) {
      const fallback = sampleId(tool.tool, entry);
      const detailId =
        foundId === undefined
          ? fallback
          : entry.identity === "string-id"
            ? String(foundId)
            : foundId;
      const args: ParsedToolArgs = {
        resource: entry.resource,
        id: detailId,
        ...(entry.identity === "id+sub_id" ? { sub_id: 1 } : {}),
      };
      await probe(tool.tool, `${entry.resource}#detail`, buildRequestSpec(tool.tool, args, config));
    }
    if (entry.searchPath !== undefined) {
      await probe(
        tool.tool,
        `${entry.resource}#search`,
        buildRequestSpec(tool.tool, { resource: entry.resource, page: 1 }, config),
      );
    }
  };

  let rulesetId: number | undefined;
  const walkAuctions = async (): Promise<void> => {
    const rid = rulesetId ?? 1;
    const housesBody = await probe(
      "wowf_auctions",
      "houses",
      buildAuctionsSpec({ resource: "houses", ruleset_id: rid }),
    );
    const foundHouse = findFirstId(housesBody);
    const houseId = typeof foundHouse === "number" ? foundHouse : 1;
    await probe(
      "wowf_auctions",
      "auctions",
      buildAuctionsSpec({ resource: "auctions", ruleset_id: rid, house_id: houseId }),
    );
    await probe(
      "wowf_auctions",
      "commodities",
      buildAuctionsSpec({ resource: "commodities", ruleset_id: rid, house_id: houseId }),
    );
  };

  const characterEnv = process.env.WOWF_LIVE_CHARACTER?.trim();
  const characterParts =
    characterEnv === undefined || characterEnv.length === 0 ? undefined : characterEnv.split(/\s+/);
  const liveCharacter =
    characterParts !== undefined && characterParts.length >= 2
      ? { name: characterParts[0] ?? "", surname: characterParts.slice(1).join(" ") }
      : undefined;
  const liveGuild = process.env.WOWF_LIVE_GUILD?.trim() || undefined;

  for (const tool of CATALOG) {
    switch (argsKindOf(tool)) {
      case "auctions":
        await walkAuctions();
        break;
      case "character":
        for (const entry of tool.resources) {
          if (liveCharacter === undefined) {
            skip(tool.tool, entry.resource);
          } else {
            await probe(
              tool.tool,
              entry.resource,
              buildCharacterSpec({ ...liveCharacter, section: entry.resource }),
            );
          }
        }
        break;
      case "guild":
        for (const entry of tool.resources) {
          if (liveGuild === undefined) {
            skip(tool.tool, entry.resource);
          } else {
            await probe(
              tool.tool,
              entry.resource,
              buildGuildSpec({ slug: liveGuild, section: entry.resource }),
            );
          }
        }
        break;
      case "account":
        for (const entry of tool.resources) {
          if (config.userToken === undefined) {
            skip(tool.tool, entry.resource);
          } else {
            await probe(tool.tool, entry.resource, buildAccountSpec({ section: entry.resource }));
          }
        }
        break;
      default:
        for (const entry of tool.resources) {
          await walkGeneric(tool, entry);
        }
    }
  }

  const summary: Summary = {
    ok: rows.filter((r) => r.verdict === "OK").length,
    doc404: rows.filter((r) => r.verdict === "DOC-404").length,
    unexpected: rows.filter((r) => r.verdict === "UNEXPECTED").length,
    skip: rows.filter((r) => r.verdict === "SKIP").length,
    total: rows.length,
  };

  const lines = ["tool\tresource\tstatus\tverdict"];
  for (const row of rows) {
    lines.push(`${row.tool}\t${row.resource}\t${row.status}\t${row.verdict}`);
  }
  lines.push(
    `summary: ${summary.total} probes, ${summary.ok} OK, ${summary.doc404} DOC-404, ${summary.unexpected} UNEXPECTED, ${summary.skip} SKIP`,
  );
  process.stdout.write(`${lines.join("\n")}\n`);

  if (jsonFile !== undefined) {
    await Bun.write(jsonFile, `${JSON.stringify({ rows, summary }, null, 2)}\n`);
  }

  return summary.unexpected > 0 ? 1 : 0;
}

if (import.meta.main) {
  process.exitCode = await main(Bun.argv.slice(2));
}
