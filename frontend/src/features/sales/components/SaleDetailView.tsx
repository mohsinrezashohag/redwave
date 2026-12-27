/**
 * SaleDetailView — the deep-linkable detail pattern (route `/sales/:id`, not a drawer). Shows the
 * composite Sale ID, lifecycle status, customer + address, derived pay period (null → "Not assigned"),
 * and the line items (product type + whether it is greenfield). The permitted actions are gated by `useCan`
 * AND the §16 lifecycle status — convenience only; the server is the real gate (CLAUDE §5). — SALE-004
 */
import { gpsMapsHref } from '../saleLocation';
import { Check, ClipboardCheck, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Banner,
  Button,
  Card,
  Modal,
  StatusPill,
  useToast,
} from '../../../components/ui';
import { useCan } from '../../../auth/useCan';
import { useApiErrorToast, isNotFound } from '../../../lib/api/apiError';
import { RecordNotFound } from '../../../components/data/RecordNotFound';
import { displayDate } from '../../../lib/format/date';
import { productTypeLabel } from '../../../lib/format/productType';
import { DataState } from '../../../components/data/DataState';
import { useClients, useSaleQuery } from '../api/useSales';
import { useDeleteSale, useValidateSale } from '../api/useSaleMutations';
import { SaleTypeControl } from './SaleTypeControl';
import { CompleteMissingModal } from './CompleteMissingModal';
import { DuplicateBadge } from './DuplicateBadge';
import { duplicateReasonText, isHeldDuplicate, useCanEditSale } from '../saleGates';
import { useApproveDuplicate, useDismissImportWarnings } from '../api/useSaleEdits';
import { splitIssue } from '../../../lib/format/issueText';
import { HistoryTab } from '../../audit/components/HistoryTab';
import styles from './SaleDetailView.module.css';
import { splitCityRegion } from '../../../lib/geo/regions';
import { sameLabel } from '../../../lib/format/text';

