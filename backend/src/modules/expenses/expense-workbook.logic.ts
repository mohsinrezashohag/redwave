/**
 * Expense workbook — the weekly mileage sheet Redwave keeps by hand, built from the app's items (2026-12-26).
 *
 * Pure: items in, sheet rows out. No DB, no clock, no I/O. The service loads the scoped items and writes the
 * rows with exceljs; the receipts PDF numbers its receipts with the same `orderItems` + `receiptNumbers`, so
 * the "Receipts" column of the workbook always points at the right page caption.
 *
 * Layout (from the team's "Mileage ERP sample sheet"):
 * - Trips: one row per (person, date): from/to, trip type, claim km, mileage, lunch, dinner, gas, hotel,
 *   other, day total, status, manager notes, receipt numbers.
 * - Week Summary: per (week, client, person): claim km, mileage, meals, gas/hotel/other, total.
 *
 * Money (#1): every amount is a stored server value (the frozen `amount_cad`, or the km log's server-computed
 * amount), summed with Decimal here and handed to the writer as a 2 dp string. A foreign-currency item not yet
 * converted has no CAD amount: it is left out of the money and named in the notes, never guessed.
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
  /** Frozen CAD amount, or null for a foreign item not converted yet. */
  amountCad: string | null;
  amount: string;
  currency: string;
  status: string;
  fieldValues: Record<string, unknown> | null;
  hasReceipt: boolean;
  km: {
    tripType: 'single' | 'round';
    billableKm: string;
    computedAmount: string;
    stops: WorkbookStop[];
  } | null;
  /** Latest review note, when an approver wrote one. */
  note: string | null;
}

export interface TripRow {
  weekStart: string;
  date: string;
  agentId: string;
  agentName: string;
  client: string;
  from: string;
  to: string;
  tripType: string;
  claimKm: string;
  mileage: string;
  lunch: string;
  dinner: string;
  mealsOther: string;
  gas: string;
  hotel: string;
  other: string;
  dayTotal: string;
  status: string;
  notes: string;
  receipts: string;
}

export interface SummaryRow {
  agentId: string;
  agentName: string;
  claimKm: string;
  mileage: string;
  meals: string;
  gasHotelOther: string;
  total: string;
}

export interface SummaryBlock {
  weekStart: string;
  client: string;
  rows: SummaryRow[];
  total: SummaryRow;
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  approved: 'Approved',
  rejected: 'Rejected',
  sent_back: 'Sent back',
};

/** Category order inside a day; anything unlisted sorts after, by key. */
const CATEGORY_ORDER = ['km', 'meals', 'gas', 'hotel'];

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

