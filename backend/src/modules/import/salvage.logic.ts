/**
 * Salvage a live-sale row — PURE. Redwave's rule (2026-11-30, Naimur): an import must not fail on data it can
 * do without, and EVERY row with data is imported. Whatever is usable is kept; what is not is LEFT EMPTY, and a
 * missing required value (rep, client, sale date, customer) gets a placeholder (`placeholdersFor`, below).
 * Each is explained in a warning written the standard way (`issue-format.logic`), so the sale is created now
 * and corrected later.
 *
 * Money note: dropping an add-on the client has no product for means the rep is not paid for it until someone
 * adds it. That is why every dropped product is a warning carried onto the SALE (`sales.import_warnings`),
 * shown on the sales list and on the commission report, never silent (CLAUDE §1: never underpay a rep).
 */
import { fieldLabel, quote, rowIssue } from './issue-format.logic';
import { parseSaleType } from '../sales/sale-type.logic';

/** Where a salvaged row keeps its warnings, so the commit can copy them onto the sale. */
export const IMPORT_WARNINGS_KEY = '__import_warnings';

/** Optional live-sale fields that are cleared (never block) when their cell can't be read. */
const OPTIONAL_FIELDS = ['activation_date', 'is_greenfield', 'status', 'customer_phone', 'customer_email', 'mpu_id', 'postal_code', 'province_state'] as const;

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
  /** The Sale type cell as written (Regular / Greenfield / MDU / FTTN / Walleye / Drop permit). */
  saleType?: string | null;
}

export interface SalvageResult {
  /** The types the sale is created with (only ones the client has a product for). */
  types: string[];
  /** Keep the plan name only when it matched one of the client's products. */
  keepProductName: boolean;
  /** Fields to blank on the row. */
  clear: string[];
  warnings: string[];
  /** Always null since 2026-11-30: every row with data is imported (kept for callers that still read it). */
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

  // 3. Types the client has no product for are left off. With the client unknown, no product can be matched,
  //    so none are added; the client's own warning (placeholdersFor) explains it.
  if (!input.clientKnown) types = [];
  let missingBase: string[] = [];
  if (input.clientKnown) {
    const missing = types.filter((t) => !input.availableTypes.has(t));
    missingBase = missing.filter((t) => input.isBase(t));
    for (const t of missing) {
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
  if (input.saleType && !parseSaleType(input.saleType)) {
    clear.push('sale_type');
    warnings.push(
      rowIssue(
        'sale_type',
        `${quote(input.saleType)} is not a known sale type, so it was imported as Regular`,
        'Use Regular, Greenfield, MDU, FTTN, Walleye or Drop permit, or change it on the sale',
      ),
    );
  }
  if (input.status && input.status !== 'entered' && input.status !== 'validated') {
    clear.push('status');
    warnings.push(rowIssue('status', `${quote(input.status)} is not a known status, so it was ignored`, 'No action needed'));
  }

  // 5. No internet left: imported anyway (Naimur, 2026-11-30), flagged so someone adds it if it was sold.
  if (input.clientKnown && missingBase.length === 0 && !types.some((t) => input.isBase(t))) {
    warnings.push(
      rowIssue(
        'product_types',
        types.length > 0 ? 'no internet on this sale, only add-ons were imported' : 'no product on this sale could be imported',
        'Add the internet product on the sale if it was sold',
      ),
    );
  }

  return { types, keepProductName, clear, warnings, skip: null };
}

/**
 * Placeholders for the REQUIRED values a row is missing (2026-11-30, Naimur: "import it anyway, we'll fix it
 * by hand"). The database needs a rep, a client, a sale date and a customer on every sale, so a missing one
 * gets a clearly marked stand-in plus a warning, and is corrected on the sale later:
 *  - rep    → the system UNASSIGNED rep (never paid, never ranked);
 *  - client → the system UNASSIGNED client (no products, never billed);
 *  - sale date → today, Winnipeg (the sale sits in the current pay period until corrected);
 *  - customer → "(no name)".
 */
export interface PlaceholderInput {
  clientKnown: boolean;
  /** What the file said for the client / rep, for the message (null when the cell was blank). */
  clientCell: string | null;
  repKnown: boolean;
  repCell: string | null;
  /** Set when the rep cell matched several reps by name. */
  repCandidates?: string | null;
  saleDateOk: boolean;
  /** The unreadable sale-date text, when there was one. */
  saleDateCell: string | null;
  hasCustomer: boolean;
  today: string;
  placeholderRepCode: string;
  placeholderClientCode: string;
}

export interface PlaceholderResult {
  /** Values to write into the row. */
  set: Record<string, string>;
  warnings: string[];
}

export function placeholdersFor(input: PlaceholderInput): PlaceholderResult {
  const set: Record<string, string> = {};
  const warnings: string[] = [];
  if (!input.clientKnown) {
    set.client_code = input.placeholderClientCode;
    warnings.push(
      rowIssue(
        'client_code',
        input.clientCell ? `${quote(input.clientCell)} was not found, so the sale was put under Unassigned client with no products` : 'missing, so the sale was put under Unassigned client with no products',
        'Set the client and its products on the sale',
      ),
    );
  }
  if (!input.repKnown) {
    set.rep_code = input.placeholderRepCode;
    const what = input.repCandidates
      ? `${quote(input.repCell)} matches more than one rep (${input.repCandidates})`
      : input.repCell
        ? `${quote(input.repCell)} was not found among active reps`
        : 'missing';
    warnings.push(rowIssue('rep_code', `${what}, so the sale was assigned to Unassigned`, 'Assign the right rep on the sale. Unassigned sales are not paid until then'));
  }
  if (!input.saleDateOk) {
    set.sale_date = input.today;
    warnings.push(
      rowIssue(
        'sale_date',
        input.saleDateCell ? `${quote(input.saleDateCell)} could not be read, so today's date was used` : "missing, so today's date was used",
        'Change it on the sale; it decides the pay period',
      ),
    );
  }
  if (!input.hasCustomer) {
    set.customer_name = '(no name)';
    warnings.push(rowIssue('customer_name', 'missing', 'Fill it in on the sale'));
  }
  return { set, warnings };
}
