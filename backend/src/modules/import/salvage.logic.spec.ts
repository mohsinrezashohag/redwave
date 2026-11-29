import { placeholdersFor, PlaceholderInput, salvageLiveRow, SalvageInput } from './salvage.logic';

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

  it('never skips: no internet is a warning and the sale is imported (Naimur, 2026-11-30)', () => {
    const onlyTv = salvageLiveRow(base({ types: ['tv'] }));
    expect(onlyTv.skip).toBeNull();
    expect(onlyTv.types).toEqual(['tv']);
    expect(onlyTv.warnings).toContain('Product types: no internet on this sale, only add-ons were imported. Add the internet product on the sale if it was sold.');
    const noInternetProduct = salvageLiveRow(base({ availableTypes: new Set(['tv']) }));
    expect(noInternetProduct.skip).toBeNull();
    expect(noInternetProduct.warnings).toContain(
      'Product types: VF has no internet product, so internet was left off this sale. Add the product under Clients, then add it to the sale.',
    );
  });

  it('an unknown client imports no products (its own warning comes from placeholdersFor)', () => {
    const r = salvageLiveRow(base({ clientKnown: false }));
    expect(r.types).toEqual([]);
    expect(r.skip).toBeNull();
  });
});

describe('placeholdersFor: a missing required value gets a stand-in and a warning (2026-11-30)', () => {
  const all = (over: Partial<PlaceholderInput> = {}): PlaceholderInput => ({
    clientKnown: true,
    clientCell: 'VF',
    repKnown: true,
    repCell: 'RW001',
    saleDateOk: true,
    saleDateCell: null,
    hasCustomer: true,
    today: '2026-11-30',
    placeholderRepCode: 'UNASSIGNED',
    placeholderClientCode: 'UNASSIGNED',
    ...over,
  });

  it('sets nothing when nothing is missing', () => {
    expect(placeholdersFor(all())).toEqual({ set: {}, warnings: [] });
  });

  it('an unknown rep goes on Unassigned, quoting what the file said', () => {
    const r = placeholdersFor(all({ repKnown: false, repCell: 'REDWAVE63' }));
    expect(r.set).toEqual({ rep_code: 'UNASSIGNED' });
    expect(r.warnings).toEqual([
      'Rep: "REDWAVE63" was not found among active reps, so the sale was assigned to Unassigned. Assign the right rep on the sale. Unassigned sales are not paid until then.',
    ]);
  });

  it('an ambiguous rep name names the candidates', () => {
    const r = placeholdersFor(all({ repKnown: false, repCell: 'Sam', repCandidates: 'Sam Lee, Sam Roy' }));
    expect(r.warnings[0]).toMatch(/^Rep: "Sam" matches more than one rep \(Sam Lee, Sam Roy\), so the sale was assigned to Unassigned/);
  });

  it('a blank client, date and customer each get a stand-in', () => {
    const r = placeholdersFor(all({ clientKnown: false, clientCell: null, saleDateOk: false, saleDateCell: null, hasCustomer: false }));
    expect(r.set).toEqual({ client_code: 'UNASSIGNED', sale_date: '2026-11-30', customer_name: '(no name)' });
    expect(r.warnings).toEqual([
      'Client: missing, so the sale was put under Unassigned client with no products. Set the client and its products on the sale.',
      "Sale date: missing, so today's date was used. Change it on the sale; it decides the pay period.",
      'Customer: missing. Fill it in on the sale.',
    ]);
  });

  it('an unreadable date quotes the text', () => {
    expect(placeholdersFor(all({ saleDateOk: false, saleDateCell: '31/31/2026' })).warnings[0]).toBe(
      "Sale date: \"31/31/2026\" could not be read, so today's date was used. Change it on the sale; it decides the pay period.",
    );
  });
});
