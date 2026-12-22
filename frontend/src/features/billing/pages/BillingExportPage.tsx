/**
 * BillingExportPage — /billing (the Billing screen itself since 2026-11-30; /billing/export redirects here). The billing data export Redwave asked for (App Review Feedback,
 * 2026-11-13, High): "billing is done offline; the app only needs to export the billing data, client-wise",
 * over a custom start and end date instead of a billing week.
 *
 * It opens on this year so far, all clients, and reloads on every change (pick a billing week to fill in its
 * Mon–Sun, or type any dates; 2026-11-30). The SERVER prices every billable sale in the range
 * from client billing rates, exactly like a statement (#3: no commission figure anywhere), and returns one row
 * per sale. Nothing is numbered or stored. Export writes those same rows to CSV / Excel / PDF. A product with
 * no billing rate is listed in a banner and in the file's "Missing rate" column, never silently zero.
 * The UI computes no money (#1). `billing:export`; the server is the gate (§5). Tokens only.
 */
import { useMemo, useState } from 'react';
import { billLabel } from '../billing.logic';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { Banner, Button, Card, DatePicker, FormField, PageHeader, Select, TableEmpty, TableError, TableSkeleton } from '../../../components/ui';
import { ExportMenu } from '../../../components/data/ExportMenu';
import { useCan } from '../../../auth/useCan';
import { isForbidden } from '../../../lib/api/apiError';
import { money } from '../../../lib/format/money';
import { displayDate, todayIso } from '../../../lib/format/date';
import { exportFilename } from '../../../lib/export/exportFilename';
import type { ExportColumn } from '../../../lib/export/exportRows';
import { AccessDenied } from '../../dashboards/components/AccessDenied';
import { useClients } from '../../clients/api/useClients';
import { useBillingPeriods, useBillingRange } from '../api/useBilling';
import { BillingRangeTable } from '../components/BillingRangeTable';
import { summariseUnpriced } from '../billingRange.logic';
import type { BillingRangeClient, BillingRangeExport, BillingRangeLine } from '../billing.types';
import styles from '../components/billing.module.css';

const ALL = '__all__';

/** One exported row: a sale line with its client. */
type ExportRow = BillingRangeLine & { client: BillingRangeClient };

const yesNo = (on: boolean) => (on ? 'Yes' : 'No');

const EXPORT_COLUMNS: ExportColumn<ExportRow>[] = [
  { header: 'Client', value: (r) => r.client.client_name },
  { header: 'Client code', value: (r) => r.client.client_code },
  { header: 'Currency', value: (r) => r.client.currency, pdf: false },
  { header: 'Sale date', value: (r) => r.sale_date },
  { header: 'Agent ID', value: (r) => r.rep_external_code ?? r.rep_code ?? '' },
  { header: 'Agent name', value: (r) => r.rep_name ?? '' },
  { header: 'Customer first name', value: (r) => r.customer_first_name ?? '', pdf: false },
  { header: 'Customer last name', value: (r) => r.customer_last_name ?? '', pdf: false },
  { header: 'Customer', value: (r) => r.customer_name },
  { header: 'Address', value: (r) => r.address ?? '' },
  { header: 'Product', value: (r) => r.product_name ?? '' },
  { header: 'Products sold', value: (r) => r.products_summary, pdf: false },
  { header: 'Internet', value: (r) => yesNo(r.has_internet), pdf: false },
  { header: 'TV', value: (r) => yesNo(r.has_tv), pdf: false },
  { header: 'Home phone', value: (r) => yesNo(r.has_home_phone), pdf: false },
  { header: 'Internet rate', value: (r) => r.internet_rate, money: true },
  { header: 'TV rate', value: (r) => r.tv_rate, money: true },
  { header: 'Home phone rate', value: (r) => r.hp_rate, money: true },
  { header: 'Bundle', value: (r) => r.bundle_bonus, money: true },
  { header: 'Spiff', value: (r) => r.spiff, money: true },
  { header: 'Other', value: (r) => r.other_total, money: true },
  { header: 'Total', value: (r) => r.line_total, money: true },
  { header: 'Missing rate', value: (r) => r.missing_rates.join(', ') },
];

const CUSTOM = '__custom__';

/** The page opens on everything billed this year so far (2026-11-30: "show all of the data upfront"). */
function firstOfYear(iso: string): string {
  return `${iso.slice(0, 4)}-01-01`;
}

