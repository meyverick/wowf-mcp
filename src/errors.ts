// Structured error model for the whole upstream pipeline (design D7).
// One error type carries a stable code, a safe message, and the optional
// HTTP status and Forever-specific hint. Messages are built by our own
// code paths and never interpolate credentials or tokens.

export type WowfErrorCode =
  | "validation"
  | "config"
  | "unauthorized"
  | "user_token_missing"
  | "user_token_invalid"
  | "not_found"
  | "rate_limit"
  | "upstream"
  | "timeout"
  | "network";

export interface WowfErrorOptions {
  status?: number;
  hint?: string;
  cause?: unknown;
}

export class WowfError extends Error {
  readonly code: WowfErrorCode;
  readonly status?: number;
  readonly hint?: string;

  constructor(code: WowfErrorCode, message: string, options: WowfErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "WowfError";
    this.code = code;
    this.status = options.status;
    this.hint = options.hint;
  }
}

/** MCP-shaped error result: JSON text carrying {error:{code,message,status?,hint?}}. */
export function toErrorResult(err: unknown): {
  content: Array<{ type: "text"; text: string }>;
  isError: true;
} {
  const error =
    err instanceof WowfError
      ? {
          code: err.code,
          message: err.message,
          ...(err.status === undefined ? {} : { status: err.status }),
          ...(err.hint === undefined ? {} : { hint: err.hint }),
        }
      : {
          // Unknown failures lose their original message (and any stack):
          // it may embed a URL, header or credential from a lower layer.
          code: "upstream" as const,
          message: "Unexpected error while contacting the Blizzard API.",
        };
  return { content: [{ type: "text", text: JSON.stringify({ error }) }], isError: true };
}

/**
 * Quotes the diagnostic fields of a Blizzard error body (`code`, `type`,
 * `detail`) when the body is JSON, in a fixed field order. Returns
 * undefined for non-JSON bodies or bodies without those fields. Error
 * bodies carry no credentials, so quoting them is safe.
 */
export function blizzardErrorDetail(bodyText: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const record = parsed as Record<string, unknown>;
  const parts: string[] = [];
  for (const field of ["code", "type", "detail"] as const) {
    const value = record[field];
    if (typeof value === "string" && value.length > 0) {
      parts.push(`${field}=${value}`);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      parts.push(`${field}=${value}`);
    }
  }
  return parts.length === 0 ? undefined : `Blizzard error (${parts.join(", ")})`;
}
