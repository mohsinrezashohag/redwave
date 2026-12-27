import { diffSaleChanges, editWindowEndsOn, isSaleEditable } from './sale-edit.logic';

describe('sale edit window (5 days, Winnipeg), 2026-11-16', () => {
  // 2026-11-10 23:30 Winnipeg (CST) = 2026-11-11 05:30 UTC: the Winnipeg day is the 10th.
  const lateNight = new Date('2026-11-11T05:30:00.000Z');

  it('counts from the Winnipeg day of entry, not the UTC day', () => {
    expect(editWindowEndsOn(lateNight)).toBe('2026-11-15');
  });

  it('is inclusive of the last day and closed the day after', () => {
    expect(isSaleEditable('entered', lateNight, '2026-11-15')).toBe(true);
    expect(isSaleEditable('entered', lateNight, '2026-11-16')).toBe(false);
  });

  it('only entered or validated sales are ever editable', () => {
    expect(isSaleEditable('validated', lateNight, '2026-11-12')).toBe(true);
    for (const status of ['in_pay_run', 'paid', 'clawed_back', 'historical', 'deleted']) {
      expect(isSaleEditable(status, lateNight, '2026-11-12')).toBe(false);
    }
  });
});

describe('diffSaleChanges', () => {
  const current = {
    customer_name: 'Jane Doe',
    customer_first_name: 'Jane',
    customer_last_name: 'Doe',
    street: '1 St',
    city: 'Winnipeg',
    province_state: 'MB',
    postal_code: 'R0R0R0',
    customer_phone: null,
    customer_email: null,
    gps_location: null,
    pc_id: null,
    activation_date: new Date('2026-11-12T00:00:00.000Z'),
    is_greenfield: false,
    sale_type: 'regular' as const,
    product_ids: ['p1', 'p2'],
  };

  it('keeps only what differs', () => {
    expect(
      diffSaleChanges(current, {
        street: '1 St',
        city: 'Brandon',
        activation_date: '2026-11-12',
        items: [{ product_id: 'p2' }, { product_id: 'p1' }],
        is_greenfield: false,
      }),
    ).toEqual({ city: 'Brandon' });
  });

  it('records a cleared optional field as null and a changed product list as ids', () => {
    expect(
      diffSaleChanges(current, { customer_last_name: '', activation_date: '', items: [{ product_id: 'p1' }] }),
    ).toEqual({ customer_last_name: null, activation_date: null, items: ['p1'] });
  });
});

describe('customer phone in an edit (2026-11-28)', () => {
  const current = {
    customer_name: 'Jane Doe', customer_first_name: null, customer_last_name: null, street: '1 St', city: 'Town',
    province_state: 'MB', postal_code: 'R0R0R0', customer_phone: null, customer_email: null, gps_location: null, pc_id: null, activation_date: null, is_greenfield: false, sale_type: 'regular' as const, product_ids: ['p1'],
  };
  it('adds and keeps a phone, and never clears it with a blank (required since 2026-12-28)', () => {
    expect(diffSaleChanges(current, { customer_phone: '(780) 581-7603' })).toEqual({ customer_phone: '(780) 581-7603' });
    expect(diffSaleChanges({ ...current, customer_phone: '555' }, { customer_phone: '555' })).toEqual({});
    expect(diffSaleChanges({ ...current, customer_phone: '555' }, { customer_phone: '' })).toEqual({});
    // An older sale without one can still be edited without adding it.
    expect(diffSaleChanges(current, { customer_phone: '', city: 'Brandon' })).toEqual({ city: 'Brandon' });
    // Customer email: set (lower-cased), unchanged in any case, never cleared. 2026-12-28
    expect(diffSaleChanges(current, { customer_email: ' Jane@Example.com ' })).toEqual({ customer_email: 'jane@example.com' });
    expect(diffSaleChanges({ ...current, customer_email: 'jane@example.com' }, { customer_email: 'JANE@example.com' })).toEqual({});
    expect(diffSaleChanges({ ...current, customer_email: 'jane@example.com' }, { customer_email: '' })).toEqual({});
    // GPS location is a free-text field edited the same way (2026-12-27).
    expect(diffSaleChanges(current, { gps_location: ' 49.89, -97.13 ' })).toEqual({ gps_location: '49.89, -97.13' });
    expect(diffSaleChanges({ ...current, gps_location: 'x' }, { gps_location: '' })).toEqual({ gps_location: null });
    // PC ID / order number: set or changed, never cleared by a blank (it is required). 2026-12-27
    expect(diffSaleChanges(current, { pc_id: ' ORD-1 ' })).toEqual({ pc_id: 'ORD-1' });
    expect(diffSaleChanges({ ...current, pc_id: 'ORD-1' }, { pc_id: '' })).toEqual({});
  });
});

describe('sale type in an edit (2026-12-23)', () => {
  const current = {
    customer_name: 'Jane Doe', customer_first_name: null, customer_last_name: null, street: '1 St', city: 'Town',
    province_state: 'MB', postal_code: 'R0R0R0', customer_phone: null, customer_email: null, gps_location: null, pc_id: null, activation_date: null,
    is_greenfield: false, sale_type: 'regular' as const, product_ids: ['p1'],
  };
  it('records a changed type, and nothing when it is the same', () => {
    expect(diffSaleChanges(current, { sale_type: 'mdu' })).toEqual({ sale_type: 'mdu' });
    expect(diffSaleChanges(current, { sale_type: 'regular' })).toEqual({});
  });
  it('turns the legacy greenfield boolean into a type', () => {
    expect(diffSaleChanges(current, { is_greenfield: true })).toEqual({ sale_type: 'greenfield' });
    const gf = { ...current, is_greenfield: true, sale_type: 'greenfield' as const };
    expect(diffSaleChanges(gf, { is_greenfield: false })).toEqual({ sale_type: 'regular' });
    // clearing greenfield never wipes a different type
    expect(diffSaleChanges({ ...current, sale_type: 'fttn' as const }, { is_greenfield: false })).toEqual({});
  });
});
