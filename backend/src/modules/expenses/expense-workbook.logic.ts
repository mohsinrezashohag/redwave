/**
 * Expense sheet — the team's weekly expense sheet, built from the app's items (2026-12-26; one sheet since
 * 2026-12-27).
 *
 * Pure: items in, a ledger out. No DB, no clock, no I/O. The service writes the ledger as an .xlsx (one sheet,
 * Excel outline groups), a PDF (the same layout) or a flat CSV. The receipts PDF numbers its receipts with the
 * same `orderItems` + `receiptNumbers`, so a line's receipt number (R1, R2...) always matches the PDF caption.
 *
 * Layout: week (Mon–Sun) → person → one line per expense, sorted by date. Each line puts its amount in its own
 * column (Mileage, Lunch, Dinner, Meals, Hotel, Gas, Other) and every other money column reads 0.00. A person
 * ends with a subtotal, a week with a week total, the sheet with a grand total.
 *
 * Money (#1): every amount is a stored server value, summed with Decimal here and handed to the writer as a
 * 2 dp string: a km claim's server-computed amount, else the frozen `amount_cad`. A CAD item not yet approved
 * has no `amount_cad` yet but needs no conversion, so its own amount is used. A foreign item not yet approved
 * reads 0.00 and says it is converted at approval, never a guessed conversion.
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
  /** CAD amount (frozen at approval, or the item's own amount when it is CAD), else null. */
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

/** The money columns, in sheet order. `km` is a distance, the rest are CAD. */
export const AMOUNT_KEYS = ['km', 'mileage', 'lunch', 'dinner', 'meals', 'hotel', 'gas', 'other', 'total'] as const;
export type AmountKey = (typeof AMOUNT_KEYS)[number];
export type Amounts = Record<AmountKey, string>;

export interface LedgerLine {
  itemId: string;
  date: string;
  client: string;
  /** Mileage, Lunch, Dinner, Lunch and dinner, Meals, Hotel, Gas... */
  type: string;
  description: string;
  from: string;
  to: string;
  tripType: string;
  amounts: Amounts;
  /** Receipt number (R1...) when the item has a receipt, else null. */
  receipt: string | null;
  receiptStatus: 'Attached' | 'Missing' | 'Not required';
  status: string;
  notes: string;
}

export interface LedgerPerson {
  ownerKey: string;
  agentId: string;
  agentName: string;
  lines: LedgerLine[];
  total: Amounts;
}

export interface LedgerWeek {
  weekStart: string;
  weekEnd: string;
  people: LedgerPerson[];
  total: Amounts;
}

export interface Ledger {
  weeks: LedgerWeek[];
  total: Amounts;
  lineCount: number;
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

const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The Monday of a date's week (Mon–Sun, the folder week). Pure UTC date maths on 'YYYY-MM-DD'. */
export function mondayOf(date: string): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  return addDays(date, -((d.getUTCDay() + 6) % 7)); // Monday → 0
}

function mealChoice(fieldValues: Record<string, unknown> | null): string {
  return typeof fieldValues?.meal_type === 'string' ? fieldValues.meal_type.trim() : '';
}

/** Which meal column a meals item goes to. Older meals (no choice) and combined meals go to "Meals". */
export function mealBucket(fieldValues: Record<string, unknown> | null): 'lunch' | 'dinner' | 'meals' {
  const v = mealChoice(fieldValues).toLowerCase();
  if (v === 'lunch') return 'lunch';
  if (v === 'dinner') return 'dinner';
  return 'meals';
}

/** The Type cell: Mileage for a km claim, the meal choice for meals (Lunch, Dinner...), else the label. */
export function typeCell(item: WorkbookItem): string {
  if (item.category === 'km') return 'Mileage';
  if (item.category !== 'meals') return item.categoryLabel;
  const choice = mealChoice(item.fieldValues);
  return choice && choice.toLowerCase() !== 'other' ? choice : item.categoryLabel;
}

/** A km log whose stops carry no coordinates was typed by hand (no map). */
function isManual(stops: WorkbookStop[]): boolean {
  return stops.length === 0 || stops.every((s) => Number(s.lat) === 0 && Number(s.lng) === 0);
}

/**
 * The one ordering every file shares: week, then person (by name), then date, then category, then id. The
 * receipts PDF walks the same list, so receipt numbers match.
 */
