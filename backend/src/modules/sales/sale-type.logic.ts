/**
 * Sale type (Shadman, 2026-12-23): the dropdown that replaced the "Greenfield request" toggle.
 * Regular is the default and the top option. ONLY `greenfield` affects money: it is mirrored onto
 * `sales.is_greenfield`, which the pay run reads to pay the greenfield rate (CLAUDE §3 #9). The other
 * types are labels for reporting and export. Pure: no Prisma, no Nest.
 */

export const SALE_TYPES = ['regular', 'greenfield', 'mdu', 'fttn', 'walleye', 'drop_permit'] as const;
export type SaleTypeKey = (typeof SALE_TYPES)[number];

export const SALE_TYPE_LABELS: Record<SaleTypeKey, string> = {
  regular: 'Regular',
  greenfield: 'Greenfield',
  mdu: 'MDU',
  fttn: 'FTTN',
  walleye: 'Walleye',
  drop_permit: 'Drop permit',
};

export function isSaleType(v: unknown): v is SaleTypeKey {
  return typeof v === 'string' && (SALE_TYPES as readonly string[]).includes(v);
}

/** The greenfield flag the pay run reads, derived from the type. — #9 */
export function greenfieldOf(type: SaleTypeKey): boolean {
  return type === 'greenfield';
}

/**
 * The type a request asks for. `sale_type` wins; the legacy `is_greenfield` boolean (older clients,
 * pending edit requests, imports with a Greenfield column) still works: true → greenfield, false clears
 * greenfield back to regular but leaves another type (MDU, FTTN...) alone. Returns `current` when
 * nothing was asked.
 */
export function resolveSaleType(
  input: { sale_type?: string | null; is_greenfield?: boolean | null },
  current: SaleTypeKey = 'regular',
): SaleTypeKey {
  if (isSaleType(input.sale_type)) return input.sale_type;
  if (input.is_greenfield === true) return 'greenfield';
  if (input.is_greenfield === false && current === 'greenfield') return 'regular';
  return current;
}

/** Fold a human-written cell ("Drop Permit", "drop-permit", "MDU", "Green field") to a key, else null. */
export function parseSaleType(raw: string | null | undefined): SaleTypeKey | null {
  const folded = (raw ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (!folded) return null;
  for (const key of SALE_TYPES) {
    if (key.replace(/_/g, '') === folded || SALE_TYPE_LABELS[key].toLowerCase().replace(/[^a-z]/g, '') === folded) {
      return key;
    }
  }
  return null;
}
