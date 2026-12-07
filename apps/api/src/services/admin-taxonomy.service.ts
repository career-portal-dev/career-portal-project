import { db } from "@career-portal/database";
import { TAXONOMY_CODE_PATTERN } from "@career-portal/types";
import {
  BaseService,
  readLocalized,
  readLocalizedStrict,
  slugify as baseSlugify,
  softDeleteData,
} from "./base.service";

export type Localized = { vi: string; en: string };
export type TaxonomyType =
  | "department"
  | "workType"
  | "salary"
  | "experience"
  | "location"
  | "education"
  | "position";
export type TaxonomyItemDto = { id: string; code: string; type: string; label: Localized; usageCount?: number };
export type CustomGroupDto = { key: string; label: Localized; items: TaxonomyItemDto[] };
export type TaxonomyResult = {
  taxonomies: Record<TaxonomyType, TaxonomyItemDto[]>;
  customGroups: CustomGroupDto[];
};

type DefaultItem = { code: string; label: Localized };

const BUILT_IN_TYPES: TaxonomyType[] = [
  "department",
  "workType",
  "salary",
  "experience",
  "location",
  "education",
  "position",
];
const DEFAULTS: Record<TaxonomyType, DefaultItem[]> = {
  department: [
    { code: "engineering", label: { vi: "Công nghệ", en: "Engineering" } },
    { code: "design", label: { vi: "Thiết kế", en: "Design" } },
    { code: "people", label: { vi: "Nhân sự", en: "People" } },
    { code: "sales", label: { vi: "Kinh doanh", en: "Sales" } },
    { code: "marketing", label: { vi: "Marketing", en: "Marketing" } },
    { code: "operations", label: { vi: "Vận hành", en: "Operations" } },
  ],
  workType: [
    { code: "full-time", label: { vi: "Toàn thời gian", en: "Full-time" } },
    { code: "part-time", label: { vi: "Bán thời gian", en: "Part-time" } },
    { code: "hybrid", label: { vi: "Kết hợp từ xa", en: "Hybrid" } },
    { code: "remote", label: { vi: "Làm việc từ xa", en: "Remote" } },
    { code: "internship", label: { vi: "Thực tập", en: "Internship" } },
    { code: "contract", label: { vi: "Hợp đồng thời vụ", en: "Contract" } },
  ],
  salary: [
    { code: "negotiable", label: { vi: "Thỏa thuận", en: "Negotiable" } },
    { code: "s-10-15", label: { vi: "10 – 15 triệu VNĐ", en: "10 – 15M VND" } },
    { code: "s-15-25", label: { vi: "15 – 25 triệu VNĐ", en: "15 – 25M VND" } },
    { code: "s-25-40", label: { vi: "25 – 40 triệu VNĐ", en: "25 – 40M VND" } },
    { code: "s-40-60", label: { vi: "40 – 60 triệu VNĐ", en: "40 – 60M VND" } },
    { code: "s-60-plus", label: { vi: "Trên 60 triệu VNĐ", en: "Above 60M VND" } },
  ],
  experience: [
    { code: "none", label: { vi: "Chưa yêu cầu kinh nghiệm", en: "No experience required" } },
    { code: "under-1", label: { vi: "Dưới 1 năm", en: "Less than 1 year" } },
    { code: "1-3", label: { vi: "1 – 3 năm", en: "1 – 3 years" } },
    { code: "3-5", label: { vi: "3 – 5 năm", en: "3 – 5 years" } },
    { code: "over-5", label: { vi: "Trên 5 năm", en: "More than 5 years" } },
  ],
  location: [
    { code: "hanoi", label: { vi: "Hà Nội", en: "Hanoi" } },
    { code: "hcmc", label: { vi: "TP. Hồ Chí Minh", en: "Ho Chi Minh City" } },
    { code: "danang", label: { vi: "Đà Nẵng", en: "Da Nang" } },
    { code: "remote-vn", label: { vi: "Toàn quốc / Từ xa", en: "Nationwide / Remote" } },
  ],
  // HRIS education levels (also seeded by migration 20261205000000_seed_education_levels);
  // English names are left for admins to fill in.
  education: [
    { code: "ED1", label: { vi: "Tiểu học", en: "" } },
    { code: "ED2", label: { vi: "Trung học cơ sở", en: "" } },
    { code: "ED3", label: { vi: "Phổ Thông Trung Học", en: "" } },
    { code: "ED4", label: { vi: "Trung cấp", en: "" } },
    { code: "ED5", label: { vi: "Cao Đẳng", en: "" } },
    { code: "ED6", label: { vi: "Đại học", en: "" } },
    { code: "ED7", label: { vi: "Sau Đại Học", en: "" } },
  ],
  // Positions start empty: admins enter them with their HRIS codes.
  position: [],
};

/** Item name as entered (trimmed): an empty English name stays empty. */
function enteredLocalized(value: unknown): Localized {
  const raw = readLocalizedStrict(value);
  return { vi: raw.vi.trim(), en: raw.en.trim() };
}

