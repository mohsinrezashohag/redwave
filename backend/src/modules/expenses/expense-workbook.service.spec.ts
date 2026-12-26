import * as ExcelJS from 'exceljs';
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
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Trips', 'Expenses', 'Week Summary', 'Dropdown options']);

    const trips = wb.getWorksheet('Trips')!;
    expect(trips.getRow(1).getCell(6).value).toBe('From');
    const trip = trips.getRow(2);
    expect(trip.getCell(3).value).toBe('Redwave33');
    expect(trip.getCell(6).value).toBe('100 Innovation Dr, Winnipeg');
    expect(trip.getCell(9).value).toBe(286.64);
    expect(trip.getCell(10).value).toBe(128.99);
    expect(trip.getCell(12).value).toBe('Keep the itemized bill');
    expect(trips.getRow(3).getCell(8).value).toBe('TOTAL');
    expect(trips.getRow(3).getCell(10).value).toMatchObject({ formula: 'SUM(J2:J2)', result: 128.99 });

    const exp = wb.getWorksheet('Expenses')!;
    const meal = exp.getRow(2);
    expect(meal.getCell(6).value).toBe('Lunch');
    expect(meal.getCell(8).value).toBe(15);
    expect(meal.getCell(9).value).toEqual({
      text: 'View receipt (R1)',
      hyperlink: `http://localhost:5173/expenses/${items[1].id}?receipt=1`,
    });
    expect(meal.getCell(10).value).toBe('Attached');

    const summary = wb.getWorksheet('Week Summary')!;
    const agent = summary.getRow(5);
    expect(agent.values).toEqual([undefined, 'Redwave33', 'Muhammad Mustansar Javed', 286.64, 128.99, 15, 0, 0, 0, 143.99]);

    expect(h.prisma.expenseExport.create).toHaveBeenCalled();
    expect(h.audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'export', entityId: 'export-1' }));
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
