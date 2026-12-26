/**
 * ImportService — the generic STAGE → RECONCILE → COMMIT pipeline. A real Excel/CSV file is uploaded,
 * parsed (ParserService), auto-mapped (suggestMapping) + cleaned (cleanMappedRow), classified, and staged;
 * nothing touches live tables until a fully reconciled batch is committed, and the COMMIT is ONE
 * `prisma.$transaction` (atomic, idempotent — #8) exactly like Pay Run finalize. Drives Sales'
 * `validateWithinTx` for bulk validation; writes back-dated rates (#10), and
 * the go-live master/HISTORICAL data directly via the transaction. Owns import_batches / import_rows /
 * import_field_mappings. — SRS §15, arch §6.11
 */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ImportSourceType, ImportType, MatchStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { StorageService, UploadedFile } from '../../common/storage/storage.service';
import { SalesService } from '../sales/sales.service';
import { NOTIFICATION_EMITTER, NotificationEmitter } from '../../common/notifications/notification-emitter';
import { applyMapping, RawRow } from './mapping.logic';
import { cleanMappedRow, forgetInvalid, invalidFields } from './clean.logic';
import { todayInWinnipeg } from '../../common/timezone';
import { suggestMapping } from './suggest-mapping.logic';
import { fieldTypesFor, TARGET_FIELDS, targetKey } from './target-fields';
import { dropUnusedRows, ParserService } from './parsing/parser.service';
import { permissionKey } from '../../common/rbac/permissions.util';
import { normaliseRegionLenient } from '../../common/geo/regions';
import {
  Classification,
  classifyBillingRateRow,
  classifyClientRow,
  classifyCommissionFlatRateRow,
  classifyHistoricalSaleRow,
  classifyKmRateRow,
  classifyLiveSaleRow,
  dateIssue,
  classifyProductRow,
  classifyRepRow,
  ExistingRep,
  classifySalesRow,
  ACCEPT_DUPLICATE_KEY,
  ACCEPTED_DUPLICATE_ISSUE,
} from './matching.logic';
import {
  buildProductTypeVocab,
  MARKET_VOCAB,
  RATE_KIND_VOCAB,
  REP_STATUS_VOCAB,
  resolveSingle,
  resolveVocabValue,
  SALE_STATUS_VOCAB,
  Vocab,
  VocabResolution,
} from './value-vocabulary.logic';
import { detectProductTypeColumns, ProductTypeColumn, resolveRowProductTypes } from './product-columns.logic';
import { CandidateSale, matchReportRow } from './sale-matching.logic';
import { groupIssues, summariseIssues } from './group-issues.logic';
import { planCommit } from './reconcile-gate.logic';
import { summariseFile } from './file-summary.logic';
import { applyBulkValidation } from './handlers/bulk-validation.handler';
import { applyLiveSale } from './handlers/live-sales.handler';
import { applyBillingRate } from './handlers/billing-rate.handler';
import { applyKmRate } from './handlers/km-rate.handler';
import { applyCommissionFlatRate } from './handlers/commission-config.handler';
import { applyClient, applyHistoricalSale, applyProduct, applyRep } from './handlers/master.handlers';
import { randomUUID } from 'crypto';
import { rowCommitError, RowCommitFailure, toRowFailure } from './commit-error.logic';
import { splitServiceAddress } from './address.logic';
import { foldName } from './product-name.logic';
import { IMPORT_WARNINGS_KEY, placeholdersFor, salvageLiveRow } from './salvage.logic';
import { UNASSIGNED_CLIENT_CODE, UNASSIGNED_REP_CODE } from '../../common/placeholders/placeholders';
import { resolveClientRef, resolveRepRef } from './party-resolve.logic';
import { quote, rowIssue } from './issue-format.logic';
import { CreateImportDto } from './dto/create-import.dto';
import { ImportSingleRowDto } from './dto/import-row.dto';
import { ReconcileAction, ReconcileDto } from './dto/reconcile.dto';
import { RemapDto } from './dto/remap.dto';
import { ListImportsQuery } from './dto/list-imports.query';

type Kind =
  | 'bulk_validation'
  | 'bulk_sales'
  | 'historical_sales'
  | 'create_clients'
  | 'create_products'
  | 'billing_rate'
  | 'create_reps'
  // Back-dated REP-stream config migration (the counterparts of `billing_rate`, #10).
  | 'km_rate'
  | 'commission_flat_rate';

const str = (row: RawRow, key: string): string | null => {
  const v = row[key];
  return v === undefined || v === null || v === '' ? null : String(v);
};
const up = (s: string | null): string => (s ?? '').toUpperCase();
const uniqCodes = (rows: RawRow[], key: string): string[] => [
  ...new Set(rows.map((r) => str(r, key)).filter((v): v is string => !!v)),
];
/**
 * A stored DATE column back to 'YYYY-MM-DD' (they are UTC-midnight, so the UTC day IS the real day, #7).
 * Tolerates a missing value: a sale with no usable date simply can't corroborate a match on one.
 */
const isoDate = (d: Date | null | undefined): string | null => (d instanceof Date ? d.toISOString().slice(0, 10) : null);

/**
 * Saved mappings are keyed by SYSTEM FIELD, so renaming the historical target's `product_type` to
 * `product_types` would leave an existing saved mapping silently pointing at a field nobody reads — the
 * column would just vanish. Rename the key on load (only when the new one is absent, so an updated mapping
 * always wins). Remove once no `master_migration` mapping predates the rename.
 */
export function migrateLegacyMappingKeys(mappingJson: unknown): unknown {
  if (!mappingJson || typeof mappingJson !== 'object') return mappingJson;
  const mapping = { ...(mappingJson as Record<string, string>) };
  if (mapping.product_type && !mapping.product_types) {
    mapping.product_types = mapping.product_type;
    delete mapping.product_type;
  }
  return mapping;
}

/**
 * Resolve a row's `product_types` cell against the catalogue vocabulary and WRITE THE CANONICAL KEYS BACK
 * into the mapped row. Normalising into the staged data (rather than re-resolving at commit) means the
 * operator sees canonical keys in the reconcile UI, and the commit handlers can do a plain comma-split —
 * so the resolution rule lives in exactly one place and cannot disagree with itself between stage and
 * commit. A row whose types don't resolve is left untouched; the classifier turns it into an `error`.
 */
function canonicaliseProductTypes(row: RawRow, vocab: Vocab, ctx?: ProductTypeContext): VocabResolution {
  const resolved = ctx
    ? resolveRowProductTypes(ctx.rawByRow.get(row) ?? {}, str(row, 'product_types'), ctx.typeColumns, vocab)
    : resolveVocabValue(str(row, 'product_types'), vocab);
  if (resolved.keys.length > 0 && resolved.unknown.length === 0) {
    row.product_types = resolved.keys.join(',');
  }
  return resolved;
}

/**
 * Lets a classifier reach the row's ORIGINAL cells, which is where the per-type flag columns live — the
 * mapped row only carries the system fields. Keyed by the mapped row object so the pairing cannot drift.
 */
interface ProductTypeContext {
  typeColumns: ProductTypeColumn[];
  rawByRow: Map<RawRow, RawRow>;
}

/**
 * The same write-back for a SINGLE-valued column (`market`, `rate_kind`, `status`, a product's
 * `product_type`). Returns the offending text when it doesn't resolve, so the classifier can say so; an
 * empty cell resolves to nothing and is left for the classifier's required-ness check.
 */
function canonicaliseSingle(row: RawRow, field: string, vocab: Vocab): string | null {
  const { key, unknown } = resolveSingle(str(row, field), vocab);
  if (key !== null) {
    row[field] = key;
  }
  return unknown;
}

/** Supported source_type × import_type pairings → the internal target kind (others → 422). */
function pairingKind(source: ImportSourceType, type: ImportType): Kind | null {
  if (source === 'client_report' && type === 'sales') return 'bulk_validation';
  if (source === 'sales_entry' && type === 'sales') return 'bulk_sales'; // LIVE sales (IMP-013)
  if (source === 'master_migration' && type === 'sales') return 'historical_sales';
  if (source === 'master_migration' && type === 'clients') return 'create_clients';
  if (source === 'master_migration' && type === 'products') return 'create_products';
  if (source === 'master_migration' && type === 'billing_rates') return 'billing_rate';
  if (source === 'master_migration' && type === 'reps') return 'create_reps';
  // balance_migration + holdback is gone: there is no holdback since 2026-11-13 (holds are handled offline).
  // Back-dated config migration — one pair per row SHAPE (TARGET_FIELDS holds one field list per pair).
  if (source === 'master_migration' && type === 'km_rates') return 'km_rate';
  // master_migration + commission_tiers is gone: there are no tiers since 2026-11-13.
  if (source === 'master_migration' && type === 'commission_flat_rates') return 'commission_flat_rate';
  return null;
}

const BATCH_INCLUDE = { import_rows: { orderBy: { row_number: 'asc' } } } as const;

