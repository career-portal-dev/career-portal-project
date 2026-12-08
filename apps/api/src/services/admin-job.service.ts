import { db, Prisma } from "@career-portal/database";
import { expireOverdueJobs, expireOverdueJobsBeforeRead } from "./job-expiry.service";
import {
  BaseService,
  paginationMeta,
  readLocalizedStrict,
  slugify,
  softDeleteData,
  toLocalizedObj,
} from "./base.service";
import type {
  JobModel,
  JobModelQuery,
  JobQuestion,
  JobQuestionType,
  JobStatus,
  LocaleStringModel,
} from "../types/job";

// Taxonomy type codes. Seed lưu dạng thường ("department", "workType", "level", "location", "newsCategory"),
// task spec dùng dạng hoa ("DEPARTMENT","LOCATION","LEVEL","NEWSCATEGORY") — so khớp không phân biệt hoa/thường.
const TAXONOMY_TYPE = {
  DEPARTMENT: "department",
  LOCATION: "location",
  NEWSCATEGORY: "newscategory",
  SALARY: "salary",
  EXPERIENCE: "experience",
  POSITION: "position",
} as const;

/** Loại hình làm việc: seed lưu `type = "workType"` (full-time, hybrid, remote...). */
const TAXONOMY_TYPE_WORKTYPE = "worktype";

/** Chuẩn hoá type: lowercase, bỏ ký tự đặc biệt. "workType"/"WORKTYPE"/"work-type" -> "worktype". */
function normalizeTaxonomyType(type: string): string {
  return type.toLowerCase().replace(/[^a-z]/g, "");
}

/** Map type đã chuẩn hoá sang key nhóm trả về cho client. */
function toBucketKey(
  normalizedType: string,
): "departments" | "locations" | "workTypes" | "salaries" | "experiences" | "positions" | null {
  switch (normalizedType) {
    case TAXONOMY_TYPE.DEPARTMENT:
      return "departments";
    case TAXONOMY_TYPE.LOCATION:
      return "locations";
    case TAXONOMY_TYPE_WORKTYPE:
      return "workTypes";
    case TAXONOMY_TYPE.SALARY:
      return "salaries";
    case TAXONOMY_TYPE.EXPERIENCE:
      return "experiences";
    case TAXONOMY_TYPE.POSITION:
      return "positions";
    default:
      return null;
  }
}

/** Shape Taxonomy gửi ra client. */
export type TaxonomyInfo = {
  id: string;
  code: string;
  type: string;
  label: { vi: string; en: string };
};

/** Cột `Taxonomy.name` là Json — đọc an toàn ra {vi, en}. */
function readName(name: unknown): { vi: string; en: string } {
  return readLocalizedStrict(name);
}

function toTaxonomyInfo(row: { id: string; code: string; type: string; name: unknown }): TaxonomyInfo {
  return { id: row.id, code: row.code, type: row.type, label: readName(row.name) };
}

