/**
 * expense-sheet.pdf — the expense sheet as a PDF (2026-12-27): the same layout as the one-sheet Excel (week
 * band → person band → a line per expense → person subtotal → week total → grand total) on landscape pages,
 * each receipt a clickable link into the app.
 *
 * Inputs: the pure `Ledger` (money already summed server-side, #1) + a link builder. Output: PDF
 * bytes. No DB, no clock (the caller passes the generated date). Standard fonts carry Latin-1 only, so every
 * string passes through `pdfSafe`.
 */
import { PDFDocument, PDFFont, PDFPage, PDFString, StandardFonts, rgb } from 'pdf-lib';
import { AmountKey, Amounts, Ledger, LedgerLine } from './expense-workbook.logic';

const PAGE_W = 792; // US Letter, landscape
const PAGE_H = 612;
const MARGIN = 36;
const ROW_H = 15;
const SIZE = 8;
const INK = rgb(0.12, 0.14, 0.18);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINK = rgb(0.11, 0.3, 0.85);
const HEADER_BG = rgb(0.91, 0.93, 0.95);
const NAVY = rgb(0.12, 0.23, 0.37);
const WHITE = rgb(1, 1, 1);
const PERSON_BG = rgb(0.945, 0.957, 0.973);
const SUBTOTAL_BG = rgb(0.965, 0.969, 0.976);
const WEEK_BG = rgb(0.867, 0.89, 0.925);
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

  fitText(t: string, width: number, font: PDFFont): string {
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

  private drawCells<R>(
    columns: Column<R>[],
    cells: (col: Column<R>, i: number) => Cell & { url?: string | null },
    color = INK,
  ): void {
    let x = MARGIN;
    columns.forEach((col, i) => {
      const cell = cells(col, i);
      const font = cell.bold ? this.bold : this.font;
      const t = this.fitText(cell.text, col.width, font);
      const w = font.widthOfTextAtSize(t, SIZE);
      const tx = col.align === 'right' ? x + col.width - 3 - w : x + 3;
      const ty = this.y - ROW_H + 4.5;
      this.page.drawText(t, { x: tx, y: ty, size: SIZE, font, color: cell.url ? LINK : color });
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

  private columns: Column<never>[] | null = null;

  /** The column header; repeated at the top of every new page from here on. */
  header<R>(columns: Column<R>[]): void {
    this.columns = columns as Column<never>[];
    this.drawHeader();
  }

  private drawHeader(): void {
    if (!this.columns) return;
    this.rowBox(HEADER_BG);
    this.drawCells(this.columns, (c) => ({ text: c.header, bold: true }));
    this.y -= ROW_H;
  }

  /** Room for `h` more points; a new page repeats the column header. */
  private room(h: number): void {
    if (this.ensure(h)) this.drawHeader();
  }

  /** A full-width band (a week or a person), kept with `keepWith` points of what follows. */
  band<R>(_columns: Column<R>[], text: string, bg: ReturnType<typeof rgb>, color: ReturnType<typeof rgb>, keepWith = 0): void {
    this.room(ROW_H + keepWith);
    const width = PAGE_W - 2 * MARGIN;
    this.page.drawRectangle({ x: MARGIN, y: this.y - ROW_H, width, height: ROW_H, color: bg });
    this.page.drawText(this.fitText(text, width, this.bold), { x: MARGIN + 3, y: this.y - ROW_H + 4.5, size: SIZE, font: this.bold, color });
    this.y -= ROW_H;
  }

  line<R>(columns: Column<R>[], r: R): void {
    this.room(ROW_H);
    this.rowBox();
    this.drawCells(columns, (c) => ({ text: c.value(r), url: c.link?.(r) ?? null }));
    this.y -= ROW_H;
  }

  /** A bold totals row; the label spans the lead columns (`labelWidth`). */
  totals<R>(columns: Column<R>[], cells: Cell[], bg: ReturnType<typeof rgb>, color: ReturnType<typeof rgb>, labelWidth: number): void {
    this.room(ROW_H);
    this.rowBox(bg);
    this.drawCells(columns, (_c, i) => (i === 0 ? { text: '' } : { ...cells[i], bold: true }), color);
    this.page.drawText(this.fitText(cells[0].text, labelWidth, this.bold), {
      x: MARGIN + 3,
      y: this.y - ROW_H + 4.5,
      size: SIZE,
      font: this.bold,
      color,
    });
    this.y -= ROW_H;
  }
}

export interface SheetPdfOptions {
  rangeText: string;
  generatedOn: string;
  /** The in-app link for a line's receipt, or null when links can't be built. */
  receiptLink: (line: LedgerLine) => string | null;
}

/** A line's details cell: the route for a trip, else the description; a manager note follows. */
function details(l: LedgerLine): string {
  const base = l.tripType ? `${l.tripType}: ${l.from}${l.to ? ` → ${l.to}` : ''}` : l.description;
  return l.notes ? `${base}  ·  ${l.notes}` : base;
}

/**
 * The expense sheet as a PDF, laid out like the Excel: a band per week, a band per person, a line per expense,
 * a subtotal per person, a total per week, and a grand total.
 */
export async function renderSheetPdf(ledger: Ledger, opts: SheetPdfOptions): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Expense sheet');
  pdf.setCreator('Redwave');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(pdf, font, bold);

  const amount = (k: AmountKey, header: string, width: number): Column<Amounts> => ({
    header,
    width,
    value: (a) => num(a[k]),
    align: 'right',
  });
  const amountCols: Column<Amounts>[] = [
    amount('km', 'KM', 40),
    amount('mileage', 'Mileage $', 44),
    amount('lunch', 'Lunch $', 40),
    amount('dinner', 'Dinner $', 42),
    amount('meals', 'Meals $', 40),
    amount('hotel', 'Hotel $', 40),
    amount('gas', 'Gas $', 38),
    amount('other', 'Other $', 38),
    amount('total', 'Total $', 46),
  ];
  const lead: Column<LedgerLine>[] = [
    // The week band carries the year, so a line shows the day only.
    { header: 'Date', width: 36, value: (l) => pdfDate(l.date).replace(/, \d{4}$/, '') },
    { header: 'Client', width: 32, value: (l) => l.client },
    { header: 'Type', width: 54, value: (l) => l.type },
    { header: 'Details', width: 140, value: details },
  ];
  const leadWidth = lead.reduce((t, c) => t + c.width, 0);
  const columns: Column<LedgerLine>[] = [
    ...lead,
    ...amountCols.map((c): Column<LedgerLine> => ({ header: c.header, width: c.width, align: c.align, value: (l) => c.value(l.amounts) })),
    {
      header: 'Receipt',
      width: 44,
      value: (l) => (l.receipt ? `View ${l.receipt}` : l.receiptStatus === 'Missing' ? 'Missing' : ''),
      link: (l) => (l.receipt ? opts.receiptLink(l) : null),
    },
    { header: 'Status', width: 46, value: (l) => l.status },
  ];
  const totalCells = (label: string, a: Amounts): Cell[] => [
    { text: label },
    ...Array.from({ length: lead.length - 1 }, () => ({ text: '' })),
    ...amountCols.map((c) => ({ text: c.value(a) })),
    { text: '' },
    { text: '' },
  ];

  w.text('Expense sheet', 18, { bold: true });
  w.text(`Dates: ${opts.rangeText}   ·   Generated ${pdfDate(opts.generatedOn)}   ·   Grand total $${num(ledger.total.total)}`, 9, {
    color: MUTED,
  });
  w.text('Click a receipt to open it in Redwave (sign-in required).', 8, { color: MUTED });
  w.gap(4);

  if (ledger.weeks.length === 0) {
    w.text('No expenses in this selection.', 10, { color: MUTED });
  } else {
    w.header(columns);
    for (const week of ledger.weeks) {
      const label = `Week of ${pdfDate(week.weekStart)} to ${pdfDate(week.weekEnd)}`;
      w.band(columns, label.toUpperCase(), NAVY, WHITE, ROW_H * 3);
      for (const person of week.people) {
        w.band(columns, person.agentId ? `${person.agentName}  ·  ${person.agentId}` : person.agentName, PERSON_BG, NAVY, ROW_H * 2);
        for (const l of person.lines) w.line(columns, l);
        w.totals(columns, totalCells(`${person.agentName} total`, person.total), SUBTOTAL_BG, INK, leadWidth);
      }
      w.totals(columns, totalCells(`${label} total`, week.total), WEEK_BG, NAVY, leadWidth);
      w.gap(6);
    }
    w.totals(columns, totalCells('GRAND TOTAL', ledger.total), NAVY, WHITE, leadWidth);
  }

  // Footer: page numbers.
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: PAGE_W - MARGIN - font.widthOfTextAtSize(label, 7), y: MARGIN - 14, size: 7, font, color: MUTED });
  });
  return pdf.save();
}
