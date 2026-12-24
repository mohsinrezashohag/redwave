/**
 * A draft commission report says how many sales in its window still wait for validation (2026-12-25):
 * the report pays only validated sales, so these would leave the rep short (CLAUDE §1).
 */
import { PayRunService } from './pay-run.service';
import { CommissionEngineService } from '../engine/commission-engine.service';
import { ZeroClawbackTotalProvider } from './seams/clawback-total.provider';
import { AuthUser } from '../../common/rbac/auth-user.type';

function make(scope: { level: string; repIds?: string[] }) {
  const prisma = { sale: { count: jest.fn(async () => 4) } };
  const service = new PayRunService(
    prisma as never,
    { log: jest.fn() } as never,
    { getRepScope: jest.fn(async () => scope) } as never,
    {} as never,
    new CommissionEngineService(),
    {} as never,
    new ZeroClawbackTotalProvider(),
    { emit: jest.fn(), emitMany: jest.fn(), emitRole: jest.fn() } as never,
  );
  const count = (w: Record<string, unknown>) =>
    (service as unknown as { salesAwaitingValidation: (w: unknown, u: AuthUser) => Promise<number> }).salesAwaitingValidation(
      { from: new Date('2026-12-01'), to: new Date('2026-12-14'), clientId: null, repId: null, ...w },
      { id: 'u1' } as AuthUser,
    );
  return { prisma, count };
}

describe('PayRunService — sales awaiting validation in a draft window', () => {
  it('counts entered sales in the window, the Unassigned rep excluded', async () => {
    const { prisma, count } = make({ level: 'all' });
    expect(await count({ clientId: 'c1' })).toBe(4);
    expect(prisma.sale.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ status: 'entered', client_id: 'c1', sale_date: expect.any(Object), rep: expect.any(Object) }),
    });
  });

  it('a manager counts only their roster', async () => {
    const { prisma, count } = make({ level: 'roster', repIds: ['r1', 'r2'] });
    await count({});
    expect(prisma.sale.count).toHaveBeenCalledWith({ where: expect.objectContaining({ rep_id: { in: ['r1', 'r2'] } }) });
  });

  it('a one-rep report outside the caller’s roster counts nothing', async () => {
    const { prisma, count } = make({ level: 'roster', repIds: ['r1'] });
    expect(await count({ repId: 'r9' })).toBe(0);
    expect(prisma.sale.count).not.toHaveBeenCalled();
  });
});
