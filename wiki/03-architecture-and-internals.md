---
okf_version: "0.2"
type: WikiPage
title: "Architecture and Internals"
tier: advanced
generated: { by: "agent/pi", at: 2026-12-10T00:00:00Z }
sources: [{ id: upstream, resource: ../src/upstream.ts }, { id: catalog, resource: ../src/catalog.ts }, { id: limiter, resource: ../src/limiter.ts }, { id: cache, resource: ../src/cache.ts }, { id: config, resource: ../src/config.ts }, { id: errors, resource: ../src/errors.ts }, { id: hints, resource: ../src/hints.ts }, { id: design, resource: ../../../openspec/changes/archive/2026-12-10-add-wowf-mcp/design.md }]
status: stable
stale_after: 2027-12-10
---

# Architecture and Internals

## Module Map

| File | Owns |
| --- | --- |
| `src/main.ts` | argument handling, credential resolution, stdio lifetime |
| `src/server.ts` | the twenty read-only tools, request-spec builders, `wowf_status`, verbatim JSON |
| `src/catalog.ts` | every endpoint as data: tool → resource/section → path template, namespace, identity kind, auth |
| `src/params.ts` | tool-argument parsing and cross-field rules, errors naming the parameter |
| `src/schemas.ts` | per-tool zod input schemas derived from the catalog |
| `src/descriptions.ts` | the tool descriptions clients read: selector values, identity parameters, Forever quirks |
| `src/config.ts` | flags and environment resolution, region/locale sets, `--help` text |
| `src/auth.ts` | per-region client-credentials app-token lifecycle |
| `src/upstream.ts` | the request pipeline: region/locale resolution, cache, governor, token, fetch, retries, telemetry |
| `src/limiter.ts` | the 20-per-second token bucket and the 8-in-flight semaphore |
| `src/cache.ts` | the 60-second / 500-entry response cache and its key format |
| `src/errors.ts` | the structured error model and Blizzard error-body quoting |
| `src/hints.ts` | Forever-specific 404 explanations, keyed by tool and selector |
| `src/version.ts` | the version, read from the package manifest |

Registration, schemas, descriptions and the contract test are all derived from `src/catalog.ts`, so
adding or fixing an endpoint is a data change in one table (see
[04-mastery-and-extension](04-mastery-and-extension.md)). The published artifact is this source
tree: `bin` points at `src/main.ts`, so there is no `dist/` to go stale and no build step between
the repository and a running server.

## The Path of One Call

tool → catalog → spec → cache → governor → token → fetch → classify

1. The assistant sends a tool call. The tool's zod schema validates the arguments, and the catalog
   supplies the cross-field rules (identity required where a resource has no index; `id` and search
   exclusive). A malformed call fails with a `validation` error naming the parameter and never
   reaches the network.
2. The catalog entry becomes a request spec: path template filled and percent-encoded, namespace
   kind, app-or-user auth, and — for search resources — the mapped query (`name.<locale>`, `orderby`,
   `_page`, `_pageSize`). Per-call `region`/`locale` overrides resolve here; `cn` and unknown
   locales are rejected before anything is sent.
3. Account-scoped requests (`/profile/user/`) check for a configured user token first: without one
   they fail with `user_token_missing` and send nothing.
4. The cache is consulted (successful non-account responses only). A hit returns the stored body
   immediately — no governor wait, no token, no budget spent.
5. Otherwise the call takes the bearer token (cached app token per region, or the user token for
   account paths), waits for a concurrency permit and a pacing token, and sends the GET to
   `https://{region}.api.blizzard.com` with `Authorization: Bearer` and the `Battlenet-Namespace`
   header.
6. The outcome is classified by status: success is parsed, cached and returned verbatim; failure
   becomes one of the structured error codes, with the retry policy below applied at most once.

## Namespaces and the Static Version Pin

Every request carries a `Battlenet-Namespace` header chosen by the catalog entry's namespace kind:
`static-forever-{region}` for game data, `dynamic-forever-{region}` for rulesets, regions and
auctions, and `profile-forever-{region}` for characters, guilds and the account. Retail and
Classic namespaces are never used. When a static version is pinned (`--static-version` /
`BLIZZARD_STATIC_VERSION`, e.g. `1.60.1_70399`), game-data requests use
`static-{version}-forever-{region}` instead; dynamic and profile namespaces are unaffected by the
pin. `wowf_follow` is the one exception to catalog routing: it reuses the namespace carried in the
href's own query, after the host allowlist passes. The first live run confirms the unpinned
static namespace works — verified live on 2026-12-10 (EU, app token): static data answered to
`static-forever-{region}` requests (response self-links carried
`static-1.60.1_70399-forever-eu`), and `dynamic-forever-{region}` and `profile-forever-{region}`
also answered.

## Tokens

App tokens come from Blizzard's OAuth token endpoint with HTTP Basic client authentication and the
`client_credentials` grant. One token is cached per region, renewed 60 seconds before its stated
expiry, and concurrent callers share a single in-flight token request, so a burst makes one token
request, not many. A data request rejected with 401 discards the cached token, fetches a fresh
one and retries that request once; a second 401 is an `unauthorized` error.

The user token is a different credential entirely: read once from `BLIZZARD_USER_TOKEN` or
`--user-token`, sent only on `/profile/user/` requests, and never obtained, refreshed, stored or
cached by the server. A 401 or 403 on an account request is `user_token_invalid` with no retry: the
server cannot renew a token it does not own the flow for. That environment-supplied approach is
verified live on 2026-12-10 (EU, user token): with a token obtained through the OAuth
authorization-code flow (which requires a registered redirect URI; tokens last roughly 24
hours), all seven account sections returned 200. The expiry / `user_token_invalid` rejection
path itself has not been exercised against the real API — not verified live.

