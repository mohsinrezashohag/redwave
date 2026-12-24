import type { ExpenseItem } from './expenses.types';

/**
 * Whose expense this is, by name. The server sends the rep (or, with no rep, the submitter) with every
 * item, so this never depends on a capped reps lookup (which showed "Unknown rep" past the first page).
 */
export function expenseOwnerName(item: Pick<ExpenseItem, 'rep_id' | 'rep' | 'submitter'>, empty = '—'): string {
  if (item.rep_id) return item.rep?.full_name ?? 'Unknown rep';
  return item.submitter?.full_name ?? empty;
}
