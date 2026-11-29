/**
 * The leaderboard's date window — PURE. The client asked for a WEEK-based board (App Review Feedback,
 * 2026-11-28): Monday to Sunday, Redwave's business week (the same week as billing and expense folders,
 * CLAUDE §14 rule 1). The pay period stays available as the other choice. Dates are 'YYYY-MM-DD'; "today"
 * comes from the caller in Winnipeg time, so this never reads a clock.
 */

export type LeaderboardRange = 'week' | 'period';

export function isLeaderboardRange(value: unknown): value is LeaderboardRange {
  return value === 'week' || value === 'period';
}

const iso = (d: Date): string => d.toISOString().slice(0, 10);

/** The Monday–Sunday week containing `todayIso`. */
export function weekWindow(todayIso: string): { from: string; to: string } {
  const day = new Date(`${todayIso}T00:00:00.000Z`);
  const offset = (day.getUTCDay() + 6) % 7; // Monday = 0 … Sunday = 6
  const monday = new Date(day.getTime() - offset * 86_400_000);
  const sunday = new Date(monday.getTime() + 6 * 86_400_000);
  return { from: iso(monday), to: iso(sunday) };
}
