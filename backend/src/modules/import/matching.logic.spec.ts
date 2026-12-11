import {
  classifyBillingRateRow,
  classifyClientRow,
  classifyHistoricalSaleRow,
  classifyLiveSaleRow,
  splitProductTypes,
  classifyProductRow,
  classifyRepRow,
  classifySalesRow,
  ACCEPTED_DUPLICATE_ISSUE,
  dateIssue,
  moneyIssue,
} from './matching.logic';
import { cleanMappedRow } from './clean.logic';

describe('classifySalesRow (bulk validation — SALE-007/IMP-010)', () => {
  it('exactly one entered match → matched + matched_entity_id', () => {
    const c = classifySalesRow({ mpu_id: 'X9' }, { matchedSaleIds: ['sale-1'] });
    expect(c.match_status).toBe('matched');
    expect(c.matched_entity_id).toBe('sale-1');
  });
  it('multiple entered matches → duplicate', () => {
    expect(classifySalesRow({ mpu_id: 'X9' }, { matchedSaleIds: ['a', 'b'] }).match_status).toBe('duplicate');
  });
  it('no match with an MPU → unmatched', () => {
    expect(classifySalesRow({ mpu_id: 'X9' }, { matchedSaleIds: [] }).match_status).toBe('unmatched');
  });
  it('no MPU at all → unmatched (manual match required)', () => {
    const c = classifySalesRow({}, { matchedSaleIds: [] });
    expect(c.match_status).toBe('unmatched');
    expect(c.issue).toBe('MPU ID: missing, so the row cannot be matched automatically. Match it to a sale by hand.');
  });
});

describe('classifyBillingRateRow (back-dated rates by code — #10)', () => {
  const good = { client_code: 'VF', product_name: 'Internet', rate_kind: 'product', amount: '60.00', effective_from: '2025-01-01' };
  const ctx = { clientExists: true, productExists: true };
  it('valid shape + existence → matched', () => {
    expect(classifyBillingRateRow(good, ctx).match_status).toBe('matched');
  });
  it("rate_kind 'product' without product_name → error", () => {
    expect(classifyBillingRateRow({ ...good, product_name: '' }, ctx).match_status).toBe('error');
  });
  it('non-decimal amount → error', () => {
    expect(classifyBillingRateRow({ ...good, amount: '6o' }, ctx).match_status).toBe('error');
  });
  it('client not found → error', () => {
    expect(classifyBillingRateRow(good, { ...ctx, clientExists: false }).match_status).toBe('error');
  });
});

describe('classifyClientRow / classifyProductRow / classifyRepRow', () => {
  it('client: needs code/name/market∈{CA,US}', () => {
    expect(classifyClientRow({ client_code: 'VF', name: 'Valley Fiber', market: 'CA' }, { existingClientId: null }).match_status).toBe('matched');
    expect(classifyClientRow({ client_code: 'VF', name: 'x', market: 'XX' }, { existingClientId: null }).match_status).toBe('error');
    // existing code → matched WITH the existing id (upsert/update)
    expect(classifyClientRow({ client_code: 'VF', name: 'x', market: 'CA' }, { existingClientId: 'c1' }).matched_entity_id).toBe('c1');
  });
  it('product: needs client + a catalogue product_type', () => {
    const row = { client_code: 'VF', name: 'Internet 1Gb', product_type: 'internet' };
    expect(classifyProductRow(row, { clientExists: true, productTypeExists: true }).match_status).toBe('matched');
    expect(classifyProductRow(row, { clientExists: false, productTypeExists: true }).match_status).toBe('error');
    expect(classifyProductRow(row, { clientExists: true, productTypeExists: false }).match_status).toBe('error');
  });
  it('rep: rep_code never reused (#11)', () => {
    const row = { rep_code: 'RW-D-0009', full_name: 'New Rep', hire_date: '2026-01-01' };
    expect(classifyRepRow(row, { codeExists: false }).match_status).toBe('matched');
    expect(classifyRepRow(row, { codeExists: true }).match_status).toBe('error'); // reuse rejected
  });

  // Every collision the reps table refuses at commit is a row message before commit (2026-12-12: a 63-rep
  // file failed whole with "An unexpected error occurred").
  it('rep: a repeated or taken code or partner code is a row error naming the other rep', () => {
    const row = { rep_code: 'RW900', full_name: 'Shadman Absar', hire_date: '2026-01-01', external_code: 'REDWAVE90' };
    expect(classifyRepRow(row, { codeExists: false, codeRepeatedInFile: true }).issue).toBe(
      'Rep: "RW900" appears on more than one row of this file. Keep one row per rep, or give each rep its own code.',
    );
    expect(classifyRepRow(row, { codeExists: false, partnerCodeTakenBy: 'Asif Khan (RW034)' }).issue).toBe(
      'Partner code: "REDWAVE90" is already used by Asif Khan (RW034). Leave the partner code empty, or fix it.',
    );
    expect(classifyRepRow(row, { codeExists: false, partnerCodeRepeatedInFile: true }).match_status).toBe('error');
    expect(classifyRepRow(row, { codeExists: false, codeIsPartnerCodeOf: 'Asif Khan (RW034)' }).issue).toMatch(
      /^Rep: "RW900" is already the partner code of Asif Khan \(RW034\)/,
    );
    // No partner code on the row: the partner checks never fire.
    const plain = { rep_code: 'RW901', full_name: 'New Rep', hire_date: '2026-01-01' };
    expect(classifyRepRow(plain, { codeExists: false, partnerCodeTakenBy: 'X', partnerCodeRepeatedInFile: true }).match_status).toBe('matched');
  });
});

