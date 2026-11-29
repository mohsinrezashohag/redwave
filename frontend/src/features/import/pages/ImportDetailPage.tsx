/**
 * ImportDetailPage — /import/:id. Review the staged rows, RECONCILE the outstanding ones, and COMMIT. The UI
 * does NO matching/commit logic: reconcile + commit are backend calls. The reconcile-before-commit GATE is
 * mirrored to DISABLE the Commit button while outstanding rows remain (+ a banner) — the server 422 is the
 * real gate (incl. the reconcile check, which the UI never computes). Commit is atomic +
 * idempotent server-side (#8); after it the batch is locked and re-commit isn't offered. `import:view`;
 * edit/approve gate the actions. 403 → AccessDenied.
 */
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Lock } from 'lucide-react';
import { Banner, Button, Card, PageHeader, SegmentedControl, StatCard, TableError, TableSkeleton, useToast } from '../../../components/ui';
import { useCan } from '../../../auth/useCan';
import { isForbidden, useApiErrorToast, isNotFound } from '../../../lib/api/apiError';
import { RecordNotFound } from '../../../components/data/RecordNotFound';
import { displayDate } from '../../../lib/format/date';
import { money } from '../../../lib/format/money';
import { AccessDenied } from '../../dashboards/components/AccessDenied';
import { useImportBatch } from '../api/useImports';
import { downloadErrorReport, useReconcile } from '../api/useImportMutations';
import { ImportStatusBadge } from '../components/ImportStatusBadge';
import { StepIndicator, type StepState } from '../components/StepIndicator';
import { ImportRowsTable } from '../components/ImportRowsTable';
import { MappingEditor } from '../components/MappingEditor';
import { MatchSaleModal } from '../components/MatchSaleModal';
import { RowFixModal } from '../components/RowFixModal';
import { CommitConfirmModal } from '../components/CommitConfirmModal';
import { IssueGroupsBanner } from '../components/IssueGroupsBanner';
import { FileSummaryBanner } from '../components/FileSummaryBanner';
import { countsOf, outstandingCount, type RowBucket } from '../import.logic';
import { issueGroupsOf, kindOf } from '../import.types';
import styles from '../components/import.module.css';
import type { ImportRow } from '../import.types';

