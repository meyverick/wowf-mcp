// Upstream request pipeline (design D3-D7): resolve region/locale ->
// cache lookup -> pace through the governor -> fetch -> classify the
// outcome -> retry at most once across all retry classes -> cache
// successes. Every HTTP call goes through the injected fetch; clock,
// sleep, timeout signal and the telemetry sink are injectable too, so
// tests run offline with fake time. Secrets (client secret, tokens)
// never appear in results, errors or telemetry lines.

import { TokenManager } from "./auth.ts";
import { type CacheOutcome, cacheKeyFor, isCacheBypassPath, ResponseCache } from "./cache.ts";
import {
  type Config,
  DEFAULT_LOCALE_BY_REGION,
  LOCALES,
  type Locale,
  REGIONS,
  type Region,
  resolveApiBaseUrl,
} from "./config.ts";
import { blizzardErrorDetail, toErrorResult, WowfError } from "./errors.ts";
import { hintFor } from "./hints.ts";
import { Governor } from "./limiter.ts";

export const REQUEST_TIMEOUT_MS = 15_000;
export const SERVER_ERROR_RETRY_DELAY_MS = 500;
export const MAX_RETRY_AFTER_SECONDS = 10;

const SERVER_ERROR_STATUSES = new Set([500, 502, 503, 504]);

/** Monotonic milliseconds, matching the limiter, cache and auth clocks. */
const monotonicNow = (): number => performance.now();

const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export type NamespaceKind = "static" | "dynamic" | "profile";

export interface RequestSpec {
  /** Already percent-encoded path, for example `/data/wow/item/19019`. */
  path: string;
  query?: Record<string, string | number>;
  namespace: NamespaceKind;
  auth: "app" | "user";
  /** Per-call region override; validated at runtime (`cn` is rejected). */
  region?: string;
  /** Per-call locale override; validated at runtime. */
  locale?: string;
  /** 'tool:selector' key used for Forever-specific 404 hints. */
  hintKey?: string;
}

export interface UpstreamDeps {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Builds a fresh per-attempt timeout signal. */
  timeoutSignal?: (ms: number) => AbortSignal;
  /** Sink for telemetry lines (one JSON line per attempt). */
  stderr?: (line: string) => void;
}

/** MCP-shaped text result: verbatim JSON on success, error JSON on failure. */
export type TextResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

/**
 * The locale a request actually uses: an explicit per-call locale wins;
 * otherwise a configured locale that was set explicitly (--locale /
 * BLIZZARD_LOCALE) is kept for every region; otherwise the effective
 * region's main locale applies. The tool layer uses this for search
 * filters such as `name.{locale}` so they match the request locale.
 */
export function effectiveLocale(
  config: Pick<Config, "region" | "locale" | "localeExplicit">,
  region?: Region,
  locale?: string,
): Locale {
  const raw = locale?.trim();
  if (raw !== undefined && raw.length > 0) {
    if (!(LOCALES as readonly string[]).includes(raw)) {
      throw new WowfError(
        "validation",
        `Unknown locale "${raw}": supported locales are ${LOCALES.join(", ")}`,
      );
    }
    return raw as Locale;
  }
  if (config.localeExplicit) return config.locale;
  return DEFAULT_LOCALE_BY_REGION[region ?? config.region];
}

export interface RequestUrlOptions {
  /** Per-call region override; the href host must match it. */
  region?: string;
  /** Per-call locale override; replaces the href's locale parameter. */
  locale?: string;
  /** 'tool:selector' key used for Forever-specific 404 hints. */
  hintKey?: string;
}

/** A fully resolved request handed to the shared pipeline (execute). */
interface PlannedRequest {
  url: string;
  host: string;
  path: string;
  hintKey?: string;
  region: Region;
  locale: Locale;
  namespaceHeader: string;
  userScoped: boolean;
  cacheable: boolean;
  query: Record<string, string | number>;
}

export class Upstream {
  private readonly config: Config;
  private readonly fetchImpl: typeof fetch;
  private readonly clock: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly timeoutSignal: (ms: number) => AbortSignal;
  private readonly stderr: (line: string) => void;
  private readonly tokenManager: TokenManager;
  private readonly governor: Governor;
  private readonly cache: ResponseCache<unknown>;

