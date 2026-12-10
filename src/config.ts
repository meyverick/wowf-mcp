// Launch configuration: flags and environment variables for the Blizzard
// Battle.net API client. Resolution is pure (argv + env in, typed result
// out) so it can be unit-tested without starting the server or exiting.
// Arguments win over the environment; a blank or whitespace-only value
// counts as absent in either source. Failure messages name the missing
// variable or flag but never contain a credential value.

import { parseArgs } from "node:util";

import { VERSION } from "./version.ts";

export const REGIONS = ["us", "eu", "kr", "tw"] as const;
export type Region = (typeof REGIONS)[number];

export const LOCALES = [
  "en_US",
  "es_MX",
  "pt_BR",
  "de_DE",
  "en_GB",
  "es_ES",
  "fr_FR",
  "it_IT",
  "ru_RU",
  "ko_KR",
  "zh_TW",
  "zh_CN",
] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_REGION: Region = "eu";

export const DEFAULT_LOCALE_BY_REGION: Record<Region, Locale> = {
  us: "en_US",
  eu: "en_GB",
  kr: "ko_KR",
  tw: "zh_TW",
};

/** Token endpoint of the client-credentials grant (Basic auth POST). */
export const DEFAULT_OAUTH_TOKEN_URL = "https://oauth.battle.net/token";

export interface Config {
  clientId: string;
  clientSecret: string;
  userToken?: string;
  region: Region;
  /** Always resolved: an explicit locale, otherwise the region default. */
  locale: Locale;
  /** True when the locale came from --locale or BLIZZARD_LOCALE, not the region default. */
  localeExplicit: boolean;
  staticVersion?: string;
  /** Test-only override (--base-url / BLIZZARD_BASE_URL); absent = per-region host. */
  baseUrlOverride?: string;
  /** Test-only override (--oauth-url / BLIZZARD_OAUTH_URL); absent = Blizzard token endpoint. */
  oauthUrlOverride?: string;
}

export type ConfigErrorCode =
  | "invalid_args"
  | "missing_credentials"
  | "missing_client_id"
  | "missing_client_secret"
  | "invalid_region"
  | "invalid_locale";

export type ResolveConfigResult =
  | { ok: true; config: Config }
  | { ok: false; action: "help"; message: string }
  | { ok: false; action: "version"; message: string }
  | { ok: false; action: "error"; code: ConfigErrorCode; message: string };

export const HELP_TEXT = `wowf - WoW Forever MCP server (Blizzard Battle.net API)

Usage:
  wowf                         run the MCP server over stdio
  wowf --client-id <id>        Battle.net client ID (see Environment)
  wowf --client-secret <sec>   Battle.net client secret (see Environment)
  wowf --user-token <token>    user access token for account endpoints
  wowf --region <us|eu|kr|tw>  Battle.net region (default: eu)
  wowf --locale <locale>       locale, e.g. en_US (default: region main locale)
  wowf --static-version <v>    pin the WoW Forever static data version
  wowf --base-url <url>        API root override (tests only)
  wowf --oauth-url <url>       OAuth token endpoint override (tests only)
  wowf --version, -V           print the version and exit
  wowf --help, -h              print this help and exit

Environment:
  BLIZZARD_CLIENT_ID       Battle.net client ID (required)
  BLIZZARD_CLIENT_SECRET   Battle.net client secret (required)
  BLIZZARD_USER_TOKEN      user access token for account endpoints (optional)
  BLIZZARD_REGION          us, eu, kr or tw (default: eu)
  BLIZZARD_LOCALE          one of: ${LOCALES.join(", ")}
                           (default: the region main locale)
  BLIZZARD_STATIC_VERSION  pin the WoW Forever static data version (optional)
  BLIZZARD_BASE_URL        API root override; for tests only
  BLIZZARD_OAUTH_URL       OAuth token endpoint override; for tests only

Arguments win over the environment when both are set, and a blank value
counts as absent. The environment is the safer choice: arguments are
visible in process listings, so prefer BLIZZARD_CLIENT_ID /
BLIZZARD_CLIENT_SECRET over --client-id / --client-secret.

Regions: us, eu, kr, tw. The cn region is not supported: China needs its
own API client.

Point your MCP client at this server with the package runner:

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

Data comes from Blizzard Entertainment's Battle.net API for World of
Warcraft: Forever. This server is not affiliated with Blizzard.
`;