/** Shown on a live-sales row committed as a possible duplicate (held until an approver approves it). */
const HELD_ON_COMMIT_NOTE =
  'Sale: imported as a possible duplicate, so it is held in Sales, Needs review. It does not count and is not paid until approved.';

/** How many cleaned+classified rows the dry run returns. Enough to eyeball; not a second copy of the file. */
const PREVIEW_SAMPLE_ROWS = 10;

@Injectable()
export class ImportService {
  private readonly logger = new Logger(ImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sales: SalesService,
    private readonly parser: ParserService,
    private readonly storage: StorageService,
    @Inject(NOTIFICATION_EMITTER) private readonly emitter: NotificationEmitter,
  ) {}

  /**
   * parse → map → clean → classify. The ONE path shared by `preview` and `stage`, extracted so a dry run
   * can never disagree with what staging actually produces. It performs NO writes.
   */
  private async analyze(file: UploadedFile, dto: CreateImportDto) {
    const kind = pairingKind(dto.source_type, dto.import_type);
    if (!kind) {
      throw new UnprocessableEntityException(`unsupported import: ${dto.source_type} + ${dto.import_type}`);
    }
    if (kind === 'bulk_validation' && !dto.client_id) {
      throw new UnprocessableEntityException('client_id is required for a client_report import');
    }
    // Auto-creating referenced master data is a MIGRATION affordance for reference-only history. On live
    // sales an invented rep or product would flow straight into the pay run, so it
    // is refused outright rather than quietly ignored.
    if (dto.create_missing && kind !== 'historical_sales') {
      throw new UnprocessableEntityException(
        'Creating missing records is only supported for historical sales. Every other import needs the referenced records to exist already.',
      );
    }

    const fields = TARGET_FIELDS[targetKey(dto.source_type, dto.import_type)] ?? [];
    // The target's own fields score sheet + header-row selection, so an Instructions tab or a title
    // banner doesn't become the header row.
    const parsed = await this.parser.parse(file, { sheet: dto.sheet, expectedFields: fields });
    const saved = await this.loadMapping(dto.field_mapping_id, dto.source_type);
    const mapping = (saved as Record<string, string> | null) ?? suggestMapping(parsed.headers, fields);
    const types = fieldTypesFor(dto.source_type, dto.import_type);

    // Only the columns the mapping USES decide whether a row is empty, and a "Total" line is not data. A
    // sheet with a notes column or a totals footer used to stage those as error rows. — 2026-11-16
    const rawRows = dropUnusedRows(parsed.rows, Object.values(mapping).filter((h): h is string => !!h));
    if (rawRows.length === 0) {
      throw new UnprocessableEntityException('the file has no data rows in the mapped columns');
    }
    const mappedRows = rawRows.map((raw) => cleanMappedRow(applyMapping(raw, mapping), types));

    // The real working files give each product type its own yes/no column rather than listing them in one
    // cell, so a sales target also reads that layout. Columns already claimed by another system field are
    // excluded, and an explicit product-types cell still wins per row.
    const wantsProductTypes = fields.some((f) => f.field === 'product_types');
    const typeColumns = wantsProductTypes
      ? detectProductTypeColumns(parsed.headers, await this.productTypeVocab(), Object.values(mapping))
      : [];
    const productTypeCtx: ProductTypeContext | undefined =
      typeColumns.length > 0 ? { typeColumns, rawByRow: new Map(mappedRows.map((m, i) => [m, rawRows[i]])) } : undefined;

    const classifications = await this.classifyAll(kind, mappedRows, dto.client_id ?? null, dto.create_missing ?? false, productTypeCtx);
    return { kind, fields, parsed, mapping, rawRows, mappedRows, classifications, typeColumns };
  }

  /**
   * DRY RUN (IMP-003). Shows the operator what staging WOULD produce — chosen sheet, detected header row,
   * the mapping, the required fields that found no column, a sample of classified rows, and the grouped
   * blockers — WITHOUT creating a batch or storing the file. Nothing here writes.
   */
  async preview(file: UploadedFile, dto: CreateImportDto) {
    const { kind, fields, parsed, mapping, mappedRows, classifications, typeColumns } = await this.analyze(file, dto);

    const rows = classifications.map((c, i) => ({
      row_number: i + 1,
      match_status: c.match_status,
      issue: c.issue,
    }));
    // Always computed for historical sales — with the flag ON it says what WILL be created, and with it OFF
    // it tells the operator what turning it on would do, instead of leaving them to decode N error rows.
    const willCreate = kind === 'historical_sales' ? await this.historicalCreationPlan(mappedRows) : { clients: [], reps: [], products: [] };
    return {
      create_missing: dto.create_missing ?? false,
      will_create: willCreate,
      // Empty unless the file uses the column-per-type layout — the operator should see that a row's
      // products were read from yes/no columns rather than a list cell.
      product_type_columns: typeColumns,
      sheet: parsed.sheet,
      sheets: parsed.sheets,
      header_row: parsed.headerRow,
      headers: parsed.headers,
      mapping,
      /** Required system fields no column mapped to — the file is unusable until these are resolved. */
      unmapped_required: fields.filter((f) => f.required && !mapping[f.field]).map((f) => f.field),
      // What's missing in this file, for the top of the review (2026-11-30).
      // Product types can come from yes/no columns or a plan name instead of their own column.
      summary: summariseFile({
        rows,
        liveSales: kind === 'bulk_sales',
        fields,
        mapping,
        satisfied: typeColumns.length > 0 || mapping.product_name ? ['product_types'] : [],
      }),
      total_rows: mappedRows.length,
      counts: this.summarise(rows),
      issue_groups: groupIssues(rows),
      /** A small slice so the operator can eyeball the cleaning before committing to a batch. */
      sample: mappedRows.slice(0, PREVIEW_SAMPLE_ROWS).map((mapped, i) => ({
        row_number: i + 1,
        match_status: classifications[i].match_status,
        issue: classifications[i].issue,
        mapped_data: mapped,
      })),
    };
  }

  // ── Stage (real file → parse → map → clean → classify → stage) ──────────────────────
  async stage(file: UploadedFile, dto: CreateImportDto, user: AuthUser) {
    const { parsed, mapping, rawRows, mappedRows, classifications } = await this.analyze(file, dto);

    const stored = await this.storage.upload('imports', file); // real source file (or local:// fallback)
    const batch = await this.prisma.importBatch.create({
      data: {
        source_file_url: stored.path,
        source_type: dto.source_type,
        import_type: dto.import_type,
        client_id: dto.client_id ?? null,
        field_mapping_id: dto.field_mapping_id ?? null,
        status: 'staged',
        total_rows: rawRows.length,
        matched_rows: classifications.filter((c) => c.match_status === 'matched').length,
        error_rows: classifications.filter((c) => c.match_status === 'error').length,
        reconcile_total: dto.reconcile_total ?? null,
        // Persisted because remap + a reconcile edit re-classify: without it those re-runs would judge the
        // rows under the opposite rule and flip them back to `error`.
        create_missing: dto.create_missing ?? false,
        // Persisted so the detail screen can show what was ACTUALLY applied instead of re-guessing.
        applied_mapping: mapping as Prisma.InputJsonValue,
        error_summary: this.summariseWithGroups(
          classifications.map((c, i) => ({ row_number: i + 1, match_status: c.match_status, issue: c.issue })),
        ),
        run_by: user.id,
        import_rows: {
          create: rawRows.map((raw, i) => ({
            row_number: i + 1,
            raw_data: raw as Prisma.InputJsonValue,
            mapped_data: mappedRows[i] as Prisma.InputJsonValue,
            match_status: classifications[i].match_status,
            matched_entity_id: classifications[i].matched_entity_id ?? null,
            issue: classifications[i].issue,
          })),
        },
      },
      include: BATCH_INCLUDE,
    });

    await this.audit.log({
      actorId: user.id,
      entityType: 'import_batches',
      entityId: batch.id,
      action: 'create',
      after: { source_type: dto.source_type, import_type: dto.import_type, ...this.summarise(classifications) },
    });
    // `source_headers` is transient (the FE offers them as mapping choices); `applied_mapping` is stored.
    return { ...batch, source_headers: parsed.headers };
  }

