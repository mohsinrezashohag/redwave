import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { ImportService } from './import.service';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { UploadedFile } from '../../common/storage/storage.service';
// The REAL selectors the runtime uses, so the config-migration tests prove a round trip (write → read
// back for a past date) rather than only that a row was written.
import { selectKmRate } from '../expenses/km-rate.logic';

const user: AuthUser = {
  id: 'admin-1',
  email: 'a@x.co',
  full_name: 'Admin',
  status: 'active',
  roleNames: ['Admin'],
  isSuperAdmin: false,
  permissions: new Set(),
  repId: null,
};

const file: UploadedFile = { buffer: Buffer.from('x'), originalname: 'r.csv', mimetype: 'text/csv', size: 1 };

function make(parseRows: Record<string, unknown>[] = [], headers: string[] = []) {
  const tx = {
    importRow: { update: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    importBatch: { update: jest.fn() },
    clientBillingRate: { create: jest.fn().mockResolvedValue({ id: 'rate-1' }) },
    kmRateConfig: { create: jest.fn().mockResolvedValue({ id: 'km-1' }) },
    commissionFlatRate: { create: jest.fn().mockResolvedValue({ id: 'flat-1' }) },
    productTypeCatalogue: { findUnique: jest.fn().mockResolvedValue({ key: 'tv' }) },
    holdbackLedger: { create: jest.fn().mockResolvedValue({ id: 'hl-1' }) },
    client: { findUnique: jest.fn().mockResolvedValue({ id: 'c1', client_code: 'VF' }), create: jest.fn().mockResolvedValue({ id: 'c1' }), update: jest.fn() },
    product: { findFirst: jest.fn().mockResolvedValue({ id: 'p1' }), create: jest.fn().mockResolvedValue({ id: 'p1' }) },
    // findFirst — reps resolve by rep_code OR the external_code alias.
    rep: {
      findUnique: jest.fn().mockResolvedValue({ id: 'rep1' }),
      findFirst: jest.fn().mockResolvedValue({ id: 'rep1' }),
      create: jest.fn().mockResolvedValue({ id: 'rep1' }),
    },
    sale: {
      create: jest.fn().mockResolvedValue({ id: 'sale-H' }),
      count: jest.fn().mockResolvedValue(0),
      // bulk validation reads the matched sale's status first (validated at submit → no-op). 2026-11-28
      findUnique: jest.fn().mockResolvedValue({ status: 'entered' }),
    },
  };
  const prisma = {
    importFieldMapping: { findUnique: jest.fn() },
    sale: { findMany: jest.fn().mockResolvedValue([]) },
    client: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null) },
    product: { findMany: jest.fn().mockResolvedValue([]) },
    productTypeCatalogue: {
      findMany: jest.fn().mockResolvedValue([
        { key: 'internet', label: 'Internet', behaviour: 'internet' },
        { key: 'tv', label: 'TV', behaviour: 'standard_addon' },
        { key: 'home_phone', label: 'Home Phone', behaviour: 'standard_addon' },
      ]),
    },
    rep: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null) },
    payPeriod: { findMany: jest.fn().mockResolvedValue([]) },
    holdbackLedger: { findMany: jest.fn().mockResolvedValue([]) },
    holdbackReleaseSetting: { findFirst: jest.fn().mockResolvedValue({ release_rule: 'next_cycle_after_30_days' }) },
    importBatch: {
      create: jest.fn().mockResolvedValue({ id: 'b1', import_rows: [] }),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
    },
    $transaction: jest.fn().mockImplementation(async (cb: (t: typeof tx) => unknown) => cb(tx)),
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const sales = {
    validateWithinTx: jest.fn().mockResolvedValue({ id: 'sale-A' }),
    createWithinTx: jest.fn().mockResolvedValue({ id: 'sale-L' }),
    notifyDuplicateFlagged: jest.fn().mockResolvedValue(undefined),
  };
  const parser = { parse: jest.fn().mockResolvedValue({ sheet: null, headers, rows: parseRows }) };
  const storage = { upload: jest.fn().mockResolvedValue({ path: 'imports/2026/x.csv', stored: true }) };
  const service = new ImportService(
    prisma as never,
    audit as never,
    sales as never,
    parser as never,
    storage as never,
    { emit: jest.fn(), emitMany: jest.fn(), emitRole: jest.fn() } as never,
  );
  return { service, prisma, tx, sales, parser, storage, audit };
}

const stagedBatch = (over: Record<string, unknown>) => ({
  id: 'b1',
  status: 'staged',
  source_type: 'client_report',
  import_type: 'sales',
  client_id: 'c1',
  reconcile_total: null,
  matched_rows: 0,
  import_rows: [],
  ...over,
});

