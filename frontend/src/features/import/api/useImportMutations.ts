/**
 * Import mutations — REAL multipart upload + remap + reconcile + commit + mapping CRUD. The UI does NO
 * matching/commit logic: STAGE uploads a file (the backend parses/cleans/auto-maps/classifies); REMAP
 * re-applies an adjusted mapping; RECONCILE asks the backend to match/edit/ignore; COMMIT is the backend's
 * ATOMIC + IDEMPOTENT apply (#8), gated server-side. All invalidate the import cache. Toasts at the call site.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../api/client';
import { unwrap } from '../../../lib/query/unwrap';
import { multipartPost } from '../../../lib/api/multipartUpload';
import { getAccessToken } from '../../../api/auth-store';
import { ApiError } from '../../../lib/api/apiError';
import { importKeys } from './keys';
import type {
  CreateMappingBody,
  UpdateMappingBody,
  ImportBatch,
  ImportFieldMapping,
  ImportPreview,
  ImportSingleRowResult,
  ImportSourceType,
  ImportType,
  ReconcileBody,
  RemapBody,
  StagedImport,
} from '../import.types';

export interface StageInput {
  file: File;
  source_type: ImportSourceType;
  import_type: ImportType;
  client_id?: string;
  field_mapping_id?: string;
  reconcile_total?: string;
  /** Worksheet to read (Excel only). Omit to let the server pick the best-matching sheet. */
  sheet?: string;
  /** Historical sales only — create the referenced client / rep / product when it doesn't exist yet. */
  create_missing?: boolean;
}

function stageForm(input: StageInput): FormData {
  const form = new FormData();
  form.append('file', input.file);
  form.append('source_type', input.source_type);
  form.append('import_type', input.import_type);
  if (input.client_id) form.append('client_id', input.client_id);
  if (input.field_mapping_id) form.append('field_mapping_id', input.field_mapping_id);
  if (input.reconcile_total) form.append('reconcile_total', input.reconcile_total);
  if (input.sheet) form.append('sheet', input.sheet);
  if (input.create_missing) form.append('create_missing', 'true');
  return form;
}

export function useStageImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: StageInput) => multipartPost<StagedImport>('/v1/imports', stageForm(input)),
    onSuccess: () => qc.invalidateQueries({ queryKey: importKeys.all }),
  });
}

/**
 * DRY RUN — the same file, the same server path, but nothing is written. Lets the operator see the chosen
 * sheet, the detected header row, the mapping and the blocking problems BEFORE a batch exists. Deliberately
 * does NOT invalidate the import cache: it creates nothing.
 */
export function usePreviewImport() {
  return useMutation({
    mutationFn: (input: StageInput) => multipartPost<ImportPreview>('/v1/imports/preview', stageForm(input)),
  });
}

export function useRemap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RemapBody }) =>
      unwrap<StagedImport>(api.POST('/v1/imports/{id}/remap', { params: { path: { id } }, body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: importKeys.all }),
  });
}

export function useReconcile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ReconcileBody }) =>
      unwrap<ImportBatch>(api.POST('/v1/imports/{id}/reconcile', { params: { path: { id } }, body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: importKeys.all }),
  });
}

export function useCommit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap<ImportBatch>(api.POST('/v1/imports/{id}/commit', { params: { path: { id } } })),
    // Also after a refusal: the server marks the refused rows skipped with their reason (2026-12-12), and the
    // rows table must show them at once.
    onSettled: () => qc.invalidateQueries({ queryKey: importKeys.all }),
  });
}

export function useSaveMapping() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateMappingBody) => unwrap<ImportFieldMapping>(api.POST('/v1/import-mappings', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: importKeys.mappingsAll() }),
  });
}

/** Rename a saved mapping and/or replace its columns. A name already used for the same source is a 409. */
export function useUpdateMapping() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateMappingBody }) =>
      unwrap<ImportFieldMapping>(api.PATCH('/v1/import-mappings/{id}', { params: { path: { id } }, body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: importKeys.mappingsAll() }),
  });
}

/** Delete a saved mapping. Batches staged with it keep their rows; they only lose the link. */
export function useDeleteMapping() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/v1/import-mappings/{id}', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: importKeys.mappingsAll() }),
  });
}

/** Download the per-row error report (CSV) for a batch — a raw GET (text), triggers a browser download. */
export async function downloadErrorReport(id: string): Promise<void> {
  const base = import.meta.env.VITE_API_BASE_URL?.trim() || '';
  const token = getAccessToken();
  const res = await fetch(`${base}/v1/imports/${id}/error-report`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    throw new ApiError(res.status, `Could not download the error report (${res.status})`);
  }
  const blob = new Blob([await res.text()], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `import-errors-${id.slice(0, 8)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Fix and import ONE skipped row of a committed import (2026-11-30). Sends only the corrected values; the
 * server re-checks the row against today's data and imports it, or returns the new reason on `row.issue`.
 */
export function useImportSingleRow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rowId, mappedData }: { id: string; rowId: string; mappedData: Record<string, string> }) =>
      unwrap<ImportSingleRowResult>(
        api.POST('/v1/imports/{id}/rows/{rowId}/import', { params: { path: { id, rowId } }, body: { mapped_data: mappedData } }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: importKeys.all }),
  });
}
