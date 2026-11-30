import { describe, expect, it } from 'vitest';
import { groupByCustomer, summariseUnpriced } from './billingRange.logic';
import type { BillingRangeClient, BillingRangeLine } from './billing.types';

const line = (over: Partial<BillingRangeLine>): BillingRangeLine =>
  ({
    sale_id: 's',
    sort_order: 0,
    sale_date: '2026-11-13',
    rep_external_code: null,
    rep_code: 'RW1',
    rep_name: 'Riley Rivera',
    customer_name: 'Tweet Test',
    customer_first_name: '',
    customer_last_name: '',
    address: '1 Main St',
    channel: 'NLF',
    product_name: 'AURORA 500',
    products_summary: 'AURORA 500',
    has_internet: true,
    has_tv: false,
    has_home_phone: false,
    internet_rate: '0.00',
    tv_rate: '0.00',
    hp_rate: '0.00',
    bundle_bonus: '0.00',
    spiff: '0.00',
    other_total: '0.00',
    line_total: '0.00',
    missing_rates: [],
    ...over,
  }) as BillingRangeLine;

describe('groupByCustomer', () => {
  it('groups one customer regardless of case and spacing, in sale-date order', () => {
    const groups = groupByCustomer([
      line({ sale_id: 'b', sale_date: '2026-11-13', customer_name: 'Tweet  test', line_total: '10.10' }),
      line({ sale_id: 'a', sale_date: '2026-11-12', customer_name: 'Jean Murie' }),
      line({ sale_id: 'c', sale_date: '2026-11-12', customer_name: 'Tweet Test', line_total: '20.20' }),
    ]);
    expect(groups.map((g) => [g.customer, g.lines.map((l) => l.sale_id)])).toEqual([
      ['Jean Murie', ['a']],
      ['Tweet Test', ['c', 'b']],
    ]);
    expect(groups[1].subtotal).toBe('30.30'); // exact cents, never float
  });

  it('keeps $0.00 sales and lists distinct agents', () => {
    const [g] = groupByCustomer([
      line({ sale_id: 'a', rep_name: 'Riley Rivera' }),
      line({ sale_id: 'b', rep_name: 'Sam Stone' }),
      line({ sale_id: 'c', rep_name: 'Riley Rivera' }),
    ]);
    expect(g.lines).toHaveLength(3);
    expect(g.subtotal).toBe('0.00');
    expect(g.agents).toEqual(['Riley Rivera', 'Sam Stone']);
  });

  it('prefers the first + last name for the customer', () => {
    const [g] = groupByCustomer([line({ customer_name: 'x', customer_first_name: 'Garry', customer_last_name: 'Dyck' })]);
    expect(g.customer).toBe('Garry Dyck');
  });
});

describe('summariseUnpriced', () => {
  it('one entry per client + product, with the sale count and date span', () => {
    const client = (code: string, unpriced: BillingRangeClient['unpriced']) =>
      ({ client_code: code, unpriced }) as unknown as BillingRangeClient;
    const out = summariseUnpriced([
      client('NLF', [
        { product_id: 'p1', product_name: 'AURORA 500', sale_date: '2026-11-13' },
        { product_id: 'p1', product_name: 'AURORA 500', sale_date: '2026-11-12' },
        { product_id: 'p2', product_name: 'Core', sale_date: '2026-11-13' },
      ]),
    ]);
    expect(out).toEqual([
      { client_code: 'NLF', product_name: 'AURORA 500', sales: 2, first_date: '2026-11-12', last_date: '2026-11-13' },
      { client_code: 'NLF', product_name: 'Core', sales: 1, first_date: '2026-11-13', last_date: '2026-11-13' },
    ]);
  });
});