describe('ImportService.stage (real parse → clean → classify)', () => {
  it('parses the file, cleans + classifies bulk-validation rows, stores the file, computes counts (a row blank in every mapped column is dropped)', async () => {
    const { service, prisma, storage } = make([{ 'MPU #': 'A' }, { 'MPU #': 'B' }, { 'MPU #': '', Notes: 'n/a' }], ['MPU #', 'Notes']);
    // First call = the MPU lookup; second = the no-MPU fallback candidate load (row 3 has no MPU). The
    // fallback row carries no customer/address here, so it correctly matches nothing.
    prisma.sale.findMany
      .mockResolvedValueOnce([{ id: 'sale-A', mpu_id: 'A' }]) // one entered sale for MPU A
      .mockResolvedValueOnce([
        { id: 'sale-A', sale_code: 'VF-1', customer_name: 'Jane Doe', street: '1 Main St', sale_date: new Date('2026-02-01T00:00:00Z'), activation_date: null },
      ]);
    const res = await service.stage(file, { source_type: 'client_report', import_type: 'sales', client_id: 'c1' } as never, user);
    expect(storage.upload).toHaveBeenCalledWith('imports', file);
    const data = (prisma.importBatch.create.mock.calls[0][0] as {
      data: {
        source_file_url: string;
        total_rows: number;
        matched_rows: number;
        applied_mapping: Record<string, string>;
        import_rows: { create: { match_status: string; matched_entity_id: string | null }[] };
      };
    }).data;
    expect(data.source_file_url).toBe('imports/2026/x.csv'); // real stored path, not a stub
    expect(data.total_rows).toBe(2); // row 3 has nothing in the mapped column (2026-11-16)
    expect(data.matched_rows).toBe(1);
    expect(data.import_rows.create.map((r) => r.match_status)).toEqual(['matched', 'unmatched']);
    expect(data.import_rows.create[0].matched_entity_id).toBe('sale-A');
    // PERSISTED, not merely returned — the detail screen reads it back instead of re-guessing a mapping
    // the server never applied.
    expect(data.applied_mapping.mpu_id).toBe('MPU #');
    expect(res.source_headers).toEqual(['MPU #', 'Notes']);
  });

  it('rejects an unsupported source/import pairing → 422', async () => {
    const { service } = make([{}], []);
    await expect(service.stage(file, { source_type: 'client_report', import_type: 'clients' } as never, user)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it('requires client_id for a client_report → 422', async () => {
    const { service } = make([{ mpu_id: 'A' }], []);
    await expect(service.stage(file, { source_type: 'client_report', import_type: 'sales' } as never, user)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });
});

describe('ImportService.commit — gate + atomicity + idempotency (#8)', () => {
  it('blocks commit while any row is unresolved → 422', async () => {
    const { service, prisma } = make();
    prisma.importBatch.findUnique.mockResolvedValue(stagedBatch({ import_rows: [{ id: 'r1', match_status: 'unmatched', mapped_data: {} }] }));
    await expect(service.commit('b1', user)).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('drives Sales validation for matched bulk-validation rows; marks batch committed', async () => {
    const { service, prisma, tx, sales } = make();
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({ matched_rows: 1, import_rows: [{ id: 'r1', match_status: 'matched', matched_entity_id: 'sale-A', mapped_data: { mpu_id: 'A' } }] }),
    );
    await service.commit('b1', user);
    expect(sales.validateWithinTx).toHaveBeenCalledWith(tx, 'sale-A', {}, user);
    expect(tx.importBatch.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'committed' }) }));
  });

  it('a forced mid-commit failure rolls back the ENTIRE batch (status never set committed)', async () => {
    const { service, prisma, tx, sales } = make();
    sales.validateWithinTx.mockRejectedValue(new Error('boom'));
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({ import_rows: [{ id: 'r1', match_status: 'matched', matched_entity_id: 'sale-A', mapped_data: { mpu_id: 'A' } }] }),
    );
    // Since 2026-12-12 the failure is pinned to its row (the internal message stays in the server log).
    await expect(service.commit('b1', user)).rejects.toMatchObject({ status: 422 });
    expect(tx.importBatch.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'committed' }) }));
  });

  it('re-committing a committed batch is a no-op (idempotent)', async () => {
    const { service, prisma } = make();
    prisma.importBatch.findUnique.mockResolvedValue(stagedBatch({ status: 'committed' }));
    await service.commit('b1', user);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('committing a non-staged batch → 409', async () => {
    const { service, prisma } = make();
    prisma.importBatch.findUnique.mockResolvedValue(stagedBatch({ status: 'cancelled' }));
    await expect(service.commit('b1', user)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('ImportService.commit — LIVE sales (sales_entry:sales — IMP-013)', () => {
  const row = {
    client_code: 'VF',
    rep_code: 'RW-D-0001',
    product_types: 'internet,tv',
    sale_date: '2026-07-06',
    customer_name: 'Jane Doe',
  };
  const liveBatch = (mapped: Record<string, unknown>) =>
    stagedBatch({
      source_type: 'sales_entry',
      import_type: 'sales',
      client_id: null,
      import_rows: [{ id: 'r1', match_status: 'matched', mapped_data: mapped }],
    });

  it('DRIVES SalesService.createWithinTx inside the batch tx (never reimplements sale creation)', async () => {
    const { service, prisma, tx, sales } = make();
    tx.product.findFirst.mockResolvedValueOnce({ id: 'p-int' }).mockResolvedValueOnce({ id: 'p-tv' });
    prisma.importBatch.findUnique.mockResolvedValue(liveBatch(row));

    await service.commit('b1', user);

    expect(sales.createWithinTx).toHaveBeenCalledTimes(1);
    const [txArg, dto, , opts] = sales.createWithinTx.mock.calls[0] as [unknown, Record<string, unknown>, unknown, unknown];
    expect(txArg).toBe(tx); // atomic with the rest of the batch (#8)
    // ONE ROW = ONE SALE, with every listed product type as an item.
    expect(dto.items).toEqual([{ product_id: 'p-int' }, { product_id: 'p-tv' }]);
    expect(dto.customer_name).toBe('Jane Doe');
    expect(opts).toEqual({ importBatchId: 'b1', importWarnings: [], allowIncomplete: true }); // provenance (IMP-008) + no warnings
    expect(tx.sale.create).not.toHaveBeenCalled(); // the handler itself writes no sale row
  });

  it('a clean live sale is created validated, so a "validated" status column never runs a second transition (2026-11-28)', async () => {
    const entered = make();
    entered.prisma.importBatch.findUnique.mockResolvedValue(liveBatch(row));
    await entered.service.commit('b1', user);
    expect(entered.sales.validateWithinTx).not.toHaveBeenCalled();

    const validated = make();
    validated.sales.createWithinTx.mockResolvedValue({ id: 'sale-L', status: 'validated', duplicate_of_sale_id: null });
    validated.prisma.importBatch.findUnique.mockResolvedValue(liveBatch({ ...row, status: 'validated' }));
    await validated.service.commit('b1', user);
    expect(validated.sales.validateWithinTx).not.toHaveBeenCalled(); // no 409 on an already-validated sale
  });

  it('a client report that confirms an already-validated sale is a no-op, not a 409 (2026-11-28)', async () => {
    const { service, prisma, tx, sales } = make();
    tx.sale.findUnique.mockResolvedValue({ status: 'validated' });
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({ matched_rows: 1, import_rows: [{ id: 'r1', match_status: 'matched', matched_entity_id: 'sale-A', mapped_data: { mpu_id: 'A' } }] }),
    );
    await service.commit('b1', user);
    expect(sales.validateWithinTx).not.toHaveBeenCalled();
  });

  it('optional address columns fall back to the “—” placeholder', async () => {
    const { service, prisma, sales } = make();
    prisma.importBatch.findUnique.mockResolvedValue(liveBatch(row));
    await service.commit('b1', user);
    const dto = sales.createWithinTx.mock.calls[0][1] as Record<string, string>;
    expect(dto.street).toBe('—');
    expect(dto.postal_code).toBe('—');
  });

  it('a product that vanished between staging and commit throws → the batch rolls back uncommitted', async () => {
    const { service, prisma, tx } = make();
    tx.product.findFirst.mockResolvedValue(null);
    prisma.importBatch.findUnique.mockResolvedValue(liveBatch(row));

    // The domain error keeps its reason, pinned to its row (2026-12-12).
    const err = await service.commit('b1', user).catch((e: unknown) => e);
    const body = (err as { getResponse: () => { rows: { issue: string }[] } }).getResponse();
    expect(body.rows[0].issue).toMatch(/no active internet product/);
    expect(tx.importBatch.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'committed' }) }));
  });
});

