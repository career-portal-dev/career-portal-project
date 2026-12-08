-- CreateTable: recruitment requisitions; positionId comes from Danh mục > Vị trí (taxonomy type "position").
CREATE TABLE "requisitions" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(100),
    "requisitionname" VARCHAR(300),
    "positionId" VARCHAR(100),
    "deadline" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "usercreate_at" VARCHAR(255),
    "userupdated_at" VARCHAR(255),
    "isdelete" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "requisitions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "requisitions_code_key" ON "requisitions"("code");

-- CreateIndex
CREATE INDEX "requisitions_positionId_idx" ON "requisitions"("positionId");

-- AddForeignKey
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "taxonomies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
