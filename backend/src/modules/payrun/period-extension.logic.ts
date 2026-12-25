/**
 * Period extension — which NEW periods to add so a calendar never runs dry (2026-12-25).
 *
 * Only 2026 was ever seeded, so on 25 Dec every "today or later" period picker was empty and no rate could
 * be added. The daily job keeps a horizon of future periods by APPENDING after the last stored period.
 *
 * Append-only, and that is what makes it safe to run unattended: it never moves or deletes a period (frozen
 * runs and issued documents reference them, #2/#8). Moving periods stays the admin's guarded Regenerate.
 * If the next period the shape would produce does not start the day after the last stored one (an admin
 * recorded a new shape but has not regenerated yet), it adds NOTHING rather than leave a gap or an overlap.
 * Pure: no clock, no database.
 */
import { GeneratedPeriod, PeriodShape, addDays, periodByNumber } from './period-generation.logic';

/** How far ahead the calendars are kept filled. */
export const EXTENSION_HORIZON_DAYS = 365;

export interface LastPeriod {
  period_number: number;
  end_date: string; // 'YYYY-MM-DD'
}

export interface ExtensionPlan {
  periods: GeneratedPeriod[];
  /** Set when nothing could be added safely; the reason is logged. */
  skipped: string | null;
}

export function planExtension(
  shape: PeriodShape,
  last: LastPeriod | null,
  today: string,
  horizonDays = EXTENSION_HORIZON_DAYS,
): ExtensionPlan {
  const horizon = addDays(today, horizonDays);
  const fromNumber = last ? last.period_number + 1 : 1;
  const first = periodByNumber(shape, fromNumber);
  if (last && first.start_date !== addDays(last.end_date, 1)) {
    return {
      periods: [],
      skipped: `period ${fromNumber} would start ${first.start_date}, not the day after period ${last.period_number} ends (${last.end_date}); regenerate the calendar first`,
    };
  }
  const periods: GeneratedPeriod[] = [];
  for (let n = fromNumber; ; n += 1) {
    const p = periodByNumber(shape, n);
    if (p.start_date > horizon) break;
    periods.push(p);
    if (periods.length >= 500) break; // a 1-day shape over a year is 366; never loop unbounded
  }
  return { periods, skipped: null };
}
