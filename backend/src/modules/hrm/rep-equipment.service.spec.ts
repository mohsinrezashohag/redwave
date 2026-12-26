import { ConflictException, NotFoundException } from '@nestjs/common';
import { RepEquipmentService } from './rep-equipment.service';

const eq = (overrides: Record<string, unknown> = {}) => ({
  id: 'e1',
  equipment_type: 'iPad',
  identifier: 'SN-1',
  deposit_amount: { toString: () => '250.00' }, // Prisma Decimal-like
  assigned_date: new Date('2026-01-15T00:00:00.000Z'),
  rep_id: 'r1',
  returned_date: null,
  status: 'assigned',
  file_path: null,
  deleted_at: null,
  deleted_by: null,
  ...overrides,
});

function make() {
  const prisma = {
    rep: { findUnique: jest.fn().mockResolvedValue({ id: 'r1' }) },
    repEquipment: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const files = { claim: jest.fn().mockResolvedValue({}) };
  const storage = {
    signedUrl: jest.fn().mockResolvedValue('https://signed/url'),
    remove: jest.fn().mockResolvedValue(true),
  };
  const service = new RepEquipmentService(prisma as never, audit as never, files as never, storage as never);
  return { service, prisma, audit, files, storage };
}

const actor = { id: 'actor', isSuperAdmin: false, permissions: new Set(['hrm:edit']) } as never;

describe('RepEquipmentService (HRM-006)', () => {
  it('assign passes deposit_amount as the exact decimal STRING and sets status assigned', async () => {
    const { service, prisma } = make();
    prisma.repEquipment.create.mockResolvedValue(eq());
    await service.assign(
      'r1',
      {
        equipment_type: 'iPad',
        identifier: 'SN-1',
        deposit_amount: '250.00',
        assigned_date: '2026-01-15',
      },
      actor,
    );
    const arg = prisma.repEquipment.create.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.deposit_amount).toBe('250.00');
    expect(typeof arg.data.deposit_amount).toBe('string'); // exact decimal, not a float
    expect(arg.data.status).toBe('assigned');
  });

  it('transition to returned sets the returned_date', async () => {
    const { service, prisma } = make();
    prisma.repEquipment.findFirst.mockResolvedValue(eq());
    prisma.repEquipment.update.mockResolvedValue(
      eq({ status: 'returned', returned_date: new Date('2026-06-30T00:00:00.000Z') }),
    );
    await service.update('e1', { status: 'returned', returned_date: '2026-06-30' }, actor);
    const arg = prisma.repEquipment.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.status).toBe('returned');
    expect(arg.data.returned_date).toBeInstanceOf(Date);
  });

  it('transition to withheld does not force a returned_date', async () => {
    const { service, prisma } = make();
    prisma.repEquipment.findFirst.mockResolvedValue(eq());
    prisma.repEquipment.update.mockResolvedValue(eq({ status: 'withheld' }));
    await service.update('e1', { status: 'withheld' }, actor);
    const arg = prisma.repEquipment.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.status).toBe('withheld');
    expect(arg.data.returned_date).toBeUndefined();
  });

  it('never returns the storage path or the bin columns; says whether a file is attached', async () => {
    const { service, prisma } = make();
    prisma.repEquipment.findMany.mockResolvedValue([eq({ file_path: 'assets/2026/12/a.jpg' }), eq({ id: 'e2' })]);
    const rows = await service.list('r1');
    expect(prisma.repEquipment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { rep_id: 'r1', deleted_at: null } }),
    );
    expect(rows[0]).not.toHaveProperty('file_path');
    expect(rows[0]).not.toHaveProperty('deleted_at');
    expect(rows.map((r) => r.has_file)).toEqual([true, false]);
  });

  it('claims an attached file as an asset upload of the caller', async () => {
    const { service, prisma, files } = make();
    prisma.repEquipment.create.mockResolvedValue(eq({ file_path: 'assets/2026/12/a.jpg' }));
    const out = await service.assign(
      'r1',
      { equipment_type: 'iPad', identifier: 'SN-1', deposit_amount: '0.00', assigned_date: '2026-01-15', file_path: 'assets/2026/12/a.jpg' },
      actor,
    );
    expect(files.claim).toHaveBeenCalledWith('assets/2026/12/a.jpg', actor, 'asset');
    expect(out.has_file).toBe(true);
  });

  it('a refused claim saves nothing', async () => {
    const { service, prisma, files } = make();
    files.claim.mockRejectedValue(new Error('Unknown asset file'));
    await expect(
      service.assign(
        'r1',
        { equipment_type: 'iPad', identifier: 'SN-1', deposit_amount: '0.00', assigned_date: '2026-01-15', file_path: 'receipts/x.jpg' },
        actor,
      ),
    ).rejects.toThrow(/Unknown asset file/);
    expect(prisma.repEquipment.create).not.toHaveBeenCalled();
  });

  it('edits details and replaces the file, freeing the old object after the save', async () => {
    const { service, prisma, files, storage } = make();
    prisma.repEquipment.findFirst.mockResolvedValue(eq({ file_path: 'assets/old.jpg' }));
    prisma.repEquipment.update.mockResolvedValue(eq({ identifier: 'SN-2', file_path: 'assets/new.jpg' }));
    await service.update('e1', { identifier: 'SN-2', deposit_amount: '25.50', file_path: 'assets/new.jpg' }, actor);
    const arg = prisma.repEquipment.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data).toMatchObject({ identifier: 'SN-2', deposit_amount: '25.50', file_path: 'assets/new.jpg' });
    expect(files.claim).toHaveBeenCalledWith('assets/new.jpg', actor, 'asset');
    expect(storage.remove).toHaveBeenCalledWith(['assets/old.jpg']);
  });

  it('a deleted asset cannot be edited', async () => {
    const { service, prisma } = make();
    prisma.repEquipment.findFirst.mockResolvedValue(null);
    await expect(service.update('e1', { status: 'returned' }, actor)).rejects.toThrow(NotFoundException);
  });

  it("opens the file through a signed URL, and only the rep's own asset on the rep's view", async () => {
    const { service, prisma, storage } = make();
    prisma.repEquipment.findFirst.mockResolvedValue({ equipment_type: 'iPad', identifier: 'SN-1', file_path: 'assets/a.jpg' });
    await expect(service.fileUrl('e1', 'r1')).resolves.toEqual({ url: 'https://signed/url', filename: 'iPad SN-1' });
    expect(prisma.repEquipment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'e1', deleted_at: null, rep_id: 'r1' } }),
    );
    expect(storage.signedUrl).toHaveBeenCalledWith('assets/a.jpg');
    prisma.repEquipment.findFirst.mockResolvedValue({ equipment_type: 'iPad', identifier: 'SN-1', file_path: null });
    await expect(service.fileUrl('e1')).rejects.toThrow(/No file/);
  });

  it('delete moves the asset to Recently deleted and is restorable for 30 days', async () => {
    const { service, prisma, audit } = make();
    prisma.repEquipment.findFirst.mockResolvedValue(eq());
    const out = await service.remove('e1', 'actor');
    const arg = prisma.repEquipment.update.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(arg.data.deleted_at).toBeInstanceOf(Date);
    expect(arg.data.deleted_by).toBe('actor');
    expect(out.success).toBe(true);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'delete' }));

    const deletedAt = new Date('2026-12-01T00:00:00.000Z');
    prisma.repEquipment.findFirst.mockResolvedValue(eq({ deleted_at: deletedAt }));
    prisma.repEquipment.update.mockResolvedValue(eq());
    await expect(service.restore('e1', 'actor', new Date('2026-12-20T00:00:00.000Z'))).resolves.toMatchObject({ id: 'e1' });
    await expect(service.restore('e1', 'actor', new Date('2027-01-05T00:00:00.000Z'))).rejects.toThrow(ConflictException);
  });
});
