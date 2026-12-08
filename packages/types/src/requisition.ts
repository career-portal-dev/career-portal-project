/** Requisition (Yêu cầu tuyển dụng) statuses; same names as the HRIS enum and the database enum. */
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

/** Max length of requisitions.requisitionname. */
export const REQUISITION_NAME_MAX_LENGTH = 300;