  // ── Remap (re-apply a new mapping to the stored raw_data — no re-upload) ─────────────
  async remap(id: string, dto: RemapDto, user: AuthUser) {
    const batch = await this.findOne(id);
    if (batch.status !== 'staged') {
      throw new ConflictException('only a staged batch can be remapped');
    }
    const kind = pairingKind(batch.source_type, batch.import_type)!;
    const types = fieldTypesFor(batch.source_type, batch.import_type);
    const mappedRows = batch.import_rows.map((r) => cleanMappedRow(applyMapping(r.raw_data as RawRow, dto.mapping_json), types));
    const classifications = await this.classifyAll(kind, mappedRows, batch.client_id, batch.create_missing);

    await this.prisma.$transaction(async (tx) => {
      for (let i = 0; i < batch.import_rows.length; i++) {
        const row = batch.import_rows[i];
        const c = classifications[i];
        await tx.importRow.update({
          where: { id: row.id },
          data: {
            mapped_data: mappedRows[i] as Prisma.InputJsonValue,
            match_status: c.match_status,
            matched_entity_id: c.matched_entity_id ?? null,
            issue: c.issue,
          },
        });
      }
      // The new mapping IS the batch's mapping from here on — the detail screen reads it back.
      await tx.importBatch.update({ where: { id }, data: { applied_mapping: dto.mapping_json as Prisma.InputJsonValue } });
      await this.recountBatch(tx, id);
    });

    const updated = await this.findOne(id);
    await this.audit.log({ actorId: user.id, entityType: 'import_batches', entityId: id, action: 'reconcile', after: { remap: true, ...this.summarise(updated.import_rows) } });
    return updated;
  }

