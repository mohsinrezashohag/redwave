/**
 * ExportLayoutService — saved column layouts, and the two properties that keep them safe.
 *
 *   #3 — a layout can only name fields its OWN report owns. Enforced by the registry and re-checked here
 *        at write time, so "add the client rate to the payroll export" is rejected rather than discouraged.
 *   #2 — an issued document keeps the layout it was ISSUED with. Changing a layout today can never alter a
 *        historical statement, which is what makes a re-download byte-identical to the original.
 *
 * Per §14 rule 10: if one of these fails, an invariant broke — fix the code, not the spec.
 */
import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { ExportLayoutService } from './export-layout.service';
import { defaultLayout } from './export-fields.registry';

function make(opts: { layouts?: unknown[] } = {}) {
  const prisma: Record<string, unknown> & { exportLayout: Record<string, jest.Mock>; $transaction: jest.Mock } = {
    $transaction: jest.fn(),
    exportLayout: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue(opts.layouts ?? []),
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'layout-1', ...data }),
      ),
      update: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'layout-1', columns: [], ...data }),
      ),
    },
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  return { service: new ExportLayoutService(prisma as never, audit as never), prisma, audit };
}

const user = { id: 'admin-1' } as never;
const payrollCols = defaultLayout('payroll');

describe('saving a layout', () => {
  it('stores a valid layout and audits it', async () => {
    const { service, prisma, audit } = make();
    await service.save({ name: 'Standard', report_type: 'payroll', columns: payrollCols }, user);
    expect(prisma.exportLayout.create).toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'export_layouts' }));
  });

  // #3 — the boundary, enforced at write time rather than merely hidden from a picker.
  it('REJECTS a payroll layout naming a client-billing field', async () => {
    const { service, prisma } = make();
    await expect(
      service.save(
        { name: 'Sneaky', report_type: 'payroll', columns: [...payrollCols, { field: 'line_total' }] },
        user,
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(prisma.exportLayout.create).not.toHaveBeenCalled();
  });

  // Validation runs BEFORE the write, so a download never fails in front of whoever needed the file.
  it('rejects an unrenderable layout without writing it', async () => {
    const { service, prisma } = make();
    await expect(
      service.save(
        { name: 'Broken', report_type: 'payroll', columns: payrollCols.filter((c) => c.field !== 'total_100') },
        user,
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(prisma.exportLayout.create).not.toHaveBeenCalled();
  });

  it('rejects an unknown report type', async () => {
    const { service } = make();
    await expect(
      service.save({ name: 'X', report_type: 'margin', columns: [{ field: 'sale_date' }] }, user),
    ).rejects.toThrow(/Unknown report type/);
  });
});

describe('resolving the layout to use now', () => {
  it('falls back to the built-in default when nothing is configured', async () => {
    const { service } = make({ layouts: [] });
    const resolved = await service.resolve('payroll');
    expect(resolved.id).toBeNull();
    expect(resolved.columns).toEqual(defaultLayout('payroll'));
  });

  it("prefers a client's own layout over the report-wide one", async () => {
    const trimmed = payrollCols.filter((c) => c.field !== 'address');
    const { service } = make({
      layouts: [
        { id: 'global', client_id: null, columns: payrollCols, created_at: new Date() },
        { id: 'vf', client_id: 'client-vf', columns: trimmed, created_at: new Date() },
      ],
    });
    expect((await service.resolve('payroll', 'client-vf')).id).toBe('vf');
    expect((await service.resolve('payroll', 'client-other')).id).toBe('global');
  });

  // A retired field would otherwise emit a broken workbook at download time.
  it('falls back to the default when a STORED layout no longer validates', async () => {
    const { service } = make({
      layouts: [{ id: 'stale', client_id: null, columns: [{ field: 'a_field_that_no_longer_exists' }], created_at: new Date() }],
    });
    const resolved = await service.resolve('payroll');
    expect(resolved.id).toBeNull();
    expect(resolved.columns).toEqual(defaultLayout('payroll'));
  });

  it('survives a malformed stored column list rather than crashing a render', async () => {
    const { service } = make({
      layouts: [{ id: 'junk', client_id: null, columns: 'not-an-array', created_at: new Date() }],
    });
    expect((await service.resolve('payroll')).columns).toEqual(defaultLayout('payroll'));
  });
});

/**
 * #2 — the property the packet's definition of done names: "a re-downloaded historical statement is
 * byte-identical to the original issue."
 */
describe('an issued document keeps the layout it was ISSUED with', () => {
  it('a document with NO frozen layout re-renders with the built-in default', async () => {
    const { service } = make();
    // Every statement issued before layouts existed carries null — so it re-renders exactly as issued.
    expect(await service.resolveFrozen('statement', null)).toEqual(defaultLayout('statement'));
  });

  it('a document re-renders with ITS OWN frozen layout, not whatever is configured today', async () => {
    const frozen = defaultLayout('statement').filter((c) => c.field !== 'address');
    const { service, prisma } = make({
      // Today's active layout is different — and must not be used for this document.
      layouts: [{ id: 'todays', client_id: null, columns: defaultLayout('statement'), created_at: new Date() }],
    });
    prisma.exportLayout.findUnique.mockResolvedValue({ id: 'issued-with', columns: frozen });

    const rendered = await service.resolveFrozen('statement', 'issued-with');
    expect(rendered).toEqual(frozen);
    expect(rendered.some((c) => c.field === 'address')).toBe(false);
  });

  it('a deleted frozen layout still renders — falls back rather than failing a historical download', async () => {
    const { service, prisma } = make();
    prisma.exportLayout.findUnique.mockResolvedValue(null);
    expect(await service.resolveFrozen('statement', 'gone')).toEqual(defaultLayout('statement'));
  });

  // Deactivating rather than deleting is what keeps a referencing document reproducible.
  it('deactivates rather than deletes', async () => {
    const { service, prisma } = make();
    prisma.exportLayout.findUnique.mockResolvedValue({ id: 'layout-1', is_active: true, columns: [] });
    await service.deactivate('layout-1', user);
    expect(prisma.exportLayout.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { is_active: false } }),
    );
  });

  it('404s an unknown layout', async () => {
    const { service } = make();
    await expect(service.deactivate('nope', user)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('one layout in use per report, and editing', () => {
  it('saving switches off the layout in use for the same report and client', async () => {
    const { service, prisma } = make();
    await service.save({ name: 'New', report_type: 'payroll', columns: payrollCols }, user);
    expect(prisma.exportLayout.updateMany).toHaveBeenCalledWith({
      where: { report_type: 'payroll', client_id: null, is_active: true },
      data: { is_active: false },
    });
    expect(prisma.exportLayout.create).toHaveBeenCalled();
  });

  // #2 — an edit is a NEW version; the old row (which an issued statement may point at) is never rewritten.
  it('edits as a new version and never rewrites the old row', async () => {
    const { service, prisma, audit } = make();
    prisma.exportLayout.findUnique.mockResolvedValue({
      id: 'old', name: 'Old', report_type: 'statement', client_id: 'client-1', columns: defaultLayout('statement'), is_active: true,
    });
    const moved = [...defaultLayout('statement')];
    const result = await service.revise('old', { name: 'Renamed', columns: moved }, user);
    // The old row is only marked replaced (hidden from the list); its name and columns are never rewritten (#2).
    expect(prisma.exportLayout.update).toHaveBeenCalledTimes(1);
    expect(prisma.exportLayout.update).toHaveBeenCalledWith({ where: { id: 'old' }, data: { replaced_by_id: 'layout-1', is_active: false } });
    expect(prisma.exportLayout.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { report_type: 'statement', client_id: 'client-1', is_active: true } }),
    );
    expect(prisma.exportLayout.create.mock.calls[0][0].data).toMatchObject({ name: 'Renamed', report_type: 'statement', client_id: 'client-1' });
    expect(result.name).toBe('Renamed');
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'update', before: expect.objectContaining({ replaces: 'old' }) }));
  });

  it('refuses an edit that would break the workbook, writing nothing', async () => {
    const { service, prisma } = make();
    prisma.exportLayout.findUnique.mockResolvedValue({ id: 'old', name: 'Old', report_type: 'payroll', client_id: null, columns: payrollCols });
    await expect(
      service.revise('old', { name: 'Broken', columns: payrollCols.filter((c) => c.field !== 'total_100') }, user),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(prisma.exportLayout.create).not.toHaveBeenCalled();
  });

  it('puts a saved layout back in use, switching off the one in use', async () => {
    const { service, prisma } = make();
    prisma.exportLayout.findUnique.mockResolvedValue({ id: 'l2', report_type: 'payroll', client_id: null, columns: payrollCols, is_active: false });
    await service.activate('l2', user);
    expect(prisma.exportLayout.updateMany).toHaveBeenCalled();
    expect(prisma.exportLayout.update).toHaveBeenCalledWith({ where: { id: 'l2' }, data: { is_active: true } });
  });

  it('404s editing or activating an unknown layout', async () => {
    const { service } = make();
    await expect(service.revise('nope', { name: 'x', columns: payrollCols }, user)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.activate('nope', user)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('the registry surface', () => {
  it('marks only the reports whose export applies a layout', () => {
    const { service } = make();
    expect(Object.fromEntries(service.registry().map((r) => [r.report_type, r.applied]))).toEqual({
      payroll: true,
      statement: true,
      sales: true,
      expenses: false,
    });
  });

  it('the sales default has ONE Address cell; its parts are offered to add split (2026-12-28)', () => {
    const fields = defaultLayout('sales').map((c) => c.field);
    expect(fields).toContain('address');
    for (const part of ['street', 'city', 'province', 'postal_code']) expect(fields).not.toContain(part);
    const { service } = make();
    const sales = service.registry().find((r) => r.report_type === 'sales')!;
    const keys = sales.fields.map((f) => f.key);
    // Parts sit right under Address, and every field carries a group for the screen.
    expect(keys.slice(keys.indexOf('address'), keys.indexOf('address') + 5)).toEqual(['address', 'street', 'city', 'province', 'postal_code']);
    expect(sales.fields.find((f) => f.key === 'customer_email')!.group).toBe('customer');
    expect(sales.fields.find((f) => f.key === 'rep_name')!.group).toBe('rep');
  });

  it('the sales export offers the address and phone columns, so a layout can move them', () => {
    const { service } = make();
    const sales = service.registry().find((r) => r.report_type === 'sales')!;
    const keys = sales.fields.map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(['street', 'city', 'province', 'postal_code', 'customer_phone', 'mpu_id']));
  });

  it('exposes every report with its fields, default layout and sample row', () => {
    const { service } = make();
    const registry = service.registry();
    expect(registry.map((r) => r.report_type).sort()).toEqual(['expenses', 'payroll', 'sales', 'statement']);
    const payroll = registry.find((r) => r.report_type === 'payroll')!;
    expect(payroll.has_formula_strip).toBe(true);
    expect(payroll.default_columns.length).toBeGreaterThan(0);
    expect(Object.keys(payroll.sample_row)).toContain('total_100');
    // The boundary is visible in what the picker can even offer.
    expect(payroll.fields.map((f) => f.key)).not.toContain('line_total');
  });
});

describe('deleting a layout (2026-12-28)', () => {
  const row = { id: 'l1', name: 'Mine', report_type: 'sales', client_id: null, columns: defaultLayout('sales'), is_active: true, deleted_at: null, replaced_by_id: null };

  it('hides it for good (never erased, #2) and says whether it was in use', async () => {
    const { service, prisma, audit } = make();
    prisma.exportLayout.findUnique.mockResolvedValue(row);
    await expect(service.remove('l1', user)).resolves.toEqual({ id: 'l1', was_in_use: true });
    expect(prisma.exportLayout.update).toHaveBeenCalledWith({
      where: { id: 'l1' },
      data: { deleted_at: expect.any(Date), is_active: false },
    });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'delete', entityId: 'l1' }));
  });

  it('a deleted layout is not found again; an old version asks for a reload', async () => {
    const { service, prisma } = make();
    prisma.exportLayout.findUnique.mockResolvedValue({ ...row, deleted_at: new Date() });
    await expect(service.activate('l1', user)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('l1', user)).rejects.toBeInstanceOf(NotFoundException);
    prisma.exportLayout.findUnique.mockResolvedValue({ ...row, replaced_by_id: 'l2' });
    await expect(service.revise('l1', { name: 'x', columns: defaultLayout('sales') }, user)).rejects.toThrow(/edited since/);
  });

  it('the list and the export never see deleted or replaced layouts', async () => {
    const { service, prisma } = make();
    await service.list('sales');
    expect(prisma.exportLayout.findMany.mock.calls[0][0].where).toMatchObject({ deleted_at: null, replaced_by_id: null, report_type: 'sales' });
    await service.resolve('sales');
    expect(prisma.exportLayout.findMany.mock.calls[1][0].where).toMatchObject({ deleted_at: null, replaced_by_id: null, is_active: true });
  });

  it('an issued statement still reads its layout back after a delete (#2)', async () => {
    const { service, prisma } = make();
    const cols = defaultLayout('statement').filter((c) => c.field !== 'address');
    prisma.exportLayout.findUnique.mockResolvedValue({ ...row, report_type: 'statement', columns: cols, deleted_at: new Date() });
    await expect(service.resolveFrozen('statement', 'l1')).resolves.toEqual(cols);
  });
});
