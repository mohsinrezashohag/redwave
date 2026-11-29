/**
 * Reconcile-before-commit GATE — PURE & deterministic. A batch may commit ONLY when no row is left
 * unresolved (unmatched / duplicate / error); `ignored` rows are intentionally excluded (skipped at
 * commit). For a balance migration the operator-provided `reconcile_total` must equal the staged sum
 * (IMP-007 — the source-total cross-check). This is the safety gate before any write to live tables.
 * — SRS §15 (IMP-003/005/007), CLAUDE §3 #8
 */
import { MatchStatus } from '@prisma/client';
import { Decimal } from 'decimal.js';

const UNRESOLVED: MatchStatus[] = ['unmatched', 'duplicate', 'error'];

export interface GateResult {
  ok: boolean;
  reason?: string;
}

/**
 * @param rows      every staged row's match_status.
 * @param financial for balance migrations only: the operator's reconcile_total + the staged sum.
 */
export function evaluateGate(
  rows: { match_status: MatchStatus }[],
  financial?: { reconcileTotal: Decimal | null; stagedSum: Decimal },
): GateResult {
  const unresolved = rows.filter((r) => UNRESOLVED.includes(r.match_status)).length;
  if (unresolved > 0) {
    return { ok: false, reason: `${unresolved} row(s) still need reconciliation` };
  }
  if (financial) {
    if (financial.reconcileTotal === null) {
      return { ok: false, reason: 'reconcile_total is required for a balance migration' };
    }
    if (!financial.reconcileTotal.equals(financial.stagedSum)) {
      return {
        ok: false,
        reason: `reconcile_total ${financial.reconcileTotal.toFixed(2)} does not match the staged sum ${financial.stagedSum.toFixed(2)}`,
      };
    }
  }
  return { ok: true };
}

/**
 * The PARTIAL commit plan (2026-11-30, "an import must not fail on data it can do without"). Instead of
 * refusing the whole batch while any row is unresolved, Commit applies what is usable and skips the rest:
 *  - `matched` rows are applied (rows imported with warnings are `matched` too);
 *  - a live-sales possible duplicate is applied as a HELD sale (SalesService flags it, so it is not counted
 *    or paid until approved; commit already needs import:approve, the same gate as accepting it by hand);
 *  - `unmatched` / `error` rows, and duplicates of every other kind, are SKIPPED: marked ignored with their
 *    issue kept, so the error report lists them for fixing and re-importing. Nothing is ever guessed.
 * Already `ignored` rows stay as they are. A batch with nothing to apply is refused, with the reason.
 */
export interface CommitPlan {
  apply: string[];
  held: string[];
  skip: string[];
}

export function planCommit(
  rows: { id: string; match_status: MatchStatus }[],
  opts: { liveSales: boolean },
): CommitPlan {
  const plan: CommitPlan = { apply: [], held: [], skip: [] };
  for (const row of rows) {
    if (row.match_status === 'matched') plan.apply.push(row.id);
    else if (row.match_status === 'duplicate' && opts.liveSales) plan.held.push(row.id);
    else if (UNRESOLVED.includes(row.match_status)) plan.skip.push(row.id);
  }
  return plan;
}
