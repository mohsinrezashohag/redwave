/**
 * RepEquipmentPanel — assets issued to a rep (iPad, ID card, car magnet…) with their deposit, tracked through
 * assigned → returned / withheld (SRS HRM-006). hrm:view to see; hrm:edit to assign / edit / return / withhold
 * and to attach or replace the asset's photo or PDF; hrm:delete to delete (to Recently deleted for 30 days,
 * restorable) — all server-enforced. The rep sees their own assets on My Account and can open the file.
 * Deposit is a money STRING (#1), displayed, never computed. Withholding a deposit confirms first. Tokens only.
 * (Asset files + Recently deleted: team request 2026-12-27, "view and options like documents".)
 */
import { useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Ban, Eye, Paperclip, Pencil, Plus, RotateCcw, Trash2, Undo2, Upload, UserCheck } from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmDialog,
  DatePicker,
  FileUpload,
  FormField,
  Input,
  Modal,
  ModalClose,
  MoneyInput,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useConfirm,
  useToast,
  type MenuEntry,
} from '../../../components/ui';
import { DataState } from '../../../components/data/DataState';
import { RowActions } from '../../../components/data/RowActions';
import { FilePreviewDialog } from '../../../components/data/FilePreviewDialog';
import { useApiErrorToast } from '../../../lib/api/apiError';
import { useCan } from '../../../auth/useCan';
import { money } from '../../../lib/format/money';
import { displayDate, todayIso } from '../../../lib/format/date';
import { prepareForUpload } from '../../../lib/files/compressImage';
import { uploadStoredFile } from '../../../lib/files/uploadStoredFile';
import {
  useAssignEquipment,
  useDeleteEquipment,
  useDeletedEquipment,
  useEquipmentFileUrl,
  useMyEquipment,
  useRepEquipment,
  useRestoreEquipment,
  useUpdateEquipment,
} from '../api/useRepProfile';
import type { DeletedRepEquipment, EquipmentStatus, RepEquipment } from '../reps.types';
import styles from './reps.module.css';

// iPad, ID card and car magnet are what Redwave hands every rep (team request 2026-12-27).
const TYPES = ['iPad', 'ID card', 'Car magnet', 'Phone', 'Laptop', 'Tablet'] as const;
/** What the identifier is for each type: the IMEI for an iPad, the card number for an ID card. */
const IDENTIFIER: Record<string, { label: string; placeholder: string }> = {
  iPad: { label: 'IMEI', placeholder: '356938035643809' },
  'ID card': { label: 'Card number', placeholder: 'RW-0142' },
  'Car magnet': { label: 'Magnet number or label', placeholder: 'Magnet 1' },
  Phone: { label: 'IMEI', placeholder: '356938035643809' },
};
const DEFAULT_IDENTIFIER = { label: 'Serial number / asset tag', placeholder: 'DMPXK2Q1LMPF' };
const OTHER = '__other__';
const TYPE_OPTIONS = [...TYPES.map((t) => ({ value: t, label: t })), { value: OTHER, label: 'Other…' }];
const ACCEPT = 'image/jpeg,image/png,application/pdf';

const STATUS_TONE: Record<EquipmentStatus, 'info' | 'success' | 'danger'> = {
  assigned: 'info',
  returned: 'success',
  withheld: 'danger',
};
const STATUS_LABEL: Record<EquipmentStatus, string> = { assigned: 'Assigned', returned: 'Returned', withheld: 'Deposit withheld' };

/** Upload a chosen photo / PDF through the unified pipeline; images are compressed first. Returns the path. */
async function uploadAssetFile(file: File): Promise<string> {
  const prepared = await prepareForUpload(file);
  const stored = await uploadStoredFile({ file: prepared, purpose: 'asset', displayName: file.name });
  return stored.path;
}

