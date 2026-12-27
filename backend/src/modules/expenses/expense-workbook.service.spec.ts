import * as ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { Prisma } from '@prisma/client';
import { UnprocessableEntityException } from '@nestjs/common';
import { ExpenseWorkbookService, MAX_RECEIPTS } from './expense-workbook.service';

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const D = (v: string) => new Prisma.Decimal(v);

let n = 0;
function item(over: Record<string, unknown> = {}) {
  n += 1;
  return {
    id: `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`,
    rep_id: 'rep-1',
    submitted_by: 'user-1',
    category: 'meals',
    description: '',
    expense_date: new Date('2026-12-15T00:00:00.000Z'),
    amount: D('15.00'),
    amount_cad: D('15.00'),
    original_currency: 'CAD',
    status: 'approved',
    field_values: { meal_type: 'Lunch' },
    receipt_url: `receipts/2026/12/${n}.png`,
    rep: { full_name: 'Muhammad Mustansar Javed', rep_code: 'RW-33', external_code: 'Redwave33' },
    submitter: { full_name: 'Muhammad Mustansar Javed' },
    client: { client_code: 'RF' },
    km_log: null,
    ...over,
  };
}

function harness(items: ReturnType<typeof item>[], download: (path: string) => Buffer | null = () => PNG_1PX) {
  const prisma = {
    expenseItem: { findMany: jest.fn().mockResolvedValue(items) },
    expenseFieldConfig: { findMany: jest.fn().mockResolvedValue([{ category_key: 'meals', label: 'Meals', requires_receipt: true }, { category_key: 'km', label: 'Kilometres', requires_receipt: false }]) },
    auditLog: {
      findMany: jest.fn().mockResolvedValue([{ entity_id: items[0]?.id, after_json: { note: 'Keep the itemized bill' } }]),
    },
    expenseExport: { create: jest.fn().mockResolvedValue({ id: 'export-1' }) },
  };
  const expenses = { filterWhere: jest.fn().mockResolvedValue({ AND: [{ OR: [{ submitted_by: 'user-1' }] }] }) };
  const audit = { log: jest.fn() };
  const scope = { getRepScope: jest.fn().mockResolvedValue({ level: 'self', repIds: ['rep-1'] }) };
  const storage = { assertConfigured: jest.fn(), download: jest.fn().mockImplementation(async (p: string) => download(p)) };
  const service = new ExpenseWorkbookService(prisma as never, expenses as never, audit as never, scope as never, storage as never);
  return { prisma, expenses, audit, storage, service };
}

const user = { id: 'user-1' } as never;

