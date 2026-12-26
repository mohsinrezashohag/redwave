/**
 * Expense workbook — the weekly expense sheet Redwave keeps by hand, built from the app's items (2026-12-26,
 * reshaped 2026-12-27 to the team's "Mileage ERP sample sheet (Last)").
 *
 * Pure: items in, sheet rows out. No DB, no clock, no I/O. The service loads the scoped items and writes the
 * rows with exceljs; the receipts PDF numbers its receipts with the same `orderItems` + `receiptNumbers`, so a
 * row's receipt number (R1, R2...) always matches the PDF caption.
 *
 * Layout:
 * - Trips: one row per kilometre claim: from/to, trip type, claim km, mileage, status, manager notes, receipt.
 * - Expenses: one row per other expense (meals, hotel, gas, flight, rental, other): category (Lunch / Dinner
 *   for meals), description, amount, receipt, receipt status, status, manager notes.
 * - Week Summary: per (week, client, person): claim km, mileage, meals, hotel, gas, other, total. An empty
 *   column is 0.00, never blank.
 *
 * Money (#1): every amount is a stored server value (the frozen `amount_cad`, or the km log's server-computed
 * amount), summed with Decimal here and handed to the writer as a 2 dp string. A foreign-currency item not yet
 * converted has no CAD amount: its amount reads 0.00 and the notes say why, never a guessed conversion.
 * Personal (do-not-reimburse) items are filtered out by the caller (EXP-012).
 */
import { Decimal } from 'decimal.js';

export interface WorkbookStop {
  address: string;
  lat: string;
  lng: string;
}

export interface WorkbookItem {
  id: string;
  /** Whose expense this is: the rep, or the submitter when there is no rep. */
  ownerKey: string;
  agentId: string;
  agentName: string;
  clientCode: string | null;
  expenseDate: string; // 'YYYY-MM-DD'
  category: string;
  categoryLabel: string;
  description: string;
  /** Frozen CAD amount, or null for a foreign item not converted yet. */
  amountCad: string | null;
  amount: string;
  currency: string;
  status: string;
  fieldValues: Record<string, unknown> | null;
  hasReceipt: boolean;
  /** From the category config; absent config means required (§13.10). */
  receiptRequired: boolean;
  km: {
    tripType: 'single' | 'round';
    billableKm: string;
    computedAmount: string;
    stops: WorkbookStop[];
  } | null;
  /** Latest review note, when an approver wrote one. */
  note: string | null;
}

export interface RowBase {
  itemId: string;
  weekStart: string;
  date: string;
  agentId: string;
  agentName: string;
  client: string;
  status: string;
  notes: string;
  /** Receipt number (R1...) when the item has a receipt, else null. */
  receipt: string | null;
  receiptStatus: 'Attached' | 'Missing' | 'Not required';
  description: string;
}

export interface TripRow extends RowBase {
  from: string;
  to: string;
  tripType: string;
  claimKm: string;
  mileage: string;
}

export interface ExpenseRow extends RowBase {
  category: string;
  amount: string;
}

/** One line of the single-table (CSV) sheet: trips and expenses together, in the shared order. */
export type SheetLine = { kind: 'trip'; row: TripRow } | { kind: 'expense'; row: ExpenseRow };

export interface SummaryRow {
  agentId: string;
  agentName: string;
  claimKm: string;
  mileage: string;
  meals: string;
  hotel: string;
  gas: string;
  other: string;
  total: string;
}

export interface SummaryBlock {
  weekStart: string;
  client: string;
  rows: SummaryRow[];
  total: SummaryRow;
}

export interface WorkbookSheets {
  trips: TripRow[];
  expenses: ExpenseRow[];
  summary: SummaryBlock[];
  /** Trips and expenses together, in the shared order (the CSV is one table). */
  lines: SheetLine[];
  tripTotals: { claimKm: string; mileage: string };
  expenseTotal: string;
  /** Mileage + every other converted amount. */
  grandTotal: string;
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  approved: 'Approved',
  rejected: 'Rejected',
  sent_back: 'Sent back',
};

/** Statuses offered in the sheet's Status dropdown: the app's, plus the two the team uses by hand. */
export const STATUS_OPTIONS = ['Draft', 'Submitted', 'Approved', 'Rejected', 'Sent back', 'On hold', 'Held - next week'];
/** "Doesn't match" is the reviewer's own call in the sheet; the app never sets it. */
export const RECEIPT_STATUS_OPTIONS = ['Attached', 'Missing', "Doesn't match", 'Not required'];

/** Category order inside a day; anything unlisted sorts after, by key. */
const CATEGORY_ORDER = ['km', 'meals', 'hotel', 'gas'];

const ZERO = new Decimal(0);
const fix = (d: Decimal): string => d.toFixed(2);

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

