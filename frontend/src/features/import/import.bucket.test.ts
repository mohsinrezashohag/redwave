import { describe, expect, it } from 'vitest';
import { rowBucket } from './import.logic';

describe('rowBucket (mirrors the server commit plan, 2026-11-30)', () => {
  it('sorts rows into ready / warnings / held / skipped', () => {
    expect(rowBucket({ match_status: 'matched', issue: null }, true)).toBe('ready');
    expect(rowBucket({ match_status: 'matched', issue: 'Rep matched by name: X (RW1). Check it before committing.' }, true)).toBe('ready');
    expect(rowBucket({ match_status: 'matched', issue: 'Product types: VF has no tv product, so tv was left off this sale.' }, true)).toBe('warnings');
    expect(rowBucket({ match_status: 'duplicate', issue: 'MPU ID: M1 is already entered.' }, true)).toBe('held');
    expect(rowBucket({ match_status: 'duplicate', issue: 'x' }, false)).toBe('skipped');
    expect(rowBucket({ match_status: 'error', issue: 'Rep: "A" was not found.' }, true)).toBe('skipped');
  });
});
