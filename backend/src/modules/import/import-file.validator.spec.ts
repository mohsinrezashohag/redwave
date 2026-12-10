import { HttpStatus, ParseFilePipeBuilder, UnprocessableEntityException } from '@nestjs/common';
import { IMPORT_FILE_MESSAGE, ImportFileValidator, isImportFile } from './import-file.validator';

// The VF bill sheet that was refused in production (2026-12-11): a CSV has no magic number, so Nest's
// FileTypeValidator (11.1+) rejected every CSV. These lock the replacement rule.
const csv = Buffer.from('Sale Date,Agent ID,Channel\n10/27/2026,Redwave34,VF\n');

describe('isImportFile', () => {
  it.each([
    ['(VF Bill ).csv', 'text/csv'],
    ['(VF Bill ).csv', 'application/vnd.ms-excel'], // Windows with Excel installed
    ['(VF Bill ).csv', 'application/octet-stream'], // some browsers send no real type
    ['RF BILL.CSV', ''],
    ['bill.tsv', 'text/tab-separated-values'],
    ['bill.txt', 'text/plain'],
    ['NLF sold report.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['old.xls', 'application/vnd.ms-excel'],
    ['no-extension', 'text/csv'],
  ])('accepts %s (%s)', (originalname, mimetype) => {
    expect(isImportFile({ originalname, mimetype })).toBe(true);
  });

  it.each([
    ['contract.pdf', 'application/pdf'],
    ['photo.png', 'image/png'],
    ['notes.docx', 'text/plain'], // another extension wins over a text mimetype
    ['no-extension', 'application/octet-stream'],
  ])('refuses %s (%s)', (originalname, mimetype) => {
    expect(isImportFile({ originalname, mimetype })).toBe(false);
  });

  it('refuses a missing file', () => {
    expect(isImportFile(undefined)).toBe(false);
  });
});

describe('the import upload pipe', () => {
  const pipe = new ParseFilePipeBuilder().addValidator(new ImportFileValidator()).build({
    fileIsRequired: true,
    errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
    exceptionFactory: () => new UnprocessableEntityException(IMPORT_FILE_MESSAGE),
  });

  it('passes the VF bill CSV through untouched', async () => {
    const file = { originalname: '(VF Bill ).csv', mimetype: 'text/csv', buffer: csv, size: csv.length };
    await expect(pipe.transform(file)).resolves.toBe(file);
  });

  it('still refuses a PDF with the same message', async () => {
    const file = { originalname: 'contract.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.7'), size: 8 };
    await expect(pipe.transform(file)).rejects.toThrow(IMPORT_FILE_MESSAGE);
  });
});
