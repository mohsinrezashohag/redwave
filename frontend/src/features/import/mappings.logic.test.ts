import { describe, expect, it } from 'vitest';
import { KINDS } from './import.types';
import { kindsForMapping, mappingsForKind } from './mappings.logic';
import type { ImportFieldMapping } from './import.types';

const m = (id: string, source_type: ImportFieldMapping['source_type'], mapping_json: Record<string, string>): ImportFieldMapping => ({
  id,
  name: id,
  source_type,
  client_id: null,
  mapping_json,
  created_by: 'u1',
  batch_count: 0,
});
const kind = (k: string) => KINDS.find((x) => x.kind === k)!;

describe('saved mapping ↔ import type', () => {
  const clients = m('clients', 'master_migration', { client_code: 'Code', market: 'Country' });

  it('a clients mapping is not offered when importing reps', () => {
    expect(mappingsForKind([clients], kind('create_reps'))).toEqual([]);
    expect(mappingsForKind([clients], kind('create_clients'))).toEqual([clients]);
  });

  it('never crosses sources', () => {
    expect(kindsForMapping(clients).every((k) => k.source_type === 'master_migration')).toBe(true);
  });

  it('a mapping that fits no type of its source is offered for all of them, never hidden', () => {
    const legacy = m('old', 'master_migration', { some_old_field: 'X' });
    const offered = kindsForMapping(legacy).map((k) => k.kind);
    expect(offered).toEqual(KINDS.filter((k) => k.source_type === 'master_migration').map((k) => k.kind));
  });
});
