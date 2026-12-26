import * as ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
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
    expenseFieldConfig: { findMany: jest.fn().mockResolvedValue([{ category_key: 'meals', label: 'Meals' }, { category_key: 'km', label: 'Kilometres' }]) },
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
    const h = harness([km, item()]);
    const file = await h.service.workbook({ from: '2026-12-14', to: '2026-12-20' }, user);

    expect(h.expenses.filterWhere).toHaveBeenCalledWith({ from: '2026-12-14', to: '2026-12-20' }, user);
    const where = h.prisma.expenseItem.findMany.mock.calls[0][0].where;
    expect(where.AND).toContainEqual({ is_personal: false });
    expect(file.filename).toBe('redwave-expenses-weekly-2026-12-14-to-2026-12-20.xlsx');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.bytes as unknown as ArrayBuffer);
    const trips = wb.getWorksheet('Trips')!;
    expect(trips.getRow(1).getCell(6).value).toBe('From');
    const row = trips.getRow(2);
    expect(row.getCell(3).value).toBe('Redwave33');
    expect(row.getCell(6).value).toBe('100 Innovation Dr, Winnipeg');
    expect(row.getCell(9).value).toBe(286.64);
    expect(row.getCell(11).value).toBe(15);
    expect(row.getCell(17).value).toBe(143.99);
    expect(row.getCell(19).value).toBe('Keep the itemized bill');
    expect(row.getCell(20).value).toBe('R1');
    expect(wb.getWorksheet('Week Summary')).toBeDefined();

    expect(h.prisma.expenseExport.create).toHaveBeenCalled();
    expect(h.audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'export', entityId: 'export-1' }));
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
