/**
 * SalesSettingsCard — the Super Admin's "Sales need manager validation" switch (2026-12-25). When on, a sale
 * entered by hand waits in Needs review until the rep's manager (or an Admin) validates it, and the manager
 * is notified; when off, a clean sale counts as soon as it is entered. Imports are never held. Reads
 * GET /v1/sales-settings, saves PATCH (settings:edit; the server is the real gate). Tokens only.
 */
import { Badge, Card, Switch, useToast } from '../../../components/ui';
import { DataState } from '../../../components/data/DataState';
import { useCan } from '../../../auth/useCan';
import { useApiErrorToast } from '../../../lib/api/apiError';
import { useSalesSettings, useSaveSalesSettings } from '../api/useSalesSettings';
import styles from './SalesSettings.module.css';

export function SalesSettingsCard() {
  const canEdit = useCan('settings:edit');
  const { toast } = useToast();
  const onError = useApiErrorToast();
  const q = useSalesSettings(canEdit);
  const save = useSaveSalesSettings();

  if (!canEdit) return null;
  const on = q.data?.require_manager_validation ?? true;

  const onChange = (next: boolean) =>
    save.mutate(
      { require_manager_validation: next },
      {
        onSuccess: () =>
          toast({
            title: next ? 'New sales now wait for validation' : 'New sales now count right away',
            tone: 'success',
          }),
        onError,
      },
    );

  return (
    <Card title="Sales validation" actions={q.data ? <Badge tone={on ? 'success' : 'muted'}>{on ? 'On' : 'Off'}</Badge> : undefined}>
      <DataState isLoading={q.isLoading} isError={q.isError} onRetry={() => q.refetch()}>
        <div className={styles.row}>
          <div>
            <strong className={styles.label}>Sales need manager validation</strong>
            <p className={styles.note}>
              When on, every sale entered in the app waits in Needs review until the rep&apos;s manager (or an
              admin) validates it, and the manager gets a notification. Only validated sales are paid. When off, a
              sale counts as soon as it is entered. Imported sales are not affected.
            </p>
          </div>
          <Switch
            checked={on}
            onCheckedChange={onChange}
            disabled={save.isPending || !q.data}
            aria-label="Sales need manager validation"
            tone="success"
          />
        </div>
      </DataState>
    </Card>
  );
}
