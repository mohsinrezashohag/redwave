/**
 * Who may read PRIVATE CONTACT DETAILS: a rep's phone and email, and a sale's customer phone (Redwave,
 * 2026-12-27: "admin access only, not for manager or assistant manager"). The gate is `hrm:edit`, held by
 * Admin and Super Admin by default, the same gate the rep record's PII already uses (`toRepView`). A rep still
 * sees their OWN phone and email through their own profile; a customer phone is admins only, even for the rep
 * who typed it in.
 */
import { AuthUser } from '../rbac/auth-user.type';
import { permissionKey } from '../rbac/permissions.util';

export function seesPrivateContact(user: Pick<AuthUser, 'isSuperAdmin' | 'permissions'>): boolean {
  return user.isSuperAdmin || user.permissions.has(permissionKey('hrm', 'edit'));
}

/** Shown in place of a hidden value in a change list, so a reviewer sees that something changed. */
export const HIDDEN_VALUE = 'Hidden (admins only)';

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype;

/**
 * Strip a sale's customer phone from any response shape, PURE and non-mutating: a sale (or page / list of
 * sales), an edit request's `changes`, and its `diff` rows. A sale whose phone was hidden carries
 * `customer_phone_hidden: true`, so the screen can say so instead of showing an empty field.
 */
export function redactCustomerPhone<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isPlain(v)) return v;
    const out: Record<string, unknown> = {};
    for (const [k, child] of Object.entries(v)) out[k] = walk(child);
    if ('customer_phone' in out) {
      const had = out.customer_phone !== null && out.customer_phone !== undefined;
      out.customer_phone = null;
      if ('sale_code' in out) out.customer_phone_hidden = had;
    }
    if (out.field === 'customer_phone' && ('before' in out || 'after' in out)) {
      if (out.before !== null && out.before !== undefined) out.before = HIDDEN_VALUE;
      if (out.after !== null && out.after !== undefined) out.after = HIDDEN_VALUE;
    }
    return out;
  };
  return walk(value) as T;
}
