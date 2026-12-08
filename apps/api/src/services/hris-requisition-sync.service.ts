import { db } from "@career-portal/database";
import {
  parseHrisRequisition,
  type HrisRequisition,
  type HrisRequisitionSyncResult,
  type RequisitionStatus,
} from "@career-portal/types";

const ACTOR = "hris_sync";
const CHUNK = 1000;

export type HrisRequisitionSyncSummary = {
  total: number;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  results: HrisRequisitionSyncResult[];
};

type RequisitionData = {
  requisitionname: string | null;
  positionId: string | null;
  deadline: Date | null;
  status: RequisitionStatus;
};

type ExistingRequisition = RequisitionData & { id: string };

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function sameData(existing: RequisitionData, next: RequisitionData): boolean {
  return (
    existing.requisitionname === next.requisitionname &&
    existing.positionId === next.positionId &&
    existing.status === next.status &&
    (existing.deadline?.getTime() ?? null) === (next.deadline?.getTime() ?? null)
  );
}

/**
 * Syncs HRIS requisitions (Yêu cầu tuyển dụng) into the requisitions table by code. A new code
 * creates a requisition; an existing one is updated to match HRIS (name, Vị trí, deadline,
 * status). A Vị trí code missing from Danh mục > Vị trí leaves the position empty, with a warning.
 * A soft-deleted requisition does not count: its code is taken over by a new one.
 */
export class HrisRequisitionSyncService {
  async syncRequisitions(rows: Record<string, unknown>[]): Promise<HrisRequisitionSyncSummary> {
    const results: HrisRequisitionSyncResult[] = new Array(rows.length);
    const parsed = rows.map((row) => parseHrisRequisition(row));
    const valid = parsed.flatMap((row) => (row.ok ? [row.value] : []));

    const existing = await this.loadRequisitions([...new Set(valid.map((row) => row.code))]);
    const positions = await this.loadPositions([
      ...new Set(valid.flatMap((row) => (row.positionCode ? [row.positionCode] : []))),
    ]);

    const seen = new Set<string>();
    for (const [index, row] of parsed.entries()) {
      if (!row.ok) {
        results[index] = { code: row.code, status: "failed", reason: row.reason };
        continue;
      }
      const item = row.value;
      if (seen.has(item.code)) {
        results[index] = { code: item.code, status: "failed", reason: "DUPLICATE_IN_REQUEST" };
        continue;
      }
      seen.add(item.code);
      const data = this.toData(item, positions);
      const result = await this.save(item.code, data, existing.get(item.code));
      if (item.positionCode && !data.positionId) result.warning = "POSITION_NOT_FOUND";
      results[index] = result;
    }

    const count = (status: HrisRequisitionSyncResult["status"]) => results.filter((r) => r.status === status).length;
    return {
      total: results.length,
      created: count("created"),
      updated: count("updated"),
      unchanged: count("unchanged"),
      failed: count("failed"),
      results,
    };
  }

  /** Active requisitions by code (findMany skips soft-deleted rows). */
  private async loadRequisitions(codes: string[]): Promise<Map<string, ExistingRequisition>> {
    const map = new Map<string, ExistingRequisition>();
    for (let i = 0; i < codes.length; i += CHUNK) {
      const found = await db.requisition.findMany({
        where: { code: { in: codes.slice(i, i + CHUNK) } },
        select: { id: true, code: true, requisitionname: true, positionId: true, deadline: true, status: true },
      });
      for (const { code, ...row } of found) if (code) map.set(code, row);
    }
    return map;
  }

  /** Active Vị trí ids by code. */
  private async loadPositions(codes: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    for (let i = 0; i < codes.length; i += CHUNK) {
      const found = await db.taxonomy.findMany({
        where: { type: "position", code: { in: codes.slice(i, i + CHUNK) } },
        select: { id: true, code: true },
      });
      for (const item of found) map.set(item.code, item.id);
    }
    return map;
  }

  private toData(item: HrisRequisition, positions: Map<string, string>): RequisitionData {
    return {
      requisitionname: item.name,
      positionId: item.positionCode ? positions.get(item.positionCode) ?? null : null,
      // Same storage as the admin page: the date at 00:00 UTC.
      deadline: item.deadline ? new Date(`${item.deadline}T00:00:00.000Z`) : null,
      status: item.status,
    };
  }

  private async save(
    code: string,
    data: RequisitionData,
    existing: ExistingRequisition | undefined,
  ): Promise<HrisRequisitionSyncResult> {
    if (existing) return this.update(code, data, existing);
    try {
      await this.freeCode(code);
      const row = await db.requisition.create({
        data: { code, ...data, usercreate_at: ACTOR, userupdated_at: ACTOR },
        select: { id: true },
      });
      return { code, status: "created", id: row.id };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Created meanwhile (an admin or a parallel sync): update that one instead.
      const holder = await db.requisition.findFirst({
        where: { code },
        select: { id: true, requisitionname: true, positionId: true, deadline: true, status: true },
      });
      if (!holder) throw error;
      return this.update(code, data, holder);
    }
  }

  private async update(code: string, data: RequisitionData, existing: ExistingRequisition): Promise<HrisRequisitionSyncResult> {
    if (sameData(existing, data)) return { code, status: "unchanged", id: existing.id };
    await db.requisition.update({ where: { id: existing.id }, data: { ...data, userupdated_at: ACTOR } });
    return { code, status: "updated", id: existing.id };
  }

  /** `code` is unique across soft-deleted rows too: rename a deleted holder so the code can be reused. */
  private async freeCode(code: string): Promise<void> {
    // findUnique also sees soft-deleted rows (the db extension only filters findMany/findFirst).
    const holder = await db.requisition.findUnique({ where: { code }, select: { id: true, isdelete: true } });
    if (!holder?.isdelete) return;
    await db.requisition.update({
      where: { id: holder.id },
      data: { code: `${code}~deleted-${holder.id.slice(0, 8)}`.slice(0, 100) },
    });
  }
}

export const hrisRequisitionSyncService = new HrisRequisitionSyncService();
