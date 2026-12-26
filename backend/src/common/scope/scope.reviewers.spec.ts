/** Who is told about a profile-change request: a contact change skips the field manager. — 2026-12-27 */
import { ScopeService } from './scope.service';

function make() {
  const prisma = {
    rep: { findUnique: jest.fn().mockResolvedValue({ field_manager_id: 'mgr-1' }) },
    user: { findMany: jest.fn().mockResolvedValue([{ id: 'adm-1' }, { id: 'sa-1' }]) },
  };
  return new ScopeService(prisma as never);
}

describe('ScopeService.reviewerUserIds', () => {
  it("a rep's ordinary change goes to their field manager and the admins", async () => {
    expect((await make().reviewerUserIds('u1')).sort()).toEqual(['adm-1', 'mgr-1', 'sa-1']);
  });

  it('a phone or email change goes to the admins only', async () => {
    expect((await make().reviewerUserIds('u1', { contactChange: true })).sort()).toEqual(['adm-1', 'sa-1']);
  });
});
