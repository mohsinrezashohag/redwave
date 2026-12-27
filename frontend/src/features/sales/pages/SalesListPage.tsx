/**
 * SalesListPage — the sales list + validation queue. Filter state (incl. free-text search) lives in the
 * URL search params (so a preset like `/sales?status=entered` is a shareable "Validation" link). Export
 * (CSV/Excel/PDF/Print) respects the active filters and is RECORDED server-side first (sales export log,
 * 2026-11-11: who/when/which sales; "only sales not exported before"); it needs sales:export. The "Enter sale" action is
 * gated by `sales:create` for convenience — the server still authorizes (CLAUDE §5). — SALE-001/007
 */
import { Plus } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, PageHeader, saleStatusLabel } from '../../../components/ui';
import { ImportWarningsBanner } from '../components/ImportWarningsBanner';
import { Can } from '../../../auth/Can';
import { useCan } from '../../../auth/useCan';
import { ExportMenu } from '../../../components/data/ExportMenu';
import { applySaleExportLayout, type KeyedColumn } from '../saleExportLayout';
import { exportFilename } from '../../../lib/export/exportFilename';
import { displayDate, todayIso } from '../../../lib/format/date';
import { useProductTypes } from '../../productTypes/api/useProductTypes';
import { fullAddress, saleExportRowAccessor } from '../saleExport';
import { SalesFilterBar } from '../components/SalesFilterBar';
import { SalesTable } from '../components/SalesTable';
import { useClients } from '../api/useSales';
import { useRecordSaleExport } from '../api/useSaleExports';
import { ExportHistory, ExportStatusLine } from '../components/SalesExportPanel';
import type { ExportFormat } from '../../../lib/export/exportRows';
import type { Sale, SaleStatus, SalesFilters } from '../sales.types';
import { saleTypeLabel } from '../saleType';

const FILTER_KEYS = ['status', 'rep_id', 'client_id', 'date_from', 'date_to', 'search', 'has_import_warnings'] as const;

