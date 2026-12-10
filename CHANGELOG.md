# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.1.1 - 2026-12-10

### Changed
- Documentation: account endpoints verified live (EU, 2026-12-10, user token); live run now
  126 OK / 8 DOC-404 / 0 UNEXPECTED / 0 SKIP. In that full run — the same 134 probes as the
  first app-token-only run recorded under 0.1.0, now with a user token supplied — all seven
  `wowf_account` sections (summary, collections, heirlooms, mounts, pets, toys, transmogs)
  returned 200. The 8 DOC-404 rows are unchanged (seven empty-index detail probes and
  `hunter_pets` for a non-hunter). This supersedes the 0.1.0 entry's note that account
  endpoints were untested live, which was true at 0.1.0. Still not verified live: the US, KR
  and TW regions, China, the level-10-after-logout and Community Sites privacy causes of
  character invisibility, media lag, shared auction houses across rulesets, localized names
  being `null` outside English, realm endpoints not being served, many items missing from
  Forever data, and the user-token expiry / `user_token_invalid` path against the real API.

## 0.1.0 - 2026-12-10

### Added
- MCP server over stdio named `wowf`, exposing 20 read-only tools: 13 game-data domain tools
  (`wowf_items`, `wowf_appearances`, `wowf_spells`, `wowf_creatures`, `wowf_quests`,
  `wowf_professions`, `wowf_classes`, `wowf_talents`, `wowf_collectibles`, `wowf_achievements`,
  `wowf_reputations`, `wowf_journal`, `wowf_media`) driven by a single endpoint catalog with
  `resource` selectors, plus `wowf_rulesets`, `wowf_auctions`, `wowf_character`, `wowf_guild` and
  `wowf_account` for rulesets, auction houses, public character and guild profiles, and account
  collections, and the local utilities `wowf_follow` and `wowf_status`.
- Dual-mode identity lookups (detail by `id`/`sub_id`, index or search without one) and search
  passthrough (`name`, `fields`, `order_by`, `page`, `page_size`), with verbatim JSON results and
  read-only tool annotations on every tool.
- Configuration from arguments and environment (`--client-id`/`--client-secret` or
  `BLIZZARD_CLIENT_ID`/`BLIZZARD_CLIENT_SECRET`, arguments winning; optional `--user-token` or
  `BLIZZARD_USER_TOKEN` for account endpoints; `--region`/`--locale`/`--static-version` or their
  `BLIZZARD_REGION`/`BLIZZARD_LOCALE`/`BLIZZARD_STATIC_VERSION` equivalents, overridable per call),
  with `--help` and `--version` available without credentials, and the `cn` region rejected.
- Blizzard token handling: per-region client-credentials app tokens (Basic auth, cached, renewed
  60 seconds before expiry, one shared in-flight request, one forced refresh after a 401) and a
  user token used only for `/profile/user/` account requests, never obtained, refreshed or stored
  by the server.
- Upstream resilience: a local governor pacing at 20 requests per second with at most 8 in flight,
  a bounded 60-second / 500-entry response cache that never stores errors or account responses,
  bounded retry policy (429 `Retry-After` up to 10 seconds once, 5xx once after 500 ms, 15-second
  timeout), one stderr telemetry line per attempt, and structured error results with
  Forever-specific 404 hints. Secrets never appear in results, errors, status output or telemetry.
- Offline test suite (catalog contract, request-shape, auth, governor, cache, errors and a stdio
  smoke test spawning the real entrypoint) and a separate live smoke script (`bun run live`)
  that walks every catalog endpoint and reports per-endpoint verdicts; verified live on 2026-12-10
  against the EU API with an app token (no user token): 134 probes — 119 OK, 8 DOC-404,
  0 UNEXPECTED, 7 SKIP. Account endpoints were not tested live (7 SKIP, no user token) and
  remain per the reference notes (checked 2026-12-01); not verified live, as do the other
  regions (only EU was run).