describe('classifyHistoricalSaleRow (reference-only)', () => {
  // `product_types` arrives already resolved by the service's value vocabulary, so the classifier sees
  // canonical keys and is told what failed to resolve.
  const good = { client_code: 'VF', rep_code: 'RW-D-0001', product_types: 'internet', sale_date: '2025-03-12', billed_amount: '60.00' };
  const ctx = {
    clientExists: true,
    repExists: true,
    unknownProductTypes: [] as string[],
    missingProductTypes: [] as string[],
    resolvedCount: 1,
    suggestion: 'internet' as string | null,
  };
  it('valid + existing client/rep/product → matched', () => {
    expect(classifyHistoricalSaleRow(good, ctx).match_status).toBe('matched');
  });
  it('no product for the client+type → error (import products first)', () => {
    const res = classifyHistoricalSaleRow(good, { ...ctx, missingProductTypes: ['internet'] });
    expect(res.match_status).toBe('error');
    expect(res.issue).toBe('Product types: client VF has no active internet product. Add the product under Clients (or import products first), then re-check.');
  });
  it('bad billed_amount → error', () => {
    expect(classifyHistoricalSaleRow({ ...good, billed_amount: 'x' }, ctx).match_status).toBe('error');
  });

  // ONE ROW = ONE HOUSEHOLD — the shape the real UAT file uses.
  it('accepts several resolved types on one row', () => {
    const row = { ...good, product_types: 'internet,tv,home_phone' };
    expect(classifyHistoricalSaleRow(row, { ...ctx, resolvedCount: 3 }).match_status).toBe('matched');
  });
  it('does NOT require an internet base — history may record a TV-only household (SALE-001a is entry-only)', () => {
    const row = { ...good, product_types: 'tv' };
    expect(classifyHistoricalSaleRow(row, ctx).match_status).toBe('matched');
  });
  it('an unresolvable type names the FIX, not a missing product', () => {
    const row = { ...good, product_types: 'Fibre Optic' };
    const res = classifyHistoricalSaleRow(row, { ...ctx, unknownProductTypes: ['Fibre Optic'], resolvedCount: 0, suggestion: null });
    expect(res.match_status).toBe('error');
    expect(res.issue).toMatch(/^Product types: "Fibre Optic" is not a known product type\. /);
    expect(res.issue).not.toContain('Import products first');
  });
  // ── create_missing: opt-in auto-creation of referenced master data (migration only) ──
  describe('create_missing', () => {
    it('OFF by default — a missing client/rep/product is still an error', () => {
      expect(classifyHistoricalSaleRow(good, { ...ctx, clientExists: false }).match_status).toBe('error');
      expect(classifyHistoricalSaleRow(good, { ...ctx, repExists: false }).match_status).toBe('error');
      expect(classifyHistoricalSaleRow(good, { ...ctx, missingProductTypes: ['internet'] }).match_status).toBe('error');
    });

    it('ON — the row matches and says what it will bring into existence', () => {
      const res = classifyHistoricalSaleRow(good, { ...ctx, clientExists: false, repExists: false, createMissing: true });
      expect(res.match_status).toBe('matched');
      expect(res.issue).toBe('Will create client VF, rep RW-D-0001 when you commit.');
    });

    it('ON — a missing product is named by type', () => {
      const res = classifyHistoricalSaleRow(good, { ...ctx, missingProductTypes: ['tv', 'home_phone'], createMissing: true });
      expect(res.issue).toBe('Will create tv, home_phone products when you commit.');
    });

    it('a clean row carries NO note even with the flag on', () => {
      expect(classifyHistoricalSaleRow(good, { ...ctx, createMissing: true }).issue).toBeNull();
    });

    // The product-type catalogue is Super-Admin-governed config (#10) — a file may never extend it.
    it('does NOT let an unknown product TYPE through, flag or no flag', () => {
      const row = { ...good, product_types: 'Fibre Optic' };
      const res = classifyHistoricalSaleRow(row, { ...ctx, unknownProductTypes: ['Fibre Optic'], resolvedCount: 0, suggestion: null, createMissing: true });
      expect(res.match_status).toBe('error');
      expect(res.issue).toMatch(/^Product types: "Fibre Optic" is not a known product type\. /);
    });

    it('still enforces the row-shape rules (a bad date is not creatable data)', () => {
      const row = { ...good, sale_date: 'nonsense' };
      expect(classifyHistoricalSaleRow(row, { ...ctx, createMissing: true }).match_status).toBe('error');
    });
  });

  it('a partially resolvable cell suggests the canonical form', () => {
    const row = { ...good, product_types: 'Internet, Fibre Optic' };
    const res = classifyHistoricalSaleRow(row, { ...ctx, unknownProductTypes: ['Fibre Optic'], suggestion: 'internet' });
    expect(res.issue).toContain('Did you mean internet?');
  });
});

