import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainError } from '../../common/errors/domain-error';
import { rowCommitError } from './commit-error.logic';

const prismaError = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('db refused', { code, clientVersion: 'test', meta });

describe('rowCommitError: a database refusal names its row (2026-12-12)', () => {
  it('a unique clash on the partner code reads as a row message, not a masked 500', () => {
    const out = rowCommitError(12, prismaError('P2002', { target: ['external_code'] }));
    expect(out).toBeInstanceOf(UnprocessableEntityException);
    expect((out as Error).message).toBe(
      'Row 12: Partner code: this value is already used by another record. Change it on the row, or skip the row.',
    );
  });

  it('reads the column out of a constraint name too', () => {
    expect((rowCommitError(3, prismaError('P2002', { target: 'reps_rep_code_key' })) as Error).message).toMatch(/^Row 3: Rep: /);
  });

  it('covers a missing reference, a too-long value and a too-large number', () => {
    expect((rowCommitError(1, prismaError('P2003', { field_name: 'client_id' })) as Error).message).toMatch(/^Row 1: .*no longer exists/);
    expect((rowCommitError(2, prismaError('P2000', { column_name: 'name' })) as Error).message).toBe('Row 2: Name: the value is too long. Shorten it on the row.');
    expect((rowCommitError(4, prismaError('P2020')) as Error).message).toMatch(/^Row 4: A value: the number is too large/);
  });

  it('prefixes a domain or client error with its row, keeping its kind', () => {
    const domain = rowCommitError(5, new DomainError('IMPORT_CLIENT_NOT_FOUND', 'client VF not found'));
    expect(domain).toBeInstanceOf(DomainError);
    expect((domain as DomainError).code).toBe('IMPORT_CLIENT_NOT_FOUND');
    expect((domain as Error).message).toBe('Row 5: client VF not found');
    expect((rowCommitError(6, new NotFoundException('Sale not found')) as Error).message).toBe('Row 6: Sale not found');
  });

  it('leaves a real server fault alone, so it stays a masked 500', () => {
    const boom = new Error('connection reset');
    expect(rowCommitError(7, boom)).toBe(boom);
    const unknownDb = prismaError('P1001');
    expect(rowCommitError(8, unknownDb)).toBe(unknownDb);
  });
});