  constructor(config: Config, deps: UpstreamDeps = {}) {
    this.config = config;
    this.fetchImpl = deps.fetch ?? fetch;
    this.clock = deps.now ?? monotonicNow;
    this.sleep = deps.sleep ?? realSleep;
    this.timeoutSignal = deps.timeoutSignal ?? ((ms) => AbortSignal.timeout(ms));
    this.stderr =
      deps.stderr ??
      ((line) => {
        console.error(line);
      });
    this.tokenManager = new TokenManager(config, { fetch: this.fetchImpl, now: this.clock });
    this.governor = new Governor({ now: this.clock, sleep: this.sleep });
    this.cache = new ResponseCache<unknown>({ now: this.clock });
  }

  /**
   * One Blizzard API request. Resolves with the parsed JSON body,
   * untouched; rejects with a WowfError for every failure class.
   */
  async request(spec: RequestSpec): Promise<unknown> {
    const region = this.resolveRegion(spec);
    const locale = this.resolveLocale(spec, region);
    const configuredUserToken = this.config.userToken;

    const userPath = isCacheBypassPath(spec.path);
    const userScoped = spec.auth === "user" || userPath;
    if (userScoped && configuredUserToken === undefined) {
      throw new WowfError(
        "user_token_missing",
        "No user token configured: set BLIZZARD_USER_TOKEN or pass --user-token " +
          "to call account endpoints.",
      );
    }

    const namespaceHeader = this.namespaceHeader(spec.namespace, region);
    const query: Record<string, string | number> = { ...spec.query, locale };
    const params = new URLSearchParams();
    for (const key of Object.keys(query).sort()) {
      params.append(key, String(query[key]));
    }
    const url = `${resolveApiBaseUrl(this.config, region)}${spec.path}?${params.toString()}`;
    return this.execute({
      url,
      host: hostOf(url),
      path: spec.path,
      hintKey: spec.hintKey,
      region,
      locale,
      namespaceHeader,
      userScoped,
      cacheable: !userScoped,
      query,
    });
  }

  /**
   * Follows an absolute Blizzard API href (as returned in earlier
   * results' `_links`) through the same pipeline as request():
   * governor, cache rules, one-retry policy, telemetry and errors.
   * Refuses anything but an https URL on the effective region's API
   * host with no userinfo or non-standard port, before any fetch, so
   * bearer tokens cannot be sent to a crafted link. The namespace
   * header comes from the href's own `namespace` query value (removed
   * from the query); /profile/user/ paths use the user token.
   */
  async requestUrl(href: string, options: RequestUrlOptions = {}): Promise<unknown> {
    const region = this.resolveRegion({ region: options.region });
    let url: URL;
    try {
      url = new URL(href);
    } catch {
      throw new WowfError("validation", "href is not a valid absolute URL.");
    }
    if (url.protocol !== "https:") {
      throw new WowfError(
        "validation",
        `href must use https, got "${url.protocol}": refusing to follow it.`,
      );
    }
    if (url.username.length > 0 || url.password.length > 0) {
      throw new WowfError("validation", "href must not contain userinfo: refusing to follow it.");
    }
    if (url.port !== "") {
      throw new WowfError("validation", "href must not contain a non-standard port.");
    }
    const expectedHost = `${region}.api.blizzard.com`;
    if (url.hostname !== expectedHost) {
      throw new WowfError(
        "validation",
        `href host "${url.hostname}" does not match the ${region} Blizzard API host "${expectedHost}": refusing to follow it.`,
      );
    }
    const namespaceHeader = url.searchParams.get("namespace");
    if (namespaceHeader === null || namespaceHeader.length === 0) {
      throw new WowfError(
        "validation",
        "href must carry a namespace query parameter (as returned by earlier Blizzard results).",
      );
    }
    url.searchParams.delete("namespace");

    let locale: Locale;
    if (options.locale !== undefined) {
      locale = effectiveLocale(this.config, region, options.locale);
      url.searchParams.set("locale", locale);
    } else {
      const hrefLocale = url.searchParams.get("locale");
      if (hrefLocale !== null) {
        if (!(LOCALES as readonly string[]).includes(hrefLocale)) {
          throw new WowfError(
            "validation",
            `Unknown locale "${hrefLocale}": supported locales are ${LOCALES.join(", ")}`,
          );
        }
        locale = hrefLocale as Locale;
      } else {
        locale = effectiveLocale(this.config, region);
        url.searchParams.set("locale", locale);
      }
    }

    const query: Record<string, string | number> = {};
    for (const [key, value] of url.searchParams) {
      query[key] = value;
    }

    const userScoped = isCacheBypassPath(url.pathname);
    if (userScoped && this.config.userToken === undefined) {
      throw new WowfError(
        "user_token_missing",
        "No user token configured: set BLIZZARD_USER_TOKEN or pass --user-token " +
          "to call account endpoints.",
      );
    }

    return this.execute({
      url: url.toString(),
      host: url.host,
      path: url.pathname,
      hintKey: options.hintKey,
      region,
      locale,
      namespaceHeader,
      userScoped,
      cacheable: !userScoped,
      query,
    });
  }

