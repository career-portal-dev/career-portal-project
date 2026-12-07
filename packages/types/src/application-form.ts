/**
 * Fixed ("locked") fields of the application form: the fields that map onto the candidate
 * record (and from there to HRIS). Admins cannot change their type, label or options and
 * cannot delete them; they may only show or hide them (and, for some, make them required).
 * Shared by the API (enforced when the form configuration is read, saved and submitted) and
 * the web app (form builder, apply form).
 */

type LocalizedText = { vi: string; en: string };

/** Gender values, matching the HRIS `Gender` enum (Male = Nam, Female = Nữ). */
export const GENDER_VALUES = ["Male", "Female"] as const;
export type Gender = (typeof GENDER_VALUES)[number];

export const EXPERIENCE_YEARS_FIELD_ID = "experienceYears";
export const GENDER_FIELD_ID = "gender";
export const EDUCATION_FIELD_ID = "education";

/** Upper bound for years of experience, to reject typos such as 2020. */
export const EXPERIENCE_YEARS_MAX = 60;

export type LockedFormFieldDefinition = {
  id: string;
  type: "text" | "email" | "tel" | "textarea" | "number" | "radio" | "education" | "file";
  label: LocalizedText;
  placeholder?: LocalizedText;
  fullWidth: boolean;
  maxLength?: number;
  /** Radio options; `en` is the stored value (the HRIS enum name). */
  options?: LocalizedText[];
  /** Section the field is added to when it is missing. */
  section: "profile" | "cv";
  /**
   * false: always shown (the API needs the value). true: admins can show or hide it.
   */
  canHide: boolean;
  /**
   * "always": always required; "never": always optional; "admin": admins choose.
   */
  required: "always" | "never" | "admin";
  /**
   * When the fixed field is missing but a question of this type exists (one an admin added
   * before the field was fixed), that question becomes the fixed field, keeping its position
   * and its hidden / required choices, instead of a second one being added.
   */
  adoptType?: string;
};

export const LOCKED_FORM_FIELDS: readonly LockedFormFieldDefinition[] = [
  {
    id: "fullName",
    type: "text",
    label: { vi: "Họ và tên", en: "Full name" },
    fullWidth: false,
    maxLength: 100,
    section: "profile",
    canHide: false,
    required: "always",
  },
  {
    id: "email",
    type: "email",
    label: { vi: "Email", en: "Email" },
    fullWidth: false,
    maxLength: 255,
    section: "profile",
    canHide: false,
    required: "always",
  },
  {
    id: "phone",
    type: "tel",
    label: { vi: "Số điện thoại", en: "Phone number" },
    fullWidth: false,
    maxLength: 20,
    section: "profile",
    canHide: false,
    required: "always",
  },
  {
    id: "city",
    type: "text",
    label: { vi: "Nơi ở hiện tại", en: "Current location" },
    fullWidth: false,
    maxLength: 100,
    section: "profile",
    canHide: true,
    required: "never",
  },
  {
    id: EXPERIENCE_YEARS_FIELD_ID,
    type: "number",
    label: { vi: "Kinh nghiệm làm việc (số năm)", en: "Work experience (years)" },
    placeholder: { vi: "Ví dụ: 0, 0.5, 1, 2", en: "e.g. 0, 0.5, 1, 2" },
    fullWidth: false,
    section: "profile",
    canHide: true,
    required: "admin",
  },
  {
    id: GENDER_FIELD_ID,
    type: "radio",
    label: { vi: "Giới tính", en: "Gender" },
    fullWidth: false,
    options: [
      { vi: "Nam", en: "Male" },
      { vi: "Nữ", en: "Female" },
    ],
    section: "profile",
    canHide: true,
    required: "admin",
  },
  {
    // Choices come from Danh mục > Trình độ học vấn; the answer is the level's code (ED1...).
    id: EDUCATION_FIELD_ID,
    type: "education",
    label: { vi: "Trình độ học vấn", en: "Education level" },
    fullWidth: false,
    section: "profile",
    canHide: true,
    required: "admin",
    adoptType: "education",
  },
  {
    id: "cv",
    type: "file",
    label: { vi: "Tải lên CV", en: "Upload your CV" },
    fullWidth: true,
    section: "cv",
    canHide: false,
    required: "always",
  },
  {
    id: "coverLetter",
    type: "textarea",
    label: { vi: "Thư giới thiệu", en: "Cover letter" },
    placeholder: {
      vi: "Vì sao bạn phù hợp với vị trí này?",
      en: "Why are you a good fit for this role?",
    },
    fullWidth: true,
    maxLength: 1000,
    section: "cv",
    canHide: true,
    required: "never",
  },
];

