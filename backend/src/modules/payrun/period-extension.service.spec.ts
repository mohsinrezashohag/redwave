import { PeriodExtensionService } from './period-extension.service';

function harness(lastPay: { period_number: number; end_date: Date } | null) {
  const prisma = {
    payPeriod: {
      findFirst: jest.fn().mockResolvedValue(lastPay),
      createMany: jest.fn().mockImplementation(({ data }: { data: unknown[] }) => Promise.resolve({ count: data.length })),
    },
    billingPeriod: { findFirst: jest.fn(), createMany: jest.fn() },
  };
  const configs = { shapeFor: jest.fn().mockResolvedValue({ anchorDate: '2026-01-04', lengthDays: 14, paydayOffsetDays: 13 }) };
  const service = new PeriodExtensionService(prisma as never, configs as never);
  return { prisma, service };
}

describe('PeriodExtensionService.extend', () => {
  it('creates the missing 2027 pay periods, open, without touching existing ones', async () => {
    const { prisma, service } = harness({ period_number: 26, end_date: new Date('2027-01-02T00:00:00.000Z') });
    const added = await service.extend('pay', '2026-12-25');
    expect(added).toBe(26);
    const { data, skipDuplicates } = prisma.payPeriod.createMany.mock.calls[0][0];
    expect(skipDuplicates).toBe(true);
    expect(data[0]).toMatchObject({ period_number: 27, status: 'open' });
    expect(data[0].start_date.toISOString()).toBe('2027-01-03T00:00:00.000Z');
  });

  it('writes nothing when the calendar already reaches a year ahead', async () => {
    const { prisma, service } = harness({ period_number: 60, end_date: new Date('2028-04-22T00:00:00.000Z') });
    expect(await service.extend('pay', '2026-12-25')).toBe(0);
    expect(prisma.payPeriod.createMany).not.toHaveBeenCalled();
  });
});
