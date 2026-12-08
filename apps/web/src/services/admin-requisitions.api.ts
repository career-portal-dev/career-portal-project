import type { RequisitionStatus } from "@career-portal/types";
import { apiRequest } from "@/lib/api/request";

export { REQUISITION_STATUSES, type RequisitionStatus } from "@career-portal/types";

const BASE = "/api/admin/requisitions";

export type AdminRequisition = {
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
};

/** Body of create/update; null clears an optional field. */
export type AdminRequisitionInput = {
  requisitionname: string | null;
  positionId: string | null;
  deadline: string | null;
  status: RequisitionStatus;
};

type ApiListResult = {
  requisitions: AdminRequisition[];
  total: number;
  page: number;
  totalPages: number;
};

export async function fetchAdminRequisitions(
  params: {
    page?: number;
    limit?: number;
    search?: string | undefined;
    status?: RequisitionStatus | undefined;
  } = {},
): Promise<ApiListResult> {
  const query = new URLSearchParams();
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  if (params.search) query.set("search", params.search);
  if (params.status) query.set("status", params.status);
  const suffix = query.toString() ? `?${query}` : "";
  const result = await apiRequest<ApiListResult>(`${BASE}${suffix}`);
  return {
    requisitions: result?.requisitions ?? [],
    total: result?.total ?? 0,
    page: result?.page ?? 1,
    totalPages: result?.totalPages ?? 1,
  };
}

export function createAdminRequisition(input: AdminRequisitionInput): Promise<AdminRequisition> {
  return apiRequest<AdminRequisition>(BASE, { method: "POST", body: JSON.stringify(input) });
}

export function updateAdminRequisition(id: string, input: AdminRequisitionInput): Promise<AdminRequisition> {
  return apiRequest<AdminRequisition>(`${BASE}/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminRequisition(id: string): Promise<void> {
  await apiRequest<unknown>(`${BASE}/${encodeURIComponent(id)}`, { method: "DELETE" });
}
