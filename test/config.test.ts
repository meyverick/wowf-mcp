// Launch configuration: arguments win over the environment, blank values
// count as absent, unsupported regions and locales are rejected, and no
// failure message ever contains a credential value.

import { describe, expect, test } from "bun:test";

import {
  type Config,
  DEFAULT_LOCALE_BY_REGION,
  LOCALES,
  REGIONS,
  type ResolveConfigResult,
  resolveApiBaseUrl,
  resolveConfig,
  resolveOauthTokenUrl,
} from "../src/config.ts";

const ENV_CREDS = {
  BLIZZARD_CLIENT_ID: "env-client-id",
  BLIZZARD_CLIENT_SECRET: "test-secret-value",
};

function expectConfig(result: ResolveConfigResult): Config {
  if (!result.ok) throw new Error(`expected config, got ${JSON.stringify(result)}`);
  return result.config;
}

function expectError(result: ResolveConfigResult): { code: string; message: string } {
  if (result.ok || result.action !== "error") {
    throw new Error(`expected error, got ${JSON.stringify(result)}`);
  }
  return result;
}

describe("defaults and successful resolution", () => {
  test("environment credentials alone resolve with eu and en_GB defaults", () => {
    const config = expectConfig(resolveConfig([], { ...ENV_CREDS }));
    expect(config.clientId).toBe("env-client-id");
    expect(config.clientSecret).toBe("test-secret-value");
    expect(config.region).toBe("eu");
    expect(config.locale).toBe("en_GB");
    expect(config.localeExplicit).toBe(false);
    expect(config.userToken).toBeUndefined();
    expect(config.staticVersion).toBeUndefined();
    expect(config.baseUrlOverride).toBeUndefined();
    expect(config.oauthUrlOverride).toBeUndefined();
    expect(resolveApiBaseUrl(config, config.region)).toBe("https://eu.api.blizzard.com");
    expect(resolveOauthTokenUrl(config)).toBe("https://oauth.battle.net/token");
  });

  test("the default locale follows the configured region", () => {
    for (const region of REGIONS) {
      const config = expectConfig(resolveConfig([], { ...ENV_CREDS, BLIZZARD_REGION: region }));
      expect(config.region).toBe(region);
      expect(config.locale).toBe(DEFAULT_LOCALE_BY_REGION[region]);
      expect(resolveApiBaseUrl(config, region)).toBe(`https://${region}.api.blizzard.com`);
    }
  });

  test("every supported locale is accepted", () => {
    for (const locale of LOCALES) {
      const config = expectConfig(resolveConfig([], { ...ENV_CREDS, BLIZZARD_LOCALE: locale }));
      expect(config.locale).toBe(locale);
    }
  });

  test("values are trimmed and the region is case-insensitive", () => {
    const config = expectConfig(
      resolveConfig(["--region", " US ", "--locale", " fr_FR "], {
        ...ENV_CREDS,
        BLIZZARD_CLIENT_ID: "  env-client-id  ",
      }),
    );
    expect(config.region).toBe("us");
    expect(config.locale).toBe("fr_FR");
    expect(config.clientId).toBe("env-client-id");
  });

  test("localeExplicit records whether the locale was given explicitly", () => {
    expect(expectConfig(resolveConfig([], { ...ENV_CREDS })).localeExplicit).toBe(false);
    expect(
      expectConfig(resolveConfig([], { ...ENV_CREDS, BLIZZARD_LOCALE: "fr_FR" })).localeExplicit,
    ).toBe(true);
    expect(
      expectConfig(resolveConfig(["--locale", "de_DE"], { ...ENV_CREDS })).localeExplicit,
    ).toBe(true);
    // A blank locale counts as not given.
    expect(expectConfig(resolveConfig(["--locale", "  "], { ...ENV_CREDS })).localeExplicit).toBe(
      false,
    );
  });

  test("resolution does not mutate argv or env", () => {
    const argv = ["--region", "us"];
    const env = { ...ENV_CREDS };
    expectConfig(resolveConfig(argv, env));
    expect(argv).toEqual(["--region", "us"]);
    expect(env).toEqual(ENV_CREDS);
  });
});