describe('ImportService.commit — migration handlers', () => {
  /** The data these rows refer to, as the commit re-check (2026-12-12) reads it before writing. */
  const withMasterData = (prisma: ReturnType<typeof make>['prisma']) => {
    prisma.client.findMany.mockResolvedValue([{ id: 'c1', client_code: 'VF' }]);
    prisma.product.findMany.mockResolvedValue([
      { client_id: 'c1', name: 'Internet', product_type: 'internet' },
      { client_id: 'c1', name: 'TV', product_type: 'tv' },
      { client_id: 'c1', name: 'Home Phone', product_type: 'home_phone' },
    ]);
    prisma.rep.findMany.mockResolvedValue([{ id: 'rep1', rep_code: 'RW-D-0001', external_code: null }]);
  };

  it('a row the database refuses fails the commit with its row and column, not "An unexpected error occurred" (2026-12-12)', async () => {
    const { service, prisma, tx } = make();
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        source_type: 'master_migration',
        import_type: 'reps',
        client_id: null,
        import_rows: [
          { id: 'r1', row_number: 7, match_status: 'matched', mapped_data: { rep_code: 'RW900', full_name: 'Shadman Absar', hire_date: '2026-01-01', external_code: 'REDWAVE90' } },
        ],
      }),
    );
    const { Prisma } = await import('@prisma/client');
    (tx.rep as Record<string, jest.Mock>).create = jest
      .fn()
      .mockRejectedValue(new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 't', meta: { target: ['external_code'] } }));
    const err = await service.commit('b1', user).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 422 });
    const body = (err as { getResponse: () => { message: string; rows: unknown[]; remaining: number } }).getResponse();
    expect(body.message).toMatch(/^Nothing was imported: 1 row can't be imported as it is\./);
    expect(body.rows).toEqual([
      { row_number: 7, issue: 'Partner code: this value is already used by another record. Change it on the row, or skip the row.' },
    ]);
    // The reason is saved ON the row (outside the rolled-back transaction), so the next commit skips it.
    expect(tx.importRow.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'r1' }, data: expect.objectContaining({ match_status: 'error' }) }),
    );
  });

  it('an unexpected failure still names its row, with a support reference, never a bare 500', async () => {
    const { service, prisma, tx } = make();
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        source_type: 'master_migration',
        import_type: 'reps',
        client_id: null,
        import_rows: [{ id: 'r1', row_number: 4, match_status: 'matched', mapped_data: { rep_code: 'RW901', full_name: 'New Rep', hire_date: '2026-01-01' } }],
      }),
    );
    (tx.rep as Record<string, jest.Mock>).create = jest.fn().mockRejectedValue(new Error('socket hang up'));
    const err = await service.commit('b1', user).catch((e: unknown) => e);
    const body = (err as { getResponse: () => { rows: { row_number: number; issue: string }[] } }).getResponse();
    expect(body.rows[0].row_number).toBe(4);
    expect(body.rows[0].issue).toMatch(/^This row could not be saved because of an unexpected problem\. .*Reference for support: [0-9a-f]{8}\.$/);
    expect(body.rows[0].issue).not.toContain('socket'); // the internal error is logged, never shown
  });

  it('re-checks a batch staged before a rule existed: a code taken since by ANOTHER person is refused BEFORE anything is written', async () => {
    const { service, prisma, tx } = make();
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        source_type: 'master_migration',
        import_type: 'reps',
        client_id: null,
        import_rows: [
          { id: 'r1', row_number: 2, match_status: 'matched', mapped_data: { rep_code: 'RW900', full_name: 'Shadman Absar', hire_date: '2026-01-01' } },
          { id: 'r2', row_number: 3, match_status: 'matched', mapped_data: { rep_code: 'RW901', full_name: 'New Rep', hire_date: '2026-01-01' } },
        ],
      }),
    );
    // RW900 now exists, given to a different person after this batch was staged.
    prisma.rep.findMany.mockResolvedValue([
      { id: 'rep-x', rep_code: 'RW900', external_code: null, full_name: 'Morgan Manager', hire_date: new Date('2026-01-01T00:00:00Z'), status: 'active' },
    ]);
    (tx.rep as Record<string, jest.Mock>).create = jest.fn();
    const err = await service.commit('b1', user).catch((e: unknown) => e);
    const body = (err as { getResponse: () => { rows: { row_number: number; issue: string }[]; remaining: number } }).getResponse();
    expect(body.rows).toEqual([
      {
        row_number: 2,
        issue: 'Rep: "RW900" belongs to Morgan Manager (RW900), but this row is "Shadman Absar". Check the code and the name, or leave the code empty if this is a different person.',
      },
    ]);
    expect(body.remaining).toBe(1);
    expect(tx.rep.create).not.toHaveBeenCalled(); // nothing written
  });

  it('a rep already in the system is UPDATED at commit, never created twice; the rep code is untouched (2026-12-12)', async () => {
    const { service, prisma, tx } = make();
    const existing = {
      id: 'rep-32', rep_code: 'REDWAVE32', external_code: null, full_name: 'Chukwuemeka John Ishiekwene',
      hire_date: new Date('2026-01-01T00:00:00Z'), status: 'active',
    };
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        source_type: 'master_migration',
        import_type: 'reps',
        client_id: null,
        import_rows: [
          {
            id: 'r1', row_number: 24, match_status: 'matched', matched_entity_id: 'rep-32',
            mapped_data: { rep_code: 'RW-D-0032', external_code: 'REDWAVE32', full_name: 'Chukwuemeka John Ishiekwene', hire_date: '2026-05-24', status: 'terminated' },
          },
        ],
      }),
    );
    prisma.rep.findMany.mockResolvedValue([existing]);
    const repMock = tx.rep as Record<string, jest.Mock>;
    repMock.findUnique = jest.fn().mockResolvedValue(existing);
    repMock.update = jest.fn().mockResolvedValue(existing);
    repMock.create = jest.fn();
    await service.commit('b1', user);
    expect(repMock.create).not.toHaveBeenCalled();
    expect(repMock.update).toHaveBeenCalledWith({
      where: { id: 'rep-32' },
      data: { hire_date: new Date('2026-05-24T00:00:00.000Z'), status: 'terminated' },
    });
  });

  it('back-dated billing rate (by code) is inserted via the transaction (no Clients 422)', async () => {
    const { service, prisma, tx } = make();
    withMasterData(prisma);
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        source_type: 'master_migration',
        import_type: 'billing_rates',
        client_id: null,
        import_rows: [{ id: 'r1', match_status: 'matched', mapped_data: { client_code: 'VF', product_name: 'Internet', rate_kind: 'product', amount: '60.00', effective_from: '2025-01-01' } }],
      }),
    );
    await service.commit('b1', user);
    const data = (tx.clientBillingRate.create.mock.calls[0][0] as { data: { amount: string; effective_from: Date } }).data;
    expect(data.amount).toBe('60.00');
    expect(data.effective_from).toBeInstanceOf(Date); // back-dated 2025 — accepted via migration (#10)
  });

  it('HISTORICAL sale is created status=historical with historical_billed_amount + counts_toward_tally=false (never paid)', async () => {
    const { service, prisma, tx } = make();
    withMasterData(prisma);
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        source_type: 'master_migration',
        import_type: 'sales',
        client_id: null,
        import_rows: [{ id: 'r1', match_status: 'matched', mapped_data: { client_code: 'VF', rep_code: 'RW-D-0001', product_types: 'internet', sale_date: '2025-03-12', billed_amount: '60.00' } }],
      }),
    );
    await service.commit('b1', user);
    const data = (tx.sale.create.mock.calls[0][0] as { data: { status: string; import_batch_id: string; sale_items: { create: { historical_billed_amount: string; counts_toward_tally: boolean; commission_paid?: unknown }[] } } }).data;
    expect(data.status).toBe('historical'); // reference-only — never enters the pay pipeline
    expect(data.import_batch_id).toBe('b1');
    const item = data.sale_items.create[0];
    expect(item.historical_billed_amount).toBe('60.00'); // billing-stream reference (#3)
    expect(item.counts_toward_tally).toBe(false); // never counts toward a tier tally (#5/#9)
    expect(item.commission_paid).toBeUndefined(); // NO commission snapshot (#2)
  });

  /**
   * The UAT-file shape: "Internet, TV, Home Phone" with ONE billed amount. The money rule is that the
   * amount is recorded exactly once, on the base item — so Σ over the sale equals the file's row total and
   * the Business dashboard cannot double-count (#1/#3).
   */
  it('HISTORICAL multi-type row → ONE sale, N items, billed amount ONCE on the base item', async () => {
    const { service, prisma, tx } = make();
    withMasterData(prisma);
    tx.product.findFirst
      .mockResolvedValueOnce({ id: 'p-int' })
      .mockResolvedValueOnce({ id: 'p-tv' })
      .mockResolvedValueOnce({ id: 'p-hp' });
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        source_type: 'master_migration',
        import_type: 'sales',
        client_id: null,
        import_rows: [
          {
            id: 'r1',
            match_status: 'matched',
            // Already canonicalised at stage time by the value vocabulary.
            mapped_data: { client_code: 'VF', rep_code: 'RW-D-0001', product_types: 'internet,tv,home_phone', sale_date: '2025-03-12', billed_amount: '450.00' },
          },
        ],
      }),
    );
    await service.commit('b1', user);

    expect(tx.sale.create).toHaveBeenCalledTimes(1); // ONE row = ONE sale, not one per product
    const data = (tx.sale.create.mock.calls[0][0] as { data: { sale_items: { create: { product_type: string; historical_billed_amount: string | null; counts_toward_tally: boolean }[] } } }).data;
    const items = data.sale_items.create;
    expect(items.map((i) => i.product_type)).toEqual(['internet', 'tv', 'home_phone']);
    expect(items.every((i) => i.counts_toward_tally === false)).toBe(true); // (#5/#9)

    // The base (internet) item carries the whole amount; the add-ons carry none.
    expect(items[0].historical_billed_amount).toBe('450.00');
    expect(items[1].historical_billed_amount).toBeNull();
    expect(items[2].historical_billed_amount).toBeNull();

    // Σ over the sale == the row's own Billed amount, exactly — no invented cents (#1).
    const total = items.reduce((sum, i) => sum + Number(i.historical_billed_amount ?? 0), 0);
    expect(total).toBe(450);
  });

  /**
   * `create_missing` — the opt-in that lets a MIGRATION create the reference records its rows point at.
   * It must never reach the live-sales path, and it must never invent money.
   */
  describe('create_missing (historical sales only)', () => {
    const historicalRow = (over: Record<string, unknown> = {}) => ({
      id: 'r1',
      match_status: 'matched',
      mapped_data: { client_code: 'NEW', rep_code: 'RW-D-9999', product_types: 'internet', sale_date: '2025-03-12', billed_amount: '60.00', ...over },
    });

    it('creates the missing client, rep and product inside the commit transaction', async () => {
      const { service, prisma, tx } = make();
      tx.client.findUnique.mockResolvedValue(null);
      tx.client.create.mockResolvedValue({ id: 'c-new', client_code: 'NEW' });
      tx.rep.findFirst.mockResolvedValue(null); // neither rep_code nor external_code resolves
      tx.rep.create.mockResolvedValue({ id: 'rep-new' });
      tx.product.findFirst.mockResolvedValue(null);
      tx.product.create.mockResolvedValue({ id: 'p-new' });
      prisma.importBatch.findUnique.mockResolvedValue(
        stagedBatch({ source_type: 'master_migration', import_type: 'sales', client_id: null, create_missing: true, import_rows: [historicalRow()] }),
      );

      await service.commit('b1', user);

      expect(tx.client.create).toHaveBeenCalledTimes(1);
      expect(tx.rep.create).toHaveBeenCalledTimes(1);
      expect(tx.product.create).toHaveBeenCalledTimes(1);
      // Provisional, obviously-named, and carrying NO money.
      const client = (tx.client.create.mock.calls[0][0] as { data: { client_code: string; name: string } }).data;
      expect(client).toMatchObject({ client_code: 'NEW', name: 'NEW' });
      const product = (tx.product.create.mock.calls[0][0] as { data: { product_type: string } }).data;
      expect(product.product_type).toBe('internet');
      // A created product must NEVER get a billing rate — the two rate streams stay separate (#3).
      expect(tx.clientBillingRate.create).not.toHaveBeenCalled();
    });

    it('creates NOTHING when the batch was staged without the flag', async () => {
      const { service, prisma, tx } = make();
      tx.client.findUnique.mockResolvedValue(null);
      prisma.importBatch.findUnique.mockResolvedValue(
        stagedBatch({ source_type: 'master_migration', import_type: 'sales', client_id: null, create_missing: false, import_rows: [historicalRow()] }),
      );
      await expect(service.commit('b1', user)).rejects.toBeTruthy(); // the row's client does not exist
      expect(tx.client.create).not.toHaveBeenCalled();
      expect(tx.rep.create).not.toHaveBeenCalled();
    });

    it('is REFUSED for live sales — invented master data must never reach the engine', async () => {
      const { service } = make();
      const file = { buffer: Buffer.from('x'), originalname: 'x.csv', mimetype: 'text/csv', size: 1 };
      await expect(
        service.preview(file, { source_type: 'sales_entry', import_type: 'sales', create_missing: true } as never),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });
  });

  it('an opening-holdback batch staged before holdback was removed cannot be committed (422)', async () => {
    const { service, prisma } = make();
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        source_type: 'balance_migration',
        import_type: 'holdback',
        client_id: null,
        import_rows: [{ id: 'r1', match_status: 'matched', mapped_data: { rep_code: 'RW-D-0001', amount_held: '993.00' } }],
      }),
    );
    await expect(service.commit('b1', user)).rejects.toThrow(/no longer supported/);
  });
});

