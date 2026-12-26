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
  RECEIPT_STATUS_OPTIONS,
  STATUS_OPTIONS,
  SummaryRow,
  WorkbookItem,
  buildSheetCsv,
  buildWorkbook,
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
const MONEY_FMT = '#,##0.00';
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

  // ── Workbook ──────────────────────────────────────────────────────────────────
  async workbook(filters: ExpenseItemFilters, user: AuthUser, format: SheetFormat = 'xlsx'): Promise<RenderedExpenseFile> {
    const { items } = await this.load(filters, user);
    const sheets = buildWorkbook(items);
    // A receipt link opens the expense in the app with its receipt showing. It never expires and stays
    // private: the reader signs in and the item's own visibility applies. No base URL, no link (fail safe).
    const base = resolveAppBaseUrl(process.env).baseUrl;
    const urlFor = (row: { itemId: string; receipt: string | null }): string | null =>
      row.receipt && base ? appLink(base, `/expenses/${row.itemId}`, { receipt: '1' }) : null;
    const receiptLink = (row: { itemId: string; receipt: string | null }): ExcelJS.CellValue => {
      const url = urlFor(row);
      return row.receipt == null ? '' : url ? { text: `View receipt (${row.receipt})`, hyperlink: url } : row.receipt;
    };
    const counts = { trips: sheets.trips.length, expenses: sheets.expenses.length };
    const name = sheetFilename(filters);

    if (format === 'csv') {
      const csv = buildSheetCsv(sheets, (r) => urlFor(r) ?? r.receipt ?? '');
      const filename = `${name}.csv`;
      await this.record(filters, user, 'csv', filename, 'export', counts);
      return { filename, contentType: 'text/csv; charset=utf-8', bytes: Buffer.from(csv, 'utf8') };
    }
    if (format === 'pdf') {
      const bytes = await renderSheetPdf(sheets, { rangeText: rangeText(filters), generatedOn: todayInWinnipeg(), receiptLink: urlFor });
      const filename = `${name}.pdf`;
      await this.record(filters, user, 'pdf', filename, 'export', counts);
      return { filename, contentType: 'application/pdf', bytes: Buffer.from(bytes) };
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Redwave';
    // The dropdown lists live on a hidden last sheet (added below), as in the team's own file.
    const statusList = `'Dropdown options'!$A$1:$A$${STATUS_OPTIONS.length}`;
    const receiptList = `'Dropdown options'!$B$1:$B$${RECEIPT_STATUS_OPTIONS.length}`;

    // Trips — one row per kilometre claim.
    const trips = sheet(wb, 'Trips', [
      { header: 'Week Start', key: 'weekStart', width: 13 },
      { header: 'Trip Date', key: 'date', width: 13 },
      { header: 'Agent ID', key: 'agentId', width: 12 },
      { header: 'Agent Name', key: 'agentName', width: 26 },
      { header: 'Client', key: 'client', width: 8 },
      { header: 'From', key: 'from', width: 30 },
      { header: 'To / Area', key: 'to', width: 30 },
      { header: 'Trip Type', key: 'tripType', width: 11 },
      { header: 'Claim KM', key: 'claimKm', width: 10 },
      { header: 'Mileage $', key: 'mileage', width: 11 },
      { header: 'Status', key: 'status', width: 16 },
      { header: 'Manager Notes', key: 'notes', width: 36 },
      { header: 'Receipt', key: 'receipt', width: 20 },
    ]);
    for (const r of sheets.trips) {
      const row = trips.addRow({
        ...r,
        weekStart: dateCell(r.weekStart),
        date: dateCell(r.date),
        claimKm: Number(r.claimKm),
        mileage: Number(r.mileage),
        receipt: receiptLink(r),
      });
      formatRow(row, ['weekStart', 'date'], ['claimKm', 'mileage'], 'receipt');
      row.getCell('status').dataValidation = listRule(statusList);
    }
    totalRow(trips, sheets.trips.length, 'H', {
      I: Number(sheets.tripTotals.claimKm),
      J: Number(sheets.tripTotals.mileage),
    });

    // Expenses — meals (Lunch / Dinner), hotel, gas and everything else, one row each.
    const exp = sheet(wb, 'Expenses', [
      { header: 'Week Start', key: 'weekStart', width: 13 },
      { header: 'Expense Date', key: 'date', width: 13 },
      { header: 'Agent ID', key: 'agentId', width: 12 },
      { header: 'Agent Name', key: 'agentName', width: 26 },
      { header: 'Client', key: 'client', width: 8 },
      { header: 'Category', key: 'category', width: 16 },
      { header: 'Description', key: 'description', width: 32 },
      { header: 'Amount $', key: 'amount', width: 11 },
      { header: 'Receipt', key: 'receipt', width: 20 },
      { header: 'Receipt Status', key: 'receiptStatus', width: 15 },
      { header: 'Status', key: 'status', width: 16 },
      { header: 'Manager Notes', key: 'notes', width: 36 },
    ]);
    for (const r of sheets.expenses) {
      const row = exp.addRow({
        ...r,
        weekStart: dateCell(r.weekStart),
        date: dateCell(r.date),
        amount: Number(r.amount),
        receipt: receiptLink(r),
      });
      formatRow(row, ['weekStart', 'date'], ['amount'], 'receipt');
      row.getCell('receiptStatus').dataValidation = listRule(receiptList);
      row.getCell('status').dataValidation = listRule(statusList);
    }
    totalRow(exp, sheets.expenses.length, 'G', { H: Number(sheets.expenseTotal) });

    // Week Summary — per week and client; every empty amount is 0.00.
    const sum = wb.addWorksheet('Week Summary');
    sum.columns = [13, 26, 10, 11, 10, 10, 10, 10, 11].map((width) => ({ width }));
    if (sheets.summary.length === 0) sum.addRow(['No expenses in this selection.']);
    for (const block of sheets.summary) {
      const w = sum.addRow(['Week Start', dateCell(block.weekStart)]);
      w.getCell(1).font = { bold: true };
      w.getCell(2).numFmt = DATE_FMT;
      w.getCell(2).alignment = { horizontal: 'left' };
      sum.addRow(['Client', block.client || '—']).getCell(1).font = { bold: true };
      sum.addRow([]);
      styleHeader(sum.addRow(['Agent ID', 'Agent Name', 'Claim KM', 'Mileage $', 'Meals $', 'Hotel $', 'Gas $', 'Other $', 'Total $']));
      const line = (r: SummaryRow, label?: string) => {
        const row = sum.addRow([
          label ?? r.agentId,
          label ? '' : r.agentName,
          ...[r.claimKm, r.mileage, r.meals, r.hotel, r.gas, r.other, r.total].map(Number),
        ]);
        for (let i = 3; i <= 9; i += 1) row.getCell(i).numFmt = MONEY_FMT;
        if (label) styleTotal(row, 9);
      };
      for (const r of block.rows) line(r);
      line(block.total, 'TOTAL');
      sum.addRow([]);
      sum.addRow([]);
    }
    const lists = wb.addWorksheet('Dropdown options', { state: 'hidden' });
    STATUS_OPTIONS.forEach((v, i) => (lists.getCell(i + 1, 1).value = v));
    RECEIPT_STATUS_OPTIONS.forEach((v, i) => (lists.getCell(i + 1, 2).value = v));

    const bytes = Buffer.from(await wb.xlsx.writeBuffer());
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

// ── Sheet styling ──
const HEADER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8ECF2' } };
const TOTAL_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
const LINK_FONT: Partial<ExcelJS.Font> = { color: { argb: 'FF1D4ED8' }, underline: true };

function styleHeader(row: ExcelJS.Row): void {
  row.font = { bold: true };
  row.eachCell((c) => {
    c.fill = HEADER_FILL;
    c.border = { bottom: { style: 'thin', color: { argb: 'FF9CA3AF' } } };
  });
}

function styleTotal(row: ExcelJS.Row, lastCol: number): void {
  row.font = { bold: true };
  for (let i = 1; i <= lastCol; i += 1) {
    const c = row.getCell(i);
    c.fill = TOTAL_FILL;
    c.border = { top: { style: 'thin', color: { argb: 'FF9CA3AF' } } };
  }
}

/** A list sheet with a styled, frozen, filterable header. */
function sheet(wb: ExcelJS.Workbook, name: string, columns: Partial<ExcelJS.Column>[]): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns;
  styleHeader(ws.getRow(1));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return ws;
}

function formatRow(row: ExcelJS.Row, dateKeys: string[], numberKeys: string[], linkKey: string): void {
  for (const k of dateKeys) row.getCell(k).numFmt = DATE_FMT;
  for (const k of numberKeys) row.getCell(k).numFmt = MONEY_FMT;
  const link = row.getCell(linkKey);
  if (link.value && typeof link.value === 'object') link.font = LINK_FONT;
}

function listRule(formula: string): ExcelJS.DataValidation {
  return { type: 'list', allowBlank: true, formulae: [formula] };
}

/**
 * A TOTAL row under a list: a SUM formula per amount column (so an edit in Excel re-totals), carrying the
 * server's own total as its cached value. Empty lists total 0.00.
 */
function totalRow(ws: ExcelJS.Worksheet, count: number, labelCol: string, totals: Record<string, number>): void {
  const row = ws.getRow(count + 2);
  row.getCell(labelCol).value = 'TOTAL';
  for (const [col, result] of Object.entries(totals)) {
    const cell = row.getCell(col);
    cell.value = count > 0 ? { formula: `SUM(${col}2:${col}${count + 1})`, result } : 0;
    cell.numFmt = MONEY_FMT;
  }
  styleTotal(row, ws.columnCount);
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
    amountCad: r.amount_cad?.toFixed(2) ?? null,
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
