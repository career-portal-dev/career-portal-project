export const REQUISITION_STATUSES = [
  "Waiting",
  "Approved",
  "Submited",
  "Rejected",
  "Complete",
  "NonComplete",
  "Cancelled",
] as const;

export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number];

export interface AdminRequisitionListQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: RequisitionStatus;
}

/** Body of POST/PUT /api/admin/requisitions; `null`/"" clears an optional field. */
export interface AdminRequisitionInput {
  requisitionname: string | null;
  /** Taxonomy id of type "position" (Danh mục > Vị trí). */
  positionId: string | null;
  /** YYYY-MM-DD. */
  deadline: string | null;
  status: RequisitionStatus;
}

export interface AdminRequisitionDto {
  id: string;
  code: string | null;
  requisitionname: string | null;
  positionId: string | null;
  position: { id: string; code: string; label: { vi: string; en: string } } | null;
  /** YYYY-MM-DD, or null when not set. */
  deadline: string | null;
  status: RequisitionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AdminRequisitionListResult {
  requisitions: AdminRequisitionDto[];
  total: number;
  page: number;
  totalPages: number;
}
