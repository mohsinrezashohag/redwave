/**
 * Cleaning — PURE & deterministic (no I/O). Normalises parsed cell values per system-field TYPE so the
 * downstream classifiers/handlers receive clean data: whitespace trimmed, **dates → 'YYYY-MM-DD'** (the
 * cell's own calendar day — never timezone-shifted, so an explicit date never drifts), **money → an exact
 * decimal STRING** (strip `$`/commas, ≤2dp, never float, #1), **codes normalised** (UPPER-cased — kills the
 * VF/Vf legacy inconsistency), missing → `null`. Unknown fields get whitespace-trim only. — SRS §15 IMP-004
 */
import { RawRow } from './mapping.logic';

export type FieldType = 'text' | 'date' | 'money' | 'code' | 'int' | 'bool' | 'email';

/** A plain email shape check: something@something.tld, no spaces. Lower-cased. Anything else → null. */
export function coerceEmail(v: unknown): string | null {
  const s = normWs(v);
  if (s === null) return null;
  const lower = s.toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lower) ? lower : null;
}

/** Trim whitespace; empty → null. The base normalisation for every cell. */
export function normWs(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function ymd(y: number, m: number, d: number): string | null {
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Coerce a date cell to 'YYYY-MM-DD'. Handles a JS Date (from exceljs — uses its UTC calendar day, so a
 * date-only cell never shifts), ISO strings, North-American M/D/Y, and Excel serial numbers. Unparseable → null.
 */
export function coerceDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) {
    return ymd(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  }
  const s = String(v).trim();
  if (s === '') return null;
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(s)) {
    const [y, m, d] = s.slice(0, 10).split('-');
    return ymd(Number(y), Number(m), Number(d));
  }
  const slash = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (slash) {
    const [, mo, d, y] = slash;
    const year = y.length === 2 ? Number(`20${y}`) : Number(y);
    return ymd(year, Number(mo), Number(d)); // North-American month/day/year
  }
  if (/^\d+(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 59) {
      // Excel serial → days since 1899-12-30 (the 1900 leap-year bug offset 25569 to the unix epoch).
      const dt = new Date((serial - 25569) * 86400 * 1000);
      return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
  }
  return null;
}

/** Coerce a money cell to an exact decimal STRING (≤2dp). Strips `$`/commas; accounting `(123.45)` → `-123.45`. */
export function coerceMoney(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  let s = String(v).trim();
  if (/^\(.*\)$/.test(s)) s = `-${s.slice(1, -1)}`; // accounting negatives
  s = s.replace(/[$,\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const neg = s.startsWith('-');
  const abs = neg ? s.slice(1) : s;
  const [int, frac = ''] = abs.split('.');
  const cents = `${frac}00`.slice(0, 2);
  return `${neg ? '-' : ''}${int || '0'}.${cents}`;
}

/** Coerce an integer cell to a numeric string. */
export function coerceInt(v: unknown): string | null {
  const s = normWs(v);
  if (s === null) return null;
  const n = s.replace(/[,\s]/g, '');
  return /^-?\d+$/.test(n) ? n : null;
}

/** Normalise a code/identifier: trim + UPPER-case (so VF and Vf collapse to one). */
export function normCode(v: unknown): string | null {
  const s = normWs(v);
  return s ? s.toUpperCase() : null;
}

/**
 * Coerce a boolean-ish cell to the string `'true'` / `'false'`. Excel hands us a real boolean, a formula
 * result, `Yes`/`Y`/`1`, or the word `TRUE` in any case — all of which meant subtly different things to the
 * per-handler regexes that used to do this. Anything unrecognised → null (absent, not false), so a required
 * flag can still be reported as missing rather than silently reading as "no".
 */
export function coerceBool(v: unknown): string | null {
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  const s = normWs(v);
  if (s === null) return null;
  if (/^(true|yes|y|1|x)$/i.test(s)) return 'true';
  if (/^(false|no|n|0)$/i.test(s)) return 'false';
  return null;
}

/** Read a cleaned boolean field. A `bool`-typed cell is already `'true'`/`'false'`; anything else is false. */
export function isTrue(v: unknown): boolean {
  return coerceBool(v) === 'true';
}

/** Clean a single value by its field type. */
export function cleanValue(value: unknown, type: FieldType): string | null {
  switch (type) {
    case 'date':
      return coerceDate(value);
    case 'money':
      return coerceMoney(value);
    case 'code':
      return normCode(value);
    case 'int':
      return coerceInt(value);
    case 'bool':
      return coerceBool(value);
    case 'email':
      return coerceEmail(value);
    default:
      return normWs(value);
  }
}

/** Clean every field of a mapped row by its declared type; unknown fields get whitespace-trim only. */
export function cleanMappedRow(mapped: RawRow, fieldTypes: Record<string, FieldType>): RawRow {
  const out: RawRow = {};
  const invalid: Record<string, string> = {};
  for (const [field, value] of Object.entries(mapped)) {
    const cleaned = cleanValue(value, fieldTypes[field] ?? 'text');
    out[field] = cleaned;
    // A non-blank cell that cleaned to null did not parse: remember it (see `invalidFields`).
    if (cleaned === null && normWs(value) !== null) invalid[field] = normWs(value)!;
  }
  if (Object.keys(invalid).length > 0) INVALID.set(out, invalid);
  return out;
}

// ── Invalid-value marker (2026-11-16) ────────────────────────────────────────────────────────────
// Cleaning turns BOTH a blank cell and an unparseable one into null, but the operator needs to hear two
// different things: "sale_date is required" vs "sale_date is not a valid date (YYYY-MM-DD)". The original
// text of every non-blank cell that failed to parse is remembered here, keyed by the cleaned row object, so a
// classifier can tell them apart without the marker ever being written into the staged mapped_data.
const INVALID = new WeakMap<RawRow, Record<string, string>>();

/** Field → the original text of a non-blank value that could not be parsed for its type. */
export function invalidFields(row: RawRow): Record<string, string> {
  return INVALID.get(row) ?? {};
}

/** Forget a field's parse failure once a placeholder replaced it (2026-11-30, salvage placeholders). */
export function forgetInvalid(row: RawRow, field: string): void {
  const invalid = INVALID.get(row);
  if (invalid) delete invalid[field];
}

/** The parse-failure message for a field's type. Kept for callers outside the classifiers; see issue-format. */
export function invalidMessage(field: string, type: FieldType): string {
  switch (type) {
    case 'date':
      return `${field} is not a valid date (YYYY-MM-DD)`;
    case 'money':
      return `${field} is not a valid amount`;
    case 'int':
      return `${field} is not a valid whole number`;
    case 'bool':
      return `${field} is not a valid yes/no value`;
    case 'email':
      return `${field} is not a valid email address`;
    default:
      return `${field} is not valid`;
  }
}
