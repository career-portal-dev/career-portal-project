// Load .env BEFORE Prisma client initializes (import hoisting would otherwise
// instantiate PrismaClient before DATABASE_URL exists).
import "dotenv/config";

import express from "express";
import type { NextFunction, Request, Response } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import path from "node:path";
import { db } from "@career-portal/database";
import {
  ApplyJobSchema,
  ContactSchema,
  DATE_OF_BIRTH_FIELD_ID,
  EXPERIENCE_YEARS_FIELD_ID,
  EXPERIENCE_YEARS_MAX,
  GENDER_FIELD_ID,
  ID_NUMBER_FIELD_ID,
  OpenApplicationSchema,
  parseDateOfBirth,
  parseExperienceYears,
  parseGender,
  parseIdNumber,
} from "@career-portal/types";
import { adminJobsRoutes } from "./routes/admin-jobs.routes";
import { adminRequisitionRoutes } from "./routes/admin-requisitions.routes";
import { adminCandidateRoutes } from "./routes/admin-candidates.routes";
import { adminUserRoutes } from "./routes/admin-users.routes";
import { adminNewsRoutes } from "./routes/admin-news.routes";
import { adminTaxonomyRoutes } from "./routes/admin-taxonomies.routes";
import { adminFormConfigRoutes } from "./routes/admin-form-config.routes";
import { adminSiteConfigRoutes } from "./routes/admin-site-config.routes";
import { adminContactRoutes } from "./routes/admin-contacts.routes";
import { adminActivityRoutes } from "./routes/admin-activity.routes";
import { publicJobsRoutes } from "./routes/public-jobs.routes";
import { integrationsRoutes } from "./routes/integrations.routes";
import { adminTaxonomyService } from "./services/admin-taxonomy.service";
import { adminFormConfigService } from "./services/admin-form-config.service";
import { adminSiteConfigService } from "./services/admin-site-config.service";
import { newsRoutes } from "./routes/news.routes";
import { authRoutes } from "./routes/auth.routes";
import { UPLOAD_DIR, uploadCv } from "./middleware/upload";
import multer from "multer";
import { bootstrapDatabase } from "./bootstrap";
import { expireOverdueJobsBeforeRead, startJobExpiryTimer } from "./services/job-expiry.service";

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const HOST = process.env.HOST?.trim() || undefined;

// IIS (ASP.NET Core Module) and the Vite dev proxy forward from loopback; trust their
// X-Forwarded-* headers so req.ip / req.protocol reflect the real client.
app.set("trust proxy", "loopback");
app.disable("x-powered-by");

app.use(cors({
  origin: process.env.CLIENT_URL || "http://localhost:5173",
  credentials: true,
}));
app.use((_, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});
app.use(cookieParser());
// Site configuration embeds uploaded images (logo, hero, leaders; up to 1 MB each, ~1.4 MB as
// base64 data URLs), far above the 100 KB default. Only this admin route gets the larger limit;
// keep it below maxAllowedContentLength in scripts/deploy/iis/api/web.config.
app.use("/api/admin/site-config", express.json({ limit: "25mb" }));
// HRIS integration: own body parsers (form-encoded OAuth token, 2 MB position sync), so it is
// mounted before the default JSON parser.
app.use("/api/integrations", integrationsRoutes);
app.use(express.json());

// Phục vụ file đã upload (ảnh bìa, CV). Trên IIS, request /uploads/* tới site web được
// iis-launch.mjs chuyển sang /api/uploads/* (ứng dụng IIS /api chỉ nhận đường dẫn /api/...).
app.use("/uploads", express.static(UPLOAD_DIR));
app.use("/api/uploads", express.static(UPLOAD_DIR));

// API: Jobs công khai (mở) — danh sách job đang tuyển + chi tiết, không cần đăng nhập.
app.use("/api/jobs", publicJobsRoutes);

const applyCvUpload = (req: Request, res: Response, next: NextFunction) => {
  uploadCv.single("cv")(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      res.status(400).json({ success: false, error: "CV file must not exceed 5MB" });
      return;
    }
    res.status(400).json({
      success: false,
      error: error instanceof Error ? error.message : "Invalid CV file",
    });
  });
};

