-- CreateEnum
CREATE TYPE "RequisitionStatus" AS ENUM ('Waiting', 'Approved', 'Submited', 'Rejected', 'Complete', 'NonComplete', 'Cancelled');

-- AlterTable: existing requisitions start as Waiting.
ALTER TABLE "requisitions" ADD COLUMN "status" "RequisitionStatus" NOT NULL DEFAULT 'Waiting';
