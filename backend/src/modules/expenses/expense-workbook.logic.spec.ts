import {
  WorkbookItem,
  buildSheetCsv,
  buildWorkbook,
  buildWeekSummary,
  categoryCell,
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
  description: '',
  amountCad: '0.00',
  amount: '0.00',
  currency: 'CAD',
  status: 'approved',
  fieldValues: null,
  hasReceipt: false,
  receiptRequired: true,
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
  it('rebuilds the sample sheet: one row per km claim, with from/to and mileage', () => {
    const { trips, tripTotals } = buildWorkbook(sampleWeek());
    expect(trips).toHaveLength(6);
    expect(trips[0]).toMatchObject({
      weekStart: '2026-12-14',
      date: '2026-12-15',
      agentId: 'Redwave33',
      client: 'RF',
      from: '100 Innovation Dr, Winnipeg',
      to: 'Souris',
      tripType: 'Single',
      claimKm: '286.64',
      mileage: '128.99',
      status: 'Approved',
      receipt: null,
    });
    expect(trips[1].tripType).toBe('Round');
    expect(tripTotals).toEqual({ claimKm: '712.12', mileage: '320.44' });
  });

  it('reads a hand-typed distance as "As written"', () => {
    const { trips } = buildWorkbook([km('2026-12-17', '198.00', '89.10', 'single', [stop('Office', '0', '0'), stop('Brandon', '0', '0')])]);
    expect(trips[0]).toMatchObject({ tripType: 'As written', from: 'Office', to: 'Brandon' });
  });
});

describe('expense workbook — Expenses', () => {
  it('lists each meal as Lunch or Dinner with its receipt number', () => {
    const { expenses, expenseTotal } = buildWorkbook(sampleWeek());
    expect(expenses).toHaveLength(12);
    expect(expenses[0]).toMatchObject({ category: 'Lunch', description: 'Lunch', amount: '15.00', receipt: 'R1', receiptStatus: 'Attached' });
    expect(expenses[1]).toMatchObject({ category: 'Dinner', receipt: 'R2' });
    expect(expenseTotal).toBe('270.00');
  });

  it('says whether a missing receipt matters', () => {
    const { expenses } = buildWorkbook([
      base({ category: 'gas', categoryLabel: 'Gas', amountCad: '50.00', description: 'Fill-up' }),
      meal('2026-12-15', null, '20.00', false),
    ]);
    const byCat = Object.fromEntries(expenses.map((e) => [e.category, e]));
    expect(byCat.Gas).toMatchObject({ receiptStatus: 'Missing', description: 'Fill-up' });
    expect(byCat.Meals.receiptStatus).toBe('Missing');
    const relaxed = buildWorkbook([{ ...meal('2026-12-15', 'Lunch', '15.00', false), receiptRequired: false }]);
    expect(relaxed.expenses[0].receiptStatus).toBe('Not required');
  });

  it('shows 0.00 for an unconverted foreign amount and says why, never a guess', () => {
    const { expenses, expenseTotal } = buildWorkbook([
      base({ category: 'hotel', categoryLabel: 'Hotel', amountCad: null, amount: '120.00', currency: 'USD', note: 'Add the folio' }),
    ]);
    expect(expenses[0]).toMatchObject({ amount: '0.00', notes: 'USD 120.00, not converted to CAD yet; Add the folio' });
    expect(expenseTotal).toBe('0.00');
  });
});

describe('expense workbook — CSV', () => {
  it('puts trips and expenses in one table, 0.00 for empty numbers, and a TOTAL row', () => {
    const csv = buildSheetCsv(buildWorkbook(sampleWeek()), (r) => (r.receipt ? `https://app/x/${r.receipt}` : ''));
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines).toHaveLength(1 + 18 + 1);
    expect(lines[0]).toBe('Week Start,Date,Agent ID,Agent Name,Client,Type,Description,From,To / Area,Trip Type,Claim KM,Amount $,Receipt,Receipt Status,Status,Manager Notes');
    expect(lines[1]).toBe('2026-12-14,2026-12-15,Redwave33,Muhammad Mustansar Javed,RF,Mileage,Kilometres,"100 Innovation Dr, Winnipeg",Souris,Single,286.64,128.99,,Missing,Approved,');
    expect(lines[2]).toContain(',Lunch,Lunch,,,,0.00,15.00,https://app/x/R1,Attached,Approved,');
    expect(lines[19]).toBe(',,,,,,,,,TOTAL,712.12,590.44,,,,');
  });
});

describe('expense workbook — Week Summary', () => {
  it('matches the sample totals for Redwave33, with 0.00 in the empty columns', () => {
    const [block] = buildWeekSummary(sampleWeek());
    expect(block).toMatchObject({ weekStart: '2026-12-14', client: 'RF' });
    expect(block.rows[0]).toEqual({
      agentId: 'Redwave33',
      agentName: 'Muhammad Mustansar Javed',
      claimKm: '712.12',
      mileage: '320.44',
      meals: '270.00',
      hotel: '0.00',
      gas: '0.00',
      other: '0.00',
      total: '590.44',
    });
    expect(block.total.total).toBe('590.44');
  });

  it('splits by week and client, with a total per block', () => {
    const items = [
      base({ category: 'gas', amountCad: '40.00', expenseDate: '2026-12-15' }),
      base({ category: 'hotel', amountCad: '25.00', expenseDate: '2026-12-21' }),
      base({ category: 'gas', amountCad: '10.00', expenseDate: '2026-12-15', ownerKey: 'rep-53', agentId: 'Redwave53', agentName: 'Mahamud Hasan Asif' }),
    ];
    const blocks = buildWeekSummary(items);
    expect(blocks.map((b) => [b.weekStart, b.total.gas, b.total.hotel, b.total.total])).toEqual([
      ['2026-12-14', '50.00', '0.00', '50.00'],
      ['2026-12-21', '0.00', '25.00', '25.00'],
    ]);
  });
});

describe('expense workbook — helpers', () => {
  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-12-14')).toBe('2026-12-14');
    expect(mondayOf('2026-12-20')).toBe('2026-12-14');
    expect(mondayOf('2026-12-21')).toBe('2026-12-21');
  });

  it('names a meal by its choice, and older meals by the category', () => {
    expect(categoryCell(meal('2026-12-15', 'Lunch and dinner', '40.00'))).toBe('Lunch and dinner');
    expect(categoryCell(meal('2026-12-15', 'Other', '9.00'))).toBe('Meals');
    expect(categoryCell(meal('2026-12-15', null, '9.00'))).toBe('Meals');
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
