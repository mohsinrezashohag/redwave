/**
 * historyDiff — turns an audit row's before/after JSON into readable "Field: before → after" changes for the
 * per-record History panel and the audit log. Pure. Internal ids (uuids) never reach the screen: the server sends
 * a `names` map (id → "Jane Doe (REDWAVE32)", "RF Now", "Sale …") and an id it could not name is left out.
 * 2026-11-18; raw JSON removed 2026-12-23.
 */

export interface HistoryChange {
  field: string;
  before: string | null;
  after: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const MIDNIGHT = /T00:00:00(\.0+)?(Z|[+-]00:?00)?$/;

/** Field labels that read badly when generated from the key. */
const LABELS: Record<string, string> = {
  is_greenfield: 'Greenfield',
  rep_id: 'Rep',
  client_id: 'Client',
  product_id: 'Product',
  product_ids: 'Products',
  user_id: 'User',
  role_id: 'Role',
  role_ids: 'Roles',
  sale_id: 'Sale',
  manager_id: 'Field manager',
  field_manager_id: 'Field manager',
  duplicate_of_sale_id: 'Possible duplicate of',
  entity_key: 'Item',
  sale_type: 'Sale type',
  is_personal: 'Personal',
  mpu_id: 'MPU ID',
  sale_code: 'Sale ID',
  province_state: 'Province/State',
  item_count: 'Products',
  amount_cad: 'Amount (CAD)',
  fx_rate: 'FX rate',
  sin: 'SIN',
  dob: 'Date of birth',
};

/** Values that need their proper names, by field ("mdu" → "MDU"). */
const VALUE_LABELS: Record<string, Record<string, string>> = {
  sale_type: { regular: 'Regular', greenfield: 'Greenfield', mdu: 'MDU', fttn: 'FTTN', walleye: 'Walleye', drop_permit: 'Drop permit' },
};

/** Audit entity types (table names) as people say them. */
const ENTITIES: Record<string, string> = {
  sales: 'Sale',
  reps: 'Rep',
  users: 'User',
  clients: 'Client',
  products: 'Product',
  roles: 'Role',
  pay_runs: 'Commission report',
  clawbacks: 'Clawback',
  expense_items: 'Expense',
  expense_reports: 'Expense report',
  client_statements: 'Statement',
  client_invoices: 'Invoice',
  documents: 'Document',
  signature_requests: 'Signature request',
  import_batches: 'Import',
  rep_documents: 'Rep document',
  client_billing_rates: 'Billing rate',
  commission_flat_rates: 'Rep rate',
  product_type_catalogue: 'Product type',
  km_rate_config: 'Km rate',
  notification_event_settings: 'Notification setting',
  sale_edit_requests: 'Sale edit request',
  profile_change_requests: 'Profile change request',
  auth: 'Sign-in',
};

/** The entity types offered as a filter, by name. */
export const ENTITY_OPTIONS = Object.entries(ENTITIES).map(([value, label]) => ({ value, label }));

export function entityLabel(entityType: string): string {
  return ENTITIES[entityType] ?? fieldLabel(entityType.replace(/s$/, ''));
}

/** Action verbs as a person would say them. */
const ACTIONS: Record<string, string> = {
  create: 'Created',
  update: 'Updated',
  edit: 'Edited',
  delete: 'Deleted',
  validate: 'Validated',
  approve: 'Approved',
  reject: 'Rejected',
  finalize: 'Marked paid',
  export: 'Exported',
  download: 'Downloaded',
  restore: 'Restored',
  sign: 'Signed',
  decline: 'Declined',
  approve_duplicate: 'Duplicate approved',
  greenfield: 'Greenfield changed',
};

/** "sent_back" → "Sent back"; two-letter words are codes ("tv" → "TV"). */
const words = (v: string): string =>
  v
    .split('_')
    .map((w, i) => (w.length <= 2 ? w.toUpperCase() : i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ');

/** The actions offered as a filter, by name. */
export const ACTION_OPTIONS = Object.entries(ACTIONS).map(([value, label]) => ({ value, label }));

export function actionLabel(action: string): string {
  return ACTIONS[action] ?? (action ? words(action.replace(/-/g, '_')) : action);
}

export function fieldLabel(key: string): string {
  if (LABELS[key]) return LABELS[key];
  const text = key.replace(/^is_/, '').replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Ids → names from the server's `names` map; an id it could not name becomes null (left out). */
function nameIds(value: unknown, names: Record<string, string>): unknown {
  if (typeof value === 'string' && UUID.test(value)) return names[value.toLowerCase()] ?? names[value] ?? null;
  if (Array.isArray(value) && value.some((v) => typeof v === 'string' && UUID.test(v))) {
    const named = value.map((v) => (typeof v === 'string' && UUID.test(v) ? (names[v.toLowerCase()] ?? names[v] ?? null) : v)).filter((v) => v !== null);
    return named.length > 0 ? named : null;
  }
  return value;
}

/** A reference with nothing to show: an empty id field, or an id no name was found for. */
function isInternalId(key: string, value: unknown): boolean {
  if (typeof value === 'string' && UUID.test(value)) return true;
  if (Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'string' && UUID.test(v))) return true;
  // An empty reference ("duplicate_of_sale_id": null) is noise.
  return (key === 'id' || key.endsWith('_id') || key.endsWith('_ids')) && (value === null || value === undefined);
}

export function formatValue(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    if (ISO_DATE.test(value)) {
      // A date-only value (stored at UTC midnight) shows as the date; a real timestamp keeps its time.
      return value.length === 10 || MIDNIGHT.test(value) ? value.slice(0, 10) : value.replace('T', ' ').slice(0, 16);
    }
    // Enum-like values ("entered", "sent_back") read as words.
    if (/^[a-z]+(_[a-z]+)*$/.test(value)) return words(value);
    return value;
  }
  if (Array.isArray(value)) {
    const parts = value.map((v) => (v !== null && typeof v === 'object' ? null : formatValue(v))).filter(Boolean);
    return parts.length === value.length ? parts.join(', ') : `${value.length} item${value.length === 1 ? '' : 's'}`;
  }
  return 'Updated';
}

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/**
 * The readable changes between two snapshots. A field present on only one side still shows (a create has
 * only "after"); a field whose readable value did not change is skipped.
 */
export function describeChanges(before: unknown, after: unknown, names: Record<string, string> = {}): HistoryChange[] {
  const b = asRecord(before);
  const a = asRecord(after);
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  const out: HistoryChange[] = [];
  const show = (key: string, raw: unknown): string | null => {
    const labelled = typeof raw === 'string' ? VALUE_LABELS[key]?.[raw] : undefined;
    return labelled ?? formatValue(nameIds(raw, names));
  };
  for (const key of keys) {
    const bv = key in b ? nameIds(b[key], names) : undefined;
    const av = key in a ? nameIds(a[key], names) : undefined;
    if (isInternalId(key, key in a ? av : bv)) continue;
    const from = key in b ? show(key, b[key]) : null;
    const to = key in a ? show(key, a[key]) : null;
    if (from === to) continue;
    out.push({ field: fieldLabel(key), before: from, after: to });
  }
  return out;
}