/** Tách locationIds (mảng hoặc chuỗi "id1,id2") thành danh sách ID sạch. */
function splitIds(value: string | string[] | null | undefined): string[] {
  if (Array.isArray(value)) return value.map((v) => v.trim()).filter(Boolean);
  if (typeof value !== "string") return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Xác thực taxonomy ID: kiểm tra tồn tại + đúng type.
 * Trả về trực tiếp `taxonomy.id`. Ném lỗi nếu không tồn tại hoặc sai type.
 */
async function assertValidTaxonomyId(
  taxonomyId: string,
  expectedType: "department" | "location" | "workType" | "salary" | "experience" | "position",
  fieldName: string,
): Promise<string> {
  const tax = await db.taxonomy.findFirst({
    where: {
      OR: [{ id: taxonomyId }, { code: taxonomyId }],
    },
  });

  if (!tax) {
    throw new Error(`Invalid ${fieldName}: Taxonomy with id "${taxonomyId}" not found`);
  }

  if (normalizeTaxonomyType(tax.type) !== normalizeTaxonomyType(expectedType)) {
    throw new Error(
      `Invalid ${fieldName}: Taxonomy with id "${taxonomyId}" has type "${tax.type}", expected "${expectedType}"`,
    );
  }

  return tax.id;
}

/**
 * Gom taxonomy ID từ danh sách job rồi truy vấn 1 lần, map id -> TaxonomyInfo.
 * Trả về Map rỗng nếu không có ID nào.
 */
async function loadTaxonomyMap(
  ids: Iterable<string | null | undefined>,
): Promise<Map<string, TaxonomyInfo>> {
  const unique = Array.from(new Set(Array.from(ids).filter((id): id is string => Boolean(id))));

  const map = new Map<string, TaxonomyInfo>();
  if (unique.length === 0) return map;

  const rows = await db.taxonomy.findMany({ where: { id: { in: unique } } });
  for (const row of rows) {
    map.set(row.id, toTaxonomyInfo(row));
  }

  return map;
}

/** Chuẩn hoá một field đa ngữ về JSON nullable { en, vi }. */
function formatLocalizedField(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (value === null || value === undefined) return Prisma.JsonNull;

  if (typeof value === "string") {
    const text = value.trim();
    return text ? { en: text, vi: text } : Prisma.JsonNull;
  }

  if (Array.isArray(value)) {
    const items = value
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => ({
        en: typeof item.en === "string" ? item.en.trim() : "",
        vi: typeof item.vi === "string" ? item.vi.trim() : "",
      }))
      .filter((item) => item.en || item.vi);
    if (!items.length) return Prisma.JsonNull;
    return {
      en: items.map((item) => item.en || item.vi).join("\\n"),
      vi: items.map((item) => item.vi || item.en).join("\\n"),
    };
  }

  if (typeof value === "object") {
    const item = value as { en?: unknown; vi?: unknown };
    const en = typeof item.en === "string" ? item.en.trim() : "";
    const vi = typeof item.vi === "string" ? item.vi.trim() : "";
    return en || vi ? { en: en || vi, vi: vi || en } : Prisma.JsonNull;
  }

  return Prisma.JsonNull;
}

const JOB_QUESTION_TYPES: readonly JobQuestionType[] = ["text", "url", "textarea", "select"];
const MAX_JOB_QUESTIONS = 30;
const MAX_QUESTION_TEXT = 500;

function questionText(value: unknown): { vi: string; en: string } {
  const raw = value && typeof value === "object" ? (value as { vi?: unknown; en?: unknown }) : {};
  const vi = typeof raw.vi === "string" ? raw.vi.trim().slice(0, MAX_QUESTION_TEXT) : "";
  const en = typeof raw.en === "string" ? raw.en.trim().slice(0, MAX_QUESTION_TEXT) : "";
  return { vi: vi || en, en: en || vi };
}

/**
 * Validates role-specific questions sent by the admin editor. Drops malformed entries,
 * questions without a label and duplicate ids; select questions need at least one option.
 */
function normalizeJobQuestions(value: unknown): JobQuestion[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const questions: JobQuestion[] = [];
  for (const item of value.slice(0, MAX_JOB_QUESTIONS)) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const id = typeof raw.id === "string" ? raw.id.trim().replace(/[^\w-]/g, "").slice(0, 64) : "";
    const type = JOB_QUESTION_TYPES.find((candidate) => candidate === raw.type);
    const label = questionText(raw.label);
    if (!id || seen.has(id) || !type || !label.vi) continue;

    const question: JobQuestion = { id, label, type, required: raw.required === true };
    const placeholder = questionText(raw.placeholder);
    if (placeholder.vi) question.placeholder = placeholder;
    if (type === "select") {
      const options = (Array.isArray(raw.options) ? raw.options : [])
        .map(questionText)
        .filter((option) => option.vi);
      if (options.length === 0) continue;
      question.options = options;
    }
    seen.add(id);
    questions.push(question);
  }
  return questions;
}

function normalizeHeadcount(value: number | string | null | undefined): number | null {
  if (value === undefined || value === null || value === "") return null;
  const normalized = Number(value);
  return Number.isFinite(normalized) ? normalized : null;
}

function parseDeadline(value: string | null | undefined): Date | undefined {
  if (value == null || value === "") return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error("Invalid deadline: expected YYYY-MM-DD");
  }
  return date;
}

/** Các cột trên Job lưu trực tiếp `Taxonomy.id`. */
type JobTaxonomyColumns = {
  departmentId: string | null;
  locationIds: string | null;
  workTypeId: string | null;
  salaryId: string | null;
  experienceId: string | null;
  positionId: string | null;
};

/**
 * positionId from a create/update payload: undefined = not sent (keep), null/"" = clear,
 * otherwise a validated position taxonomy id.
 */
