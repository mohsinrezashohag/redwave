-- Export layouts can be deleted (hidden for good) and an edit hides the version it replaced (2026-12-28).
-- Rows are never removed: an issued statement may point at one (#2).
ALTER TABLE "export_layouts" ADD COLUMN "deleted_at" TIMESTAMP(3);
ALTER TABLE "export_layouts" ADD COLUMN "replaced_by_id" UUID;

-- Backfill: an edit before today recorded the version it replaced in the audit log (before_json.replaces).
UPDATE "export_layouts" AS e
SET "replaced_by_id" = a."entity_id"
FROM "audit_log" AS a
WHERE a."entity_type" = 'export_layouts'
  AND a."action" = 'update'
  AND a."before_json"->>'replaces' = e."id"::text
  AND e."replaced_by_id" IS NULL;