export default function BillingExportPage() {
  const canExport = useCan('billing:export');
  const canViewStatements = useCan('billing:view');
  const navigate = useNavigate();
  const today = todayIso();
  const [from, setFrom] = useState(firstOfYear(today));
  const [to, setTo] = useState(today);
  const [weekId, setWeekId] = useState<string>(CUSTOM);
  const [clientId, setClientId] = useState<string>(ALL);

  const clientsQ = useClients('active', canExport);
  const periodsQ = useBillingPeriods(canExport);

  const rangeProblem = !from || !to ? 'Choose a start and an end date.' : from > to ? 'The start date must be on or before the end date.' : null;
  // The data loads by itself and follows every filter change: no Show button to press.
  const run = useBillingRange(
    canExport && !rangeProblem ? { date_from: from, date_to: to, ...(clientId !== ALL ? { client_id: clientId } : {}) } : null,
  );
  const result: BillingRangeExport | undefined = run.data;

  // Billing weeks, newest first, up to the current one (a week picks its Mon–Sun as the range).
  const weeks = useMemo(
    () => (periodsQ.data ?? []).filter((p) => p.start_date.slice(0, 10) <= today).sort((a, b) => b.start_date.localeCompare(a.start_date)),
    [periodsQ.data, today],
  );
  const onWeek = (id: string) => {
    setWeekId(id);
    const week = weeks.find((p) => p.id === id);
    if (week) {
      setFrom(week.start_date.slice(0, 10));
      setTo(week.end_date.slice(0, 10));
    }
  };
  // Typing dates by hand means a custom range again.
  const onFrom = (v: string) => {
    setFrom(v);
    setWeekId(CUSTOM);
  };
  const onTo = (v: string) => {
    setTo(v);
    setWeekId(CUSTOM);
  };

  const rows = useMemo<ExportRow[]>(
    () => (result ? result.clients.flatMap((c) => c.lines.map((l) => ({ ...l, client: c }))) : []),
    [result],
  );
  const unpricedCount = result ? result.clients.reduce((n, c) => n + c.unpriced.length, 0) : 0;
  const unpriced = useMemo(() => (result ? summariseUnpriced(result.clients) : []), [result]);
  const [showUnpriced, setShowUnpriced] = useState(false);

  // Someone who may view statements but not export billing data lands on the statements list instead.
  if (!canExport && canViewStatements) return <Navigate to="/billing/statements" replace />;
  if (!canExport || isForbidden(run.error)) {
    return <AccessDenied message="Exporting billing data requires the billing export permission." />;
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Billing"
        subtitle="Billable sales whose sale date falls in the range (both dates included), client by client, priced from each client's billing rates. Export them to prepare billing offline. Nothing is issued or saved here."
        actions={
          <>
            {canViewStatements && (
              <Button variant="secondary" leftIcon={<FileText size={16} />} onClick={() => navigate('/billing/statements')}>
                Statements
              </Button>
            )}
            {result && rows.length > 0 && (
              <ExportMenu<ExportRow>
                filename={exportFilename({ source: 'billing', period: { from: result.date_from, to: result.date_to }, generatedOn: today })}
                title={`Billing ${displayDate(result.date_from)} to ${displayDate(result.date_to)}`}
                columns={EXPORT_COLUMNS}
                getRows={() => rows}
              />
            )}
          </>
        }
      />

      <Card>
        <div className={styles.controls}>
          <div className={styles.control}>
            <FormField label="Billing week">
              <Select
                options={[{ value: CUSTOM, label: 'Custom dates' }, ...weeks.map((p) => ({ value: p.id, label: billLabel(p) }))]}
                value={weekId}
                onValueChange={onWeek}
                aria-label="Billing week"
              />
            </FormField>
          </div>
          <FormField label="From">
            <DatePicker value={from} onChange={onFrom} max={to || undefined} invalid={!!rangeProblem && !!from} aria-label="From" />
          </FormField>
          <FormField label="To">
            <DatePicker value={to} onChange={onTo} min={from || undefined} invalid={!!rangeProblem && !!to} aria-label="To" />
          </FormField>
          <div className={styles.control}>
            <FormField label="Client">
              <Select
                options={[{ value: ALL, label: 'All clients' }, ...(clientsQ.data ?? []).map((c) => ({ value: c.id, label: `${c.name} (${c.client_code})` }))]}
                value={clientId}
                onValueChange={setClientId}
                aria-label="Client"
              />
            </FormField>
          </div>
        </div>
        {rangeProblem && <p className={styles.note}>{rangeProblem}</p>}
      </Card>

      {run.isLoading && <TableSkeleton rows={6} />}
      {run.isError && !isForbidden(run.error) && (
        <TableError message="The billing data could not be loaded." onRetry={() => void run.refetch()} />
      )}

      {/* Collapsed by default (2026-11-30): one line per client + product, not one per sale. */}
      {result && unpricedCount > 0 && (
        <Banner
          tone="danger"
          title={`${unpriced.length} ${unpriced.length === 1 ? 'product has' : 'products have'} no billing rate (${unpricedCount} ${unpricedCount === 1 ? 'sale' : 'sales'})`}
        >
          They show as $0.00 here and are named in the export's Missing rate column. Add the rate under{' '}
          <Link to="/admin/clients">Clients &amp; Products</Link>; this list updates when you come back.
          <div className={styles.unpricedToggle}>
            <Button variant="tertiary" size="sm" aria-expanded={showUnpriced} onClick={() => setShowUnpriced((v) => !v)}>
              {showUnpriced ? 'Hide details' : 'Show details'}
            </Button>
          </div>
          {showUnpriced && (
            <ul className={styles.unpricedList}>
              {unpriced.map((u) => (
                <li key={`${u.client_code}-${u.product_name}`}>
                  {u.client_code}: <strong>{u.product_name}</strong>, {u.sales} {u.sales === 1 ? 'sale' : 'sales'} (
                  {u.first_date === u.last_date ? displayDate(u.first_date) : `${displayDate(u.first_date)} to ${displayDate(u.last_date)}`})
                </li>
              ))}
            </ul>
          )}
        </Banner>
      )}

      {result && result.clients.length === 0 && (
        <TableEmpty message={`No billable sales from ${displayDate(result.date_from)} to ${displayDate(result.date_to)}.`} />
      )}

      {result &&
        result.clients.map((c) => (
          <Card
            key={c.client_id}
            title={`${c.client_name} (${c.client_code})`}
            actions={
              <span className={styles.cardSummary}>
                {c.line_count} {c.line_count === 1 ? 'sale' : 'sales'} · Total{' '}
                <strong className="mono">{money(c.total_amount, c.currency)}</strong>
              </span>
            }
          >
            {c.lines.length > 0 ? (
              <BillingRangeTable lines={c.lines} currency={c.currency} />
            ) : (
              <TableEmpty message="No billable sales for this client in the range." />
            )}
          </Card>
        ))}
    </div>
  );
}
