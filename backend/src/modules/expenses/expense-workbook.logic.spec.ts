import {
  WorkbookItem,
  buildLedger,
  buildSheetCsv,
  mealBucket,
  mondayOf,
  orderItems,
  receiptNumbers,
  typeCell,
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

describe('expense sheet — one ledger', () => {
  it('rebuilds the sample week: a band per week, a person with one line per expense, totals that match', () => {
    const ledger = buildLedger(sampleWeek());
    expect(ledger.weeks).toHaveLength(1);
    const [week] = ledger.weeks;
    expect(week).toMatchObject({ weekStart: '2026-12-14', weekEnd: '2026-12-20' });
    expect(week.people).toHaveLength(1);
    const [person] = week.people;
    expect(person).toMatchObject({ agentId: 'Redwave33', agentName: 'Muhammad Mustansar Javed' });
    expect(person.lines).toHaveLength(18);
    expect(person.lines.slice(0, 3).map((l) => l.type)).toEqual(['Mileage', 'Lunch', 'Dinner']);
    expect(person.lines[0]).toMatchObject({
      date: '2026-12-15',
      client: 'RF',
      from: '100 Innovation Dr, Winnipeg',
      to: 'Souris',
      tripType: 'Single',
      receipt: null,
      receiptStatus: 'Missing',
      status: 'Approved',
    });
    expect(person.lines[0].amounts).toEqual({
      km: '286.64', mileage: '128.99', lunch: '0.00', dinner: '0.00', meals: '0.00', hotel: '0.00', gas: '0.00', other: '0.00', total: '128.99',
    });
    expect(person.lines[1]).toMatchObject({ receipt: 'R1', receiptStatus: 'Attached' });
    expect(person.lines[1].amounts).toMatchObject({ lunch: '15.00', total: '15.00', mileage: '0.00' });
    expect(person.total).toEqual({
      km: '712.12', mileage: '320.44', lunch: '90.00', dinner: '180.00', meals: '0.00', hotel: '0.00', gas: '0.00', other: '0.00', total: '590.44',
    });
    expect(week.total.total).toBe('590.44');
    expect(ledger.total.total).toBe('590.44');
    expect(ledger.lineCount).toBe(18);
  });

  it('groups by week first, then person, with a total per week', () => {
    const asif = { ownerKey: 'rep-53', agentId: 'Redwave53', agentName: 'Mahamud Hasan Asif' };
    const ledger = buildLedger([
      base({ category: 'gas', categoryLabel: 'Gas', amountCad: '40.00', expenseDate: '2026-12-15' }),
      base({ category: 'hotel', categoryLabel: 'Hotel', amountCad: '25.00', expenseDate: '2026-12-21' }),
      base({ ...asif, category: 'gas', categoryLabel: 'Gas', amountCad: '10.00', expenseDate: '2026-12-16' }),
    ]);
    expect(ledger.weeks.map((w) => [w.weekStart, w.people.map((p) => p.agentId), w.total.gas, w.total.hotel, w.total.total])).toEqual([
      ['2026-12-14', ['Redwave53', 'Redwave33'], '50.00', '0.00', '50.00'],
      ['2026-12-21', ['Redwave33'], '0.00', '25.00', '25.00'],
    ]);
    expect(ledger.total.total).toBe('75.00');
  });

  it('reads a hand-typed distance as "As written"', () => {
    const [line] = buildLedger([km('2026-12-17', '198.00', '89.10', 'single', [stop('Office', '0', '0'), stop('Brandon', '0', '0')])]).weeks[0]
      .people[0].lines;
    expect(line).toMatchObject({ tripType: 'As written', from: 'Office', to: 'Brandon' });
  });

  it('puts older and combined meals in Meals, never guessing lunch or dinner', () => {
    const { total } = buildLedger([meal('2026-12-15', null, '20.00'), meal('2026-12-15', 'Lunch and dinner', '40.00')]);
    expect(total).toMatchObject({ lunch: '0.00', dinner: '0.00', meals: '60.00', total: '60.00' });
  });

  it('says whether a missing receipt matters', () => {
    const lines = buildLedger([
      base({ category: 'gas', categoryLabel: 'Gas', amountCad: '50.00', description: 'Fill-up' }),
      { ...meal('2026-12-15', 'Lunch', '15.00', false), receiptRequired: false },
    ]).weeks[0].people[0].lines;
    expect(lines.map((l) => [l.type, l.description, l.receiptStatus])).toEqual([
      ['Lunch', 'Lunch', 'Not required'],
      ['Gas', 'Fill-up', 'Missing'],
    ]);
  });

  it('shows 0.00 for a foreign amount not yet approved and says it converts at approval', () => {
    const { weeks, total } = buildLedger([
      base({ category: 'hotel', categoryLabel: 'Hotel', amountCad: null, amount: '120.00', currency: 'USD', note: 'Add the folio' }),
    ]);
    expect(weeks[0].people[0].lines[0]).toMatchObject({ notes: 'USD 120.00, converted to CAD when approved; Add the folio' });
    expect(total.total).toBe('0.00');
  });
});

describe('expense sheet — CSV', () => {
  it('is one flat table with 0.00 for empty numbers and a TOTAL row', () => {
    const csv = buildSheetCsv(buildLedger(sampleWeek()), (l) => (l.receipt ? `https://app/x/${l.receipt}` : ''));
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines).toHaveLength(1 + 18 + 1);
    expect(lines[0]).toBe(
      'Week Start,Date,Agent ID,Agent Name,Client,Type,Description,From,To / Area,Trip Type,KM,Mileage $,Lunch $,Dinner $,Meals $,Hotel $,Gas $,Other $,Total $,Receipt,Receipt Status,Status,Manager Notes',
    );
    expect(lines[1]).toBe(
      '2026-12-14,2026-12-15,Redwave33,Muhammad Mustansar Javed,RF,Mileage,Mileage,"100 Innovation Dr, Winnipeg",Souris,Single,286.64,128.99,0.00,0.00,0.00,0.00,0.00,0.00,128.99,,Missing,Approved,',
    );
    expect(lines[2]).toContain(',Lunch,Lunch,,,,0.00,0.00,15.00,0.00,0.00,0.00,0.00,0.00,15.00,https://app/x/R1,Attached,Approved,');
    expect(lines[19]).toBe(',,,,,,,,,TOTAL,712.12,320.44,90.00,180.00,0.00,0.00,0.00,0.00,590.44,,,,');
  });
});

