---
okf_version: "0.2"
type: WikiPage
title: "Mastery and Extension"
tier: master
generated: { by: "agent/pi", at: 2026-12-10T00:00:00Z }
sources: [{ id: manifest, resource: ../package.json }, { id: catalog, resource: ../src/catalog.ts }, { id: live, resource: ../test/live/live.ts }, { id: release, resource: ../.github/workflows/release.yml }, { id: reference-paths, resource: ../test/fixtures/reference-paths.ts }]
status: stable
stale_after: 2027-12-10
---

# Mastery and Extension

## Working on the Server

All commands run in the repository root. Bun is the only toolchain; there is no compile step to
wait for.

| Command | What it does |
| --- | --- |
| `bun install` | installs the dependency tree (add `--frozen-lockfile` to install exactly the locked tree) |
| `bun test` | the whole offline suite: catalog contract, request shapes, units, stdio transport |
| `bunx biome check .` | formatting and linting, including the stdout discipline rule |
| `bunx tsc --noEmit` | type checks source and tests |
| `bun src/main.ts --version` | runs the entrypoint without installing anything; `--help` works the same way |
| `bun build src/main.ts --target=bun` | proves the module graph bundles; publishing uses the source directly |
| `bun run live` | the live smoke script against Blizzard's real API (below) — not part of `bun test` |

`scripts/check.sh --quick` runs the format, lint, type, test and bundle lanes plus the
documentation slot and stops before the clean-clone and smoke slots; `scripts/check.sh` runs all
six.

## The Live Smoke Script

`bun run live` walks every catalog entry through the real catalog, spec-builder and upstream code
path and prints a status table: one row per probe with its tool, resource, HTTP status, verdict
and `note` column, then a summary line (JSON rows also carry the request `path`). It refuses to run without `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET`
(exit 2, zero requests made); `BLIZZARD_USER_TOKEN` is optional and only enables the account
section. `BLIZZARD_REGION`, `BLIZZARD_LOCALE` and the test-only `BLIZZARD_BASE_URL` /
`BLIZZARD_OAUTH_URL` overrides work as they do for the server, so the script can also run against a
local stub — which is how it is tested offline.

Two environment variables choose real subjects for the profile sections:

| Variable | Effect when set |
| --- | --- |
| `WOWF_LIVE_CHARACTER` | a character as two words, e.g. `'name surname'`; every character section is probed for it. Without it, character sections are `SKIP`. |
| `WOWF_LIVE_GUILD` | a guild slug; every guild section is probed for it. Without it, guild sections are `SKIP`. |

Sample ids for detail probes come from each resource's index when one exists, falling back to
built-in samples. Every row's `note` names where its detail id came from: `discovered-id` (taken
from the resource's own index/search or a parent record), `empty-index` (the source answered but
yielded no id, so the detail probe used a fallback id against a known-empty index) or
`fallback-id` (nothing discoverable, so a built-in sample id was used — a `DOC-404` there reads
as a probe limit, not a proven gap, whereas a `DOC-404` on a `discovered-id` reads as a genuine
gap). Index, search and `SKIP` rows carry the neutral `discovered-id` default. An optional `--json <file>` argument also writes the rows and summary as JSON.

The verdicts mean:

| Verdict | Meaning |
| --- | --- |
| `OK` | the endpoint answered 200 through the real pipeline |
| `DOC-404` | the endpoint returned 404 *with* one of the documented Forever hints — expected for the known-empty indexes and the hunter-pet case. In the 2026-12-10 run there were eight: the seven detail probes whose indexes are empty (collectibles `pet_ability`, `pet_ability_media`, `heirloom`; journal `expansion`, `instance`, `instance_media`, `encounter` — all `empty-index`) and `hunter_pets` for a real character who is not a hunter. A hinted 404 is documented behaviour, not a pass on the hint's wording. |
| `UNEXPECTED` | any other failure: a 404 with no hint, a 5xx after retry, an auth or network error. Any `UNEXPECTED` row makes the script exit 1. |
| `SKIP` | the probe was not run: no character, guild or user token was supplied for that section. Skips do not fail the run, but a run full of skips proves little. |

