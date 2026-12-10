---
okf_version: "0.2"
type: WikiPage
title: "Module Wiki — Curriculum Map"
tier: beginner
generated: { by: "agent/pi", at: 2026-12-10T00:00:00Z }
sources: [{ id: catalog, resource: ../src/catalog.ts }, { id: manifest, resource: ../package.json }, { id: reference-basics, resource: ../../../references/blizzard-api/docs/content/02-forever/01-basics.md }, { id: design, resource: ../../../openspec/changes/archive/2026-12-10-add-wowf-mcp/design.md }]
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

The first live run (task 7.2 of the change that introduced this server, EU app-token scope) ran on
2026-12-10 against the real Blizzard API in region EU with app credentials and no user token:
134 probes — 119 OK, 8 DOC-404, 0 UNEXPECTED, 7 SKIP. A second, full run the same day supplied a
user token as well: 134 probes — 126 OK, 8 DOC-404, 0 UNEXPECTED, 0 SKIP. Verified live on
2026-12-10 (EU, app token): character endpoints for a real character (all 26 sections returned
200 except `hunter_pets`, 404 for a character who is not a hunter), guild lookup by slug alone (all
four sections returned 200 for a real guild), the empty heirloom, pet-ability and journal indexes,
the unpinned static namespace, auction houses, auctions and commodities, and characters
reachable by name and surname with no realm. Verified live on 2026-12-10 (EU, user token): all
seven account sections — summary, collections, heirlooms, mounts, pets, toys and transmogs —
returned 200. Still unverified: the US, KR and TW regions (only EU was run), China, the
level-10-after-logout and privacy-setting causes of character invisibility, media lag, shared
auction houses across rulesets, localized names being `null` outside English, realm endpoints
not being served, many items missing from Forever data, and the user-token expiry /
`user_token_invalid` path against the real API (each per the reference notes (checked
2026-12-01); not verified live). Task 7.2 is done for the EU app-token scope; the full run with a
user token closes the account gap, and other regions remain a documented follow-up. To
reproduce: set `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` (optionally `BLIZZARD_REGION`,
`BLIZZARD_LOCALE`, `WOWF_LIVE_CHARACTER` as `'name surname'`, `WOWF_LIVE_GUILD` as a slug, and
`BLIZZARD_USER_TOKEN` for the account section), run `bun run live`, and add `--json <file>` to
write the rows and summary as JSON. Rows carry tool, resource, status, verdict and `note`
(`discovered-id` | `empty-index` | `fallback-id`; JSON rows also carry `path`). `DOC-404` means
a hinted 404 that is documented behaviour — in both runs, the empty-index details and
`hunter_pets` for a non-hunter. The run, its columns and its verdicts are described in
[04-mastery-and-extension](04-mastery-and-extension.md).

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
