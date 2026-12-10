> *Architected and directed by Human Intelligence, **implemented by AI**.*

# WoW Forever MCP Server

A single, self-contained helper that gives AI assistants World of Warcraft: Forever data straight
from Blizzard's official Battle.net API — game data, characters, guilds, auction houses and, when
you choose to connect your own account, your collections.

## Why It Matters

An assistant without a source guesses. Ask it about a character's gear, a guild roster or what is
for sale on the auction house and you get something plausible but invented. This helper replaces the
guess with a lookup: the assistant asks Blizzard's official service, receives the real answer, and
can show you numbers and names that exist in the game. Nothing is changed, summarised away or
relabelled on the way through — what Blizzard returns is what your assistant sees.

## Key Capabilities at a Glance

- Twenty read-only lookups covering the things players actually ask about: items, spells, creatures,
  quests, professions, classes and talents, mounts and pets, achievements, reputations, dungeon
  journal entries and media, plus rulesets and auction houses.
- People and groups, not just things: public character profiles and guild pages, looked up by name
  alone, with no realm to guess.
- Your own collections, only if you ask: with a token for your own Battle.net account, the same
  helper can read your account summary and collections. Without one, those questions are simply
  declined — nothing is fetched and nothing is guessed.
- Considerate by design: it paces itself well below the service's limits, reuses a recent answer
  instead of asking twice, and explains plainly when something is missing, too popular or not found.
- Installs with one command on macOS, Linux and Windows alike, without any companion service,
  database or background process. Bun is the only prerequisite.

## Who Is This For?

- **Players** who want an AI assistant that knows actual Forever content — and can look up a real
  character or guild instead of inventing one.
- **Community builders** making sites, bots or spreadsheets that describe Forever characters,
  guilds and market activity.
- **Developers** who want a compact, well-tested example of a careful, read-only data helper.

## Explore the Documentation

The wiki carries everything practical: start at the [curriculum map](wiki/index.md), take the
five-minute setup in [Getting Started](wiki/01-getting-started.md), and go as deep as the
architecture notes when you want to understand why it behaves the way it does.

The rendered wiki is published at https://github.com/meyverick/wowf-mcp/wiki

Setup, configuration, the full lookup catalogue and troubleshooting live there rather than here, so
this page stays readable for everyone.

## Data and Attribution

Data comes from Blizzard Entertainment's Battle.net API for World of Warcraft: Forever. This project
is not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft and Battle.net are
trademarks of Blizzard Entertainment, Inc.

Support the whole tree at once via [thanks.dev](https://thanks.dev/u/gh/meyverick).