export default function ImportDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const onError = useApiErrorToast();
  const canView = useCan('import:view');
  const canEdit = useCan('import:edit');
  const canApprove = useCan('import:approve');

  const q = useImportBatch(id, canView);
  const reconcile = useReconcile();
  const [matchRow, setMatchRow] = useState<ImportRow | null>(null);
  const [editRow, setEditRow] = useState<ImportRow | null>(null);
  const [commitOpen, setCommitOpen] = useState(false);
  const [rowFilter, setRowFilter] = useState<RowBucket | 'all'>('all');

  if (!canView || isForbidden(q.error)) {
    return <AccessDenied message="Viewing imports requires the import view permission." />;
  }
  if (isNotFound(q.error)) {
    return <RecordNotFound what="import" backTo="/import" backLabel="Back to imports" />;
  }
  if (q.isLoading) {
    return (
      <div className={styles.page}>
        <PageHeader title="Import" />
        <TableSkeleton rows={6} columns={5} />
      </div>
    );
  }
  const batch = q.data;
  if (q.isError || !batch) {
    return (
      <div className={styles.page}>
        <PageHeader title="Import" />
        <TableError message="Couldn’t load this import batch." onRetry={() => q.refetch()} />
      </div>
    );
  }

  const kind = kindOf(batch);
  const counts = countsOf(batch);
  const outstanding = outstandingCount(batch);
  // Partial commit (2026-11-30): everything usable is imported; only a batch with nothing usable is blocked.
  const sc = batch.summary.counts;
  const importable = sc.ready + sc.with_warnings + sc.held;
  const issueGroups = issueGroupsOf(batch.error_summary);
  const staged = batch.status === 'staged';
  const committed = batch.status === 'committed';

  const steps: { label: string; state: StepState }[] = [
    { label: 'Stage', state: 'done' },
    { label: 'Reconcile', state: committed ? 'done' : 'current' },
    { label: 'Commit', state: committed ? 'done' : 'upcoming' },
  ];

  const onIgnore = (row: ImportRow) =>
    reconcile.mutate(
      { id: batch.id, body: { resolutions: [{ row_id: row.id, action: 'ignore' }] } },
      { onSuccess: () => toast({ title: 'Row ignored', tone: 'success' }), onError },
    );

  // Live sales (2026-11-16): a possible duplicate is ACCEPTED, not blocked. It commits as a held sale that
  // still needs duplicate approval before validation. Approver only (import:approve); the server re-checks.
  const onAcceptDuplicate = (row: ImportRow) =>
    reconcile.mutate(
      { id: batch.id, body: { resolutions: [{ row_id: row.id, action: 'accept_duplicate' }] } },
      {
        onSuccess: () =>
          toast({
            title: 'Duplicate accepted',
            description: 'The sale will be held until its duplicate is approved.',
            tone: 'success',
          }),
        onError,
      },
    );

  return (
    <div className={styles.page}>
      <PageHeader
        title={
          <span className={styles.detailHead}>
            {kind?.label ?? `${batch.source_type} · ${batch.import_type}`}
            <ImportStatusBadge status={batch.status} />
          </span>
        }
        subtitle={`Batch ${batch.id.slice(0, 8)} · created ${displayDate(batch.created_at)}`}
        actions={
          <>
            <Button variant="tertiary" leftIcon={<ArrowLeft size={16} />} onClick={() => navigate('/import')}>Imports</Button>
            {staged && canApprove && (
              <Button variant="primary" leftIcon={<Lock size={16} />} disabled={importable === 0} onClick={() => setCommitOpen(true)}>
                {importable > 0 ? `Commit ${importable} row${importable === 1 ? '' : 's'}` : 'Commit'}
              </Button>
            )}
          </>
        }
      />

      <StepIndicator steps={steps} />

      {committed && (
        <Banner tone="success" title="Committed and locked">
          Imported{batch.committed_at ? ` on ${displayDate(batch.committed_at)}` : ''}. This batch is read-only; re-committing does nothing.
        </Banner>
      )}

      {/* What's missing in this file, at the top (2026-11-30): counts, missing columns, what to set up. */}
      <FileSummaryBanner summary={batch.summary} committed={committed} />

      {/* The rows that will be skipped, grouped one entry per distinct reason. Not a blocker any more. */}
      {!committed && outstanding > 0 && issueGroups.length > 0 && <IssueGroupsBanner groups={issueGroups} blocking={false} />}

      {kind?.needsReconcileTotal && (
        <p className={styles.note}>
          Reconcile total: <span className="mono">{money(batch.reconcile_total)}</span>. At commit, the server checks this matches the total of the matched rows.
        </p>
      )}

      <div className={styles.summary}>
        <StatCard label="Ready" value={String(sc.ready)} />
        <StatCard label="With missing data" value={String(sc.with_warnings)} />
        <StatCard label="Held (possible duplicates)" value={String(sc.held)} />
        <StatCard label="Skipped" value={String(sc.skipped)} />
      </div>

      {staged && canEdit && <MappingEditor batch={batch} kind={kind} />}

      {(sc.skipped > 0 || sc.with_warnings > 0 || outstanding > 0) && (
        <div>
          <Button
            variant="tertiary"
            size="sm"
            leftIcon={<Download size={14} />}
            onClick={() => downloadErrorReport(batch.id).catch(onError)}
          >
            Download error report (CSV)
          </Button>
        </div>
      )}

      <Card
        title="Rows"
        flush
        actions={
          <SegmentedControl
            ariaLabel="Show rows"
            size="sm"
            value={rowFilter}
            onChange={setRowFilter}
            options={[
              { value: 'all', label: `All (${counts.total})` },
              { value: 'warnings', label: `Missing data (${sc.with_warnings})` },
              { value: 'held', label: `Held (${sc.held})` },
              { value: 'skipped', label: `Skipped (${sc.skipped})` },
            ]}
          />
        }
      >
        <ImportRowsTable batch={batch} kind={kind} canEdit={canEdit} onMatch={setMatchRow} onEdit={setEditRow} onIgnore={onIgnore} onAcceptDuplicate={canApprove ? onAcceptDuplicate : undefined} canApprove={canApprove} filter={rowFilter} />
      </Card>

      <MatchSaleModal batchId={batch.id} row={matchRow} clientId={batch.client_id} onClose={() => setMatchRow(null)} />
      <RowFixModal batchId={batch.id} kind={kind} row={editRow} committed={committed} onClose={() => setEditRow(null)} />
      <CommitConfirmModal batchId={batch.id} kind={kind} counts={sc} open={commitOpen} onClose={() => setCommitOpen(false)} />
    </div>
  );
}
