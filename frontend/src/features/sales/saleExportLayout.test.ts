import { describe, expect, it } from 'vitest';
import { applySaleExportLayout, type KeyedColumn } from './saleExportLayout';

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
