// Error model: every code round-trips through toErrorResult with the
// exact JSON shape, unknown failures are sanitized, and Blizzard error
// bodies are quoted field by field.

import { describe, expect, test } from "bun:test";

import {
  blizzardErrorDetail,
  toErrorResult,
  WowfError,
  type WowfErrorCode,
} from "../src/errors.ts";

const CODES: WowfErrorCode[] = [
  "validation",
  "config",
  "unauthorized",
  "user_token_missing",
  "user_token_invalid",
  "not_found",
  "rate_limit",
  "upstream",
  "timeout",
  "network",
];

function parsedError(result: ReturnType<typeof toErrorResult>): Record<string, unknown> {
  expect(result.isError).toBe(true);
  expect(result.content).toHaveLength(1);
  expect(result.content[0]?.type).toBe("text");
  const payload = JSON.parse(result.content[0]?.text ?? "{}") as {
    error: Record<string, unknown>;
  };
  return payload.error;
}

describe("WowfError", () => {
  test("carries code, message, status, hint and cause", () => {
    const cause = new Error("root cause");
    const error = new WowfError("not_found", "missing", {
      status: 404,
      hint: "try later",
      cause,
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("WowfError");
    expect(error.code).toBe("not_found");
    expect(error.message).toBe("missing");
    expect(error.status).toBe(404);
    expect(error.hint).toBe("try later");
    expect(error.cause).toBe(cause);
  });
});

describe("toErrorResult", () => {
  test("every code serializes to {error:{code,message}} with no extra keys", () => {
    for (const code of CODES) {
      const error = parsedError(toErrorResult(new WowfError(code, `msg-${code}`)));
      expect(error).toEqual({ code, message: `msg-${code}` });
    }
  });

  test("status and hint appear only when set", () => {
    const bare = parsedError(toErrorResult(new WowfError("upstream", "plain")));
    expect(Object.keys(bare).sort()).toEqual(["code", "message"]);

    const full = parsedError(
      toErrorResult(new WowfError("not_found", "gone", { status: 404, hint: "hunter only" })),
    );
    expect(full).toEqual({
      code: "not_found",
      message: "gone",
      status: 404,
      hint: "hunter only",
    });
  });

  test("a non-WowfError becomes a generic upstream error with no leaked detail", () => {
    const error = parsedError(
      toErrorResult(new Error("boom test-secret-value\n    at somewhere (file.ts:1:1)")),
    );
    expect(error.code).toBe("upstream");
    expect(String(error.message)).not.toContain("boom");
    expect(String(error.message)).not.toContain("test-secret-value");
    expect(String(error.message)).not.toContain("at somewhere");
  });

  test("thrown non-error values are sanitized the same way", () => {
    for (const thrown of [
      "test-secret-value",
      42,
      null,
      undefined,
      { secret: "test-secret-value" },
    ]) {
      const error = parsedError(toErrorResult(thrown));
      expect(error.code).toBe("upstream");
      expect(JSON.stringify(error)).not.toContain("test-secret-value");
    }
  });
});

describe("blizzardErrorDetail", () => {
  test("quotes code, type and detail in fixed order", () => {
    const quoted = blizzardErrorDetail(
      JSON.stringify({ detail: "Character not found.", type: "BLZWEBAPI00000404", code: 404 }),
    );
    expect(quoted).toBe(
      "Blizzard error (code=404, type=BLZWEBAPI00000404, detail=Character not found.)",
    );
  });

  test("quotes whichever diagnostic fields are present", () => {
    expect(blizzardErrorDetail(JSON.stringify({ detail: "only detail" }))).toContain(
      "detail=only detail",
    );
    expect(blizzardErrorDetail(JSON.stringify({ code: 400 }))).toBe("Blizzard error (code=400)");
  });

  test("returns undefined for non-JSON or field-less bodies", () => {
    expect(blizzardErrorDetail("not json")).toBeUndefined();
    expect(blizzardErrorDetail("{}")).toBeUndefined();
    expect(blizzardErrorDetail("[]")).toBeUndefined();
    expect(blizzardErrorDetail("")).toBeUndefined();
  });
});
