/**
 * AuditLogPage — the Super-Admin audit view (audit:view). A filterable, paginated DataTable over the
 * append-only audit_log; a row opens a drawer showing the changes in plain words, ids as names (no raw JSON
 * since 2026-12-23). The data is read-only (no mutations).
 * — arch §security (audit)
 */
import { Eye, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Badge, Button, DatePicker, Drawer, FormField, Input, PageHeader, PersonName, Select } from '../../../components/ui';
import { DataTable, type DataColumn } from '../../../components/data/DataTable';
import { useCan } from '../../../auth/useCan';
import { isForbidden } from '../../../lib/api/apiError';
import { AccessDenied } from '../../dashboards/components/AccessDenied';
import { useAuditTable } from '../api/useAuditLogs';
import type { AuditFilters, AuditLog, AuditSortKey } from '../audit.types';
import styles from './audit.module.css';
import { ACTION_OPTIONS, ENTITY_OPTIONS, actionLabel, describeChanges, entityLabel } from '../historyDiff';

const when = (iso: string): string => {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
};

const ALL = '__all__';

export default function AuditLogPage() {
  const canView = useCan('audit:view');
  const [filters, setFilters] = useState<AuditFilters>({});
  const [detail, setDetail] = useState<AuditLog | null>(null);
  const table = useAuditTable(filters, canView);

  if (!canView || isForbidden(table.error)) {
    return <AccessDenied message="The audit log requires the audit view permission (Super Admin)." />;
  }

  const set = (patch: Partial<AuditFilters>) => setFilters((f) => ({ ...f, ...patch }));

  const columns: DataColumn<AuditLog, AuditSortKey>[] = [
    { id: 'created_at', header: 'When', sortKey: 'created_at', render: (r) => <span className="mono">{when(r.created_at)}</span> },
    {
      id: 'actor',
      header: 'Actor',
      render: (r) => (r.actor ? <PersonName name={r.actor.full_name} photoUrl={r.actor.avatar_url} /> : 'System'),
    },
    { id: 'action', header: 'Action', sortKey: 'action', render: (r) => <Badge tone="neutral">{actionLabel(r.action)}</Badge> },
    { id: 'entity_type', header: 'Type', sortKey: 'entity_type', render: (r) => entityLabel(r.entity_type) },
    { id: 'entity_id', header: 'Record', render: (r) => r.record_label ?? '—' },
    { id: 'ip', header: 'IP', render: (r) => <span className="mono">{r.ip_address ?? '—'}</span> },
  ];

  return (
    <div className={styles.page}>
      <PageHeader
        title="Audit log"
        subtitle="Every money and configuration change, and every access denial: who, what, before and after, IP address and time. Entries can never be edited."
      />

      <div className={styles.filters}>
        <FormField label="Search">
          <Input placeholder="Search…" value={filters.search ?? ''} onChange={(e) => set({ search: e.target.value })} />
        </FormField>
        <FormField label="Type">
          <Select
            options={[{ value: ALL, label: 'All types' }, ...ENTITY_OPTIONS]}
            value={filters.entity_type || ALL}
            onValueChange={(v) => set({ entity_type: v === ALL ? undefined : v })}
            aria-label="Type"
          />
        </FormField>
        <FormField label="Action">
          <Select
            options={[{ value: ALL, label: 'All actions' }, ...ACTION_OPTIONS]}
            value={filters.action || ALL}
            onValueChange={(v) => set({ action: v === ALL ? undefined : v })}
            aria-label="Action"
          />
        </FormField>
        <FormField label="From">
          <DatePicker value={filters.date_from ?? ''} onChange={(v) => set({ date_from: v })} />
        </FormField>
        <FormField label="To">
          <DatePicker value={filters.date_to ?? ''} onChange={(v) => set({ date_to: v })} />
        </FormField>
        <div className={styles.clear}>
          <Button leftIcon={<X size={16} />} variant="tertiary" onClick={() => setFilters({})}>
            Clear
          </Button>
        </div>
      </div>

      <DataTable<AuditLog, AuditSortKey>
        columns={columns}
        rows={table.rows}
        getRowId={(r) => r.id}
        sort={table.sort}
        onSortChange={table.toggleSort}
        page={table.page}
        pageCount={table.pageCount}
        total={table.total}
        limit={table.limit}
        onPageChange={table.setPage}
        rowActions={(r) => (
          <Button leftIcon={<Eye size={16} />} variant="tertiary" onClick={() => setDetail(r)}>
            View
          </Button>
        )}
        isLoading={table.isLoading}
        isError={table.isError}
        error={table.error}
        onRetry={() => table.refetch()}
        aria-label="Audit log"
      />

      <Drawer open={detail !== null} onOpenChange={(o) => !o && setDetail(null)} title="Audit entry">
        {detail && (
          <div className={styles.detail}>
            <dl className={styles.meta}>
              <dt>When</dt><dd className="mono">{when(detail.created_at)}</dd>
              <dt>Actor</dt><dd>{detail.actor?.full_name ?? 'System'} {detail.actor?.email ? `· ${detail.actor.email}` : ''}</dd>
              <dt>Action</dt><dd>{actionLabel(detail.action)}</dd>
              <dt>Record</dt><dd>{entityLabel(detail.entity_type)}{detail.record_label ? ` · ${detail.record_label}` : ''}</dd>
              <dt>IP</dt><dd className="mono">{detail.ip_address ?? '—'}</dd>
            </dl>
            {(() => {
              const changes = describeChanges(detail.before_json, detail.after_json, detail.names);
              return changes.length > 0 ? (
                <>
                  <h4 className={styles.diffHead}>Changes</h4>
                  <dl className={styles.meta}>
                    {changes.map((c) => (
                      <Fragment key={c.field}>
                        <dt>{c.field}</dt>
                        <dd>{c.before !== null ? `${c.before} → ${c.after ?? '—'}` : c.after ?? '—'}</dd>
                      </Fragment>
                    ))}
                  </dl>
                </>
              ) : (
                <p className={styles.diffHead}>No field changes were recorded for this entry.</p>
              );
            })()}
          </div>
        )}
      </Drawer>
    </div>
  );
}