/** The Monday of a date's week (Mon–Sun, the folder week). Pure UTC date maths on 'YYYY-MM-DD'. */
export function mondayOf(date: string): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  const offset = (d.getUTCDay() + 6) % 7; // Monday → 0
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

function mealChoice(fieldValues: Record<string, unknown> | null): string {
  return typeof fieldValues?.meal_type === 'string' ? fieldValues.meal_type.trim() : '';
}

/** Which meal bucket a meals item is. Older meals (no choice) and combined meals are "other". */
export function mealBucket(fieldValues: Record<string, unknown> | null): 'lunch' | 'dinner' | 'other' {
  const v = mealChoice(fieldValues).toLowerCase();
  if (v === 'lunch') return 'lunch';
  if (v === 'dinner') return 'dinner';
  return 'other';
}

/** The Category cell on the Expenses sheet: the meal choice for meals (Lunch, Dinner...), else the label. */
export function categoryCell(item: WorkbookItem): string {
  if (item.category !== 'meals') return item.categoryLabel;
  const choice = mealChoice(item.fieldValues);
  return choice && choice.toLowerCase() !== 'other' ? choice : item.categoryLabel;
}

/** A km log whose stops carry no coordinates was typed by hand (no map). */
function isManual(stops: WorkbookStop[]): boolean {
  return stops.length === 0 || stops.every((s) => Number(s.lat) === 0 && Number(s.lng) === 0);
}

/**
 * The one ordering both files share: person (by name), then date, then category, then id. The Receipts PDF
 * walks the same list, so receipt numbers match.
 */
export function orderItems(items: WorkbookItem[]): WorkbookItem[] {
  const catRank = (c: string) => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i === -1 ? CATEGORY_ORDER.length : i;
  };
  return [...items].sort(
    (a, b) =>
      a.agentName.localeCompare(b.agentName) ||
      a.ownerKey.localeCompare(b.ownerKey) ||
      a.expenseDate.localeCompare(b.expenseDate) ||
      catRank(a.category) - catRank(b.category) ||
      a.category.localeCompare(b.category) ||
      a.id.localeCompare(b.id),
  );
}

/** Receipt numbers R1, R2... over the ordered items that have a receipt. */
export function receiptNumbers(ordered: WorkbookItem[]): Map<string, string> {
  const out = new Map<string, string>();
  let n = 0;
  for (const item of ordered) {
    if (item.hasReceipt) out.set(item.id, `R${++n}`);
  }
  return out;
}

function unconvertedNote(item: WorkbookItem): string {
  return `${item.currency} ${item.amount}, not converted to CAD yet`;
}

function rowBase(item: WorkbookItem, receipt: string | null, extraNote?: string): RowBase {
  const label = categoryCell(item);
  return {
    itemId: item.id,
    weekStart: mondayOf(item.expenseDate),
    date: item.expenseDate,
    agentId: item.agentId,
    agentName: item.agentName,
    client: item.clientCode ?? '',
    status: statusLabel(item.status),
    notes: [extraNote, item.note].filter(Boolean).join('; '),
    receipt,
    receiptStatus: item.hasReceipt ? 'Attached' : item.receiptRequired ? 'Missing' : 'Not required',
    description: item.description.trim() || label,
  };
}

/** Everything the workbook writes, in the shared order. */
export function buildWorkbook(items: WorkbookItem[]): WorkbookSheets {
  const ordered = orderItems(items);
  const receipts = receiptNumbers(ordered);
  const trips: TripRow[] = [];
  const expenses: ExpenseRow[] = [];
  const lines: SheetLine[] = [];
  let claimKm = ZERO;
  let mileage = ZERO;
  let expenseTotal = ZERO;

  for (const item of ordered) {
    const receipt = receipts.get(item.id) ?? null;
    if (item.category === 'km' && item.km) {
      const { stops } = item.km;
      claimKm = claimKm.plus(item.km.billableKm);
      mileage = mileage.plus(item.km.computedAmount);
      const trip: TripRow = {
        ...rowBase(item, receipt),
        from: stops[0]?.address ?? '',
        to: stops.slice(1).map((s) => s.address).join(' → '),
        tripType: isManual(stops) ? 'As written' : item.km.tripType === 'round' ? 'Round' : 'Single',
        claimKm: item.km.billableKm,
        mileage: item.km.computedAmount,
      };
      trips.push(trip);
      lines.push({ kind: 'trip', row: trip });
      continue;
    }
    const converted = item.amountCad != null;
    if (converted) expenseTotal = expenseTotal.plus(item.amountCad!);
    const expense: ExpenseRow = {
      ...rowBase(item, receipt, converted ? undefined : unconvertedNote(item)),
      category: categoryCell(item),
      amount: converted ? new Decimal(item.amountCad!).toFixed(2) : '0.00',
    };
    expenses.push(expense);
    lines.push({ kind: 'expense', row: expense });
  }

  return {
    trips,
    expenses,
    lines,
    summary: buildWeekSummary(ordered),
    tripTotals: { claimKm: fix(claimKm), mileage: fix(mileage) },
    expenseTotal: fix(expenseTotal),
    grandTotal: fix(mileage.plus(expenseTotal)),
  };
}