function present(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function pick(arg: string | undefined, envValue: string | undefined): string | undefined {
  return present(arg) ?? present(envValue);
}

function redact(message: string, values: Array<string | undefined>): string {
  let cleaned = message;
  for (const value of values) {
    const secret = present(value);
    if (secret !== undefined && cleaned.includes(secret)) {
      cleaned = cleaned.split(secret).join("[redacted]");
    }
  }
  return cleaned;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function trimTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

function apiHostForRegion(region: Region): string {
  return `https://${region}.api.blizzard.com`;
}

/** Effective API root for a region: the test override when set, else the region host. */
export function resolveApiBaseUrl(config: Pick<Config, "baseUrlOverride">, region: Region): string {
  return config.baseUrlOverride ?? apiHostForRegion(region);
}

/** Effective OAuth token endpoint: the test override when set, else Blizzard's. */
export function resolveOauthTokenUrl(config: Pick<Config, "oauthUrlOverride">): string {
  return config.oauthUrlOverride ?? DEFAULT_OAUTH_TOKEN_URL;
}

export function resolveConfig(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): ResolveConfigResult {
  const envCredentials = [
    env.BLIZZARD_CLIENT_ID,
    env.BLIZZARD_CLIENT_SECRET,
    env.BLIZZARD_USER_TOKEN,
  ];

  let values: {
    "client-id"?: string;
    "client-secret"?: string;
    "user-token"?: string;
    region?: string;
    locale?: string;
    "static-version"?: string;
    "base-url"?: string;
    "oauth-url"?: string;
    help?: boolean;
    version?: boolean;
  };
  try {
    const parsed = parseArgs({
      args: [...argv],
      strict: true,
      allowPositionals: false,
      options: {
        "client-id": { type: "string" },
        "client-secret": { type: "string" },
        "user-token": { type: "string" },
        region: { type: "string" },
        locale: { type: "string" },
        "static-version": { type: "string" },
        "base-url": { type: "string" },
        "oauth-url": { type: "string" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "V" },
      },
    });
    values = parsed.values;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      action: "error",
      code: "invalid_args",
      message: redact(`wowf: ${detail} (try --help)`, envCredentials),
    };
  }

  if (values.help === true) {
    return { ok: false, action: "help", message: HELP_TEXT };
  }
  if (values.version === true) {
    return { ok: false, action: "version", message: `wowf ${VERSION}\n` };
  }

  const credentials = [
    values["client-id"],
    values["client-secret"],
    values["user-token"],
    ...envCredentials,
  ];
  const fail = (code: ConfigErrorCode, message: string): ResolveConfigResult => ({
    ok: false,
    action: "error",
    code,
    message: redact(message, credentials),
  });

  const regionValue = pick(values.region, env.BLIZZARD_REGION) ?? DEFAULT_REGION;
  const region = regionValue.toLowerCase();
  if (region === "cn") {
    return fail(
      "invalid_region",
      `wowf: unsupported region "cn": China needs its own API client; ` +
        `supported regions are ${REGIONS.join(", ")}`,
    );
  }
  if (!(REGIONS as readonly string[]).includes(region)) {
    return fail(
      "invalid_region",
      `wowf: unknown region "${region}": supported regions are ${REGIONS.join(", ")}`,
    );
  }
  const resolvedRegion = region as Region;

  const explicitLocale = pick(values.locale, env.BLIZZARD_LOCALE);
  const localeValue = explicitLocale ?? DEFAULT_LOCALE_BY_REGION[resolvedRegion];
  if (!(LOCALES as readonly string[]).includes(localeValue)) {
    return fail(
      "invalid_locale",
      `wowf: unknown locale "${localeValue}": supported locales are ${LOCALES.join(", ")}`,
    );
  }
  const resolvedLocale = localeValue as Locale;

  const baseUrl = pick(values["base-url"], env.BLIZZARD_BASE_URL);
  if (baseUrl !== undefined && !isHttpUrl(baseUrl)) {
    return fail("invalid_args", "wowf: --base-url / BLIZZARD_BASE_URL must be a valid http(s) URL");
  }
  const oauthUrl = pick(values["oauth-url"], env.BLIZZARD_OAUTH_URL);
  if (oauthUrl !== undefined && !isHttpUrl(oauthUrl)) {
    return fail(
      "invalid_args",
      "wowf: --oauth-url / BLIZZARD_OAUTH_URL must be a valid http(s) URL",
    );
  }

  const clientId = pick(values["client-id"], env.BLIZZARD_CLIENT_ID);
  const clientSecret = pick(values["client-secret"], env.BLIZZARD_CLIENT_SECRET);
  if (clientId === undefined && clientSecret === undefined) {
    return fail(
      "missing_credentials",
      "wowf: missing Blizzard credentials: set BLIZZARD_CLIENT_ID and " +
        "BLIZZARD_CLIENT_SECRET, or pass --client-id and --client-secret",
    );
  }
  if (clientId === undefined) {
    return fail(
      "missing_client_id",
      "wowf: missing Blizzard client ID: set BLIZZARD_CLIENT_ID or pass --client-id",
    );
  }
  if (clientSecret === undefined) {
    return fail(
      "missing_client_secret",
      "wowf: missing Blizzard client secret: set BLIZZARD_CLIENT_SECRET or pass --client-secret",
    );
  }

  return {
    ok: true,
    config: {
      clientId,
      clientSecret,
      userToken: pick(values["user-token"], env.BLIZZARD_USER_TOKEN),
      region: resolvedRegion,
      locale: resolvedLocale,
      localeExplicit: explicitLocale !== undefined,
      staticVersion: pick(values["static-version"], env.BLIZZARD_STATIC_VERSION),
      baseUrlOverride: baseUrl === undefined ? undefined : trimTrailingSlashes(baseUrl),
      oauthUrlOverride: oauthUrl === undefined ? undefined : trimTrailingSlashes(oauthUrl),
    },
  };
}
