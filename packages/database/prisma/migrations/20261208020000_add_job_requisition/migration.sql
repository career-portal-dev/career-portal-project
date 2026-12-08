-- AlterTable: the Đề xuất tuyển dụng (requisition) a job posting recruits for.
ALTER TABLE "jobs" ADD COLUMN "requisitionId" VARCHAR(100);

-- CreateIndex
CREATE INDEX "jobs_requisitionId_idx" ON "jobs"("requisitionId");

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "requisitions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
