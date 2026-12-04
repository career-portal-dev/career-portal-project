-- AlterTable: education level the candidate chose on the apply form
-- (Danh mục > Trình độ học vấn); NULL when not given.
ALTER TABLE "candidates" ADD COLUMN "educationId" TEXT;

-- CreateIndex
CREATE INDEX "candidates_educationId_idx" ON "candidates"("educationId");

-- AddForeignKey
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_educationId_fkey" FOREIGN KEY ("educationId") REFERENCES "taxonomies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill from apply-form answers already stored in formData (the education question
-- stores the level's code, e.g. "ED6").
UPDATE "candidates" AS c
SET "educationId" = (
    SELECT t."id"
    FROM "taxonomies" AS t
    WHERE t."type" = 'education'
      AND t."isdelete" = false
      AND EXISTS (
          SELECT 1 FROM jsonb_each_text(c."formData") AS answer WHERE answer.value = t."code"
      )
    ORDER BY t."created_at"
    LIMIT 1
)
WHERE c."educationId" IS NULL
  AND jsonb_typeof(c."formData") = 'object';
