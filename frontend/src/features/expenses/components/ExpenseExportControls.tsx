/**
 * ExpenseExportControls — flexible grouping + file export (FE-6). A grouping Select (None/Daily/Weekly/
 * Monthly; the from/to filter supplies a custom range) drives both the on-screen GroupedSummary (in the
 * page) and what the Batch-1 ExportMenu writes: per-ITEM rows when ungrouped, or grouped buckets (period ·
 * count · total) when a mode is chosen. Both PDF + Excel + CSV. Rows respect the active filters (fetched
 * across all pages). Money stays an exact-decimal string (#1). Tokens only.
 */
import { useState } from 'react';
import { FileSpreadsheet, Receipt } from 'lucide-react';
import { Select, useToast, type MenuEntry } from '../../../components/ui';
import { downloadFile } from '../../../lib/api/downloadFile';
import { useApiErrorToast } from '../../../lib/api/apiError';
import { ExportMenu } from '../../../components/data/ExportMenu';
import { useCan } from '../../../auth/useCan';
import { displayDate, todayIso } from '../../../lib/format/date';
import { money } from '../../../lib/format/money';
import type { ExportColumn } from '../../../lib/export/exportRows';
import { exportFilename } from '../../../lib/export/exportFilename';
import { fetchAllExpenseItems } from '../api/useExpenseItems';
import { useClients } from '../api/useLookups';
import { expenseOwnerName } from '../expenseOwner';
import { categoryLabel, groupItems, type ExpenseGroup, type GroupMode } from '../format';
import type { ExpenseFilters, ExpenseItem, FieldConfig } from '../expenses.types';
import styles from './expenses.module.css';

const GROUP_OPTIONS = [
  { value: 'none', label: 'No grouping' },
  { value: 'category', label: 'Group: category' },
  { value: 'daily', label: 'Group: daily' },
  { value: 'weekly', label: 'Group: weekly' },
  { value: 'monthly', label: 'Group: monthly' },
];

export interface ExpenseExportControlsProps {
  filters: ExpenseFilters;
  groupMode: GroupMode;
  onGroupChange: (mode: GroupMode) => void;
  configs?: FieldConfig[];
}

export function ExpenseExportControls({ filters, groupMode, onGroupChange, configs }: ExpenseExportControlsProps) {
  const canViewReps = useCan('hrm:view');
  const canViewClients = useCan('clients:view');
  const canExport = useCan('expenses:export');
  const clients = useClients(canViewClients);
  const { toast } = useToast();
  const onError = useApiErrorToast('The download failed. Please try again.');
  const [serverBusy, setServerBusy] = useState(false);

  const clientName = (id: string | null) => (id ? clients.data?.find((c) => c.id === id)?.name ?? '' : '');

  const itemColumns: ExportColumn<ExpenseItem>[] = [
    { header: 'Date', value: (it) => displayDate(it.expense_date) },
    { header: 'Category', value: (it) => categoryLabel(it.category, configs) },
    ...(canViewReps ? [{ header: 'Rep', value: (it: ExpenseItem) => expenseOwnerName(it, '') }] : []),
    ...(canViewClients ? [{ header: 'Client', value: (it: ExpenseItem) => clientName(it.client_id) }] : []),
    { header: 'Description', value: (it) => it.description },
    { header: 'Tags', value: (it) => (it.tags ?? []).join('; ') },
    { header: 'Status', value: (it) => it.status },
    { header: 'Personal', value: (it) => (it.is_personal ? 'Yes' : 'No') },
    { header: 'Amount', value: (it) => money(it.amount) },
  ];

  // The bucket column is the grouping dimension itself — "Category" reads wrong under "Period".
  const groupColumns: ExportColumn<ExpenseGroup>[] = [
    { header: groupMode === 'category' ? 'Category' : 'Period', value: (g) => g.label },
    { header: 'Items', value: (g) => String(g.count) },
    { header: 'Total', value: (g) => money(g.total) },
  ];

  // One naming rule for both shapes: the grouped export is the same data, bucketed.
  const period = { from: filters.from, to: filters.to };
  const generatedOn = todayIso();

  // Server-built files (the weekly mileage sheet + one receipts PDF). Same filters, scoped on the server; the
  // workbook's Receipts column uses the PDF's R-numbers. — 2026-12-26
  const serverDownload = async (kind: 'workbook' | 'receipts') => {
    if (serverBusy) return;
    setServerBusy(true);
    if (kind === 'receipts') toast({ title: 'Collecting receipts…', description: 'A long date range can take a minute.', tone: 'info' });
    try {
      const source = kind === 'workbook' ? 'expenses-weekly' : 'expense-receipts';
      await downloadFile(`/v1/expense-exports/${kind}`, {
        method: 'POST',
        body: filters,
        filename: `${exportFilename({ source, period, generatedOn })}.${kind === 'workbook' ? 'xlsx' : 'pdf'}`,
      });
      toast({ title: kind === 'workbook' ? 'Weekly sheet downloaded' : 'Receipts downloaded', tone: 'success' });
    } catch (err) {
      onError(err);
    } finally {
      setServerBusy(false);
    }
  };
  const serverItems: MenuEntry[] = canExport
    ? [
        { label: 'Weekly mileage sheet (Excel)', icon: <FileSpreadsheet size={16} />, onSelect: () => void serverDownload('workbook') },
        { label: 'Receipts (PDF)', icon: <Receipt size={16} />, onSelect: () => void serverDownload('receipts') },
      ]
    : [];

  return (
    <div className={styles.exportControls}>
      <Select aria-label="Grouping" options={GROUP_OPTIONS} value={groupMode} onValueChange={(v) => onGroupChange(v as GroupMode)} />
      {groupMode === 'none' ? (
        <ExportMenu<ExpenseItem>
          filename={exportFilename({ source: 'expenses', period, generatedOn })}
          title="Expenses"
          columns={itemColumns}
          getRows={() => fetchAllExpenseItems(filters)}
          extraItems={serverItems}
          extraBusy={serverBusy}
        />
      ) : (
        <ExportMenu<ExpenseGroup>
          filename={exportFilename({ source: `expenses-${groupMode}`, period, generatedOn })}
          title={`Expenses (${groupMode})`}
          columns={groupColumns}
          getRows={async () => groupItems(await fetchAllExpenseItems(filters), groupMode, configs)}
          extraItems={serverItems}
          extraBusy={serverBusy}
        />
      )}
    </div>
  );
}
