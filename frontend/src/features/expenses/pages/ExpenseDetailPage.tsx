/**
 * ExpenseDetailPage — view ONE expense item + the SERVER-computed km breakdown + status (item-first).
 * Actions are gated: Edit shows pre-approval (expenses:edit) or post-approval (Super Admin only — EXP-007);
 * Review (Approve/Reject/Send-back) shows for an approver while the item is submitted/sent_back. The server
 * is the real gate.
 */
import { ArrowLeft, Eye, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, PageHeader } from '../../../components/ui';
import { DataState } from '../../../components/data/DataState';
import { useAuth } from '../../../auth/useAuth';
import { useCan } from '../../../auth/useCan';
import { api } from '../../../api/client';
import { unwrap } from '../../../lib/query/unwrap';
import { isForbidden } from '../../../lib/api/apiError';
import { FilePreviewDialog } from '../../../components/data/FilePreviewDialog';
import type { ReceiptUrl } from '../expenses.types';
import { displayDate } from '../../../lib/format/date';
import { money } from '../../../lib/format/money';
import { AccessDenied } from '../../dashboards/components/AccessDenied';
import { useExpenseItem, useFieldConfigs } from '../api/useExpenseItems';
import { useClients } from '../api/useLookups';
import { expenseOwnerName } from '../expenseOwner';
import { categoryLabel, descriptionLabel } from '../format';
import { ExpenseStatusBadge } from '../components/ExpenseStatusBadge';
import { ExpenseValidationBadge } from '../components/ExpenseValidationBadge';
import { ReviewActions } from '../components/ReviewActions';
import { Banner } from '../../../components/ui';
import styles from '../components/expenses.module.css';

const REVIEWABLE = new Set(['submitted', 'sent_back']);

/** True when a thrown query error is a server 404 (a not-visible / missing item). */
const isNotFound = (error: unknown): boolean =>
  !!error && typeof error === 'object' && 'status' in error && (error as { status: unknown }).status === 404;

