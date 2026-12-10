---
okf_version: "0.2"
type: WikiPage
title: "Module Wiki — Curriculum Map"
tier: beginner
generated: { by: "agent/pi", at: 2026-12-10T00:00:00Z }
sources: [{ id: catalog, resource: ../src/catalog.ts }, { id: manifest, resource: ../package.json }, { id: reference-basics, resource: ../../../references/blizzard-api/docs/content/02-forever/01-basics.md }, { id: design, resource: ../../../openspec/changes/add-wowf-mcp/design.md }]
status: stable
stale_after: 2027-12-10
---

# Module Wiki — Curriculum Map

The software is one program with twenty ways to ask Blizzard's official API for World of Warcraft:
Forever data. Work down the tiers and stop when your question is answered.

| Tier | Page | What you get |
| --- | --- | --- |
| Beginner | [01-getting-started](01-getting-started.md) | A Battle.net API client, an install, and a working assistant in five minutes |
| Practitioner | [02-guides-and-workflows](02-guides-and-workflows.md) | The full catalogue of twenty tools, search, characters, guilds, auctions, account access, region and locale, errors |
| Advanced | [03-architecture-and-internals](03-architecture-and-internals.md) | Request pipeline, governor, cache, retry policy, telemetry and secret hygiene |
| Master | [04-mastery-and-extension](04-mastery-and-extension.md) | Development commands, the live smoke script, adding an endpoint, release pipeline, failure matrix |

## Decisions on Record

- [0001 — Domain tools over one tool per endpoint](adr/0001-domain-tools-over-endpoint-per-tool.md)
- [0002 — User token supplied through the environment](adr/0002-user-token-from-environment.md)

## Live Verification Status

The first live run against Blizzard (task 7.2 of the change that introduced this server) is still
pending. Until it passes, every claim in this wiki about live Blizzard behaviour — why a lookup
returns 404, which indexes are empty, whether auction houses are shared between rulesets, which
regions Blizzard serves, or when a character becomes visible — is labelled per the reference notes
(checked 2026-12-01); not yet verified live by this project. The pending run and its verdicts are
described in [04-mastery-and-extension](04-mastery-and-extension.md).

## The One Thing to Remember

Data comes from Blizzard Entertainment's Battle.net API. This project is not affiliated with or
endorsed by Blizzard Entertainment. Say so wherever you republish what the server returns, and
never print the client secret or a user token — the server itself never does.

## What This Program Is Not

It is not a copy of the game database, not a cache you can query offline, and not a server with a
port to open. There is no daemon to supervise and no state that outlives the process beyond a
one-minute memory of recent answers. It asks Blizzard, passes the answer through, and forgets —
by design. It also does not log you in: account access needs a user token you supply yourself
(see [02-guides-and-workflows](02-guides-and-workflows.md)).
