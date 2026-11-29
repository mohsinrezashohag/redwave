/**
 * ImportWarningsBanner — at the top of the sales list (2026-11-30): "N sales were imported with missing data".
 * An import no longer fails on data it can do without; it leaves the gap empty and writes what is missing onto
 * the sale (`import_warnings`). This says how many such sales are waiting to be checked and filters the list
 * to them. Scoped by the server like the list itself (§5). Hidden when there are none.
 */
import { useQuery } from '@tanstack/react-query';
import { Banner, Button } from '../../../components/ui';
import { api } from '../../../api/client';
import { unwrap } from '../../../lib/query/unwrap';
import { salesKeys } from '../api/keys';
import type { SalePage } from '../sales.types';

export function ImportWarningsBanner({ active, onShow, onClear }: { active: boolean; onShow: () => void; onClear: () => void }) {
  const q = useQuery({
    queryKey: [...salesKeys.all, 'import-warnings-count'],
    queryFn: () => unwrap<SalePage>(api.GET('/v1/sales', { params: { query: { has_import_warnings: 'true', page: 1, limit: 1 } } })),
  });
  const total = q.data?.meta.total ?? 0;
  if (!active && total === 0) return null;

  if (active) {
    return (
      <Banner tone="info" title="Showing sales imported with missing data">
        Each one lists what the import left empty. Open a sale and use Complete missing details (for example to assign the rep), or mark it as checked.{' '}
        <Button variant="tertiary" size="sm" onClick={onClear}>
          Show all sales
        </Button>
      </Banner>
    );
  }
  return (
    <Banner tone="warning" title={`${total} sale${total === 1 ? ' was' : 's were'} imported with missing data`}>
      The import could not fill everything in, for example a rep it could not find (those sales sit on Unassigned and are
      not paid until a rep is assigned), a missing date or a product the client had not set up. They already count, so
      check them before the next commission report.{' '}
      <Button variant="tertiary" size="sm" onClick={onShow}>
        Review them
      </Button>
    </Banner>
  );
}
