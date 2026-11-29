/**
 * RowFixModal — fix ONE import row on the review page (2026-11-30). Replaces the raw-JSON editor: each of the
 * import type's columns is a labelled field, and the row's reason is shown at the top so people see exactly
 * what to change.
 *  - Staged import: "Save and re-check". The server re-runs the checks; the row is imported on Commit.
 *  - Committed import, skipped row: "Fix and import". The server re-checks against today's data (so a rep or
 *    product just set up is found) and imports just this row. If something is still missing, the new reason
 *    shows here and the edits are kept.
 * Only changed values are sent. The UI decides nothing; the server is the gate. Tokens only.
 */
import { Check, RotateCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Banner, Button, FormField, Input, Modal, ModalClose, useToast } from '../../../components/ui';
import { useApiErrorToast } from '../../../lib/api/apiError';
import { useImportSingleRow, useReconcile } from '../api/useImportMutations';
import { templateForKind } from '../templates';
import { IssueText } from './IssueText';
import styles from './import.module.css';
import type { ImportRow, KindDef } from '../import.types';

const asText = (v: unknown): string => (v === null || v === undefined || v === '—' ? '' : String(v));

export function RowFixModal({
  batchId,
  kind,
  row,
  committed,
  onClose,
}: {
  batchId: string;
  kind?: KindDef;
  row: ImportRow | null;
  committed: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const onError = useApiErrorToast();
  const reconcile = useReconcile();
  const importRow = useImportSingleRow();
  const fields = useMemo(() => (kind ? (templateForKind(kind.kind)?.fields ?? []) : []), [kind]);

  const original = useMemo(() => (row?.mapped_data ?? row?.raw_data ?? {}) as Record<string, unknown>, [row]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [issue, setIssue] = useState<string | null>(null);

  // Reset whenever another row opens (§13.2: a modal whose form outlives it resets on open).
  useEffect(() => {
    setValues(Object.fromEntries(fields.map((f) => [f.field, asText(original[f.field])])));
    setIssue(row?.issue ?? null);
  }, [row, fields, original]);

  const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== asText(original[k])));
  const dirty = Object.keys(changed).length > 0;
  const busy = reconcile.isPending || importRow.isPending;

  const onSubmit = () => {
    if (!row) return;
    if (committed) {
      importRow.mutate(
        { id: batchId, rowId: row.id, mappedData: changed },
        {
          onSuccess: (res) => {
            if (res.imported) {
              toast({ title: `Row ${row.row_number} imported`, tone: 'success' });
              onClose();
            } else {
              // Still missing something: show the new reason here and keep the form open.
              setIssue(res.row.issue ?? null);
              toast({ title: 'Still missing something', description: 'See the reason at the top of the form.', tone: 'warning' });
            }
          },
          onError,
        },
      );
      return;
    }
    reconcile.mutate(
      { id: batchId, body: { resolutions: [{ row_id: row.id, action: 'edit', mapped_data: { ...original, ...changed } }] } },
      {
        onSuccess: () => {
          toast({ title: `Row ${row.row_number} updated and re-checked`, tone: 'success' });
          onClose();
        },
        onError,
      },
    );
  };

  return (
    <Modal
      open={row !== null}
      onOpenChange={(o) => !o && !busy && onClose()}
      title={row ? `${committed ? 'Fix and import' : 'Edit'} row ${row.row_number}` : 'Edit row'}
      size="lg"
      dirty={dirty && !busy}
      footer={
        <div className={styles.footer}>
          <ModalClose asChild>
            <Button variant="secondary" type="button" disabled={busy}>
              Cancel
            </Button>
          </ModalClose>
          <Button
            variant="primary"
            type="button"
            leftIcon={committed ? <Check size={16} /> : <RotateCw size={16} />}
            loading={busy}
            disabled={busy}
            onClick={onSubmit}
          >
            {committed ? 'Fix and import' : 'Save and re-check'}
          </Button>
        </div>
      }
    >
      {row && (
        <div className={styles.form}>
          {issue && (
            <Banner tone={row.match_status === 'matched' ? 'info' : 'warning'} title={committed ? 'Why this row was skipped' : 'What needs fixing'}>
              <IssueText text={issue} />
            </Banner>
          )}
          <p className={styles.note}>
            {committed
              ? 'Correct the values below, or fix the setup first (for example add the rep, or their partner code, under Reps). The row is re-checked against the current data and imported if it now has everything required.'
              : 'Correct the values below. The row is re-checked, and imported when you commit the batch.'}
          </p>
          <div className={styles.fixGrid}>
            {fields.map((f) => (
              <FormField key={f.field} label={f.label} required={f.required} help={f.example ? `For example ${f.example}` : undefined}>
                <Input
                  value={values[f.field] ?? ''}
                  onChange={(e) => setValues((prev) => ({ ...prev, [f.field]: e.target.value }))}
                  aria-label={f.label}
                />
              </FormField>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
