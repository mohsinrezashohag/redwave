/**
 * Pager — "N rows · page X of Y" with previous / next buttons. Promoted out of DataTable (2026-11-30) so a
 * client-paginated table (the Billing screen) uses the same control. Hidden when there is one page.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from '../ui';
import styles from './DataTable.module.css';

export interface PagerProps {
  page: number;
  pageCount: number;
  total: number;
  onPageChange: (page: number) => void;
  /** What is counted, e.g. "customers". Default "rows". */
  noun?: string;
}

export function Pager({ page, pageCount, total, onPageChange, noun = 'rows' }: PagerProps) {
  if (pageCount <= 1) return null;
  return (
    <div className={`${styles.pager} no-print`}>
      <span className={styles.pageInfo}>
        <strong className="mono">{total}</strong> {noun} · page <strong className="mono">{page}</strong> of{' '}
        <strong className="mono">{pageCount}</strong>
      </span>
      <div className={styles.pageBtns}>
        <IconButton
          label="Previous page"
          icon={<ChevronLeft size={16} />}
          variant="outline"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        />
        <IconButton
          label="Next page"
          icon={<ChevronRight size={16} />}
          variant="outline"
          disabled={page >= pageCount}
          onClick={() => onPageChange(page + 1)}
        />
      </div>
    </div>
  );
}
