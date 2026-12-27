/**
 * ExpenseWorkbookService — the server-built expense files (2026-12-26).
 *
 * - `workbook`: the weekly expense sheet (Trips + Expenses + Week Summary), the layout of the team's own
 *   "Mileage ERP sample sheet (Last)", as an .xlsx. Each row with a receipt links to the expense in the app,
 *   which opens the receipt (`/expenses/:id?receipt=1`): the link never expires and the reader must sign in.
 * - `receipts`: one PDF holding every receipt in the same selection, one per page, each captioned with its
 *   number (R1, R2...), person, date, type and amount. The workbook's Receipts column uses the same numbers.
 *
 * Inputs: the expense-list filters + the caller. The items come from `ExpensesService.filterWhere`, so the
 * rep / manager / admin scope is exactly the screen's (§5). Personal (do-not-reimburse) items are left out
 * (EXP-012). Money is read, never recomputed (#1): see `expense-workbook.logic.ts`.
 * Writes: one `expense_exports` row + one audit row per file (a receipts file hands out private files, so it
 * is audited as a download). Owns no table.
 */
import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { ScopeService } from '../../common/scope/scope.service';
import { StorageService } from '../../common/storage/storage.service';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { todayInWinnipeg } from '../../common/timezone';
import { ExpenseItemFilters, ExpensesService } from './expenses.service';
import { appLink, resolveAppBaseUrl } from '../../common/email/app-link';
import { pdfSafe as safe, renderSheetPdf } from './expense-sheet.pdf';
import {
  AMOUNT_KEYS,
  Amounts,
  Ledger,
  LedgerLine,
  RECEIPT_STATUS_OPTIONS,
  STATUS_OPTIONS,
  WorkbookItem,
  buildLedger,
  buildSheetCsv,
  mealBucket,
  orderItems,
  receiptNumbers,
} from './expense-workbook.logic';

/** Above this a single PDF gets too heavy to build and open; the caller narrows the dates. */
export const MAX_RECEIPTS = 300;