/** Week Summary: one block per (week, client), a row per person, and a TOTAL row. Empty columns are 0.00. */
export function buildWeekSummary(items: WorkbookItem[]): SummaryBlock[] {
  type Acc = { agentId: string; agentName: string; km: Decimal; mileage: Decimal; meals: Decimal; hotel: Decimal; gas: Decimal; other: Decimal };
  const empty = (agentId: string, agentName: string): Acc => ({
    agentId,
    agentName,
    km: ZERO,
    mileage: ZERO,
    meals: ZERO,
    hotel: ZERO,
    gas: ZERO,
    other: ZERO,
  });
  const blocks = new Map<string, { weekStart: string; client: string; people: Map<string, Acc> }>();

  for (const item of orderItems(items)) {
    const weekStart = mondayOf(item.expenseDate);
    const client = item.clientCode ?? '';
    const key = `${weekStart}|${client}`;
    let block = blocks.get(key);
    if (!block) {
      block = { weekStart, client, people: new Map() };
      blocks.set(key, block);
    }
    let acc = block.people.get(item.ownerKey);
    if (!acc) {
      acc = empty(item.agentId, item.agentName);
      block.people.set(item.ownerKey, acc);
    }
    if (item.category === 'km' && item.km) {
      acc.km = acc.km.plus(item.km.billableKm);
      acc.mileage = acc.mileage.plus(item.km.computedAmount);
    } else if (item.amountCad != null) {
      const amt = new Decimal(item.amountCad);
      if (item.category === 'meals') acc.meals = acc.meals.plus(amt);
      else if (item.category === 'hotel') acc.hotel = acc.hotel.plus(amt);
      else if (item.category === 'gas') acc.gas = acc.gas.plus(amt);
      else acc.other = acc.other.plus(amt);
    }
  }

  const toRow = (a: Acc): SummaryRow => ({
    agentId: a.agentId,
    agentName: a.agentName,
    claimKm: fix(a.km),
    mileage: fix(a.mileage),
    meals: fix(a.meals),
    hotel: fix(a.hotel),
    gas: fix(a.gas),
    other: fix(a.other),
    total: fix(a.mileage.plus(a.meals).plus(a.hotel).plus(a.gas).plus(a.other)),
  });

  return [...blocks.values()]
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart) || a.client.localeCompare(b.client))
    .map((b) => {
      const people = [...b.people.values()];
      const sum = people.reduce(
        (t, a) => ({
          ...t,
          km: t.km.plus(a.km),
          mileage: t.mileage.plus(a.mileage),
          meals: t.meals.plus(a.meals),
          hotel: t.hotel.plus(a.hotel),
          gas: t.gas.plus(a.gas),
          other: t.other.plus(a.other),
        }),
        empty('', ''),
      );
      return { weekStart: b.weekStart, client: b.client, rows: people.map(toRow), total: toRow(sum) };
    });
}

// ── CSV (one table) ──────────────────────────────────────────────────────────────

export const CSV_HEADERS = [
  'Week Start',
  'Date',
  'Agent ID',
  'Agent Name',
  'Client',
  'Type',
  'Description',
  'From',
  'To / Area',
  'Trip Type',
  'Claim KM',
  'Amount $',
  'Receipt',
  'Receipt Status',
  'Status',
  'Manager Notes',
];

function csvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * The sheet as ONE CSV table: a row per trip or expense, in the shared order, then a TOTAL row. A trip's
 * Amount is its mileage; an expense's Claim KM is 0.00 (empty numbers read 0, never blank). `receiptCell`
 * turns a row's receipt into the cell text (the in-app link, or just the number). Starts with a BOM so Excel
 * reads the accents right.
 */
export function buildSheetCsv(sheets: WorkbookSheets, receiptCell: (row: RowBase) => string): string {
  const lines = sheets.lines.map(({ kind, row }) => {
    const trip = kind === 'trip' ? (row as TripRow) : null;
    return [
      row.weekStart,
      row.date,
      row.agentId,
      row.agentName,
      row.client,
      trip ? 'Mileage' : (row as ExpenseRow).category,
      row.description,
      trip?.from ?? '',
      trip?.to ?? '',
      trip?.tripType ?? '',
      trip ? trip.claimKm : '0.00',
      trip ? trip.mileage : (row as ExpenseRow).amount,
      receiptCell(row),
      row.receiptStatus,
      row.status,
      row.notes,
    ];
  });
  const total = ['', '', '', '', '', '', '', '', '', 'TOTAL', sheets.tripTotals.claimKm, sheets.grandTotal, '', '', '', ''];
  return '\uFEFF' + [CSV_HEADERS, ...lines, total].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
