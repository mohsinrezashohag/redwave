-- Sale type dropdown (Regular / Greenfield / MDU / FTTN / Walleye / Drop permit), 2026-12-23.
-- is_greenfield stays the pay-run signal (#9) and is derived from sale_type by the service.
CREATE TYPE "SaleType" AS ENUM ('regular', 'greenfield', 'mdu', 'fttn', 'walleye', 'drop_permit');

ALTER TABLE "sales" ADD COLUMN "sale_type" "SaleType" NOT NULL DEFAULT 'regular';

-- Existing greenfield sales keep their meaning.
UPDATE "sales" SET "sale_type" = 'greenfield' WHERE "is_greenfield" = true;
