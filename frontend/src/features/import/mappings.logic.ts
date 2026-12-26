/**
 * Which import types a saved mapping belongs to. A mapping is stored per SOURCE (client report, sales entry,
 * migration), but one source covers several import types: every master-data migration shares
 * `master_migration`. So a mapping saved for Reps would otherwise be offered when importing Clients.
 *
 * A mapping fits an import type when every field it maps is a field of that type's template. A mapping that
 * fits none of its source's types (an old one, saved before a field was renamed) is offered for all of them
 * rather than hidden, so nothing saved ever disappears from the picker.
 */
import { KINDS } from './import.types';
import { templateForKind } from './templates';
import type { ImportFieldMapping, KindDef } from './import.types';

function fieldsOf(kind: KindDef): Set<string> {
  return new Set((templateForKind(kind.kind)?.fields ?? []).map((f) => f.field));
}

function fits(mapping: ImportFieldMapping, kind: KindDef): boolean {
  if (kind.source_type !== mapping.source_type) return false;
  const keys = Object.keys(mapping.mapping_json ?? {});
  if (keys.length === 0) return false;
  const fields = fieldsOf(kind);
  return keys.every((k) => fields.has(k));
}

/** The import types a mapping is offered for. */
export function kindsForMapping(mapping: ImportFieldMapping): KindDef[] {
  const exact = KINDS.filter((k) => fits(mapping, k));
  return exact.length > 0 ? exact : KINDS.filter((k) => k.source_type === mapping.source_type);
}

/** The saved mappings to offer when importing this type. */
export function mappingsForKind(mappings: ImportFieldMapping[], kind: KindDef): ImportFieldMapping[] {
  return mappings.filter((m) => kindsForMapping(m).some((k) => k.kind === kind.kind));
}
