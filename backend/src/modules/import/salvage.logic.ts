/**
 * Salvage a live-sale row — PURE. Redwave's rule (2026-11-30): an import must not fail on data it can do
 * without. A row is SKIPPED only when it misses the minimum (a client, an active rep, a readable sale date, a
 * customer, and at least one internet product the client has). Everything else is kept if usable, LEFT EMPTY
 * if not, and explained in a warning written the standard way (`issue-format.logic`), so the sale is created
 * now and corrected later.
 *
 * Money note: dropping an add-on the client has no product for means the rep is not paid for it until someone
 * adds it. That is why every dropped product is a warning carried onto the SALE (`sales.import_warnings`),
 * shown on the sales list and on the commission report, never silent (CLAUDE §1: never underpay a rep).
 */
import { fieldLabel, quote, rowIssue } from './issue-format.logic';

/** Where a salvaged row keeps its warnings, so the commit can copy them onto the sale. */
export const IMPORT_WARNINGS_KEY = '__import_warnings';

/** Optional live-sale fields that are cleared (never block) when their cell can't be read. */
const OPTIONAL_FIELDS = ['activation_date', 'is_greenfield', 'status', 'customer_phone', 'mpu_id', 'postal_code', 'province_state'] as const;

export interface SalvageInput {
  clientCode: string | null;
  /** Whether the client resolved; product checks are only meaningful when it did. */
  clientKnown: boolean;
  /** Product types that resolved from the cell or the yes/no columns. */
  types: string[];
  /** Cell fragments that named no known product type. */
  unknownTypes: string[];
  /** Types the client has an ACTIVE product for. */
  availableTypes: ReadonlySet<string>;
  /** `internet` / `greenfield` behaviour: the mandatory base (SALE-001a). */
  isBase: (type: string) => boolean;
  /** The plan the file named, and the type of the client's product by that name (null = not found). */
  productName: string | null;
  namedProductType: string | null;
  /** Optional cells cleaning could not read: field → the text the file held. */
  invalid: Record<string, string>;
  /** The status cell, already canonicalised (only entered / validated are known). */
  status: string | null;
}

export interface SalvageResult {
  /** The types the sale is created with (only ones the client has a product for). */
  types: string[];
  /** Keep the plan name only when it matched one of the client's products. */
  keepProductName: boolean;
  /** Fields to blank on the row. */
  clear: string[];
  warnings: string[];
  /**
   * Set when no internet product is left, which the minimum cannot do without: the row is skipped with this
   * message (it names why, e.g. the client has no internet product, or only add-ons were listed).
   */
  skip: string | null;
}

const list = (xs: string[]) => xs.map((x) => `"${x}"`).join(', ');

export function salvageLiveRow(input: SalvageInput): SalvageResult {
  const warnings: string[] = [];
  const clear: string[] = [];
  let types = [...new Set(input.types)];

  // 1. Unknown product types are left off.
  if (input.unknownTypes.length > 0) {
    const verb = input.unknownTypes.length > 1 ? 'are not known product types, so they were' : 'is not a known product type, so it was';
    warnings.push(rowIssue('product_types', `${list(input.unknownTypes)} ${verb} left off this sale`, 'Add it to the sale if it was sold'));
  }

  // 2. The named plan: its type joins the sale; an unknown plan falls back to the client's default product.
  let keepProductName = false;
  if (input.productName && input.clientKnown) {
    if (input.namedProductType) {
      keepProductName = true;
      if (!types.includes(input.namedProductType)) types.push(input.namedProductType);
    } else {
      warnings.push(
        rowIssue(
          'product_name',
          `${quote(input.productName)} is not one of ${input.clientCode}'s products, so the default product was used`,
          'Check the plan on the sale',
        ),
      );
    }
  }

  // 3. Types the client has no product for are left off (add-ons) or end the row (no internet left).
  let missingBase: string[] = [];
  if (input.clientKnown) {
    const missing = types.filter((t) => !input.availableTypes.has(t));
    missingBase = missing.filter((t) => input.isBase(t));
    const missingAddOns = missing.filter((t) => !input.isBase(t));
    for (const t of missingAddOns) {
      warnings.push(
        rowIssue(
          'product_types',
          `${input.clientCode} has no ${t.replace(/_/g, ' ')} product, so ${t.replace(/_/g, ' ')} was left off this sale`,
          'Add the product under Clients, then add it to the sale',
        ),
      );
    }
    types = types.filter((t) => input.availableTypes.has(t));
  }

  // 4. Optional cells that can't be read are left empty.
  for (const field of OPTIONAL_FIELDS) {
    const original = input.invalid[field];
    if (original === undefined) continue;
    clear.push(field);
    warnings.push(
      field === 'is_greenfield'
        ? rowIssue(field, `${quote(original)} is not a yes/no value, so it was treated as No`, 'Change it on the sale if it was greenfield')
        : rowIssue(field, `${quote(original)} could not be read, so it was left blank`, `Fill in the ${fieldLabel(field).toLowerCase()} on the sale if needed`),
    );
  }
  if (input.status && input.status !== 'entered' && input.status !== 'validated') {
    clear.push('status');
    warnings.push(rowIssue('status', `${quote(input.status)} is not a known status, so it was ignored`, 'No action needed'));
  }

  // 5. The minimum: an internet product must be left.
  let skip: string | null = null;
  if (!types.some((t) => input.isBase(t))) {
    skip =
      missingBase.length > 0
        ? rowIssue('product_types', `${input.clientCode} has no internet product set up, and every sale needs one`, 'Add the internet product under Clients, then re-import this row')
        : rowIssue(
            'product_types',
            'no internet on this sale, and every sale needs internet (TV, Home Phone or a drop permit cannot be imported on their own)',
            'Skip this row, or add the internet product',
          );
  }

  return { types, keepProductName, clear, warnings, skip };
}