describe("argument over environment precedence", () => {
  test("every argument wins over its environment variable", () => {
    const config = expectConfig(
      resolveConfig(
        [
          "--client-id",
          "arg-client-id",
          "--client-secret",
          "arg-secret-value",
          "--user-token",
          "arg-user-token",
          "--region",
          "kr",
          "--locale",
          "ko_KR",
          "--static-version",
          "1.60.1_70399",
          "--base-url",
          "http://127.0.0.1:1111/api",
          "--oauth-url",
          "http://127.0.0.1:2222/token",
        ],
        {
          BLIZZARD_CLIENT_ID: "env-client-id",
          BLIZZARD_CLIENT_SECRET: "env-secret-value",
          BLIZZARD_USER_TOKEN: "env-user-token",
          BLIZZARD_REGION: "us",
          BLIZZARD_LOCALE: "en_US",
          BLIZZARD_STATIC_VERSION: "0.0.0_1",
          BLIZZARD_BASE_URL: "http://127.0.0.1:3333/api",
          BLIZZARD_OAUTH_URL: "http://127.0.0.1:4444/token",
        },
      ),
    );
    expect(config).toMatchObject({
      clientId: "arg-client-id",
      clientSecret: "arg-secret-value",
      userToken: "arg-user-token",
      region: "kr",
      locale: "ko_KR",
      staticVersion: "1.60.1_70399",
      baseUrlOverride: "http://127.0.0.1:1111/api",
      oauthUrlOverride: "http://127.0.0.1:2222/token",
    });
    expect(resolveApiBaseUrl(config, config.region)).toBe("http://127.0.0.1:1111/api");
    expect(resolveOauthTokenUrl(config)).toBe("http://127.0.0.1:2222/token");
  });

  test("a blank argument counts as absent and the environment is used", () => {
    const config = expectConfig(
      resolveConfig(["--client-id", "   ", "--region", "", "--locale", "  "], {
        ...ENV_CREDS,
        BLIZZARD_REGION: "tw",
        BLIZZARD_LOCALE: "zh_TW",
      }),
    );
    expect(config.clientId).toBe("env-client-id");
    expect(config.region).toBe("tw");
    expect(config.locale).toBe("zh_TW");
  });

  test("a blank environment value counts as absent", () => {
    const config = expectConfig(
      resolveConfig(["--client-id", "arg-id", "--client-secret", "arg-secret-value"], {
        BLIZZARD_CLIENT_ID: "   ",
        BLIZZARD_CLIENT_SECRET: "",
        BLIZZARD_REGION: "  ",
        BLIZZARD_LOCALE: "",
        BLIZZARD_USER_TOKEN: " ",
      }),
    );
    expect(config.clientId).toBe("arg-id");
    expect(config.region).toBe("eu");
    expect(config.locale).toBe("en_GB");
    expect(config.userToken).toBeUndefined();
  });

  test("trailing slashes are trimmed from URL overrides", () => {
    const config = expectConfig(
      resolveConfig(
        ["--base-url", "http://127.0.0.1:9999/api/", "--oauth-url", "http://127.0.0.1:9999/token/"],
        { ...ENV_CREDS },
      ),
    );
    expect(config.baseUrlOverride).toBe("http://127.0.0.1:9999/api");
    expect(config.oauthUrlOverride).toBe("http://127.0.0.1:9999/token");
  });
});

describe("region and locale validation", () => {
  test("cn is rejected as needing its own API client, from argument or environment", () => {
    for (const result of [
      resolveConfig(["--region", "cn"], { ...ENV_CREDS }),
      resolveConfig([], { ...ENV_CREDS, BLIZZARD_REGION: "cn" }),
      resolveConfig(["--region", " CN "], { ...ENV_CREDS }),
    ]) {
      const failure = expectError(result);
      expect(failure.code).toBe("invalid_region");
      expect(failure.message).toContain("China needs its own API client");
      expect(failure.message).toContain("us, eu, kr, tw");
      expect(failure.message).not.toContain("test-secret-value");
      expect(failure.message).not.toContain("env-client-id");
    }
  });

  test("an unknown region is rejected listing the accepted regions", () => {
    const failure = expectError(resolveConfig(["--region", "moon"], { ...ENV_CREDS }));
    expect(failure.code).toBe("invalid_region");
    expect(failure.message).toContain("moon");
    expect(failure.message).toContain("us");
    expect(failure.message).toContain("eu");
    expect(failure.message).toContain("kr");
    expect(failure.message).toContain("tw");
    expect(failure.message).not.toContain("test-secret-value");
  });

  test("an unknown locale is rejected listing the accepted locales", () => {
    const failure = expectError(resolveConfig([], { ...ENV_CREDS, BLIZZARD_LOCALE: "xx_XX" }));
    expect(failure.code).toBe("invalid_locale");
    expect(failure.message).toContain("xx_XX");
    for (const locale of LOCALES) {
      expect(failure.message).toContain(locale);
    }
    expect(failure.message).not.toContain("test-secret-value");
    expect(failure.message).not.toContain("env-client-id");
  });
});

