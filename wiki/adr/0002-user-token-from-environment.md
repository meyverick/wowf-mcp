---
okf_version: "0.2"
type: ArchitectureDecisionRecord
title: "0002 — User Token Supplied Through the Environment"
tier: master
generated: { by: "agent/pi", at: 2026-12-10T00:00:00Z }
sources: [{ id: config, resource: ../../src/config.ts }, { id: upstream, resource: ../../src/upstream.ts }, { id: design, resource: ../../../../openspec/changes/archive/2026-12-10-add-wowf-mcp/design.md }]
status: stable
stale_after: 2027-12-10
---

# 0002 — User Token Supplied Through the Environment

## Context

Most of the API answers to the app token from the client-credentials grant. The account endpoints
(`/profile/user/wow` and its collections) answer only to a *user* access token for the connected
Battle.net account. Obtaining one by the book means an OAuth authorization-code flow: a browser, a
redirect, and an exchange — an interactive dance a stdio server launched by an MCP client cannot
perform on the user's behalf. User tokens also expire after about a day, so whatever holds one must
also cope with renewal.

## Decision

The server never runs the authorization-code flow. It reads a user token from `BLIZZARD_USER_TOKEN`
or `--user-token` (the argument wins), sends it only on `/profile/user/` requests, and neither
obtains, refreshes nor stores it. With no token configured, account calls fail with
`user_token_missing` before any request is sent; a rejected token (401/403) fails with
`user_token_invalid` and is never retried. Account responses are never cached, `wowf_status`
reports only whether a token is configured (a boolean, never the value), and `wowf_follow` applies
the user token only to account links on the region's own API host. How a user obtains a token is
outside this server: it means running Blizzard's OAuth authorization-code flow, as documented by
Blizzard for Battle.net API clients.

## Alternatives Considered

**An interactive login subcommand** (`wowf login`) that runs the authorization-code flow and hands
the token to the server. Rejected for now: it needs a loopback redirect listener or a pasted-code
step, secure handling of the client secret during the exchange, and a story for headless and
multi-client setups — a second product, owned before the first live run has confirmed the simpler
path works.

**Token storage** (a file, or the OS keychain) so the token survives restarts and refreshes
silently. Rejected: it turns a read-only, stateless helper into a credential store, with file
permission, corruption, multi-user and revocation questions attached, all to save the user a
daily paste. If account access ever becomes the primary use case, this is the decision to revisit.

**Refuse account endpoints entirely.** Rejected: the account summary and collections are part of
the Forever surface this server exists to expose, and the environment-supplied token covers them
with a small, well-understood cost.

## Verification

The environment-supplied token approach works end to end, verified live on 2026-12-10 (EU, user
token): with a user token (scope `wow.profile`, lasting roughly 24 hours) obtained through
Blizzard's OAuth authorization-code flow — which requires a registered redirect URI on the
Battle.net API client — the full live run reported 126 OK, 8 DOC-404, 0 UNEXPECTED, 0 SKIP, and
all seven account sections (summary, collections, heirlooms, mounts, pets, toys and transmogs)
returned 200. Still not verified live: the user-token expiry / `user_token_invalid` rejection
path against the real API.

## Consequences

- The user obtains a fresh user token themselves (about once a day, since that is the token's
  lifetime) and supplies it through the environment or an argument; the server's only job is to
  use it carefully and say plainly when it is missing or expired.
- The environment is the recommended carrier: launch arguments are visible in process listings, so
  `--user-token` (and `--client-secret`) trade convenience for exposure. Blank values count as
  absent in either source.
- Account data is treated as personal by construction: never cached, never logged, never sent
  anywhere but the region's API host — `wowf_follow` refuses foreign hosts before any request.
- The credential surface stays auditable in one place: the secret, app token and user token never
  appear in results, errors, status output or telemetry, and the test suite scans for exactly
  that.