  // ── Reads ─────────────────────────────────────────────────────────────────────────
  list(query: ListImportsQuery) {
    return this.prisma.importBatch.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.source_type ? { source_type: query.source_type } : {}),
        ...(query.import_type ? { import_type: query.import_type } : {}),
      },
      orderBy: { created_at: 'desc' },
    });
  }

  /** The batch plus "what's missing in this file" for the review screen. 2026-11-30 */
  async detail(id: string) {
    const batch = await this.findOne(id);
    const fields = TARGET_FIELDS[targetKey(batch.source_type, batch.import_type)] ?? [];
    const summary = summariseFile({
      rows: batch.import_rows,
      liveSales: pairingKind(batch.source_type, batch.import_type) === 'bulk_sales',
      fields,
      mapping: (batch.applied_mapping as Record<string, string> | null) ?? undefined,
      // Staged rows already carry their resolved product types (from yes/no columns or a plan name).
      satisfied: batch.import_rows.some((r) => (r.mapped_data as RawRow | null)?.product_types) ? ['product_types'] : [],
    });
    return { ...batch, summary };
  }

  async findOne(id: string) {
    const batch = await this.prisma.importBatch.findUnique({ where: { id }, include: BATCH_INCLUDE });
    if (!batch) {
      throw new NotFoundException('Import batch not found');
    }
    return batch;
  }

  /** A CSV of the rows that still need attention (unmatched/duplicate/error) for hand-cleaning. */
  async errorReport(id: string): Promise<string> {
    const batch = await this.findOne(id);
    // The rows still to fix: unresolved ones, and (since partial commit, 2026-11-30) those skipped at commit,
    // which are `ignored` but keep their reason. One column per value, named by its system field, so the file
    // can be corrected and imported again as is (the import maps those names exactly). The reason is its own
    // column, which the import ignores.
    const rows = batch.import_rows.filter(
      (r) => ['unmatched', 'duplicate', 'error'].includes(r.match_status) || (r.match_status === 'ignored' && !!r.issue),
    );
    const dataOf = (r: (typeof rows)[number]) => (r.mapped_data ?? r.raw_data ?? {}) as Record<string, unknown>;
    const fields = [...new Set(rows.flatMap((r) => Object.keys(dataOf(r))))].filter((k) => !k.startsWith('__') && k !== 'accept_duplicate');
    const header = ['row_number', 'reason', ...fields];
    const lines = [header.map(csvCell).join(',')];
    for (const r of rows) {
      const data = dataOf(r);
      const values = fields.map((f) => (data[f] === null || data[f] === undefined || data[f] === '—' ? '' : String(data[f])));
      lines.push([String(r.row_number), (r.issue ?? '').replace(/\n/g, ' '), ...values].map(csvCell).join(','));
    }
    return lines.join('\r\n');
  }

  // ── Fix and import ONE skipped row of a committed batch (2026-11-30) ─────────────────────────────
  /**
   * The review page's "Fix and import": the operator corrects the row (or fixes the setup, e.g. a rep's partner
   * code) and imports just that row, without rebuilding a file. The row is re-checked against TODAY's data with
   * the same classifier as staging, then applied with the same handler as Commit, in its own transaction (#8).
   * If it still misses the minimum, the edits are kept and the row stays skipped with its new reason. A row that
   * is already imported is refused, so nothing is created twice.
   */
  async importSingleRow(id: string, rowId: string, dto: ImportSingleRowDto, user: AuthUser) {
    const batch = await this.findOne(id);
    if (batch.status !== 'committed') {
      throw new ConflictException('This import is not committed yet. Use Edit data on the row; it is imported when you commit.');
    }
    const row = batch.import_rows.find((r) => r.id === rowId);
    if (!row) throw new NotFoundException('Row not found in this import');
    if (row.match_status === 'matched') {
      throw new ConflictException(`Row ${row.row_number} is already imported.`);
    }
    const kind = pairingKind(batch.source_type, batch.import_type);
    if (!kind) throw new UnprocessableEntityException('This kind of import is no longer supported.');

    const types = fieldTypesFor(batch.source_type, batch.import_type);
    const edited: RawRow = { ...(row.mapped_data as RawRow), ...(dto.mapped_data ?? {}) };
    delete edited[IMPORT_WARNINGS_KEY]; // recomputed below
    const mapped = cleanMappedRow(edited, types);
    const [c] = await this.classifyAll(kind, [mapped], batch.client_id, batch.create_missing);
    const held = kind === 'bulk_sales' && c.match_status === 'duplicate';

    if (c.match_status !== 'matched' && !held) {
      // Still missing something: keep the edits and the new reason, the row stays skipped.
      const updated = await this.prisma.importRow.update({
        where: { id: row.id },
        data: { mapped_data: mapped as Prisma.InputJsonValue, issue: c.issue, resolved_by: user.id },
      });
      return { imported: false, row: updated };
    }

    const ctx = await this.buildCommitContext(kind, batch.create_missing);
    const updated = await this.prisma.$transaction(async (tx) => {
      const entityId = await this.applyRow(tx, kind, c.matched_entity_id ?? row.matched_entity_id, mapped, user, id, ctx).catch(
        (err: unknown) => {
          throw rowCommitError(row.row_number, err); // a database refusal names its row, never a masked 500
        },
      );
      const issue = held ? [c.issue, HELD_ON_COMMIT_NOTE].filter(Boolean).join('\n') : c.issue;
      const saved = await tx.importRow.update({
        where: { id: row.id },
        data: {
          mapped_data: mapped as Prisma.InputJsonValue,
          match_status: 'matched',
          matched_entity_id: entityId,
          issue,
          resolved_by: user.id,
        },
      });
      await this.recountBatch(tx, id);
      return saved;
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'import_batches',
      entityId: id,
      action: 'import_row',
      after: { row_number: row.row_number, entity_id: updated.matched_entity_id, held },
    });
    if (kind === 'bulk_sales' && updated.matched_entity_id) {
      await this.sales.notifyDuplicateFlagged([updated.matched_entity_id]);
    }
    return { imported: true, row: updated };
  }

  // ── Reconcile ───────────────────────────────────────────────────────────────────────
  async reconcile(id: string, dto: ReconcileDto, user: AuthUser) {
    const batch = await this.findOne(id);
    if (batch.status !== 'staged') {
      throw new ConflictException('only a staged batch can be reconciled');
    }
    const rowsById = new Map(batch.import_rows.map((r) => [r.id, r]));
    const kind = pairingKind(batch.source_type, batch.import_type)!;
    const types = fieldTypesFor(batch.source_type, batch.import_type);

    await this.prisma.$transaction(async (tx) => {
      for (const res of dto.resolutions) {
        const row = rowsById.get(res.row_id);
        if (!row) {
          throw new UnprocessableEntityException(`row ${res.row_id} is not in this batch`);
        }
        if (res.action === ReconcileAction.accept_duplicate) {
          // A possible duplicate is ACCEPTED, not blocked (2026-11-16): the row commits and SalesService creates
          // the sale flagged (duplicate_of_sale_id), held until an approver approves it. Approver-only.
          if (kind !== 'bulk_sales') {
            throw new UnprocessableEntityException('Only a live sales import can accept a possible duplicate.');
          }
          if (!user.isSuperAdmin && !user.permissions.has(permissionKey('import', 'approve'))) {
            throw new ForbiddenException('Accepting a possible duplicate needs import:approve.');
          }
          if (row.match_status !== 'duplicate') {
            throw new UnprocessableEntityException(`row ${row.row_number} is not a possible duplicate`);
          }
          const mapped = { ...cleanMappedRow(row.mapped_data as RawRow, types), [ACCEPT_DUPLICATE_KEY]: 'true' };
          const [c] = await this.classifyAll(kind, [mapped], batch.client_id, batch.create_missing);
          // Re-classified alone, an in-file repeat no longer sees its sibling: keep the accepted note anyway.
          const issue = c.match_status === 'matched' ? ACCEPTED_DUPLICATE_ISSUE : c.issue;
          await tx.importRow.update({
            where: { id: row.id },
            data: { mapped_data: mapped as Prisma.InputJsonValue, match_status: c.match_status, issue, resolved_by: user.id },
          });
        } else if (res.action === ReconcileAction.ignore) {
          await tx.importRow.update({ where: { id: row.id }, data: { match_status: 'ignored', resolved_by: user.id } });
        } else if (res.action === ReconcileAction.match) {
          if (!res.matched_entity_id) {
            throw new UnprocessableEntityException("action 'match' requires matched_entity_id");
          }
          await tx.importRow.update({
            where: { id: row.id },
            data: { match_status: 'matched', matched_entity_id: res.matched_entity_id, issue: null, resolved_by: user.id },
          });
        } else {
          // edit: replace mapped_data, re-clean, and re-classify this single row against fresh context.
          const mapped = cleanMappedRow((res.mapped_data ?? (row.mapped_data as RawRow)) as RawRow, types);
          const [c] = await this.classifyAll(kind, [mapped], batch.client_id, batch.create_missing);
          await tx.importRow.update({
            where: { id: row.id },
            data: {
              mapped_data: mapped as Prisma.InputJsonValue,
              match_status: c.match_status,
              matched_entity_id: c.matched_entity_id ?? null,
              issue: c.issue,
              resolved_by: user.id,
            },
          });
        }
      }
      await this.recountBatch(tx, id);
    });

    const updated = await this.findOne(id);
    await this.audit.log({
      actorId: user.id,
      entityType: 'import_batches',
      entityId: id,
      action: 'reconcile',
      after: { resolutions: dto.resolutions.length, ...this.summarise(updated.import_rows) },
    });
    return updated;
  }

  // ── Commit (atomic + idempotent — #8) ──────────────────────────────────────────────
  async commit(id: string, user: AuthUser) {
    const batch = await this.findOne(id);
    if (batch.status === 'committed') {
      return batch; // STATE-BASED IDEMPOTENCY — re-committing is a no-op (no double-apply). (#8)
    }
    if (batch.status !== 'staged') {
      throw new ConflictException(`cannot commit a ${batch.status} batch`);
    }

    const kind = pairingKind(batch.source_type, batch.import_type);
    if (!kind) {
      // e.g. an opening-holdback batch staged before holdback was removed (2026-11-13).
      throw new UnprocessableEntityException('This kind of import is no longer supported, so it cannot be committed.');
    }

    // PARTIAL commit (2026-11-30): apply what is usable, hold live duplicates, skip the rest with its reason.
    // The file never fails as a whole; it fails only when NOTHING in it can be applied. — reconcile-gate.logic
    const plan = planCommit(batch.import_rows, { liveSales: kind === 'bulk_sales' });
    if (plan.apply.length + plan.held.length === 0) {
      throw new UnprocessableEntityException(
        `Nothing in this file can be imported: all ${plan.skip.length} row(s) are missing something required. The reason is shown on each row, and the error report lists them.`,
      );
    }
    // RE-CHECK before writing (2026-12-12). A batch may have been staged before a rule existed, or the data
    // changed since (a rep code taken meanwhile): its rows still say "ready". Every row about to be applied is
    // judged again against TODAY's data; a row that would now fail is marked skipped WITH its reason, nothing is
    // written, and the answer lists those rows. The next commit then imports the rest.
    const stale = await this.recheckBeforeCommit(kind, batch, plan.apply);
    if (stale.length > 0) {
      await this.prisma.$transaction(async (tx) => {
        for (const s of stale) {
          await tx.importRow.update({ where: { id: s.id }, data: { match_status: 'error', issue: s.issue } });
        }
        await this.recountBatch(tx, id);
      });
      throw this.rowsRefused(stale, plan.apply.length + plan.held.length - stale.length);
    }

    const applicable = new Set([...plan.apply, ...plan.held]);
    const skipped = new Set(plan.skip);
    const commitCtx = await this.buildCommitContext(kind, batch.create_missing);

    // ATOMIC: every applicable row in ONE transaction; any throw rolls the entire batch back (#8).
    try {
    await this.prisma.$transaction(
      async (tx) => {
        for (const row of batch.import_rows) {
          if (skipped.has(row.id)) {
            // Skipped, never deleted: the row and its reason stay for the error report. resolved_by stays empty,
            // which tells an automatic skip apart from a row someone chose to ignore.
            await tx.importRow.update({ where: { id: row.id }, data: { match_status: 'ignored' } });
            continue;
          }
          if (!applicable.has(row.id)) continue; // already ignored by hand
          const mapped = row.mapped_data as RawRow;
          const entityId = await this.applyRow(tx, kind, row.matched_entity_id, mapped, user, id, commitCtx).catch(
            (err: unknown) => {
              // ANY failure is pinned to its row (a known refusal keeps its reason; anything else gets a support
              // reference). The batch still rolls back whole (#8). — commit-error.logic
              throw toRowFailure(row.id, row.row_number, err, randomUUID().slice(0, 8)); // short, still found in the log line below
            },
          );
          const held = plan.held.includes(row.id);
          await tx.importRow.update({
            where: { id: row.id },
            data: {
              matched_entity_id: entityId,
              // A possible duplicate is created HELD (SalesService flags it): say so on the row.
              ...(held ? { match_status: 'matched' as const, issue: `${row.issue ?? ''}${row.issue ? '\n' : ''}${HELD_ON_COMMIT_NOTE}` } : {}),
            },
          });
        }
        await this.recountBatch(tx, id);
        await tx.importBatch.update({ where: { id }, data: { status: 'committed', committed_at: new Date() } });
      },
      { timeout: 120_000 }, // §14 rule 11: a per-row loop needs an explicit timeout
    );
    } catch (err) {
      if (!(err instanceof RowCommitFailure)) throw err;
      // The transaction rolled back. Save the reason ON the row (outside it) so the table shows exactly which
      // row and why, and the next commit skips it and imports the others.
      this.logger.error(`import ${id} row ${err.rowNumber} refused at commit: ${err.reason}`, (err.cause as Error)?.stack);
      await this.prisma.$transaction(async (tx) => {
        await tx.importRow.update({ where: { id: err.rowId }, data: { match_status: 'error', issue: err.reason } });
        await this.recountBatch(tx, id);
      });
      throw this.rowsRefused(
        [{ row_number: err.rowNumber, issue: err.reason }],
        plan.apply.length + plan.held.length - 1,
      );
    }

    const committed = await this.findOne(id);
    await this.audit.log({
      actorId: user.id,
      entityType: 'import_batches',
      entityId: id,
      action: 'commit',
      after: {
        import_type: batch.import_type,
        applied: plan.apply.length,
        held_as_duplicates: plan.held.length,
        skipped: plan.skip.length,
        ...this.summarise(committed.import_rows),
      },
    });
    const importEvent = {
      eventType: 'import_committed' as const,
      title: 'Import committed',
      body: `An ${batch.import_type} import was committed: ${plan.apply.length + plan.held.length} row(s) imported${plan.held.length ? ` (${plan.held.length} held as possible duplicates)` : ''}${plan.skip.length ? `, ${plan.skip.length} skipped` : ''}.`,
      relatedEntityType: 'import_batches',
      relatedEntityId: id,
      variables: { import_type: batch.import_type, committed_count: String(plan.apply.length + plan.held.length) },
    };
    await this.emitter.emitRole('Admin', importEvent);
    await this.emitter.emitRole('Super Admin', importEvent);
    // Live sales created as possible duplicates wait for an approver: tell them, post-commit. — 2026-11-16
    if (kind === 'bulk_sales') {
      await this.sales.notifyDuplicateFlagged(
        committed.import_rows.map((r) => r.matched_entity_id).filter((v): v is string => !!v),
      );
    }
    return committed;
  }

  /**
   * The rows about to be applied, judged again against today's data with the SAME classifier as staging
   * (2026-12-12). Returns those that would now fail, with the reason. Live sales and client-report validation
   * are left out: their staging already writes placeholders / matches that a second pass would repeat, and
   * their commit handlers carry their own row-level checks.
   */
  private async recheckBeforeCommit(
    kind: Kind,
    batch: { client_id: string | null; create_missing: boolean; import_rows: { id: string; row_number: number; mapped_data: unknown }[] },
    applyIds: string[],
  ): Promise<{ id: string; row_number: number; issue: string }[]> {
    if (kind === 'bulk_sales' || kind === 'bulk_validation') return [];
    const ids = new Set(applyIds);
    const rows = batch.import_rows.filter((r) => ids.has(r.id));
    if (rows.length === 0) return [];
    // Copies: the classifier normalises values in place, and the stored rows must not change unless they fail.
    const mapped = rows.map((r) => ({ ...((r.mapped_data ?? {}) as RawRow) }));
    const results = await this.classifyAll(kind, mapped, batch.client_id, batch.create_missing);
    return rows.flatMap((r, i) =>
      results[i] && results[i].match_status !== 'matched'
        ? [{ id: r.id, row_number: r.row_number, issue: results[i].issue ?? 'This row can no longer be imported.' }]
        : [],
    );
  }

  /**
   * The 422 for rows that stopped a commit: every row with its reason (in `details.rows`, for the commit
   * window), and what happens next. Nothing was written; those rows are now marked skipped with the reason.
   */
  private rowsRefused(rows: { row_number: number; issue: string }[], remaining: number): UnprocessableEntityException {
    const n = rows.length;
    return new UnprocessableEntityException({
      message:
        `Nothing was imported: ${n} row${n === 1 ? '' : 's'} can't be imported as ${n === 1 ? 'it is' : 'they are'}. ` +
        `${n === 1 ? 'It is' : 'They are'} now marked as skipped, with the reason on the row. ` +
        `Fix ${n === 1 ? 'it' : 'them'} with Edit, or commit again to import the other ${remaining} row${remaining === 1 ? '' : 's'} without ${n === 1 ? 'it' : 'them'}.`,
      rows: rows.map((r) => ({ row_number: r.row_number, issue: r.issue })),
      remaining,
    });
  }

  /** Dispatch one matched row to its commit handler. */
  private async applyRow(
    tx: Prisma.TransactionClient,
    kind: Kind,
    matchedEntityId: string | null,
    mapped: RawRow,
    user: AuthUser,
    batchId: string,
    ctx: CommitContext,
  ): Promise<string> {
    switch (kind) {
      case 'bulk_validation':
        return applyBulkValidation(tx, matchedEntityId!, user, this.sales);
      case 'bulk_sales':
        return applyLiveSale(tx, mapped, user, this.sales, batchId);
      case 'billing_rate':
        return applyBillingRate(tx, mapped, user.id);
      case 'km_rate':
        return applyKmRate(tx, mapped, user.id);
      case 'commission_flat_rate':
        return applyCommissionFlatRate(tx, mapped, user.id);
      case 'create_clients':
        return applyClient(tx, mapped);
      case 'create_products':
        return applyProduct(tx, mapped, user.id);
      case 'create_reps':
        return applyRep(tx, mapped, user.id, matchedEntityId);
      case 'historical_sales':
        return applyHistoricalSale(tx, mapped, batchId, ctx.behaviours, {
          createMissing: ctx.createMissing,
          importerUserId: user.id,
        });
    }
  }

  // ── Saved field mappings (IMP-002) ──────────────────────────────────────────────────
  // A mapping is a named, reusable configuration. Names are unique per source + client (case-insensitive), so
  // saving "RF Now monthly" twice is refused with 409 naming the existing one, and the screen offers to
  // replace it, instead of the picker quietly growing duplicates.
  async listMappings(query: { source_type?: ImportSourceType; client_id?: string }) {
    const rows = await this.prisma.importFieldMapping.findMany({
      where: { ...(query.source_type ? { source_type: query.source_type } : {}), ...(query.client_id ? { client_id: query.client_id } : {}) },
      include: { _count: { select: { import_batches: true } } },
      orderBy: { name: 'asc' },
    });
    return rows.map(({ _count, ...m }) => ({ ...m, batch_count: _count.import_batches }));
  }

  async createMapping(dto: { name: string; source_type: ImportSourceType; client_id?: string; mapping_json: Record<string, string> }, user: AuthUser) {
    const name = dto.name.trim();
    await this.assertMappingNameFree(name, dto.source_type, dto.client_id ?? null);
    const mapping = await this.prisma.importFieldMapping.create({
      data: { name, source_type: dto.source_type, client_id: dto.client_id ?? null, mapping_json: dto.mapping_json, created_by: user.id },
    });
    await this.audit.log({ actorId: user.id, entityType: 'import_field_mappings', entityId: mapping.id, action: 'create', after: { name, source_type: dto.source_type } });
    return { ...mapping, batch_count: 0 };
  }

  async updateMapping(id: string, dto: { name?: string; mapping_json?: Record<string, string> }, user: AuthUser) {
    const before = await this.getMapping(id);
    const name = dto.name?.trim();
    if (name !== undefined && name.toLowerCase() !== before.name.toLowerCase()) {
      await this.assertMappingNameFree(name, before.source_type, before.client_id, id);
    }
    const mapping = await this.prisma.importFieldMapping.update({
      where: { id },
      data: { ...(name !== undefined ? { name } : {}), ...(dto.mapping_json !== undefined ? { mapping_json: dto.mapping_json } : {}) },
      include: { _count: { select: { import_batches: true } } },
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'import_field_mappings',
      entityId: id,
      action: 'edit',
      before: { name: before.name, mapping_json: before.mapping_json },
      after: { name: mapping.name, mapping_json: mapping.mapping_json },
    });
    const { _count, ...rest } = mapping;
    return { ...rest, batch_count: _count.import_batches };
  }

  /**
   * Delete a saved mapping. Batches staged with it keep their rows and their applied mapping (remap reads the
   * mapping it is sent, never the saved one), so they only lose the pointer. Without unlinking them first the
   * foreign key refused the delete and the user saw a server error for any mapping that had ever been used.
   */
  async removeMapping(id: string, user: AuthUser) {
    const mapping = await this.getMapping(id);
    const unlinked = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.importBatch.updateMany({ where: { field_mapping_id: id }, data: { field_mapping_id: null } });
      await tx.importFieldMapping.delete({ where: { id } });
      return count;
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'import_field_mappings',
      entityId: id,
      action: 'delete',
      before: { name: mapping.name, source_type: mapping.source_type, batches_unlinked: unlinked },
    });
    return { success: true };
  }

  private async assertMappingNameFree(name: string, sourceType: ImportSourceType, clientId: string | null, exceptId?: string) {
    const clash = await this.prisma.importFieldMapping.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        source_type: sourceType,
        client_id: clientId,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true, name: true },
    });
    if (clash) {
      throw new ConflictException({
        message: `A saved mapping called "${clash.name}" already exists. Replace it, or choose another name.`,
        existing_id: clash.id,
      });
    }
  }

  private async getMapping(id: string) {
    const mapping = await this.prisma.importFieldMapping.findUnique({ where: { id } });
    if (!mapping) {
      throw new NotFoundException('Saved mapping not found');
    }
    return mapping;
  }

  // ── internals ─────────────────────────────────────────────────────────────────────
  private async loadMapping(fieldMappingId: string | undefined, sourceType: ImportSourceType): Promise<unknown> {
    if (!fieldMappingId) return null;
    const mapping = await this.prisma.importFieldMapping.findUnique({ where: { id: fieldMappingId } });
    if (!mapping) {
      throw new NotFoundException('Field mapping not found');
    }
    if (mapping.source_type !== sourceType) {
      throw new BadRequestException('field mapping source_type does not match the batch');
    }
    return migrateLegacyMappingKeys(mapping.mapping_json);
  }

  /** Classify every mapped row for the batch kind, pre-fetching the DB context each classifier needs. */
  private async classifyAll(
    kind: Kind,
    mappedRows: RawRow[],
    clientId: string | null,
    createMissing = false,
    productTypeCtx?: ProductTypeContext,
  ): Promise<Classification[]> {
    switch (kind) {
      case 'bulk_validation':
        return this.classifySales(mappedRows, clientId);
      case 'billing_rate':
        return this.classifyBillingRates(mappedRows);
      case 'km_rate':
        return this.classifyKmRates(mappedRows);
      case 'commission_flat_rate':
        return this.classifyCommissionFlatRates(mappedRows);
      case 'create_clients':
        return this.classifyClients(mappedRows);
      case 'create_products':
        return this.classifyProducts(mappedRows);
      case 'create_reps':
        return this.classifyReps(mappedRows);
      case 'historical_sales':
        return this.classifyHistoricalSales(mappedRows, createMissing, productTypeCtx);
      case 'bulk_sales':
        return this.classifyLiveSales(mappedRows, productTypeCtx);
    }
  }

  /**
   * Rep ids by code — accepting EITHER the system `rep_code` (RW-D-0001) or the optional `external_code`
   * (the "Redwave20" style Redwave's own files use). Both are matched UPPER-cased, the same fold import
   * cleaning applies, so a file may mix the two schemes freely. `rep_code` remains the immutable business
   * key (#11); this is only a second way to look one up.
   */
  private async repsByAnyCode(codes: string[]): Promise<Map<string, string>> {
    if (codes.length === 0) return new Map();
    const upper = codes.map(up);
    const rows = await this.prisma.rep.findMany({
      where: { OR: [{ rep_code: { in: upper } }, { external_code: { in: upper } }] },
      select: { id: true, rep_code: true, external_code: true },
    });
    const byCode = new Map<string, string>();
    for (const rep of rows) {
      byCode.set(up(rep.rep_code), rep.id);
      if (rep.external_code) byCode.set(up(rep.external_code), rep.id);
    }
    return byCode;
  }

  private async clientsByCode(codes: string[]): Promise<Map<string, string>> {
    if (codes.length === 0) return new Map();
    const rows = await this.prisma.client.findMany({ where: { client_code: { in: codes } }, select: { id: true, client_code: true } });
    return new Map(rows.map((c) => [up(c.client_code), c.id]));
  }

  /**
   * Client report → open sales (entered, or validated at submit since 2026-11-28; the report confirms them). MPU ID is the partner's per-house identifier and remains the exact,
   * preferred key. But CTI/VF supply it and **RF Now does not** (SRS §84), so a row without one falls back
   * to matching on customer name + address + date. That fallback NEVER auto-validates on a guess — only an
   * unambiguous strong candidate matches; anything else comes back with candidates for the operator.
   */
  private async classifySales(mappedRows: RawRow[], clientId: string | null): Promise<Classification[]> {
    const mpus = uniqCodes(mappedRows, 'mpu_id');
    const byMpu = new Map<string, string[]>();
    if (mpus.length) {
      const entered = await this.prisma.sale.findMany({
        where: { client_id: clientId ?? undefined, status: { in: ['entered', 'validated'] }, mpu_id: { in: mpus } },
        select: { id: true, mpu_id: true },
      });
      for (const s of entered) {
        if (!s.mpu_id) continue;
        (byMpu.get(s.mpu_id) ?? byMpu.set(s.mpu_id, []).get(s.mpu_id)!).push(s.id);
      }
    }

    // Load the client's open sales ONCE for the rows that have no MPU to match on.
    const needsFallback = mappedRows.some((r) => !str(r, 'mpu_id'));
    const openSales: CandidateSale[] = needsFallback
      ? (
          await this.prisma.sale.findMany({
            where: { client_id: clientId ?? undefined, status: { in: ['entered', 'validated'] } },
            select: { id: true, sale_code: true, customer_name: true, street: true, sale_date: true, activation_date: true },
            take: 2000,
          })
        ).map((s) => ({
          id: s.id,
          sale_code: s.sale_code,
          customer_name: s.customer_name,
          street: s.street,
          sale_date: isoDate(s.sale_date) ?? '',
          activation_date: isoDate(s.activation_date),
        }))
      : [];

    const results: Classification[] = mappedRows.map((r) => {
      const mpu = str(r, 'mpu_id');
      if (mpu) {
        return classifySalesRow(r, { matchedSaleIds: byMpu.get(mpu) ?? [] });
      }
      const outcome = matchReportRow(
        { customer_name: str(r, 'customer_name'), service_address: str(r, 'service_address'), activation_date: str(r, 'activation_date') },
        openSales,
      );
      if (outcome.matchedSaleId) {
        return { match_status: 'matched' as const, issue: null, matched_entity_id: outcome.matchedSaleId };
      }
      return { match_status: 'unmatched' as const, issue: outcome.issue };
    });
    // A matched sale that is a possible duplicate still waiting for approval cannot be validated: say so here
    // instead of letting validateWithinTx throw mid-commit and roll the whole batch back. — 2026-11-16
    const matchedIds = results.map((c) => c.matched_entity_id).filter((v): v is string => !!v);
    const held = matchedIds.length
      ? new Map(
          (
            await this.prisma.sale.findMany({
              where: { id: { in: matchedIds }, duplicate_of_sale_id: { not: null }, duplicate_approved_at: null },
              select: { id: true, sale_code: true, duplicate_of_sale_id: true, duplicate_approved_at: true },
            })
          )
            .filter((s) => s.duplicate_of_sale_id && !s.duplicate_approved_at) // belt and braces over the where
            .map((s) => [s.id, s.sale_code] as [string, string]),
        )
      : new Map<string, string>();
    return results.map((c) =>
      c.matched_entity_id && held.has(c.matched_entity_id)
        ? {
            match_status: 'error' as const,
            issue: rowIssue('mpu_id', `matches sale ${held.get(c.matched_entity_id)}, a possible duplicate waiting for review`, 'Approve it under Sales, Needs review, then re-check this import'),
          }
        : c,
    );
  }

  private async classifyClients(mappedRows: RawRow[]): Promise<Classification[]> {
    const byCode = await this.clientsByCode(uniqCodes(mappedRows, 'client_code'));
    return mappedRows.map((r) => {
      canonicaliseSingle(r, 'market', MARKET_VOCAB); // "Canada" → CA
      return classifyClientRow(r, { existingClientId: byCode.get(up(str(r, 'client_code'))) ?? null });
    });
  }

  private async classifyProducts(mappedRows: RawRow[]): Promise<Classification[]> {
    const byCode = await this.clientsByCode(uniqCodes(mappedRows, 'client_code'));
    const vocab = await this.productTypeVocab();
    const types = new Set(vocab.map((v) => v.key));
    return mappedRows.map((r) => {
      canonicaliseSingle(r, 'product_type', vocab); // "Internet" → internet
      return classifyProductRow(r, {
        clientExists: byCode.has(up(str(r, 'client_code'))),
        productTypeExists: types.has(str(r, 'product_type') ?? ''),
      });
    });
  }

  private async classifyBillingRates(mappedRows: RawRow[]): Promise<Classification[]> {
    const byCode = await this.clientsByCode(uniqCodes(mappedRows, 'client_code'));
    const names = uniqCodes(mappedRows, 'product_name');
    const clientIds = [...byCode.values()];
    const products =
      clientIds.length && names.length
        ? await this.prisma.product.findMany({ where: { client_id: { in: clientIds }, name: { in: names } }, select: { client_id: true, name: true } })
        : [];
    const prodKey = new Set(products.map((p) => `${p.client_id}|${p.name}`));
    return mappedRows.map((r) => {
      canonicaliseSingle(r, 'rate_kind', RATE_KIND_VOCAB); // "TV add-on" → tv_addon
      const cid = byCode.get(up(str(r, 'client_code')));
      const name = str(r, 'product_name');
      return classifyBillingRateRow(r, { clientExists: !!cid, productExists: !!(cid && name && prodKey.has(`${cid}|${name}`)) });
    });
  }

  /**
   * The three back-dated CONFIG targets (#10). `client_code` is optional on all of them — blank means the
   * GLOBAL scope — so a missing code is legal and only a code that resolves to nothing is an error.
   */
  private async classifyKmRates(mappedRows: RawRow[]): Promise<Classification[]> {
    const byCode = await this.clientsByCode(uniqCodes(mappedRows, 'client_code'));
    return mappedRows.map((r) => {
      const code = str(r, 'client_code');
      return classifyKmRateRow(r, { clientExists: !code || byCode.has(up(code)) });
    });
  }

  private async classifyCommissionFlatRates(mappedRows: RawRow[]): Promise<Classification[]> {
    const byCode = await this.clientsByCode(uniqCodes(mappedRows, 'client_code'));
    const types = new Set(
      (await this.prisma.productTypeCatalogue.findMany({ select: { key: true } })).map((t) => t.key),
    );
    return mappedRows.map((r) => {
      const code = str(r, 'client_code');
      return classifyCommissionFlatRateRow(r, {
        clientExists: !code || byCode.has(up(code)),
        productTypeExists: types.has(str(r, 'product_type') ?? ''),
      });
    });
  }

  /**
   * Reps. rep_code and external_code (partner code) are both UNIQUE and a rep is looked up by either, so
   * every collision is found HERE, case-insensitively and across the file, instead of at commit, where the
   * database refused it and the whole batch failed as "An unexpected error occurred" (2026-12-12).
   */
  private async classifyReps(mappedRows: RawRow[]): Promise<Classification[]> {
    const keys = [...new Set([...uniqCodes(mappedRows, 'rep_code'), ...uniqCodes(mappedRows, 'external_code')].map(up))];
    const rows = keys.length
      ? await this.prisma.rep.findMany({
          where: {
            OR: [
              { rep_code: { in: keys, mode: 'insensitive' } },
              { external_code: { in: keys, mode: 'insensitive' } },
            ],
          },
          select: { id: true, rep_code: true, external_code: true, full_name: true, hire_date: true, status: true },
        })
      : [];
    const existing: ExistingRep[] = rows.map((r) => ({
      id: r.id,
      rep_code: r.rep_code,
      external_code: r.external_code,
      full_name: r.full_name,
      hire_date: r.hire_date.toISOString().slice(0, 10), // a UTC-midnight DATE: this IS the day (#7)
      status: r.status,
    }));
    // A code refers to a rep whether it is their rep code or their partner code.
    const byAnyCode = new Map<string, ExistingRep>();
    for (const r of existing) {
      byAnyCode.set(up(r.rep_code), r);
      if (r.external_code) byAnyCode.set(up(r.external_code), r);
    }
    const label = (r: ExistingRep) => `${r.full_name} (${r.rep_code})`;

    // Which existing rep (or new code) each row is about, to find two rows about the same rep.
    const resolved = mappedRows.map((r) => {
      const code = up(str(r, 'rep_code'));
      const partner = up(str(r, 'external_code'));
      const byCode = code ? byAnyCode.get(code) : undefined;
      const byPartner = partner ? byAnyCode.get(partner) : undefined;
      return { code, partner, byCode, byPartner, match: byCode ?? byPartner };
    });
    const tally = (keyOf: (x: (typeof resolved)[number]) => string | null) => {
      const seen = new Map<string, number>();
      for (const x of resolved) {
        const k = keyOf(x);
        if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
      }
      return seen;
    };
    const perRep = tally((x) => (x.match ? `rep:${x.match.id}` : null));
    const perCode = tally((x) => (x.match ? null : x.code ? `code:${x.code}` : null));
    const perPartner = tally((x) => (x.match ? null : x.partner ? `partner:${x.partner}` : null));

    return mappedRows.map((r, i) => {
      canonicaliseSingle(r, 'status', REP_STATUS_VOCAB); // "Active" → active
      const x = resolved[i];
      const twoReps = x.byCode && x.byPartner && x.byCode.id !== x.byPartner.id ? `${label(x.byCode)} and ${label(x.byPartner)}` : null;
      let repeatedInFile: 'rep_code' | 'external_code' | null = null;
      if (x.match && (perRep.get(`rep:${x.match.id}`) ?? 0) > 1) repeatedInFile = x.byCode ? 'rep_code' : 'external_code';
      else if (!x.match && x.code && (perCode.get(`code:${x.code}`) ?? 0) > 1) repeatedInFile = 'rep_code';
      else if (!x.match && x.partner && (perPartner.get(`partner:${x.partner}`) ?? 0) > 1) repeatedInFile = 'external_code';
      return classifyRepRow(r, { existing: x.match ?? null, twoReps, repeatedInFile });
    });
  }

  /**
   * HISTORICAL sales. One row = one household, so `product_types` may list several — the raw cell is
   * resolved through the value vocabulary FIRST (so `"Internet, TV"` becomes `['internet','tv']`), then
   * every resolved type must have an active product for the client.
   */
  /** The DB context historical rows are judged against — shared by classification and the creation plan. */
  private async historicalContext(mappedRows: RawRow[]) {
    const byCode = await this.clientsByCode(uniqCodes(mappedRows, 'client_code'));
    const repCodes = uniqCodes(mappedRows, 'rep_code');
    const repExists = new Set((await this.repsByAnyCode(repCodes)).keys());
    const clientIds = [...byCode.values()];
    const products = clientIds.length
      ? await this.prisma.product.findMany({ where: { client_id: { in: clientIds }, is_active: true }, select: { client_id: true, product_type: true } })
      : [];
    const prodKey = new Set(products.map((p) => `${p.client_id}|${p.product_type}`));
    const vocab = await this.productTypeVocab();
    return { byCode, repExists, prodKey, vocab };
  }

  private async classifyHistoricalSales(mappedRows: RawRow[], createMissing: boolean, productTypeCtx?: ProductTypeContext): Promise<Classification[]> {
    const { byCode, repExists, prodKey, vocab } = await this.historicalContext(mappedRows);
    return mappedRows.map((r) => {
      const cid = byCode.get(up(str(r, 'client_code')));
      const resolved = canonicaliseProductTypes(r, vocab, productTypeCtx);
      return classifyHistoricalSaleRow(r, {
        clientExists: !!cid,
        repExists: repExists.has(up(str(r, 'rep_code'))),
        unknownProductTypes: resolved.unknown,
        resolvedCount: resolved.keys.length,
        suggestion: resolved.suggestion,
        missingProductTypes: cid ? resolved.keys.filter((t) => !prodKey.has(`${cid}|${t}`)) : resolved.keys,
        createMissing,
      });
    });
  }

  /**
   * What `create_missing` would bring into existence — DISTINCT clients, reps and client+type products,
   * so the preview can warn before anything is staged. Read-only.
   */
  private async historicalCreationPlan(mappedRows: RawRow[]) {
    const { byCode, repExists, prodKey, vocab } = await this.historicalContext(mappedRows);
    const clients = new Set<string>();
    const reps = new Set<string>();
    const products = new Set<string>();

    for (const r of mappedRows) {
      const clientCode = up(str(r, 'client_code'));
      const repCode = up(str(r, 'rep_code'));
      const cid = byCode.get(clientCode);
      const resolved = resolveVocabValue(str(r, 'product_types'), vocab);
      if (resolved.unknown.length > 0 || resolved.keys.length === 0) continue; // an error row creates nothing
      if (clientCode && !cid) clients.add(clientCode);
      if (repCode && !repExists.has(repCode)) reps.add(repCode);
      for (const type of resolved.keys) {
        // A brand-new client has no products at all, so every type on its rows is a new product too.
        if (!cid || !prodKey.has(`${cid}|${type}`)) products.add(`${clientCode}|${type}`);
      }
    }
    return {
      clients: [...clients].sort(),
      reps: [...reps].sort(),
      products: [...products].sort().map((k) => {
        const [client_code, product_type] = k.split('|');
        return { client_code, product_type };
      }),
    };
  }

  /** The product-type vocabulary, built from the catalogue so SA-added types resolve with no code change. */
  private async productTypeVocab(): Promise<Vocab> {
    const rows = await this.prisma.productTypeCatalogue.findMany({ select: { key: true, label: true } });
    return buildProductTypeVocab(rows);
  }

  /**
   * LIVE sales (IMP-013). Like the historical context, but every reference must resolve to something the
   * engine can actually use: the rep must be ACTIVE, EVERY listed product type must have an active product
   * for the client, and the catalogue `behaviour` decides whether the row carries the mandatory internet
   * base (SALE-001a) — pre-checked here so a bad row is an `error` the gate blocks, not a mid-commit throw.
   */
  private async classifyLiveSales(mappedRows: RawRow[], productTypeCtx?: ProductTypeContext): Promise<Classification[]> {
    // A sales-app export names the client as a workspace and the rep as a person. Resolve both to our codes
    // FIRST and write the code back into the row, so everything below (and the commit) works on codes and
    // never re-guesses. Only an unambiguous match is accepted; the rest stays as written and errors. 2026-11-28
    const { notes: repNotes, ambiguous: repAmbiguous } = await this.resolvePartiesByName(mappedRows);
    const byCode = await this.clientsByCode(uniqCodes(mappedRows, 'client_code'));
    const repCodes = uniqCodes(mappedRows, 'rep_code');
    // Either code resolves, but the rep must still be ACTIVE — SalesService rejects an inactive one.
    const upperRepCodes = repCodes.map(up);
    const activeRepRows = await this.prisma.rep.findMany({
      where: { status: 'active', OR: [{ rep_code: { in: upperRepCodes } }, { external_code: { in: upperRepCodes } }] },
      select: { rep_code: true, external_code: true },
    });
    const activeReps = new Set(
      activeRepRows.flatMap((r) => [up(r.rep_code), ...(r.external_code ? [up(r.external_code)] : [])]),
    );
    const clientIds = [...byCode.values()];
    const products = clientIds.length
      ? await this.prisma.product.findMany({
          where: { client_id: { in: clientIds }, is_active: true },
          select: { client_id: true, product_type: true, name: true },
        })
      : [];
    // A named product ("Fibre 1gig/2.5gig") is resolved by folded name within its client. — 2026-11-28
    const productByName = new Map(products.map((p) => [`${p.client_id}|${foldName(p.name)}`, p]));
    // product_type → catalogue behaviour; `internet`/`greenfield` are the internet base.
    const behaviours = new Map(
      (await this.prisma.productTypeCatalogue.findMany({ select: { key: true, behaviour: true } })).map(
        (t) => [t.key, t.behaviour],
      ),
    );
    const vocab = await this.productTypeVocab();
    // A live sale is unique per client + MPU (§14 rule 8): a re-imported file must not create a second,
    // payable copy of a household. Deleted sales don't count, so a corrected re-entry stays possible.
    const mpus = [...new Set(mappedRows.map((r) => str(r, 'mpu_id')).filter((m): m is string => !!m))];
    const existing = clientIds.length && mpus.length
      ? await this.prisma.sale.findMany({
          where: {
            client_id: { in: clientIds },
            status: { not: 'deleted' },
            OR: mpus.map((m) => ({ mpu_id: { equals: m, mode: 'insensitive' as const } })),
          },
          select: { client_id: true, mpu_id: true, sale_code: true },
        })
      : [];
    const mpuKey = (cid: string, mpu: string) => `${cid}|${mpu.trim().toLowerCase()}`;
    const existingByMpu = new Map(existing.map((s) => [mpuKey(s.client_id, s.mpu_id ?? ''), s.sale_code]));
    const seenInFile = new Set<string>();
    // The system placeholders a row is put on when its rep or client is missing (2026-11-30, Naimur).
    // When the bootstrap seed has not created them yet, the row errors as before.
    const [placeholderClient, placeholderRep] = await Promise.all([
      this.prisma.client.findUnique({ where: { client_code: UNASSIGNED_CLIENT_CODE }, select: { id: true } }),
      this.prisma.rep.findUnique({ where: { rep_code: UNASSIGNED_REP_CODE }, select: { status: true } }),
    ]);
    const today = todayInWinnipeg();
    return mappedRows.map((r) => {
      const cid = byCode.get(up(str(r, 'client_code')));
      const mpu = str(r, 'mpu_id');
      let duplicateOf: string | null = null;
      if (cid && mpu) {
        const key = mpuKey(cid, mpu);
        duplicateOf = existingByMpu.get(key) ?? (seenInFile.has(key) ? 'this file' : null);
        seenInFile.add(key);
      }
      // A one-cell address ("430 Lake Ave, Lac du Bonnet, MB R0E 1A0") fills street / city / province /
      // postal when those columns are not mapped. Kept as written when it isn't that shape. — 2026-11-28
      if (!str(r, 'city')) {
        const split = splitServiceAddress(str(r, 'street'));
        if (split) {
          r.street = split.street;
          if (split.city) r.city = split.city;
          if (!str(r, 'province_state')) r.province_state = split.province_state;
          if (!str(r, 'postal_code') && split.postal_code) r.postal_code = split.postal_code;
        }
      }
      canonicaliseSingle(r, 'status', SALE_STATUS_VOCAB); // "Validated" → validated
      // Optional and lenient: "Manitoba" → MB; an unknown value is kept as written, never an error. 2026-11-16
      if (str(r, 'province_state')) r.province_state = normaliseRegionLenient(str(r, 'province_state'));
      const resolved = canonicaliseProductTypes(r, vocab, productTypeCtx);
      const isBase = (t: string) => {
        const behaviour = behaviours.get(t);
        return behaviour === 'internet' || behaviour === 'greenfield';
      };
      // Import the usable part and explain the rest (2026-11-30): unknown types, add-ons the client has no
      // product for, an unknown plan and unreadable optional cells are left off / left empty with a warning;
      // only the minimum skips the row. — salvage.logic
      const productName = str(r, 'product_name');
      const named = productName && cid ? productByName.get(`${cid}|${foldName(productName)}`) : undefined;
      const salvage = salvageLiveRow({
        clientCode: str(r, 'client_code'),
        clientKnown: !!cid,
        types: resolved.keys,
        unknownTypes: resolved.unknown,
        availableTypes: new Set(cid ? products.filter((pr) => pr.client_id === cid).map((pr) => pr.product_type) : []),
        isBase,
        productName,
        namedProductType: named?.product_type ?? null,
        invalid: invalidFields(r),
        status: str(r, 'status'),
        saleType: str(r, 'sale_type'),
      });
      // An unknown client leaves no product to match, so the types are cleared (not kept as written).
      r.product_types = salvage.types.length > 0 ? salvage.types.join(',') : cid ? (str(r, 'product_types') ?? null) : null;
      if (!salvage.keepProductName) r.product_name = null;
      for (const field of salvage.clear) r[field] = null;

      // Missing required values get a placeholder + a warning instead of skipping the row. — salvage.logic
      const repCell = str(r, 'rep_code');
      const ambiguous = repAmbiguous.get(r);
      const repKnown = !!repCell && !ambiguous && activeReps.has(up(repCell));
      const customer =
        str(r, 'customer_name') ??
        ([str(r, 'customer_first_name'), str(r, 'customer_last_name')].filter(Boolean).join(' ') || null);
      const placeholders = placeholdersFor({
        clientKnown: !!cid || !placeholderClient,
        clientCell: str(r, 'client_code'),
        repKnown: repKnown || placeholderRep?.status !== 'active',
        repCell,
        repCandidates: ambiguous ?? null,
        saleDateOk: !dateIssue(r, 'sale_date', true),
        saleDateCell: invalidFields(r).sale_date ?? str(r, 'sale_date'),
        hasCustomer: !!customer,
        today,
        placeholderRepCode: UNASSIGNED_REP_CODE,
        placeholderClientCode: UNASSIGNED_CLIENT_CODE,
      });
      for (const [field, value] of Object.entries(placeholders.set)) {
        r[field] = value;
        forgetInvalid(r, field);
      }
      const warnings = [...placeholders.warnings, ...salvage.warnings];
      r[IMPORT_WARNINGS_KEY] = warnings;
      const onPlaceholderClient = !cid && !!placeholders.set.client_code;
      const onPlaceholderRep = !!placeholders.set.rep_code;

      const note = repNotes.get(r);
      const classified = classifyLiveSaleRow(r, {
        clientExists: !!cid || onPlaceholderClient,
        repActive: onPlaceholderRep || repKnown,
        unknownProductTypes: [],
        suggestion: null,
        missingProductTypes: [],
        // The salvage decides the internet minimum itself and warns about it.
        hasInternetBase: true,
        duplicateOf,
        allowNoProducts: true,
      });
      // A rep matched by name is shown on the row so the operator can check it before committing.
      if (ambiguous && classified.match_status === 'error') {
        return { ...classified, issue: rowIssue('rep_code', `${quote(repCell)} matches more than one rep (${ambiguous})`, 'Use the rep code or partner code instead') };
      }
      if (classified.match_status === 'error') return classified;
      // Notes (rep matched by name, accepted duplicate) and the warnings, one per line.
      const lines = [classified.issue ?? note, ...warnings].filter((x): x is string => !!x);
      return { ...classified, issue: lines.length > 0 ? lines.join('\n') : null };
    });
  }

  /**
   * Rewrite a client named by workspace and a rep named by person into their codes, in place. Returns the
   * rows whose rep was matched BY NAME, with a note naming who it matched; an ambiguous name gets a note too
   * (the row then fails the active-rep check, as an unknown code would). — party-resolve.logic, 2026-11-28
   */
  private async resolvePartiesByName(rows: RawRow[]): Promise<{ notes: Map<RawRow, string>; ambiguous: Map<RawRow, string> }> {
    const notes = new Map<RawRow, string>();
    const ambiguous = new Map<RawRow, string>();
    const needsLookup = rows.some((r) => str(r, 'client_code') || str(r, 'rep_code'));
    if (!needsLookup) return { notes, ambiguous };
    const [clients, reps] = await Promise.all([
      this.prisma.client.findMany({ select: { client_code: true, name: true } }),
      this.prisma.rep.findMany({ where: { status: 'active' }, select: { rep_code: true, external_code: true, full_name: true } }),
    ]);
    for (const r of rows) {
      const clientCode = resolveClientRef(str(r, 'client_code'), clients);
      if (clientCode) r.client_code = clientCode;
      const rep = resolveRepRef(str(r, 'rep_code'), reps);
      if (rep.kind === 'name') {
        r.rep_code = rep.rep_code;
        notes.set(r, `Rep matched by name: ${rep.full_name} (${rep.rep_code}). Check it before committing.`);
      } else if (rep.kind === 'ambiguous') {
        ambiguous.set(r, rep.candidates.join('; '));
      }
    }
    return { notes, ambiguous };
  }

  private async buildCommitContext(kind: Kind, createMissing = false): Promise<CommitContext> {
    const empty = { behaviours: new Map<string, string>(), createMissing };
    // Historical sales need the catalogue behaviours to pick the BASE item that carries the row's
    // billed amount (see `applyHistoricalSale`).
    if (kind === 'historical_sales') {
      const types = await this.prisma.productTypeCatalogue.findMany({ select: { key: true, behaviour: true } });
      return { ...empty, behaviours: new Map(types.map((t) => [t.key, t.behaviour as string])) };
    }
    return empty;
  }

  private async recountBatch(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const rows = await tx.importRow.findMany({
      where: { import_batch_id: id },
      select: { row_number: true, match_status: true, issue: true },
    });
    await tx.importBatch.update({
      where: { id },
      data: {
        matched_rows: rows.filter((r) => r.match_status === 'matched').length,
        error_rows: rows.filter((r) => r.match_status === 'error').length,
        error_summary: this.summariseWithGroups(rows),
      },
    });
  }

  private summarise(rows: { match_status: MatchStatus | string }[]): Record<string, number> {
    const counts: Record<string, number> = { matched: 0, unmatched: 0, duplicate: 0, error: 0, ignored: 0 };
    for (const r of rows) counts[r.match_status] += 1;
    return counts;
  }

  /**
   * The stored `error_summary`: the per-status counts (unchanged, so existing readers keep working) PLUS
   * the DISTINCT problems. Grouping is what makes a 16-row failure read as one fixable thing.
   */
  private summariseWithGroups(rows: { row_number: number; match_status: MatchStatus | string; issue: string | null }[]): Prisma.InputJsonValue {
    const groups = groupIssues(rows);
    return { ...this.summarise(rows), groups, summary: summariseIssues(groups) } as unknown as Prisma.InputJsonValue;
  }
}

interface CommitContext {
  /** product-type key → catalogue behaviour (`internet` / `greenfield` / `standard_addon`). */
  behaviours: Map<string, string>;
  /** The batch was staged with `create_missing` — referenced master data may be created at commit. */
  createMissing: boolean;
}

/** Minimal CSV-cell escaping for the error report. */
function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
