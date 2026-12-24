-- Sales settings (2026-12-25): the "Sales need manager validation" switch. Created lazily by the service;
-- no row means ON.
CREATE TABLE "sales_settings" (
    "id" UUID NOT NULL,
    "require_manager_validation" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_settings_pkey" PRIMARY KEY ("id")
);
