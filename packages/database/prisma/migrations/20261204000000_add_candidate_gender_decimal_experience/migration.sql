-- CreateEnum: matches the HRIS `Gender` enum (Male = "Nam", Female = "Nữ").
CREATE TYPE "Gender" AS ENUM ('Male', 'Female');

-- AlterTable: gender from the apply form; NULL when not given.
ALTER TABLE "candidates" ADD COLUMN "gender" "Gender";

-- AlterTable: years of experience may be decimal (0.5, 1.5, ...).
ALTER TABLE "candidates" ALTER COLUMN "experienceYears" SET DATA TYPE DECIMAL(4,2);

-- Backfill both columns from apply-form answers already stored in formData.
UPDATE "candidates"
SET "experienceYears" = ("formData"->>'experienceYears')::DECIMAL(4,2)
WHERE "formData"->>'experienceYears' ~ '^\d{1,2}(\.\d{1,2})?$'
  AND ("formData"->>'experienceYears')::DECIMAL <= 60;

UPDATE "candidates"
SET "gender" = ("formData"->>'gender')::"Gender"
WHERE "formData"->>'gender' IN ('Male', 'Female');