function localized(value: unknown): Localized {
  return readLocalized(value);
}

function slugify(value: string): string {
  return baseSlugify(value, { maxLength: 60, fallback: "muc-moi" });
}

/**
 * `stored: true` returns the names exactly as stored (an empty English name stays empty), for
 * the admin editor; otherwise vi/en fill in for each other, for public consumers.
 */
function readItem(
  raw: { id: string; code: string; type: string; name: unknown },
  stored = false,
): TaxonomyItemDto {
  // Public consumers use the database ID stored on Job taxonomy fields; code remains the stable slug.
  return {
    id: raw.id,
    code: raw.code,
    type: raw.type,
    label: stored ? readLocalizedStrict(raw.name) : localized(raw.name),
  };
}

/** Thrown for an invalid or taken item code; the controller turns it into a 400 / 409. */
export class TaxonomyCodeError extends Error {
  constructor(
    readonly code: "INVALID_CODE" | "CODE_TAKEN",
    message: string,
  ) {
    super(message);
  }
}

function normalizeCode(value: string): string {
  const code = value.trim();
  if (!TAXONOMY_CODE_PATTERN.test(code)) {
    throw new TaxonomyCodeError(
      "INVALID_CODE",
      "Code may only contain letters, digits, '.', '_' and '-' (max 100 characters)",
    );
  }
  return code;
}

function emptyTaxonomies(): Record<TaxonomyType, TaxonomyItemDto[]> {
  return {
    department: [],
    workType: [],
    salary: [],
    experience: [],
    location: [],
    education: [],
    position: [],
  };
}

export class AdminTaxonomyService extends BaseService {
  /** `stored: true` (admin editor) returns names as stored; see readItem. */
  async list({ stored = false }: { stored?: boolean } = {}): Promise<TaxonomyResult> {
    const [rows, jobs] = await Promise.all([
      db.taxonomy.findMany({ where: { isdelete: false }, orderBy: { created_at: "asc" } }),
      db.job.findMany({
        where: { isdelete: false },
        select: {
          departmentId: true,
          workTypeId: true,
          salaryId: true,
          experienceId: true,
          positionId: true,
          locationIds: true,
        },
      }),
    ]);
    const usageCounts = new Map<string, number>();
    const addUsage = (id: string | null) => {
      if (id) usageCounts.set(id, (usageCounts.get(id) ?? 0) + 1);
    };
    for (const job of jobs) {
      addUsage(job.departmentId);
      addUsage(job.workTypeId);
      addUsage(job.salaryId);
      addUsage(job.experienceId);
      addUsage(job.positionId);
      for (const locationId of new Set((job.locationIds ?? "").split(",").map((id) => id.trim()).filter(Boolean))) {
        addUsage(locationId);
      }
    }
    const withUsage = (item: TaxonomyItemDto): TaxonomyItemDto => ({
      ...item,
      usageCount: usageCounts.get(item.id) ?? 0,
    });
    const taxonomies = emptyTaxonomies();
    const groups = new Map<string, CustomGroupDto>();
    for (const row of rows) {
      if (BUILT_IN_TYPES.includes(row.type as TaxonomyType)) {
        taxonomies[row.type as TaxonomyType].push(withUsage(readItem(row, stored)));
        continue;
      }
      if (row.type === "newsCategory") continue;
      const key = row.type.startsWith("custom:") ? row.type.slice(7) : row.type;
      let group = groups.get(key);
      if (!group) {
        group = { key, label: { vi: key, en: key }, items: [] };
        groups.set(key, group);
      }
      if (row.code === "__group__") group.label = localized(row.name);
      else group.items.push(withUsage(readItem(row, stored)));
    }
    return { taxonomies, customGroups: [...groups.values()] };
  }

  /**
   * Makes `code` usable for `exceptId` (or a new item): fails when an active item holds it,
   * and frees it from a soft-deleted item (code and slug are unique across deleted rows too).
   */
  private async claimCode(code: string, slug: string, exceptId?: string): Promise<void> {
    for (const where of [{ code }, { slug }]) {
      // findUnique also sees soft-deleted rows (the db extension only filters findMany/findFirst).
      const holder = await db.taxonomy.findUnique({ where });
      if (!holder || holder.id === exceptId) continue;
      if (!holder.isdelete) {
        throw new TaxonomyCodeError("CODE_TAKEN", `Code "${code}" is already used by another item`);
      }
      const freed = `${holder.code}~deleted-${holder.id.slice(0, 8)}`;
      await db.taxonomy.update({
        where: { id: holder.id },
        data: { code: freed.slice(0, 100), slug: `${holder.slug}~deleted-${holder.id}` },
      });
    }
  }

