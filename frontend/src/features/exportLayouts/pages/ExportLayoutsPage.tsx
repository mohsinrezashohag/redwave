/**
 * ExportLayoutsPage — /admin/export-layouts. Which columns an exported report carries, in what order,
 * under what headings. A Redwave format change becomes a settings change rather than a dev ticket.
 *
 * What a report may offer comes from the SERVER's field registry, which is where invariant #3 is enforced:
 * the payroll report simply has no client-rate field to pick, and the statement has no rep-pay field. Only
 * reports whose export actually applies a layout are offered (`applied`), so nothing saved here is inert.
 *
 * The editor opens on the layout IN USE for the chosen report (or the built-in default), so what you see is
 * what the next export produces. A saved layout can be opened and edited (the server stores the edit as a new
 * version, keeping the old one hidden for statements issued with it, #2), put in use, taken out of use, or
 * deleted (hidden for good, 2026-12-28). ONE layout is in use per report. Available fields are grouped
 * (Customer, Rep, Client, Sale, Money) so a whole set can be added or taken out at once.
 *
 * A workbook with a live SUBTOTAL strip constrains the layout: money columns must stay contiguous and
 * required columns cannot be removed. The server refuses a layout that breaks it with a named error.
 *
 * Read `reports:view`; write `settings:edit`.
 */
