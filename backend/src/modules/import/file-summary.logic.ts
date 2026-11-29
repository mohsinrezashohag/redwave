/**
 * "What's missing in this file" — PURE. The summary shown at the TOP of the import review (2026-11-30): how
 * many rows import cleanly, import with something left empty, come in held as possible duplicates, or are
 * skipped; which required columns the file lacks (and what to call them); and what to set up first, with each
 * missing client / rep / product / plan listed once with its row count, instead of the same message on 40
 * rows.
 *
 * It reads the standard row messages (`issue-format.logic`, `salvage.logic`). Those messages are generated in
 * one place, so the patterns below follow them; a message they don't recognise is still counted, just not
 * itemised.
 */
import { TargetField } from './target-fields';
import { fieldLabel } from './issue-format.logic';

export interface SummaryRow {
  row_number: number;
  match_status: string;
  issue: string | null;
}

export interface MissingColumn {
  field: string;
  label: string;
  /** Column names the import recognises for it. */
  accepts: string[];
  /** The sentence to show. */
  message: string;
}

export interface SetupValue {
  value: string;
  rows: number;
}

export interface SetupGroup {
  kind: 'client' | 'rep' | 'product' | 'plan' | 'product_type';
  /** Heading, e.g. "Reps not found". */
  title: string;
  /** What to do about it. */
  fix: string;
  values: SetupValue[];
}

export interface FileSummary {
  counts: { total: number; ready: number; with_warnings: number; held: number; skipped: number };
  missing_columns: MissingColumn[];
  setup_needed: SetupGroup[];
}

/** Notes on a matched row that are information, not missing data. */
const NOTE_PREFIXES = ['Rep matched by name', 'Will create', 'Accepted as a possible duplicate', 'Sale: imported as a possible duplicate'];

const isWarningLine = (line: string) => line.trim() !== '' && !NOTE_PREFIXES.some((p) => line.startsWith(p));

const lines = (issue: string | null): string[] => (issue ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

/** Single words too vague to suggest as a column name on their own. */
const GENERIC_NAMES = new Set(['code', 'name', 'date', 'type', 'id', 'status', 'value']);

/** Required fields the mapping leaves without a column, with the column names that would work. */
export function missingColumns(
  fields: TargetField[],
  mapping: Record<string, string | null | undefined>,
  /** Required fields the file supplies another way (product types from yes/no columns or a plan name). */
  satisfied: string[] = [],
): MissingColumn[] {
  return fields
    .filter((f) => f.required && !mapping[f.field] && !satisfied.includes(f.field))
    .map((f) => {
      const label = fieldLabel(f.field);
      // Distinct names (case-insensitive), without bare generic words like "code" that would mislead.
      const seenNames = new Set<string>();
      const accepts: string[] = [];
      for (const raw of [f.label, ...f.aliases]) {
        const name = raw.trim();
        const key = name.toLowerCase();
        if (!name || seenNames.has(key) || GENERIC_NAMES.has(key)) continue;
        seenNames.add(key);
        accepts.push(name.charAt(0).toUpperCase() + name.slice(1));
      }
      accepts.splice(6);
      const quoted = accepts.map((a) => `"${a}"`);
      const names = quoted.length > 1 ? `${quoted.slice(0, -1).join(', ')} or ${quoted[quoted.length - 1]}` : quoted[0];
      return {
        field: f.field,
        label,
        accepts,
        message: `No column for ${label}. Name a column ${names}, or pick it in the column mapping.`,
      };
    });
}

/** One pattern per kind of "set this up first" message. */
const SETUP_PATTERNS: { kind: SetupGroup['kind']; title: string; fix: string; re: RegExp; value: (m: RegExpExecArray) => string }[] = [
  { kind: 'client', title: 'Clients not found', fix: 'Add them under Clients, or fix the code in the file.', re: /^Client: "(.+?)" was not found/, value: (m) => m[1] },
  { kind: 'rep', title: 'Reps not found', fix: 'Add them under Reps, or fill in their partner code.', re: /^Rep: "(.+?)" was not found among active reps/, value: (m) => m[1] },
  { kind: 'rep', title: 'Rep names that match more than one rep', fix: 'Use the rep code or partner code in the file.', re: /^Rep: "(.+?)" matches more than one rep/, value: (m) => m[1] },
  {
    kind: 'product',
    title: 'Products not set up',
    fix: 'Add the product under Clients. Sales already imported without it can then have it added.',
    re: /^Product types: (\S+) has no (.+?) product/,
    value: (m) => `${m[1]}: ${m[2]}`,
  },
  {
    kind: 'plan',
    title: 'Plans not found (the default product was used)',
    fix: 'Add the plan under Clients with the same name, or check the plan on those sales.',
    re: /^Product: "(.+?)" is not one of (\S+?)'s products/,
    value: (m) => `${m[2]}: ${m[1]}`,
  },
  {
    kind: 'product_type',
    title: 'Unknown product types (left off)',
    fix: 'Fix the spelling in the file, or add the type in Commission config if it is new.',
    re: /^Product types: ((?:"[^"]+"(?:, )?)+) (?:is|are) not (?:a )?known product types?/,
    value: (m) => m[1],
  },
];

/** The file summary from the rows' statuses and standard messages. */
export function summariseFile(input: {
  rows: SummaryRow[];
  liveSales: boolean;
  fields?: TargetField[];
  mapping?: Record<string, string | null | undefined>;
  satisfied?: string[];
}): FileSummary {
  const counts = { total: input.rows.length, ready: 0, with_warnings: 0, held: 0, skipped: 0 };
  const tallies = new Map<string, { group: SetupGroup; byValue: Map<string, number> }>();

  for (const row of input.rows) {
    const rowLines = lines(row.issue);
    if (row.match_status === 'matched') {
      // A held duplicate after commit is `matched` with the held note.
      if (rowLines.some((l) => l.startsWith('Sale: imported as a possible duplicate'))) counts.held += 1;
      else if (rowLines.some(isWarningLine)) counts.with_warnings += 1;
      else counts.ready += 1;
    } else if (row.match_status === 'duplicate' && input.liveSales) {
      counts.held += 1;
    } else {
      counts.skipped += 1; // error / unmatched / ignored / a non-live duplicate
    }

    // Each setup item counts once per row, even if a row mentions it twice.
    const seen = new Set<string>();
    for (const line of rowLines) {
      for (const p of SETUP_PATTERNS) {
        const m = p.re.exec(line);
        if (!m) continue;
        const values = p.kind === 'product_type' ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [p.value(m)];
        for (const value of values) {
          const key = `${p.title}|${value}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const t = tallies.get(p.title) ?? { group: { kind: p.kind, title: p.title, fix: p.fix, values: [] }, byValue: new Map() };
          t.byValue.set(value, (t.byValue.get(value) ?? 0) + 1);
          tallies.set(p.title, t);
        }
      }
    }
  }

  const setup_needed = [...tallies.values()].map(({ group, byValue }) => ({
    ...group,
    values: [...byValue.entries()].map(([value, rows]) => ({ value, rows })).sort((a, b) => b.rows - a.rows || a.value.localeCompare(b.value)),
  }));

  return {
    counts,
    missing_columns: input.fields && input.mapping ? missingColumns(input.fields, input.mapping, input.satisfied) : [],
    setup_needed,
  };
}