  private async execute(planned: PlannedRequest): Promise<unknown> {
    const spec = planned;
    const { region, namespaceHeader, url, host } = planned;
    const configuredUserToken = this.config.userToken;
    const { userScoped } = planned;
    const cacheable = planned.cacheable;
    const outcome: CacheOutcome = cacheable ? "miss" : "bypass";

    let cacheKey: string | undefined;
    if (cacheable) {
      cacheKey = cacheKeyFor({
        region,
        namespaceHeader,
        locale: planned.locale,
        path: planned.path,
        query: planned.query,
      });
      const started = this.clock();
      const hit = this.cache.get(cacheKey);
      if (hit !== undefined) {
        this.emitTelemetry(planned.path, 200, this.clock() - started, "hit", 1);
        return hit;
      }
    }

    // At most one retry across all classes (401 refresh, 429, 5xx): the
    // worst case for any call is two attempts.
    let retryUsed = false;
    let attempt = 0;

    for (;;) {
      attempt += 1;
      let token: string;
      if (userScoped) {
        if (configuredUserToken === undefined) {
          // Unreachable: the same guard runs before the loop.
          throw new WowfError(
            "user_token_missing",
            "No user token configured: set BLIZZARD_USER_TOKEN or pass --user-token " +
              "to call account endpoints.",
          );
        }
        token = configuredUserToken;
      } else {
        token = await this.tokenManager.getToken(region);
      }

      let fetched: { status: number; bodyText: string; retryAfter?: number };
      try {
        fetched = await this.governor.run(async () => {
          const started = this.clock();
          const signal = this.timeoutSignal(REQUEST_TIMEOUT_MS);
          let response: Response;
          let bodyText: string;
          try {
            response = await this.fetchImpl(url, {
              headers: {
                Authorization: `Bearer ${token}`,
                "Battlenet-Namespace": namespaceHeader,
              },
              signal,
            });
            bodyText = await response.text();
          } catch (error) {
            this.emitTelemetry(spec.path, 0, this.clock() - started, outcome, attempt);
            throw this.classifyFetchError(error, signal, host, spec.path);
          }
          this.emitTelemetry(spec.path, response.status, this.clock() - started, outcome, attempt);
          return {
            status: response.status,
            bodyText,
            retryAfter: retryAfterSeconds(response),
          };
        });
      } catch (error) {
        if (error instanceof WowfError) throw error;
        throw new WowfError("upstream", "Unexpected error while contacting the Blizzard API.", {
          cause: error,
        });
      }

      const { status, bodyText, retryAfter } = fetched;
      if (status >= 200 && status < 300) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(bodyText) as unknown;
        } catch (error) {
          throw new WowfError(
            "upstream",
            `Blizzard returned a non-JSON response (status ${status}) for ${spec.path}.`,
            { status, cause: error },
          );
        }
        if (cacheable && cacheKey !== undefined) {
          this.cache.set(cacheKey, parsed);
        }
        return parsed;
      }

      const detail = blizzardErrorDetail(bodyText);
      const suffix = detail === undefined ? "" : ` ${detail}.`;

      if (userScoped && (status === 401 || status === 403)) {
        throw new WowfError(
          "user_token_invalid",
          `Blizzard rejected the user token (status ${status}): user tokens expire ` +
            `after about one day; supply a fresh token via BLIZZARD_USER_TOKEN or ` +
            `--user-token.${suffix}`,
          { status },
        );
      }

      if (!userScoped && status === 401) {
        if (!retryUsed) {
          retryUsed = true;
          this.tokenManager.invalidate(region);
          continue;
        }
        throw new WowfError(
          "unauthorized",
          "Blizzard rejected the access token again after a refresh (status 401): " +
            `check BLIZZARD_CLIENT_ID and BLIZZARD_CLIENT_SECRET.${suffix}`,
          { status },
        );
      }

