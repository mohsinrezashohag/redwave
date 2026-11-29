/**
 * What an imported sale is still missing — PURE (2026-11-30, Naimur: "import it anyway, we'll fix it by hand").
 *
 * The import puts a row with a missing required value on a stand-in (the system Unassigned rep / client,
 * today's date, "(no name)") and records why in `sales.import_warnings`, one standard-format line each
 * (`<Column>: <problem>. <fix>.`, import/issue-format.logic). This module reads those two signals back:
 *  - `missingDetails` says which details may be completed on the sale, so the UI never guesses;
 *  - `resolveWarnings` drops the lines a completion fixed, so what is left is still true.
 *
 * Completion is the ONLY way the rep, client or sale date of a sale changes after entry, and only away from
 * a stand-in (CLAUDE §14 rule 13 exception). A sale in a pay run or paid is never completed (#2/#7).
 */
import { UNASSIGNED_CLIENT_CODE, UNASSIGNED_REP_CODE } from '../../common/placeholders/placeholders';

export interface MissingDetails {
  rep: boolean;
  client: boolean;
  products: boolean;
  sale_date: boolean;
  customer: boolean;
}

export type MissingKey = keyof MissingDetails;

/** The warning-line prefix(es) that belong to each detail (labels from import/issue-format.logic). */
const PREFIXES: Record<MissingKey, string[]> = {
  rep: ['Rep:'],
  client: ['Client:'],
  products: ['Product types:', 'Product:'],
  sale_date: ['Sale date:'],
  customer: ['Customer:'],
};

const hasLine = (warnings: readonly string[], key: MissingKey) =>
  warnings.some((w) => PREFIXES[key].some((p) => w.startsWith(p)));

/** Statuses a sale can still be completed in: not yet in a pay run, not paid, not deleted. */
const COMPLETABLE = new Set(['entered', 'validated']);

export function missingDetails(sale: {
  status: string;
  rep_code: string | null | undefined;
  client_code: string | null | undefined;
  import_warnings: readonly string[] | null | undefined;
}): MissingDetails | null {
  if (!COMPLETABLE.has(sale.status)) return null;
  const warnings = sale.import_warnings ?? [];
  const client = sale.client_code === UNASSIGNED_CLIENT_CODE;
  const out: MissingDetails = {
    rep: sale.rep_code === UNASSIGNED_REP_CODE,
    client,
    // A new client brings its own products; otherwise only when the import left a product off.
    products: client || hasLine(warnings, 'products'),
    sale_date: hasLine(warnings, 'sale_date'),
    customer: hasLine(warnings, 'customer'),
  };
  return Object.values(out).some(Boolean) ? out : null;
}

/** The warnings left once `fixed` details are completed. A client change also settles the product lines. */
export function resolveWarnings(warnings: readonly string[], fixed: readonly MissingKey[]): string[] {
  const keys = new Set<MissingKey>(fixed);
  if (keys.has('client')) keys.add('products');
  return warnings.filter((w) => ![...keys].some((k) => PREFIXES[k].some((p) => w.startsWith(p))));
}
