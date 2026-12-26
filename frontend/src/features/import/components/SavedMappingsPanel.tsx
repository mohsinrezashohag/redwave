/**
 * SavedMappingsPanel — the saved column mappings (IMP-002) on the Data Import home: what each one is for, how
 * often it was used, and Rename / Delete. Columns are corrected from a batch's Column mapping card ("Update"),
 * where the file's real headers are at hand.
 *
 * Read `import:view`; rename and delete `import:edit` (the server is the gate).
 */
import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import {
  Button,
  Card,
  FormField,
  Input,
  Modal,
  ModalClose,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useConfirm,
  useToast,
} from '../../../components/ui';
import { DataState } from '../../../components/data/DataState';
import { RowActions } from '../../../components/data/RowActions';
import { useCan } from '../../../auth/useCan';
import { useApiErrorToast } from '../../../lib/api/apiError';
import { useImportMappings } from '../api/useImports';
import { useDeleteMapping, useUpdateMapping } from '../api/useImportMutations';
import { kindsForMapping } from '../mappings.logic';
import type { ImportFieldMapping } from '../import.types';
import styles from './import.module.css';

export function SavedMappingsPanel({ clientName }: { clientName: (id: string | null) => string }) {
  const canView = useCan('import:view');
  const canEdit = useCan('import:edit');
  const { toast } = useToast();
  const onError = useApiErrorToast();
  const { confirm, dialog } = useConfirm();
  const q = useImportMappings(undefined, canView);
  const remove = useDeleteMapping();
  const [renaming, setRenaming] = useState<ImportFieldMapping | null>(null);

  const rows = q.data ?? [];

  const onDelete = (m: ImportFieldMapping) =>
    confirm({
      title: `Delete "${m.name}"?`,
      description:
        m.batch_count > 0
          ? `It was used for ${m.batch_count} import${m.batch_count === 1 ? '' : 's'}. Those imports keep their rows; only the saved mapping goes.`
          : 'It will no longer be offered when you start an import.',
      confirmLabel: 'Delete',
      onConfirm: () =>
        remove.mutate(m.id, {
          onSuccess: () => toast({ title: `"${m.name}" deleted`, tone: 'success' }),
          onError,
        }),
    });

  return (
    <Card title="Saved mappings">
      <p className={styles.hint}>
        Column mappings saved from an import, offered when you start the same kind of import again. To change a
        mapping&apos;s columns, open an import that used it and press Update in its Column mapping card.
      </p>
      <DataState
        isLoading={q.isLoading}
        isError={q.isError}
        isEmpty={rows.length === 0}
        onRetry={() => q.refetch()}
        emptyNode={<p className={styles.hint}>No saved mappings yet. Save one from an import&apos;s Column mapping card.</p>}
      >
        <Table>
          <THead>
            <TR>
              <TH>Name</TH>
              <TH>Used for</TH>
              <TH>Client</TH>
              <TH align="right">Columns</TH>
              <TH align="right">Imports</TH>
              {canEdit && <TH align="right">Actions</TH>}
            </TR>
          </THead>
          <TBody>
            {rows.map((m) => (
              <TR key={m.id}>
                <TD>{m.name}</TD>
                <TD>{kindsForMapping(m).map((k) => k.label).join(', ')}</TD>
                <TD>{m.client_id ? clientName(m.client_id) : 'Any client'}</TD>
                <TD numeric>{Object.keys(m.mapping_json ?? {}).length}</TD>
                <TD numeric>{m.batch_count}</TD>
                {canEdit && (
                  <TD align="right">
                    <RowActions
                      label={`Actions for ${m.name}`}
                      items={[
                        { label: 'Rename', icon: <Pencil size={14} />, onSelect: () => setRenaming(m) },
                        { label: 'Delete', icon: <Trash2 size={14} />, danger: true, onSelect: () => onDelete(m) },
                      ]}
                    />
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      </DataState>
      <RenameMappingModal mapping={renaming} onClose={() => setRenaming(null)} />
      {dialog}
    </Card>
  );
}

function RenameMappingModal({ mapping, onClose }: { mapping: ImportFieldMapping | null; onClose: () => void }) {
  const { toast } = useToast();
  const onError = useApiErrorToast();
  const update = useUpdateMapping();
  const [name, setName] = useState('');
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  // Reset the field each time the modal opens for a mapping.
  if (mapping && openedFor !== mapping.id) {
    setOpenedFor(mapping.id);
    setName(mapping.name);
  }

  const trimmed = name.trim();
  const dirty = !!mapping && trimmed !== mapping.name;

  const onSave = () => {
    if (!mapping || !trimmed) return;
    update.mutate(
      { id: mapping.id, body: { name: trimmed } },
      {
        onSuccess: () => {
          toast({ title: 'Mapping renamed', tone: 'success' });
          setOpenedFor(null);
          onClose();
        },
        onError,
      },
    );
  };

  return (
    <Modal
      open={!!mapping}
      onOpenChange={(o) => {
        if (!o) {
          setOpenedFor(null);
          onClose();
        }
      }}
      title="Rename mapping"
      size="sm"
      dirty={dirty}
      footer={
        <>
          <ModalClose asChild>
            <Button variant="secondary">Cancel</Button>
          </ModalClose>
          <Button variant="primary" loading={update.isPending} disabled={!dirty || !trimmed} onClick={onSave}>
            Save
          </Button>
        </>
      }
    >
      <FormField label="Name">
        <Input
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSave();
          }}
          autoFocus
        />
      </FormField>
    </Modal>
  );
}
