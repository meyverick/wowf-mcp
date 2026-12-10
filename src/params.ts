// Argument parsing for tool calls: run the tool's full schema and turn
// any failure into a WowfError `validation` result whose message names
// the offending parameter(s). Zod bounds (int ranges) and the catalog-
// driven cross-field rules live in schemas.ts; this module only adapts
// the parsed output (resource default, region/locale normalization).

import { primaryResource, type ToolName, toolEntry } from "./catalog.ts";
import type { Locale, Region } from "./config.ts";
import { WowfError } from "./errors.ts";
import { firstSearchParam, TOOL_SCHEMAS } from "./schemas.ts";

export interface ParsedToolArgs {
  /** Always resolved: the requested resource or the tool's primary. */
  resource: string;
  id?: number | string;
  sub_id?: number;
  name?: string;
  fields?: Record<string, string | number>;
  order_by?: string;
  page?: number;
  page_size?: number;
  region?: Region;
  locale?: Locale;
}

/** Whether any search parameter (name/fields/order_by/page/page_size) is present. */
export function hasSearchParams(args: ParsedToolArgs): boolean {
  return firstSearchParam(args) !== undefined;
}

/**
 * Validates raw tool arguments against the tool's full schema.
 * Throws WowfError(`validation`) naming every offending parameter.
 */
export function parseToolArgs(tool: ToolName, args: unknown): ParsedToolArgs {
  if (typeof args !== "object" || args === null || Array.isArray(args)) {
    throw new WowfError("validation", `Invalid arguments for ${tool}: arguments must be an object`);
  }
  const result = TOOL_SCHEMAS[tool].safeParse(args);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join(".") || "arguments"}: ${issue.message}`)
      .join("; ");
    throw new WowfError("validation", `Invalid arguments for ${tool}: ${detail}`);
  }
  const data = result.data;
  return {
    resource: data.resource ?? primaryResource(toolEntry(tool)).resource,
    id: data.id,
    sub_id: data.sub_id,
    name: data.name,
    fields: data.fields,
    order_by: data.order_by,
    page: data.page,
    page_size: data.page_size,
    // Validation has already accepted only known values (any case or
    // surrounding whitespace for region); normalize to canonical form.
    region: data.region === undefined ? undefined : (data.region.trim().toLowerCase() as Region),
    locale: data.locale === undefined ? undefined : (data.locale.trim() as Locale),
  };
}