describe('client meeting 2026-11-16 — duplicates, province, blank rows', () => {
  const liveRow = { client_code: 'VF', rep_code: 'RW-D-0001', product_types: 'internet', sale_date: '2026-07-06', customer_name: 'Jane Doe' };

  it('a "validated" live row whose sale was created as a possible duplicate is NOT validated, and approvers are told', async () => {
    const { service, prisma, sales } = make();
    sales.createWithinTx.mockResolvedValue({ id: 'sale-L', duplicate_of_sale_id: 'orig' });
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({ source_type: 'sales_entry', client_id: null, import_rows: [{ id: 'r1', match_status: 'matched', mapped_data: { ...liveRow, status: 'validated' }, matched_entity_id: 'sale-L' }] }),
    );
    await service.commit('b1', user);
    expect(sales.validateWithinTx).not.toHaveBeenCalled();
    expect(sales.notifyDuplicateFlagged).toHaveBeenCalledWith(['sale-L']);
  });

  it('normalises a full province name to its code at commit; unknown text is kept', async () => {
    const run = async (province: string) => {
      const { service, prisma, sales } = make();
      prisma.importBatch.findUnique.mockResolvedValue(
        stagedBatch({ source_type: 'sales_entry', client_id: null, import_rows: [{ id: 'r1', match_status: 'matched', mapped_data: { ...liveRow, province_state: province } }] }),
      );
      await service.commit('b1', user);
      return (sales.createWithinTx.mock.calls[0][1] as { province_state: string }).province_state;
    };
    expect(await run('Manitoba')).toBe('MB');
    expect(await run('Somewhere')).toBe('Somewhere');
  });

  it('accept_duplicate turns a duplicate live row into matched (approver only)', async () => {
    const approver = { ...user, permissions: new Set(['import:approve']) };
    const { service, prisma, tx } = make();
    prisma.client.findMany.mockResolvedValue([{ id: 'c1', client_code: 'VF' }]);
    prisma.rep.findMany.mockResolvedValue([{ rep_code: 'RW-D-0001', external_code: null }]);
    prisma.product.findMany.mockResolvedValue([{ client_id: 'c1', product_type: 'internet' }]);
    prisma.sale.findMany.mockResolvedValue([{ client_id: 'c1', mpu_id: 'M1', sale_code: 'ORIG' }]);
    const batch = stagedBatch({
      source_type: 'sales_entry',
      client_id: null,
      import_rows: [{ id: 'r1', row_number: 1, match_status: 'duplicate', mapped_data: { ...liveRow, mpu_id: 'M1' } }],
    });
    prisma.importBatch.findUnique.mockResolvedValue(batch);

    await expect(
      service.reconcile('b1', { resolutions: [{ row_id: 'r1', action: 'accept_duplicate' } as never] }, user),
    ).rejects.toMatchObject({ status: 403 });

    await service.reconcile('b1', { resolutions: [{ row_id: 'r1', action: 'accept_duplicate' } as never] }, approver);
    const data = (tx.importRow.update.mock.calls[0][0] as { data: { match_status: string; issue: string; mapped_data: Record<string, unknown> } }).data;
    expect(data.match_status).toBe('matched');
    expect(data.issue).toMatch(/possible duplicate/);
    expect(data.mapped_data.accept_duplicate).toBe('true');
  });

  it('a client-report row matching a held duplicate is an error, not a mid-commit throw', async () => {
    const { service, prisma } = make([{ 'MPU #': 'A' }], ['MPU #']);
    prisma.sale.findMany
      .mockResolvedValueOnce([{ id: 'sale-A', mpu_id: 'A' }])
      .mockResolvedValueOnce([{ id: 'sale-A', sale_code: 'S-A', duplicate_of_sale_id: 'orig', duplicate_approved_at: null }]);
    await service.stage(file, { source_type: 'client_report', import_type: 'sales', client_id: 'c1' } as never, user);
    const rows = (prisma.importBatch.create.mock.calls[0][0] as { data: { import_rows: { create: { match_status: string; issue: string }[] } } }).data.import_rows.create;
    expect(rows[0].match_status).toBe('error');
    expect(rows[0].issue).toBe('MPU ID: matches sale S-A, a possible duplicate waiting for review. Approve it under Sales, Needs review, then re-check this import.');
  });

  it('a "Total" footer row is not staged', async () => {
    const { service, prisma } = make([{ 'MPU #': 'A' }, { 'MPU #': 'Grand Total' }], ['MPU #']);
    prisma.sale.findMany.mockResolvedValueOnce([{ id: 'sale-A', mpu_id: 'A' }]);
    await service.stage(file, { source_type: 'client_report', import_type: 'sales', client_id: 'c1' } as never, user);
    const data = (prisma.importBatch.create.mock.calls[0][0] as { data: { total_rows: number } }).data;
    expect(data.total_rows).toBe(1);
  });
});

