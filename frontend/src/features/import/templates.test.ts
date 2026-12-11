import { describe, expect, it } from 'vitest';
import { KIND_TO_TEMPLATE, TEMPLATES, requiredColumns, templateForKind, templateRows } from './templates';
import { KINDS } from './import.types';

describe('import templates (2026-12-12)', () => {
  it('an empty template has the column names and no data rows', () => {
    const reps = templateForKind('create_reps')!;
    expect(templateRows(reps, true)).toEqual([]);
    expect(templateRows(reps, false)).toHaveLength(2); // the example version keeps its two worked rows
  });

  it('every import type offers a template, so the upload step always has one', () => {
    for (const k of KINDS) {
      expect(KIND_TO_TEMPLATE[k.kind]).toBeDefined();
      expect(TEMPLATES.some((t) => t.id === KIND_TO_TEMPLATE[k.kind])).toBe(true);
    }
  });

  it('lists the required columns by the label the file uses', () => {
    const cols = requiredColumns(templateForKind('create_reps')!);
    expect(cols.length).toBeGreaterThan(0);
    expect(cols.every((c) => typeof c === 'string' && c.length > 0)).toBe(true);
  });
});