async function readPositionId(value: string | null | undefined): Promise<string | null | undefined> {
  if (value === undefined) return undefined;
  if (value === null || !value.trim()) return null;
  return assertValidTaxonomyId(value.trim(), "position", "positionId");
}

/**
 * requisitionId from a create/update payload: undefined = not sent (keep), null/"" = clear,
 * otherwise the id of an Đề xuất tuyển dụng that is not deleted.
 */
async function readRequisitionId(value: string | null | undefined): Promise<string | null | undefined> {
  if (value === undefined) return undefined;
  if (value === null || !value.trim()) return null;
  // findFirst goes through the db extension, which skips soft-deleted rows.
  const requisition = await db.requisition.findFirst({ where: { id: value.trim() }, select: { id: true } });
  if (!requisition) throw new Error(`Invalid requisitionId: requisition "${value}" not found`);
  return requisition.id;
}

/** Đề xuất tuyển dụng offered in the job form. */
export type JobRequisitionOption = {
  id: string;
  code: string | null;
  name: string | null;
  positionId: string | null;
  status: string;
};

/**
 * The job title comes from the selected position (Danh mục > Vị trí): its name, with an empty
 * language falling back to the other one (the slug is built from the English title).
 */
async function positionTitle(positionId: string): Promise<LocaleStringModel> {
  const position = await db.taxonomy.findUnique({ where: { id: positionId }, select: { name: true } });
  const name = readLocalizedStrict(position?.name);
  const vi = name.vi.trim();
  const en = name.en.trim();
  return { vi: vi || en, en: en || vi };
}

/**
 * A slug that no other job (deleted ones included, the column is unique) uses yet: several
 * postings can share a position title, so "-2", "-3"... is appended when needed.
 */
async function uniqueJobSlug(title: string, exceptId?: string): Promise<string> {
  const base = slugify(title, { fallback: "job" });
  let slug = base;
  for (let suffix = 2; ; suffix++) {
    const holder = await db.job.findUnique({ where: { slug }, select: { id: true } });
    if (!holder || holder.id === exceptId) return slug;
    slug = `${base}-${suffix}`;
  }
}

/**
 * After a save: an "Đang tuyển" posting whose deadline has passed becomes "Hết hạn" right away
 * (see expireOverdueJobs), and the row is read again so the response shows it.
 */
async function expireIfOverdue<T extends { id: string; status: string }>(job: T): Promise<T> {
  if (job.status !== "OPEN") return job;
  try {
    const expired = await expireOverdueJobs();
    if (expired === 0) return job;
    return ((await db.job.findFirst({ where: { id: job.id } })) as T | null) ?? job;
  } catch (error) {
    // The save itself succeeded; a failed expiry check must not turn it into an error.
    console.error("[job-expiry] check after save failed:", error);
    return job;
  }
}

/** Gắn taxonomy info, hỗ trợ nhiều location ID nối bằng dấu phẩy. */
async function withTaxonomyInfo<T extends JobTaxonomyColumns>(job: T) {
  const locationIds = splitIds(job.locationIds);
  const taxMap = await loadTaxonomyMap([
    job.departmentId,
    ...locationIds,
    job.workTypeId,
    job.salaryId,
    job.experienceId,
    job.positionId,
  ]);

  const departmentId = job.departmentId ?? undefined;
  const workTypeId = job.workTypeId ?? undefined;
  const salaryId = job.salaryId ?? undefined;
  const experienceId = job.experienceId ?? undefined;
  const positionId = job.positionId ?? undefined;
  const locationsInfo = locationIds
    .map((id) => taxMap.get(id))
    .filter((value): value is TaxonomyInfo => Boolean(value));

  return {
    ...job,
    departmentId,
    locationIds: locationIds.join(",") || undefined,
    workTypeId,
    salaryId,
    experienceId,
    positionId,
    departmentInfo: departmentId ? taxMap.get(departmentId) : undefined,
    locationInfo: locationsInfo[0],
    locationsInfo,
    workTypeInfo: workTypeId ? taxMap.get(workTypeId) : undefined,
    salaryInfo: salaryId ? taxMap.get(salaryId) : undefined,
    experienceInfo: experienceId ? taxMap.get(experienceId) : undefined,
    positionInfo: positionId ? taxMap.get(positionId) : undefined,
  };
}

