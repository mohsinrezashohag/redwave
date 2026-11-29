/**
 * ImportRowsTable — the staged rows with their server-assigned match status, the mapped data, the matched
 * target, and the per-row issue. While the batch is staged, a kebab offers the reconcile actions (Match a
 * sale / Accept possible duplicate / Edit data / Ignore) — the UI never matches; it asks the backend to reconcile. Tokens only.
 */
import { CopyCheck, EyeOff, Link2, Pencil } from 'lucide-react';
import { Table, TableEmpty, TBody, TD, TH, THead, TR, type MenuEntry } from '../../../components/ui';
import { RowActions } from '../../../components/data/RowActions';
import { RowStatusBadge } from './RowStatusBadge';
import styles from './import.module.css';
import type { ImportBatch, ImportRow, KindDef } from '../import.types';
import { IssueText } from './IssueText';
import { rowBucket, type RowBucket } from '../import.logic';

interface Props {
  batch: ImportBatch;
  kind?: KindDef;
  canEdit: boolean;
  onMatch: (row: ImportRow) => void;
  onEdit: (row: ImportRow) => void;
  onIgnore: (row: ImportRow) => void;
  /** Live sales (2026-11-16): an approver accepts a possible duplicate; it commits held for approval. */
  onAcceptDuplicate?: (row: ImportRow) => void;
  /** Show only one pile (2026-11-30): rows with something left empty, held duplicates, or skipped rows. */
  filter?: RowBucket | 'all';
}

export function ImportRowsTable({ batch, kind, canEdit, onMatch, onEdit, onIgnore, onAcceptDuplicate, filter = 'all' }: Props) {
  const staged = batch.status === 'staged';
  const liveSales = kind?.kind === 'bulk_sales';
  const allRows = batch.import_rows ?? [];
  const rows = filter === 'all' ? allRows : allRows.filter((r) => rowBucket(r, liveSales) === filter);

  const menu = (row: ImportRow): MenuEntry[] => {
    const items: MenuEntry[] = [];
    if (kind?.kind === 'bulk_validation') items.push({ label: 'Match a sale', icon: <Link2 size={15} />, onSelect: () => onMatch(row) });
    if (onAcceptDuplicate && kind?.kind === 'bulk_sales' && row.match_status === 'duplicate') {
      items.push({ label: 'Accept possible duplicate', icon: <CopyCheck size={15} />, onSelect: () => onAcceptDuplicate(row) });
    }
    items.push({ label: 'Edit data', icon: <Pencil size={15} />, onSelect: () => onEdit(row) });
    if (row.match_status !== 'ignored') items.push('separator', { label: 'Ignore (skip)', icon: <EyeOff size={15} />, onSelect: () => onIgnore(row) });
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
          <TH>Data</TH>
          <TH>Matched</TH>
          <TH>Issue</TH>
          {staged && canEdit && <TH align="right" aria-label="Actions" />}
        </TR>
      </THead>
      <TBody>
        {rows.map((row) => (
          <TR key={row.id}>
            <TD numeric>{row.row_number}</TD>
            <TD>
              <RowStatusBadge status={row.match_status} />
            </TD>
            <TD>
              <span className={styles.jsonCell} title={JSON.stringify(row.mapped_data ?? row.raw_data)}>
                {JSON.stringify(row.mapped_data ?? row.raw_data)}
              </span>
            </TD>
            <TD>
              <span className="mono">{row.matched_entity_id ? row.matched_entity_id.slice(0, 8) : '—'}</span>
            </TD>
            <TD>
              {/* A MATCHED row's note is informational ("will create client VF"), not a failure — styling it
                  like an error would make a healthy row read as broken. */}
              <span className={row.match_status === 'matched' ? styles.noteCell : styles.issueCell}><IssueText text={row.issue} /></span>
            </TD>
            {staged && canEdit && (
              <TD align="right">
                <RowActions label={`Reconcile row ${row.row_number}`} items={menu(row)} />
              </TD>
            )}
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
