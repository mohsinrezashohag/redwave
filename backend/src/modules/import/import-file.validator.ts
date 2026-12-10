/**
 * ImportFileValidator — which uploads the import accepts (2026-12-11).
 *
 * Why not Nest's built-in `FileTypeValidator`: since @nestjs/common 11.1 it identifies a file by its
 * MAGIC NUMBER (the `file-type` package) and ignores the name. A CSV / TSV is plain text and has no
 * magic number, so every CSV was rejected as "an Excel (.xlsx/.xls) or CSV/TSV file is required",
 * however correct (the VF bill sheet). The parser (`parsing/parser.service.ts`) already decides CSV vs
 * Excel by the file EXTENSION, and refuses unreadable content with its own 422, so this check uses the
 * same rule: a known extension, or, for a file with no usable extension, a spreadsheet / text mimetype.
 */
import { FileValidator } from '@nestjs/common';

/** The extensions the parser reads: Excel via exceljs, delimited text via papaparse. */
const IMPORT_EXTENSION = /\.(xlsx|xls|csv|tsv|txt)$/i;
/** Mimetypes browsers send for those files (Windows with Excel installed sends a CSV as vnd.ms-excel). */
const IMPORT_MIMETYPE = /(spreadsheet|excel|csv|tab-separated|text\/plain)/i;

export const IMPORT_FILE_MESSAGE = 'an Excel (.xlsx/.xls) or CSV/TSV file is required';

/** True for a file the import can parse, judged by its name first and its mimetype second. */
export function isImportFile(file: { originalname?: string; mimetype?: string } | null | undefined): boolean {
  if (!file) return false;
  const name = (file.originalname ?? '').trim();
  if (IMPORT_EXTENSION.test(name)) return true;
  // A name WITH some other extension (".pdf", ".docx") is refused even if the browser calls it text.
  if (/\.[a-z0-9]{1,8}$/i.test(name)) return false;
  return IMPORT_MIMETYPE.test(file.mimetype ?? '');
}

export class ImportFileValidator extends FileValidator<Record<string, never>> {
  constructor() {
    super({});
  }

  isValid(file?: unknown): boolean {
    return isImportFile(file as { originalname?: string; mimetype?: string } | undefined);
  }

  buildErrorMessage(): string {
    return IMPORT_FILE_MESSAGE;
  }
}