/** `self` = the signed-in rep's own assets (My Account): token-scoped read, View only. */
export function RepEquipmentPanel({ repId, self = false }: { repId: string; self?: boolean }) {
  const isHr = useCan('hrm:edit');
  const canDeleteHr = useCan('hrm:delete');
  const canEdit = isHr && !self;
  const canDelete = canDeleteHr && !self;
  // Both hooks run (rules of hooks); only the one for this view is enabled.
  const adminList = useRepEquipment(repId, !self);
  const ownList = useMyEquipment(self);
  const list = self ? ownList : adminList;
  const update = useUpdateEquipment(repId);
  const remove = useDeleteEquipment(repId);
  const fileUrl = useEquipmentFileUrl(self);
  const onError = useApiErrorToast();
  const { toast } = useToast();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [form, setForm] = useState<{ mode: 'assign' } | { mode: 'edit'; item: RepEquipment } | null>(null);
  const [withhold, setWithhold] = useState<RepEquipment | null>(null);
  const [preview, setPreview] = useState<RepEquipment | null>(null);
  const [replacing, setReplacing] = useState<RepEquipment | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const rows = list.data ?? [];

  const setStatus = (item: RepEquipment, status: 'returned' | 'withheld', done?: () => void) =>
    update.mutate(
      { id: item.id, body: status === 'returned' ? { status, returned_date: todayIso() } : { status } },
      {
        onSuccess: () => {
          toast({ title: status === 'returned' ? 'Marked returned' : 'Deposit withheld', description: item.identifier, tone: 'success' });
          done?.();
        },
        onError,
      },
    );

  const pickFile = (item: RepEquipment) => {
    setReplacing(item);
    fileInput.current?.click();
  };
  const onFilePicked = async (file: File | undefined) => {
    const item = replacing;
    if (fileInput.current) fileInput.current.value = '';
    if (!item || !file) return;
    setUploadingId(item.id);
    try {
      const path = await uploadAssetFile(file);
      await update.mutateAsync({ id: item.id, body: { file_path: path } });
      toast({ title: item.has_file ? 'File replaced' : 'File attached', description: `${item.equipment_type} ${item.identifier}`, tone: 'success' });
    } catch (err) {
      onError(err);
    } finally {
      setUploadingId(null);
      setReplacing(null);
    }
  };

  const askDelete = (item: RepEquipment) =>
    confirm({
      title: `Move ${item.equipment_type} ${item.identifier} to Recently deleted?`,
      description: 'You can restore it for 30 days. After that it is removed for good, with its file.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () =>
        remove.mutate(item.id, {
          onSuccess: () =>
            toast({ title: 'Moved to Recently deleted', description: `${item.equipment_type} can be restored for 30 days.`, tone: 'success' }),
          onError,
        }),
    });

  const menu = (e: RepEquipment): MenuEntry[] => {
    const items: MenuEntry[] = [];
    if (e.has_file) items.push({ label: 'View', icon: <Eye size={16} />, onSelect: () => setPreview(e) });
    if (canEdit) {
      items.push({ label: 'Edit', icon: <Pencil size={16} />, onSelect: () => setForm({ mode: 'edit', item: e }) });
      items.push({
        label: e.has_file ? 'Replace file' : 'Attach photo or PDF',
        icon: e.has_file ? <Upload size={16} /> : <Paperclip size={16} />,
        disabled: uploadingId !== null,
        onSelect: () => pickFile(e),
      });
      if (e.status === 'assigned') {
        items.push({ label: 'Mark returned', icon: <Undo2 size={16} />, onSelect: () => setStatus(e, 'returned') });
        items.push({ label: 'Withhold deposit', icon: <Ban size={16} />, danger: true, onSelect: () => setWithhold(e) });
      }
    }
    if (canDelete) items.push({ label: 'Delete', icon: <Trash2 size={16} />, danger: true, onSelect: () => askDelete(e) });
    return items;
  };
  const showActions = canEdit || canDelete || rows.some((r) => r.has_file);

  return (
    <>
      {canEdit && (
        <div className={styles.panelHead}>
          <Button variant="secondary" size="sm" leftIcon={<Plus size={14} />} onClick={() => setForm({ mode: 'assign' })}>
            Assign an asset
          </Button>
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        accept={ACCEPT}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(ev) => void onFilePicked(ev.target.files?.[0])}
      />
      <DataState
        isLoading={list.isLoading}
        isError={list.isError}
        isEmpty={rows.length === 0}
        onRetry={() => list.refetch()}
        emptyNode={<p className={styles.muted}>{self ? 'No assets have been issued to you.' : 'No assets issued to this rep.'}</p>}
      >
        <Table>
          <THead>
            <TR>
              <TH>Type</TH>
              <TH>Serial / asset tag</TH>
              <TH align="right">Deposit</TH>
              <TH>Assigned</TH>
              <TH>Returned</TH>
              <TH>Status</TH>
              <TH>File</TH>
              {showActions && <TH align="right">Actions</TH>}
            </TR>
          </THead>
          <TBody>
            {rows.map((e) => {
              const items = menu(e);
              return (
                <TR key={e.id}>
                  <TD>{e.equipment_type}</TD>
                  <TD className="mono">{e.identifier}</TD>
                  <TD numeric>{money(e.deposit_amount)}</TD>
                  <TD className="mono">{displayDate(e.assigned_date)}</TD>
                  <TD className="mono">{e.returned_date ? displayDate(e.returned_date) : '—'}</TD>
                  <TD>
                    <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
                  </TD>
                  <TD>{uploadingId === e.id ? 'Uploading…' : e.has_file ? 'Attached' : '—'}</TD>
                  {showActions && (
                    <TD align="right">
                      {items.length > 0 ? <RowActions label={`Actions for ${e.equipment_type} ${e.identifier}`} items={items} iconOnly /> : '—'}
                    </TD>
                  )}
                </TR>
              );
            })}
          </TBody>
        </Table>
      </DataState>
      {canDelete && <RecentlyDeletedAssets repId={repId} />}

      <AssetFormModal
        repId={repId}
        open={form !== null}
        item={form?.mode === 'edit' ? form.item : null}
        onClose={() => setForm(null)}
      />
      <ConfirmDialog
        open={withhold !== null}
        onOpenChange={(o) => !o && setWithhold(null)}
        title="Withhold this deposit?"
        description={
          withhold
            ? `The ${money(withhold.deposit_amount)} deposit on ${withhold.equipment_type} ${withhold.identifier} will be recorded as withheld (not returned to the rep).`
            : undefined
        }
        confirmLabel="Withhold deposit"
        destructive
        loading={update.isPending}
        onConfirm={() => withhold && setStatus(withhold, 'withheld', () => setWithhold(null))}
      />
      <FilePreviewDialog
        open={preview !== null}
        onOpenChange={(o) => !o && setPreview(null)}
        title={preview ? `${preview.equipment_type} ${preview.identifier}` : ''}
        fetchUrl={async () => (await fileUrl.mutateAsync(preview?.id ?? '')).url}
      />
      {confirmDialog}
    </>
  );
}

/** Recently deleted assets (hrm:delete), restorable for 30 days. Collapsed; hidden when the bin is empty. */
function RecentlyDeletedAssets({ repId }: { repId: string }) {
  const deleted = useDeletedEquipment(repId);
  const restore = useRestoreEquipment(repId);
  const onError = useApiErrorToast();
  const { toast } = useToast();
  const rows: DeletedRepEquipment[] = deleted.data ?? [];
  if (rows.length === 0) return null;

  const onRestore = (e: DeletedRepEquipment) =>
    restore.mutate(e.id, {
      onSuccess: () => toast({ title: 'Asset restored', description: `${e.equipment_type} ${e.identifier}`, tone: 'success' }),
      onError,
    });

  return (
    <details className={styles.recentlyDeleted}>
      <summary className={styles.recentlyDeletedSummary}>Recently deleted ({rows.length})</summary>
      <p className={styles.muted}>Deleted assets can be restored for 30 days. After that they are removed for good.</p>
      <Table>
        <THead>
          <TR>
            <TH>Asset</TH>
            <TH>Deleted by</TH>
            <TH>Removed for good on</TH>
            <TH align="right">Actions</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((e) => (
            <TR key={e.id}>
              <TD>
                {e.equipment_type} <span className="mono">{e.identifier}</span>
              </TD>
              <TD>{e.deleted_by_name ?? '—'}</TD>
              <TD className="mono">{displayDate(e.purge_on)}</TD>
              <TD align="right">
                <Button
                  variant="tertiary"
                  size="sm"
                  leftIcon={<RotateCcw size={14} />}
                  onClick={() => onRestore(e)}
                  loading={restore.isPending && restore.variables === e.id}
                >
                  Restore
                </Button>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </details>
  );
}

const assetSchema = z
  .object({
    type: z.string().min(1, 'Pick a type'),
    other_type: z.string().max(50),
    identifier: z.string().trim().min(1, 'Required').max(100),
    // Optional: an ID card or a car magnet usually has no deposit. Blank is recorded as 0.00.
    deposit_amount: z.string().regex(/^(\d+(\.\d{1,2})?)?$/, 'Enter an amount, e.g. 150.00'),
    assigned_date: z.string().min(1, 'Required'),
  })
  .refine((v) => v.type !== OTHER || v.other_type.trim().length > 0, { path: ['other_type'], message: 'Name the asset' });
type AssetValues = z.infer<typeof assetSchema>;

const valuesFor = (item: RepEquipment | null): AssetValues =>
  item
    ? {
        type: (TYPES as readonly string[]).includes(item.equipment_type) ? item.equipment_type : OTHER,
        other_type: (TYPES as readonly string[]).includes(item.equipment_type) ? '' : item.equipment_type,
        identifier: item.identifier,
        deposit_amount: item.deposit_amount,
        assigned_date: item.assigned_date.slice(0, 10),
      }
    : { type: 'iPad', other_type: '', identifier: '', deposit_amount: '', assigned_date: todayIso() };

/** Assign a new asset, or edit one (`item`). An optional photo / PDF can be attached either way. */
function AssetFormModal({ repId, open, item, onClose }: { repId: string; open: boolean; item: RepEquipment | null; onClose: () => void }) {
  const assign = useAssignEquipment(repId);
  const update = useUpdateEquipment(repId);
  const onError = useApiErrorToast();
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const { control, register, handleSubmit, formState, reset } = useForm<AssetValues>({
    resolver: zodResolver(assetSchema),
    values: valuesFor(item),
    resetOptions: { keepDirtyValues: false },
  });
  const errors = formState.errors;
  const type = useWatch({ control, name: 'type' });
  const idField = IDENTIFIER[type] ?? DEFAULT_IDENTIFIER;

  const close = () => {
    reset(valuesFor(item));
    setFile(null);
    onClose();
  };
  const onSubmit = async (v: AssetValues) => {
    let file_path: string | undefined;
    try {
      if (file) {
        setUploading(true);
        file_path = await uploadAssetFile(file);
      }
    } catch (err) {
      onError(err);
      return;
    } finally {
      setUploading(false);
    }
    const details = {
      equipment_type: v.type === OTHER ? v.other_type.trim() : v.type,
      identifier: v.identifier.trim(),
      deposit_amount: v.deposit_amount.trim() || '0.00',
      assigned_date: v.assigned_date,
      ...(file_path ? { file_path } : {}),
    };
    const done = (e: RepEquipment, title: string) => {
      toast({ title, description: `${e.equipment_type} ${e.identifier}`, tone: 'success' });
      close();
    };
    if (item) update.mutate({ id: item.id, body: details }, { onSuccess: (e) => done(e, 'Asset updated'), onError });
    else assign.mutate(details, { onSuccess: (e) => done(e, 'Asset assigned'), onError });
  };

  const saving = uploading || assign.isPending || update.isPending;
  return (
    <Modal open={open} onOpenChange={(o) => !o && close()} title={item ? 'Edit asset' : 'Assign an asset'} dirty={formState.isDirty || file !== null}>
      <form className={styles.form} onSubmit={handleSubmit(onSubmit)} noValidate>
        <Controller
          control={control}
          name="type"
          render={({ field }) => (
            <FormField label="Type" required error={errors.type?.message}>
              <Select options={TYPE_OPTIONS} value={field.value} onValueChange={field.onChange} aria-label="Asset type" />
            </FormField>
          )}
        />
        {type === OTHER && (
          <FormField label="Asset" required error={errors.other_type?.message}>
            <Input {...register('other_type')} placeholder="Card reader" />
          </FormField>
        )}
        <FormField label={idField.label} required error={errors.identifier?.message}>
          <Input {...register('identifier')} placeholder={idField.placeholder} className="mono" />
        </FormField>
        <FormField label="Deposit" error={errors.deposit_amount?.message} help="The amount the rep put down for it. Leave empty if none.">
          <MoneyInput {...register('deposit_amount')} placeholder="150.00" />
        </FormField>
        <Controller
          control={control}
          name="assigned_date"
          render={({ field }) => (
            <FormField label="Assigned on" required error={errors.assigned_date?.message}>
              <DatePicker value={field.value} onChange={field.onChange} invalid={!!errors.assigned_date} aria-label="Assigned on" />
            </FormField>
          )}
        />
        <FormField
          label={item?.has_file ? 'Replace the photo or PDF' : 'Photo or PDF'}
          help={item?.has_file ? 'Leave empty to keep the current file.' : 'Optional. A photo of the asset or its signed form.'}
        >
          <FileUpload
            accept={ACCEPT}
            multiple={false}
            hint="JPG, PNG or PDF, up to 10 MB"
            onFiles={(files) => setFile(files[0] ?? null)}
          />
        </FormField>
        <div className={styles.footer}>
          <ModalClose asChild>
            <Button variant="secondary" type="button">
              Cancel
            </Button>
          </ModalClose>
          <Button leftIcon={<UserCheck size={16} />} variant="primary" type="submit" loading={saving}>
            {item ? 'Save changes' : 'Assign'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
