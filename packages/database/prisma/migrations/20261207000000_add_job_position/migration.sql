-- AlterTable: position of the job posting, from Danh mục > Vị trí (taxonomy type "position").
ALTER TABLE "jobs" ADD COLUMN "positionId" VARCHAR(100);

-- CreateIndex
CREATE INDEX "jobs_positionId_idx" ON "jobs"("positionId");

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "taxonomies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