  /** `actor` is stored in usercreate_at ("admin" for the admin editor, "hris_sync" for HRIS). */
  async create(type: string, label: Localized, requestedCode?: string, actor = "admin"): Promise<TaxonomyItemDto> {
    const normalized = enteredLocalized(label);
    const storedType = BUILT_IN_TYPES.includes(type as TaxonomyType) || type.startsWith("custom:")
      ? type
      : `custom:${type}`;
    if (requestedCode?.trim()) {
      const code = normalizeCode(requestedCode);
      await this.claimCode(code, `${storedType}-${code}`);
      const row = await db.taxonomy.create({
        data: { code, type: storedType, name: normalized, slug: `${storedType}-${code}`, usercreate_at: actor },
      });
      return readItem(row, true);
    }
    const codeBase = slugify(normalized.en || normalized.vi || "muc-moi");
    let code = codeBase;
    let suffix = 2;
    while (await db.taxonomy.findFirst({ where: { code } })) code = `${codeBase}-${suffix++}`;

    while (true) {
      try {
        const row = await db.taxonomy.create({ data: { code, type: storedType, name: normalized, slug: `${storedType}-${code}`, usercreate_at: actor } });
        return readItem(row, true);
      } catch (error) {
        if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "P2002") throw error;
        code = `${codeBase}-${suffix++}`;
        while (await db.taxonomy.findFirst({ where: { code } })) code = `${codeBase}-${suffix++}`;
      }
    }
  }

  private async findActive(idOrCode: string) {
    const row = await db.taxonomy.findFirst({
      where: { isdelete: false, OR: [{ id: idOrCode }, { code: idOrCode }] },
    });
    if (!row) throw new Error("Taxonomy item not found");
    return row;
  }

  async update(id: string, label: Localized, requestedCode?: string): Promise<TaxonomyItemDto> {
    const normalized = enteredLocalized(label);
    if (!normalized.vi && !normalized.en) throw new Error("label must contain vi or en text");
    const existing = await this.findActive(id);
    const code = requestedCode === undefined ? existing.code : normalizeCode(requestedCode);
    const codeData: { code?: string; slug?: string } = {};
    if (code !== existing.code) {
      const slug = `${existing.type}-${code}`;
      await this.claimCode(code, slug, existing.id);
      codeData.code = code;
      codeData.slug = slug;
    }
    const row = await db.taxonomy.update({
      where: { id: existing.id },
      data: { name: normalized, ...codeData, userupdated_at: "admin" },
    });
    return readItem(row, true);
  }

  async move(id: string, direction: -1 | 1): Promise<void> {
    const current = await this.findActive(id);
    const rows = await db.taxonomy.findMany({ where: { type: current.type, isdelete: false }, orderBy: { created_at: "asc" } });
    const index = rows.findIndex((row) => row.id === current.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= rows.length) return;
    const other = rows[target]!;
    const currentTime = current.created_at;
    await db.$transaction([
      db.taxonomy.update({ where: { id: current.id }, data: { created_at: other.created_at } }),
      db.taxonomy.update({ where: { id: other.id }, data: { created_at: currentTime } }),
    ]);
  }

  async delete(id: string): Promise<void> {
    const row = await this.findActive(id);
    await db.taxonomy.update({ where: { id: row.id }, data: softDeleteData("admin") });
  }

  async createGroup(label: Localized): Promise<CustomGroupDto> {
    const normalized = localized(label);
    if (!normalized.vi && !normalized.en) throw new Error("label must contain vi or en text");
    const base = slugify(normalized.en || normalized.vi);
    let key = base;
    let suffix = 2;
    while (await db.taxonomy.findFirst({ where: { type: `custom:${key}`, isdelete: false } })) key = `${base}-${suffix++}`;
    await db.taxonomy.create({ data: { code: "__group__", type: `custom:${key}`, name: normalized, slug: `custom-${key}`, usercreate_at: "admin" } });
    return { key, label: normalized, items: [] };
  }

  async deleteGroup(key: string): Promise<void> {
    await db.taxonomy.updateMany({ where: { type: `custom:${key}`, isdelete: false }, data: softDeleteData("admin") });
  }

  async reset(): Promise<TaxonomyResult> {
    // Xoá mềm toàn bộ mục built-in (kể cả bản ghi seed cũ) rồi khôi phục giá trị mặc định.
    await db.taxonomy.updateMany({
      where: { type: { in: [...BUILT_IN_TYPES] }, isdelete: false },
      data: softDeleteData("admin"),
    });
    for (const type of BUILT_IN_TYPES) {
      for (const item of DEFAULTS[type]) {
        await db.taxonomy.upsert({
          where: { code: item.code },
          update: { type, name: item.label, slug: `${type}-${item.code}`, isdelete: false, userupdated_at: "admin" },
          create: { code: item.code, type, name: item.label, slug: `${type}-${item.code}`, usercreate_at: "admin" },
        });
      }
    }
    return this.list({ stored: true });
  }
}

export const adminTaxonomyService = new AdminTaxonomyService();
