/**
 * IssueText — an import row's issue in its standard form, "<Column>: <problem>. <fix>." (server
 * `issue-format.logic`), with the column name in bold so the eye lands on WHICH cell is wrong first. A row can
 * carry several messages (each thing an import left empty is its own line, 2026-11-30); each is shown on its
 * own line. A message that does not start with a short "Column:" prefix (an older batch, or a note) is shown
 * as written. 2026-11-28
 */
import { splitIssue } from '../../../lib/format/issueText';
import styles from './import.module.css';

function IssueLine({ line }: { line: string }) {
  const { column, message } = splitIssue(line);
  if (!column) return <>{line}</>;
  return (
    <>
      <strong>{column}:</strong> {message}
    </>
  );
}

export function IssueText({ text }: { text: string | null | undefined }) {
  if (!text) return <>—</>;
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length <= 1) return <IssueLine line={lines[0] ?? text} />;
  return (
    <span className={styles.issueLines}>
      {lines.map((line, i) => (
        <span key={i}>
          <IssueLine line={line} />
        </span>
      ))}
    </span>
  );
}