/** Which meal column a meals item goes to. Older meals (no choice) and combined meals go to "other". */
export function mealBucket(fieldValues: Record<string, unknown> | null): 'lunch' | 'dinner' | 'other' {
  const v = typeof fieldValues?.meal_type === 'string' ? fieldValues.meal_type.trim().toLowerCase() : '';
  if (v === 'lunch') return 'lunch';
  if (v === 'dinner') return 'dinner';
  return 'other';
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

const distinct = (values: string[]): string[] => [...new Set(values.filter((v) => v !== ''))];

export function buildTripRows(items: WorkbookItem[]): TripRow[] {
  const ordered = orderItems(items);
  const receipts = receiptNumbers(ordered);
  const groups = new Map<string, WorkbookItem[]>();
  for (const item of ordered) {
    const key = `${item.ownerKey}|${item.expenseDate}`;
    const g = groups.get(key);
    if (g) g.push(item);
    else groups.set(key, [item]);
  }

  const rows: TripRow[] = [];
  for (const day of groups.values()) {
    const first = day[0];
    let claimKm = ZERO;
    let mileage = ZERO;
    let lunch = ZERO;
    let dinner = ZERO;
    let mealsOther = ZERO;
    let gas = ZERO;
    let hotel = ZERO;
    let other = ZERO;
    const froms: string[] = [];
    const tos: string[] = [];
    const tripTypes: string[] = [];
    const notes: string[] = [];

    for (const item of day) {
      if (item.category === 'km' && item.km) {
        claimKm = claimKm.plus(item.km.billableKm);
        mileage = mileage.plus(item.km.computedAmount);
        froms.push(item.km.stops[0]?.address ?? '');
        tos.push(item.km.stops.slice(1).map((s) => s.address).join(' → '));
        tripTypes.push(isManual(item.km.stops) ? 'As written' : item.km.tripType === 'round' ? 'Round' : 'Single');
      } else if (item.amountCad == null) {
        notes.push(`${item.categoryLabel} of ${item.currency} ${item.amount} is not converted to CAD yet`);
      } else {
        const amt = new Decimal(item.amountCad);
        if (item.category === 'meals') {
          const bucket = mealBucket(item.fieldValues);
          if (bucket === 'lunch') lunch = lunch.plus(amt);
          else if (bucket === 'dinner') dinner = dinner.plus(amt);
          else mealsOther = mealsOther.plus(amt);
        } else if (item.category === 'gas') gas = gas.plus(amt);
        else if (item.category === 'hotel') hotel = hotel.plus(amt);
        else other = other.plus(amt);
      }
      if (item.note) notes.push(item.note);
    }

    const statuses = distinct(day.map((i) => statusLabel(i.status)));
    rows.push({
      weekStart: mondayOf(first.expenseDate),
      date: first.expenseDate,
      agentId: first.agentId,
      agentName: first.agentName,
      client: distinct(day.map((i) => i.clientCode ?? '')).join(' / '),
      from: froms.filter(Boolean).join('; '),
      to: tos.filter(Boolean).join('; '),
      tripType: distinct(tripTypes).join('; '),
      claimKm: fix(claimKm),
      mileage: fix(mileage),
      lunch: fix(lunch),
      dinner: fix(dinner),
      mealsOther: fix(mealsOther),
      gas: fix(gas),
      hotel: fix(hotel),
      other: fix(other),
      dayTotal: fix(mileage.plus(lunch).plus(dinner).plus(mealsOther).plus(gas).plus(hotel).plus(other)),
      status: statuses.length === 1 ? statuses[0] : statuses.length === 0 ? '' : 'Mixed',
      notes: distinct(notes).join('; '),
      receipts: day.map((i) => receipts.get(i.id)).filter((r): r is string => !!r).join(', '),
    });
  }
  return rows;
}

/** Week Summary: one block per (week, client), a row per person, and a TOTAL row. */
export function buildWeekSummary(rows: TripRow[]): SummaryBlock[] {
  type Acc = { agentId: string; agentName: string; km: Decimal; mileage: Decimal; meals: Decimal; ghO: Decimal };
  const blocks = new Map<string, { weekStart: string; client: string; people: Map<string, Acc> }>();
  for (const r of rows) {
    const key = `${r.weekStart}|${r.client}`;
    let block = blocks.get(key);
    if (!block) {
      block = { weekStart: r.weekStart, client: r.client, people: new Map() };
      blocks.set(key, block);
    }
    const pKey = `${r.agentId}|${r.agentName}`;
    let acc = block.people.get(pKey);
    if (!acc) {
      acc = { agentId: r.agentId, agentName: r.agentName, km: ZERO, mileage: ZERO, meals: ZERO, ghO: ZERO };
      block.people.set(pKey, acc);
    }
    acc.km = acc.km.plus(r.claimKm);
    acc.mileage = acc.mileage.plus(r.mileage);
    acc.meals = acc.meals.plus(r.lunch).plus(r.dinner).plus(r.mealsOther);
    acc.ghO = acc.ghO.plus(r.gas).plus(r.hotel).plus(r.other);
  }

  const toRow = (a: Acc): SummaryRow => ({
    agentId: a.agentId,
    agentName: a.agentName,
    claimKm: fix(a.km),
    mileage: fix(a.mileage),
    meals: fix(a.meals),
    gasHotelOther: fix(a.ghO),
    total: fix(a.mileage.plus(a.meals).plus(a.ghO)),
  });

  return [...blocks.values()]
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart) || a.client.localeCompare(b.client))
    .map((b) => {
      const people = [...b.people.values()];
      const sum = people.reduce(
        (t, a) => ({
          agentId: '',
          agentName: '',
          km: t.km.plus(a.km),
          mileage: t.mileage.plus(a.mileage),
          meals: t.meals.plus(a.meals),
          ghO: t.ghO.plus(a.ghO),
        }),
        { agentId: '', agentName: '', km: ZERO, mileage: ZERO, meals: ZERO, ghO: ZERO } as Acc,
      );
      return { weekStart: b.weekStart, client: b.client, rows: people.map(toRow), total: toRow(sum) };
    });
}
