/**
 * Saved field mappings (IMP-002): names are unique per source + client, an edit is audited with before/after,
 * and deleting a mapping that batches were staged with unlinks them first instead of failing on the FK.
 */
import { ConflictException, NotFoundException } from '@nestjs/common';
import { ImportService } from './import.service';

const user = { id: 'u1' } as never;
const stored = { id: 'm1', name: 'RF Now monthly', source_type: 'client_report', client_id: 'c1', mapping_json: { mpu_id: 'MPU #' } };

function make() {
  const tx = {
    importBatch: { updateMany: jest.fn().mockResolvedValue({ count: 3 }) },
    importFieldMapping: { delete: jest.fn().mockResolvedValue(stored) },
  };
  const prisma = {
    importFieldMapping: {
      findMany: jest.fn().mockResolvedValue([{ ...stored, _count: { import_batches: 2 } }]),
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(stored),
      create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'm2', ...data })),
      update: jest.fn().mockImplementation(async ({ data }) => ({ ...stored, ...data, _count: { import_batches: 2 } })),
    },
    $transaction: jest.fn().mockImplementation(async (cb: (t: typeof tx) => unknown) => cb(tx)),
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const service = new ImportService(prisma as never, audit as never, {} as never, {} as never, {} as never, {} as never);
  return { service, prisma, tx, audit };
}

describe('ImportService saved mappings', () => {
  it('lists with how many batches used each mapping', async () => {
    const { service } = make();
    const rows = await service.listMappings({});
    expect(rows[0]).toMatchObject({ id: 'm1', batch_count: 2 });
    expect(rows[0]).not.toHaveProperty('_count');
  });

  it('creates a mapping under a trimmed name', async () => {
    const { service, prisma } = make();
    const m = await service.createMapping({ name: '  VF weekly ', source_type: 'client_report' as never, mapping_json: {} }, user);
    expect(prisma.importFieldMapping.create.mock.calls[0][0].data.name).toBe('VF weekly');
    expect(m.batch_count).toBe(0);
  });

  it('refuses a second mapping with the same name (any case) for the same source and client', async () => {
    const { service, prisma } = make();
    prisma.importFieldMapping.findFirst.mockResolvedValue({ id: 'm1', name: 'RF Now monthly' });
    await expect(
      service.createMapping({ name: 'rf now MONTHLY', source_type: 'client_report' as never, client_id: 'c1', mapping_json: {} }, user),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.importFieldMapping.findFirst.mock.calls[0][0].where).toMatchObject({
      name: { equals: 'rf now MONTHLY', mode: 'insensitive' },
      source_type: 'client_report',
      client_id: 'c1',
    });
    expect(prisma.importFieldMapping.create).not.toHaveBeenCalled();
  });

  it('the 409 carries the existing mapping id so the screen can offer to replace it', async () => {
    const { service, prisma } = make();
    prisma.importFieldMapping.findFirst.mockResolvedValue({ id: 'm1', name: 'RF Now monthly' });
    const err = await service
      .createMapping({ name: 'RF Now monthly', source_type: 'client_report' as never, mapping_json: {} }, user)
      .catch((e: ConflictException) => e);
    expect((err as ConflictException).getResponse()).toMatchObject({ existing_id: 'm1' });
  });

  it('renames and re-maps, audited with before and after', async () => {
    const { service, prisma, audit } = make();
    const m = await service.updateMapping('m1', { name: 'RF weekly', mapping_json: { mpu_id: 'MPU' } }, user);
    expect(prisma.importFieldMapping.findFirst.mock.calls[0][0].where.id).toEqual({ not: 'm1' });
    expect(m).toMatchObject({ name: 'RF weekly', batch_count: 2 });
    expect(audit.log.mock.calls[0][0]).toMatchObject({
      action: 'edit',
      before: { name: 'RF Now monthly' },
      after: { name: 'RF weekly', mapping_json: { mpu_id: 'MPU' } },
    });
  });

  it('a rename only changing case does not clash with itself', async () => {
    const { service, prisma } = make();
    await service.updateMapping('m1', { name: 'rf now monthly' }, user);
    expect(prisma.importFieldMapping.findFirst).not.toHaveBeenCalled();
  });

  it('refuses a rename onto another mapping name', async () => {
    const { service, prisma } = make();
    prisma.importFieldMapping.findFirst.mockResolvedValue({ id: 'm9', name: 'VF weekly' });
    await expect(service.updateMapping('m1', { name: 'VF weekly' }, user)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.importFieldMapping.update).not.toHaveBeenCalled();
  });

  it('delete unlinks the batches staged with it, then deletes, in one transaction', async () => {
    const { service, tx, audit } = make();
    await expect(service.removeMapping('m1', user)).resolves.toEqual({ success: true });
    expect(tx.importBatch.updateMany).toHaveBeenCalledWith({ where: { field_mapping_id: 'm1' }, data: { field_mapping_id: null } });
    expect(tx.importFieldMapping.delete).toHaveBeenCalledWith({ where: { id: 'm1' } });
    expect(audit.log.mock.calls[0][0]).toMatchObject({ action: 'delete', before: { name: 'RF Now monthly', batches_unlinked: 3 } });
  });

  it('404s an unknown mapping on edit and delete', async () => {
    const { service, prisma, tx } = make();
    prisma.importFieldMapping.findUnique.mockResolvedValue(null);
    await expect(service.updateMapping('nope', { name: 'x' }, user)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.removeMapping('nope', user)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.importFieldMapping.delete).not.toHaveBeenCalled();
  });
});
