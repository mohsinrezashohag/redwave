/**
 * Downloadable import templates — the exact expected columns, example rows, and a short data dictionary for
 * each target, so Redwave has the format and never hand-cleans blindly (their explicit ask). Mirrors the
 * backend target-field registry. Import is mapping-driven, so any real layout still works — these are
 * sensible starting points (the VF / RF / CTI client-report variants are reasonable defaults to refine from
 * a real file). Generated client-side via the Batch-1 exportRows (Excel + CSV). — SRS §15
 */
import { exportRows } from '../../lib/export/exportRows';
import { exportFilename } from '../../lib/export/exportFilename';
import { todayIso } from '../../lib/format/date';

export interface TemplateField {
  field: string;
  label: string;
  example: string;
  example2: string;
  dict: string;
  required: boolean;
}

export interface TemplateDef {
  id: string;
  label: string;
  group: 'Master data' | 'Sales' | 'Balances' | 'Client reports';
  description: string;
  fields: TemplateField[];
}

const f = (field: string, label: string, example: string, example2: string, dict: string, required = false): TemplateField => ({
  field,
  label,
  example,
  example2,
  dict,
  required,
});

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'clients',
    label: 'Clients',
    group: 'Master data',
    description: 'Create or update clients (partners) by code.',
    fields: [
      f('client_code', 'Client code', 'VF', 'RF', 'Unique client/partner code (e.g. VF, RF, CTI).', true),
      f('name', 'Name', 'Valley Fiber', 'RF Now', 'Client display name.', true),
      f('market', 'Market', 'CA', 'CA', 'CA or US.', true),
      f('supplies_mpu_id', 'Supplies MPU ID', 'true', 'false', 'true if the client supplies an MPU ID per house (CTI/VF), else false (RF Now).'),
    ],
  },
  {
    id: 'products',
    label: 'Products + billing rates',
    group: 'Master data',
    description: 'Create products for a client, with an optional inline client-billing rate.',
    fields: [
      f('client_code', 'Client code', 'VF', 'VF', 'The client this product belongs to (by code).', true),
      f('name', 'Product name', 'Internet 1Gb', 'TV Basic', 'Product display name.', true),
      f('product_type', 'Product type', 'internet', 'tv', 'internet / tv / home_phone / greenfield_internet / a custom add-on key.', true),
      f('billing_amount', 'Billing amount', '60.00', '25.00', 'Optional inline CLIENT billing rate (the commission stream is separate).'),
      f('effective_from', 'Effective from', '2026-01-01', '2026-01-01', 'Effective date for the inline billing rate (YYYY-MM-DD).'),
    ],
  },
  {
    id: 'billing_rates',
    label: 'Historical billing rates',
    group: 'Master data',
    description: 'Back-dated client billing rates (the sanctioned migration path).',
    fields: [
      f('client_code', 'Client code', 'VF', 'VF', 'Client (by code).', true),
      f('rate_kind', 'Rate kind', 'product', 'product', "'product' (needs a product name) or an add-on kind.", true),
      f('product_name', 'Product name', 'Internet 1Gb', 'TV Basic', "Product name (required when rate_kind = 'product')."),
      f('amount', 'Amount', '55.00', '22.00', 'Billing amount (CAD, exact decimal).', true),
      f('effective_from', 'Effective from', '2025-01-01', '2025-06-01', 'Effective date (back-dating allowed via import only).', true),
      f('effective_to', 'Effective to', '2025-12-31', '', 'Optional end date (open-ended if blank).'),
    ],
  },
  {
    id: 'km_rates',
    label: 'Historical km rates',
    group: 'Master data',
    description: 'Back-dated per-km rates. Leave Client code blank for the global default.',
    fields: [
      f('client_code', 'Client code', 'VF', '', 'Client (by code). LEAVE BLANK for the global default rate.'),
      f('stream', 'Stream', 'rep', 'client_bill', "'rep' (reimbursed to the rep) or 'client_bill' (charged to the client). The two are never combined.", true),
      f('rate_per_km', 'Rate per km', '0.45', '0.50', 'Rate per kilometre, up to 3 decimals.', true),
      f('effective_from', 'Effective from', '2026-01-01', '2026-01-01', 'Date the rate took effect. Back-dating is allowed here only.', true),
      f('effective_to', 'Effective to', '2026-06-30', '', 'Optional end date (open-ended if blank).'),
    ],
  },
  {
    id: 'commission_flat_rates',
    label: 'Historical commission flat rates',
    group: 'Master data',
    description: 'Back-dated flat rates paid to the REP per activation (never a client billing rate).',
    fields: [
      f('client_code', 'Client code', '', 'VF', 'Client (by code). LEAVE BLANK for the global flat rate for this product type.'),
      f('product_type', 'Product type', 'tv', 'home_phone', 'Product-type catalogue key. It must already exist, because an import never adds a type.', true),
      f('amount', 'Amount', '30.00', '30.00', 'Commission paid to the rep per activation (CAD, exact decimal).', true),
      f('effective_from', 'Effective from', '2026-01-01', '2026-01-01', 'Date the rate took effect. Back-dating is allowed here only.', true),
      f('effective_to', 'Effective to', '2026-12-31', '', 'Optional end date (open-ended if blank).'),
    ],
  },
  {
    id: 'reps',
    label: 'Reps',
    group: 'Master data',
    description: 'Create reps by code (codes are never reused).',
    fields: [
      f('rep_code', 'Rep code', 'RW-D-0001', 'RW-D-0002', 'Unique rep code (never reused).', true),
      f('external_code', 'Legacy / agent ID', 'Redwave20', 'Redwave15', 'Optional. What this rep is called in your existing spreadsheets. Later imports accept either code, so old files need no rewriting.'),
      f('full_name', 'Full name', 'Riley Rivera', 'Sam Stone', 'Rep full name.', true),
      f('hire_date', 'Hire date', '2025-09-01', '2025-09-15', 'Hire date (YYYY-MM-DD).', true),
      f('field_manager_code', 'Manager code', 'RW-M-0001', '', 'Optional manager code (else the importing admin).'),
      f('status', 'Status', 'active', 'active', 'active / terminated (default active).'),
    ],
  },
  {
    id: 'bulk_sales',
    label: 'Bulk sales entry (live)',
    group: 'Sales',
    description:
      'Real sales that DO reach pay runs. One row is one sale: put every product on the sale in `product_types`, separated by commas, or use one TRUE/FALSE column per type (Internet, TV, Home Phone) like the VF and CTI bill sheets. Import clients, products and reps first.',
    fields: [
      f('client_code', 'Client code', 'VF', 'RF', 'Client code. The client must already exist.', true),
      f('rep_code', 'Rep code', 'RW-D-0001', 'RW-D-0001', 'Rep code. The rep must exist and be active.', true),
      f('product_types', 'Product types', 'internet', 'internet,tv,home_phone', 'Comma-separated products on this sale. Must include an internet or greenfield base, because add-ons can’t be sold on their own.', true),
      f('sale_date', 'Sale date', '2026-07-06', '2026-07-07', 'YYYY-MM-DD. Governs which pay period the sale falls in.', true),
      f('product_name', 'Product', 'Fibre 1gig/2.5gig', '', 'Optional. The exact plan by name. When given, that product is used instead of the first one of its type, so the right rate applies.'),
      f('customer_name', 'Customer', 'Jane Doe', 'John Roe', 'Customer/household name. Leave it blank when you fill first and last name columns instead.'),
      f('customer_first_name', "Customer's first name", 'Jane', 'John', 'Optional. With the last name it becomes the customer name.'),
      f('customer_last_name', "Customer's last name", 'Doe', 'Roe', 'Optional. With the first name it becomes the customer name.'),
      f('activation_date', 'Activation date', '2026-07-10', '', 'For reference only. It drives no logic.'),
      f('street', 'Street', '12 Main St', '', 'Optional. A whole address in one cell ("12 Main St, Winnipeg, MB R3C 1A1") is split into street, city, province and postal code.'),
      f('city', 'City', 'Winnipeg', '', 'Optional. Shows as a dash when left blank.'),
      f('province_state', 'Province/State', 'MB', '', 'Optional. A code (MB) or the full name (Manitoba). Shows as a dash when left blank.'),
      f('postal_code', 'Postal code', 'R3C 1A1', '', 'Optional. Shows as a dash when left blank.'),
      f('mpu_id', 'MPU ID', 'MPU-2001', '', 'Client house/unit identifier (also disambiguates the Sale ID).'),
      f('customer_phone', 'Phone', '(204) 555-0123', '', 'Optional. The customer’s contact phone, kept as written.'),
      f('customer_email', 'Email', 'jane.doe@example.com', '', 'Optional. The customer’s email address.'),
      f('sale_type', 'Sale type', 'Regular', 'MDU', 'Optional. Regular (default), Greenfield, MDU, FTTN, Walleye or Drop permit. Only Greenfield changes the rep pay.'),
      f('is_greenfield', 'Greenfield', 'false', 'false', 'Optional true/false. Sale type wins when both are filled.'),
      f('status', 'Status', 'entered', 'validated', 'Optional. Every sale counts as soon as it is imported; a possible duplicate waits for review.'),
    ],
  },
  {
    id: 'historical_sales',
    label: 'Historical sales (migration)',
    group: 'Sales',
    description: 'Already-paid or migrated sales, for business reporting only (never paid). Import clients, products and reps first.',
    fields: [
      f('client_code', 'Client code', 'VF', 'RF', 'Client (by code).', true),
      f('rep_code', 'Rep code', 'RW-D-0001', 'RW-D-0002', 'Rep (by code).', true),
      f('product_types', 'Product type(s)', 'internet', 'internet,tv', 'One or more types on the household. Names are matched loosely, so "Internet, TV" works.', true),
      f('sale_date', 'Sale date', '2025-03-12', '2025-04-02', 'The sale date (YYYY-MM-DD).', true),
      f('activation_date', 'Activation date', '2025-03-20', '2025-04-10', 'Reference only.'),
      f('billed_amount', 'Billed amount', '60.00', '85.00', 'The BILLED amount for the WHOLE row (business reference; NOT rep commission). Recorded once, never split across products.', true),
      f('customer_name', 'Customer', 'Jane Doe', 'John Roe', 'Customer/household name (reference).'),
      f('mpu_id', 'MPU ID', 'MPU-1042', '', 'Client identifier (reference).'),
      f('is_greenfield', 'Greenfield', 'false', 'false', 'true/false (reference flag).'),
    ],
  },
  // ── Client report variants (bulk validation; match on MPU). Sensible defaults — refine from a real file. ──
  {
    id: 'cti_report',
    label: 'CTI client report',
    group: 'Client reports',
    description: 'CTI supplies an MPU ID per house, matched to entered sales.',
    fields: [
      f('mpu_id', 'MPU ID', 'MPU-1042', 'MPU-1043', 'House/unit identifier (matched to a sale).', true),
      f('customer_name', 'Customer', 'Jane Doe', 'John Roe', 'Subscriber name (reference).'),
      f('activation_date', 'Activation date', '2026-02-14', '2026-02-15', 'Reference only.'),
    ],
  },
  {
    id: 'vf_report',
    label: 'Valley Fiber client report',
    group: 'Client reports',
    description: 'VF supplies an MPU ID, matched to entered sales.',
    fields: [
      f('mpu_id', 'MPU ID', 'VF-22001', 'VF-22002', 'House/unit identifier (matched to a sale).', true),
      f('customer_name', 'Customer', 'Jane Doe', 'John Roe', 'Subscriber name (reference).'),
      f('activation_date', 'Activation date', '2026-02-14', '2026-02-15', 'Reference only.'),
    ],
  },
  {
    id: 'rf_report',
    label: 'RF Now client report',
    group: 'Client reports',
    description: 'RF Now supplies no MPU ID. Match manually by customer and leave MPU blank.',
    fields: [
      f('customer_name', 'Customer', 'Jane Doe', 'John Roe', 'Subscriber name, used for manual matching.', true),
      f('service_address', 'Service address', '123 Main St', '5 Oak Ave', 'Address (reference for manual matching).'),
      f('activation_date', 'Activation date', '2026-02-14', '2026-02-15', 'Reference only.'),
    ],
  },
];