      if (status === 429) {
        if (!retryUsed && retryAfter !== undefined && retryAfter <= MAX_RETRY_AFTER_SECONDS) {
          retryUsed = true;
          await this.sleep(retryAfter * 1000);
          continue;
        }
        throw new WowfError(
          "rate_limit",
          retryAfter === undefined
            ? `Blizzard rate limit hit for ${spec.path} (status 429) with no Retry-After; retry later.${suffix}`
            : `Blizzard rate limit hit for ${spec.path}: retry after ${retryAfter} seconds (status 429).${suffix}`,
          { status },
        );
      }

      if (SERVER_ERROR_STATUSES.has(status)) {
        if (!retryUsed) {
          retryUsed = true;
          await this.sleep(SERVER_ERROR_RETRY_DELAY_MS);
          continue;
        }
        throw new WowfError(
          "upstream",
          `Blizzard server error (status ${status}) for ${spec.path}.${suffix}`,
          { status },
        );
      }

      if (status === 404) {
        throw new WowfError("not_found", `Blizzard returned 404 for ${spec.path}.${suffix}`, {
          status,
          hint: hintFor(spec.hintKey, status),
        });
      }

      throw new WowfError(
        "upstream",
        `Blizzard request failed (status ${status}) for ${spec.path}.${suffix}`,
        { status },
      );
    }
  }

  private resolveRegion(options: { region?: string }): Region {
    const raw = options.region?.trim();
    const region = (raw === undefined || raw.length === 0 ? this.config.region : raw).toLowerCase();
    if (region === "cn") {
      throw new WowfError(
        "validation",
        `Unsupported region "${region}": China needs its own API client; ` +
          `supported regions are ${REGIONS.join(", ")}`,
      );
    }
    if (!(REGIONS as readonly string[]).includes(region)) {
      throw new WowfError(
        "validation",
        `Unknown region "${region}": supported regions are ${REGIONS.join(", ")}`,
      );
    }
    return region as Region;
  }

  private resolveLocale(spec: RequestSpec, region: Region): Locale {
    return effectiveLocale(this.config, region, spec.locale);
  }

  private namespaceHeader(kind: NamespaceKind, region: Region): string {
    if (kind === "static") {
      return this.config.staticVersion === undefined
        ? `static-forever-${region}`
        : `static-${this.config.staticVersion}-forever-${region}`;
    }
    if (kind === "dynamic") return `dynamic-forever-${region}`;
    return `profile-forever-${region}`;
  }

  /** Timeout vs network: only our own signal can abort a fetch mid-call. */
  private classifyFetchError(
    error: unknown,
    signal: AbortSignal,
    host: string,
    path: string,
  ): WowfError {
    const name =
      typeof error === "object" && error !== null && "name" in error
        ? String((error as { name: unknown }).name)
        : "";
    if (name === "TimeoutError" || (signal.aborted && name === "AbortError")) {
      return new WowfError(
        "timeout",
        `Request to ${path} timed out after ${REQUEST_TIMEOUT_MS} ms.`,
        { cause: error },
      );
    }
    return new WowfError("network", `Network failure contacting ${host}${path}.`, {
      cause: error,
    });
  }

  /**
   * One JSON line per attempt on stderr: method, path, status (0 when no
   * response arrived), duration, cache outcome and attempt number — and
   * nothing else. In particular: no query, headers, tokens or secrets.
   */
  private emitTelemetry(
    path: string,
    status: number,
    durationMs: number,
    cache: CacheOutcome,
    attempt: number,
  ): void {
    try {
      this.stderr(
        JSON.stringify({
          method: "GET",
          path,
          status,
          duration_ms: Math.max(0, Math.round(durationMs)),
          cache,
          attempt,
        }),
      );
    } catch {
      // Telemetry must never break the request it describes.
    }
  }
}

/** Successful result: the parsed body as verbatim JSON text. */
export function toTextResult(body: unknown): TextResult {
  return { content: [{ type: "text", text: JSON.stringify(body) }] };
}

/** Runs one request and wraps the outcome as an MCP text result. */
export async function requestToResult(
  upstream: Pick<Upstream, "request">,
  spec: RequestSpec,
): Promise<TextResult> {
  try {
    return toTextResult(await upstream.request(spec));
  } catch (error) {
    return toErrorResult(error);
  }
}

function retryAfterSeconds(response: Response): number | undefined {
  const header = response.headers.get("Retry-After");
  if (header === null) return undefined;
  const seconds = Number(header.trim());
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