describe('ExpenseWorkbookService.workbook', () => {
  it('reads the caller-scoped items, leaves personal ones out, and writes both sheets', async () => {
    const km = item({
      category: 'km',
      amount_cad: D('128.99'),
      receipt_url: null,
      field_values: null,
      km_log: {
        trip_type: 'single',
        billable_km: D('286.64'),
        computed_amount: D('128.99'),
        stops: [
          { address: '100 Innovation Dr, Winnipeg', lat: D('49.8'), lng: D('-97.1') },
          { address: 'Souris', lat: D('49.6'), lng: D('-100.2') },
        ],
      },
    });
    const items = [km, item()];
    const h = harness(items);
    const file = await h.service.workbook({ from: '2026-12-14', to: '2026-12-20' }, user);

    expect(h.expenses.filterWhere).toHaveBeenCalledWith({ from: '2026-12-14', to: '2026-12-20' }, user);
    const where = h.prisma.expenseItem.findMany.mock.calls[0][0].where;
    expect(where.AND).toContainEqual({ is_personal: false });
    expect(file.filename).toMatch(/^redwave-expense-sheet-2026-12-14_2026-12-20-\d{8}\.xlsx$/);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.bytes as unknown as ArrayBuffer);
    // ONE sheet: no Trips / Expenses / Week Summary tabs, no hidden lists sheet.
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Expense sheet']);
    const ws = wb.getWorksheet('Expense sheet')!;
    const text = (r: number, c: number) => ws.getRow(r).getCell(c).value;

    expect(text(1, 1)).toBe('Expense sheet');
    expect(ws.getRow(4).values).toEqual([
      undefined, 'Date', 'Client', 'Type', 'Description', 'From', 'To / Area', 'Trip', 'KM', 'Mileage $', 'Lunch $', 'Dinner $',
      'Meals $', 'Hotel $', 'Gas $', 'Other $', 'Total $', 'Receipt', 'Receipt Status', 'Status', 'Manager Notes',
    ]);
    expect(text(5, 1)).toBe('WEEK OF DEC 14, 2026 TO DEC 20, 2026');
    expect(text(6, 1)).toBe('Muhammad Mustansar Javed  ·  Redwave33');
    expect(ws.getRow(6).outlineLevel).toBe(2);

    // The trip line: route, km, mileage, and 0 in every other money column.
    const trip = ws.getRow(7);
    expect(trip.getCell(3).value).toBe('Mileage');
    expect(trip.getCell(5).value).toBe('100 Innovation Dr, Winnipeg');
    expect([8, 9, 10, 11, 12, 13, 14, 15, 16].map((c) => trip.getCell(c).value)).toEqual([286.64, 128.99, 0, 0, 0, 0, 0, 0, 128.99]);
    expect(trip.getCell(20).value).toBe('Keep the itemized bill');
    expect(trip.outlineLevel).toBe(2);

    // The meal line: Lunch column, in-app receipt link, dropdowns inline.
    const meal = ws.getRow(8);
    expect(meal.getCell(3).value).toBe('Lunch');
    expect(meal.getCell(10).value).toBe(15);
    expect(meal.getCell(17).value).toEqual({
      text: 'View receipt (R1)',
      hyperlink: `http://localhost:5173/expenses/${items[1].id}?receipt=1`,
    });
    expect(meal.getCell(18).value).toBe('Attached');
    expect(meal.getCell(19).dataValidation).toMatchObject({ type: 'list', formulae: ['"Draft,Submitted,Approved,Rejected,Sent back,On hold,Held - next week"'] });

    // Person subtotal, week total, grand total: SUBTOTAL formulas carrying the server totals.
    expect(text(9, 1)).toBe('Muhammad Mustansar Javed total');
    expect(ws.getRow(9).outlineLevel).toBe(1);
    expect(ws.getRow(9).getCell(16).value).toMatchObject({ formula: 'SUBTOTAL(9,P7:P8)', result: 143.99 });
    expect(text(10, 1)).toBe('Week of Dec 14, 2026 to Dec 20, 2026 total');
    expect(ws.getRow(10).getCell(16).value).toMatchObject({ formula: 'SUBTOTAL(9,P6:P9)', result: 143.99 });
    expect(text(12, 1)).toBe('GRAND TOTAL');
    expect(ws.getRow(12).getCell(16).value).toMatchObject({ formula: 'SUBTOTAL(9,P5:P11)', result: 143.99 });

    expect(h.prisma.expenseExport.create).toHaveBeenCalled();
    expect(h.audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'export', entityId: 'export-1' }));
  });

  it('uses the item\'s own amount for a CAD item not yet approved (no frozen amount_cad yet)', async () => {
    const pending = item({ status: 'submitted', amount: D('90.00'), amount_cad: null, category: 'hotel', field_values: null });
    const file = await harness([pending]).service.workbook({}, user, 'csv');
    const row = file.bytes.toString('utf8').split('\r\n')[1];
    expect(row).toContain(',0.00,0.00,0.00,0.00,0.00,90.00,0.00,0.00,90.00,');
    expect(row).not.toContain('converted');
  });
  it('writes Excel-valid dropdowns past row 10: no cell in two validations, outline depth declared (2026-12-28)', async () => {
    // exceljs 4.4 sorted per-cell rules as text ("R10" before "R7") and wrote overlapping ranges; Excel then
    // offered to repair the file. Enough lines here to push the second person's rows past row 10.
    const lines = [
      ...Array.from({ length: 6 }, () => item()),
      ...Array.from({ length: 6 }, () =>
        item({ rep_id: 'rep-2', rep: { full_name: 'Second Rep', rep_code: 'RW-34', external_code: null } }),
      ),
    ];
    const file = await harness(lines).service.workbook({ from: '2026-12-14', to: '2026-12-20' }, user);
    const zip = await JSZip.loadAsync(file.bytes);
    const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');

    const seen = new Set<string>();
    const sqrefs = [...xml.matchAll(/<dataValidation [^>]*sqref="([^"]+)"/g)].map((m) => m[1]);
    expect(sqrefs.length).toBeGreaterThan(0);
    for (const ref of sqrefs) {
      const [a, b = a] = ref.split(':');
      const col = a.replace(/\d+/g, '');
      expect(b.replace(/\d+/g, '')).toBe(col);
      for (let r = Number(a.replace(/\D+/g, '')); r <= Number(b.replace(/\D+/g, '')); r += 1) {
        const cell = `${col}${r}`;
        expect(seen.has(cell)).toBe(false);
        seen.add(cell);
      }
    }
    // One range per person per column, and every expense line keeps both dropdowns.
    expect(sqrefs.filter((r) => r.startsWith('R'))).toHaveLength(2);
    expect([...seen].filter((c) => c.startsWith('S'))).toHaveLength(12);

    // The sheet declares the outline depth its rows use (the 1 2 3 buttons).
    expect(xml).toMatch(/outlineLevelRow="2"/);
  });
});