describe('ImportService.reconcile / remap', () => {
  it('a manual match sets matched_entity_id and recomputes counts', async () => {
    const { service, prisma, tx } = make();
    prisma.importBatch.findUnique.mockResolvedValue(stagedBatch({ import_rows: [{ id: 'r1', match_status: 'unmatched', mapped_data: { mpu_id: 'B' } }] }));
    tx.importRow.findMany.mockResolvedValue([{ match_status: 'matched' }]);
    await service.reconcile('b1', { resolutions: [{ row_id: 'r1', action: 'match', matched_entity_id: 'sale-B' } as never] }, user);
    expect(tx.importRow.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ match_status: 'matched', matched_entity_id: 'sale-B' }) }));
    expect(tx.importBatch.update).toHaveBeenCalled();
  });

  it('remap re-applies a new mapping to the stored raw_data + re-classifies', async () => {
    const { service, prisma, tx } = make();
    prisma.sale.findMany.mockResolvedValue([{ id: 'sale-A', mpu_id: 'A' }]);
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({ import_rows: [{ id: 'r1', match_status: 'error', raw_data: { 'House ID': 'A' }, mapped_data: {} }] }),
    );
    await service.remap('b1', { mapping_json: { mpu_id: 'House ID' } }, user);
    expect(tx.importRow.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ match_status: 'matched', matched_entity_id: 'sale-A' }) }),
    );
  });
});