import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CircleCheck, CircleOff, Pencil, RotateCcw, Save, Trash2, X } from 'lucide-react';
import {
  Badge,
  Banner,
  Button,
  Card,
  IconButton,
  Input,
  PageHeader,
  Select,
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
import { isForbidden, useApiErrorToast } from '../../../lib/api/apiError';
import { displayDate } from '../../../lib/format/date';
import { AccessDenied } from '../../dashboards/components/AccessDenied';
import {
  useDeleteExportLayout,
  useExportLayouts,
  useExportRegistry,
  useReviseExportLayout,
  useSaveExportLayout,
  useSetExportLayoutInUse,
} from '../api/useExportLayouts';
import { FIELD_GROUP_LABELS, type ExportField, type ExportFieldGroup, type ExportLayout, type ExportLayoutColumn, type ExportRegistryEntry } from '../exportLayouts.types';
import styles from '../components/exportLayouts.module.css';

const copyColumns = (cols: ExportLayoutColumn[]): ExportLayoutColumn[] => cols.map((c) => ({ ...c }));

export default function ExportLayoutsPage() {
  const canView = useCan('reports:view');
  const canEdit = useCan('settings:edit');
  const { toast } = useToast();
  const onError = useApiErrorToast();

  const registry = useExportRegistry(canView);
  const saved = useExportLayouts(undefined, canView);
  const save = useSaveExportLayout();
  const revise = useReviseExportLayout();
  const setInUse = useSetExportLayoutInUse();
  const remove = useDeleteExportLayout();
  const { confirm, dialog } = useConfirm();

  const reports = useMemo(() => (registry.data ?? []).filter((r) => r.applied), [registry.data]);
  const [reportType, setReportType] = useState('payroll');
  const [name, setName] = useState('');
  const [columns, setColumns] = useState<ExportLayoutColumn[]>([]);
  /** The saved layout open in the editor, or null for the built-in default / a new layout. */
  const [editing, setEditing] = useState<ExportLayout | null>(null);
  /** Which report the editor was last loaded for, so a background refetch never wipes unsaved edits. */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const definition: ExportRegistryEntry | undefined = useMemo(
    () => reports.find((r) => r.report_type === reportType),
    [reports, reportType],
  );
  const labelOf = (type: string) => (registry.data ?? []).find((r) => r.report_type === type)?.label ?? type;

  const openLayout = (layout: ExportLayout | null, def: ExportRegistryEntry) => {
    setEditing(layout);
    setName(layout?.name ?? '');
    setColumns(copyColumns(layout ? layout.columns : def.default_columns));
  };

  // Open the report on the layout IN USE (report-wide), else the built-in default: what you see is what the
  // next export produces. Runs once per report choice, never on a refetch.
  useEffect(() => {
    if (!definition || !saved.data || loadedFor === reportType) return;
    const inUse = saved.data.find((l) => l.report_type === reportType && l.is_active && !l.client_id) ?? null;
    openLayout(inUse, definition);
    setLoadedFor(reportType);
  }, [definition, saved.data, reportType, loadedFor]);

  if (!canView || isForbidden(registry.error)) return <AccessDenied />;

  const fieldsByKey = new Map((definition?.fields ?? []).map((f) => [f.key, f]));
  const chosen = new Set(columns.map((c) => c.field));
  const available = (definition?.fields ?? []).filter((f) => !chosen.has(f.key));
  // Fields by group, so a whole set (the customer's details, say) can be added or taken out at once. 2026-12-28
  const groups = (Object.keys(FIELD_GROUP_LABELS) as ExportFieldGroup[])
    .map((group) => ({
      group,
      fields: (definition?.fields ?? []).filter((f) => f.group === group),
    }))
    .filter((g) => g.fields.length > 0);
  const addFields = (fields: ExportField[]) =>
    setColumns([
      ...columns,
      ...fields.filter((f) => !chosen.has(f.key)).map((f) => ({ field: f.key, header: f.label })),
    ]);
  const removeFields = (fields: ExportField[]) => {
    const drop = new Set(fields.filter((f) => !f.required).map((f) => f.key));
    setColumns(columns.filter((c) => !drop.has(c.field)));
  };
  const busy = save.isPending || revise.isPending;

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= columns.length) return;
    const next = [...columns];
    [next[index], next[target]] = [next[target], next[index]];
    setColumns(next);
  };

  const afterSave = (layout: ExportLayout, title: string) => {
    toast({ title, description: 'It is now the layout in use for this report.', tone: 'success' });
    if (definition) openLayout({ ...layout, is_active: true }, definition);
  };

  const onSaveNew = () =>
    save.mutate(
      { name: name.trim(), report_type: reportType, columns },
      { onSuccess: (layout) => afterSave(layout, 'Layout saved'), onError },
    );

  const onSaveChanges = () => {
    if (!editing) return;
    revise.mutate(
      { id: editing.id, body: { name: name.trim(), columns } },
      { onSuccess: (layout) => afterSave(layout, 'Changes saved'), onError },
    );
  };

  const onEdit = (layout: ExportLayout) => {
    const def = reports.find((r) => r.report_type === layout.report_type);
    if (!def) return;
    setReportType(layout.report_type);
    setLoadedFor(layout.report_type);
    openLayout(layout, def);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const onInUse = (layout: ExportLayout, inUse: boolean) =>
    setInUse.mutate(
      { id: layout.id, inUse },
      {
        onSuccess: () => {
          toast({
            title: inUse ? `"${layout.name}" is now in use` : `"${layout.name}" is no longer in use`,
            description: inUse ? undefined : 'Exports of this report use the built-in default until you choose a layout.',
            tone: 'success',
          });
          if (editing?.id === layout.id) setEditing({ ...layout, is_active: inUse });
        },
        onError,
      },
    );

  const startNew = () => {
    if (!definition) return;
    openLayout(null, definition);
  };

  const onDelete = (layout: ExportLayout) =>
    confirm({
      title: `Delete "${layout.name}"?`,
      description: layout.is_active
        ? 'It is in use. Exports of this report go back to the built-in default columns. Statements already issued with it still print the same.'
        : 'It leaves this list for good. Statements already issued with it still print the same.',
      confirmLabel: 'Delete layout',
      onConfirm: () =>
        remove.mutate(layout.id, {
          onSuccess: (res) => {
            toast({
              title: `"${layout.name}" deleted`,
              description: res.was_in_use ? 'Exports of this report now use the built-in default columns.' : undefined,
              tone: 'success',
            });
            // The editor must not keep offering to save changes to a layout that is gone.
            if (editing?.id === layout.id) {
              const def = reports.find((r) => r.report_type === layout.report_type);
              if (def) openLayout(null, def);
            }
          },
          onError,
        }),
    });

  return (
    <div className={styles.page}>
      <PageHeader
        title="Export layouts"
        subtitle="Choose which columns each exported report carries, in what order, under what headings."
      />

      <Banner tone="info" title="Some columns are load-bearing">
        A report marked <strong>fixed layout engine</strong> is a real workbook with live totals above the
        data. Its money columns must stay together and its required columns cannot be removed.
        Otherwise the totals would add up the wrong cells. A layout that breaks that is refused, with the reason.
      </Banner>

      <Card title="Report">
        <div className={styles.controls}>
          <Select
            aria-label="Report type"
            value={reportType}
            onValueChange={(v) => setReportType(v)}
            options={reports.map((r) => ({ value: r.report_type, label: r.label }))}
          />
          {definition?.has_formula_strip && <Badge tone="warning">Fixed layout engine</Badge>}
        </div>
      </Card>

      <DataState
        isLoading={registry.isLoading || saved.isLoading}
        isError={registry.isError}
        isEmpty={!definition}
        onRetry={() => registry.refetch()}
        emptyNode={<p className={styles.note}>No report types available.</p>}
      >
        <div className={styles.split}>
          <Card
            title="Columns"
            actions={
              canEdit ? (
                <Button
                  variant="tertiary"
                  size="sm"
                  leftIcon={<RotateCcw size={14} />}
                  onClick={() => setColumns(copyColumns(definition?.default_columns ?? []))}
                >
                  Reset to default
                </Button>
              ) : undefined
            }
          >
            <p className={styles.editing}>
              {editing ? (
                <>
                  Editing <strong>{editing.name}</strong>{' '}
                  {editing.is_active ? <Badge tone="success">In use</Badge> : <Badge tone="neutral">Not in use</Badge>}
                </>
              ) : (
                <>Built-in default columns. Save them under a name to make your own layout.</>
              )}
            </p>
            <Table>
              <THead>
                <TR>
                  <TH>Field</TH>
                  <TH>Heading</TH>
                  <TH align="right">Order</TH>
                </TR>
              </THead>
              <TBody>
                {columns.map((c, i) => {
                  const field = fieldsByKey.get(c.field);
                  return (
                    <TR key={c.field}>
                      <TD>
                        {field?.label ?? c.field}{' '}
                        {field?.money && <Badge tone="neutral">money</Badge>}{' '}
                        {field?.required && <Badge tone="warning">required</Badge>}
                      </TD>
                      <TD>
                        <Input
                          aria-label={`Heading for ${field?.label ?? c.field}`}
                          value={c.header ?? ''}
                          placeholder={field?.label ?? c.field}
                          disabled={!canEdit}
                          onChange={(e) =>
                            setColumns(columns.map((x, xi) => (xi === i ? { ...x, header: e.target.value } : x)))
                          }
                        />
                      </TD>
                      <TD align="right">
                        <div className={styles.rowActions}>
                          <IconButton label="Move up" icon={<ArrowUp size={14} />} disabled={!canEdit || i === 0} onClick={() => move(i, -1)} />
                          <IconButton
                            label="Move down"
                            icon={<ArrowDown size={14} />}
                            disabled={!canEdit || i === columns.length - 1}
                            onClick={() => move(i, 1)}
                          />
                          <IconButton
                            label="Remove"
                            icon={<X size={14} />}
                            // A required column has no remove control at all: the server would refuse it.
                            disabled={!canEdit || field?.required}
                            onClick={() => setColumns(columns.filter((_, xi) => xi !== i))}
                          />
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </Card>

          <Card title="Available fields">
            {available.length === 0 && <p className={styles.note}>Every field is in the layout.</p>}
            <div className={styles.groups}>
              {groups.map(({ group, fields }) => {
                const missing = fields.filter((f) => !chosen.has(f.key));
                const removable = fields.filter((f) => chosen.has(f.key) && !f.required);
                return (
                  <section key={group} className={styles.group} aria-label={FIELD_GROUP_LABELS[group]}>
                    <div className={styles.groupHead}>
                      <span className={styles.groupTitle}>{FIELD_GROUP_LABELS[group]}</span>
                      {canEdit && missing.length > 0 && (
                        <button type="button" className={styles.addButton} onClick={() => addFields(missing)}>
                          Add all
                        </button>
                      )}
                      {canEdit && removable.length > 0 && (
                        <button type="button" className={styles.addButton} onClick={() => removeFields(removable)}>
                          Remove all
                        </button>
                      )}
                    </div>
                    {missing.length === 0 ? (
                      <p className={styles.groupNote}>All in the layout.</p>
                    ) : (
                      <ul className={styles.available}>
                        {missing.map((f) => (
                          <li key={f.key}>
                            <button
                              type="button"
                              className={styles.addButton}
                              disabled={!canEdit}
                              onClick={() => addFields([f])}
                            >
                              + {f.label}
                            </button>
                            {f.money && <Badge tone="neutral">money</Badge>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
            <p className={styles.note}>
              Only fields this report owns are listed. A payroll layout cannot reference a client rate, and
              a statement cannot reference rep pay. The two are kept apart by design.
            </p>
          </Card>
        </div>

        {canEdit && (
          <Card title={editing ? 'Save your changes' : 'Save this layout'}>
            <div className={styles.controls}>
              <Input
                aria-label="Layout name"
                placeholder="e.g. Payroll without address"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              {editing ? (
                <>
                  <Button
                    variant="primary"
                    leftIcon={<Save size={16} />}
                    loading={revise.isPending}
                    disabled={busy || !name.trim() || columns.length === 0}
                    onClick={onSaveChanges}
                  >
                    Save changes
                  </Button>
                  <Button
                    variant="secondary"
                    loading={save.isPending}
                    disabled={busy || !name.trim() || columns.length === 0}
                    onClick={onSaveNew}
                  >
                    Save as a new layout
                  </Button>
                  <Button variant="tertiary" disabled={busy} onClick={startNew}>
                    Start from the default
                  </Button>
                </>
              ) : (
                <Button
                  variant="primary"
                  leftIcon={<Save size={16} />}
                  loading={save.isPending}
                  disabled={busy || !name.trim() || columns.length === 0}
                  onClick={onSaveNew}
                >
                  Save layout
                </Button>
              )}
            </div>
            <p className={styles.note}>
              A saved layout becomes the one in use for its report. The next export uses it.
            </p>
          </Card>
        )}

        <Card title="Saved layouts">
          <DataState
            isLoading={saved.isLoading}
            isError={saved.isError}
            isEmpty={(saved.data ?? []).length === 0}
            onRetry={() => saved.refetch()}
            emptyNode={
              <p className={styles.note}>
                No saved layouts. Every report uses its built-in default.
              </p>
            }
          >
            <Table>
              <THead>
                <TR>
                  <TH>Name</TH>
                  <TH>Report</TH>
                  <TH align="right">Columns</TH>
                  <TH>Saved</TH>
                  <TH>Status</TH>
                  {canEdit && <TH align="right">Actions</TH>}
                </TR>
              </THead>
              <TBody>
                {(saved.data ?? []).map((l) => (
                  <TR key={l.id}>
                    <TD>
                      {l.name}
                      {l.client_id ? <span className={styles.muted}> (one client)</span> : null}
                    </TD>
                    <TD>{labelOf(l.report_type)}</TD>
                    <TD numeric>{l.columns.length}</TD>
                    <TD>{displayDate(String(l.created_at))}</TD>
                    <TD>{l.is_active ? <Badge tone="success">In use</Badge> : <Badge tone="neutral">Not in use</Badge>}</TD>
                    {canEdit && (
                      <TD align="right">
                        <RowActions
                          label={`Actions for ${l.name}`}
                          maxInline={3}
                          items={[
                            { label: 'Edit', icon: <Pencil size={14} />, onSelect: () => onEdit(l) },
                            l.is_active
                              ? { label: 'Stop using', icon: <CircleOff size={14} />, onSelect: () => onInUse(l, false) }
                              : { label: 'Use this layout', icon: <CircleCheck size={14} />, onSelect: () => onInUse(l, true) },
                            { label: 'Delete', icon: <Trash2 size={14} />, danger: true, onSelect: () => onDelete(l) },
                          ]}
                        />
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </DataState>
        </Card>
      </DataState>
      {dialog}
    </div>
  );
}