describe('expense sheet — helpers', () => {
  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-12-14')).toBe('2026-12-14');
    expect(mondayOf('2026-12-20')).toBe('2026-12-14');
    expect(mondayOf('2026-12-21')).toBe('2026-12-21');
  });

  it('names a line by type: Mileage, the meal choice, or the category', () => {
    expect(typeCell(km('2026-12-15', '1', '1', 'single', []))).toBe('Mileage');
    expect(typeCell(meal('2026-12-15', 'Lunch and dinner', '40.00'))).toBe('Lunch and dinner');
    expect(typeCell(meal('2026-12-15', 'Other', '9.00'))).toBe('Meals');
    expect(typeCell(meal('2026-12-15', null, '9.00'))).toBe('Meals');
  });

  it('buckets meals by the Meal choice', () => {
    expect(mealBucket({ meal_type: 'Lunch' })).toBe('lunch');
    expect(mealBucket({ meal_type: 'Dinner' })).toBe('dinner');
    expect(mealBucket({ meal_type: 'Other' })).toBe('meals');
    expect(mealBucket(null)).toBe('meals');
  });

  it('numbers receipts in the shared order (week, person, date, category)', () => {
    const nextWeek = meal('2026-12-21', 'Lunch', '15.00');
    const later = meal('2026-12-16', 'Lunch', '15.00');
    const earlier = meal('2026-12-15', 'Dinner', '30.00');
    const other = { ...meal('2026-12-17', 'Lunch', '12.00'), agentName: 'Aaron', ownerKey: 'rep-a' };
    const ordered = orderItems([nextWeek, later, earlier, other]);
    expect(ordered.map((i) => i.id)).toEqual([other.id, earlier.id, later.id, nextWeek.id]);
    expect([...receiptNumbers(ordered).values()]).toEqual(['R1', 'R2', 'R3', 'R4']);
  });
});
