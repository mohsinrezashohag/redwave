import { AuditService, auditRow } from './audit.service';

const ACTOR = '11111111-2222-4333-8444-555555555555';
const ROW = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

describe('auditRow: audit_log.entity_id is a UUID column', () => {
  it('passes a real record id through unchanged', () => {
    expect(auditRow({ actorId: ACTOR, entityType: 'reps', entityId: ROW, action: 'create', after: { a: 1 } })).toEqual({
      entity_id: ROW,
      after: { a: 1 },
    });
  });

  it('files a text key under the actor and keeps the key (a product type key used to fail the request)', () => {
    expect(
      auditRow({ actorId: ACTOR, entityType: 'product_type_catalogue', entityId: 'protection_plan', action: 'create', after: { label: 'Protection Plan' } }),
    ).toEqual({ entity_id: ACTOR, after: { label: 'Protection Plan', entity_key: 'protection_plan' } });
  });

  it('keeps the key even with no after payload, or a non-object one', () => {
    expect(auditRow({ actorId: ACTOR, entityType: 'pay_periods', entityId: '27', action: 'generate' }).after).toEqual({ entity_key: '27' });
    expect(auditRow({ actorId: ACTOR, entityType: 'x', entityId: 'k', action: 'y', after: [1, 2] }).after).toEqual({ entity_key: 'k', value: [1, 2] });
  });
});

describe('AuditService.log', () => {
  it('never sends a non-UUID to entity_id', async () => {
    const create = jest.fn().mockResolvedValue({});
    const service = new AuditService({ auditLog: { create } } as never);
    await service.log({ actorId: ACTOR, entityType: 'pay_periods', entityId: '27', action: 'generate', after: { kind: 'pay' } });
    expect(create.mock.calls[0][0].data).toMatchObject({ user_id: ACTOR, entity_id: ACTOR, after_json: { kind: 'pay', entity_key: '27' } });
  });
});