export interface RenderedExpenseFile {
  filename: string;
  contentType: string;
  bytes: Buffer;
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DATE_FMT = 'mmm d, yyyy';
const iso = (d: Date): string => d.toISOString().slice(0, 10);
const dateCell = (s: string): Date => new Date(`${s}T00:00:00.000Z`);

const ITEM_SELECT = {
  id: true,
  rep_id: true,
  submitted_by: true,
  category: true,
  description: true,
  expense_date: true,
  amount: true,
  amount_cad: true,
  original_currency: true,
  status: true,
  field_values: true,
  receipt_url: true,
  rep: { select: { full_name: true, rep_code: true, external_code: true } },
  submitter: { select: { full_name: true } },
  client: { select: { client_code: true } },
  km_log: {
    select: {
      trip_type: true,
      billable_km: true,
      computed_amount: true,
      stops: { orderBy: { stop_order: 'asc' as const }, select: { address: true, lat: true, lng: true } },
    },
  },
} satisfies Prisma.ExpenseItemSelect;

type LoadedItem = Prisma.ExpenseItemGetPayload<{ select: typeof ITEM_SELECT }>;

@Injectable()
export class ExpenseWorkbookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly expenses: ExpensesService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly storage: StorageService,
  ) {}

  // ── Expense sheet ─────────────────────────────────────────────────────────────
  async workbook(filters: ExpenseItemFilters, user: AuthUser, format: SheetFormat = 'xlsx'): Promise<RenderedExpenseFile> {
    const { items } = await this.load(filters, user);
    const ledger = buildLedger(items);
    // A receipt link opens the expense in the app with its receipt showing. It never expires and stays
    // private: the reader signs in and the item's own visibility applies. No base URL, no link (fail safe).
    const base = resolveAppBaseUrl(process.env).baseUrl;
    const urlFor = (line: { itemId: string; receipt: string | null }): string | null =>
      line.receipt && base ? appLink(base, `/expenses/${line.itemId}`, { receipt: '1' }) : null;
    const counts = { lines: ledger.lineCount, weeks: ledger.weeks.length };
    const name = sheetFilename(filters);
    const range = rangeText(filters).replace(/\d{4}-\d{2}-\d{2}/g, prettyDate);
    const generatedOn = todayInWinnipeg();

    if (format === 'csv') {
      const csv = buildSheetCsv(ledger, (l) => urlFor(l) ?? l.receipt ?? '');
      const filename = `${name}.csv`;
      await this.record(filters, user, 'csv', filename, 'export', counts);
      return { filename, contentType: 'text/csv; charset=utf-8', bytes: Buffer.from(csv, 'utf8') };
    }
    if (format === 'pdf') {
      const bytes = await renderSheetPdf(ledger, { rangeText: range, generatedOn, receiptLink: urlFor });
      const filename = `${name}.pdf`;
      await this.record(filters, user, 'pdf', filename, 'export', counts);
      return { filename, contentType: 'application/pdf', bytes: Buffer.from(bytes) };
    }

    const bytes = await writeLedgerXlsx(ledger, { range, generatedOn, urlFor });
    const filename = `${name}.xlsx`;
    await this.record(filters, user, 'excel', filename, 'export', counts);
    return { filename, contentType: XLSX, bytes };
  }

  // ── Receipts PDF ──────────────────────────────────────────────────────────────
  async receipts(filters: ExpenseItemFilters, user: AuthUser): Promise<RenderedExpenseFile> {
    this.storage.assertConfigured(); // 503 — receipts live only in storage
    const { items, raw } = await this.load(filters, user);
    const ordered = orderItems(items);
    const numbers = receiptNumbers(ordered);
    const withReceipt = ordered.filter((i) => numbers.has(i.id));
    if (withReceipt.length > MAX_RECEIPTS) {
      throw new UnprocessableEntityException(
        `This selection has ${withReceipt.length} receipts. Narrow the dates so it has ${MAX_RECEIPTS} or fewer.`,
      );
    }
    const pathById = new Map(raw.map((r) => [r.id, r.receipt_url]));

    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

    const cover = pdf.addPage([612, 792]);
    cover.drawText('Expense receipts', { x: 56, y: 720, size: 20, font: bold, color: rgb(0.1, 0.15, 0.3) });
    cover.drawText(safe(`Dates: ${rangeText(filters)}`), { x: 56, y: 690, size: 12, font });
    cover.drawText(`Receipts: ${withReceipt.length}`, { x: 56, y: 672, size: 12, font });
    cover.drawText(safe(`Generated ${todayInWinnipeg()}. Each receipt is numbered (R1, R2...) as in the expense sheet.`), {
      x: 56,
      y: 648,
      size: 10,
      font,
    });
    if (withReceipt.length === 0) {
      cover.drawText('There are no receipts in this selection.', { x: 56, y: 620, size: 11, font });
    }

    for (const item of withReceipt) {
      const caption = captionFor(item, numbers.get(item.id)!);
      const path = pathById.get(item.id) ?? null;
      const bytes = path ? await this.storage.download(path) : null;
      const placed = bytes ? await placeReceipt(pdf, bytes, caption, bold) : false;
      if (!placed) {
        const page = pdf.addPage([612, 792]);
        drawCaption(page, caption, bold);
        page.drawText('Receipt could not be loaded. Open the expense in the app to see it.', { x: 36, y: 700, size: 11, font });
      }
    }

    const out = Buffer.from(await pdf.save());
    const filename = `${sheetFilename(filters, 'expense-receipts')}.pdf`;
    await this.record(filters, user, 'pdf', filename, 'download', { receipts: withReceipt.length });
    return { filename, contentType: 'application/pdf', bytes: out };
  }

  // ── Shared ────────────────────────────────────────────────────────────────────
  private async load(filters: ExpenseItemFilters, user: AuthUser): Promise<{ items: WorkbookItem[]; raw: LoadedItem[] }> {
    const where = await this.expenses.filterWhere(filters, user);
    const [raw, configs] = await Promise.all([
      this.prisma.expenseItem.findMany({
        where: { AND: [where, { is_personal: false }] },
        select: ITEM_SELECT,
        orderBy: { expense_date: 'asc' },
      }),
      this.prisma.expenseFieldConfig.findMany({ select: { category_key: true, label: true, requires_receipt: true } }),
    ]);
    const config = new Map(configs.map((c) => [c.category_key, c]));
    const notes = await this.latestNotes(raw.map((r) => r.id));
    const items = raw.map((r) => {
      const cfg = config.get(r.category);
      // Absent config means a receipt is required (§13.10).
      return toWorkbookItem(r, cfg?.label ?? r.category, cfg?.requires_receipt ?? true, notes.get(r.id) ?? null);
    });
    return { items, raw };
  }

  /** Review notes are kept only in the audit trail; the latest non-empty one per item. */
  private async latestNotes(ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (ids.length === 0) return out;
    const rows = await this.prisma.auditLog.findMany({
      where: { entity_type: 'expense_items', action: 'approve', entity_id: { in: ids } },
      orderBy: { created_at: 'desc' },
      select: { entity_id: true, after_json: true },
    });
    for (const r of rows) {
      if (out.has(r.entity_id)) continue;
      const note = (r.after_json as { note?: unknown } | null)?.note;
      if (typeof note === 'string' && note.trim() !== '') out.set(r.entity_id, note.trim());
    }
    return out;
  }

  private async record(
    filters: ExpenseItemFilters,
    user: AuthUser,
    format: 'excel' | 'pdf' | 'csv',
    filename: string,
    action: 'export' | 'download',
    counts: Record<string, number>,
  ): Promise<void> {
    const repScope = await this.scope.getRepScope(user);
    const export_ = await this.prisma.expenseExport.create({
      data: {
        generated_by: user.id,
        client_id: filters.client_id ?? null,
        pay_period_id: filters.pay_period_id ?? null,
        scope_filters: {
          ...filters,
          kind: action === 'download' ? 'receipts' : 'expense_sheet',
          rep_scope: repScope.level === 'all' ? null : repScope.repIds,
        } as Prisma.InputJsonValue,
        format,
        file_url: filename,
      },
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'expense_exports',
      entityId: export_.id,
      action,
      after: { format, filename, ...filters, ...counts },
    });
  }
}