export function SaleDetailView({ id }: { id: string }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const onError = useApiErrorToast();

  const canViewClients = useCan('clients:view');
  const canApprove = useCan('sales:approve');
  const canDelete = useCan('sales:delete');

  const query = useSaleQuery(id);
  const clients = useClients(canViewClients);
  const validate = useValidateSale();
  const remove = useDeleteSale();
  const approveDup = useApproveDuplicate();
  const dismissWarnings = useDismissImportWarnings();
  const canEditSales = useCan('sales:edit');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [completing, setCompleting] = useState(false);

  const sale = query.data;
  const { canEdit, asRequest } = useCanEditSale(sale);
  const held = !!sale && isHeldDuplicate(sale);

  const onApproveDuplicate = () =>
    sale &&
    approveDup.mutate(sale.id, {
      onSuccess: () => toast({ title: 'Duplicate approved', description: `${sale.sale_code} now counts and can be paid.`, tone: 'success' }),
      onError,
    });
  const clientName = sale && clients.data?.find((c) => c.id === sale.client_id)?.name;

  const onDismissWarnings = () =>
    sale &&
    dismissWarnings.mutate(sale.id, {
      onSuccess: () => toast({ title: 'Marked as checked', description: sale.sale_code, tone: 'success' }),
      onError,
    });

  const onValidate = () =>
    sale &&
    validate.mutate(
      { id: sale.id },
      {
        onSuccess: () => toast({ title: 'Sale validated', tone: 'success' }),
        onError,
      },
    );

  const onDelete = () =>
    sale &&
    remove.mutate(sale.id, {
      onSuccess: () => {
        toast({ title: 'Sale deleted', tone: 'success' });
        navigate('/sales');
      },
      onError,
    });

  if (isNotFound(query.error)) {
    return <RecordNotFound what="sale" backTo="/sales" backLabel="Back to sales" />;
  }

  return (
    <DataState
      isLoading={query.isLoading}
      isError={query.isError}
      isEmpty={false}
      onRetry={() => query.refetch()}
      errorMessage="This sale could not be loaded. It may not exist, or you may not have access."
    >
      {sale && (
        <div className={styles.wrap}>
          <div className={styles.titleRow}>
            <h1 className={styles.saleId}>
              <span className="mono">{sale.sale_code}</span>
            </h1>
            <StatusPill status={sale.status} />
            <DuplicateBadge sale={sale} />
          </div>

          {held && (
            <Banner tone="warning" title="Possible duplicate">
              Another live sale for this client has {duplicateReasonText(sale.duplicate_reason)}
              {sale.duplicate_of_sale_code ? (
                <>
                  {' '}(<span className="mono">{sale.duplicate_of_sale_code}</span>)
                </>
              ) : null}
              . It does not count and cannot be paid until a manager or admin approves it. If it is a real
              duplicate, delete it.
            </Banner>
          )}

          {/* What the import left empty (2026-11-30): add it on the sale, or mark it as checked. A sale still on the
              Unassigned rep is never paid, so that case is shown as an error, not a note. */}
          {(sale.import_warnings.length > 0 || sale.missing_details) && (
            <Banner
              tone={sale.missing_details?.rep ? 'danger' : 'warning'}
              title={sale.missing_details?.rep ? 'No rep yet: this sale will not be paid' : 'Missing from the import'}
            >
              <ul className={styles.warningList}>
                {sale.import_warnings.map((w, i) => {
                  const { column, message } = splitIssue(w);
                  return (
                    <li key={i}>
                      {column ? (
                        <>
                          <strong>{column}:</strong> {message}
                        </>
                      ) : (
                        w
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className={styles.warningActions}>
                {canEditSales && sale.missing_details && (
                  <Button variant="primary" size="sm" leftIcon={<ClipboardCheck size={14} />} onClick={() => setCompleting(true)}>
                    Complete missing details
                  </Button>
                )}
                {canEdit && (
                  <Button variant="secondary" size="sm" leftIcon={<Pencil size={14} />} onClick={() => navigate(`/sales/${sale.id}/edit`)}>
                    {asRequest ? 'Request edit' : 'Edit sale'}
                  </Button>
                )}
                {canEditSales && (
                  <Button variant="tertiary" size="sm" leftIcon={<Check size={14} />} loading={dismissWarnings.isPending} onClick={onDismissWarnings}>
                    Mark as checked
                  </Button>
                )}
              </div>
            </Banner>
          )}

          {canEditSales && <CompleteMissingModal sale={sale} open={completing} onClose={() => setCompleting(false)} />}

          {sale.has_pending_edit_request && (
            <Banner tone="info" title="Edit requested">
              The rep asked to change this sale. The request is waiting for a manager or admin.
            </Banner>
          )}

          {sale.editable && sale.edit_window_ends_on && (
            <p className={styles.muted}>Editable until {displayDate(sale.edit_window_ends_on)}.</p>
          )}

          {sale.status === 'paid' && (
            <Banner tone="info" title="This sale is paid">
              Its commission snapshots are locked and cannot be changed. Corrections happen through a new
              adjustment.
            </Banner>
          )}

          <div className={styles.grid}>
            <Card title="Customer">
              <dl className={styles.dl}>
                <dt>Name</dt>
                <dd>{sale.customer_name}</dd>
                <dt>Address</dt>
                <dd>
                  {sale.street}
                  <br />
                  {/* An old "Edmonton, AB" city must not print the province twice. 2026-11-18 */}
                  {splitCityRegion(sale.city, sale.province_state).city ?? sale.city}, {sale.province_state} {sale.postal_code}
                </dd>
                <dt>Phone</dt>
                <dd>
                  {sale.customer_phone ? (
                    <a href={`tel:${sale.customer_phone}`}>{sale.customer_phone}</a>
                  ) : sale.customer_phone_hidden ? (
                    <span className={styles.muted}>Hidden (admins only)</span>
                  ) : (
                    '—'
                  )}
                </dd>
                <dt>Email</dt>
                <dd>
                  {sale.customer_email ? (
                    <a href={`mailto:${sale.customer_email}`}>{sale.customer_email}</a>
                  ) : sale.customer_email_hidden ? (
                    <span className={styles.muted}>Hidden (admins only)</span>
                  ) : (
                    '—'
                  )}
                </dd>
                <dt>GPS location</dt>
                <dd>
                  {sale.gps_location ? (
                    gpsMapsHref(sale.gps_location) ? (
                      <a className="mono" href={gpsMapsHref(sale.gps_location) ?? undefined} target="_blank" rel="noreferrer">
                        {sale.gps_location}
                      </a>
                    ) : (
                      sale.gps_location
                    )
                  ) : (
                    '—'
                  )}
                </dd>
              </dl>
            </Card>

            <Card title="Sale">
              <dl className={styles.dl}>
                <dt>Client</dt>
                <dd>{canViewClients ? clientName ?? '—' : '—'}</dd>
                <dt>Sale date</dt>
                <dd className="mono">{displayDate(sale.sale_date)}</dd>
                <dt>PC ID / order number</dt>
                <dd className="mono">{sale.pc_id ?? '—'}</dd>
                <dt>MPU ID</dt>
                <dd className="mono">{sale.mpu_id ?? '—'}</dd>
                <dt>Activation date</dt>
                <dd className="mono">{displayDate(sale.activation_date)}</dd>
                <dt>Sale type</dt>
                <dd>
                  <SaleTypeControl sale={sale} />
                </dd>
                <dt>Pay period</dt>
                <dd>
                  {sale.pay_period
                    ? `#${sale.pay_period.period_number} (${displayDate(sale.pay_period.start_date)} – ${displayDate(sale.pay_period.end_date)})`
                    : 'Not assigned'}
                </dd>
              </dl>
            </Card>
          </div>

          <Card title="Products">
            {sale.sale_items.length === 0 ? (
              <p className={styles.muted}>No line items.</p>
            ) : (
              <ul className={styles.items}>
                {sale.sale_items.map((item) => (
                  <li key={item.id} className={styles.item}>
                    {/* The product NAME carries the speed ("Fibre 1gig/2.5gig"); the type key alone can't. */}
                    <span>
                      {item.product?.name ?? productTypeLabel(item.product_type)}
                      {/* Skip the type when the name already says it ("TV · TV"). 2026-11-18 */}
                      {!sameLabel(item.product?.name, productTypeLabel(item.product_type)) && (
                        <span className={styles.muted}> · {productTypeLabel(item.product_type)}</span>
                      )}
                    </span>
                    <span className={styles.muted}>
                      {item.product_type === 'internet' ? (item.counts_toward_tally ? 'Internet' : 'Greenfield') : 'Add-on'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="History">
            <HistoryTab entityType="sales" entityId={sale.id} />
          </Card>

          <div className={styles.actions}>
            {/* Validate: only an unflagged sale still Entered (the backlog from before auto-validate,
                2026-11-28). A held duplicate is cleared by Approve, which also validates it. */}
            {sale.status === 'entered' && canApprove && !held && (
              <Button leftIcon={<Check size={16} />} variant="primary" onClick={onValidate} loading={validate.isPending}>
                Validate
              </Button>
            )}
            {held && canApprove && sale.status !== 'deleted' && (
              <Button leftIcon={<Check size={16} />} variant="primary" onClick={onApproveDuplicate} loading={approveDup.isPending}>
                Approve duplicate
              </Button>
            )}
            {canEdit && !sale.has_pending_edit_request && (
              <Button leftIcon={<Pencil size={16} />} variant="secondary" onClick={() => navigate(`/sales/${sale.id}/edit`)}>
                {asRequest ? 'Request edit' : 'Edit'}
              </Button>
            )}
            {/* Delete: soft-delete, only while Entered or Validated, with sales:delete. — SALE-005 */}
            {(sale.status === 'entered' || sale.status === 'validated') && canDelete && (
              <Button leftIcon={<Trash2 size={16} />} variant="destructive" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
            {/* No "back to sales" here — navigation lives in the page header, so this row is only ever
                actions that change THIS sale. Two routes to the same list read as two different things. */}
          </div>

          <Modal
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            title="Delete this sale?"
            footer={
              <>
                <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
                <Button leftIcon={<Trash2 size={16} />} variant="destructive" onClick={onDelete} loading={remove.isPending}>
                  Delete sale
                </Button>
              </>
            }
          >
            Sale <span className="mono">{sale.sale_code}</span> will be soft-deleted (kept in the ledger,
            hidden from the active queue). This cannot be undone from here.
          </Modal>
        </div>
      )}
    </DataState>
  );
}
