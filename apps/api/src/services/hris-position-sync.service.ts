import { db } from "@career-portal/database";
import { parseHrisPosition, type HrisPositionSyncResult } from "@career-portal/types";
import { adminTaxonomyService, TaxonomyCodeError } from "./admin-taxonomy.service";

const POSITION_TYPE = "position";
const ACTOR = "hris_sync";

export type HrisPositionSyncSummary = {
  total: number;
  created: number;
  existing: number;
  failed: number;
  results: HrisPositionSyncResult[];
};

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

/**
 * Syncs HRIS Chức danh into Danh mục > Vị trí by code. A code already used by an active Vị trí
 * is left as is (its name is never updated); a new code becomes a new Vị trí. Nothing is ever
 * updated, hidden or deleted. A soft-deleted Vị trí does not count: its code is taken over.
 */
export class HrisPositionSyncService {
  async syncPositions(rows: Record<string, unknown>[]): Promise<HrisPositionSyncSummary> {
    const results: HrisPositionSyncResult[] = new Array(rows.length);
    const parsed = rows.map((row) => parseHrisPosition(row));

    // Active items holding any of the codes (findMany skips soft-deleted rows).
    const codes = [...new Set(parsed.flatMap((row) => (row.ok ? [row.value.code] : [])))];
    const holders = new Map<string, { id: string; type: string }>();
    for (let i = 0; i < codes.length; i += 1000) {
      const found = await db.taxonomy.findMany({
        where: { code: { in: codes.slice(i, i + 1000) } },
        select: { id: true, code: true, type: true },
      });
      for (const item of found) holders.set(item.code, { id: item.id, type: item.type });
    }

    const seen = new Set<string>();
    // In request order, so new positions keep HRIS order (the catalog sorts by created_at).
    for (const [index, row] of parsed.entries()) {
      if (!row.ok) {
        results[index] = { code: row.code, status: "failed", reason: row.reason };
        continue;
      }
      const { code, name, nameEn } = row.value;
      if (seen.has(code)) {
        results[index] = { code, status: "failed", reason: "DUPLICATE_IN_REQUEST" };
        continue;
      }
      seen.add(code);
      const holder = holders.get(code);
      results[index] = holder ? this.existingResult(code, holder) : await this.create(code, name, nameEn);
    }

    const count = (status: HrisPositionSyncResult["status"]) => results.filter((r) => r.status === status).length;
    return {
      total: results.length,
      created: count("created"),
      existing: count("exists"),
      failed: count("failed"),
      results,
    };
  }

  private existingResult(code: string, holder: { id: string; type: string }): HrisPositionSyncResult {
    return holder.type === POSITION_TYPE
      ? { code, status: "exists", id: holder.id }
      : { code, status: "failed", reason: "CODE_USED_BY_OTHER_CATALOG" };
  }

  private async create(code: string, name: string, nameEn: string): Promise<HrisPositionSyncResult> {
    try {
      const item = await adminTaxonomyService.create(POSITION_TYPE, { vi: name, en: nameEn }, code, ACTOR);
      return { code, status: "created", id: item.id };
    } catch (error) {
      if (error instanceof TaxonomyCodeError && error.code === "INVALID_CODE") {
        return { code, status: "failed", reason: "INVALID_CODE" };
      }
      // Created meanwhile by someone else (an admin or a parallel sync): report what holds it now.
      if ((error instanceof TaxonomyCodeError && error.code === "CODE_TAKEN") || isUniqueViolation(error)) {
        const holder = await db.taxonomy.findFirst({ where: { code }, select: { id: true, type: true } });
        if (holder) return this.existingResult(code, holder);
      }
      throw error;
    }
  }
}

export const hrisPositionSyncService = new HrisPositionSyncService();
