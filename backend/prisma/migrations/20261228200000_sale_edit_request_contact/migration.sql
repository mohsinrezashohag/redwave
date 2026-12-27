-- An edit request that changes the customer phone or email goes to admins only (2026-12-28).
ALTER TABLE "sale_edit_requests" ADD COLUMN "touches_contact" BOOLEAN NOT NULL DEFAULT false;

UPDATE "sale_edit_requests"
SET "touches_contact" = true
WHERE jsonb_typeof("changes") = 'object'
  AND ("changes" ? 'customer_phone' OR "changes" ? 'customer_email');
