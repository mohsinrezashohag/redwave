-- Customer email on a sale (2026-12-28). Nullable: older and imported sales have none.
ALTER TABLE "sales" ADD COLUMN "customer_email" TEXT;
