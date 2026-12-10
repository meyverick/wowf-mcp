---
okf_version: "0.2"
type: WikiPage
title: "Guides and Workflows"
tier: practitioner
generated: { by: "agent/pi", at: 2026-12-10T00:00:00Z }
sources: [{ id: catalog, resource: ../src/catalog.ts }, { id: descriptions, resource: ../src/descriptions.ts }, { id: config, resource: ../src/config.ts }, { id: errors, resource: ../src/errors.ts }, { id: hints, resource: ../src/hints.ts }, { id: reference-basics, resource: ../../../references/blizzard-api/docs/content/02-forever/01-basics.md }]
status: stable
stale_after: 2027-12-10
---

# Guides and Workflows

## How the Lookups Work

There are exactly twenty read-only tools. Most are *domain* tools: one tool covers a family of
resources, chosen with a `resource` selector, and the same tool answers in two modes. Give the
identity (`id`, plus `sub_id` where a resource has two identifiers) and you get one record; leave
it out and you get the resource's index — or a search, where the resource has no index. Resources
that need an identity and have no index fail validation with a message naming the missing
parameter. `wowf_character`, `wowf_guild` and `wowf_account` choose with a `section` selector
instead, and `wowf_auctions` takes `ruleset_id` (and usually `house_id`). Every tool except the
local `wowf_status` accepts optional per-call `region` and `locale` arguments. Successful results
are Blizzard's JSON verbatim, links and all.

## The Tool Catalogue

