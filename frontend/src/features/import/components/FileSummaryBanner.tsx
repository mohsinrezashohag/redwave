/**
 * FileSummaryBanner — "what's missing in this file", at the TOP of the import review (2026-11-30). The
 * server's summary (`summariseFile`) in plain words:
 *  - the counts: ready, imported with something left empty, held as possible duplicates, skipped;
 *  - any required column the file lacks, with the column names that would work;
 *  - what to set up first, each missing client / rep / product / plan once with its row count.
 * An import no longer fails as a whole: everything usable is imported and the rest is explained here, so
 * people can decide whether to correct it now or later. Presentation only.
 */
import { Banner } from '../../../components/ui';
import styles from './import.module.css';
import type { ImportFileSummary } from '../import.types';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function FileSummaryBanner({ summary, committed = false }: { summary: ImportFileSummary; committed?: boolean }) {
  const { counts, missing_columns: missingColumns, setup_needed: setupNeeded } = summary;
  const importing = counts.ready + counts.with_warnings + counts.held;

  const parts = [
    counts.ready > 0 ? `${counts.ready} ready` : null,
    counts.with_warnings > 0 ? `${counts.with_warnings} with something left empty` : null,
    counts.held > 0 ? `${counts.held} held as possible duplicates` : null,
    counts.skipped > 0 ? `${counts.skipped} skipped` : null,
  ].filter(Boolean);

  const tone = missingColumns.length > 0 || importing === 0 ? 'danger' : counts.with_warnings + counts.skipped + counts.held > 0 ? 'warning' : 'success';
  const title =
    importing === 0
      ? 'Nothing in this file can be imported yet'
      : committed
        ? `${plural(importing, 'row')} imported`
        : `${plural(importing, 'row')} will be imported`;

  return (
    <Banner tone={tone} title={title}>
      <p className={styles.summaryLine}>
        {plural(counts.total, 'row')} in the file{parts.length > 0 ? `: ${parts.join(', ')}.` : '.'}
        {counts.with_warnings > 0 &&
          ' Rows with something missing are imported anyway and count right away. A missing rep, client, date or customer gets a stand-in (for example the Unassigned rep, who is never paid), and each gap is listed on the row and on the sale. Complete them on the sale before the next commission report.'}
        {counts.held > 0 && ' Held rows do not count and are not paid until approved in Sales, Needs review.'}
        {counts.skipped > 0 && ' Skipped rows miss something required; download the error report to fix and re-import them.'}
      </p>

      {missingColumns.length > 0 && (
        <>
          <p className={styles.summaryHeading}>Missing columns</p>
          <ul className={styles.issueGroupList}>
            {missingColumns.map((c) => (
              <li key={c.field}>{c.message}</li>
            ))}
          </ul>
        </>
      )}

      {setupNeeded.length > 0 && (
        <>
          <p className={styles.summaryHeading}>Set up first, or fix in the file</p>
          <ul className={styles.issueGroupList}>
            {setupNeeded.map((g) => (
              <li key={g.title}>
                <strong>{g.title}:</strong>{' '}
                {g.values.map((v) => `${v.value} (${plural(v.rows, 'row')})`).join(', ')}. {g.fix}
              </li>
            ))}
          </ul>
        </>
      )}
    </Banner>
  );
}
