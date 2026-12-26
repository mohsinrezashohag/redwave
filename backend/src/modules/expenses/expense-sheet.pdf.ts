/**
 * expense-sheet.pdf — the expense sheet as a PDF (2026-12-27): the same three sections as the Excel (Trips,
 * Expenses, Week Summary) as landscape tables, each receipt a clickable link into the app.
 *
 * Inputs: the pure `WorkbookSheets` (money already summed server-side, #1) + a link builder. Output: PDF
 * bytes. No DB, no clock (the caller passes the generated date). Standard fonts carry Latin-1 only, so every
 * string passes through `pdfSafe`.
 */
import { PDFDocument, PDFFont, PDFPage, PDFString, StandardFonts, rgb } from 'pdf-lib';
import { RowBase, SummaryRow, WorkbookSheets } from './expense-workbook.logic';

const PAGE_W = 792; // US Letter, landscape
const PAGE_H = 612;
const MARGIN = 36;
const ROW_H = 15;
const SIZE = 8;
const INK = rgb(0.12, 0.14, 0.18);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINK = rgb(0.11, 0.3, 0.85);
const HEADER_BG = rgb(0.91, 0.93, 0.95);
const TOTAL_BG = rgb(0.95, 0.96, 0.97);
const RULE = rgb(0.8, 0.82, 0.85);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 'YYYY-MM-DD' → 'Dec 15, 2026'. */
export function pdfDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? `${MONTHS[m - 1]} ${d}, ${y}` : iso;
}

