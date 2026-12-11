import { describe, expect, it } from 'vitest';
import { ApiError } from '../../lib/api/apiError';
import { commitFailure } from './import.logic';

describe('commitFailure', () => {
  it('reads the row and the reason a database refusal names', () => {
    const f = commitFailure(
      new ApiError(422, 'Row 7: Partner code: this value is already used by another record. Change it on the row, or skip the row.'),
    );
    expect(f).toMatchObject({
      kind: 'row',
      row: 7,
      text: 'Partner code: this value is already used by another record. Change it on the row, or skip the row.',
      reference: null,
    });
  });

  it('a rule refusal without a row keeps its message', () => {
    expect(commitFailure(new ApiError(422, 'Nothing in this file can be imported.'))).toMatchObject({ kind: 'rule', row: null });
  });

  it('a server fault carries its support reference', () => {
    expect(commitFailure(new ApiError(500, 'An unexpected error occurred.', { correlationId: 'abc-123' }))).toMatchObject({
      kind: 'server',
      row: null,
      text: 'An unexpected error occurred.',
      reference: 'abc-123',
    });
    expect(commitFailure(new Error('network down')).kind).toBe('server');
  });

  it('the re-checked rows: every refused row with its reason, and what the next commit imports', () => {
    const f = commitFailure(
      new ApiError(422, "Nothing was imported: 2 rows can't be imported as they are.", {
        rows: [
          { row_number: 2, issue: 'Rep: "RW900" already exists, and rep codes are never reused. Give this rep a new code.' },
          { row_number: 9, issue: 'Partner code: "REDWAVE90" appears on more than one row of this file. Give each rep its own partner code, or leave it empty.' },
        ],
        remaining: 61,
      }),
    );
    expect(f.kind).toBe('rows');
    expect(f.rows.map((r) => r.row_number)).toEqual([2, 9]);
    expect(f.remaining).toBe(61);
  });
});