| Tool | Selector values | Identity and notes |
| --- | --- | --- |
| `wowf_items` | `resource`: `item`, `class`, `subclass`, `set`, `media` | `id` for one record; `subclass` also needs `sub_id`. Without `id`, `class` and `set` return their index and `item` is searched (it has no index). Search works on `item`. |
| `wowf_appearances` | `resource`: `appearance`, `set`, `slot` | `id` for one record; for `slot` the `id` is a string slot type (see the `slot` index for values). Without `id`, `set` and `slot` return their index and `appearance` is searched (it has no index). Search works on `appearance`. |
| `wowf_spells` | `resource`: `spell`, `media` | `id` for one spell or spell-media record. Without `id`, `spell` is searched (it has no index). Search works on `spell`. |
| `wowf_creatures` | `resource`: `creature`, `family`, `family_media`, `type`, `display_media` | `id` for one record. Without `id`, `family` and `type` return their index and `creature` is searched (it has no index). Search works on `creature`. |
| `wowf_quests` | `resource`: `quest`, `area`, `category`, `type` | `id` for one record. Without `id` each resource returns its index. |
| `wowf_professions` | `resource`: `profession`, `skill_tier`, `recipe`, `profession_media`, `recipe_media` | `id` for one record; `skill_tier` also needs `sub_id` (the skill tier within its profession). Without `id`, `profession` returns its index; `skill_tier` and `recipe` have no index and need an identity. |
| `wowf_classes` | `resource`: `class`, `class_media`, `race`, `specialization`, `specialization_media`, `power_type` | `id` for one record. Without `id`, `class`, `race`, `specialization` and `power_type` return their index. |
| `wowf_talents` | `resource`: `talent`, `tree`, `tree_nodes` | `id` for one talent. For `tree`, pass `id` (talent tree) together with `sub_id` (playable specialization) for the detail, or neither for the tree index; `tree_nodes` takes the talent tree `id` alone. |
| `wowf_collectibles` | `resource`: `mount`, `pet`, `pet_ability`, `pet_media`, `pet_ability_media`, `toy`, `heirloom`, `title` | `id` for one record. Without `id`, most resources return their index. Search works on `mount`. Heirloom and pet-ability indexes are empty — verified live on 2026-12-10 (EU, app token): their indexes answered 200 with no entries and their detail probes were `DOC-404` / `empty-index`. |
| `wowf_achievements` | `resource`: `achievement`, `category`, `media` | `id` for one record. Without `id`, `achievement` and `category` return their index. |
| `wowf_reputations` | `resource`: `faction`, `tiers` | The `id` is a string for both resources. Without `id` each returns its index. |
| `wowf_journal` | `resource`: `expansion`, `instance`, `instance_media`, `encounter` | `id` for one record. Without `id` each resource returns its index, although the expansion, instance, instance_media and encounter indexes are empty — verified live on 2026-12-10 (EU, app token): their indexes answered 200 with no entries and their detail probes were `DOC-404` / `empty-index`. Search works on `encounter`. |
| `wowf_media` | `resource`: `search`, `guild_crest`, `crest_border`, `crest_emblem` | `search` performs a media search (no arguments returns the first page); `guild_crest` is an index only and takes no `id`; `crest_border` and `crest_emblem` take an `id`. |
| `wowf_rulesets` | `resource`: `ruleset`, `region` | `id` for one ruleset or region record (dynamic namespace). Without `id` each returns its index. The `region` resource lists Blizzard region entries by numeric id — it is not the `region` argument that selects which API region to query. |
| `wowf_auctions` | `resource`: `houses`, `auctions`, `commodities` | `ruleset_id` is always required. `house_id` is also required for `auctions` and `commodities` — list `houses` first to find one. Auction houses, auctions and commodities answered 200 — verified live on 2026-12-10 (EU, app token). All rulesets currently share the same auction houses, and some houses are empty — per the reference notes (checked 2026-12-01); not verified live. |
| `wowf_character` | `section`: `profile` (default), `status`, `achievements`, `achievement_statistics`, `appearance`, `collections`, `mounts`, `pets`, `toys`, `heirlooms`, `transmogs`, `encounters`, `dungeons`, `raids`, `equipment`, `hunter_pets`, `media`, `mythic_keystone`, `professions`, `pvp_summary`, `quests`, `completed_quests`, `reputations`, `specializations`, `statistics`, `titles` | `name` and `surname` are both required and are combined into a lowercase, realmless slug. There is no realm argument. |
| `wowf_guild` | `section`: `profile` (default), `roster`, `activity`, `achievements` | `slug` is required — the guild name, normalised to lowercase with spaces as hyphens. There is no realm argument. |
| `wowf_account` | `section`: `summary` (default), `collections`, `heirlooms`, `mounts`, `pets`, `toys`, `transmogs` | No identity parameters. Requires a configured user token (below); without one the call fails and makes no request. All seven sections returned 200 — verified live on 2026-12-10 (EU, user token). |
| `wowf_follow` | — (takes `href`) | Follows an `href` returned in an earlier result. Only `https` links on the effective region's Blizzard API host are accepted; anything else is refused before any request. |
| `wowf_status` | — (no arguments) | Local only, makes no upstream request: server version, effective region and locale, pinned static version, and whether credentials and a user token are configured (booleans only, never values). |

Localized names may be `null` outside English — per the reference notes (checked 2026-12-01); not verified live.

## Searching

Search-capable resources are item, appearance, spell, creature, mount, journal encounter and media
search. Their parameters are `name`, `fields` (extra filters as key/value pairs), `order_by`,
`page` and `page_size`, which the server forwards as Blizzard's `name.<locale>` filter, `orderby`,
`_page` and `_pageSize`. The `name` filter always uses the locale the request actually runs under,
so a name searched in `de_DE` is filtered as `name.de_DE`. Passing an `id` together with search
parameters is a validation error naming the conflict — detail and search are exclusive modes, so
pick one per call.

A useful rhythm: search for a name, take an `id` from a result, then call the same tool with that
`id` for the full record.

## Characters, Guilds and Auctions

**Characters** are realmless: pass a first `name` and a `surname`, and the server builds the
lowercase `{name}-{surname}` slug itself (percent-encoded, so accented names work). There is no
realm parameter to get wrong — characters are reachable by name and surname with no realm;
verified live on 2026-12-10 (EU, app token), when all 26 character sections for a real character
returned 200 except `hunter_pets` (below). Two visibility
quirks shape most "not found" answers: characters
appear only from level 10 and after a logout, and are hidden when the player disabled "Community
Sites and Apps" in Battle.net privacy settings — per the reference notes (checked 2026-12-01); not verified live. The `hunter_pets` section exists only for hunters — verified live on
2026-12-10 (EU, app token): for a real character who is not a hunter it returned 404. Character `media` can
lag the profile by hours — per the reference notes (checked 2026-12-01); not verified live.