**First live run (task 7.2, EU app-token scope — done):** on 2026-12-10, against the real
Blizzard API in region EU with app credentials and no user token, the script ran 134 probes:
119 OK, 8 DOC-404, 0 UNEXPECTED and 7 SKIP. A second, full run the same day with a user token
supplied reported 134 probes — 126 OK, 8 DOC-404, 0 UNEXPECTED and 0 SKIP: all seven
`wowf_account` sections (summary, collections, heirlooms, mounts, pets, toys and transmogs)
returned 200 — verified live on 2026-12-10 (EU, user token). The 8 DOC-404 rows were unchanged
(seven empty-index detail probes, plus `hunter_pets` for a non-hunter). All 26 character sections for a real character
returned 200 except `hunter_pets`, which returned 404 because that character is not a hunter
(expected) — so character endpoints work for a real character, characters are reachable by name
and surname with no realm, and hunter pets 404 for a non-hunter, all verified live on 2026-12-10
(EU, app token). All four guild sections returned 200 for a real guild looked up by slug alone
(guild name lowercased, spaces to hyphens, no realm) — verified live on 2026-12-10 (EU, app
token). The other seven DOC-404s are the empty indexes listed under `DOC-404` above (indexes
answered 200 with no entries) — verified live on 2026-12-10 (EU, app token). Auction houses,
auctions and commodities, rulesets, regions, and item, spell, creature, quest, profession,
class, talent, achievement, reputation and media lookups returned 200, using detail ids
discovered from search/index results rather than fixed samples — verified live on 2026-12-10
(EU, app token). The unpinned static namespace worked: static data answered to
`static-forever-{region}` requests (response self-links carried
`static-1.60.1_70399-forever-eu`), alongside `dynamic-forever-{region}` and
`profile-forever-{region}`. Same-day spot checks: item `19019` returned 200, while the fixed
sample spell `133` and spell media `1` returned 404 (those sample ids are not served; the run's
discovered spell and media ids returned 200). Still unverified: the US, KR and TW
regions (only EU was run), China, the level-10-after-logout and "Community Sites and Apps"
privacy causes of character invisibility, media lag, shared auction houses across rulesets,
localized names being `null` outside English, realm endpoints not being served, many items
missing from Forever data, and the user-token expiry / `user_token_invalid` path against the
real API (each per the reference notes (checked 2026-12-01); not verified live). Other regions
remain a documented follow-up. To reproduce the EU app-token run: set
`BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET`, optionally `BLIZZARD_REGION` (default `eu`)
and `BLIZZARD_LOCALE`, set `WOWF_LIVE_CHARACTER` to `'name surname'` and `WOWF_LIVE_GUILD` to a
guild slug for the profile sections (add `BLIZZARD_USER_TOKEN` to include the account section),
then run `bun run live`, adding `--json <file>` to also write the rows and summary as JSON.

## Adding an Endpoint

The endpoint surface is data. To add or fix one:

1. Add a `ResourceEntry` in `src/catalog.ts` under its domain tool: `resource` name, namespace kind
   (`static`, `dynamic` or `profile`), identity kind (`none`, `id`, `id+sub_id` or `string-id`),
   and the detail/index/search path templates. Registration, schemas and the selector enum follow
   from this one entry. If the tool's argument model truly differs, that is a deliberate, reviewed
   change to `src/params.ts` and `src/schemas.ts` — not a catalog edit.
2. Name the new selector value in the tool's description in `src/descriptions.ts`. A test pins
   that every selector value in the catalog appears in its tool's description, so the docs clients
   read cannot drift from the table.
3. Add the path to the contract fixture (`test/fixtures/reference-paths.ts`), which pins the
   expected path list extracted from the reference client. The contract test fails on any missing
   or extra path, in either direction.
4. Extend the request-shape expectations if the new entry has custom behaviour, and run
   `bun test`, `bunx biome check .` and `bunx tsc --noEmit`. A URL typo then fails in review
   instead of surfacing as a user's 404.

Only Forever-and-universal endpoints belong in the catalog. Retail-only, Classic-only and other
games' endpoints stay out, however tempting the neighbouring code makes them look.

## Release Pipeline