export default function SalesListPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const canViewClients = useCan('clients:view');
  const clients = useClients(canViewClients);
  const productTypes = useProductTypes('all');

  // Sales export log (2026-11-11): every export is recorded server-side BEFORE the file is built.
  const canExport = useCan('sales:export');
  const [onlyNew, setOnlyNew] = useState(false);
  const recordExport = useRecordSaleExport();
  // Gated on sales:export, the permission the log endpoint checks — every export is now recorded.

  const filters = useMemo<SalesFilters>(() => {
    const status = searchParams.get('status') ?? undefined;
    return {
      status: status as SaleStatus | undefined,
      rep_id: searchParams.get('rep_id') ?? undefined,
      client_id: searchParams.get('client_id') ?? undefined,
      date_from: searchParams.get('date_from') ?? undefined,
      date_to: searchParams.get('date_to') ?? undefined,
      search: searchParams.get('search') ?? undefined,
      has_import_warnings: searchParams.get('has_import_warnings') === 'true' ? 'true' : undefined,
    };
  }, [searchParams]);

  const onChange = useCallback(
    (patch: Partial<SalesFilters>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const key of FILTER_KEYS) {
            if (key in patch) {
              const value = patch[key];
              if (value) next.set(key, value);
              else next.delete(key);
            }
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const clientName = (id: string) => clients.data?.find((c) => c.id === id)?.name ?? id;
  const clientCode = (id: string) => clients.data?.find((c) => c.id === id)?.client_code ?? '';

  // The export uses the CLIENT BILL's column shape — a flag and an amount per component — so a sales
  // export can be read beside a statement. The amounts are the REP's rates: frozen once paid, else the rate
  // in force (Rate basis says which); no client billing rate is read here (#3). Money columns are plain
  // numbers in CSV/Excel so Redwave can do the tier / split maths there (2026-11-15). Address and other
  // detail columns are left off the PDF, which has no room for them.
  const behaviourByType = new Map((productTypes.data ?? []).map((t) => [t.key, t.behaviour]));
  const row = saleExportRowAccessor(behaviourByType); // projects each sale once, not once per column
  // TRUE/FALSE, not Yes/No (team request 2026-12-25): Excel filters it as a real true/false cell.
  const yesNo = (on: boolean) => (on ? 'TRUE' : 'FALSE');
  // Each column carries the Sales export registry key it stands for, so the layout in use can reorder,
  // rename or drop it (applySaleExportLayout). Keep the keys in step with export-fields.registry.ts.
  const exportColumns: KeyedColumn<Sale>[] = [
    { key: 'sale_code', header: 'Sale ID', value: (s) => s.sale_code },
    { key: 'sale_date', header: 'Sale date', value: (s) => displayDate(s.sale_date) },
    { key: 'pc_id', header: 'PC ID', value: (s) => s.pc_id ?? '' },
    // The partner-facing Agent ID first, falling back to our internal code — the SAME pairing the client
    // statement freezes, so a sales export lines up against a bill agent-for-agent.
    { key: 'rep_external_code', header: 'Agent ID', value: (s) => s.rep_external_code ?? s.rep_code ?? '' },
    { key: 'rep_name', header: 'Agent Name', value: (s) => s.rep_name ?? '' },
    { key: 'customer_name', header: 'Customer', value: (s) => s.customer_name },
    // The client code (VF / RF / CTI) everywhere; the full name only fits in CSV/Excel. "Channel" used to
    // print the same code under a second name, which read as a different field. 2026-11-16
    { key: 'client_code', header: 'Client', value: (s) => clientCode(s.client_id) },
    { key: 'client_name', header: 'Client name', value: (s) => clientName(s.client_id), pdf: false },
    { key: 'product_name', header: 'Product', value: (s) => row(s).product_name },
    { key: 'has_internet', header: 'Internet', value: (s) => yesNo(row(s).has_internet), boolean: true },
    { key: 'has_tv', header: 'TV', value: (s) => yesNo(row(s).has_tv), boolean: true },
    { key: 'has_home_phone', header: 'Home Phone', value: (s) => yesNo(row(s).has_home_phone), boolean: true },
    { key: 'internet_rate', header: 'Internet rate', value: (s) => row(s).internet_rate, money: true },
    { key: 'tv_rate', header: 'TV rate', value: (s) => row(s).tv_rate, money: true },
    { key: 'hp_rate', header: 'HP rate', value: (s) => row(s).hp_rate, money: true },
    { key: 'other_total', header: 'Other', value: (s) => row(s).other_total, money: true },
    { key: 'total', header: 'Total', value: (s) => row(s).total, money: true },
    { key: 'incentive', header: 'Incentive', value: (s) => row(s).incentive, money: true, pdf: false },
    { key: 'rate_basis', header: 'Rate basis', value: (s) => row(s).rate_basis },
    { key: 'sale_type', header: 'Sale type', value: (s) => saleTypeLabel(s.sale_type) },
    { key: 'is_greenfield', header: 'Greenfield', value: (s) => yesNo(s.is_greenfield), boolean: true },
    { key: 'status', header: 'Status', value: (s) => saleStatusLabel(s.status) },
    {
      key: 'pay_period', header: 'Pay period',
      value: (s) =>
        s.pay_period ? `#${s.pay_period.period_number} (${displayDate(s.pay_period.start_date)} to ${displayDate(s.pay_period.end_date)})` : '',
      pdf: false,
    },
    { key: 'validated_on', header: 'Validated on', value: (s) => (s.validated_at ? displayDate(s.validated_at) : ''), pdf: false },
    { key: 'mpu_id', header: 'MPU ID', value: (s) => s.mpu_id ?? '', pdf: false },
    // One cell by default (2026-12-28); the parts below are there for a layout that wants them split.
    { key: 'address', header: 'Address', value: (s) => fullAddress(s), pdf: false },
    { key: 'street', header: 'Street', value: (s) => s.street, pdf: false },
    { key: 'city', header: 'City', value: (s) => s.city, pdf: false },
    { key: 'province', header: 'Province', value: (s) => s.province_state, pdf: false },
    { key: 'postal_code', header: 'Postal code', value: (s) => s.postal_code, pdf: false },
    { key: 'customer_phone', header: 'Phone', value: (s) => s.customer_phone ?? '', pdf: false },
    { key: 'customer_email', header: 'Email', value: (s) => s.customer_email ?? '', pdf: false },
    { key: 'gps', header: 'GPS location', value: (s) => s.gps_location ?? '', pdf: false },
  ];

  const exportFile = exportFilename({
    source: 'sales',
    period: { from: filters.date_from, to: filters.date_to },
    generatedOn: todayIso(),
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="Sales"
        subtitle="Sales count as soon as they're entered. Possible duplicates wait for review."
        actions={
          <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
            {canExport && (
            <ExportMenu
              filename={exportFile}
              title="Sales"
              columns={exportColumns}
              getRows={async (format: ExportFormat) => {
                const result = await recordExport.mutateAsync({ format, filters, onlyNew, filename: exportFile });
                // The Sales export layout in use comes back with the rows (Administration → Export layouts).
                return { rows: result.rows, columns: applySaleExportLayout(exportColumns, result.columns, result.layout_in_use) };
              }}
            />
            )}
            <Can permission="sales:create">
              <Button leftIcon={<Plus size={16} />} variant="primary" onClick={() => navigate('/sales/new')}>
                Enter sale
              </Button>
            </Can>
          </div>
        }
      />
      {canExport && <ExportStatusLine filters={filters} onlyNew={onlyNew} onOnlyNewChange={setOnlyNew} />}
      <ImportWarningsBanner
        active={filters.has_import_warnings === 'true'}
        onShow={() => onChange({ has_import_warnings: 'true' })}
        onClear={() => onChange({ has_import_warnings: undefined })}
      />
      <SalesFilterBar filters={filters} onChange={onChange} />
      <SalesTable filters={filters} />
      {canExport && <ExportHistory />}
    </div>
  );
}
