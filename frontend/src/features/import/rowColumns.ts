/**
 * How an import row reads as a TABLE (2026-11-30). Pure. The review page used to print each row's data as one
 * line of raw JSON, which pushed the reason off-screen and meant nothing to the people fixing it. Each import
 * type gets a few plain columns instead: a live or historical sale reads Customer · Address · Rep · Products ·
 * Sale date; every other type shows its own main fields from the template, with their labels.
 */
import { templateForKind } from './templates';

export interface RowColumn {
  key: string;
  label: string;
  value: (data: Record<string, unknown>) => string;
}

const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

const join = (parts: unknown[], sep: string): string =>
  parts
    .map(text)
    .filter((p) => p !== '' && p !== '—')
    .join(sep);

/** "internet,tv" → "Internet, TV"; the plan name, when given, leads. */
function productsOf(d: Record<string, unknown>): string {
  const types = text(d.product_types)
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (t.length <= 2 ? t.toUpperCase() : t.charAt(0).toUpperCase() + t.slice(1).replace(/_/g, ' ')));
  const plan = text(d.product_name);
  return join([plan, types.join(', ')], ' · ');
}

const SALE_COLUMNS: RowColumn[] = [
  {
    key: 'customer',
    label: 'Customer',
    value: (d) => text(d.customer_name) || join([d.customer_first_name, d.customer_last_name], ' '),
  },
  { key: 'address', label: 'Address', value: (d) => join([d.street, join([d.city, d.province_state, d.postal_code], ' ')], ', ') },
  { key: 'rep', label: 'Rep', value: (d) => text(d.rep_code) },
  { key: 'products', label: 'Products', value: productsOf },
  { key: 'sale_date', label: 'Sale date', value: (d) => text(d.sale_date) },
];

const CLIENT_REPORT_COLUMNS: RowColumn[] = [
  { key: 'mpu', label: 'MPU ID', value: (d) => text(d.mpu_id) },
  { key: 'customer', label: 'Customer', value: (d) => text(d.customer_name) },
  { key: 'address', label: 'Address', value: (d) => text(d.service_address) },
  { key: 'activation', label: 'Activation date', value: (d) => text(d.activation_date) },
];

/** The table columns for an import type (`KindDef.kind`). */
export function rowColumnsFor(kind: string | undefined): RowColumn[] {
  if (kind === 'bulk_sales' || kind === 'historical_sales') return SALE_COLUMNS;
  if (kind === 'bulk_validation') return CLIENT_REPORT_COLUMNS;
  const fields = kind ? (templateForKind(kind)?.fields ?? []) : [];
  // Required fields first, then the rest, up to four columns.
  const ordered = [...fields.filter((f) => f.required), ...fields.filter((f) => !f.required)].slice(0, 4);
  return ordered.map((f) => ({ key: f.field, label: f.label, value: (d) => text(d[f.field]) }));
}
