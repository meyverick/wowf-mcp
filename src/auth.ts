// Client-credentials token lifecycle (design D3): one app access token
// per region, obtained with HTTP Basic authentication and cached until
// 60 seconds before its stated expiry. Concurrent callers for a region
// share a single in-flight token request. The client secret is used only
// to build the Basic header; it never appears in errors or results.

import { type Config, type Region, resolveOauthTokenUrl } from "./config.ts";
import { WowfError } from "./errors.ts";

/** Renew a token this long before its stated expiry. */
export const TOKEN_EXPIRY_MARGIN_MS = 60_000;

/** Fallback lifetime when the token endpoint omits `expires_in`. */
const DEFAULT_TOKEN_LIFETIME_MS = 3_600_000;

/** Monotonic milliseconds, matching the limiter and cache clocks. */
const monotonicNow = (): number => performance.now();

export interface TokenManagerDeps {
  fetch?: typeof fetch;
  now?: () => number;
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

type TokenConfig = Pick<Config, "clientId" | "clientSecret" | "oauthUrlOverride">;

export class TokenManager {
  private readonly config: TokenConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly clock: () => number;
  private readonly cache = new Map<Region, CachedToken>();
  private readonly pending = new Map<Region, Promise<string>>();

  constructor(config: TokenConfig, deps: TokenManagerDeps = {}) {
    this.config = config;
    this.fetchImpl = deps.fetch ?? fetch;
    this.clock = deps.now ?? monotonicNow;
  }

  /**
   * A valid app token for the region: the cached one while it is outside
   * the renewal margin, otherwise a fresh one (shared between concurrent
   * callers so a burst still makes exactly one token request).
   */
  async getToken(region: Region): Promise<string> {
    const cached = this.cache.get(region);
    if (cached !== undefined && this.clock() < cached.expiresAt - TOKEN_EXPIRY_MARGIN_MS) {
      return cached.token;
    }
    const inFlight = this.pending.get(region);
    if (inFlight !== undefined) return inFlight;

    const request = this.fetchAndCache(region);
    this.pending.set(region, request);
    return request;
  }

  /** Drops the cached token so the next getToken refetches (the 401 path). */
  invalidate(region: Region): void {
    this.cache.delete(region);
  }

  private async fetchAndCache(region: Region): Promise<string> {
    try {
      return await this.requestToken(region);
    } finally {
      // Safe unconditionally: a replacement request can only be created
      // after this entry is gone, so this never clears a newer request.
      this.pending.delete(region);
    }
  }

  private async requestToken(region: Region): Promise<string> {
    const url = resolveOauthTokenUrl(this.config);
    const basic = Buffer.from(
      `${this.config.clientId}:${this.config.clientSecret}`,
      "utf8",
    ).toString("base64");

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ grant_type: "client_credentials" }).toString(),
      });
    } catch (error) {
      throw new WowfError(
        "network",
        `Failed to reach the Blizzard OAuth endpoint (${oauthHost(url)}).`,
        { cause: error },
      );
    }

    if (!response.ok) {
      // The body is deliberately not quoted: a rejecting endpoint might
      // echo request details, and the status alone is diagnostic enough.
      throw new WowfError(
        "unauthorized",
        "Blizzard rejected the client credentials: check that BLIZZARD_CLIENT_ID " +
          "and BLIZZARD_CLIENT_SECRET identify a Battle.net API client with access.",
        { status: response.status },
      );
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      throw new WowfError(
        "unauthorized",
        "The Blizzard OAuth endpoint did not return a valid token response.",
        { status: response.status, cause: error },
      );
    }

    const record =
      typeof body === "object" && body !== null ? (body as Record<string, unknown>) : undefined;
    const accessToken = record?.access_token;
    if (typeof accessToken !== "string" || accessToken.length === 0) {
      throw new WowfError(
        "unauthorized",
        "The Blizzard OAuth endpoint did not return an access token.",
        { status: response.status },
      );
    }

    const expiresIn = record?.expires_in;
    const lifetimeMs =
      typeof expiresIn === "number" && Number.isFinite(expiresIn) && expiresIn > 0
        ? expiresIn * 1000
        : DEFAULT_TOKEN_LIFETIME_MS;
    this.cache.set(region, { token: accessToken, expiresAt: this.clock() + lifetimeMs });
    return accessToken;
  }
}

/** Host of a URL for diagnostics; never query, path or credentials. */
function oauthHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "oauth endpoint";
  }
}
