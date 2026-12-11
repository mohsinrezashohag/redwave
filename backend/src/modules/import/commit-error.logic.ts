/**
 * The commit's safety net (2026-12-12). The classifiers check everything they know about before commit, but
 * when the DATABASE still refuses one row (a unique code, a missing reference, a value too long or too
 * large), Prisma's error used to reach the global filter as a masked 500, "An unexpected error occurred",
 * with no hint of which row of the file, and the whole batch rolled back. This turns a refused row into a
 * 422 naming the row and the column, in the standard `<Column>: <problem>. <fix>.` wording.
 *
 * The batch still rolls back (one transaction, #8); only the message changes. An error that is not a
 * database refusal is returned unchanged, so a real server fault stays a masked 500 (arch §11).
 */
import { HttpException, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainError } from '../../common/errors/domain-error';
import { fieldLabel } from './issue-format.logic';

/** The columns Prisma reports for a unique / length refusal: an array, or a constraint name. */
function columns(meta: Record<string, unknown> | undefined): string[] {
  const target = meta?.target ?? meta?.column_name ?? meta?.field_name;
  if (Array.isArray(target)) return target.map(String);
  if (typeof target === 'string') {
    // e.g. "reps_external_code_key": keep the column part.
    const m = /^[a-z_]+?_([a-z_]+)_(key|fkey|idx)$/.exec(target);
    return [m ? m[1] : target];
  }
  return [];
}

const label = (cols: string[]): string => (cols.length ? cols.map(fieldLabel).join(' + ') : 'A value');

/**
 * One row that stopped a commit (2026-12-12). The commit catches it OUTSIDE the rolled-back transaction, saves
 * the reason on that row (match_status=error) so the next commit skips it and imports the rest, and answers
 * with a 422 that lists the row. `reason` is the plain text, without the "Row N:" prefix.
 */
export class RowCommitFailure extends Error {
  constructor(
    readonly rowId: string,
    readonly rowNumber: number,
    readonly reason: string,
    readonly cause?: unknown,
  ) {
    super(`Row ${rowNumber}: ${reason}`);
    this.name = 'RowCommitFailure';
  }
}

/**
 * Pin ANY error from a commit handler to its row. A known refusal keeps its specific reason; an error nobody
 * anticipated still names the row and a support reference instead of a bare masked 500, and the real error is
 * handed back as `cause` for the server log (never shown to the user, arch §11).
 */
export function toRowFailure(rowId: string, rowNumber: number, err: unknown, reference: string): RowCommitFailure {
  const known = rowCommitError(rowNumber, err);
  if (known !== err || err instanceof HttpException || err instanceof DomainError) {
    const message = (known as Error).message;
    return new RowCommitFailure(rowId, rowNumber, message.replace(/^Row \d+: /, ''), err);
  }
  return new RowCommitFailure(
    rowId,
    rowNumber,
    `This row could not be saved because of an unexpected problem (reference ${reference}). Skip this row and commit again to import the others, or send the reference to support.`,
    err,
  );
}

export function rowCommitError(rowNumber: number, err: unknown): unknown {
  const prefix = `Row ${rowNumber}: `;
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const cols = columns(err.meta as Record<string, unknown> | undefined);
    switch (err.code) {
      case 'P2002':
        return new UnprocessableEntityException(
          `${prefix}${label(cols)}: this value is already used by another record. Change it on the row, or skip the row.`,
        );
      case 'P2003':
        return new UnprocessableEntityException(
          `${prefix}${label(cols)}: refers to something that no longer exists. Re-check the import, then commit again.`,
        );
      case 'P2000':
        return new UnprocessableEntityException(`${prefix}${label(cols)}: the value is too long. Shorten it on the row.`);
      case 'P2020':
        return new UnprocessableEntityException(`${prefix}${label(cols)}: the number is too large. Fix it on the row.`);
      case 'P2006':
      case 'P2007':
        return new UnprocessableEntityException(`${prefix}${label(cols)}: the value is not in a format that can be saved. Fix it on the row.`);
      default:
        return err;
    }
  }
  if (err instanceof DomainError) return new DomainError(err.code, `${prefix}${err.message}`, err.details);
  if (err instanceof HttpException && err.getStatus() < 500) {
    return new UnprocessableEntityException(`${prefix}${err.message}`);
  }
  return err;
}
