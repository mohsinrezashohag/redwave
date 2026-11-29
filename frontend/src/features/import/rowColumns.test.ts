import { describe, expect, it } from 'vitest';
import { rowColumnsFor } from './rowColumns';

describe('rowColumnsFor (rows as a table, 2026-11-30)', () => {
  it('a live sale reads Customer · Address · Rep · Products · Sale date', () => {
    const cols = rowColumnsFor('bulk_sales');
    const row = {
      customer_first_name: 'Christy',
      customer_last_name: 'Barlund',
      street: '10420 107 Street',
      city: 'Fairview',
      province_state: 'AB',
      postal_code: 'T0H 1L0',
      rep_code: 'REDWAVE63',
      product_types: 'internet,tv',
      product_name: 'Aurora 500 (500 Mbps)',
      sale_date: '2026-11-24',
    };
    expect(cols.map((c) => c.label)).toEqual(['Customer', 'Address', 'Rep', 'Products', 'Sale date']);
    expect(cols.map((c) => c.value(row))).toEqual([
      'Christy Barlund',
      '10420 107 Street, Fairview AB T0H 1L0',
      'REDWAVE63',
      'Aurora 500 (500 Mbps) · Internet, TV',
      '2026-11-24',
    ]);
  });

  it('skips placeholder dashes and blanks', () => {
    const [, address] = rowColumnsFor('bulk_sales');
    expect(address.value({ street: '—', city: 'Fairview', province_state: '—' })).toBe('Fairview');
  });

  it('other types show their main template fields with labels', () => {
    const cols = rowColumnsFor('create_reps');
    expect(cols.length).toBeGreaterThan(0);
    expect(cols.length).toBeLessThanOrEqual(4);
    expect(cols[0].label).not.toMatch(/_/);
  });
});