/** Map an import kind → the template whose fields define its system fields (for the mapping editor). */
export const KIND_TO_TEMPLATE: Record<string, string> = {
  bulk_validation: 'cti_report',
  bulk_sales: 'bulk_sales',
  create_clients: 'clients',
  create_products: 'products',
  billing_rate: 'billing_rates',
  km_rate: 'km_rates',
  commission_flat_rate: 'commission_flat_rates',
  create_reps: 'reps',
  historical_sales: 'historical_sales',
};

export const templateForKind = (kind: string): TemplateDef | undefined => TEMPLATES.find((t) => t.id === KIND_TO_TEMPLATE[kind]);

/**
 * The data rows of a template: two worked examples, or none. An EMPTY template (2026-12-12) is just the
 * header row with the exact column names, ready to fill in; it is what the upload step offers.
 */
export function templateRows(def: TemplateDef, empty: boolean): Record<string, string>[] {
  if (empty) return [];
  return [
    Object.fromEntries(def.fields.map((fld) => [fld.field, fld.example])),
    Object.fromEntries(def.fields.map((fld) => [fld.field, fld.example2])),
  ];
}

/** The columns a file of this type must have, by the label the template prints. */
export const requiredColumns = (def: TemplateDef): string[] => def.fields.filter((f) => f.required).map((f) => f.label);

/** Download a template as Excel or CSV: the header row (labels), plus two example rows unless `empty`. */
export function downloadTemplate(def: TemplateDef, format: 'xlsx' | 'csv', opts: { empty?: boolean } = {}): void {
  void exportRows({
    format,
    filename: exportFilename({ source: `import-${def.id}-template${opts.empty ? '-empty' : ''}`, generatedOn: todayIso() }),
    columns: def.fields.map((fld) => ({ header: fld.label, value: (r: Record<string, string>) => r[fld.field] ?? '' })),
    rows: templateRows(def, !!opts.empty),
  });
}
