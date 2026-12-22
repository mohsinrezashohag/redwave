/**
 * AuthenticatedHome — the landing for a signed-in user with no role dashboard. Greets them and shows the
 * areas their permissions open (each card is a convenience gate only; the server authorizes every request,
 * CLAUDE §5). 2026-12-23: the developer notes ("placeholder", "useCan", permission counts) are gone.
 */
import { Card, PageHeader } from '../../components/ui';
import { Can } from '../../auth/Can';
import { useAuth } from '../../auth/useAuth';
import styles from './home.module.css';

const MODULES: { permission: string; title: string; blurb: string }[] = [
  { permission: 'sales:view', title: 'Sales', blurb: 'Enter sales and follow them through to payment.' },
  { permission: 'payrun:view', title: 'Commission reports', blurb: 'Review and pay rep commissions.' },
  { permission: 'expenses:view', title: 'Expenses', blurb: 'Submit and approve expenses.' },
  { permission: 'reports:view', title: 'Reports', blurb: 'Dashboards, the leaderboard and exports.' },
  { permission: 'settings:edit', title: 'Settings', blurb: 'Company-wide settings.' },
];

export default function AuthenticatedHome() {
  const { user } = useAuth();

  return (
    <div className={styles.stack}>
      <PageHeader title={`Welcome, ${user?.full_name ?? 'there'}`} subtitle="Use the menu to open any of the areas below." />

      <div className={styles.grid}>
        {MODULES.map((m) => (
          <Can key={m.permission} permission={m.permission}>
            <Card title={m.title}>
              <p className={styles.blurb}>{m.blurb}</p>
            </Card>
          </Can>
        ))}
      </div>
    </div>
  );
}
