import { db } from "@career-portal/database";
import { parseHrisCandidateCode, type HrisCandidateStatusSyncResult } from "@career-portal/types";

const ACTOR = "hris_sync";
const CHUNK = 1000;
/** "Thành công" in Trạng thái kết nối API (Candidate.externalStatus). */
const CONNECTED = "SUCCESS" as const;

export type HrisCandidateStatusSyncSummary = {
  total: number;
  updated: number;
  unchanged: number;
  failed: number;
  results: HrisCandidateStatusSyncResult[];
};

/**
 * HRIS reports the candidates it has received: each code that matches a candidate gets
 * Trạng thái kết nối API = Thành công. Codes not on the website fail alone; nothing else changes.
 * Deleted candidates count as not found.
 */
export class HrisCandidateStatusSyncService {
  async markConnected(rows: Record<string, unknown>[]): Promise<HrisCandidateStatusSyncSummary> {
    const results: HrisCandidateStatusSyncResult[] = new Array(rows.length);
    const parsed = rows.map((row) => parseHrisCandidateCode(row));
    const candidates = await this.loadCandidates([
      ...new Set(parsed.flatMap((row) => (row.ok ? [row.code] : []))),
    ]);

    const seen = new Set<string>();
    const toUpdate: string[] = [];
    for (const [index, row] of parsed.entries()) {
      if (!row.ok) {
        results[index] = { code: row.code, status: "failed", reason: row.reason };
        continue;
      }
      const { code } = row;
      if (seen.has(code)) {
        results[index] = { code, status: "failed", reason: "DUPLICATE_IN_REQUEST" };
        continue;
      }
      seen.add(code);
      const candidate = candidates.get(code);
      if (!candidate) {
        results[index] = { code, status: "failed", reason: "CANDIDATE_NOT_FOUND" };
      } else if (candidate.externalStatus === CONNECTED) {
        results[index] = { code, status: "unchanged" };
      } else {
        toUpdate.push(candidate.id);
        results[index] = { code, status: "updated" };
      }
    }

    for (let i = 0; i < toUpdate.length; i += CHUNK) {
      await db.candidate.updateMany({
        where: { id: { in: toUpdate.slice(i, i + CHUNK) }, isdelete: false },
        data: { externalStatus: CONNECTED, userupdated_at: ACTOR },
      });
    }

    const count = (status: HrisCandidateStatusSyncResult["status"]) => results.filter((r) => r.status === status).length;
    return {
      total: results.length,
      updated: count("updated"),
      unchanged: count("unchanged"),
      failed: count("failed"),
      results,
    };
  }

  /** Active candidates by code (findMany skips soft-deleted rows). */
  private async loadCandidates(codes: string[]) {
    const map = new Map<string, { id: string; externalStatus: string | null }>();
    for (let i = 0; i < codes.length; i += CHUNK) {
      const found = await db.candidate.findMany({
        where: { code: { in: codes.slice(i, i + CHUNK) } },
        select: { id: true, code: true, externalStatus: true },
      });
      for (const { code, ...candidate } of found) map.set(code, candidate);
    }
    return map;
  }
}

export const hrisCandidateStatusSyncService = new HrisCandidateStatusSyncService();