describe('classifyLiveSaleRow (LIVE sales — IMP-013)', () => {
  const good = {
    client_code: 'VF',
    rep_code: 'RW-D-0001',
    product_types: 'internet,tv',
    sale_date: '2026-07-06',
    customer_name: 'Jane Doe',
  };
  const ctx = { clientExists: true, repActive: true, missingProductTypes: [], hasInternetBase: true };

  it('valid + existing client/active rep/products + internet base → matched', () => {
    expect(classifyLiveSaleRow(good, ctx).match_status).toBe('matched');
  });
  it('defaults status to entered when the column is blank', () => {
    expect(classifyLiveSaleRow({ ...good, status: '' }, ctx).match_status).toBe('matched');
    expect(classifyLiveSaleRow({ ...good, status: 'validated' }, ctx).match_status).toBe('matched');
  });
  it('an unknown status → error', () => {
    const c = classifyLiveSaleRow({ ...good, status: 'paid' }, ctx);
    expect(c.match_status).toBe('error');
    expect(c.issue).toMatch(/entered or validated/);
  });

  // Unresolvable references must ERROR — an import never creates master data.
  it('unknown client → error (never creates the client)', () => {
    const c = classifyLiveSaleRow(good, { ...ctx, clientExists: false });
    expect(c.match_status).toBe('error');
    expect(c.issue).toBe('Client: "VF" was not found. Add the client under Clients, or fix the code.');
  });
  it('unknown or INACTIVE rep → error (never creates the rep)', () => {
    const c = classifyLiveSaleRow(good, { ...ctx, repActive: false });
    expect(c.match_status).toBe('error');
    expect(c.issue).toBe('Rep: "RW-D-0001" was not found among active reps. Add the rep, or use their rep code or partner code.');
  });
  it('a product type with no active product for the client → error (import products first)', () => {
    const c = classifyLiveSaleRow(good, { ...ctx, missingProductTypes: ['tv'] });
    expect(c.match_status).toBe('error');
    expect(c.issue).toContain('tv');
  });

  // SALE-001a is pre-checked here so the gate blocks the row instead of a mid-commit rollback.
  it('add-ons only (no internet base) → error, not a mid-commit throw', () => {
    const c = classifyLiveSaleRow({ ...good, product_types: 'tv,home_phone' }, { ...ctx, hasInternetBase: false });
    expect(c.match_status).toBe('error');
    expect(c.issue).toMatch(/^Product types: no internet on this sale.*Ignore this row, or add the internet product\.$/);
  });

  // One client + MPU is one household (§14 rule 8): a re-imported file must not pay a sale twice.
  it('an MPU already entered for the client → duplicate naming the existing sale', () => {
    const c = classifyLiveSaleRow({ ...good, mpu_id: '3291' }, { ...ctx, duplicateOf: '2026-07-03-MPU-3291-VF' });
    expect(c.match_status).toBe('duplicate');
    expect(c.issue).toContain('2026-07-03-MPU-3291-VF');
  });
  it('an MPU repeated within the same file → duplicate', () => {
    const c = classifyLiveSaleRow({ ...good, mpu_id: '3291' }, { ...ctx, duplicateOf: 'this file' });
    expect(c.match_status).toBe('duplicate');
    expect(c.issue).toMatch(/more than once in this file/);
  });
  it('no duplicate → matched', () => {
    expect(classifyLiveSaleRow({ ...good, mpu_id: '3291' }, { ...ctx, duplicateOf: null }).match_status).toBe('matched');
  });

  it('missing required columns → error', () => {
    expect(classifyLiveSaleRow({ ...good, client_code: '' }, ctx).match_status).toBe('error');
    expect(classifyLiveSaleRow({ ...good, rep_code: '' }, ctx).match_status).toBe('error');
    expect(classifyLiveSaleRow({ ...good, product_types: '' }, ctx).match_status).toBe('error');
    expect(classifyLiveSaleRow({ ...good, customer_name: '' }, ctx).match_status).toBe('error');
    expect(classifyLiveSaleRow({ ...good, sale_date: '06/07/2026' }, ctx).match_status).toBe('error');
  });
});

