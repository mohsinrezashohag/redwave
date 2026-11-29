import { salvageLiveRow, SalvageInput } from './salvage.logic';

const base = (over: Partial<SalvageInput> = {}): SalvageInput => ({
  clientCode: 'VF',
  clientKnown: true,
  types: ['internet'],
  unknownTypes: [],
  availableTypes: new Set(['internet', 'tv']),
  isBase: (t) => t === 'internet' || t === 'greenfield_internet',
  productName: null,
  namedProductType: null,
  invalid: {},
  status: null,
  ...over,
});

describe('salvageLiveRow: import the usable part, explain the rest (2026-11-30)', () => {
  it('a clean row passes untouched', () => {
    expect(salvageLiveRow(base())).toEqual({ types: ['internet'], keepProductName: false, clear: [], warnings: [], skip: null });
  });

  it('drops an unknown type and keeps the sale', () => {
    const r = salvageLiveRow(base({ unknownTypes: ['Fibre Optic'] }));
    expect(r.types).toEqual(['internet']);
    expect(r.skip).toBeNull();
    expect(r.warnings).toEqual(['Product types: "Fibre Optic" is not a known product type, so it was left off this sale. Add it to the sale if it was sold.']);
  });

  it('drops an add-on the client has no product for, with a warning naming it', () => {
    const r = salvageLiveRow(base({ types: ['internet', 'home_phone'] }));
    expect(r.types).toEqual(['internet']);
    expect(r.warnings[0]).toBe('Product types: VF has no home phone product, so home phone was left off this sale. Add the product under Clients, then add it to the sale.');
  });

  it('an unknown plan falls back to the default product, with a warning', () => {
    const r = salvageLiveRow(base({ productName: 'Fibre 9gig', namedProductType: null }));
    expect(r.keepProductName).toBe(false);
    expect(r.warnings[0]).toMatch(/^Product: "Fibre 9gig" is not one of VF's products, so the default product was used\./);
  });

  it('a known plan adds its type', () => {
    const r = salvageLiveRow(base({ types: [], productName: 'Fibre 1gig', namedProductType: 'internet' }));
    expect(r).toMatchObject({ types: ['internet'], keepProductName: true, skip: null });
  });

  it('clears unreadable optional cells; greenfield becomes No', () => {
    const r = salvageLiveRow(base({ invalid: { activation_date: '13/45/2026', is_greenfield: 'maybe' }, status: 'pending' }));
    expect(r.clear.sort()).toEqual(['activation_date', 'is_greenfield', 'status']);
    expect(r.warnings).toContain('Activation date: "13/45/2026" could not be read, so it was left blank. Fill in the activation date on the sale if needed.');
    expect(r.warnings).toContain('Greenfield: "maybe" is not a yes/no value, so it was treated as No. Change it on the sale if it was greenfield.');
    expect(r.skip).toBeNull();
  });

  it('skips the row only when no internet is left, saying why', () => {
    expect(salvageLiveRow(base({ types: ['tv'] })).skip).toMatch(/^Product types: no internet on this sale/);
    expect(salvageLiveRow(base({ availableTypes: new Set(['tv']) })).skip).toBe(
      'Product types: VF has no internet product set up, and every sale needs one. Add the internet product under Clients, then re-import this row.',
    );
  });
});
