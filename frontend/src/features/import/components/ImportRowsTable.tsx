/**
 * ImportRowsTable — the import's rows as a real table (2026-11-30). Each import type shows its own plain columns
 * (`rowColumns`: a sale reads Customer · Address · Rep · Products · Sale date) instead of a line of raw JSON, and
 * the reason is always visible. Actions per row:
 *  - an imported sale links straight to it ("Open sale");
 *  - a skipped row in a COMMITTED import offers "Fix and import" (import:approve): correct it and import just
 *    that row, right here;
 *  - while STAGED: Edit, Match a sale (client report), Accept possible duplicate (live sales), Skip.
 * The UI never matches or imports by itself; it asks the backend. Tokens only.
 */
import { CopyCheck, ExternalLink, EyeOff, Link2, Pencil, Wrench } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Table, TableEmpty, TBody, TD, TH, THead, TR, type MenuEntry } from '../../../components/ui';
import { RowActions } from '../../../components/data/RowActions';
import { RowStatusBadge } from './RowStatusBadge';
import { IssueText } from './IssueText';
import { rowBucket, type RowBucket } from '../import.logic';
import { rowColumnsFor } from '../rowColumns';
import styles from './import.module.css';
import type { ImportBatch, ImportRow, KindDef } from '../import.types';

interface Props {
  batch: ImportBatch;
  kind?: KindDef;
  canEdit: boolean;
  /** import:approve — needed to fix and import a skipped row after commit. */
  canApprove?: boolean;
  onMatch: (row: ImportRow) => void;
  /** Opens the fix form (edit while staged; fix and import once committed). */
  onEdit: (row: ImportRow) => void;
  onIgnore: (row: ImportRow) => void;
  /** Live sales (2026-11-16): an approver accepts a possible duplicate; it commits held for approval. */
  onAcceptDuplicate?: (row: ImportRow) => void;
  /** Show only one pile (2026-11-30): rows with something left empty, held duplicates, or skipped rows. */
  filter?: RowBucket | 'all';
}

/** Import types whose rows become SALES, so an imported row can link to its sale. */
const SALE_KINDS = new Set(['bulk_sales', 'historical_sales', 'bulk_validation']);

export function ImportRowsTable({ batch, kind, canEdit, canApprove = false, onMatch, onEdit, onIgnore, onAcceptDuplicate, filter = 'all' }: Props) {
  const navigate = useNavigate();
  const staged = batch.status === 'staged';
  const committed = batch.status === 'committed';
  const liveSales = kind?.kind === 'bulk_sales';
  const linksToSales = !!kind && SALE_KINDS.has(kind.kind);
  const columns = rowColumnsFor(kind?.kind);
  const allRows = batch.import_rows ?? [];
  const rows = filter === 'all' ? allRows : allRows.filter((r) => rowBucket(r, liveSales) === filter);

  const saleOf = (row: ImportRow): string | null =>
    linksToSales && row.match_status === 'matched' && row.matched_entity_id ? row.matched_entity_id : null;

  const menu = (row: ImportRow): MenuEntry[] => {
    const items: MenuEntry[] = [];
    const sale = saleOf(row);
    if (sale) items.push({ label: 'Open sale', icon: <ExternalLink size={15} />, onSelect: () => navigate(`/sales/${sale}`) });
    if (committed && canApprove && row.match_status !== 'matched') {
      items.push({ label: 'Fix and import', icon: <Wrench size={15} />, onSelect: () => onEdit(row) });
    }
    if (staged && canEdit) {
      if (kind?.kind === 'bulk_validation') items.push({ label: 'Match a sale', icon: <Link2 size={15} />, onSelect: () => onMatch(row) });
      if (onAcceptDuplicate && liveSales && row.match_status === 'duplicate') {
        items.push({ label: 'Accept possible duplicate', icon: <CopyCheck size={15} />, onSelect: () => onAcceptDuplicate(row) });
      }
      items.push({ label: 'Edit', icon: <Pencil size={15} />, onSelect: () => onEdit(row) });
      if (row.match_status !== 'ignored') items.push('separator', { label: 'Skip this row', icon: <EyeOff size={15} />, onSelect: () => onIgnore(row) });
    }
    return items;
  };

  if (rows.length === 0) {
    return <TableEmpty message={allRows.length === 0 ? 'This file had no data rows to import.' : 'No rows in this group.'} />;
  }

  return (
    <Table density="dense">
      <THead>
        <TR>
          <TH align="right">#</TH>
          <TH>Status</TH>
          {columns.map((c) => (
            <TH key={c.key}>{c.label}</TH>
          ))}
          <TH>Issue</TH>
          <TH align="right" aria-label="Actions" />
        </TR>
      </THead>
      <TBody>
        {rows.map((row) => {
          const data = (row.mapped_data ?? row.raw_data ?? {}) as Record<string, unknown>;
          const sale = saleOf(row);
          const items = menu(row);
          return (
            <TR key={row.id}>
              <TD numeric>{row.row_number}</TD>
              <TD>
                <RowStatusBadge status={row.match_status} />
              </TD>
              {columns.map((c) => (
                <TD key={c.key}>
                  <span className={styles.valueCell}>{c.value(data) || '—'}</span>
                </TD>
              ))}
              <TD>
                {/* A MATCHED row's note is informational, not a failure: styling it like an error would make a
                    healthy row read as broken. */}
                <span className={row.match_status === 'matched' ? styles.noteCell : styles.issueCell}>
                  <IssueText text={row.issue} />
                </span>
                {sale && (
                  <div>
                    <Link className={styles.recordLink} to={`/sales/${sale}`}>
                      Open sale
                    </Link>
                  </div>
                )}
              </TD>
              <TD align="right">{items.length > 0 && <RowActions label={`Row ${row.row_number}`} items={items} />}</TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}
