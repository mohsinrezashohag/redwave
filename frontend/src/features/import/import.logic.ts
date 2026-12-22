/**
 * Pure import helpers (no I/O). Parse the JSON rows editor, summarise counts, and mirror the
 * reconcile-before-commit GATE *only to disable + explain* — the SERVER 422 is the real gate (incl. the
 * reconcile check, which the UI never computes). The UI does NO matching/commit logic.
 */
import type { ImportBatch, MatchStatus } from './import.types';

const UNRESOLVED: MatchStatus[] = ['unmatched', 'duplicate', 'error'];

export interface RowCounts {
  matched: number;
  unmatched: number;
  duplicate: number;
  error: number;
  ignored: number;
  total: number;
}

/** Counts from the server's error_summary when present, else computed from the rows. */
export function countsOf(batch: ImportBatch): RowCounts {
  const s = batch.error_summary;
  if (s) {
    const matched = s.matched ?? 0, unmatched = s.unmatched ?? 0, duplicate = s.duplicate ?? 0, error = s.error ?? 0, ignored = s.ignored ?? 0;
    return { matched, unmatched, duplicate, error, ignored, total: matched + unmatched + duplicate + error + ignored };
  }
  const rows = batch.import_rows ?? [];
  const c: RowCounts = { matched: 0, unmatched: 0, duplicate: 0, error: 0, ignored: 0, total: rows.length };
  for (const r of rows) c[r.match_status] += 1;
  return c;
}

/** Rows still needing reconciliation (unmatched + duplicate + error). The Commit button disables while > 0. */
export function outstandingCount(batch: ImportBatch): number {
  const c = countsOf(batch);
  return c.unmatched + c.duplicate + c.error;
}

export function isUnresolved(status: MatchStatus): boolean {
  return UNRESOLVED.includes(status);
}

/**
 * Which pile a row lands in on commit (2026-11-30), mirroring the server's `planCommit` + `summariseFile`:
 * `ready` imports as is, `warnings` imports with something left empty, `held` comes in as a possible
 * duplicate waiting for review, `skipped` misses something required. Display only; the server decides.
 */
export type RowBucket = 'ready' | 'warnings' | 'held' | 'skipped';

const NOTE_PREFIXES = ['Rep matched by name', 'Will create', 'Accepted as a possible duplicate', 'Sale: imported as a possible duplicate'];

export function rowBucket(row: { match_status: string; issue?: string | null }, liveSales: boolean): RowBucket {
  const lines = (row.issue ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (row.match_status === 'matched') {
    if (lines.some((l) => l.startsWith('Sale: imported as a possible duplicate'))) return 'held';
    return lines.some((l) => !NOTE_PREFIXES.some((p) => l.startsWith(p))) ? 'warnings' : 'ready';
  }
  if (row.match_status === 'duplicate' && liveSales) return 'held';
  return 'skipped';
}

/**
 * Why a commit failed, for the commit window (2026-12-12). The server names a refused row as
 * `Row N: <Column>: <problem>. <fix>.` (backend import/commit-error.logic); anything it could not explain is a
 * masked 500 carrying a reference (`details.correlationId`) for support. Nothing is imported in either case:
 * the commit is one transaction (#8).
 */
export interface CommitFailure {
  kind: 'rows' | 'row' | 'rule' | 'server';
  /** The file row to fix, when the server named exactly one in the message. */
  row: number | null;
  /** Every refused row with its reason (the server's `details.rows`), now marked skipped on the batch. */
  rows: { row_number: number; issue: string }[];
  /** How many rows the next commit would import without the refused ones. */
  remaining: number | null;
  /** The reason, without the "Row N:" prefix. */
  text: string;
  /** The support reference of a server fault. */
  reference: string | null;
}

export function commitFailure(err: unknown): CommitFailure {
  const e = (err ?? {}) as { status?: number; message?: string; details?: unknown };
  const details = e.details && typeof e.details === 'object' ? (e.details as Record<string, unknown>) : {};
  // Shown short (8 characters): enough to find the full id in the server log. 2026-12-23
  const reference = typeof details.correlationId === 'string' ? details.correlationId.slice(0, 8) : null;
  const message = (e.message ?? '').trim();
  const base = { row: null, rows: [], remaining: null, text: message, reference: null };
  if (!e.status || e.status >= 500) return { ...base, kind: 'server', reference };
  // Since 2026-12-12 the server re-checks every row and pins any failure to its row (details.rows).
  if (Array.isArray(details.rows) && details.rows.length > 0) {
    const rows = (details.rows as { row_number?: unknown; issue?: unknown }[])
      .filter((r) => typeof r.row_number === 'number')
      .map((r) => ({ row_number: r.row_number as number, issue: String(r.issue ?? '') }));
    return { ...base, kind: 'rows', rows, remaining: typeof details.remaining === 'number' ? details.remaining : null };
  }
  const m = /^Row (\d+): (.+)$/s.exec(message);
  if (m) return { ...base, kind: 'row', row: Number(m[1]), text: m[2].trim() };
  return { ...base, kind: 'rule' };
}