## Bounded Resources

| Resource | Limit | Reason |
| --- | --- | --- |
| Requests per second | 20, strict token bucket with capacity 1 | no rolling one-second window ever exceeds the ceiling; excess calls queue rather than fail |
| Concurrent requests | 8 in flight | keeps a burst from multiplying latency without gain |
| Cache lifetime | 60 seconds | recent answers are reused; character data refreshes promptly |
| Cache entries | 500, oldest evicted | bounded memory; errors and account responses are never stored |
| Request timeout | 15 seconds per attempt | surfaces a dead connection instead of hanging a conversation |

The governor takes an in-flight permit first, then a pacing token, so a token is spent only just
before the send it pays for — a queued caller cannot accumulate burst allowance while waiting, and
the capacity-1 bucket means sends are never closer than the 50 ms refill interval. The cache key is
`GET|region|namespace|locale|path?sortedQuery` with the query sorted and percent-encoded, so two
locales are two entries and logically equal requests always meet. Character and guild visibility
changes only on logout and — per the reference notes (checked 2026-12-01); not verified live —
may lag further; the 60-second cache is a single constant, not a per-tool setting,
so it can be revisited once the remaining live behaviour is confirmed.

## Retry Policy

At most one retry is spent per call, across all retry classes, so the worst case is two attempts:

- **401 (app token):** discard the cached token, fetch a new one, retry once.
- **429:** retry once after `Retry-After` when that delay is at most 10 seconds; a longer delay (or
  a second 429, or no header) fails immediately as `rate_limit`, stating the wait.
- **500/502/503/504:** retry once after 500 ms; a second failure is `upstream` with the status kept.
- **User-token 401/403:** never retried — `user_token_invalid`.

Everything else fails immediately with its code: 404 is `not_found` with a hint, other non-2xx
statuses are `upstream`, an aborted attempt is `timeout`, and a connection failure is `network`.
Blizzard error bodies are quoted by their `code`/`type`/`detail` fields, in that fixed order, so
the service's own wording reaches the assistant without invented text.

## Errors and Hints

Every failure is an MCP error result whose text is JSON: `{error:{code,message,status?,hint?}}`
with codes `validation`, `config`, `unauthorized`, `user_token_missing`, `user_token_invalid`,
`not_found`, `rate_limit`, `upstream`, `timeout` and `network`. Unknown internal failures collapse
to a generic `upstream` message — their original text is deliberately dropped, because a lower
layer's message might embed a URL or credential.

Only 404s carry a `hint`, chosen by a small table keyed `tool:selector` (most specific rule wins:
hunter pets and character media before the generic character text). The hint contents describe
Forever behaviour: `hunter_pets` only for hunters, guilds by slug alone, and the journal,
heirloom and pet-ability indexes empty — verified live on 2026-12-10 (EU, app token) (the hunter
section 404'd for a real character who is not a hunter, all four guild sections answered 200 by
slug for a real guild, and those indexes answered 200 with no entries while their detail probes
were `DOC-404` / `empty-index`); characters from level 10 after a logout or hidden by the
"Community Sites and Apps" privacy setting, character media lagging the profile by hours, and
auction houses shared between rulesets with some houses empty — per the reference notes
(checked 2026-12-01); not verified live. Hints are advisory text on the error, never control
flow. The first live run (task 7.2, EU app-token scope, 2026-12-10) confirms the first group,
and the full run with a user token the same day (EU, user token) confirms the account sections
behave as catalogued. The second group — and the user-token expiry rejection path — remains a
documented follow-up for other regions.

## Telemetry and Secret Hygiene

Each upstream attempt emits exactly one JSON line on stderr with the fields `method`, `path`,
`status` (0 when no response arrived), `duration_ms`, `cache` (`hit`, `miss` or `bypass`) and
`attempt` — nothing else. No query string, headers, tokens or credentials ever appear there, in a
tool result, in an error text, or in `wowf_status` output, which reports booleans only
(`credentials_configured`, `user_token_configured`). stdout carries protocol frames only. Startup
failures name the missing variable, never its value, and blank values count as absent in both
flags and environment. One honest caveat, also stated in `--help`: values passed as launch
arguments are visible in process listings, which is why the environment is the recommended place
for the client secret and the user token.

## Test Topology

| Layer | What it proves |
| --- | --- |
| Catalog contract | the endpoint table matches the path list extracted from the reference client — a missing or extra path fails |
| Request shape | every selector value maps to the expected method, path, namespace and query, against a fake fetch |
| Units | token lifecycle and sharing, governor pacing and ceilings, cache hit/expiry/locale/account rules, error classification and hint table, slug building, config precedence and `cn` rejection |
| Secret scan | every error text, result and telemetry line is checked for credential values |
| Transport | the spawned server answers a real client over stdio: handshake with name `wowf`, exactly 20 tools, clean stdout, fail-fast without credentials |
| Live (separate) | `bun run live` walks the real API and prints verdicts; it is not part of `bun test`. It ran on 2026-12-10 against EU twice: first with an app token only (no user token) — 119 OK, 8 DOC-404, 0 UNEXPECTED, 7 SKIP (account sections) of 134 probes — then in full with a user token — 126 OK, 8 DOC-404, 0 UNEXPECTED, 0 SKIP, all seven account sections returning 200 — see [04-mastery-and-extension](04-mastery-and-extension.md) |