// API: Nộp hồ sơ ứng tuyển
app.post("/api/jobs/:jobId/apply", applyCvUpload, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: "CV file is required" });
    }

    let formData: unknown = req.body.formData;
    if (typeof formData === "string") {
      try {
        formData = JSON.parse(formData);
      } catch {
        return res.status(400).json({ success: false, error: "Invalid form data" });
      }
    }

    const validation = ApplyJobSchema.safeParse({
      ...req.body,
      formData,
      jobId: req.params.jobId,
    });

    if (!validation.success) {
      return res.status(400).json({ errors: validation.error.format() });
    }

    const { jobId, name, email, phone, address, coverLetter } = validation.data;

    // Fixed HRIS fields: experience is stored as a number of years, gender as the HRIS
    // enum name (Male/Female). Hidden fields are dropped; required visible ones must be set.
    const answers: Record<string, string | number | boolean> = { ...(validation.data.formData ?? {}) };
    const formFields = (await adminFormConfigService.get()).sections.flatMap((section) => section.fields);
    const isHiddenField = (id: string) => formFields.find((field) => field.id === id)?.hidden === true;
    const lockedChecks = [
      {
        id: EXPERIENCE_YEARS_FIELD_ID,
        parse: parseExperienceYears,
        invalid: `Years of experience must be a number from 0 to ${EXPERIENCE_YEARS_MAX}`,
      },
      { id: GENDER_FIELD_ID, parse: parseGender, invalid: "Gender must be Male or Female" },
      {
        id: ID_NUMBER_FIELD_ID,
        parse: parseIdNumber,
        invalid: "Citizen ID / passport must be 12 digits, or 6 to 9 letters and digits",
      },
      {
        id: DATE_OF_BIRTH_FIELD_ID,
        parse: parseDateOfBirth,
        invalid: "Date of birth must be a valid past date (YYYY-MM-DD)",
      },
    ];
    for (const check of lockedChecks) {
      const field = formFields.find((item) => item.id === check.id);
      const raw = answers[check.id];
      const empty = raw === undefined || (typeof raw === "string" && !raw.trim());
      if (!field || field.hidden || empty) {
        delete answers[check.id];
        if (field && !field.hidden && field.required) {
          return res.status(400).json({ success: false, error: `${check.id} is required`, field: check.id });
        }
        continue;
      }
      const parsed = check.parse(raw);
      if (parsed === null) {
        return res.status(400).json({ success: false, error: check.invalid, field: check.id });
      }
      answers[check.id] = parsed;
    }

    // Current location (sent as `address`) and cover letter have their own request fields.
    const ownFieldValues: Record<string, string | undefined> = { city: address, coverLetter };
    for (const [id, value] of Object.entries(ownFieldValues)) {
      const field = formFields.find((item) => item.id === id);
      if (field && !field.hidden && field.required && !value?.trim()) {
        return res.status(400).json({ success: false, error: `${id} is required`, field: id });
      }
    }

    // Education questions: the answer is the code of an education level in Danh mục. The
    // first answered one is also stored in candidates.educationId.
    let educationId: string | null = null;
    for (const field of formFields) {
      if (field.type !== "education" || field.hidden) continue;
      const raw = answers[field.id];
      const code = typeof raw === "string" ? raw.trim() : "";
      if (!code) {
        delete answers[field.id];
        continue;
      }
      const level = await db.taxonomy.findFirst({
        where: { type: "education", code, isdelete: false },
        select: { id: true },
      });
      if (!level) {
        return res.status(400).json({ success: false, error: "Unknown education level", field: field.id });
      }
      answers[field.id] = code;
      educationId ??= level.id;
    }

    // An overdue posting is expired first, so it no longer accepts applications.
    await expireOverdueJobsBeforeRead();
    const job = await db.job.findFirst({
      where: { id: jobId, isdelete: false, status: "OPEN" },
      select: { id: true },
    });
    if (!job) {
      return res.status(409).json({
        success: false,
        error: "This job is not accepting applications",
      });
    }

    const emailDuplicate = await db.candidate.findFirst({
      where: { email },
      select: { id: true },
    });

    if (emailDuplicate) {
      return res.status(409).json({
        success: false,
        error: "Email is already in use",
        field: "email",
      });
    }

    const phoneDuplicate = await db.candidate.findFirst({
      where: { phone },
      select: { id: true },
    });

    if (phoneDuplicate) {
      return res.status(409).json({
        success: false,
        error: "Phone number is already in use",
        field: "phone",
      });
    }

    const idNumber = parseIdNumber(answers[ID_NUMBER_FIELD_ID]);
    const dateOfBirth = parseDateOfBirth(answers[DATE_OF_BIRTH_FIELD_ID]);

    const candidate = await db.$transaction(async (tx) => {
      const created = await tx.candidate.create({
        data: {
          code: `CAND-${Date.now()}`,
          jobId,
          name,
          email,
          phone,
          // Hidden fixed fields (city -> address, coverLetter) are not stored.
          address: isHiddenField("city") ? null : address || null,
          coverLetter: isHiddenField("coverLetter") ? undefined : coverLetter,
          cvFile: `/uploads/${req.file!.filename}`,
          formData: answers,
          // Fixed HRIS fields, also kept in their own columns.
          ...(typeof answers[EXPERIENCE_YEARS_FIELD_ID] === "number"
            ? { experienceYears: answers[EXPERIENCE_YEARS_FIELD_ID] }
            : {}),
          gender: parseGender(answers[GENDER_FIELD_ID]),
          idNumber,
          dateOfBirth: dateOfBirth ? new Date(`${dateOfBirth}T00:00:00.000Z`) : null,
          educationId,
          usercreate_at: "candidate_public",
        },
      });

      await tx.job.update({
        where: { id: jobId },
        data: { applicants: { increment: 1 } },
      });
      return created;
    });

    return res.status(201).json({ success: true, candidate });
  } catch (error) {
    console.error("POST apply error:", error);
    return res.status(500).json({ error: "Failed to submit application" });
  }
});

