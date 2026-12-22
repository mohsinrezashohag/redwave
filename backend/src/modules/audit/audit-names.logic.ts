/**
 * Audit names — PURE. Collects the internal ids an audit row mentions (its record id and any uuid inside
 * before/after) so the read endpoint can resolve them to the names people know ("Jane Doe (REDWAVE32)",
 * "Valley Fiber", "Sale 2026-12-24-RF"). The History panel and the audit log then show names, never ids.
 * — 2026-12-23 (no technical details on screen)
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v);
}

function walk(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 4 || value === null || value === undefined) return;
  if (isUuid(value)) {
    out.add(value.toLowerCase());
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) walk(v, out, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) walk(v, out, depth + 1);
  }
}

/** Every uuid the rows mention: record ids + any uuid inside before/after JSON. */
export function collectAuditIds(
  rows: Array<{ entity_id?: string | null; before_json?: unknown; after_json?: unknown }>,
): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    if (isUuid(r.entity_id)) out.add(r.entity_id.toLowerCase());
    walk(r.before_json, out);
    walk(r.after_json, out);
  }
  return [...out];
}

/** The subset of `names` a row needs, so each row carries only its own lookups. */
export function namesForRow(
  row: { entity_id?: string | null; before_json?: unknown; after_json?: unknown },
  names: Map<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of collectAuditIds([row])) {
    const name = names.get(id);
    if (name) out[id] = name;
  }
  return out;
}
