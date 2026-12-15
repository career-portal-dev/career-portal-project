import { z } from "zod";
import { TAXONOMY_CODE_PATTERN } from "./taxonomy";
import { REQUISITION_NAME_MAX_LENGTH, REQUISITION_STATUSES, type RequisitionStatus } from "./requisition";

/** HRIS sends its whole Chức danh catalog in one call. */
export const HRIS_POSITION_SYNC_MAX_ITEMS = 5000;
/** Max requisitions in one sync call. */
export const HRIS_REQUISITION_SYNC_MAX_ITEMS = 5000;

/**
 * Body of an HRIS sync call: `{ items: [...] }`. Rows are only checked for shape here (an
 * object each); their fields are checked one by one so a bad row fails alone.
 */
function hrisBatchSchema(max: number, noun: string) {
  return z.object({
    items: z
      .array(z.record(z.unknown()))
      .min(1, `items must contain at least one ${noun}`)
      .max(max, `items must contain at most ${max} ${noun}s`),
  });
}

/** Request body of POST /api/integrations/hris/positions/sync. */
export const HrisPositionSyncSchema = hrisBatchSchema(HRIS_POSITION_SYNC_MAX_ITEMS, "position");

/** Request body of POST /api/integrations/hris/requisitions/sync. */
export const HrisRequisitionSyncSchema = hrisBatchSchema(HRIS_REQUISITION_SYNC_MAX_ITEMS, "requisition");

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

export type HrisRequisitionRowError =
  | "INVALID_CODE"
  | "INVALID_NAME"
  | "INVALID_POSITION_CODE"
  | "INVALID_DEADLINE"
  | "INVALID_STATUS";

export type HrisRequisition = {
  code: string;
  /** requisitionname; null when empty. */
  name: string | null;
  /** Code of a Vị trí (Danh mục > Vị trí); null when empty. */
  positionCode: string | null;
  /** YYYY-MM-DD; null when empty. */
  deadline: string | null;
  status: RequisitionStatus;
};

/** Optional text: missing, null or blank → null; anything but a string → undefined (invalid). */
function optionalText(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  return value.trim() || null;
}

/** "YYYY-MM-DD", also with a time part ("2026-12-31T00:00:00" as .NET sends it); the date part is kept. */
function parseHrisDate(value: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(value);
  if (!match) return null;
  const date = match[1]!;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}

/**
 * One HRIS requisition row. `code` and `status` (a RequisitionStatus name, case-insensitive) are
 * required; `name`, `positionCode` and `deadline` may be empty, which clears them on the website.
 */
export function parseHrisRequisition(
  row: Record<string, unknown>,
): { ok: true; value: HrisRequisition } | { ok: false; code: string; reason: HrisRequisitionRowError } {
  const raw = row as { code?: unknown; name?: unknown; positionCode?: unknown; deadline?: unknown; status?: unknown };
  const code = typeof raw.code === "string" ? raw.code.trim() : "";
  if (!TAXONOMY_CODE_PATTERN.test(code)) return { ok: false, code, reason: "INVALID_CODE" };

  const name = optionalText(raw.name);
  if (name === undefined || (name && name.length > REQUISITION_NAME_MAX_LENGTH)) {
    return { ok: false, code, reason: "INVALID_NAME" };
  }
  const positionCode = optionalText(raw.positionCode);
  if (positionCode === undefined) return { ok: false, code, reason: "INVALID_POSITION_CODE" };

  const deadlineText = optionalText(raw.deadline);
  const deadline = deadlineText ? parseHrisDate(deadlineText) : null;
  if (deadlineText === undefined || (deadlineText && !deadline)) return { ok: false, code, reason: "INVALID_DEADLINE" };

  const statusText = typeof raw.status === "string" ? raw.status.trim().toLowerCase() : "";
  const status = REQUISITION_STATUSES.find((item) => item.toLowerCase() === statusText);
  if (!status) return { ok: false, code, reason: "INVALID_STATUS" };

  return { ok: true, value: { code, name, positionCode, deadline, status } };
}

/** Max candidate codes in one connection-status sync call. */
export const HRIS_CANDIDATE_STATUS_SYNC_MAX_ITEMS = 5000;

/** Request body of POST /api/integrations/hris/candidates/connection-status/sync. */
export const HrisCandidateStatusSyncSchema = hrisBatchSchema(HRIS_CANDIDATE_STATUS_SYNC_MAX_ITEMS, "candidate");

/** Candidate codes are free text on the website (e.g. "CAND-1796633373633", "c-008"), up to 100 characters. */
const CANDIDATE_CODE_MAX_LENGTH = 100;

/** One row of a connection-status sync: `{ "code": "<candidate code>" }`. */
export function parseHrisCandidateCode(
  row: Record<string, unknown>,
): { ok: true; code: string } | { ok: false; code: string; reason: "INVALID_CODE" } {
  const { code: rawCode } = row as { code?: unknown };
  const code = typeof rawCode === "string" ? rawCode.trim() : "";
  if (!code || code.length > CANDIDATE_CODE_MAX_LENGTH) return { ok: false, code, reason: "INVALID_CODE" };
  return { ok: true, code };
}

export type HrisCandidateStatusSyncResult = {
  code: string;
  /** updated: set to Thành công; unchanged: already Thành công; failed: see reason. */
  status: "updated" | "unchanged" | "failed";
  reason?: "INVALID_CODE" | "DUPLICATE_IN_REQUEST" | "CANDIDATE_NOT_FOUND";
};

/** Max candidates in one page of GET /api/integrations/hris/candidates. */
export const HRIS_CANDIDATE_PAGE_SIZE_MAX = 1000;
const HRIS_CANDIDATE_PAGE_SIZE_DEFAULT = 100;

/** A calendar date "YYYY-MM-DD" that exists. */
const calendarDate = (field: string) =>
  z
    .string({ required_error: `${field} is required` })
    .trim()
    .refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && parseHrisDate(value) === value, {
      message: `${field} must be a date in YYYY-MM-DD format`,
    });

const positiveInt = (field: string, fallback: number, max?: number) =>
  z
    .string()
    .trim()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value === "") return fallback;
      const number = /^\d+$/.test(value) ? Number(value) : NaN;
      if (!Number.isSafeInteger(number) || number < 1 || (max !== undefined && number > max)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: max ? `${field} must be an integer from 1 to ${max}` : `${field} must be a positive integer`,
        });
        return z.NEVER;
      }
      return number;
    });

/**
 * Query of GET /api/integrations/hris/candidates: candidates whose Ngày nộp (appliedAt) falls
 * between fromDate and toDate, both included, in Vietnam time (UTC+7).
 */
export const HrisCandidateQuerySchema = z
  .object({
    fromDate: calendarDate("fromDate"),
    toDate: calendarDate("toDate"),
    page: positiveInt("page", 1),
    pageSize: positiveInt("pageSize", HRIS_CANDIDATE_PAGE_SIZE_DEFAULT, HRIS_CANDIDATE_PAGE_SIZE_MAX),
  })
  .refine((query) => query.fromDate <= query.toDate, { message: "toDate must not be before fromDate" });

export type HrisCandidateQuery = z.infer<typeof HrisCandidateQuerySchema>;

export type HrisRequisitionSyncResult = {
  code: string;
  status: "created" | "updated" | "unchanged" | "failed";
  id?: string;
  reason?: HrisRequisitionRowError | "DUPLICATE_IN_REQUEST";
  /** Saved, but the Vị trí code is not in Danh mục > Vị trí, so the position was left empty. */
  warning?: "POSITION_NOT_FOUND";
};