/** '1234.5' → '1,234.50'. Formatting only, no arithmetic on money. */
function num(v: string): string {
  const [int, dec = ''] = v.split('.');
  const neg = int.startsWith('-');
  const digits = (neg ? int.slice(1) : int).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${digits}.${(dec + '00').slice(0, 2)}`;
}

/** The standard PDF fonts only carry Latin-1; swap anything else so a name never breaks the file. */
export function pdfSafe(text: string): string {
  return text
    .replace(/→/g, '->')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

interface Column<R> {
  header: string;
  width: number;
  value: (r: R) => string;
  align?: 'right';
  /** A URL to link this cell to, if any. */
  link?: (r: R) => string | null;
}

interface Cell {
  text: string;
  bold?: boolean;
}

class Writer {
  page!: PDFPage;
  y = 0;
  constructor(
    private readonly pdf: PDFDocument,
    private readonly font: PDFFont,
    private readonly bold: PDFFont,
  ) {
    this.newPage();
  }

  newPage(): void {
    this.page = this.pdf.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - MARGIN;
  }

  /** Room for `h` more points, else a new page. Returns true when a new page started. */
  ensure(h: number): boolean {
    if (this.y - h >= MARGIN + 12) return false;
    this.newPage();
    return true;
  }

  /** `keepWith`: room (points) that must follow on the same page, so a heading never sits alone at the bottom. */
  text(t: string, size: number, opts: { bold?: boolean; color?: ReturnType<typeof rgb>; keepWith?: number } = {}): void {
    this.ensure(size + 6 + (opts.keepWith ?? 0));
    this.y -= size;
    this.page.drawText(pdfSafe(t), { x: MARGIN, y: this.y, size, font: opts.bold ? this.bold : this.font, color: opts.color ?? INK });
    this.y -= 6;
  }

  gap(h: number): void {
    this.y -= h;
  }

  private fitText(t: string, width: number, font: PDFFont): string {
    const safe = pdfSafe(t);
    const max = width - 6;
    if (font.widthOfTextAtSize(safe, SIZE) <= max) return safe;
    let s = safe;
    while (s.length > 1 && font.widthOfTextAtSize(`${s}...`, SIZE) > max) s = s.slice(0, -1);
    return `${s}...`;
  }

  private rowBox(fill?: ReturnType<typeof rgb>): void {
    const width = PAGE_W - 2 * MARGIN;
    if (fill) this.page.drawRectangle({ x: MARGIN, y: this.y - ROW_H, width, height: ROW_H, color: fill });
    this.page.drawLine({
      start: { x: MARGIN, y: this.y - ROW_H },
      end: { x: MARGIN + width, y: this.y - ROW_H },
      thickness: 0.4,
      color: RULE,
    });
  }

  private drawCells<R>(columns: Column<R>[], cells: (col: Column<R>, i: number) => Cell & { url?: string | null }): void {
    let x = MARGIN;
    columns.forEach((col, i) => {
      const cell = cells(col, i);
      const font = cell.bold ? this.bold : this.font;
      const t = this.fitText(cell.text, col.width, font);
      const w = font.widthOfTextAtSize(t, SIZE);
      const tx = col.align === 'right' ? x + col.width - 3 - w : x + 3;
      const ty = this.y - ROW_H + 4.5;
      this.page.drawText(t, { x: tx, y: ty, size: SIZE, font, color: cell.url ? LINK : INK });
      if (cell.url && t) {
        this.page.drawLine({ start: { x: tx, y: ty - 1 }, end: { x: tx + w, y: ty - 1 }, thickness: 0.5, color: LINK });
        this.link(tx, ty - 2, w, SIZE + 3, cell.url);
      }
      x += col.width;
    });
  }

  private link(x: number, y: number, w: number, h: number, url: string): void {
    const annot = this.pdf.context.register(
      this.pdf.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [x, y, x + w, y + h],
        Border: [0, 0, 0],
        A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
      }),
    );
    this.page.node.addAnnot(annot);
  }

  /** A table: header row (repeated on each new page), the rows, and an optional bold total row. */
  table<R>(columns: Column<R>[], rows: R[], total?: Cell[]): void {
    const header = () => {
      this.rowBox(HEADER_BG);
      this.drawCells(columns, (c) => ({ text: c.header, bold: true }));
      this.y -= ROW_H;
    };
    this.ensure(ROW_H * 2);
    header();
    for (const r of rows) {
      if (this.ensure(ROW_H)) header();
      this.rowBox();
      this.drawCells(columns, (c) => ({ text: c.value(r), url: c.link?.(r) ?? null }));
      this.y -= ROW_H;
    }
    if (total) {
      if (this.ensure(ROW_H)) header();
      this.rowBox(TOTAL_BG);
      this.drawCells(columns, (_c, i) => ({ ...total[i], bold: true }));
      this.y -= ROW_H;
    }
  }
}

export interface SheetPdfOptions {
  rangeText: string;
  generatedOn: string;
  /** The in-app link for a row's receipt, or null when links can't be built. */
  receiptLink: (row: RowBase) => string | null;
}

export async function renderSheetPdf(sheets: WorkbookSheets, opts: SheetPdfOptions): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Expense sheet');
  pdf.setCreator('Redwave');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(pdf, font, bold);

  const receiptCol = <R extends RowBase>(width: number): Column<R> => ({
    header: 'Receipt',
    width,
    value: (r) => (r.receipt ? `View (${r.receipt})` : ''),
    link: (r) => (r.receipt ? opts.receiptLink(r) : null),
  });
  const blank = (n: number): Cell[] => Array.from({ length: n }, () => ({ text: '' }));

  w.text('Expense sheet', 18, { bold: true });
  w.text(`Dates: ${opts.rangeText.replace(/\d{4}-\d{2}-\d{2}/g, pdfDate)}   ·   Generated ${pdfDate(opts.generatedOn)}   ·   Total $${num(sheets.grandTotal)}`, 9, { color: MUTED });
  w.text('Click a receipt to open it in Redwave (sign-in required).', 8, { color: MUTED });
  w.gap(6);

  // Trips
  w.text(`Trips (${sheets.trips.length})`, 12, { bold: true, keepWith: ROW_H * 3 });
  if (sheets.trips.length === 0) w.text('No trips in this selection.', 9, { color: MUTED });
  else
    w.table<(typeof sheets.trips)[number]>(
      [
        { header: 'Date', width: 58, value: (r) => pdfDate(r.date) },
        { header: 'Agent', width: 130, value: (r) => r.agentName },
        { header: 'Client', width: 34, value: (r) => r.client },
        { header: 'From', width: 93, value: (r) => r.from },
        { header: 'To / Area', width: 93, value: (r) => r.to },
        { header: 'Trip', width: 46, value: (r) => r.tripType },
        { header: 'Claim KM', width: 48, value: (r) => num(r.claimKm), align: 'right' },
        { header: 'Mileage $', width: 50, value: (r) => num(r.mileage), align: 'right' },
        { header: 'Status', width: 52, value: (r) => r.status },
        receiptCol(50),
        { header: 'Notes', width: 66, value: (r) => r.notes },
      ],
      sheets.trips,
      [
        ...blank(5),
        { text: 'TOTAL' },
        { text: num(sheets.tripTotals.claimKm) },
        { text: num(sheets.tripTotals.mileage) },
        ...blank(3),
      ],
    );
  w.gap(12);

  // Expenses
  w.text(`Expenses (${sheets.expenses.length})`, 12, { bold: true, keepWith: ROW_H * 3 });
  if (sheets.expenses.length === 0) w.text('No other expenses in this selection.', 9, { color: MUTED });
  else
    w.table<(typeof sheets.expenses)[number]>(
      [
        { header: 'Date', width: 58, value: (r) => pdfDate(r.date) },
        { header: 'Agent', width: 130, value: (r) => r.agentName },
        { header: 'Client', width: 34, value: (r) => r.client },
        { header: 'Category', width: 68, value: (r) => r.category },
        { header: 'Description', width: 124, value: (r) => r.description },
        { header: 'Amount $', width: 54, value: (r) => num(r.amount), align: 'right' },
        receiptCol(50),
        { header: 'Receipt Status', width: 62, value: (r) => r.receiptStatus },
        { header: 'Status', width: 54, value: (r) => r.status },
        { header: 'Notes', width: 86, value: (r) => r.notes },
      ],
      sheets.expenses,
      [...blank(4), { text: 'TOTAL' }, { text: num(sheets.expenseTotal) }, ...blank(4)],
    );
  w.gap(12);

  // Week Summary
  w.text('Week Summary', 12, { bold: true, keepWith: ROW_H * 4 + 15 });
  if (sheets.summary.length === 0) w.text('No expenses in this selection.', 9, { color: MUTED });
  const money = (k: keyof SummaryRow, header: string, width = 62): Column<SummaryRow> => ({
    header,
    width,
    value: (r) => num(r[k]),
    align: 'right',
  });
  for (const block of sheets.summary) {
    w.text(`Week of ${pdfDate(block.weekStart)}   ·   Client ${block.client || '-'}`, 9, { bold: true, keepWith: ROW_H * 3 });
    const t = block.total;
    w.table<SummaryRow>(
      [
        { header: 'Agent ID', width: 70, value: (r) => r.agentId },
        { header: 'Agent Name', width: 160, value: (r) => r.agentName },
        money('claimKm', 'Claim KM'),
        money('mileage', 'Mileage $'),
        money('meals', 'Meals $'),
        money('hotel', 'Hotel $'),
        money('gas', 'Gas $'),
        money('other', 'Other $'),
        money('total', 'Total $', 76),
      ],
      block.rows,
      [
        { text: 'TOTAL' },
        { text: '' },
        ...[t.claimKm, t.mileage, t.meals, t.hotel, t.gas, t.other, t.total].map((v) => ({ text: num(v) })),
      ],
    );
    w.gap(10);
  }

  // Footer: page numbers.
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: PAGE_W - MARGIN - font.widthOfTextAtSize(label, 7), y: MARGIN - 14, size: 7, font, color: MUTED });
  });
  return pdf.save();
}
