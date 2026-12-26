-- Team requests 2026-12-27, both free text and reference only:
--   gps_location: the customer's GPS location, optional, typed as given.
--   pc_id: the partner's PC ID / order number, required on a sale entered by hand (enforced by the app,
--          not the column, because sales entered before it, and imported sales, have none).
ALTER TABLE "sales" ADD COLUMN "gps_location" TEXT;
ALTER TABLE "sales" ADD COLUMN "pc_id" TEXT;