// API: Gửi hồ sơ tự do (mở) — lưu ứng viên chưa gắn tin vào Candidate (jobId null).
app.post("/api/open-applications", applyCvUpload, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: "CV file is required" });
    }

    const validation = OpenApplicationSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ errors: validation.error.format() });
    }

    const { name, email, phone, note } = validation.data;

    const emailDuplicate = await db.candidate.findFirst({
      where: { email },
      select: { id: true },
    });

    if (emailDuplicate) {
      return res.status(409).json({
        success: false,
        error: "Email is already in use",
        field: "email",
      });
    }

    if (phone) {
      const phoneDuplicate = await db.candidate.findFirst({
        where: { phone },
        select: { id: true },
      });

      if (phoneDuplicate) {
        return res.status(409).json({
          success: false,
          error: "Phone number is already in use",
          field: "phone",
        });
      }
    }

    const trimmedNote = note?.trim() ?? "";
    const candidate = await db.candidate.create({
      data: {
        code: `OPEN-${Date.now()}`,
        jobId: null,
        name,
        email,
        phone: phone ?? "",
        cvFile: `/uploads/${req.file.filename}`,
        notes: trimmedNote ? [{ author: "", at: "", body: { vi: trimmedNote, en: trimmedNote } }] : [],
        status: "NEW",
        usercreate_at: "candidate_open",
      },
    });

    return res.status(201).json({ success: true, data: { id: candidate.id, code: candidate.code } });
  } catch (error) {
    console.error("POST /api/open-applications error:", error);
    return res.status(500).json({ success: false, error: "Failed to submit open application" });
  }
});

// API: Liên hệ (mở) — lưu tin nhắn từ biểu mẫu trang Liên hệ.
app.post("/api/contacts", async (req, res) => {
  try {
    const validation = ContactSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ errors: validation.error.format() });
    }

    const { name, email, phone, subject, body } = validation.data;

    const contact = await db.contact.create({
      data: {
        code: `CONTACT-${Date.now()}`,
        name,
        email,
        phone: phone || null,
        subject,
        body,
        usercreate_at: "contact_public",
      },
    });

    return res.status(201).json({ success: true, data: { id: contact.id, code: contact.code } });
  } catch (error) {
    console.error("POST /api/contacts error:", error);
    return res.status(500).json({ success: false, error: "Failed to submit contact message" });
  }
});

// API: Danh mục dùng chung (mở) — phục vụ trang liệt kê việc làm và chi tiết tin tuyển dụng.
app.get("/api/taxonomies", async (_req, res) => {
  try {
    res.json({ success: true, data: await adminTaxonomyService.list() });
  } catch (error) {
    console.error("GET /api/taxonomies error:", error);
    res.status(500).json({ success: false, error: "Failed to fetch taxonomies" });
  }
});

// API: Form configuration (mở) — phục vụ trang ứng tuyển.
app.get("/api/form-config", async (_req, res) => {
  try {
    res.json({ success: true, data: await adminFormConfigService.get() });
  } catch (error) {
    console.error("GET /api/form-config error:", error);
    res.status(500).json({ success: false, error: "Failed to fetch form configuration" });
  }
});

// API: Site configuration (mở) — phục vụ toàn bộ website công khai.
app.get("/api/site-config", async (_req, res) => {
  try {
    res.json({ success: true, data: await adminSiteConfigService.get() });
  } catch (error) {
    console.error("GET /api/site-config error:", error);
    res.status(404).json({ success: false, error: "Site configuration not found" });
  }
});

// API Auth
app.use("/api/auth", authRoutes);

// API Admin: CRUD routes
app.use("/api/admin/jobs", adminJobsRoutes);
app.use("/api/admin/requisitions", adminRequisitionRoutes);
app.use("/api/admin/candidates", adminCandidateRoutes);
app.use("/api/admin/users", adminUserRoutes);
app.use("/api/admin/contacts", adminContactRoutes);
app.use("/api/admin/activity", adminActivityRoutes);
app.use("/api/admin/news", adminNewsRoutes);
app.use("/api/admin/taxonomies", adminTaxonomyRoutes);
app.use("/api/admin/form-config", adminFormConfigRoutes);
app.use("/api/admin/site-config", adminSiteConfigRoutes);

// API public: published news
app.use("/api/news", newsRoutes);

const onListening = () => {
  console.log(`🚀 Server running on http://${HOST ?? "localhost"}:${PORT}`);
};
// Create default configuration / first admin on an empty database, then start listening.
bootstrapDatabase()
  .catch((error) => console.error("[bootstrap] failed:", error))
  .finally(() => {
    // Move "Đang tuyển" postings past their deadline to "Hết hạn", now and every 10 minutes.
    startJobExpiryTimer();
    if (HOST) app.listen(PORT, HOST, onListening);
    else app.listen(PORT, onListening);
  });
