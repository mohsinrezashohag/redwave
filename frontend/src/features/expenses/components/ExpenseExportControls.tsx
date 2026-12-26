/**
 * ExpenseExportControls — grouping + file export (FE-6). A grouping Select (None/Category/Daily/Weekly/
 * Monthly; the from/to filter supplies a custom range) drives the on-screen GroupedSummary (in the page).
 *
 * Export, ungrouped (2026-12-27): CSV / Excel / PDF are THE EXPENSE SHEET, built by the server
 * (`POST /v1/expense-exports/workbook` with `format`): trips, expenses and the week summary, each receipt a
 * link into the app. Plus the Receipts PDF and Print. A caller without `expenses:export` keeps the browser-built
 * item list. Grouped: the grouped buckets (period · count · total), built in the browser.
 * Rows respect the active filters. Money stays an exact-decimal string (#1). Tokens only.
 */
import { useState } from 'react';
import { FileSpreadsheet, FileText, Printer, Receipt } from 'lucide-react';
import { Select, SplitButton, useToast, type MenuEntry } from '../../../components/ui';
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

  // Server-built files: the expense sheet (Excel / CSV / PDF) and one receipts PDF. Same filters, scoped on
  // the server. The file is named by the app convention: the chosen dates, else just "expense-sheet".
  type ServerFile = 'xlsx' | 'csv' | 'pdf' | 'receipts';
  const serverDownload = async (kind: ServerFile) => {
    if (serverBusy) return;
    setServerBusy(true);
    if (kind === 'receipts') toast({ title: 'Collecting receipts…', description: 'A long date range can take a minute.', tone: 'info' });
    try {
      const isReceipts = kind === 'receipts';
      const source = isReceipts ? 'expense-receipts' : 'expense-sheet';
      await downloadFile(`/v1/expense-exports/${isReceipts ? 'receipts' : 'workbook'}`, {
        method: 'POST',
        body: isReceipts ? filters : { ...filters, format: kind },
        filename: `${exportFilename({ source, period, generatedOn })}.${isReceipts ? 'pdf' : kind}`,
      });
      toast({ title: isReceipts ? 'Receipts downloaded' : 'Expense sheet downloaded', tone: 'success' });
    } catch (err) {
      onError(err);
    } finally {
      setServerBusy(false);
    }
  };
  const receiptsItem: MenuEntry = { label: 'Receipts (PDF)', icon: <Receipt size={16} />, onSelect: () => void serverDownload('receipts') };

  return (
    <div className={styles.exportControls}>
      <Select aria-label="Grouping" options={GROUP_OPTIONS} value={groupMode} onValueChange={(v) => onGroupChange(v as GroupMode)} />
      {groupMode === 'none' && canExport ? (
        <SplitButton
          label={serverBusy ? 'Exporting…' : 'Export'}
          onClick={() => void serverDownload('xlsx')}
          items={[
            { label: 'Export Excel (.xlsx)', icon: <FileSpreadsheet size={16} />, onSelect: () => void serverDownload('xlsx') },
            { label: 'Export CSV', icon: <FileText size={16} />, onSelect: () => void serverDownload('csv') },
            { label: 'Export PDF', icon: <FileText size={16} />, onSelect: () => void serverDownload('pdf') },
            'separator',
            receiptsItem,
            'separator',
            { label: 'Print', icon: <Printer size={16} />, onSelect: () => window.print() },
          ]}
        />
      ) : groupMode === 'none' ? (
        <ExportMenu<ExpenseItem>
          filename={exportFilename({ source: 'expenses', period, generatedOn })}
          title="Expenses"
          columns={itemColumns}
          getRows={() => fetchAllExpenseItems(filters)}
        />
      ) : (
        <ExportMenu<ExpenseGroup>
          filename={exportFilename({ source: `expenses-${groupMode}`, period, generatedOn })}
          title={`Expenses (${groupMode})`}
          columns={groupColumns}
          getRows={async () => groupItems(await fetchAllExpenseItems(filters), groupMode, configs)}
          extraItems={canExport ? [receiptsItem] : []}
          extraBusy={serverBusy}
        />
      )}
    </div>
  );
}
