import { isLeaderboardRange, weekWindow } from './leaderboard-window.logic';

describe('weekWindow (Mon–Sun business week, 2026-11-28)', () => {
  it('finds the Monday and Sunday around any day', () => {
    expect(weekWindow('2026-11-28')).toEqual({ from: '2026-11-23', to: '2026-11-29' }); // Saturday
    expect(weekWindow('2026-11-23')).toEqual({ from: '2026-11-23', to: '2026-11-29' }); // Monday
    expect(weekWindow('2026-11-29')).toEqual({ from: '2026-11-23', to: '2026-11-29' }); // Sunday
    expect(weekWindow('2026-12-31')).toEqual({ from: '2026-12-28', to: '2027-01-03' }); // across the year end
  });
  it('accepts only the two ranges', () => {
    expect(isLeaderboardRange('week')).toBe(true);
    expect(isLeaderboardRange('period')).toBe(true);
    expect(isLeaderboardRange('month')).toBe(false);
  });
});
