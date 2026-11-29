-- Import that never fails the whole file (2026-11-30): what an import could not use and left empty is kept on
-- the sale until someone checks it. Additive; existing sales start with none.
ALTER TABLE "sales" ADD COLUMN "import_warnings" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
