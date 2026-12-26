-- Rep assets (2026-12-27): an optional photo or PDF per asset, and delete to "Recently deleted" for 30 days
-- (restorable), like rep documents. Additive; existing rows have no file and are live.
ALTER TABLE "rep_equipment" ADD COLUMN "file_path" TEXT,
ADD COLUMN     "deleted_at" TIMESTAMP(3),
ADD COLUMN     "deleted_by" UUID;

CREATE INDEX "rep_equipment_rep_id_deleted_at_idx" ON "rep_equipment"("rep_id", "deleted_at");

ALTER TABLE "rep_equipment" ADD CONSTRAINT "rep_equipment_deleted_by_fkey" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