export function getLockedFormField(id: string): LockedFormFieldDefinition | undefined {
  return LOCKED_FORM_FIELDS.find((field) => field.id === id);
}

type FieldLike = {
  id: string;
  required: boolean;
  hidden?: boolean;
  locked?: boolean;
};

type SectionLike<F> = {
  id: string;
  includeJobFields: boolean;
  fields: F[];
};

/**
 * Returns the sections with every locked field present and reset to its fixed definition,
 * keeping only its position and the admin's `hidden` / `required` choices where the
 * definition allows them. A missing locked field is added (visible) to the end of its
 * section, or of the first section that does not hold role questions.
 */
export function withLockedFormFields<F extends FieldLike, S extends SectionLike<F>>(
  sections: S[],
): S[] {
  const next = sections.map((section) => ({ ...section, fields: [...section.fields] }));
  for (const definition of LOCKED_FORM_FIELDS) {
    let found = false;
    for (const section of next) {
      section.fields = section.fields.flatMap((field) => {
        if (field.id !== definition.id) return [field];
        // Keep the first occurrence only.
        if (found) return [];
        found = true;
        return [lockedField<F>(definition, field.required === true, field.hidden === true)];
      });
    }
    if (found) continue;
    if (definition.adoptType) {
      for (const section of next) {
        const index = section.fields.findIndex(
          (field) => (field as { type?: unknown }).type === definition.adoptType,
        );
        if (index < 0) continue;
        const adopted = section.fields[index]!;
        section.fields[index] = lockedField<F>(definition, adopted.required === true, adopted.hidden === true);
        found = true;
        break;
      }
      if (found) continue;
    }
    const target =
      next.find((section) => section.id === definition.section) ??
      next.find((section) => !section.includeJobFields) ??
      next[0];
    if (target) target.fields.push(lockedField<F>(definition, false, false));
  }
  return next;
}

function lockedField<F>(
  definition: LockedFormFieldDefinition,
  required: boolean,
  hidden: boolean,
): F {
  return {
    id: definition.id,
    type: definition.type,
    label: { ...definition.label },
    ...(definition.placeholder ? { placeholder: { ...definition.placeholder } } : {}),
    required:
      definition.required === "always" ? true : definition.required === "never" ? false : required,
    fullWidth: definition.fullWidth,
    ...(definition.maxLength ? { maxLength: definition.maxLength } : {}),
    ...(definition.options ? { options: definition.options.map((option) => ({ ...option })) } : {}),
    hidden: definition.canHide ? hidden : false,
    locked: true,
  } as F;
}

/**
 * Parses years of experience: a whole or decimal number such as 0, 0.5, 1 or 2 ("," is
 * accepted as the decimal separator), between 0 and EXPERIENCE_YEARS_MAX, with at most two
 * decimals. Returns null when the value is empty or invalid.
 */
export function parseExperienceYears(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 && value <= EXPERIENCE_YEARS_MAX
      ? Math.round(value * 100) / 100
      : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim().replace(",", ".");
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return null;
  return parseExperienceYears(Number(text));
}

/** Parses a gender value; accepts the enum name (Male/Female) or its label (Nam/Nữ). */
export function parseGender(value: unknown): Gender | null {
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  if (text === "male" || text === "nam") return "Male";
  if (text === "female" || text === "nữ" || text === "nu") return "Female";
  return null;
}