**Guilds** are looked up by name slug alone — lowercase, spaces as hyphens, no realm — and a 404
hint says so. Guilds are looked up by slug alone, with no realm — verified live on 2026-12-10
(EU, app token): all four guild sections returned 200 for a real guild looked up by slug
(lowercase, spaces to hyphens).

**Auctions** start from rulesets, not realms: list rulesets with `wowf_rulesets`, then houses with
`wowf_auctions` and `resource` `houses`, which needs only the `ruleset_id` (the houses path carries
the trailing slash the API requires). Auction listings and commodities then need a `house_id` from
that list. All rulesets currently share the same auction houses, and some houses are empty — per
the reference notes (checked 2026-12-01); not verified live. Realm-style
endpoints are not served in WoW Forever, because lookups are realmless — per the reference notes
(checked 2026-12-01); not verified live (the 2026-12-10 run confirmed the lookups themselves:
character by name and surname and guild by slug, each with no realm).

## Account Tools and the User Token

`wowf_account` reads the connected Battle.net account's own Forever summary and collections. It is
listed whether or not a token is configured, but it only works with one: supply it as
`BLIZZARD_USER_TOKEN` or `--user-token` (the argument wins). The server sends that token only on
account (`/profile/user/`) requests, never caches account responses, and never tries to obtain or
refresh it. Without a token, a call returns `user_token_missing` and makes no upstream request.
Account endpoints are verified live on 2026-12-10 (EU, user token): in the full live run with a
user token supplied (134 probes — 126 OK, 8 DOC-404, 0 UNEXPECTED, 0 SKIP), all seven
`wowf_account` sections — summary, collections, heirlooms, mounts, pets, toys and transmogs —
returned 200. The earlier app-token-only run the same day (119 OK, 7 SKIP) had skipped them for
lack of a user token.

User tokens last about a day (roughly 24 hours). When one expires, account requests are rejected
and the server reports `user_token_invalid`, telling you to supply a fresh token; it does not
retry and cannot renew it for you. That expiry rejection path has not been exercised against the
real API — per the reference notes (checked 2026-12-01); not verified live. Where a token comes
from is outside this server: obtaining one means running Blizzard's OAuth authorization-code
flow yourself, as documented by Blizzard for Battle.net API clients (start from the developer
portal at develop.battle.net) — this server deliberately has no login subcommand and stores no
token. `wowf_status` reports only whether a user token is configured, never its value.

### How to Get a User Token

The server never obtains a user token for you, so you run Blizzard's OAuth authorization-code
flow yourself, once per token (tokens last roughly 24 hours):

1. Register a redirect URI on your Battle.net API client at
   <https://develop.battle.net/access/clients> — for example `http://localhost:8787/callback`.
   The flow requires a registered redirect URI, and the URI you use below must match it exactly.
2. Open the authorization URL in a browser, replacing the placeholders with your client ID and
   your percent-encoded redirect URI, and log in:

   ```text
   https://oauth.battle.net/authorize?response_type=code&client_id=<client-id>&redirect_uri=<percent-encoded-redirect-uri>&scope=openid%20wow.profile&state=<any-value>
   ```

3. After you log in, the browser redirects to your redirect URI. Copy the `code` value from the
   redirected address bar — authorization codes are short-lived and single-use.
4. Exchange the code for a user token, replacing the placeholders (never commit the real values):

   ```sh
   curl -u <client-id>:<client-secret> \
     -d grant_type=authorization_code \
     -d code=<authorization-code> \
     --data-urlencode redirect_uri=<redirect-uri> \
     https://oauth.battle.net/token
   ```

