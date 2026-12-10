---
okf_version: "0.2"
type: WikiPage
title: "Getting Started"
tier: beginner
generated: { by: "agent/pi", at: 2026-12-10T00:00:00Z }
sources: [{ id: config, resource: ../src/config.ts }, { id: manifest, resource: ../package.json }, { id: reference-basics, resource: ../../../references/blizzard-api/docs/content/02-forever/01-basics.md }]
status: stable
stale_after: 2027-12-10
---

# Getting Started

## 1. Register a Battle.net API Client

The server talks to Blizzard's official Battle.net API as an application, so it needs a Battle.net
API client of its own. Register one at develop.battle.net — Blizzard's developer portal — with a
Battle.net account, and keep the client ID and client secret it issues. Treat the secret like a
password: anyone who has it can spend your API allowance, and the server never prints it back.

Registering in the right place matters for one region in particular: Blizzard serves `us`, `eu`,
`kr` and `tw` for this API, while `cn` needs an API client registered in China, so this server
rejects `cn` rather than failing mysteriously later — per the reference notes (checked
2026-12-01); not verified live.

## 2. Install the Program

There is nothing to download and nothing to unpack. The server is a published package that runs
directly from source, and Bun is the only prerequisite:

```sh
curl -fsSL https://bun.sh/install | bash
```

That is the whole install. The first time your assistant starts the server, `bunx` fetches the
package and caches it; later starts reuse the cache.

## 3. Point Your Assistant at It

Add the server to your assistant's configuration, passing the credentials through the environment.
The names are `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET`:

```json
{
  "mcpServers": {
    "wowf": {
      "command": "bunx",
      "args": ["wowf-mcp"],
      "env": {
        "BLIZZARD_CLIENT_ID": "your-client-id",
        "BLIZZARD_CLIENT_SECRET": "your-client-secret"
      }
    }
  }
}
```

Arguments work too — `--client-id` and `--client-secret` win over the environment when both are
set — but the environment is the safer choice: launch arguments are visible in process listings,
so a secret passed that way can be read by anyone who can list processes on the machine. A blank
value in either place counts as absent.

Assistants launched from a dock or start menu do not inherit your shell `PATH`, so a client that
cannot find `bunx` needs Bun's absolute path as the command instead. That is the only configuration
change such a client needs.

Running the server with no credentials at all fails fast: it exits non-zero and its message names
`BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` without containing any credential value. The
same is true when exactly one of them is missing — the message names the missing one.

## 4. Confirm It Works

```sh
bunx wowf-mcp --version
```

`--help` and `--version` answer without any credentials, so this check works before step 1 is
done. Then restart your assistant and start with the local status tool, which contacts nothing and
prints no secret — only which region and locale are in effect and whether credentials and a user
token are configured:

> Ask: "Call `wowf_status` and tell me the region and locale it reports."

That is the first question to ask, because its answer distinguishes "the server did not start"
from "Blizzard did not answer". When that looks right, ask something only real data can answer:
"what does item `19019` do?" A working setup returns Blizzard's JSON for the item. A broken setup
fails with an error naming what is missing — which is the program telling you exactly what it
needs.

Account access is optional and separate: the account tools additionally need a user token
(`BLIZZARD_USER_TOKEN`), which the server never obtains for you. How to get one — Blizzard's
OAuth authorization-code flow, which needs a registered redirect URI and produces a token that
lasts roughly 24 hours — is explained step by step in
[02-guides-and-workflows](02-guides-and-workflows.md) under "How to Get a User Token". The
account endpoints themselves are verified live on 2026-12-10 (EU, user token).

## 5. Region and Locale Basics

Every request goes to one region's API host and always carries a locale. The defaults are
`eu` with `en_GB`; the other defaults follow the region (`us` to `en_US`, `kr` to `ko_KR`, `tw` to
`zh_TW`). Set them once with `BLIZZARD_REGION` and `BLIZZARD_LOCALE`, or as `--region` and
`--locale`, and override them for a single call when you need to — per-call region and locale work
on every tool except the local `wowf_status`. The accepted locales are `en_US`, `es_MX`, `pt_BR`,
`de_DE`, `en_GB`, `es_ES`, `fr_FR`, `it_IT`, `ru_RU`, `ko_KR`, `zh_TW` and `zh_CN`; an unknown
locale is rejected before any request is sent. `cn` is rejected the same way, with the explanation
that China needs its own API client — per the reference notes (checked 2026-12-01); not
verified live.

One naming trap is worth knowing early: `wowf_rulesets` has a `ruleset` and a `region` resource —
Blizzard region *entries* by numeric id — which is unrelated to the `region` argument that selects
which API region to query.

## Where to Go Next

Everyday usage — the twenty tools, searching, characters, guilds, auctions, account access and
reading errors — is covered in [02-guides-and-workflows](02-guides-and-workflows.md).
