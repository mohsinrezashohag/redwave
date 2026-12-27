/**
 * Export-layout hooks. The registry drives the picker; saving is validated server-side and a 422 carries
 * the named reasons (a foreign field, a broken money block, a missing required column).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../api/client';
import { unwrap } from '../../../lib/query/unwrap';
import { unwrapList } from '../../../lib/query/unwrapList';
import type {
  DeletedExportLayout,
  ExportLayout,
  ExportRegistryEntry,
  ReviseExportLayoutBody,
  SaveExportLayoutBody,
} from '../exportLayouts.types';

export const exportLayoutKeys = {
  all: ['export-layouts'] as const,
  registry: () => ['export-layouts', 'registry'] as const,
  list: (reportType?: string) => ['export-layouts', 'list', reportType ?? 'all'] as const,
};

export function useExportRegistry(enabled = true) {
  return useQuery({
    queryKey: exportLayoutKeys.registry(),
    queryFn: () => unwrapList<ExportRegistryEntry>(api.GET('/v1/export-layouts/registry')),
    enabled,
  });
}

export function useExportLayouts(reportType?: string, enabled = true) {
  return useQuery({
    queryKey: exportLayoutKeys.list(reportType),
    queryFn: () =>
      unwrapList<ExportLayout>(
        api.GET('/v1/export-layouts', { params: { query: { report_type: reportType } } }),
      ),
    enabled,
  });
}

export function useSaveExportLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveExportLayoutBody) =>
      unwrap<ExportLayout>(api.POST('/v1/export-layouts', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: exportLayoutKeys.all }),
  });
}

/** Edit a saved layout: the server stores a new version and puts it in use (the old one stays for history). */
export function useReviseExportLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ReviseExportLayoutBody }) =>
      unwrap<ExportLayout>(api.PUT('/v1/export-layouts/{id}', { params: { path: { id } }, body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: exportLayoutKeys.all }),
  });
}

/** Put a saved layout in use, or stop using it (the export then uses the built-in default). */
export function useSetExportLayoutInUse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, inUse }: { id: string; inUse: boolean }) =>
      inUse
        ? unwrap<ExportLayout>(api.POST('/v1/export-layouts/{id}/activate', { params: { path: { id } } }))
        : unwrap<ExportLayout>(api.POST('/v1/export-layouts/{id}/deactivate', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: exportLayoutKeys.all }),
  });
}

/**
 * Delete a layout (2026-12-28): it leaves the list for good. The server keeps it hidden so a statement issued
 * with it still prints the same. Deleting the layout in use puts the report back on the built-in default.
 */
export function useDeleteExportLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap<DeletedExportLayout>(api.DELETE('/v1/export-layouts/{id}', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: exportLayoutKeys.all }),
  });
}
