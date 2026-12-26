/**
 * ExpenseWorkbookService — the server-built expense files (2026-12-26).
 *
 * - `workbook`: the weekly mileage sheet (Trips + Week Summary), the layout of the team's own
 *   "Mileage ERP sample sheet", as an .xlsx.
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
import {
  WorkbookItem,
  buildTripRows,
  buildWeekSummary,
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
  async workbook(filters: ExpenseItemFilters, user: AuthUser): Promise<RenderedExpenseFile> {
    const { items } = await this.load(filters, user);
    const trips = buildTripRows(items);
    const summary = buildWeekSummary(trips);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Redwave';
    const ws = wb.addWorksheet('Trips', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [
      { header: 'Week Start', key: 'weekStart', width: 13 },
      { header: 'Trip Date', key: 'date', width: 13 },
      { header: 'Agent ID', key: 'agentId', width: 12 },
      { header: 'Agent Name', key: 'agentName', width: 26 },
      { header: 'Client', key: 'client', width: 9 },
      { header: 'From', key: 'from', width: 30 },
      { header: 'To / Area', key: 'to', width: 30 },
      { header: 'Trip Type', key: 'tripType', width: 11 },
      { header: 'Claim KM', key: 'claimKm', width: 10 },
      { header: 'Mileage $', key: 'mileage', width: 10 },
      { header: 'Lunch $', key: 'lunch', width: 9 },
      { header: 'Dinner $', key: 'dinner', width: 9 },
      { header: 'Meals (other) $', key: 'mealsOther', width: 14 },
      { header: 'Gas $', key: 'gas', width: 9 },
      { header: 'Hotel $', key: 'hotel', width: 9 },
      { header: 'Other $', key: 'other', width: 9 },
      { header: 'Day Total $', key: 'dayTotal', width: 11 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Manager Notes', key: 'notes', width: 36 },
      { header: 'Receipts', key: 'receipts', width: 14 },
    ];
    ws.getRow(1).font = { bold: true };
    const moneyKeys = ['claimKm', 'mileage', 'lunch', 'dinner', 'mealsOther', 'gas', 'hotel', 'other', 'dayTotal'] as const;
    for (const r of trips) {
      const row = ws.addRow({
        ...r,
        weekStart: dateCell(r.weekStart),
        date: dateCell(r.date),
        ...Object.fromEntries(moneyKeys.map((k) => [k, Number(r[k])])),
      });
      row.getCell('weekStart').numFmt = DATE_FMT;
      row.getCell('date').numFmt = DATE_FMT;
      for (const k of moneyKeys) row.getCell(k).numFmt = MONEY_FMT;
    }

    const sum = wb.addWorksheet('Week Summary');
    sum.columns = [
      { key: 'a', width: 13 },
      { key: 'b', width: 26 },
      { key: 'c', width: 10 },
      { key: 'd', width: 10 },
      { key: 'e', width: 10 },
      { key: 'f', width: 20 },
      { key: 'g', width: 10 },
    ];
    if (summary.length === 0) sum.addRow(['No expenses in this selection.']);
    for (const block of summary) {
      const w = sum.addRow(['Week Start', dateCell(block.weekStart)]);
      w.getCell(1).font = { bold: true };
      w.getCell(2).numFmt = DATE_FMT;
      const c = sum.addRow(['Client', block.client || '—']);
      c.getCell(1).font = { bold: true };
      sum.addRow([]);
      sum.addRow(['Agent ID', 'Agent Name', 'Claim KM', 'Mileage $', 'Meals $', 'Gas / Hotel / Other $', 'Total $']).font = { bold: true };
      const line = (r: (typeof block.rows)[number], label?: string) => {
        const row = sum.addRow([
          label ?? r.agentId,
          label ? '' : r.agentName,
          Number(r.claimKm),
          Number(r.mileage),
          Number(r.meals),
          Number(r.gasHotelOther),
          Number(r.total),
        ]);
        for (let i = 3; i <= 7; i += 1) row.getCell(i).numFmt = MONEY_FMT;
        if (label) row.font = { bold: true };
      };
      for (const r of block.rows) line(r);
      line(block.total, 'TOTAL');
      sum.addRow([]);
      sum.addRow([]);
    }

    const bytes = Buffer.from(await wb.xlsx.writeBuffer());
    const filename = `redwave-expenses-weekly-${rangeLabel(filters)}.xlsx`;
    await this.record(filters, user, 'excel', filename, 'export', { rows: trips.length });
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
    cover.drawText(safe(`Generated ${todayInWinnipeg()}. Each receipt is numbered (R1, R2...) as in the weekly sheet.`), {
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
    const filename = `redwave-expense-receipts-${rangeLabel(filters)}.pdf`;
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
      this.prisma.expenseFieldConfig.findMany({ select: { category_key: true, label: true } }),
    ]);
    const labels = new Map(configs.map((c) => [c.category_key, c.label]));
    const notes = await this.latestNotes(raw.map((r) => r.id));
    const items = raw.map((r) => toWorkbookItem(r, labels.get(r.category) ?? r.category, notes.get(r.id) ?? null));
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
    format: 'excel' | 'pdf',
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
          kind: format === 'excel' ? 'weekly_workbook' : 'receipts',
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

function toWorkbookItem(r: LoadedItem, categoryLabel: string, note: string | null): WorkbookItem {
  return {
    id: r.id,
    ownerKey: r.rep_id ?? `user:${r.submitted_by}`,
    agentId: r.rep ? (r.rep.external_code ?? r.rep.rep_code) : '',
    agentName: r.rep?.full_name ?? r.submitter.full_name,
    clientCode: r.client?.client_code ?? null,
    expenseDate: iso(r.expense_date),
    category: r.category,
    categoryLabel,
    amountCad: r.amount_cad?.toFixed(2) ?? null,
    amount: r.amount.toFixed(2),
    currency: r.original_currency,
    status: r.status,
    fieldValues: (r.field_values as Record<string, unknown> | null) ?? null,
    hasReceipt: !!r.receipt_url,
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

function rangeLabel(f: ExpenseItemFilters): string {
  return [f.from, f.to].filter(Boolean).join('-to-') || todayInWinnipeg();
}

function rangeText(f: ExpenseItemFilters): string {
  if (f.from && f.to) return `${f.from} to ${f.to}`;
  if (f.from) return `from ${f.from}`;
  if (f.to) return `up to ${f.to}`;
  return 'all dates';
}

/** The standard PDF fonts only carry Latin-1; swap anything else so a name never breaks the file. */
function safe(text: string): string {
  return text
    .replace(/[→]/g, '->')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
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