describe('ExpenseWorkbookService.workbook — other formats', () => {
  it('names the file generically when no dates are chosen', async () => {
    const file = await harness([item()]).service.workbook({}, user);
    expect(file.filename).toMatch(/^redwave-expense-sheet-\d{8}\.xlsx$/);
  });

  it('writes one CSV table with the in-app receipt link', async () => {
    const it1 = item();
    const h = harness([it1]);
    const file = await h.service.workbook({ from: '2026-12-14', to: '2026-12-20' }, user, 'csv');
    expect(file.filename).toMatch(/\.csv$/);
    expect(file.contentType).toContain('text/csv');
    const text = file.bytes.toString('utf8');
    expect(text).toContain(`http://localhost:5173/expenses/${it1.id}?receipt=1`);
    expect(h.prisma.expenseExport.create.mock.calls[0][0].data.format).toBe('csv');
  });

  it('writes a PDF with a clickable receipt link', async () => {
    const it1 = item();
    const file = await harness([it1]).service.workbook({}, user, 'pdf');
    expect(file.filename).toMatch(/\.pdf$/);
    const pdf = await PDFDocument.load(file.bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
    const annots = pdf.getPage(0).node.Annots()!;
    const uris = annots.asArray().map((ref) => {
      const annot = pdf.context.lookup(ref, PDFDict);
      const action = annot.lookup(PDFName.of('A'), PDFDict);
      return action.lookup(PDFName.of('URI'), PDFString).decodeText();
    });
    expect(uris).toEqual([`http://localhost:5173/expenses/${it1.id}?receipt=1`]);
  });
});

describe('ExpenseWorkbookService.receipts', () => {
  it('puts a cover page and one captioned page per receipt', async () => {
    const h = harness([item(), item({ field_values: { meal_type: 'Dinner' } })]);
    const file = await h.service.receipts({}, user);
    expect(h.storage.assertConfigured).toHaveBeenCalled();
    const pdf = await PDFDocument.load(file.bytes);
    expect(pdf.getPageCount()).toBe(3);
    expect(h.audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'download' }));
  });

  it('keeps a page for a receipt that could not be loaded, so the numbering holds', async () => {
    const h = harness([item(), item()], () => null);
    const pdf = await PDFDocument.load((await h.service.receipts({}, user)).bytes);
    expect(pdf.getPageCount()).toBe(3);
  });

  it(`refuses more than ${MAX_RECEIPTS} receipts`, async () => {
    const many = Array.from({ length: MAX_RECEIPTS + 1 }, () => item());
    const h = harness(many);
    await expect(h.service.receipts({}, user)).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(h.storage.download).not.toHaveBeenCalled();
  });
});