export class AdminJobService extends BaseService {
  async findMany(query: JobModelQuery = {}) {
    await expireOverdueJobsBeforeRead();
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const skip = (page - 1) * limit;

    // `db` extension tự thêm isdelete:false cho findMany/findFirst nhưng KHÔNG cho count
    // — thêm thủ công để count khớp với danh sách.
    const where: Record<string, unknown> = { isdelete: false };

    if (query.status) {
      where.status = query.status;
    }

    if (query.departmentId) {
      where.departmentId = await assertValidTaxonomyId(
        query.departmentId,
        "department",
        "departmentId",
      );
    }

    if (query.locationIds) {
      // Public taxonomy trả `code`, còn Job lưu taxonomy UUID; chuẩn hóa trước khi lọc.
      const locationIds = await Promise.all(
        splitIds(query.locationIds).map((id) => assertValidTaxonomyId(id, "location", "locationIds")),
      );
      // locationIds lưu dạng CSV; so khớp token đầy đủ để tránh nhầm ID con.
      const locationMatches = locationIds.flatMap((id) => [
        { locationIds: id },
        { locationIds: { startsWith: `${id},` } },
        { locationIds: { endsWith: `,${id}` } },
        { locationIds: { contains: `,${id},` } },
      ]);
      if (locationMatches.length) {
        const filters = (where.AND as unknown[] | undefined) ?? [];
        filters.push({ OR: locationMatches });
        where.AND = filters;
      }
    }

    if (query.workTypeId) {
      where.workTypeId = await assertValidTaxonomyId(query.workTypeId, "workType", "workTypeId");
    }

    if (query.salaryId) {
      where.salaryId = await assertValidTaxonomyId(query.salaryId, "salary", "salaryId");
    }

    if (query.experienceId) {
      where.experienceId = await assertValidTaxonomyId(query.experienceId, "experience", "experienceId");
    }

    const search = query.search?.trim();
    if (search) {
      // Prisma JsonFilter không có mode insensitive; tìm trên trường JSON bằng PostgreSQL ILIKE.
      const fields = [
        Prisma.raw('"slug"'),
        ...["title", "description", "summary", "requirements"].flatMap((field) =>
          ["en", "vi"].map((locale) => Prisma.raw(`"${field}"->>'${locale}'`)),
        ),
      ];
      const matchingJobs = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT id FROM jobs
        WHERE isdelete = false AND (${Prisma.join(
          fields.map((field) => Prisma.sql`${field} ILIKE ${`%${search}%`}`),
          " OR ",
        )})
      `);
      where.id = { in: matchingJobs.map(({ id }) => id) };
    }

    const [jobs, total] = await Promise.all([
      db.job.findMany({
        where,
        skip,
        take: limit,
        orderBy: { posted: "desc" },
      }),
      db.job.count({ where }),
    ]);

    // Gom toàn bộ taxonomy ID của trang kết quả rồi truy vấn 1 lần.
    const taxMap = await loadTaxonomyMap(
      jobs.flatMap((job) => [
        job.departmentId,
        ...splitIds(job.locationIds),
        job.workTypeId,
        job.salaryId,
        job.experienceId,
        job.positionId,
      ]),
    );

    const formattedJobs = jobs.map((job) => {
      const departmentId = job.departmentId ?? undefined;
      const workTypeId = job.workTypeId ?? undefined;
      const salaryId = job.salaryId ?? undefined;
      const experienceId = job.experienceId ?? undefined;
      const positionId = job.positionId ?? undefined;
      const locationIds = splitIds(job.locationIds);
      const locationsInfo = locationIds
        .map((id) => taxMap.get(id))
        .filter((value): value is TaxonomyInfo => Boolean(value));

      return {
        ...job,
        departmentId,
        locationIds: locationIds.join(",") || undefined,
        workTypeId,
        salaryId,
        experienceId,
        positionId,
        departmentInfo: departmentId ? taxMap.get(departmentId) : undefined,
        locationInfo: locationsInfo[0],
        locationsInfo,
        workTypeInfo: workTypeId ? taxMap.get(workTypeId) : undefined,
        salaryInfo: salaryId ? taxMap.get(salaryId) : undefined,
        experienceInfo: experienceId ? taxMap.get(experienceId) : undefined,
        positionInfo: positionId ? taxMap.get(positionId) : undefined,
      };
    });

    return {
      jobs: formattedJobs,
      total,
      ...paginationMeta(page, limit, total, { clamp: false }),
    };
  }

  async findById(id: string) {
    await expireOverdueJobsBeforeRead();
    // findUnique không qua extension — dùng findFirst để extension tự lọc isdelete.
    const job = await db.job.findFirst({
      where: { id },
    });

    if (!job) {
      return null;
    }

    return withTaxonomyInfo(job);
  }

  /** Public listings only expose live jobs and include resolved taxonomy labels. */
  async findPublic(query: Omit<JobModelQuery, "status"> = {}) {
    return this.findMany({ ...query, status: "OPEN" });
  }

  /** Public detail exposes open or closed jobs, but never drafts or paused jobs. */
  async findPublicById(id: string) {
    await expireOverdueJobsBeforeRead();
    const job = await db.job.findFirst({
      where: {
        id,
        isdelete: false,
        status: { in: ["OPEN", "EXPIRED", "CLOSED"] },
      },
    });

    return job ? withTaxonomyInfo(job) : null;
  }

  async create(data: JobModel) {
    // Xác thực ID rồi gán trực tiếp vào 3 cột trên bảng Job.
    const departmentId = data.departmentId
      ? await assertValidTaxonomyId(data.departmentId, "department", "departmentId")
      : undefined;
    const locationIds = splitIds(data.locationIds);
    for (const id of locationIds) {
      await assertValidTaxonomyId(id, "location", "locationIds");
    }
    const locationIdsStr = locationIds.length ? locationIds.join(",") : undefined;
    const workTypeId = data.workTypeId
      ? await assertValidTaxonomyId(data.workTypeId, "workType", "workTypeId")
      : undefined;
    const salaryId = data.salaryId
      ? await assertValidTaxonomyId(data.salaryId, "salary", "salaryId")
      : undefined;
    const experienceId = data.experienceId
      ? await assertValidTaxonomyId(data.experienceId, "experience", "experienceId")
      : undefined;
    const positionId = await readPositionId(data.positionId);
    const requisitionId = await readRequisitionId(data.requisitionId);
    const title = positionId ? await positionTitle(positionId) : data.title;

    const deadline = parseDeadline(data.deadline);
    const job = await db.job.create({
      data: {
        slug: data.slug ?? (await uniqueJobSlug(title.en || title.vi || "")),
        ...(deadline && { deadline }),
        title: toLocalizedObj(title),
        ...(data.summary && { summary: toLocalizedObj(data.summary) }),
        description: formatLocalizedField(data.description),
        requirements: formatLocalizedField(data.requirements),
        benefits: formatLocalizedField(data.benefits),
        level: data.level
          ? toLocalizedObj(typeof data.level === "string" ? { en: data.level, vi: data.level } : data.level)
          : Prisma.JsonNull,
        languages: data.languages
          ? toLocalizedObj(typeof data.languages === "string" ? { en: data.languages, vi: data.languages } : data.languages)
          : Prisma.JsonNull,
        applicants: 0,
        featured: data.isFeatured ?? false,
        headcount: normalizeHeadcount(data.headcount),
        extraFields: normalizeJobQuestions(data.extraFields) as unknown as Prisma.InputJsonValue,
        contactName: data.contactName?.trim() || null,
        contactEmail: data.contactEmail?.trim() || null,
        status: data.status ?? "DRAFT",
        posted: new Date(),
        ...(departmentId !== undefined && { departmentId }),
        ...(locationIdsStr !== undefined && { locationIds: locationIdsStr }),
        ...(workTypeId !== undefined && { workTypeId }),
        ...(salaryId !== undefined && { salaryId }),
        ...(experienceId !== undefined && { experienceId }),
        ...(positionId && { positionId }),
        ...(requisitionId && { requisitionId }),
      },
    });

    return withTaxonomyInfo(await expireIfOverdue(job));
  }

  async update(id: string, data: JobModel) {
    const departmentId = data.departmentId
      ? await assertValidTaxonomyId(data.departmentId, "department", "departmentId")
      : undefined;
    const locationIds = splitIds(data.locationIds);
    for (const id of locationIds) {
      await assertValidTaxonomyId(id, "location", "locationIds");
    }
    const locationIdsStr = locationIds.length ? locationIds.join(",") : undefined;
    const workTypeId = data.workTypeId
      ? await assertValidTaxonomyId(data.workTypeId, "workType", "workTypeId")
      : undefined;
    const salaryId = data.salaryId
      ? await assertValidTaxonomyId(data.salaryId, "salary", "salaryId")
      : undefined;
    const experienceId = data.experienceId
      ? await assertValidTaxonomyId(data.experienceId, "experience", "experienceId")
      : undefined;
    const positionId = await readPositionId(data.positionId);
    const requisitionId = await readRequisitionId(data.requisitionId);
    const title = positionId ? await positionTitle(positionId) : data.title;

    const deadline = parseDeadline(data.deadline);
    const updateData: Record<string, unknown> = {
      ...(deadline && { deadline }),
      ...(title && { title: toLocalizedObj(title) }),
      ...(data.summary && { summary: toLocalizedObj(data.summary) }),
      ...(data.description !== undefined && { description: formatLocalizedField(data.description) }),
      ...(data.requirements !== undefined && { requirements: formatLocalizedField(data.requirements) }),
      ...(data.benefits !== undefined && { benefits: formatLocalizedField(data.benefits) }),
      ...(data.status && { status: data.status }),
      ...(data.isFeatured !== undefined && { featured: data.isFeatured }),
      ...(data.headcount !== undefined && { headcount: normalizeHeadcount(data.headcount) }),
      ...(data.extraFields !== undefined && { extraFields: normalizeJobQuestions(data.extraFields) }),
      ...(data.contactName !== undefined && { contactName: data.contactName?.trim() || null }),
      ...(data.contactEmail !== undefined && { contactEmail: data.contactEmail?.trim() || null }),
      ...(data.level !== undefined && {
        level: data.level === null ? null : toLocalizedObj(typeof data.level === "string" ? { en: data.level, vi: data.level } : data.level),
      }),
      ...(data.languages !== undefined && {
        languages: data.languages === null ? null : toLocalizedObj(typeof data.languages === "string" ? { en: data.languages, vi: data.languages } : data.languages),
      }),
      ...(departmentId && { departmentId }),
      ...(data.locationIds !== undefined && { locationIds: locationIdsStr || null }),
      ...(workTypeId && { workTypeId }),
      ...(salaryId && { salaryId }),
      ...(experienceId && { experienceId }),
      ...(positionId !== undefined && { positionId }),
      ...(requisitionId !== undefined && { requisitionId }),
    };

    const job = await db.job.update({
      where: { id },
      data: updateData,
    });

    return withTaxonomyInfo(await expireIfOverdue(job));
  }

  /** Cập nhật trạng thái hiển thị của job (DRAFT/OPEN/PAUSED/EXPIRED/CLOSED). */
  async changeStatus(id: string, status: JobStatus) {
    const job = await db.job.update({
      where: { id },
      data: { status },
    });

    return withTaxonomyInfo(await expireIfOverdue(job));
  }

  /** Xoá mềm: set isdelete=true để giữ lại lịch sử ứng viên (Candidate FK -> Job). */
  async delete(id: string) {
    return db.job.update({
      where: { id },
      data: softDeleteData("system_delete"),
    });
  }

  /** Đề xuất tuyển dụng for the job form, newest first (soft-deleted ones are skipped). */
  async getRequisitionOptions(): Promise<JobRequisitionOption[]> {
    const rows = await db.requisition.findMany({
      orderBy: { created_at: "desc" },
      select: { id: true, code: true, requisitionname: true, positionId: true, status: true },
    });
    return rows.map(({ requisitionname, ...row }) => ({ ...row, name: requisitionname }));
  }

  /**
   * Danh mục cho form Job: gom theo `departments` / `locations` / `workTypes` / `salaries` / `experiences` / `positions`,
   * trả về { id, code, type, label } để client gửi đúng `id` khi submit.
   */
  async getTaxonomies() {
    const rows = await db.taxonomy.findMany({ orderBy: { created_at: "asc" } });

    const groups: Record<string, TaxonomyInfo[]> = {
      departments: [],
      locations: [],
      workTypes: [],
      salaries: [],
      experiences: [],
      positions: [],
    };

    for (const row of rows) {
      const key = toBucketKey(normalizeTaxonomyType(row.type));
      if (!key) continue;
      groups[key].push(toTaxonomyInfo(row));
    }

    return groups;
  }
}