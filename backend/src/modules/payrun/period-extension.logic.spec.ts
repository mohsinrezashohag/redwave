import { planExtension } from './period-extension.logic';

const PAY = { anchorDate: '2026-01-04', lengthDays: 14, paydayOffsetDays: 13 };
const BILL = { anchorDate: '2026-01-05', lengthDays: 7, paydayOffsetDays: null };

describe('planExtension', () => {
  it('appends 2027 pay periods after period 26 (the 25 Dec 2026 empty-picker case)', () => {
    const plan = planExtension(PAY, { period_number: 26, end_date: '2027-01-02' }, '2026-12-25');
    expect(plan.skipped).toBeNull();
    expect(plan.periods[0]).toEqual({ period_number: 27, start_date: '2027-01-03', end_date: '2027-01-16', payday: '2027-01-29' });
    // Every period starting within a year of today, and nothing beyond.
    const lastStart = plan.periods[plan.periods.length - 1].start_date;
    expect(lastStart <= '2027-12-25').toBe(true);
    expect(plan.periods.length).toBe(26);
  });

  it('appends billing weeks with no payday', () => {
    const plan = planExtension(BILL, { period_number: 52, end_date: '2027-01-03' }, '2026-12-25');
    expect(plan.periods[0]).toEqual({ period_number: 53, start_date: '2027-01-04', end_date: '2027-01-10' });
    expect(plan.periods.every((p) => p.payday === undefined)).toBe(true);
  });

  it('adds nothing when the calendar already reaches the horizon', () => {
    const plan = planExtension(PAY, { period_number: 60, end_date: '2028-04-22' }, '2026-12-25');
    expect(plan.periods).toEqual([]);
    expect(plan.skipped).toBeNull();
  });

  it('refuses to leave a gap or overlap when the shape no longer lines up', () => {
    const moved = { ...PAY, anchorDate: '2026-01-05' };
    const plan = planExtension(moved, { period_number: 26, end_date: '2027-01-02' }, '2026-12-25');
    expect(plan.periods).toEqual([]);
    expect(plan.skipped).toMatch(/regenerate/);
  });

  it('starts at period 1 on an empty calendar', () => {
    const plan = planExtension(BILL, null, '2026-01-01', 11);
    expect(plan.periods.map((p) => p.period_number)).toEqual([1, 2]);
  });
});
