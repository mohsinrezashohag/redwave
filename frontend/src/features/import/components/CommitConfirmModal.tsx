/**
 * CommitConfirmModal — the high-stakes COMMIT confirm (import:approve). Commit is ATOMIC + IDEMPOTENT
 * SERVER-side (#8); this dialog requires a TYPED confirmation, explains the per-kind apply, and is
 * double-submit-safe. On success the batch is committed + locked; re-commit is a backend no-op so the caller
 * stops offering it. The server is the real gate.
 *
 * A failed commit is explained HERE, not in a toast that disappears (2026-12-12): the reason the server gave
 * (a refused row is named `Row N: <Column>: <problem>. <fix>.`), what to do about it step by step, and, for a
 * fault the server could not explain, the reference to send to support. Nothing was imported either way.
 */
import { useEffect, useState } from 'react';
import { Banner, ConfirmDialog, useToast } from '../../../components/ui';
import { useCommit } from '../api/useImportMutations';
import { commitFailure, type CommitFailure } from '../import.logic';
import { IssueText } from './IssueText';
import styles from './import.module.css';
import type { ImportFileSummary, KindDef } from '../import.types';

function FailureBanner({ failure }: { failure: CommitFailure }) {
  if (failure.kind === 'rows') {
    const n = failure.rows.length;
    const rest = failure.remaining ?? 0;
    return (
      <Banner tone="danger" title={`Nothing was imported: ${n} row${n === 1 ? '' : 's'} can't be imported as ${n === 1 ? 'it is' : 'they are'}`}>
        <ul className={styles.failureRows}>
          {failure.rows.map((r) => (
            <li key={r.row_number}>
              <strong>Row {r.row_number}</strong>: <IssueText text={r.issue} />
            </li>
          ))}
        </ul>
        <ol className={styles.failureSteps}>
          <li>
            {n === 1 ? 'This row is' : 'These rows are'} now marked <strong>Skipped</strong> in the rows table, with the reason on {n === 1 ? 'it' : 'each'}.
          </li>
          <li>
            To import {n === 1 ? 'it' : 'them'} too, close this window and use <strong>Edit</strong> on {n === 1 ? 'the row' : 'each row'} to fix what the reason says.
          </li>
          <li>
            Or commit again now: the other <strong>{rest}</strong> row{rest === 1 ? '' : 's'} {rest === 1 ? 'is' : 'are'} imported and{' '}
            {n === 1 ? 'this one stays' : 'these stay'} skipped. Nothing was applied yet, so nothing is created twice.
          </li>
        </ol>
      </Banner>
    );
  }
  if (failure.kind === 'server') {
    return (
      <Banner tone="danger" title="Nothing was imported">
        The server could not finish the commit, so no row was applied. Try again. If it happens again, contact support
        {failure.reference ? (
          <>
            {' '}with this reference for support: <strong className="mono">{failure.reference}</strong>
          </>
        ) : null}
        .
      </Banner>
    );
  }
  return (
    <Banner tone="danger" title={failure.row ? `Nothing was imported: row ${failure.row} needs a fix` : 'Nothing was imported'}>
      <p className={styles.failureReason}>
        <IssueText text={failure.text} />
      </p>
      <ol className={styles.failureSteps}>
        {failure.row ? (
          <>
            <li>
              Close this window and find <strong>row {failure.row}</strong> in the rows table.
            </li>
            <li>
              Use <strong>Edit</strong> on that row to fix it, or <strong>Skip this row</strong> if it should not be imported.
            </li>
            <li>Commit again. Nothing was applied, so nothing will be created twice.</li>
          </>
        ) : (
          <>
            <li>Fix what the message describes, in the rows table or in the file.</li>
            <li>Commit again. Nothing was applied, so nothing will be created twice.</li>
          </>
        )}
      </ol>
    </Banner>
  );
}

export function CommitConfirmModal({ batchId, kind, counts, open, onClose }: { batchId: string; kind?: KindDef; counts: ImportFileSummary['counts']; open: boolean; onClose: () => void }) {
  const importing = counts.ready + counts.with_warnings + counts.held;
  const { toast } = useToast();
  const commit = useCommit();
  const [failure, setFailure] = useState<CommitFailure | null>(null);

  // A modal whose content outlives it starts clean on every open (§13.2).
  useEffect(() => {
    if (open) setFailure(null);
  }, [open]);

  const onConfirm = () => {
    setFailure(null);
    commit.mutate(batchId, {
      onSuccess: () => {
        toast({
          title: 'Import committed',
          description: `${importing} row${importing === 1 ? '' : 's'} imported${counts.skipped ? `, ${counts.skipped} skipped` : ''}.`,
          tone: 'success',
        });
        onClose();
      },
      onError: (err) => setFailure(commitFailure(err)),
    });
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && !commit.isPending && onClose()}
      title="Commit import"
      confirmLabel={
        failure?.kind === 'rows' && (failure.remaining ?? 0) > 0
          ? `Import the other ${failure.remaining} row${failure.remaining === 1 ? '' : 's'}`
          : failure
            ? 'Try again'
            : 'Commit import'
      }
      requireTyped="COMMIT"
      loading={commit.isPending}
      onConfirm={onConfirm}
    >
      {failure ? (
        <FailureBanner failure={failure} />
      ) : (
        <Banner tone="warning" title="This cannot be undone.">
          All the rows below are applied together. If anything fails, nothing is applied and the batch stays staged.
        </Banner>
      )}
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
