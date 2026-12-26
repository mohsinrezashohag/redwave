/** Query-key factories for the Import feature (mirrors the Documents / Billing playbook). */
import type { ImportFilters, ImportSourceType } from '../import.types';

export const importKeys = {
  all: ['import'] as const,
  list: (filters: ImportFilters) => ['import', 'list', filters] as const,
  batch: (id: string) => ['import', 'batch', id] as const,
  /** Every saved-mapping query starts with this prefix, so invalidating it refreshes all of them. */
  mappingsAll: () => ['import', 'mappings'] as const,
  mappings: (source_type?: ImportSourceType) => ['import', 'mappings', source_type ?? 'all'] as const,
};
