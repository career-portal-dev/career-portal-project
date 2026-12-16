import { db, Prisma } from "@career-portal/database";
import type { HrisCandidateQuery } from "@career-portal/types";

/** Vietnam has no daylight saving time: days start at 00:00 UTC+7. */
const VIETNAM_OFFSET = "+07:00";

export type HrisCandidateJob = {
  code: string | null;
  title: { vi: string; en: string };
  /** Danh mục codes; null when not set. */
  positionCode: string | null;
  departmentCode: string | null;
  workTypeCode: string | null;
  salaryCode: string | null;
  locationCodes: string[];
  /** Đề xuất tuyển dụng code; null when the posting has none. */
  requisitionCode: string | null;
};

export type HrisCandidate = {
  code: string;
  name: string;
  email: string;
  phone: string;
  address: string | null;
  gender: "Male" | "Female" | null;
  /** CCCD/CMND or passport number; null when not given. */
  idNumber: string | null;
  /** Ngày sinh, YYYY-MM-DD; null when not given. */
  dateOfBirth: string | null;
  currentCompany: string | null;
  experienceYears: number;
  /** Danh mục > Kinh nghiệm / Trình độ học vấn codes; null when not given. */
  experienceCode: string | null;
  educationCode: string | null;
  status: string;
  externalStatus: string | null;
  /** Ngày nộp, ISO 8601 (UTC). */
  appliedAt: string;
  hiredAt: string | null;
  /** File name of the CV, e.g. "cv-....pdf"; null when none. */
  cvFile: string | null;
  /** Link to download the CV from the website (its /uploads files); null when none. */
  cvUrl: string | null;
  coverLetter: string | null;
  job: HrisCandidateJob | null;
};

export type HrisCandidatePage = {
  fromDate: string;
  toDate: string;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  items: HrisCandidate[];
};

const CANDIDATE_SELECT = {
  code: true,
  name: true,
  email: true,
  phone: true,
  address: true,
  gender: true,
  idNumber: true,
  dateOfBirth: true,
  currentCompany: true,
  experienceYears: true,
  status: true,
  externalStatus: true,
  appliedAt: true,
  hiredAt: true,
  cvFile: true,
  coverLetter: true,
  experienceTaxonomy: { select: { code: true } },
  educationTaxonomy: { select: { code: true } },
  job: {
    select: {
      code: true,
      title: true,
      locationIds: true,
      positionTaxonomy: { select: { code: true } },
      departmentTaxonomy: { select: { code: true } },
      workTypeTaxonomy: { select: { code: true } },
      salaryTaxonomy: { select: { code: true } },
      requisition: { select: { code: true } },
    },
  },
} as const;

function localized(value: unknown): { vi: string; en: string } {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const text = (key: string) => (typeof record[key] === "string" ? (record[key] as string) : "");
  return { vi: text("vi"), en: text("en") };
}

function splitIds(value: string | null): string[] {
  return (value ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

/** File name of a stored CV: cvFile is "/uploads/cv-....pdf", or just the name. */
function cvFileName(cvFile: string | null): string | null {
  return cvFile?.trim().split("/").pop() || null;
}

/** CVs are served at /uploads/<file name>. */
function cvUrl(siteOrigin: string, fileName: string | null): string | null {
  return fileName ? `${siteOrigin}/uploads/${encodeURIComponent(fileName)}` : null;
}

/**
 * Candidates for HRIS, by Ngày nộp (appliedAt). Catalogue foreign keys are returned as the
 * catalogue item's code, never as the website's internal ids. Deleted candidates are left out.
 */
export class HrisCandidateExportService {
  /** `siteOrigin`: the website the caller reached, e.g. "https://career.example.com". */
  async listByAppliedDate(query: HrisCandidateQuery, siteOrigin: string): Promise<HrisCandidatePage> {
    const start = new Date(`${query.fromDate}T00:00:00.000${VIETNAM_OFFSET}`);
    const end = new Date(`${query.toDate}T00:00:00.000${VIETNAM_OFFSET}`);
    end.setUTCDate(end.getUTCDate() + 1);
    // count() does not go through the soft-delete extension, so isdelete is set here.
    const where = { isdelete: false, appliedAt: { gte: start, lt: end } };

    const [total, rows] = await Promise.all([
      db.candidate.count({ where }),
      db.candidate.findMany({
        where,
        // Stable order so paging neither skips nor repeats rows.
        orderBy: [{ appliedAt: "asc" }, { code: "asc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: CANDIDATE_SELECT,
      }),
    ]);

    const locationIds = [...new Set(rows.flatMap((row) => splitIds(row.job?.locationIds ?? null)))];
    const locationCodes = new Map<string, string>();
    if (locationIds.length) {
      // Raw query: findMany would skip soft-deleted catalogue items, while the other codes come
      // from relations that are not filtered; a deleted Nơi làm việc still gives its code.
      const found = await db.$queryRaw<{ id: string; code: string }[]>(
        Prisma.sql`SELECT id, code FROM taxonomies WHERE id IN (${Prisma.join(locationIds)})`,
      );
      for (const item of found) locationCodes.set(item.id, item.code);
    }

    return {
      fromDate: query.fromDate,
      toDate: query.toDate,
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
      items: rows.map((row) => ({
        code: row.code,
        name: row.name,
        email: row.email,
        phone: row.phone,
        address: row.address,
        gender: row.gender,
        idNumber: row.idNumber,
        // A DATE column: Prisma reads it as midnight UTC, so the UTC day is the stored day.
        dateOfBirth: row.dateOfBirth?.toISOString().slice(0, 10) ?? null,
        currentCompany: row.currentCompany,
        experienceYears: Number(row.experienceYears),
        experienceCode: row.experienceTaxonomy?.code ?? null,
        educationCode: row.educationTaxonomy?.code ?? null,
        status: row.status,
        externalStatus: row.externalStatus,
        appliedAt: row.appliedAt.toISOString(),
        hiredAt: row.hiredAt?.toISOString() ?? null,
        cvFile: cvFileName(row.cvFile),
        cvUrl: cvUrl(siteOrigin, cvFileName(row.cvFile)),
        coverLetter: row.coverLetter,
        job: row.job
          ? {
              code: row.job.code,
              title: localized(row.job.title),
              positionCode: row.job.positionTaxonomy?.code ?? null,
              departmentCode: row.job.departmentTaxonomy?.code ?? null,
              workTypeCode: row.job.workTypeTaxonomy?.code ?? null,
              salaryCode: row.job.salaryTaxonomy?.code ?? null,
              locationCodes: splitIds(row.job.locationIds).flatMap((id) => {
                const code = locationCodes.get(id);
                return code ? [code] : [];
              }),
              requisitionCode: row.job.requisition?.code ?? null,
            }
          : null,
      })),
    };
  }
}

export const hrisCandidateExportService = new HrisCandidateExportService();