// ── Pure helpers (module-private) ─────────────────────────────────────────────────

// ── The one-sheet workbook ──
const COLUMNS: { header: string; width: number }[] = [
  { header: 'Date', width: 13 },
  { header: 'Client', width: 8 },
  { header: 'Type', width: 15 },
  { header: 'Description', width: 30 },
  { header: 'From', width: 28 },
  { header: 'To / Area', width: 28 },
  { header: 'Trip', width: 10 },
  { header: 'KM', width: 10 },
  { header: 'Mileage $', width: 11 },
  { header: 'Lunch $', width: 10 },
  { header: 'Dinner $', width: 10 },
  { header: 'Meals $', width: 10 },
  { header: 'Hotel $', width: 10 },
  { header: 'Gas $', width: 10 },
  { header: 'Other $', width: 10 },
  { header: 'Total $', width: 11 },
  { header: 'Receipt', width: 18 },
  { header: 'Receipt Status', width: 15 },
  { header: 'Status', width: 15 },
  { header: 'Manager Notes', width: 36 },
];
const LAST_COL = COLUMNS.length;
const FIRST_AMOUNT_COL = 8; // H: KM ... P: Total $
const HEADER_ROW = 4;
/** Zeros print in grey so the real amounts stand out; they still read 0.00. */
const AMOUNT_FMT = '#,##0.00;-#,##0.00;[Color16]0.00';
const fill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const NAVY = 'FF1F3A5F';
const WHITE = 'FFFFFFFF';
const HEADER_FILL = fill('FFE8ECF2');
const PERSON_FILL = fill('FFF1F4F8');
const SUBTOTAL_FILL = fill('FFF6F7F9');
const WEEK_TOTAL_FILL = fill('FFDDE3EC');
const LINK_FONT: Partial<ExcelJS.Font> = { color: { argb: 'FF1D4ED8' }, underline: true };
const RULE: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FFB8C0CC' } };