export default function ExpenseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { isSuperAdmin, roles } = useAuth();
  const canEdit = useCan('expenses:edit');
  const canApprove = useCan('expenses:approve');
  const canViewReps = useCan('hrm:view');
  const canViewClients = useCan('clients:view');

  const q = useExpenseItem(id);
  const configs = useFieldConfigs();
  const clients = useClients(canViewClients);
  const [viewingReceipt, setViewingReceipt] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const hasReceipt = !!q.data?.receipt_url;

  // `?receipt=1` (the link in the weekly expense sheet) opens the receipt once the item has loaded. The flag
  // is dropped from the address so closing the viewer doesn't reopen it.
  useEffect(() => {
    if (searchParams.get('receipt') !== '1' || !hasReceipt) return;
    setViewingReceipt(true);
    const next = new URLSearchParams(searchParams);
    next.delete('receipt');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, hasReceipt]);

  // The receipt opens in the in-app viewer; a fresh 60s signed URL is minted per view (the path itself is never
  // a viewable URL). — security.md
  const receiptUrl = async () =>
    (await unwrap<ReceiptUrl>(api.GET('/v1/expense-items/{id}/receipt-url', { params: { path: { id: id ?? '' } } }))).url;

  if (isForbidden(q.error)) return <AccessDenied message="You don’t have access to this expense item." />;

  const item = q.data;
  const clientName = (cid: string | null) => (cid ? clients.data?.find((c) => c.id === cid)?.name ?? '—' : '—');

  const editable = item ? (item.status === 'approved' ? isSuperAdmin || roles.includes('Admin') : canEdit) : false;
  const reviewable = !!item && canApprove && REVIEWABLE.has(item.status);
  const km = item?.km_log ?? null;
  // Per-type capture fields to show (label from the category schema; only non-empty values). — EXP-002a
  const cfg = item ? configs.data?.find((c) => c.category_key === item.category) : undefined;
  const capturedFields = (cfg?.fields ?? []).filter((def) => item?.field_values?.[def.key]);

  return (
    <div className={styles.page}>
      <PageHeader title="Expense item" />
      {isNotFound(q.error) ? (
        <Card>This expense item doesn’t exist or isn’t visible to you.</Card>
      ) : (
        <DataState isLoading={q.isLoading} isError={q.isError && !isNotFound(q.error)} isEmpty={false} onRetry={() => q.refetch()}>
          {item && (
            <>
              <Card title="Details">
                <div className={styles.detailHead}>
                  <ExpenseStatusBadge status={item.status} />
                  <ExpenseValidationBadge validation={item.validation} />
                  <strong className="mono">{money(item.amount, item.original_currency)}</strong>
                </div>
                <dl className={styles.dl} style={{ marginTop: 'var(--space-3)' }}>
                  <dt>Category</dt>
                  <dd>{categoryLabel(item.category, configs.data)}</dd>
                  {item.original_currency !== 'CAD' && (
                    <>
                      <dt>CAD value</dt>
                      <dd className="mono">
                        {item.amount_cad ? `${money(item.amount_cad)} (rate ${item.fx_rate})` : 'Will freeze at approval'}
                      </dd>
                    </>
                  )}
                  <dt>Date</dt>
                  <dd className="mono">{displayDate(item.expense_date)}</dd>
                  <dt>Description</dt>
                  <dd>{descriptionLabel(item, configs.data)}</dd>
                  {capturedFields.map((def) => (
                    <div key={def.key} style={{ display: 'contents' }}>
                      <dt>{def.label}</dt>
                      <dd>{def.type === 'money' ? money(item.field_values?.[def.key]) : item.field_values?.[def.key]}</dd>
                    </div>
                  ))}
                  {item.tags && item.tags.length > 0 && (
                    <>
                      <dt>Tags</dt>
                      <dd className={styles.tagList}>
                        {item.tags.map((t) => (
                          <Badge key={t} tone="info">
                            {t}
                          </Badge>
                        ))}
                      </dd>
                    </>
                  )}
                  {item.is_personal && (
                    <>
                      <dt>Personal</dt>
                      <dd>
                        <Badge tone="neutral">Do not reimburse</Badge>
                      </dd>
                    </>
                  )}
                  {canViewReps && (
                    <>
                      <dt>Rep</dt>
                      <dd>{expenseOwnerName(item)}</dd>
                    </>
                  )}
                  {canViewClients && (
                    <>
                      <dt>Client</dt>
                      <dd>{clientName(item.client_id)}</dd>
                    </>
                  )}
                  <dt>Pay period</dt>
                  <dd>{item.pay_period_id ? 'Assigned (by expense date)' : '—'}</dd>
                  {!km && (
                    <>
                      <dt>Receipt</dt>
                      <dd>
                        {item.receipt_url ? (
                          <Button leftIcon={<Eye size={16} />} variant="secondary" size="sm" onClick={() => setViewingReceipt(true)}>
                            View receipt
                          </Button>
                        ) : (
                          '—'
                        )}
                      </dd>
                    </>
                  )}
                  <dt>Submitted</dt>
                  <dd className="mono">{displayDate(item.created_at)}</dd>
                  {item.approved_at && (
                    <>
                      <dt>Approved</dt>
                      <dd className="mono">{displayDate(item.approved_at)}</dd>
                    </>
                  )}
                </dl>
              </Card>

              {/* Derived Alert/Warning validation (EXP-013) — Alerts must be fixed before this item is clean. */}
              {item.validation && item.validation.alert_count > 0 && (
                <Banner tone="danger" title={`${item.validation.alert_count} alert(s) to fix`}>
                  <ul className={styles.warnList}>
                    {item.validation.alerts.map((r) => (
                      <li key={r.code + (r.field ?? '')}>{r.message}</li>
                    ))}
                  </ul>
                </Banner>
              )}
              {item.validation && item.validation.warning_count > 0 && (
                <Banner tone="warning" title={`${item.validation.warning_count} warning(s)`}>
                  <ul className={styles.warnList}>
                    {item.validation.warnings.map((r) => (
                      <li key={r.code + (r.field ?? '')}>{r.message}</li>
                    ))}
                  </ul>
                </Banner>
              )}

              {km && (
                <Card title="Kilometre details (server-computed)">
                  <div className={styles.kmBreakdown}>
                    <span>{km.trip_type === 'round' ? 'Round' : 'Single'} trip</span>
                    <span>Total <strong className="mono">{km.total_km}</strong> km</span>
                    <span>− deduction <strong className="mono">{km.deduction_km}</strong> km</span>
                    <span>= billable <strong className="mono">{km.billable_km}</strong> km</span>
                    <span>× <strong className="mono">${km.rate_per_km}</strong>/km</span>
                    <span>= <strong className="mono">{money(km.computed_amount)}</strong></span>
                  </div>
                  <ol className={styles.stopList}>
                    {km.stops.map((s) => (
                      <li key={s.id}>{s.address}</li>
                    ))}
                  </ol>
                </Card>
              )}

              <div className={styles.actions}>
                {editable && (
                  <Button leftIcon={<Pencil size={16} />} variant="secondary" onClick={() => navigate(`/expenses/${item.id}/edit`)}>
                    Edit
                  </Button>
                )}
                {reviewable && <ReviewActions item={item} onDone={() => q.refetch()} />}
                <Button leftIcon={<ArrowLeft size={16} />} variant="tertiary" onClick={() => navigate('/expenses')}>
                  Back to expenses
                </Button>
              </div>
            </>
          )}
        </DataState>
      )}
      <FilePreviewDialog open={viewingReceipt} onOpenChange={setViewingReceipt} title="Receipt" fetchUrl={receiptUrl} />
    </div>
  );
}