5. Take the `access_token` value from the response and supply it as `BLIZZARD_USER_TOKEN` (or
   `--user-token`). Treat it like a password: anyone who has it can act as you against the
   account endpoints until it expires (roughly 24 hours).

## Region and Locale per Call

`us`, `eu`, `kr` and `tw` are the supported regions; the default is `eu`. `cn` is rejected with an
explanation that China needs its own API client — per the reference notes (checked 2026-12-01);
not verified live. Region and locale can be set for the whole server
(`--region`/`BLIZZARD_REGION`, `--locale`/`BLIZZARD_LOCALE`) and overridden on a single call with
the `region` and `locale` arguments, on every tool except `wowf_status`. When no locale is set,
the region's main locale applies (`us` defaults to `en_US`, `eu` to `en_GB`, `kr` to `ko_KR`, `tw`
to `zh_TW`); an explicitly configured locale is kept across regions. Unknown regions and locales
fail validation before any request is sent. An optional static-data version (`--static-version` /
`BLIZZARD_STATIC_VERSION`) pins the static namespace; it is server configuration, not a per-call
argument — see [03-architecture-and-internals](03-architecture-and-internals.md).

## Following Links with `wowf_follow`

Blizzard results carry `_links` with `href` values for related records. `wowf_follow` fetches such
an `href` through the same pacing, caching and error handling as every other tool, taking the
namespace from the href itself. It refuses anything that is not an `https` URL on the effective
region's API host — foreign hosts, plain-http links, embedded credentials and non-standard ports
are all refused before any request, so a bearer token can never be sent to a crafted link. Links
under `/profile/user/` use your user token (and fail with `user_token_missing` if none is
configured); everything else uses the app token. An optional per-call `locale` replaces the href's
locale.

## Reading Errors

Failures come back as JSON of the form `{ "error": { "code", "message", "status"?, "hint"? } }`,
with Blizzard's own error detail (`code`, `type`, `detail`) quoted in the message when it sends
one. The codes:

| Code | What it means | What to do |
| --- | --- | --- |
| `validation` | bad arguments: missing identity, `id` with search, unknown region or locale, `cn`, refused `href` | fix the named parameter; the message names it |
| `config` | local configuration problem | check the startup settings `wowf_status` reports |
| `unauthorized` | Blizzard rejected the client credentials, or the app token was still rejected after one refresh | check `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` identify a valid Battle.net API client |
| `user_token_missing` | an account section was called with no user token configured | set `BLIZZARD_USER_TOKEN` or pass `--user-token` |
| `user_token_invalid` | Blizzard rejected the user token (401/403); user tokens expire after about a day | supply a fresh user token obtained outside this server |
| `not_found` | Blizzard returned 404; the `hint` explains the likely Forever-specific cause | read the hint: character visibility, hunter pets, media lag, guild slug, empty indexes — see below |
| `rate_limit` | Blizzard's limit was hit and the server would not wait | wait as long as `Retry-After` said, then retry |
| `upstream` | Blizzard server error (twice) or a non-JSON/unexpected response | retry later; this is not a request problem |
| `timeout` | no answer within 15 seconds | retry; check connectivity |
| `network` | the connection failed before any response | check connectivity and the region host |

On a 404 the hint is specific to the tool and selector: `hunter_pets` only for hunters and guilds
by slug alone — verified live on 2026-12-10 (EU, app token); characters from level 10 after a
logout or hidden by privacy settings, and character media lagging the profile — per the reference
notes (checked 2026-12-01); not verified live. Indexes known empty in Forever — the journal
indexes and the heirloom and pet-ability indexes — also 404 with an "empty or not served" hint:
the emptiness of those indexes is verified live on 2026-12-10 (EU, app token) (their indexes
answered 200 with no entries; their detail probes were `DOC-404` / `empty-index`). Many items are
missing from Forever data, so a plain 404 on a record can simply mean the record is not in
Forever — per the reference notes (checked 2026-12-01); not verified live.

Retries stay out of your way: there is at most one retry per call, across all retry classes, so a
failing call neither hangs nor multiplies.
