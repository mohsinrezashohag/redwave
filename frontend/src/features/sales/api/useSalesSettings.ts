/** The org sales settings (2026-12-25): the "Sales need manager validation" switch. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../api/client';
import { unwrap } from '../../../lib/query/unwrap';
import type { components } from '../../../api/generated/schema';

export type SalesSettings = components['schemas']['SalesSettingsResponse'];
const KEY = ['sales-settings'] as const;

export function useSalesSettings(enabled = true) {
  return useQuery({ queryKey: KEY, queryFn: () => unwrap<SalesSettings>(api.GET('/v1/sales-settings')), enabled });
}

export function useSaveSalesSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { require_manager_validation: boolean }) =>
      unwrap<SalesSettings>(api.PATCH('/v1/sales-settings', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}
