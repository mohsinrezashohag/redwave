/**
 * Who may read PRIVATE CONTACT DETAILS: a rep's phone and email, and a sale's customer phone and email (Redwave,
 * 2026-12-27: "admin access only, not for manager or assistant manager"). The gate is `hrm:edit`, held by
 * Admin and Super Admin by default, the same gate the rep record's PII already uses (`toRepView`). A rep still
 * sees their OWN phone and email through their own profile; a customer phone or email is admins only, even for the rep
 * who typed it in.
 */
import { AuthUser } from '../rbac/auth-user.type';
import { permissionKey } from '../rbac/permissions.util';

export function seesPrivateContact(user: Pick<AuthUser, 'isSuperAdmin' | 'permissions'>): boolean {
  return user.isSuperAdmin || user.permissions.has(permissionKey('hrm', 'edit'));
}

/** Shown in place of a hidden value in a change list, so a reviewer sees that something changed. */
export const HIDDEN_VALUE = 'Hidden';

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype;

/** The customer contact fields on a sale that only admins and the sale's own rep see (2026-12-27/28). */
export const CUSTOMER_CONTACT_FIELDS = ['customer_phone', 'customer_email'] as const;

/** True when a change set touches the customer phone or email (routes an edit request to admins only). */
export function touchesCustomerContact(changes: object | null | undefined): boolean {
  return !!changes && CUSTOMER_CONTACT_FIELDS.some((f) => f in changes);
}

/**
 * Strip a sale's customer phone and email from any response shape, PURE and non-mutating: a sale (or page /
 * list of sales), an edit request's `changes`, and its `diff` rows. A sale whose value was hidden carries
 * `customer_phone_hidden` / `customer_email_hidden: true`, so the screen can say so instead of showing an
 * empty field.
 *
 * `ownRepId` (2026-12-28): the rep who made a sale sees its customer phone and email (to spot and fix a wrong
 * one), so a sale or edit request whose `rep_id` is the caller's own rep is left untouched, with everything
 * inside it. A manager is never the sale's rep, so they still see it hidden.
 */
export function redactCustomerContact<T>(value: T, ownRepId?: string | null): T {
  const fields: readonly string[] = CUSTOMER_CONTACT_FIELDS;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isPlain(v)) return v;
    if (ownRepId && v.rep_id === ownRepId) return v;
    const out: Record<string, unknown> = {};
    for (const [k, child] of Object.entries(v)) out[k] = walk(child);
    for (const field of fields) {
      if (!(field in out)) continue;
      const had = out[field] !== null && out[field] !== undefined;
      out[field] = null;
      if ('sale_code' in out) out[`${field}_hidden`] = had;
    }
    if (typeof out.field === 'string' && fields.includes(out.field) && ('before' in out || 'after' in out)) {
      if (out.before !== null && out.before !== undefined) out.before = HIDDEN_VALUE;
      if (out.after !== null && out.after !== undefined) out.after = HIDDEN_VALUE;
    }
    return out;
  };
  return walk(value) as T;
}