// ── Back-dated REP-stream config migration (km rates · rep rates) ────────
// The live services reject a past `effective_from` (422) to protect closed periods (#10). These targets
// are the audited way to load history, mirroring the existing billing-rate handler. The guard itself is
// asserted still-intact in km-rate.service.spec.ts and tier-schedule.service.spec.ts.
// — docs/claude-code/04-backdate-import.md
describe('ImportService — back-dated config migration (#10)', () => {
  const PAST = '2020-03-15'; // comfortably before any "today" this suite could run at

  const stagedConfig = (importType: string, mapped: Record<string, unknown>) =>
    stagedBatch({
      source_type: 'master_migration',
      import_type: importType,
      client_id: null,
      matched_rows: 1,
      import_rows: [{ id: 'r1', match_status: 'matched', matched_entity_id: null, mapped_data: mapped }],
    });

  it('writes a BACK-DATED km rate — the date the live service would have refused', async () => {
    const { service, prisma, tx } = make();
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedConfig('km_rates', { stream: 'rep', rate_per_km: '0.45', effective_from: PAST, client_code: null }),
    );
    await service.commit('b1', user);
    const data = (tx.kmRateConfig.create.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.stream).toBe('rep');
    expect(data.rate_per_km).toBe('0.45'); // exact decimal STRING, never a float (#1)
    expect((data.effective_from as Date).toISOString().slice(0, 10)).toBe(PAST);
    expect(data.client_id).toBeNull(); // blank client_code = the global default scope

    // ROUND TRIP — the packet's real requirement is not "a row was written" but "an expense that predates
    // today can now be priced". Feed exactly what the handler wrote to the SAME pure selector the km
    // submit path uses: a trip dated after the imported effective_from resolves to the imported rate.
    const written = { id: 'km-1', client_id: data.client_id as string | null, rate_per_km: data.rate_per_km as string, effective_from: data.effective_from as Date, effective_to: null };
    expect(selectKmRate([written], null, new Date('2020-06-01T00:00:00Z'))).toBe('0.45');
    // …and a date BEFORE it still resolves to nothing, so an import can't retroactively price everything.
    expect(selectKmRate([written], null, new Date('2019-12-31T00:00:00Z'))).toBeNull();
  });

  it('scopes a km rate to a client when the row names one, and keeps the two streams separate (#3)', async () => {
    const { service, prisma, tx } = make();
    prisma.client.findMany.mockResolvedValue([{ id: 'c1', client_code: 'VF' }]); // what the commit re-check reads
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedConfig('km_rates', { stream: 'client_bill', rate_per_km: '0.50', effective_from: PAST, client_code: 'VF' }),
    );
    await service.commit('b1', user);
    const data = (tx.kmRateConfig.create.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.client_id).toBe('c1');
    expect(data.stream).toBe('client_bill');
    // The REP stream is untouched by a client_bill row — they are separate rows on separate scopes.
    expect(tx.kmRateConfig.create).toHaveBeenCalledTimes(1);
  });

  it('writes a BACK-DATED commission flat rate against an existing catalogue type', async () => {
    const { service, prisma, tx } = make();
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedConfig('commission_flat_rates', { product_type: 'tv', amount: '30.00', effective_from: PAST, client_code: null }),
    );
    await service.commit('b1', user);
    const data = (tx.commissionFlatRate.create.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.product_type).toBe('tv');
    expect(data.amount).toBe('30.00'); // exact decimal STRING (#1)
    expect((data.effective_from as Date).toISOString().slice(0, 10)).toBe(PAST);
  });

  it('never invents a product type — an unknown key rolls the whole batch back (§14 rule 7)', async () => {
    const { service, prisma, tx } = make();
    tx.productTypeCatalogue.findUnique.mockResolvedValue(null);
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedConfig('commission_flat_rates', { product_type: 'parking', amount: '30.00', effective_from: PAST, client_code: null }),
    );
    // Caught by the re-check before anything is written (2026-12-12): the row names the unknown type.
    const err = await service.commit('b1', user).catch((e: unknown) => e);
    const body = (err as { getResponse: () => { rows: { issue: string }[] } }).getResponse();
    expect(body.rows[0].issue).toMatch(/parking/i);
    expect(tx.commissionFlatRate.create).not.toHaveBeenCalled();
  });

  it('a tier-schedule import is no longer supported (no tiers since 2026-11-13)', async () => {
    const { service } = make([{ Tiers: '0-6:110', 'Effective from': '2020-03-15' }], ['Tiers', 'Effective from']);
    await expect(
      service.stage(file, { source_type: 'master_migration', import_type: 'commission_tiers' } as never, user),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('rejects create_missing on a config target — it is a historical-sales-only affordance', async () => {
    const { service } = make([{}], []);
    await expect(
      service.stage(file, { source_type: 'master_migration', import_type: 'km_rates', create_missing: true } as never, user),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });
});

describe('LIVE sales from a VF/CTI bill sheet (2026-11-28)', () => {
  const headers = ['Sale Date', 'Agent ID', 'Agent  Name', "Customer's First Name", "Customer's Last Name", 'Address', 'Channel', 'Product', 'Internet', 'TV', 'Home Phone', 'Type'];
  const row = (over: Record<string, unknown> = {}) => ({
    'Sale Date': '10/27/2026', 'Agent ID': 'Redwave34', 'Agent  Name': 'Asif', "Customer's First Name": 'Garry', "Customer's Last Name": 'Dyck',
    Address: '2-159 1st Ave NW, Carman, MB R0G 0J0', Channel: 'VF', Product: 'Fibre 1gig/2.5gig', Internet: 'TRUE', TV: 'TRUE', 'Home Phone': 'FALSE', Type: 'MDU', ...over,
  });
  const arrange = (rows: Record<string, unknown>[]) => {
    const h = make(rows, headers);
    h.prisma.client.findMany.mockResolvedValue([{ id: 'c1', client_code: 'VF' }]);
    h.prisma.rep.findMany.mockResolvedValue([{ rep_code: 'RW034', external_code: 'REDWAVE34' }]);
    h.prisma.product.findMany.mockResolvedValue([
      { client_id: 'c1', product_type: 'internet', name: 'Fibre 150mb/300mb' },
      { client_id: 'c1', product_type: 'internet', name: 'Fibre 1gig/2.5gig' },
      { client_id: 'c1', product_type: 'tv', name: 'TV' },
    ]);
    return h;
  };
  const stagedRows = (prisma: { importBatch: { create: jest.Mock } }) =>
    (prisma.importBatch.create.mock.calls[0][0] as { data: { import_rows: { create: Array<{ match_status: string; issue: string | null; mapped_data: Record<string, unknown> }> } } }).data.import_rows.create;

  it('maps Channel to the client, splits the address, reads the type flags, and keeps the rep out of the customer name', async () => {
    const { service, prisma } = arrange([row()]);
    await service.stage({ buffer: Buffer.from(''), originalname: 'vf.csv', mimetype: 'text/csv', size: 1 } as never, { source_type: 'sales_entry', import_type: 'sales' } as never, user);
    const [r] = stagedRows(prisma);
    expect(r.match_status).toBe('matched');
    expect(r.mapped_data).toMatchObject({
      client_code: 'VF',
      customer_first_name: 'Garry',
      customer_last_name: 'Dyck',
      street: '2-159 1st Ave NW',
      city: 'Carman',
      province_state: 'MB',
      postal_code: 'R0G 0J0',
      product_name: 'Fibre 1gig/2.5gig',
    });
    expect(r.mapped_data.customer_name ?? null).toBeNull(); // not "Asif"
    expect(String(r.mapped_data.product_types).split(',').sort()).toEqual(['internet', 'tv']); // flags, not "MDU"
  });

  const stageVf = (service: ImportService) =>
    service.stage({ buffer: Buffer.from(''), originalname: 'vf.csv', mimetype: 'text/csv', size: 1 } as never, { source_type: 'sales_entry', import_type: 'sales' } as never, user);

  it('an unknown plan is IMPORTED with the default product and a warning (2026-11-30)', async () => {
    const { service, prisma } = arrange([row({ Product: 'Fibre 9gig' })]);
    await stageVf(service);
    const [r] = stagedRows(prisma);
    expect(r.match_status).toBe('matched');
    expect(r.issue).toMatch(/Product: "Fibre 9gig" is not one of VF's products, so the default product was used\./);
    expect(r.mapped_data.product_name ?? null).toBeNull();
    expect(r.mapped_data.__import_warnings).toHaveLength(1);
  });

  it('a TV the client has no product for is left off, and the sale still imports', async () => {
    const { service, prisma } = arrange([row()]);
    prisma.product.findMany.mockResolvedValue([{ client_id: 'c1', product_type: 'internet', name: 'Fibre 1gig/2.5gig' }]);
    await stageVf(service);
    const [r] = stagedRows(prisma);
    expect(r.match_status).toBe('matched');
    expect(r.mapped_data.product_types).toBe('internet');
    expect(r.issue).toMatch(/VF has no tv product, so tv was left off this sale/);
  });

  // Missing required values go on stand-ins with a warning, never skip the row (Naimur, 2026-11-30).
  const withPlaceholders = (rows: Record<string, unknown>[]) => {
    const h = arrange(rows);
    h.prisma.client.findUnique.mockResolvedValue({ id: 'c-unassigned' });
    h.prisma.rep.findUnique.mockResolvedValue({ status: 'active' });
    return h;
  };

  it('an unknown rep is imported on the Unassigned rep, with a warning saying so', async () => {
    const { service, prisma } = withPlaceholders([row({ 'Agent ID': 'Redwave63' })]);
    await stageVf(service);
    const [r] = stagedRows(prisma);
    expect(r.match_status).toBe('matched');
    expect(r.mapped_data.rep_code).toBe('UNASSIGNED');
    expect(r.issue).toMatch(/Rep: "REDWAVE63" was not found among active reps, so the sale was assigned to Unassigned./);
  });

  it('an unknown client is imported on the Unassigned client with no products', async () => {
    const { service, prisma } = withPlaceholders([row({ Channel: 'ZZ' })]);
    await stageVf(service);
    const [r] = stagedRows(prisma);
    expect(r.match_status).toBe('matched');
    expect(r.mapped_data.client_code).toBe('UNASSIGNED');
    expect(r.mapped_data.product_types ?? null).toBeNull();
    expect(r.issue).toMatch(/Client: "ZZ" was not found, so the sale was put under Unassigned client with no products./);
  });

  it("a missing sale date becomes today's date, a missing customer \"(no name)\", both with warnings", async () => {
    const { service, prisma } = withPlaceholders([row({ 'Sale Date': '', "Customer's First Name": '', "Customer's Last Name": '' })]);
    await stageVf(service);
    const [r] = stagedRows(prisma);
    expect(r.match_status).toBe('matched');
    expect(r.mapped_data.sale_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.mapped_data.customer_name).toBe('(no name)');
    expect(r.issue).toMatch(/Sale date: missing, so today's date was used./);
    expect(r.issue).toMatch(/Customer: missing./);
  });

  it('without the seeded placeholders an unknown rep still errors (never a silent pick)', async () => {
    const { service, prisma } = arrange([row({ 'Agent ID': 'Redwave63' })]);
    await stageVf(service);
    const [r] = stagedRows(prisma);
    expect(r.match_status).toBe('error');
  });

  it('a row with no internet is IMPORTED with a warning (Naimur, 2026-11-30)', async () => {
    const { service, prisma } = arrange([row({ Product: 'Drop permit', Internet: 'FALSE', TV: 'FALSE' })]);
    await stageVf(service);
    const [r] = stagedRows(prisma);
    expect(r.match_status).toBe('matched');
    expect(r.issue).toMatch(/Product types: no product on this sale could be imported/);
  });
});

describe('LIVE sales commit uses the NAMED product (2026-11-28)', () => {
  it('attaches the plan the sheet names, not the first internet product of the client', async () => {
    const { service, prisma, tx, sales } = make();
    (tx.product as Record<string, jest.Mock>).findMany = jest.fn().mockResolvedValue([
      { id: 'p-150', product_type: 'internet', name: 'Fibre 150mb/300mb' },
      { id: 'p-1g', product_type: 'internet', name: 'Fibre 1gig/2.5gig' },
    ]);
    tx.product.findFirst.mockResolvedValue({ id: 'p-tv' }); // TV has no named product → first of its type
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        source_type: 'sales_entry',
        client_id: null,
        import_rows: [{ id: 'r1', match_status: 'matched', mapped_data: { client_code: 'VF', rep_code: 'RW034', product_types: 'internet,tv', product_name: 'fibre 1GIG / 2.5gig', sale_date: '2026-10-27', customer_first_name: 'Garry', customer_last_name: 'Dyck' } }],
      }),
    );
    await service.commit('b1', user);
    const dto = sales.createWithinTx.mock.calls[0][1] as { items: { product_id: string }[] };
    expect(dto.items.map((i) => i.product_id)).toEqual(['p-1g', 'p-tv']);
  });
});

describe('LIVE sales from a sales-app "sold report" (NLF, 2026-11-28)', () => {
  const headers = ['Workspace', 'Rep', 'Date and Time', 'Outcome', 'First Name', 'Last Name', 'Phone', 'Address', 'Unit No', 'Internet Speed', 'TV Add-on', 'TV Package', 'Home Phone Add-on', 'Competitor Product (old)'];
  const row = (over: Record<string, unknown> = {}) => ({
    Workspace: 'Northern Lights Fiber - Redwave', Rep: 'Rahman Shifat', 'Date and Time': '2026-11-17', Outcome: 'Sale Completed',
    'First Name': 'Scott', 'Last Name': 'Yarmuch', Phone: '(780) 581-0891', Address: '5239 66 ST, VERMILION, Alberta', 'Unit No': '',
    'Internet Speed': 'Aurora 500 (500 Mbps)', 'TV Add-on': 'Yes', 'TV Package': 'Core', 'Home Phone Add-on': 'No', 'Competitor Product (old)': 'Internet + TV', ...over,
  });
  type Rep = { rep_code: string; external_code: string | null; full_name: string };
  const arrange = (rows: Record<string, unknown>[], reps: Rep[] = [{ rep_code: 'RW004', external_code: 'REDWAVE04', full_name: 'Md Shahidur Rahman Shifat' }]) => {
    const h = make(rows, headers);
    h.prisma.client.findMany.mockResolvedValue([{ id: 'c-nlf', client_code: 'NLF', name: 'Northern Lights Fiber' }]);
    h.prisma.rep.findMany.mockResolvedValue(reps.map((r) => ({ ...r, status: 'active' })));
    h.prisma.product.findMany.mockResolvedValue([
      { client_id: 'c-nlf', product_type: 'internet', name: 'Aurora 500 (500 Mbps)' },
      { client_id: 'c-nlf', product_type: 'tv', name: 'TV' },
    ]);
    return h;
  };
  const stage = (service: ImportService) =>
    service.stage({ buffer: Buffer.from(''), originalname: 'sold.xlsx', mimetype: 'x', size: 1 } as never, { source_type: 'sales_entry', import_type: 'sales' } as never, user);
  const staged = (prisma: { importBatch: { create: jest.Mock } }) =>
    (prisma.importBatch.create.mock.calls[0][0] as { data: { import_rows: { create: Array<{ match_status: string; issue: string | null; mapped_data: Record<string, unknown> }> } } }).data.import_rows.create;

  it('resolves the workspace and the rep by name, reads the add-on columns, and says which rep it matched', async () => {
    const { service, prisma } = arrange([row()]);
    await stage(service);
    const [r] = staged(prisma);
    expect(r.match_status).toBe('matched');
    expect(r.mapped_data).toMatchObject({ client_code: 'NLF', rep_code: 'RW004', city: 'VERMILION', province_state: 'AB' });
    expect(String(r.mapped_data.product_types).split(',').sort()).toEqual(['internet', 'tv']); // not "Internet + TV" from the competitor column
    expect(r.issue).toMatch(/Rep matched by name: Md Shahidur Rahman Shifat \(RW004\)/);
  });

  it('an ambiguous rep name is an error naming the candidates, never a pick', async () => {
    const { service, prisma } = arrange([row()], [
      { rep_code: 'RW004', external_code: null, full_name: 'Md Shahidur Rahman Shifat' },
      { rep_code: 'RW090', external_code: null, full_name: 'Rahman Shifat Khan' },
    ]);
    await stage(service);
    const [r] = staged(prisma);
    expect(r.match_status).toBe('error');
    expect(r.issue).toMatch(/matches more than one rep/);
  });
});

describe('ImportService.commit — partial commit (2026-11-30)', () => {
  const live = { client_code: 'VF', rep_code: 'RW-D-0001', product_types: 'internet', sale_date: '2026-07-06', customer_name: 'Jane Doe' };

  it('applies usable rows, holds a live duplicate, skips the rest with its reason kept', async () => {
    const { service, prisma, tx, sales } = make();
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        source_type: 'sales_entry',
        client_id: null,
        import_rows: [
          { id: 'ok', row_number: 1, match_status: 'matched', issue: null, mapped_data: live },
          { id: 'warn', row_number: 2, match_status: 'matched', issue: 'Product types: VF has no tv product, so tv was left off this sale. Add the product under Clients, then add it to the sale.', mapped_data: live },
          { id: 'dup', row_number: 3, match_status: 'duplicate', issue: 'MPU ID: M1 is already entered.', mapped_data: { ...live, mpu_id: 'M1' } },
          { id: 'bad', row_number: 4, match_status: 'error', issue: 'Rep: "Abdul Malak" was not found among active reps.', mapped_data: live },
        ],
      }),
    );
    await service.commit('b1', user);

    expect(sales.createWithinTx).toHaveBeenCalledTimes(3); // ok + warn + the held duplicate
    const updates = tx.importRow.update.mock.calls.map((c) => c[0] as { where: { id: string }; data: Record<string, unknown> });
    expect(updates.find((u) => u.where.id === 'bad')?.data).toEqual({ match_status: 'ignored' }); // issue kept
    expect(String(updates.find((u) => u.where.id === 'dup')?.data.issue)).toMatch(/held in Sales, Needs review/);
    expect(tx.importBatch.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'committed' }) }));
  });

  it('refuses only when nothing at all can be imported, saying why', async () => {
    const { service, prisma } = make();
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({ source_type: 'sales_entry', client_id: null, import_rows: [{ id: 'bad', row_number: 1, match_status: 'error', issue: 'x', mapped_data: live }] }),
    );
    await expect(service.commit('b1', user)).rejects.toThrow(/Nothing in this file can be imported/);
  });
});

