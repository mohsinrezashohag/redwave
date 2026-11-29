/**
 * CommitConfirmModal — the high-stakes COMMIT confirm (import:approve). Commit is ATOMIC + IDEMPOTENT
 * SERVER-side (#8); this dialog requires a TYPED confirmation, explains the per-kind apply, and is
 * double-submit-safe. On success the batch is committed + locked; re-commit is a backend no-op so the caller
 * stops offering it. The server is the real gate — a 422 (still-unreconciled
 * mismatch) is surfaced via the error toast.
 */
import { Banner, ConfirmDialog, useToast } from '../../../components/ui';
import { useApiErrorToast } from '../../../lib/api/apiError';
import { useCommit } from '../api/useImportMutations';
import styles from './import.module.css';
import type { ImportFileSummary, KindDef } from '../import.types';

export function CommitConfirmModal({ batchId, kind, counts, open, onClose }: { batchId: string; kind?: KindDef; counts: ImportFileSummary['counts']; open: boolean; onClose: () => void }) {
  const importing = counts.ready + counts.with_warnings + counts.held;
  const { toast } = useToast();
  const onError = useApiErrorToast();
  const commit = useCommit();

  const onConfirm = () => {
    commit.mutate(batchId, {
      onSuccess: () => {
        toast({
          title: 'Import committed',
          description: `${importing} row${importing === 1 ? '' : 's'} imported${counts.skipped ? `, ${counts.skipped} skipped` : ''}.`,
          tone: 'success',
        });
        onClose();
      },
      onError,
    });
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && !commit.isPending && onClose()}
      title="Commit import"
      confirmLabel="Commit import"
      requireTyped="COMMIT"
      loading={commit.isPending}
      onConfirm={onConfirm}
    >
      <Banner tone="warning" title="This cannot be undone.">
        All the rows below are applied together. If anything fails, nothing is applied and the batch stays staged.
      </Banner>
      <ul className={styles.issueGroupList}>
        <li><strong>{counts.ready + counts.with_warnings}</strong> row(s) imported{counts.with_warnings > 0 ? `, ${counts.with_warnings} of them with something left empty (listed on each sale)` : ''}.</li>
        {counts.held > 0 && <li><strong>{counts.held}</strong> possible duplicate(s) imported as held, not counted or paid until approved.</li>}
        {counts.skipped > 0 && <li><strong>{counts.skipped}</strong> row(s) skipped because they miss something required. They stay in the error report.</li>}
      </ul>
      <p className={styles.note}>
        Committing {kind ? <>{kind.commitEffect}</> : 'applies the rows'}. Type <span className="mono">COMMIT</span> to confirm.
      </p>
    </ConfirmDialog>
  );
}
