export type AdminCandidateStatus =
  | "NEW"
  | "SCREENING"
  | "INTERVIEW"
  | "OFFER"
  | "HIRED"
  | "REJECTED";

/** External result: SUCCESS = "Thành công", FAILED = "Thất bại". */
export type AdminCandidateExternalStatus = "SUCCESS" | "FAILED";

export const candidateExternalStatuses: readonly AdminCandidateExternalStatus[] = [
  "SUCCESS",
  "FAILED",
];

export interface AdminCandidateFilterQuery {
  page?: number;
  limit?: number;
  status?: AdminCandidateStatus;
  jobId?: string;
  experienceId?: string;
  /** Years of experience range on candidates.experienceYears (inclusive); either may be omitted. */
  experienceMin?: number;
  experienceMax?: number;
  search?: string;
  hiredAtFrom?: string;
  hiredAtTo?: string;
  /** Lọc hồ sơ tự do (Candidate không gắn tin — jobId null). */
  open?: boolean;
}

export interface AdminCandidateLocalizedText {
  vi: string;
  en: string;
}

export interface AdminCandidateNote {
  author: string;
  at: string;
  body: AdminCandidateLocalizedText;
}

export interface AdminCandidateListItem {
  id: string;
  code: string;
  name: string;
  email: string;
  phone: string;
  address: string | null;
  jobId: string | null;
  jobTitle: AdminCandidateLocalizedText;
  status: AdminCandidateStatus;
  /** null when no external result has been recorded yet. */
  externalStatus: AdminCandidateExternalStatus | null;
  rating: number;
  appliedAt: string;
  hiredAt: string | null;
  cvFile: string;
  experienceId: string | null;
  location: AdminCandidateLocalizedText;
  experience: AdminCandidateLocalizedText;
  /** Years of work experience (decimal, e.g. 1.5); maps to HRIS. */
  experienceYears: number;
  /** HRIS `Gender` enum value; null when not given. */
  gender: "Male" | "Female" | null;
  /** Education level chosen on the apply form (taxonomy id); null when not given. */
  educationId: string | null;
  /** Its current code in Danh mục > Trình độ học vấn (e.g. ED6), for HRIS. */
  educationCode: string | null;
  /** Its name; empty when not given. */
  education: AdminCandidateLocalizedText;
  highlights: AdminCandidateLocalizedText[];
  notes: AdminCandidateNote[];
  /** Answers submitted on the apply form, keyed by form field id. */
  formData: Record<string, string | boolean>;
}

export interface AdminCandidatePaginatedResponse {
  candidates: AdminCandidateListItem[];
  total: number;
  page: number;
  totalPages: number;
}

/** Body của `PATCH /api/admin/candidates/:id/status`. */
export interface AdminCandidateStatusPayload {
  status: AdminCandidateStatus;
}

/** Body của `PUT /api/admin/candidates/:id`. */
export interface AdminCandidateUpdatePayload {
  name: string;
  email: string;
  phone: string;
  address?: string;
  cvFile: string;
  jobId: string | null;
  status: AdminCandidateStatus;
  /** Omitted = keep the stored value; null = clear it. */
  externalStatus?: AdminCandidateExternalStatus | null;
  rating: number;
  notes: AdminCandidateNote[];
}
