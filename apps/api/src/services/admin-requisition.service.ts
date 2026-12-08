import { db } from "@career-portal/database";
import { BaseService, readLocalizedStrict } from "./base.service";
import type {
  AdminRequisitionDto,
  AdminRequisitionInput,
  AdminRequisitionListQuery,
  RequisitionStatus,
} from "../types/admin-requisition.types";

const REQUISITION_SELECT = {
  id: true,
  code: true,
  requisitionname: true,
  positionId: true,
  deadline: true,
  status: true,
  created_at: true,
  updated_at: true,
  positionTaxonomy: { select: { id: true, code: true, name: true } },
} as const;

type RequisitionRow = {
  id: string;
  code: string | null;
  requisitionname: string | null;
  positionId: string | null;
  deadline: Date | null;
  status: RequisitionStatus;
  created_at: Date;
  updated_at: Date;
  positionTaxonomy: { id: string; code: string; name: unknown } | null;
};

function mapRequisition(row: RequisitionRow): AdminRequisitionDto {
  return {
    id: row.id,
    code: row.code,
    requisitionname: row.requisitionname,
    positionId: row.positionId,
    position: row.positionTaxonomy
      ? {
          id: row.positionTaxonomy.id,
          code: row.positionTaxonomy.code,
          label: readLocalizedStrict(row.positionTaxonomy.name),
        }
      : null,
    deadline: row.deadline ? row.deadline.toISOString().slice(0, 10) : null,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** YYYY-MM-DD → Date at 00:00 UTC (same storage as jobs.deadline); null clears it. */
function parseDeadline(value: string | null): Date | null {
  if (value === null) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error("INVALID_DEADLINE");
  }
  return date;
}

/** The position must be a live taxonomy of type "position". */
async function assertPosition(positionId: string | null): Promise<void> {
  if (positionId === null) return;
  const position = await db.taxonomy.findFirst({
    where: { id: positionId, isdelete: false },
    select: { type: true },
  });
  if (!position || position.type.toLowerCase() !== "position") throw new Error("INVALID_POSITION");
}

async function toData(input: AdminRequisitionInput) {
  await assertPosition(input.positionId);
  return {
    requisitionname: input.requisitionname,
    positionId: input.positionId,
    deadline: parseDeadline(input.deadline),
    status: input.status,
  };
}

export class AdminRequisitionService extends BaseService<AdminRequisitionDto> {
  constructor() {
    super();
    this.model = db.requisition;
    this.orderByCol = "created_at";
    this.searchCols = ["requisitionname", "code"];
    this.rowSelect = REQUISITION_SELECT;
    this.itemsKey = "requisitions";
    this.notFoundMsg = "REQUISITION_NOT_FOUND";
    this.mapRow = (row) => mapRequisition(row as unknown as RequisitionRow);
  }

  protected override extraWhere(query: AdminRequisitionListQuery): Record<string, unknown> {
    return query.status ? { status: query.status } : {};
  }

  async createRequisition(input: AdminRequisitionInput, actor: string): Promise<AdminRequisitionDto> {
    return this.create({
      ...(await toData(input)),
      code: `REQ-${Date.now()}`,
      usercreate_at: actor || null,
      userupdated_at: actor || null,
    });
  }

  async updateRequisition(id: string, input: AdminRequisitionInput, actor: string): Promise<AdminRequisitionDto> {
    return this.update(id, { ...(await toData(input)), userupdated_at: actor || null });
  }
}

export const adminRequisitionService = new AdminRequisitionService();
