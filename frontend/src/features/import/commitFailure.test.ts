import { describe, expect, it } from 'vitest';
import { ApiError } from '../../lib/api/apiError';
import { commitFailure } from './import.logic';

describe('commitFailure', () => {
  it('reads the row and the reason a database refusal names', () => {
    const f = commitFailure(
      new ApiError(422, 'Row 7: Partner code: this value is already used by another record. Change it on the row, or skip the row.'),
    );
    expect(f).toEqual({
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
    expect(commitFailure(new ApiError(500, 'An unexpected error occurred.', { correlationId: 'abc-123' }))).toEqual({
      kind: 'server',
      row: null,
      text: 'An unexpected error occurred.',
      reference: 'abc-123',
    });
    expect(commitFailure(new Error('network down')).kind).toBe('server');
  });
});