A tag push (`v*`, e.g. `v0.1.0`) is the only trigger, and the whole release is one job on one
runner. The package publishes its source — `bin` points at `src/main.ts` — so there is no platform
matrix, no archive and no checksum file: what the tag holds is what npm receives. The job installs
the locked tree, runs Biome, the type check and the test suite, then publishes with `--provenance`,
which uses the workflow's `id-token: write` permission to attest that this artifact was built from
this commit by this workflow.

Tags and publishing happen only when the maintainer asks for them, and the first release waits for
the live run above to pass — for the EU app-token scope it did, on 2026-12-10 with zero
UNEXPECTED rows — whereas a tag that predates a path fix would publish the bug with provenance
attached. Never re-publish a tag — the integrity hash and the attestation both describe one
artifact. Versions follow `MAJOR.MINOR.PATCH`, and the version the server reports is read from
`package.json`, so the changelog, the tag and `wowf_status` all agree by construction.

## Failure Matrix

| Symptom | Cause | Move |
| --- | --- | --- |
| Exits immediately naming `BLIZZARD_CLIENT_ID` / `BLIZZARD_CLIENT_SECRET` | one or both credentials missing or blank | supply both (argument wins over environment) and restart the client |
| `unsupported region "cn"` | region set to `cn`, at startup or per call | use `us`, `eu`, `kr` or `tw`; `cn` needs its own API client |
| `validation` naming a locale | unknown locale value | pick from the accepted list in [01-getting-started](01-getting-started.md) |
| `validation` naming `id` or a search parameter | detail and search mixed, or an identity missing where a resource has no index | pass `id` *or* search parameters, and check the resource's mode in [02-guides-and-workflows](02-guides-and-workflows.md) |
| `unauthorized` | client ID/secret rejected, or the app token rejected again after one refresh | check the pair identifies a valid Battle.net API client registered at develop.battle.net |
| `user_token_missing` | account section called with no user token | set `BLIZZARD_USER_TOKEN` or pass `--user-token` |
| `user_token_invalid` | user token rejected; user tokens expire after about a day (the expiry rejection path itself is per the reference notes; not verified live against the real API) | obtain a fresh one outside this server (Blizzard's OAuth authorization-code flow — see [02-guides-and-workflows](02-guides-and-workflows.md)) and restart with it |
| `not_found` on a character | below level 10, not logged out since creation, or hidden by the "Community Sites and Apps" privacy setting — per the reference notes (checked 2026-12-01); not verified live | read the hint; try again after a logout |
| `not_found` on `hunter_pets` | the character is not a hunter — verified live on 2026-12-10 (EU, app token): for a real character who is not a hunter this section returned 404 | that section exists only for hunters |
| `not_found` on character `media` | media lags the profile — per the reference notes (checked 2026-12-01); not verified live | retry later |
| `not_found` on a guild | guilds are looked up by slug alone, no realm — verified live on 2026-12-10 (EU, app token): all four guild sections returned 200 for a real guild by slug | pass the normalised guild name slug |
| `not_found` on an index detail | the index is empty — verified live on 2026-12-10 (EU, app token) for the heirloom, pet-ability and journal indexes (200 with no entries; detail probes `DOC-404` / `empty-index`) | the hint says so; there are no records to fetch |
| `rate_limit` | Blizzard's limit hit; the `Retry-After` wait was over 10 seconds or repeated | wait the stated interval, then retry; the local governor already paces at 20/s |
| `upstream` (5xx) | Blizzard server error twice in a row | retry later; not a request problem |
| `timeout` / `network` | no answer in 15 seconds, or the connection failed | check connectivity and the region; retry |
| `wowf_follow` refuses the link | non-https scheme, foreign host, userinfo, non-standard port, or a missing namespace | follow only `href`s returned in earlier results, on the effective region's host |
| Client reports the command is missing | `bunx` not on the client's `PATH` | use Bun's absolute path for that client only |

## Where the Next Improvement Belongs

A new data area is a new catalog entry under an existing domain tool — not a twenty-first tool and
not a raw request escape hatch. A new failure class belongs in the classifier in `src/upstream.ts`
and the code list in `src/errors.ts`, not in prose repeated at each call site. A new live-behaviour
fact belongs in the live run's record first, and only then in the hints and this wiki. Reach for
structure only when a second case proves it is the same problem.
