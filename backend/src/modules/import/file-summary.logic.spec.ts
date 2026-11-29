import { missingColumns, summariseFile } from './file-summary.logic';
import { TARGET_FIELDS } from './target-fields';

describe('summariseFile: what is missing in this file (2026-11-30)', () => {
  const rows = [
    { row_number: 1, match_status: 'matched', issue: null },
    { row_number: 2, match_status: 'matched', issue: 'Rep matched by name: Md Shahidur Rahman Shifat (RW004). Check it before committing.' },
    { row_number: 3, match_status: 'matched', issue: 'Product types: VF has no tv product, so tv was left off this sale. Add the product under Clients, then add it to the sale.' },
    { row_number: 4, match_status: 'matched', issue: 'Product: "Fibre 9gig" is not one of VF\'s products, so the default product was used. Check the plan on the sale.\nProduct types: "Fibre Optic", "Mesh+" are not known product types, so they were left off this sale. Add it to the sale if it was sold.' },
    { row_number: 5, match_status: 'duplicate', issue: 'MPU ID: M1 is already entered.' },
    { row_number: 6, match_status: 'error', issue: 'Rep: "Abdul Malak" was not found among active reps. Add the rep, or use their rep code or partner code.' },
    { row_number: 7, match_status: 'error', issue: 'Rep: "Abdul Malak" was not found among active reps. Add the rep, or use their rep code or partner code.' },
    { row_number: 8, match_status: 'error', issue: 'Client: "XX" was not found. Add the client under Clients, or fix the code.' },
  ];

  it('counts ready / with warnings / held / skipped (a name-match note is not missing data)', () => {
    expect(summariseFile({ rows, liveSales: true }).counts).toEqual({ total: 8, ready: 2, with_warnings: 2, held: 1, skipped: 3 });
  });

  it('lists what to set up first, once per value with its row count', () => {
    const groups = summariseFile({ rows, liveSales: true }).setup_needed;
    const by = Object.fromEntries(groups.map((g) => [g.title, g.values]));
    expect(by['Reps not found']).toEqual([{ value: 'Abdul Malak', rows: 2 }]);
    expect(by['Clients not found']).toEqual([{ value: 'XX', rows: 1 }]);
    expect(by['Products not set up']).toEqual([{ value: 'VF: tv', rows: 1 }]);
    expect(by['Plans not found (the default product was used)']).toEqual([{ value: 'VF: Fibre 9gig', rows: 1 }]);
    expect(by['Unknown product types (left off)']).toEqual([
      { value: 'Fibre Optic', rows: 1 },
      { value: 'Mesh+', rows: 1 },
    ]);
  });

  it('a duplicate outside live sales is skipped, not held', () => {
    expect(summariseFile({ rows: [rows[4]], liveSales: false }).counts).toMatchObject({ held: 0, skipped: 1 });
  });

  it('names a missing required column and the column names that would work', () => {
    const cols = missingColumns(TARGET_FIELDS['sales_entry:sales'], { sale_date: 'Sale Date', rep_code: 'Agent ID', product_types: 'Type' });
    const client = cols.find((c) => c.field === 'client_code')!;
    expect(client.label).toBe('Client');
    expect(client.message).toMatch(/^No column for Client\. Name a column "Client code", .*"Channel" or "Workspace", or pick it in the column mapping\.$/);
  });
});