const colLetter = (n: number): string => String.fromCharCode(64 + n);
const listRule = (values: string[]): ExcelJS.DataValidation => ({
  type: 'list',
  allowBlank: true,
  formulae: [`"${values.join(',')}"`],
});

/**
 * One validation over a column range, written exactly as given. exceljs has `worksheet.dataValidations` at
 * runtime but leaves it out of its typings.
 */
function addRangeValidation(ws: ExcelJS.Worksheet, col: number, from: number, to: number, rule: ExcelJS.DataValidation): void {
  const letter = colLetter(col);
  (ws as unknown as { dataValidations: { add(address: string, v: ExcelJS.DataValidation): void } }).dataValidations.add(
    `${letter}${from}:${letter}${to}`,
    rule,
  );
}

/** 'YYYY-MM-DD' → 'Dec 15, 2026'. */
function prettyDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  return `${d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function styleBand(row: ExcelJS.Row, rowFill: ExcelJS.Fill, font: Partial<ExcelJS.Font>): void {
  for (let c = 1; c <= LAST_COL; c += 1) {
    const cell = row.getCell(c);
    cell.fill = rowFill;
    cell.font = font;
  }
}

/** A labelled totals row: SUBTOTAL formulas over `from..to` (which skip nested subtotals), server totals cached. */
function totalsRow(
  ws: ExcelJS.Worksheet,
  label: string,
  totals: Amounts,
  from: number,
  to: number,
  level: number,
  rowFill: ExcelJS.Fill,
  font: Partial<ExcelJS.Font>,
): ExcelJS.Row {
  const row = ws.addRow([]);
  row.getCell(1).value = label;
  ws.mergeCells(row.number, 1, row.number, FIRST_AMOUNT_COL - 1);
  AMOUNT_KEYS.forEach((k, i) => {
    const col = FIRST_AMOUNT_COL + i;
    const cell = row.getCell(col);
    const letter = colLetter(col);
    cell.value = { formula: `SUBTOTAL(9,${letter}${from}:${letter}${to})`, result: Number(totals[k]) };
    cell.numFmt = AMOUNT_FMT;
  });
  styleBand(row, rowFill, font);
  row.outlineLevel = level;
  return row;
}

/**
 * The expense sheet as ONE worksheet: a coloured band per week, a band per person, a line per expense, a
 * subtotal per person, a total per week and a grand total. Excel outline groups (the 1 2 3 buttons) collapse
 * it to person subtotals or week totals, which is the week summary without a second tab.
 */
async function writeLedgerXlsx(
  ledger: Ledger,
  opts: { range: string; generatedOn: string; urlFor: (l: LedgerLine) => string | null },
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Redwave';
  const ws = wb.addWorksheet('Expense sheet', {
    views: [{ state: 'frozen', ySplit: HEADER_ROW }],
    // Declare the deepest outline level the rows use (2: expense lines), so the 1 2 3 buttons match.
    properties: { outlineLevelRow: 2, outlineProperties: { summaryBelow: true, summaryRight: false } },
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `${HEADER_ROW}:${HEADER_ROW}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
  });
  ws.columns = COLUMNS.map((c) => ({ width: c.width }));

  ws.getCell('A1').value = 'Expense sheet';
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: NAVY } };
  ws.getCell('A2').value =
    `Dates: ${opts.range}   ·   Generated ${prettyDate(opts.generatedOn)}   ·   Grand total $${Number(ledger.total.total).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  ws.getCell('A2').font = { color: { argb: 'FF555E6B' } };
  ws.getCell('A3').value =
    'Click a receipt to open it in Redwave (sign-in required). Use the 1 2 3 buttons on the left to show only the totals.';
  ws.getCell('A3').font = { italic: true, size: 9, color: { argb: 'FF7A8290' } };

  const header = ws.getRow(HEADER_ROW);
  COLUMNS.forEach((c, i) => (header.getCell(i + 1).value = c.header));
  styleBand(header, HEADER_FILL, { bold: true });
  header.eachCell((cell, col) => {
    cell.border = { bottom: RULE };
    if (col >= FIRST_AMOUNT_COL && col < FIRST_AMOUNT_COL + AMOUNT_KEYS.length) cell.alignment = { horizontal: 'right' };
  });

  if (ledger.weeks.length === 0) {
    ws.addRow(['No expenses in this selection.']);
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  const firstDataRow = HEADER_ROW + 1;
  for (const week of ledger.weeks) {
    const weekLabel = `Week of ${prettyDate(week.weekStart)} to ${prettyDate(week.weekEnd)}`;
    const band = ws.addRow([weekLabel.toUpperCase()]);
    ws.mergeCells(band.number, 1, band.number, LAST_COL);
    styleBand(band, fill(NAVY), { bold: true, color: { argb: WHITE } });
    const weekFirst = band.number + 1;

    for (const person of week.people) {
      const who = person.agentId ? `${person.agentName}  ·  ${person.agentId}` : person.agentName;
      const pBand = ws.addRow([who]);
      ws.mergeCells(pBand.number, 1, pBand.number, LAST_COL);
      styleBand(pBand, PERSON_FILL, { bold: true, color: { argb: NAVY } });
      pBand.outlineLevel = 2;
      const personFirst = pBand.number + 1;

      for (const l of person.lines) {
        const url = opts.urlFor(l);
        const row = ws.addRow([
          dateCell(l.date),
          l.client,
          l.type,
          l.description,
          l.from,
          l.to,
          l.tripType,
          ...AMOUNT_KEYS.map((k) => Number(l.amounts[k])),
          l.receipt == null ? '' : url ? { text: `View receipt (${l.receipt})`, hyperlink: url } : l.receipt,
          l.receiptStatus,
          l.status,
          l.notes,
        ]);
        row.outlineLevel = 2;
        row.getCell(1).numFmt = DATE_FMT;
        for (let c = FIRST_AMOUNT_COL; c < FIRST_AMOUNT_COL + AMOUNT_KEYS.length; c += 1) row.getCell(c).numFmt = AMOUNT_FMT;
        row.getCell(FIRST_AMOUNT_COL + AMOUNT_KEYS.length - 1).font = { bold: true };
        if (url) row.getCell(17).font = LINK_FONT;
        row.eachCell({ includeEmpty: true }, (cell) => (cell.border = { bottom: { style: 'hair', color: { argb: 'FFD5DAE1' } } }));
      }
      const last = ws.lastRow!.number;
      // One dropdown per column over the block's rows, never per cell: exceljs 4.4 merges per-cell rules after
      // sorting addresses as text ("R10" before "R7") and writes OVERLAPPING ranges, which Excel repairs.
      addRangeValidation(ws, 18, personFirst, last, listRule(RECEIPT_STATUS_OPTIONS));
      addRangeValidation(ws, 19, personFirst, last, listRule(STATUS_OPTIONS));
      totalsRow(ws, `${person.agentName} total`, person.total, personFirst, last, 1, SUBTOTAL_FILL, { bold: true });
    }

    totalsRow(ws, `${weekLabel} total`, week.total, weekFirst, ws.lastRow!.number, 0, WEEK_TOTAL_FILL, {
      bold: true,
      color: { argb: NAVY },
    }).eachCell((cell) => (cell.border = { top: RULE, bottom: RULE }));
    ws.addRow([]);
  }

  totalsRow(ws, 'GRAND TOTAL', ledger.total, firstDataRow, ws.lastRow!.number, 0, fill(NAVY), {
    bold: true,
    size: 12,
    color: { argb: WHITE },
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function toWorkbookItem(r: LoadedItem, categoryLabel: string, receiptRequired: boolean, note: string | null): WorkbookItem {
  return {
    id: r.id,
    ownerKey: r.rep_id ?? `user:${r.submitted_by}`,
    agentId: r.rep ? (r.rep.external_code ?? r.rep.rep_code) : '',
    agentName: r.rep?.full_name ?? r.submitter.full_name,
    clientCode: r.client?.client_code ?? null,
    expenseDate: iso(r.expense_date),
    category: r.category,
    categoryLabel,
    description: r.description,
    // A CAD item needs no conversion, so before approval (no frozen amount_cad yet) its own amount is the CAD.
    amountCad: r.amount_cad?.toFixed(2) ?? (r.original_currency === 'CAD' ? r.amount.toFixed(2) : null),
    amount: r.amount.toFixed(2),
    currency: r.original_currency,
    status: r.status,
    fieldValues: (r.field_values as Record<string, unknown> | null) ?? null,
    hasReceipt: !!r.receipt_url,
    receiptRequired,
    km: r.km_log
      ? {
          tripType: r.km_log.trip_type,
          billableKm: r.km_log.billable_km.toFixed(2),
          computedAmount: r.km_log.computed_amount.toFixed(2),
          stops: r.km_log.stops.map((s) => ({ address: s.address, lat: s.lat.toString(), lng: s.lng.toString() })),
        }
      : null,
    note,
  };
}

export type SheetFormat = 'xlsx' | 'csv' | 'pdf';

/**
 * The file name, by the app's export convention (`lib/export/exportFilename` on the web side):
 * `redwave-expense-sheet[-<from>_<to>]-<generated>`. With no dates chosen it is just the generic name + date.
 */
export function sheetFilename(f: ExpenseItemFilters, source = 'expense-sheet'): string {
  const period = f.from && f.to ? `${f.from}_${f.to}` : (f.from ?? f.to ?? '');
  return ['redwave', source, period, todayInWinnipeg().replace(/-/g, '')].filter(Boolean).join('-');
}

function rangeText(f: ExpenseItemFilters): string {
  if (f.from && f.to) return `${f.from} to ${f.to}`;
  if (f.from) return `from ${f.from}`;
  if (f.to) return `up to ${f.to}`;
  return 'all dates';
}

function captionFor(item: WorkbookItem, number: string): string {
  const meal = item.category === 'meals' ? mealBucket(item.fieldValues) : null;
  const mealText = meal === 'lunch' ? ' (Lunch)' : meal === 'dinner' ? ' (Dinner)' : '';
  const amount = item.amountCad != null ? `$${item.amountCad}` : `${item.currency} ${item.amount}`;
  const who = item.agentId ? `${item.agentName} (${item.agentId})` : item.agentName;
  return safe(`${number}  ·  ${who}  ·  ${item.expenseDate}  ·  ${item.categoryLabel}${mealText}  ·  ${amount}`);
}

function drawCaption(page: PDFPage, caption: string, bold: PDFFont): void {
  page.drawText(caption, { x: 36, y: 760, size: 10, font: bold, maxWidth: 540 });
}

const PAGE_W = 612;
const PAGE_H = 792;
const BOX = { x: 36, y: 36, w: PAGE_W - 72, h: PAGE_H - 36 - 60 }; // below the caption

function fit(w: number, h: number): { width: number; height: number; x: number; y: number } {
  const scale = Math.min(BOX.w / w, BOX.h / h, 1.5);
  const width = w * scale;
  const height = h * scale;
  return { width, height, x: BOX.x + (BOX.w - width) / 2, y: BOX.y + (BOX.h - height) };
}

/**
 * Put one receipt into the PDF: an image on one captioned page, or each page of a receipt PDF scaled onto its
 * own captioned page. Returns false when the bytes can't be read, so the caller adds a placeholder page.
 */
async function placeReceipt(pdf: PDFDocument, bytes: Buffer, caption: string, bold: PDFFont): Promise<boolean> {
  try {
    if (bytes.subarray(0, 4).toString('latin1') === '%PDF') {
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const embedded = await pdf.embedPages(src.getPages());
      embedded.forEach((ep, i) => {
        const page = pdf.addPage([PAGE_W, PAGE_H]);
        drawCaption(page, embedded.length > 1 ? `${caption}  (page ${i + 1} of ${embedded.length})` : caption, bold);
        page.drawPage(ep, fit(ep.width, ep.height));
      });
      return embedded.length > 0;
    }
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
    const image = isPng ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    const page = pdf.addPage([PAGE_W, PAGE_H]);
    drawCaption(page, caption, bold);
    page.drawImage(image, fit(image.width, image.height));
    return true;
  } catch {
    return false;
  }
}