export function orderItems(items: WorkbookItem[]): WorkbookItem[] {
  const catRank = (c: string) => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i === -1 ? CATEGORY_ORDER.length : i;
  };
  return [...items].sort(
    (a, b) =>
      mondayOf(a.expenseDate).localeCompare(mondayOf(b.expenseDate)) ||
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

type Acc = Record<AmountKey, Decimal>;
const emptyAcc = (): Acc => Object.fromEntries(AMOUNT_KEYS.map((k) => [k, ZERO])) as Acc;
const addAcc = (into: Acc, from: Acc): void => {
  for (const k of AMOUNT_KEYS) into[k] = into[k].plus(from[k]);
};
const toAmounts = (a: Acc): Amounts => Object.fromEntries(AMOUNT_KEYS.map((k) => [k, fix(a[k])])) as Amounts;

/** One item's amounts: its money in its own column, its total, 0 everywhere else. */
function lineAcc(item: WorkbookItem): Acc {
  const acc = emptyAcc();
  if (item.category === 'km' && item.km) {
    acc.km = new Decimal(item.km.billableKm);
    acc.mileage = new Decimal(item.km.computedAmount);
  } else if (item.amountCad != null) {
    const amt = new Decimal(item.amountCad);
    if (item.category === 'meals') acc[mealBucket(item.fieldValues)] = amt;
    else if (item.category === 'hotel') acc.hotel = amt;
    else if (item.category === 'gas') acc.gas = amt;
    else acc.other = amt;
  }
  acc.total = acc.mileage.plus(acc.lunch).plus(acc.dinner).plus(acc.meals).plus(acc.hotel).plus(acc.gas).plus(acc.other);
  return acc;
}

function toLine(item: WorkbookItem, receipt: string | null, acc: Acc): LedgerLine {
  const stops = item.km?.stops ?? [];
  const pending = item.category !== 'km' && item.amountCad == null;
  return {
    itemId: item.id,
    date: item.expenseDate,
    client: item.clientCode ?? '',
    type: typeCell(item),
    description: item.description.trim() || typeCell(item),
    from: item.km ? (stops[0]?.address ?? '') : '',
    to: item.km ? stops.slice(1).map((s) => s.address).join(' → ') : '',
    tripType: item.km ? (isManual(stops) ? 'As written' : item.km.tripType === 'round' ? 'Round' : 'Single') : '',
    amounts: toAmounts(acc),
    receipt,
    receiptStatus: item.hasReceipt ? 'Attached' : item.receiptRequired ? 'Missing' : 'Not required',
    status: statusLabel(item.status),
    notes: [pending ? `${item.currency} ${item.amount}, converted to CAD when approved` : '', item.note ?? '']
      .filter(Boolean)
      .join('; '),
  };
}

/** The whole sheet: weeks → people → lines, with a subtotal per person, a total per week, and a grand total. */
export function buildLedger(items: WorkbookItem[]): Ledger {
  const ordered = orderItems(items);
  const receipts = receiptNumbers(ordered);
  const weeks: { weekStart: string; people: { item: WorkbookItem; lines: LedgerLine[]; acc: Acc }[]; acc: Acc }[] = [];
  const grand = emptyAcc();

  for (const item of ordered) {
    const weekStart = mondayOf(item.expenseDate);
    let week = weeks[weeks.length - 1];
    if (!week || week.weekStart !== weekStart) {
      week = { weekStart, people: [], acc: emptyAcc() };
      weeks.push(week);
    }
    let person = week.people[week.people.length - 1];
    if (!person || person.item.ownerKey !== item.ownerKey) {
      person = { item, lines: [], acc: emptyAcc() };
      week.people.push(person);
    }
    const acc = lineAcc(item);
    person.lines.push(toLine(item, receipts.get(item.id) ?? null, acc));
    addAcc(person.acc, acc);
    addAcc(week.acc, acc);
    addAcc(grand, acc);
  }

  return {
    weeks: weeks.map((w) => ({
      weekStart: w.weekStart,
      weekEnd: addDays(w.weekStart, 6),
      people: w.people.map((p) => ({
        ownerKey: p.item.ownerKey,
        agentId: p.item.agentId,
        agentName: p.item.agentName,
        lines: p.lines,
        total: toAmounts(p.acc),
      })),
      total: toAmounts(w.acc),
    })),
    total: toAmounts(grand),
    lineCount: ordered.length,
  };
}

// ── CSV (one flat table) ─────────────────────────────────────────────────────────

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
  'KM',
  'Mileage $',
  'Lunch $',
  'Dinner $',
  'Meals $',
  'Hotel $',
  'Gas $',
  'Other $',
  'Total $',
  'Receipt',
  'Receipt Status',
  'Status',
  'Manager Notes',
];

function csvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * The ledger as ONE flat CSV table (CSV holds no bands or subtotals): a row per expense in the sheet's order,
 * then a TOTAL row. `receiptCell` turns a line's receipt into the cell text (the in-app link, or the number).
 * Starts with a BOM so Excel reads the accents right.
 */
export function buildSheetCsv(ledger: Ledger, receiptCell: (line: LedgerLine) => string): string {
  const rows: string[][] = [CSV_HEADERS];
  for (const week of ledger.weeks) {
    for (const person of week.people) {
      for (const l of person.lines) {
        rows.push([
          week.weekStart,
          l.date,
          person.agentId,
          person.agentName,
          l.client,
          l.type,
          l.description,
          l.from,
          l.to,
          l.tripType,
          ...AMOUNT_KEYS.map((k) => l.amounts[k]),
          receiptCell(l),
          l.receiptStatus,
          l.status,
          l.notes,
        ]);
      }
    }
  }
  rows.push([...Array<string>(9).fill(''), 'TOTAL', ...AMOUNT_KEYS.map((k) => ledger.total[k]), '', '', '', '']);
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
