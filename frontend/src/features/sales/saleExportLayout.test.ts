import { describe, expect, it } from 'vitest';
import { applySaleExportLayout, type KeyedColumn } from './saleExportLayout';
import { fullAddress } from './saleExport';

type R = { a: string };
const cols: KeyedColumn<R>[] = [
  { key: 'sale_code', header: 'Sale ID', value: (r) => r.a },
  { key: 'sale_date', header: 'Sale date', value: (r) => r.a },
  { key: 'street', header: 'Street', value: (r) => r.a, pdf: false },
  { key: 'city', header: 'City', value: (r) => r.a, pdf: false },
];

describe('applySaleExportLayout', () => {
  it('keeps the default columns when no layout is in use', () => {
    expect(applySaleExportLayout(cols, undefined)).toBe(cols);
    expect(applySaleExportLayout(cols, [])).toBe(cols);
  });

  it('follows the layout order, drops the columns it leaves out, and renames', () => {
    const out = applySaleExportLayout(cols, [
      { field: 'street', header: 'Address' },
      { field: 'sale_code' },
      { field: 'sale_date', header: '  ' },
    ]);
    expect(out.map((c) => c.header)).toEqual(['Address', 'Sale ID', 'Sale date']);
    expect(out[0].pdf).toBe(false);
  });

  it('skips a field it does not know, and never returns an empty file', () => {
    expect(applySaleExportLayout(cols, [{ field: 'channel' }, { field: 'city' }]).map((c) => c.header)).toEqual(['City']);
    expect(applySaleExportLayout(cols, [{ field: 'channel' }])).toBe(cols);
  });
});

describe('a saved layout prints its columns on the PDF (2026-12-28)', () => {
  it('drops the "not on PDF" flag only when a saved layout is in use', () => {
    const layout = [{ field: 'street' }, { field: 'sale_code' }];
    expect(applySaleExportLayout(cols, layout, true)[0].pdf).toBeUndefined();
    expect(applySaleExportLayout(cols, layout, false)[0].pdf).toBe(false);
    // The page's own column list is never mutated.
    expect(cols[2].pdf).toBe(false);
  });
});

describe('fullAddress', () => {
  const base = { street: '12 Main St', city: 'Winnipeg', province_state: 'MB', postal_code: 'R3C 1A1' };
  it('writes one cell', () => {
    expect(fullAddress(base)).toBe('12 Main St, Winnipeg, MB R3C 1A1');
  });
  it('leaves out blank and placeholder parts, and never repeats the province', () => {
    expect(fullAddress({ ...base, street: '—', postal_code: '' })).toBe('Winnipeg, MB');
    expect(fullAddress({ ...base, city: 'Edmonton, AB', province_state: 'AB' })).toBe('12 Main St, Edmonton, AB R3C 1A1');
  });
});

