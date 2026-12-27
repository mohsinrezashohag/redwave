import { Prisma } from '@prisma/client';
import { HIDDEN_VALUE, redactCustomerContact, seesPrivateContact } from './private-contact';

describe('private contact details (2026-12-27)', () => {
  it('admins (Super Admin or hrm:edit) see them; managers and reps do not', () => {
    expect(seesPrivateContact({ isSuperAdmin: true, permissions: new Set() })).toBe(true);
    expect(seesPrivateContact({ isSuperAdmin: false, permissions: new Set(['hrm:edit']) })).toBe(true);
    expect(seesPrivateContact({ isSuperAdmin: false, permissions: new Set(['hrm:view', 'sales:approve']) })).toBe(false);
  });

  it('hides the customer phone on a sale, a page of sales and an edit request, and flags it', () => {
    const sale = { id: 's1', sale_code: 'X-1', customer_phone: '204 555 0100', amount: new Prisma.Decimal('1.50'), at: new Date(0) };
    const page = { data: [sale, { ...sale, id: 's2', customer_phone: null }], meta: { total: 2 } };
    const out = redactCustomerContact(page);
    expect(out.data[0]).toMatchObject({ customer_phone: null, customer_phone_hidden: true });
    expect(out.data[1]).toMatchObject({ customer_phone: null, customer_phone_hidden: false });
    // Decimals and dates pass through untouched; the input is not mutated.
    expect(out.data[0].amount).toBe(sale.amount);
    expect(out.data[0].at).toBe(sale.at);
    expect(sale.customer_phone).toBe('204 555 0100');

    const request = {
      changes: { customer_phone: '204 555 0199', street: '1 Main' },
      diff: [
        { field: 'customer_phone', label: 'Phone', before: '204 555 0100', after: '204 555 0199' },
        { field: 'street', label: 'Street', before: '2 Main', after: '1 Main' },
      ],
    };
    const r = redactCustomerContact(request);
    expect(r.changes).toEqual({ customer_phone: null, street: '1 Main' });
    expect(r.diff[0]).toMatchObject({ before: HIDDEN_VALUE, after: HIDDEN_VALUE });
    expect(r.diff[1]).toMatchObject({ before: '2 Main', after: '1 Main' });
  });

  it('hides the customer email the same way, with its own flag (2026-12-28)', () => {
    const sale = { id: 's1', sale_code: 'X-1', customer_phone: null, customer_email: 'jane@example.com' };
    expect(redactCustomerContact(sale)).toMatchObject({
      customer_phone: null,
      customer_phone_hidden: false,
      customer_email: null,
      customer_email_hidden: true,
    });
    const r = redactCustomerContact({
      changes: { customer_email: 'new@example.com' },
      diff: [{ field: 'customer_email', label: 'Email', before: 'jane@example.com', after: 'new@example.com' }],
    });
    expect(r.changes).toEqual({ customer_email: null });
    expect(r.diff[0]).toMatchObject({ before: HIDDEN_VALUE, after: HIDDEN_VALUE });
  });
});
