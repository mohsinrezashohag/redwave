-- The expense sheet can be exported as CSV as well as Excel / PDF (2026-12-27). Additive.
ALTER TYPE "ExportFormat" ADD VALUE IF NOT EXISTS 'csv';
