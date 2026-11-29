/**
 * LeaderboardPage — the company-wide COUNTS-ONLY ranking (CLAUDE §5: counts only, never peer earnings).
 * A ranked table + a stacked bar chart of APPROVED and PENDING internet activations per rep, each in its own
 * colour (client meeting 2026-11-16), series labelled directly (§13.7). No dollar amounts anywhere.
 * Visible to anyone with reports:view. — SRS §14
 */
import { useState } from 'react';
import { PageHeader, Card, SegmentedControl } from '../../../components/ui';
import { displayDate } from '../../../lib/format/date';
import { DataState } from '../../../components/data/DataState';
import { useAuth } from '../../../auth/useAuth';
import { useLeaderboard } from '../api/useDashboards';
import { isForbidden } from '../../../lib/api/apiError';
import { AccessDenied } from '../components/AccessDenied';
import { ChartContainer } from '../charts/ChartContainer';
import { LeaderboardChart, type LeaderboardChartRow } from '../components/LeaderboardChart';
import { LeaderboardTable } from '../components/LeaderboardTable';
import styles from '../dashboards.module.css';

export default function LeaderboardPage() {
  const { repId } = useAuth();
  // The Mon–Sun week by default (the client's ask); the pay period is one click away. 2026-11-28
  const [range, setRange] = useState<'week' | 'period'>('week');
  const q = useLeaderboard(true, range);
  const win = q.data?.window;
  const rows = q.data?.rankings ?? [];
  if (isForbidden(q.error)) {
    return <AccessDenied message="The leaderboard needs the reports view permission." />;
  }
  const chartData: LeaderboardChartRow[] = rows.slice(0, 10).map((r) => ({
    rep: r.rep_name ?? r.rep_code ?? `#${r.rank}`,
    approved: r.approved_count,
    pending: r.pending_count,
  }));

  return (
    <div className={styles.page}>
      <PageHeader
        title="Leaderboard"
        subtitle={
          win
            ? `${range === 'week' ? 'This week' : `Pay period ${q.data?.period?.period_number ?? ''}`} (${displayDate(win.from)} to ${displayDate(win.to)}) · accepted and pending internet activations`
            : 'Accepted and pending internet activations'
        }
        actions={
          <SegmentedControl
            ariaLabel="Leaderboard range"
            size="sm"
            value={range}
            onChange={setRange}
            options={[
              { value: 'week', label: 'This week' },
              { value: 'period', label: 'Pay period' },
            ]}
          />
        }
      />
      <DataState
        isLoading={q.isLoading}
        isError={q.isError}
        isEmpty={rows.length === 0}
        onRetry={() => q.refetch()}
        emptyNode={<Card title="Leaderboard"><p className="mono">{range === 'week' ? 'No sales yet this week.' : 'No sales yet this pay period.'}</p></Card>}
      >
        <div className={styles.cols}>
          <Card title="Top reps by activations">
            <ChartContainer height={Math.max(220, chartData.length * 34)}>
              <LeaderboardChart data={chartData} />
            </ChartContainer>
          </Card>
          <Card title="Full ranking">
            <LeaderboardTable rows={rows} highlightRepId={repId} />
          </Card>
        </div>
      </DataState>
    </div>
  );
}
