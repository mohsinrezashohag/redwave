import {
  WorkbookItem,
  buildTripRows,
  buildWeekSummary,
  mealBucket,
  mondayOf,
  orderItems,
  receiptNumbers,
} from './expense-workbook.logic';

let seq = 0;
const base = (over: Partial<WorkbookItem>): WorkbookItem => ({
  id: `i${String(++seq).padStart(3, '0')}`,
  ownerKey: 'rep-33',
  agentId: 'Redwave33',
  agentName: 'Muhammad Mustansar Javed',
  clientCode: 'RF',
  expenseDate: '2026-12-15',
  category: 'other',
  categoryLabel: 'Other',
  amountCad: '0.00',
  amount: '0.00',
  currency: 'CAD',
  status: 'approved',
  fieldValues: null,
  hasReceipt: false,
  km: null,
  note: null,
  ...over,
});

const stop = (address: string, lat = '49.8', lng = '-97.1') => ({ address, lat, lng });

const km = (date: string, claim: string, mileage: string, tripType: 'single' | 'round', stops: ReturnType<typeof stop>[]) =>
  base({ expenseDate: date, category: 'km', categoryLabel: 'Kilometres', amountCad: mileage, amount: mileage, km: { tripType, billableKm: claim, computedAmount: mileage, stops } });

const meal = (date: string, type: string | null, amount: string, receipt = true) =>
  base({
    expenseDate: date,
    category: 'meals',
    categoryLabel: 'Meals',
    amountCad: amount,
    amount,
    fieldValues: type ? { meal_type: type } : {},
    hasReceipt: receipt,
  });

/** Redwave33's week of 2026-12-14 from the team's sample sheet. */
function sampleWeek(): WorkbookItem[] {
  const days: [string, string, string, 'single' | 'round', string, string][] = [
    ['2026-12-15', '286.64', '128.99', 'single', '100 Innovation Dr, Winnipeg', 'Souris'],
    ['2026-12-16', '35.03', '15.76', 'round', 'Brandon', 'Souris'],
    ['2026-12-17', '35.03', '15.76', 'round', 'Brandon', 'Souris'],
    ['2026-12-18', '35.03', '15.76', 'round', 'Brandon', 'Souris'],
    ['2026-12-19', '35.03', '15.76', 'round', 'Brandon', 'Souris'],
    ['2026-12-20', '285.36', '128.41', 'single', 'Brandon', 'Winnipeg'],
  ];
  return days.flatMap(([date, claim, mileage, type, from, to]) => [
    km(date, claim, mileage, type, [stop(from), stop(to)]),
    meal(date, 'Lunch', '15.00'),
    meal(date, 'Dinner', '30.00'),
  ]);
}

describe('expense workbook — Trips', () => {
  it('rebuilds the sample sheet: one row per day, with from/to, mileage and meals', () => {
    const rows = buildTripRows(sampleWeek());
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatchObject({
      weekStart: '2026-12-14',
      date: '2026-12-15',
      agentId: 'Redwave33',
      client: 'RF',
      from: '100 Innovation Dr, Winnipeg',
      to: 'Souris',
      tripType: 'Single',
      claimKm: '286.64',
      mileage: '128.99',
      lunch: '15.00',
      dinner: '30.00',
      dayTotal: '173.99',
      status: 'Approved',
      receipts: 'R1, R2',
    });
    expect(rows[1]).toMatchObject({ tripType: 'Round', dayTotal: '60.76' });
  });

  it('reads a hand-typed distance as "As written"', () => {
    const [row] = buildTripRows([km('2026-12-17', '198.00', '89.10', 'single', [stop('Office', '0', '0'), stop('Brandon', '0', '0')])]);
    expect(row.tripType).toBe('As written');
    expect(row.from).toBe('Office');
  });

  it('puts older and combined meals in "Meals (other)", never guessing lunch or dinner', () => {
    const rows = buildTripRows([meal('2026-12-15', null, '20.00'), meal('2026-12-15', 'Lunch and dinner', '40.00')]);
    expect(rows[0]).toMatchObject({ lunch: '0.00', dinner: '0.00', mealsOther: '60.00', dayTotal: '60.00' });
  });

  it('leaves an unconverted foreign amount out of the money and says so', () => {
    const rows = buildTripRows([base({ category: 'hotel', categoryLabel: 'Hotel', amountCad: null, amount: '120.00', currency: 'USD' })]);
    expect(rows[0].hotel).toBe('0.00');
    expect(rows[0].notes).toContain('USD 120.00');
  });

  it('marks a day with different statuses as Mixed and keeps the review notes', () => {
    const rows = buildTripRows([
      base({ category: 'gas', amountCad: '50.00', status: 'approved' }),
      base({ category: 'hotel', amountCad: '90.00', status: 'sent_back', note: 'Add the hotel folio' }),
    ]);
    expect(rows[0]).toMatchObject({ status: 'Mixed', notes: 'Add the hotel folio', gas: '50.00', other: '0.00', hotel: '90.00' });
  });
});

describe('expense workbook — Week Summary', () => {
  it('matches the sample totals for Redwave33', () => {
    const [block] = buildWeekSummary(buildTripRows(sampleWeek()));
    expect(block).toMatchObject({ weekStart: '2026-12-14', client: 'RF' });
    expect(block.rows[0]).toEqual({
      agentId: 'Redwave33',
      agentName: 'Muhammad Mustansar Javed',
      claimKm: '712.12',
      mileage: '320.44',
      meals: '270.00',
      gasHotelOther: '0.00',
      total: '590.44',
    });
    expect(block.total.total).toBe('590.44');
  });

  it('splits by week and client, with a total per block', () => {
    const items = [
      base({ category: 'gas', amountCad: '40.00', expenseDate: '2026-12-15' }),
      base({ category: 'gas', amountCad: '25.00', expenseDate: '2026-12-21' }),
      base({ category: 'gas', amountCad: '10.00', expenseDate: '2026-12-15', ownerKey: 'rep-53', agentId: 'Redwave53', agentName: 'Mahamud Hasan Asif' }),
    ];
    const blocks = buildWeekSummary(buildTripRows(items));
    expect(blocks.map((b) => [b.weekStart, b.total.total])).toEqual([
      ['2026-12-14', '50.00'],
      ['2026-12-21', '25.00'],
    ]);
  });
});

describe('expense workbook — helpers', () => {
  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-12-14')).toBe('2026-12-14');
    expect(mondayOf('2026-12-20')).toBe('2026-12-14');
    expect(mondayOf('2026-12-21')).toBe('2026-12-21');
  });

  it('buckets meals by the Meal choice', () => {
    expect(mealBucket({ meal_type: 'Lunch' })).toBe('lunch');
    expect(mealBucket({ meal_type: 'Dinner' })).toBe('dinner');
    expect(mealBucket({ meal_type: 'Other' })).toBe('other');
    expect(mealBucket(null)).toBe('other');
  });

  it('numbers receipts in the shared order (person, date, category)', () => {
    const later = meal('2026-12-16', 'Lunch', '15.00');
    const earlier = meal('2026-12-15', 'Dinner', '30.00');
    const other = meal('2026-12-15', 'Lunch', '12.00');
    other.agentName = 'Aaron';
    other.ownerKey = 'rep-a';
    const ordered = orderItems([later, earlier, other]);
    expect(ordered.map((i) => i.id)).toEqual([other.id, earlier.id, later.id]);
    expect([...receiptNumbers(ordered).values()]).toEqual(['R1', 'R2', 'R3']);
  });
});
