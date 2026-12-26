/**
 * Apply the Sales export layout (Administration → Export layouts) to the export's columns.
 *
 * The server returns the layout in use with the export's rows (`columns`: field + optional heading, already
 * validated against the Sales export registry). Every column the browser can build carries the registry
 * `key` it stands for; the layout picks which ones, in what order, under what headings. PURE.
 *
 * A field the browser does not know (a newer server) is skipped. If nothing usable is left, the default
 * columns are kept, so an export never comes out empty.
 */
import type { ExportColumn } from '../../lib/export/exportRows';

export type KeyedColumn<Row> = ExportColumn<Row> & { key: string };

export interface LayoutColumn {
  field: string;
  header?: string | null;
}

export function applySaleExportLayout<Row>(columns: KeyedColumn<Row>[], layout: LayoutColumn[] | undefined): ExportColumn<Row>[] {
  if (!layout || layout.length === 0) return columns;
  const byKey = new Map(columns.map((c) => [c.key, c]));
  const out: ExportColumn<Row>[] = [];
  for (const l of layout) {
    const col = byKey.get(l.field);
    if (!col) continue;
    const header = l.header?.trim();
    out.push(header ? { ...col, header } : col);
  }
  return out.length > 0 ? out : columns;
}