describe('ImportService.importSingleRow — fix and import one skipped row (2026-11-30)', () => {
  const live = { client_code: 'VF', rep_code: 'REDWAVE63', product_types: 'internet', sale_date: '2026-11-24', customer_name: 'Christy Barlund' };
  const committed = (row: Record<string, unknown>) =>
    stagedBatch({ status: 'committed', source_type: 'sales_entry', client_id: null, import_rows: [{ id: 'r1', row_number: 1, ...row }] });
  const arrangeLive = (repKnown: boolean) => {
    const h = make();
    h.prisma.client.findMany.mockResolvedValue([{ id: 'c1', client_code: 'VF', name: 'Valley Fiber' }]);
    h.prisma.rep.findMany.mockResolvedValue(repKnown ? [{ rep_code: 'RW063', external_code: 'REDWAVE63', full_name: 'New Rep', status: 'active' }] : []);
    h.prisma.product.findMany.mockResolvedValue([{ client_id: 'c1', product_type: 'internet', name: 'Fibre' }]);
    (h.prisma as Record<string, unknown>).importRow = { update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'r1', row_number: 1, ...data })) };
    h.tx.importRow.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'r1', row_number: 1, ...data }));
    return h;
  };

  it('imports the row once the setup is fixed (e.g. the partner code now exists)', async () => {
    const { service, prisma, tx, sales } = arrangeLive(true);
    prisma.importBatch.findUnique.mockResolvedValue(committed({ match_status: 'ignored', issue: 'Rep: "REDWAVE63" was not found.', mapped_data: live }));
    const res = await service.importSingleRow('b1', 'r1', {}, user);
    expect(res.imported).toBe(true);
    expect(sales.createWithinTx).toHaveBeenCalledTimes(1);
    expect(tx.importRow.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ match_status: 'matched', matched_entity_id: 'sale-L' }) }));
  });

  it('keeps the edits and returns the new reason when it still misses something', async () => {
    const { service, prisma, sales } = arrangeLive(false);
    prisma.importBatch.findUnique.mockResolvedValue(committed({ match_status: 'ignored', issue: 'x', mapped_data: live }));
    const res = await service.importSingleRow('b1', 'r1', { mapped_data: { customer_name: 'Christy B.' } }, user);
    expect(res.imported).toBe(false);
    expect(res.row.issue).toMatch(/^Rep: "REDWAVE63" was not found among active reps/);
    expect(sales.createWithinTx).not.toHaveBeenCalled();
  });

  it('never imports a row twice, and only works on a committed import', async () => {
    const { service, prisma } = arrangeLive(true);
    prisma.importBatch.findUnique.mockResolvedValue(committed({ match_status: 'matched', mapped_data: live }));
    await expect(service.importSingleRow('b1', 'r1', {}, user)).rejects.toThrow(/already imported/);
    prisma.importBatch.findUnique.mockResolvedValue(stagedBatch({ source_type: 'sales_entry', import_rows: [{ id: 'r1', row_number: 1, match_status: 'error', mapped_data: live }] }));
    await expect(service.importSingleRow('b1', 'r1', {}, user)).rejects.toThrow(/not committed yet/);
  });
});

describe('ImportService.errorReport — re-importable, includes rows skipped at commit (2026-11-30)', () => {
  it('lists skipped rows with their reason and one column per value', async () => {
    const { service, prisma } = make();
    prisma.importBatch.findUnique.mockResolvedValue(
      stagedBatch({
        status: 'committed',
        import_rows: [
          { id: 'a', row_number: 1, match_status: 'matched', issue: null, mapped_data: { customer_name: 'Brooke Peden', rep_code: 'REDWAVE23' } },
          { id: 'b', row_number: 2, match_status: 'ignored', issue: 'Rep: "REDWAVE63" was not found among active reps.', mapped_data: { customer_name: 'Christy Barlund', rep_code: 'REDWAVE63', street: '—', __import_warnings: [] } },
        ],
      }),
    );
    const csv = await service.errorReport('b1');
    const [header, line, ...rest] = csv.split('\r\n');
    expect(header).toBe('row_number,reason,customer_name,rep_code,street');
    expect(line).toBe('2,"Rep: ""REDWAVE63"" was not found among active reps.",Christy Barlund,REDWAVE63,');
    expect(rest).toHaveLength(0); // the imported row is not in it
  });
});