describe('splitProductTypes', () => {
  it('splits, trims, lower-cases and drops blanks', () => {
    expect(splitProductTypes(' Internet , TV ,, home_phone ')).toEqual(['internet', 'tv', 'home_phone']);
    expect(splitProductTypes(null)).toEqual([]);
    expect(splitProductTypes('')).toEqual([]);
  });
});

describe('client meeting 2026-11-16 — required vs invalid, derived name, accepted duplicates', () => {
  const ctx = { clientExists: true, repActive: true, missingProductTypes: [], hasInternetBase: true };
  const base = { client_code: 'VF', rep_code: 'R1', product_types: 'internet', sale_date: '2026-07-06' };

  it('a blank customer cell is fine when first + last name are present', () => {
    const c = classifyLiveSaleRow({ ...base, customer_first_name: 'Jane', customer_last_name: 'Doe' }, ctx);
    expect(c.match_status).toBe('matched');
    expect(classifyLiveSaleRow(base, ctx).issue).toBe('Customer: missing. Fill in the customer name, or the first and last name.');
  });

  it('a blank required date says "is required"; an unparseable one says "is not a valid date"', () => {
    expect(classifyLiveSaleRow({ ...base, sale_date: null, customer_name: 'J' }, ctx).issue).toBe('Sale date: missing. Fill in the sale date (for example 2026-11-24).');
    const bad = cleanMappedRow({ ...base, sale_date: '45/99/2026', customer_name: 'J' }, { sale_date: 'date' });
    expect(classifyLiveSaleRow(bad, ctx).issue).toBe('Sale date: "45/99/2026" is not a valid date. Use YYYY-MM-DD, for example 2026-11-24.');
  });

  it('a blank optional field is never an issue; an unparseable required amount is "not a valid amount"', () => {
    const rate = { client_code: 'VF', rate_kind: 'tv_addon', effective_from: '2026-01-01' };
    expect(classifyBillingRateRow({ ...rate, amount: '5.00' }, { clientExists: true, productExists: true }).match_status).toBe('matched');
    const bad = cleanMappedRow({ ...rate, amount: 'five' }, { amount: 'money' });
    expect(classifyBillingRateRow(bad, { clientExists: true, productExists: true }).issue).toBe('Amount: "five" is not a valid amount. Use a number, for example 89.99.');
    expect(dateIssue({ effective_to: null }, 'effective_to', false)).toBeNull();
    expect(moneyIssue({ amount: null }, 'amount', true)).toBe('Amount: missing. Fill in the amount (for example 89.99).');
  });

  it('a duplicate stays a duplicate until an approver accepts it, then it is matched with a note', () => {
    const row = { ...base, customer_name: 'J', mpu_id: 'M1' };
    expect(classifyLiveSaleRow(row, { ...ctx, duplicateOf: 'ORIG' }).match_status).toBe('duplicate');
    const accepted = classifyLiveSaleRow({ ...row, accept_duplicate: 'true' }, { ...ctx, duplicateOf: 'ORIG' });
    expect(accepted).toEqual({ match_status: 'matched', issue: ACCEPTED_DUPLICATE_ISSUE });
    // Accepting never skips the other entry rules.
    expect(classifyLiveSaleRow({ ...row, accept_duplicate: 'true' }, { ...ctx, duplicateOf: 'ORIG', hasInternetBase: false }).match_status).toBe('error');
  });
});