describe("missing credentials", () => {
  test("both missing names both variables and both flags", () => {
    const failure = expectError(resolveConfig([], {}));
    expect(failure.code).toBe("missing_credentials");
    expect(failure.message).toContain("BLIZZARD_CLIENT_ID");
    expect(failure.message).toContain("BLIZZARD_CLIENT_SECRET");
    expect(failure.message).toContain("--client-id");
    expect(failure.message).toContain("--client-secret");
  });

  test("missing client ID names the variable and never prints the secret", () => {
    const failure = expectError(resolveConfig(["--client-secret", "test-secret-value"], {}));
    expect(failure.code).toBe("missing_client_id");
    expect(failure.message).toContain("BLIZZARD_CLIENT_ID");
    expect(failure.message).toContain("--client-id");
    expect(failure.message).not.toContain("test-secret-value");
  });

  test("missing client secret names the variable and never prints the client ID", () => {
    const failure = expectError(resolveConfig(["--client-id", "test-client-id"], {}));
    expect(failure.code).toBe("missing_client_secret");
    expect(failure.message).toContain("BLIZZARD_CLIENT_SECRET");
    expect(failure.message).toContain("--client-secret");
    expect(failure.message).not.toContain("test-client-id");
  });

  test("blank credentials count as missing", () => {
    const failure = expectError(
      resolveConfig(["--client-id", "  ", "--client-secret", ""], {
        BLIZZARD_CLIENT_ID: " ",
        BLIZZARD_CLIENT_SECRET: "  ",
      }),
    );
    expect(failure.code).toBe("missing_credentials");
    expect(failure.message).toContain("BLIZZARD_CLIENT_ID");
    expect(failure.message).toContain("BLIZZARD_CLIENT_SECRET");
  });
});

describe("help, version and malformed arguments", () => {
  test("--help needs no credentials and lists every variable and flag", () => {
    const result = resolveConfig(["--help"], {});
    if (result.ok || result.action !== "help") {
      throw new Error(`expected help, got ${JSON.stringify(result)}`);
    }
    for (const name of [
      "BLIZZARD_CLIENT_ID",
      "BLIZZARD_CLIENT_SECRET",
      "BLIZZARD_USER_TOKEN",
      "BLIZZARD_REGION",
      "BLIZZARD_LOCALE",
      "BLIZZARD_STATIC_VERSION",
      "BLIZZARD_BASE_URL",
      "BLIZZARD_OAUTH_URL",
      "--client-id",
      "--client-secret",
      "--user-token",
      "--region",
      "--locale",
      "--static-version",
      "--base-url",
      "--oauth-url",
      "--help",
      "--version",
      "bunx",
      "wowf-mcp",
      "visible in process listings",
      "Battle.net",
      "not affiliated",
    ]) {
      expect(result.message, `help should mention ${name}`).toContain(name);
    }
  });

  test("-h is the short help flag", () => {
    const result = resolveConfig(["-h"], {});
    expect(result.ok).toBe(false);
    if (!result.ok && result.action === "help") {
      expect(result.message).toContain("BLIZZARD_CLIENT_ID");
    }
  });

  test("--version and -V need no credentials", () => {
    for (const flag of ["--version", "-V"]) {
      const result = resolveConfig([flag], {});
      if (result.ok || result.action !== "version") {
        throw new Error(`expected version for ${flag}, got ${JSON.stringify(result)}`);
      }
      expect(result.message).toMatch(/^wowf \d+\.\d+\.\d+\n$/);
    }
  });

  test("an unknown flag is rejected without printing any credential value", () => {
    const failure = expectError(
      resolveConfig(["--client-secret", "test-secret-value", "--nope"], {}),
    );
    expect(failure.code).toBe("invalid_args");
    expect(failure.message).toContain("--nope");
    expect(failure.message).not.toContain("test-secret-value");
  });

  test("a positional argument is rejected", () => {
    const failure = expectError(resolveConfig(["extra"], { ...ENV_CREDS }));
    expect(failure.code).toBe("invalid_args");
  });

  test("a malformed URL override is rejected without credential values", () => {
    const baseFailure = expectError(resolveConfig(["--base-url", "not a url"], { ...ENV_CREDS }));
    expect(baseFailure.code).toBe("invalid_args");
    expect(baseFailure.message).toContain("BLIZZARD_BASE_URL");
    expect(baseFailure.message).not.toContain("test-secret-value");

    const oauthFailure = expectError(
      resolveConfig([], { ...ENV_CREDS, BLIZZARD_OAUTH_URL: "not a url" }),
    );
    expect(oauthFailure.code).toBe("invalid_args");
    expect(oauthFailure.message).toContain("BLIZZARD_OAUTH_URL");
    expect(oauthFailure.message).not.toContain("test-secret-value");
  });
});
