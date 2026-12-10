---
okf_version: "0.2"
type: ArchitectureDecisionRecord
title: "0001 — Domain Tools Over One Tool Per Endpoint"
tier: master
generated: { by: "agent/pi", at: 2026-12-10T00:00:00Z }
sources: [{ id: catalog, resource: ../../src/catalog.ts }, { id: design, resource: ../../../../openspec/changes/archive/2026-12-10-add-wowf-mcp/design.md }, { id: reference-basics, resource: ../../../../references/blizzard-api/docs/content/02-forever/01-basics.md }]
status: stable
stale_after: 2027-12-10
---

# 0001 — Domain Tools Over One Tool Per Endpoint

## Context

The WoW Forever surface of the Battle.net API — game data, rulesets and auctions, public character
and guild profiles, and the account profile — numbers roughly 130 endpoints. The server must expose
them to an assistant through MCP tools whose descriptions, namespaces and arguments stay correct as
Blizzard adds fields, and whose full list still fits comfortably in a client's context.

## Decision

Expose exactly 20 domain tools. The thirteen game-data tools (plus `wowf_rulesets`) select a
resource with a `resource` argument — `wowf_items` covers `item`, `class`, `subclass`, `set` and
`media`, and so on — with `id`/`sub_id` for detail mode, index fallback, and search where the
resource supports it. `wowf_character`, `wowf_guild` and `wowf_account` select a `section`;
`wowf_auctions` takes `ruleset_id` and `house_id`; `wowf_follow` and `wowf_status` are local
utilities. Every endpoint is one entry in a single data table (`src/catalog.ts`) mapping
tool → selector → path template, namespace, identity kind and auth; registration, zod schemas,
descriptions and the contract test all derive from that table. Payloads pass through verbatim —
only arguments are modelled. The reference notes behind the endpoint list were checked 2026-12-01;
the list was verified live on 2026-12-10 (EU, app token) — 119 OK, 8 DOC-404, 0 UNEXPECTED of
134 probes — with the account sections skipped for lack of a user token in that first run. A
second, full run the same day with a user token supplied verified the account sections live as
well: 126 OK, 8 DOC-404, 0 UNEXPECTED, 0 SKIP, with all seven `wowf_account` sections returning
200 — verified live on 2026-12-10 (EU, user token).

## Alternatives Considered

**One tool per endpoint (~130 tools).** Rejected: it floods the model's context with near-identical
tool definitions, most differing only in a path segment, and makes the surface brittle — every new
endpoint is a new tool clients must discover.

**A single raw request tool (`wowf_request(path)`).** Rejected: the assistant would have to know
the path, namespace, identity and search-parameter matrix from prose, so wrong namespaces and wrong
filters would surface as upstream errors rather than schema validation; and an arbitrary path is a
credential-exfiltration risk that `wowf_follow`'s host allowlist exists specifically to prevent.
`wowf_follow` covers link-chasing only, and only to the region's own API host.

**Hand-written handler per tool.** Rejected: ~130 endpoints would drift from their descriptions
and from the coverage requirements; the table-driven catalog makes a missing or extra path a
failing contract test instead of a quiet omission.

## Consequences

- The tool list stays small enough to read whole, and each description can afford to document its
  selector values, identity parameters and quirks — a test enforces that every catalog selector
  value appears in its tool's description.
- Adding or fixing an endpoint is a data change plus a contract-fixture entry, reviewed like any
  other change; no registration code moves.
- The cost sits with the caller: an assistant must pick the right domain tool, selector and mode
  (`id` vs index vs search). That trade is deliberate — validation errors name the missing or
  conflicting parameter, and the descriptions carry the mode rules.
- Retail-only, Classic-only and other games' endpoints are excluded by construction: they have no
  catalog entry, and the contract test pins the table against the Forever path list.
