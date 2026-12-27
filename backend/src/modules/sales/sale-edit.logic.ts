/**
 * Sale edit window + change diff — PURE (no I/O, no clock: the caller passes `today`).
 *
 * Client meeting 2026-11-16: "Admins can edit within 5 days. If a rep edits, the system sends a notification
 * to the admin that the rep requested an edit. The same 5-day window applies to both."
 *  - The window is counted on the WINNIPEG calendar day the sale was ENTERED (`created_at`, CLAUDE §2 dates):
 *    entered on day D, it may be edited through D + 5 inclusive.
 *  - Only a sale that is not frozen may be edited: `entered` or `validated`. Once it is in a pay run, paid,
 *    clawed back, historical or deleted, it never is (#2 snapshots; the pay run reads it).
 */
import { resolveSaleType, type SaleTypeKey } from './sale-type.logic';
import { todayInWinnipeg } from '../../common/timezone';

export const EDIT_WINDOW_DAYS = 5;

const EDITABLE_STATUSES = new Set(['entered', 'validated']);

const addDays = (ymd: string, days: number): string => {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** The last Winnipeg day ('YYYY-MM-DD') a sale entered at `createdAt` may still be edited. */
export function editWindowEndsOn(createdAt: Date): string {
  return addDays(todayInWinnipeg(createdAt), EDIT_WINDOW_DAYS);
}

/** True when the sale's status is editable AND `today` (Winnipeg 'YYYY-MM-DD') is inside the window. */
export function isSaleEditable(status: string, createdAt: Date, today: string): boolean {
  return EDITABLE_STATUSES.has(status) && today <= editWindowEndsOn(createdAt);
}

/** The editable fields of a sale (mpu_id, client, rep and sale_date are identity fields and never change). */
export const EDITABLE_TEXT_FIELDS = [
  'customer_name',
  'customer_first_name',
  'customer_last_name',
  'street',
  'city',
  'province_state',
  'postal_code',
  'customer_phone',
  'customer_email',
  'gps_location',
  'pc_id',
  'activation_date',
] as const;

export type EditableTextField = (typeof EDITABLE_TEXT_FIELDS)[number];

/** A requested edit, normalised: only the fields that actually change. `items` are product ids. */
export interface SaleChanges {
  customer_name?: string;
  customer_first_name?: string | null;
  customer_last_name?: string | null;
  street?: string;
  city?: string;
  province_state?: string;
  postal_code?: string;
  customer_phone?: string | null;
  customer_email?: string;
  gps_location?: string | null;
  pc_id?: string;
  activation_date?: string | null;
  is_greenfield?: boolean;
  sale_type?: SaleTypeKey;
  items?: string[];
}

export interface SaleSnapshotForDiff {
  customer_name: string;
  customer_first_name: string | null;
  customer_last_name: string | null;
  street: string;
  city: string;
  province_state: string;
  postal_code: string;
  customer_phone: string | null;
  customer_email: string | null;
  gps_location: string | null;
  pc_id: string | null;
  activation_date: Date | null;
  is_greenfield: boolean;
  sale_type: SaleTypeKey;
  product_ids: string[];
}

export interface SaleEditInput {
  customer_name?: string;
  customer_first_name?: string;
  customer_last_name?: string;
  street?: string;
  city?: string;
  province_state?: string;
  postal_code?: string;
  customer_phone?: string;
  customer_email?: string;
  gps_location?: string;
  pc_id?: string;
  activation_date?: string;
  is_greenfield?: boolean;
  sale_type?: SaleTypeKey;
  items?: { product_id: string }[];
}

const blankToNull = (v: string | null | undefined): string | null => {
  const t = v?.trim();
  return t ? t : null;
};
const sameSet = (a: string[], b: string[]): boolean => {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
};

/**
 * Keep only what differs from the current sale. An edit request stores exactly this (so the approver's diff
 * shows real changes), and an empty result means there is nothing to request.
 */
export function diffSaleChanges(current: SaleSnapshotForDiff, input: SaleEditInput): SaleChanges {
  const out: SaleChanges = {};
  // A blank value never clears these: they are required (pc_id since 2026-12-27, the customer phone and
  // email since 2026-12-28). An older sale without one can still be edited without adding it.
  const text = (
    key: 'customer_name' | 'street' | 'city' | 'province_state' | 'postal_code' | 'pc_id' | 'customer_phone',
  ) => {
    const next = input[key]?.trim();
    if (next !== undefined && next !== '' && next !== current[key]) out[key] = next;
  };
  text('customer_name');
  text('street');
  text('city');
  text('province_state');
  text('postal_code');
  text('pc_id');
  text('customer_phone');
  const email = input.customer_email?.trim().toLowerCase();
  if (email && email !== current.customer_email) out.customer_email = email;
  for (const key of ['customer_first_name', 'customer_last_name', 'gps_location'] as const) {
    if (input[key] === undefined) continue;
    const next = blankToNull(input[key]);
    if (next !== current[key]) out[key] = next;
  }
  if (input.activation_date !== undefined) {
    const next = blankToNull(input.activation_date);
    const cur = current.activation_date ? current.activation_date.toISOString().slice(0, 10) : null;
    if (next !== cur) out.activation_date = next;
  }
  // The sale type (the legacy is_greenfield boolean resolves to one); greenfield follows it. — #9
  if (input.sale_type !== undefined || input.is_greenfield !== undefined) {
    const nextType = resolveSaleType(input, current.sale_type);
    if (nextType !== current.sale_type) out.sale_type = nextType;
  }
  if (input.items !== undefined) {
    const ids = [...new Set(input.items.map((i) => i.product_id))];
    if (!sameSet(ids, current.product_ids)) out.items = ids;
  }
  return out;
}
