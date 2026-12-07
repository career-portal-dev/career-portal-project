import { z } from "zod";
import { TAXONOMY_CODE_PATTERN } from "./taxonomy";

/** HRIS sends its whole Chức danh catalog in one call. */
export const HRIS_POSITION_SYNC_MAX_ITEMS = 5000;

/**
 * Request body of POST /api/integrations/hris/positions/sync. Rows are only checked for shape
 * here (an object each); their fields are checked one by one so a bad row fails alone.
 */
export const HrisPositionSyncSchema = z.object({
  items: z
    .array(z.record(z.unknown()))
    .min(1, "items must contain at least one position")
    .max(HRIS_POSITION_SYNC_MAX_ITEMS, `items must contain at most ${HRIS_POSITION_SYNC_MAX_ITEMS} positions`),
});

export type HrisPositionRowError = "INVALID_CODE" | "NAME_REQUIRED" | "INVALID_NAME_EN";

export type HrisPosition = { code: string; name: string; nameEn: string };

/** One HRIS position row: `code` and Vietnamese `name` required, English `nameEn` may be empty. */
export function parseHrisPosition(
  row: Record<string, unknown>,
): { ok: true; value: HrisPosition } | { ok: false; code: string; reason: HrisPositionRowError } {
  const { code: rawCode, name: rawName, nameEn: rawNameEn } = row as { code?: unknown; name?: unknown; nameEn?: unknown };
  const code = typeof rawCode === "string" ? rawCode.trim() : "";
  if (!TAXONOMY_CODE_PATTERN.test(code)) return { ok: false, code, reason: "INVALID_CODE" };
  const name = typeof rawName === "string" ? rawName.trim() : "";
  if (!name) return { ok: false, code, reason: "NAME_REQUIRED" };
  if (rawNameEn !== undefined && rawNameEn !== null && typeof rawNameEn !== "string") {
    return { ok: false, code, reason: "INVALID_NAME_EN" };
  }
  const nameEn = typeof rawNameEn === "string" ? rawNameEn.trim() : "";
  return { ok: true, value: { code, name, nameEn } };
}

export type HrisPositionSyncResult = {
  code: string;
  status: "created" | "exists" | "failed";
  id?: string;
  reason?: HrisPositionRowError | "DUPLICATE_IN_REQUEST" | "CODE_USED_BY_OTHER_CATALOG";
};
