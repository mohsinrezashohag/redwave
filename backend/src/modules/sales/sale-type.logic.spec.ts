import { greenfieldOf, parseSaleType, resolveSaleType, SALE_TYPES } from './sale-type.logic';

describe('sale type (2026-12-23)', () => {
  it('lists Regular first, then the five other types', () => {
    expect(SALE_TYPES).toEqual(['regular', 'greenfield', 'mdu', 'fttn', 'walleye', 'drop_permit']);
  });

  it('only greenfield sets the greenfield pay signal (#9)', () => {
    expect(SALE_TYPES.filter(greenfieldOf)).toEqual(['greenfield']);
  });

  it('defaults to regular and lets sale_type win over is_greenfield', () => {
    expect(resolveSaleType({})).toBe('regular');
    expect(resolveSaleType({ sale_type: 'walleye', is_greenfield: true })).toBe('walleye');
    expect(resolveSaleType({ is_greenfield: true })).toBe('greenfield');
    expect(resolveSaleType({ is_greenfield: false }, 'greenfield')).toBe('regular');
    expect(resolveSaleType({ is_greenfield: false }, 'mdu')).toBe('mdu');
    expect(resolveSaleType({ sale_type: 'bogus' }, 'fttn')).toBe('fttn');
  });

  it('reads the way people write the types', () => {
    expect(parseSaleType('Drop Permit')).toBe('drop_permit');
    expect(parseSaleType('drop-permit')).toBe('drop_permit');
    expect(parseSaleType('MDU')).toBe('mdu');
    expect(parseSaleType('Green field')).toBe('greenfield');
    expect(parseSaleType(' regular ')).toBe('regular');
    expect(parseSaleType('Fibre')).toBeNull();
    expect(parseSaleType('')).toBeNull();
  });
});
