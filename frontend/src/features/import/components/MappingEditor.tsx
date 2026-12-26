/**
 * MappingEditor — adjust + save the column→field mapping for a staged batch (IMP-002). The server already
 * auto-suggested a mapping at upload; this lets the operator fix mismatches: each system field → a Select of
 * the parsed source columns. "Apply" re-maps + re-classifies the stored rows (remap, no re-upload); "Save"
 * persists a reusable mapping for next time (a name already saved offers to replace it), and when the batch was
 * staged with a saved mapping, "Update" stores the corrected columns back into it. The system fields come from the target template; the source
 * columns from the rows' raw_data keys.
 */
import { Save, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button, Card, FormField, Input, Select, useConfirm, useToast } from '../../../components/ui';
import { ApiError, useApiErrorToast } from '../../../lib/api/apiError';
import { useCan } from '../../../auth/useCan';
import { useImportMappings } from '../api/useImports';
import { useRemap, useSaveMapping, useUpdateMapping } from '../api/useImportMutations';
import { templateForKind } from '../templates';
import styles from './import.module.css';
import type { ImportBatch, KindDef } from '../import.types';

const NONE = '__none__';

/**
 * There is NO client-side guessing here, deliberately.
 *
 * This panel used to recompute its own mapping with a crude normalized-contains match that ignored the
 * target's field ALIASES entirely — while the copy told the operator "the server auto-suggested a mapping at
 * upload". So the screen showed a mapping the server had never applied (MPU ID → TV, Customer → Agent ID),
 * and pressing Apply would have committed that fiction over the server's correct one.
 *
 * The batch now carries `applied_mapping`, which is the mapping the rows were actually classified with.
 * Display exactly that.
 */

export function MappingEditor({ batch, kind }: { batch: ImportBatch; kind?: KindDef }) {
  const { toast } = useToast();
  const onError = useApiErrorToast();
  const remap = useRemap();
  const save = useSaveMapping();
  const update = useUpdateMapping();
  const { confirm, dialog } = useConfirm();
  const canEditMappings = useCan('import:edit');
  const savedQ = useImportMappings(batch.source_type);
  // The saved mapping this batch was staged with, if it still exists: its columns can be updated in place.
  const linked = (savedQ.data ?? []).find((m) => m.id === batch.field_mapping_id);

  const fields = templateForKind(kind?.kind ?? '')?.fields ?? [];
  const sourceColumns = useMemo(() => {
    const cols = new Set<string>();
    for (const r of (batch.import_rows ?? []).slice(0, 20)) {
      Object.keys((r.raw_data ?? {}) as Record<string, unknown>).forEach((k) => cols.add(k));
    }
    return [...cols];
  }, [batch.import_rows]);

  const [mapping, setMapping] = useState<Record<string, string>>(() => ({ ...(batch.applied_mapping ?? {}) }));
  const [mappingName, setMappingName] = useState('');

  if (fields.length === 0 || sourceColumns.length === 0) return null;

  const toBody = () => Object.fromEntries(Object.entries(mapping).filter(([, col]) => col && col !== NONE));

  const onApply = () =>
    remap.mutate(
      { id: batch.id, body: { mapping_json: toBody() } },
      { onSuccess: () => toast({ title: 'Mapping applied', tone: 'success' }), onError },
    );

  const replace = (id: string, name: string) =>
    update.mutate(
      { id, body: { mapping_json: toBody() } },
      { onSuccess: () => { toast({ title: `"${name}" updated`, tone: 'success' }); setMappingName(''); }, onError },
    );

  const onSave = () => {
    const name = mappingName.trim();
    if (!name) return;
    save.mutate(
      { name, source_type: batch.source_type, client_id: batch.client_id ?? undefined, mapping_json: toBody() },
      {
        onSuccess: () => { toast({ title: 'Mapping saved', tone: 'success' }); setMappingName(''); },
        onError: (err) => {
          // Same name already saved for this source: offer to replace it rather than adding a duplicate.
          const existing = err instanceof ApiError && err.status === 409 ? (err.details as { existing_id?: string } | undefined)?.existing_id : undefined;
          if (existing && canEditMappings) {
            confirm({
              title: `Replace "${name}"?`,
              description: 'A saved mapping already has this name. Replacing it stores these columns under it. Imports already done are not affected.',
              confirmLabel: 'Replace',
              destructive: false,
              onConfirm: () => replace(existing, name),
            });
          } else {
            onError(err);
          }
        },
      },
    );
  };

  return (
    <Card title="Column mapping">
      <p className={styles.hint}>
        This is the mapping the server applied to these rows. Adjust any mismatch and click Apply to re-check the rows.
        A field left “Not mapped” is left out of every row.
      </p>
      <div className={styles.mapGrid}>
        {fields.map((fld) => (
          <FormField key={fld.field} label={`${fld.label}${fld.required ? ' *' : ''}`}>
            <Select
              options={[{ value: NONE, label: 'Not mapped' }, ...sourceColumns.map((c) => ({ value: c, label: c }))]}
              value={mapping[fld.field] ?? NONE}
              onValueChange={(v) => setMapping((m) => ({ ...m, [fld.field]: v }))}
            />
          </FormField>
        ))}
      </div>
      <div className={styles.mapActions}>
        <Button leftIcon={<Wand2 size={16} />} variant="primary" size="sm" loading={remap.isPending} onClick={onApply}>Apply mapping</Button>
        <Input value={mappingName} onChange={(e) => setMappingName(e.target.value)} placeholder="Save as… (e.g. RF Now monthly)" maxLength={120} />
        <Button leftIcon={<Save size={16} />} variant="secondary" size="sm" loading={save.isPending} disabled={!mappingName.trim() || update.isPending} onClick={onSave}>Save mapping</Button>
        {linked && canEditMappings && (
          <Button variant="tertiary" size="sm" loading={update.isPending} disabled={save.isPending} onClick={() => replace(linked.id, linked.name)}>
            Update “{linked.name}”
          </Button>
        )}
      </div>
      {dialog}
    </Card>
  );
}
