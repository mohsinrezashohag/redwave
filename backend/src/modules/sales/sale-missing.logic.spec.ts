import { missingDetails, resolveWarnings } from './sale-missing.logic';

const REP = 'Rep: "REDWAVE63" was not found among active reps, so the sale was assigned to Unassigned. Assign the right rep on the sale.';
const CLIENT = 'Client: "ZZ" was not found, so the sale was put under Unassigned client with no products. Set the client and its products on the sale.';
const TV = 'Product types: VF has no tv product, so tv was left off this sale. Add the product under Clients, then add it to the sale.';
const PLAN = 'Product: "Fibre 9gig" is not one of VF’s products, so the default product was used. Check the plan on the sale.';
const DATE = "Sale date: missing, so today's date was used. Change it on the sale; it decides the pay period.";
const CUSTOMER = 'Customer: missing. Fill it in on the sale.';
const PHONE = 'Phone: "abc" could not be read, so it was left blank. Fill in the phone on the sale if needed.';

const sale = (over: Partial<Parameters<typeof missingDetails>[0]> = {}) => ({
  status: 'validated',
  rep_code: 'RW001',
  client_code: 'VF',
  import_warnings: [] as string[],
  ...over,
});

describe('missingDetails (2026-11-30)', () => {
  it('is null for a complete sale, even with an optional-field warning', () => {
    expect(missingDetails(sale({ import_warnings: [PHONE] }))).toBeNull();
  });

  it('reads the stand-ins and the warnings', () => {
    expect(missingDetails(sale({ rep_code: 'UNASSIGNED', import_warnings: [REP, DATE, CUSTOMER] }))).toEqual({
      rep: true,
      client: false,
      products: false,
      sale_date: true,
      customer: true,
    });
    // A new client brings its own products.
    expect(missingDetails(sale({ client_code: 'UNASSIGNED', import_warnings: [CLIENT] }))).toMatchObject({ client: true, products: true });
    expect(missingDetails(sale({ import_warnings: [TV] }))).toMatchObject({ products: true });
    expect(missingDetails(sale({ import_warnings: [PLAN] }))).toMatchObject({ products: true });
  });

  it('is null once the sale is in a pay run, paid or deleted (#2/#7)', () => {
    for (const status of ['in_pay_run', 'paid', 'deleted', 'clawed_back']) {
      expect(missingDetails(sale({ status, rep_code: 'UNASSIGNED', import_warnings: [REP] }))).toBeNull();
    }
  });
});

describe('resolveWarnings', () => {
  it('drops only the lines the completion settled', () => {
    expect(resolveWarnings([REP, DATE, PHONE], ['rep'])).toEqual([DATE, PHONE]);
    expect(resolveWarnings([DATE, CUSTOMER], ['sale_date', 'customer'])).toEqual([]);
  });

  it('a new client also settles the product lines', () => {
    expect(resolveWarnings([CLIENT, TV, PLAN, PHONE], ['client'])).toEqual([PHONE]);
  });
});
