/**
 * ExportLayoutService — saved, named column layouts for exported reports.
 *
 * Lives in `common/` rather than `reporting/` because BOTH billing (issued statements) and payrun (the
 * payroll workbook) need it, and a domain module must never depend on the reporting module to render its
 * own documents. Same cross-cutting seam as `common/sequence` and `common/fx`.
 *
 * The export analogue of `ImportFieldMapping`: a Redwave format change becomes a settings change rather
 * than a dev ticket. Mohsin raised this himself in the meeting.
 *
 * #3 lives in the REGISTRY, not here. This service validates every layout through
 * `export-fields.registry.ts`, which is what makes "add the client rate to the payroll export" impossible
 * to express rather than merely discouraged.
 *
 * #2 — an issued document keeps the layout it was ISSUED with. `resolveForIssue` is what a generator calls
 * to capture the layout at issue time; a re-render then reads the FROZEN id off the document, never
 * today's configuration. That is why changing a layout can never alter a historical statement.
 */
import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../rbac/auth-user.type';
import {
  EXPORT_REGISTRY,
  LayoutColumn,
  REPORT_TYPES,
  ReportType,
  defaultLayout,
  isReportType,
  sampleRow,
  validateLayout,
} from './export-fields.registry';
import { ReviseExportLayoutDto, SaveExportLayoutDto } from '../../modules/reporting/dto/export-layout.dto';

/**
 * Report types whose export actually APPLIES a saved layout today. The registry also describes sales and
 * expenses, but no export reads a layout for them yet, so the admin screen must not offer them: a layout
 * saved there would change nothing, which is exactly the "it doesn't work" trap.
 */
export const APPLIED_REPORT_TYPES: readonly ReportType[] = ['payroll', 'statement', 'sales'];

/** Read a stored jsonb column list defensively — a malformed row must not crash a render. */
function parseColumns(raw: unknown): LayoutColumn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
    .filter((c) => typeof c.field === 'string')
    .map((c) => ({ field: c.field as string, header: typeof c.header === 'string' ? c.header : undefined }));
}

@Injectable()
export class ExportLayoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The field catalogue — what a layout may reference, per report type. Drives the admin picker. */
  registry() {
    return REPORT_TYPES.map((type) => ({
      report_type: type,
      label: EXPORT_REGISTRY[type].label,
      has_formula_strip: EXPORT_REGISTRY[type].hasFormulaStrip,
      fields: EXPORT_REGISTRY[type].fields.map((f) => ({
        key: f.key,
        label: f.label,
        money: f.money === true,
        required: f.required === true,
        group: f.group,
      })),
      default_columns: defaultLayout(type),
      sample_row: sampleRow(type),
      applied: APPLIED_REPORT_TYPES.includes(type),
    }));
  }

  /** Shown, editable and choosable: not deleted and not replaced by a newer version (2026-12-28). */
  private static readonly LIVE = { deleted_at: null, replaced_by_id: null } as const;

  async list(reportType?: string) {
    const rows = await this.prisma.exportLayout.findMany({
      where: { ...ExportLayoutService.LIVE, ...(reportType ? { report_type: reportType } : {}) },
      orderBy: [{ report_type: 'asc' }, { created_at: 'desc' }],
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      report_type: r.report_type,
      client_id: r.client_id,
      columns: parseColumns(r.columns),
      is_active: r.is_active,
      created_by: r.created_by,
      created_at: r.created_at,
    }));
  }

  /** Validate a column list for a report type, or throw the named 422 the screen shows. */
  private checked(reportType: string, raw: { field: string; header?: string }[]): LayoutColumn[] {
    if (!isReportType(reportType)) {
      throw new UnprocessableEntityException(
        `Unknown report type '${reportType}'. Expected one of: ${REPORT_TYPES.join(', ')}.`,
      );
    }
    const columns: LayoutColumn[] = raw.map((c) => ({ field: c.field, header: c.header }));
    const errors = validateLayout(reportType, columns);
    if (errors.length > 0) {
      throw new UnprocessableEntityException({ message: 'invalid export layout', errors });
    }
    return columns;
  }

  /**
   * ONE layout is in use per (report, client) scope: saving or switching one on switches the others in that
   * scope off, so "Active" on the screen is exactly what the next export uses (`resolve`).
   */
  private deactivateScope(tx: Pick<PrismaService, 'exportLayout'>, reportType: string, clientId: string | null) {
    return tx.exportLayout.updateMany({
      where: { report_type: reportType, client_id: clientId, is_active: true },
      data: { is_active: false },
    });
  }

  /**
   * Save a layout. Validation happens BEFORE the write, so an unrenderable layout never reaches the
   * database — a stored layout that breaks a workbook would fail at download time, in front of whoever
   * needed the file.
   */
  async save(dto: SaveExportLayoutDto, user: AuthUser) {
    const columns = this.checked(dto.report_type, dto.columns);
    const clientId = dto.client_id ?? null;
    const created = await this.prisma.$transaction(async (tx) => {
      await this.deactivateScope(tx, dto.report_type, clientId);
      return tx.exportLayout.create({
        data: {
          name: dto.name,
          report_type: dto.report_type,
          client_id: clientId,
          columns: columns as unknown as object[],
          created_by: user.id,
        },
      });
    });

    await this.audit.log({
      actorId: user.id,
      entityType: 'export_layouts',
      entityId: created.id,
      action: 'create',
      after: { name: dto.name, report_type: dto.report_type, client_id: clientId, column_count: columns.length },
    });
    return { ...created, columns };
  }

  /**
   * Edit a saved layout. Stored as a NEW version (the old row is kept, switched off): an issued statement
   * may point at the old row, and it must keep rendering exactly as issued (#2). The new version is the one
   * in use.
   */
  async revise(id: string, dto: ReviseExportLayoutDto, user: AuthUser) {
    const row = await this.liveRow(id);
    const columns = this.checked(row.report_type, dto.columns);
    const created = await this.prisma.$transaction(async (tx) => {
      await this.deactivateScope(tx, row.report_type, row.client_id);
      const next = await tx.exportLayout.create({
        data: {
          name: dto.name,
          report_type: row.report_type,
          client_id: row.client_id,
          columns: columns as unknown as object[],
          created_by: user.id,
        },
      });
      // The old version leaves the list (one row per layout on screen) but is kept for issued statements.
      await tx.exportLayout.update({ where: { id: row.id }, data: { replaced_by_id: next.id, is_active: false } });
      return next;
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'export_layouts',
      entityId: created.id,
      action: 'update',
      before: { replaces: id, name: row.name, column_count: parseColumns(row.columns).length },
      after: { name: dto.name, report_type: row.report_type, column_count: columns.length },
    });
    return { ...created, columns };
  }

  /** Put a saved layout back in use (switching off the one in use for its scope). */
  async activate(id: string, user: AuthUser) {
    const row = await this.liveRow(id);
    const columns = this.checked(row.report_type, parseColumns(row.columns));
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.deactivateScope(tx, row.report_type, row.client_id);
      return tx.exportLayout.update({ where: { id }, data: { is_active: true } });
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'export_layouts',
      entityId: id,
      action: 'update',
      before: { is_active: row.is_active },
      after: { is_active: true },
    });
    return { ...updated, columns };
  }

  /**
   * Deactivate a layout. It is never deleted: an issued statement may reference it, and that document's
   * rendering must remain reproducible (#2). Deactivating stops it being chosen for NEW documents while
   * leaving history intact.
   */
  async deactivate(id: string, user: AuthUser) {
    const row = await this.liveRow(id);
    const updated = await this.prisma.exportLayout.update({ where: { id }, data: { is_active: false } });
    await this.audit.log({
      actorId: user.id,
      entityType: 'export_layouts',
      entityId: id,
      action: 'update',
      before: { is_active: row.is_active },
      after: { is_active: false },
    });
    return { ...updated, columns: parseColumns(updated.columns) };
  }

  /**
   * Delete a layout (2026-12-28): it leaves the list for good and is never chosen for an export again. The row
   * is KEPT, hidden, because a statement issued with it must still render exactly as issued (#2). Deleting
   * the layout in use puts the report back on the built-in default.
   */
  async remove(id: string, user: AuthUser) {
    const row = await this.liveRow(id);
    await this.prisma.exportLayout.update({ where: { id }, data: { deleted_at: new Date(), is_active: false } });
    await this.audit.log({
      actorId: user.id,
      entityType: 'export_layouts',
      entityId: id,
      action: 'delete',
      before: { name: row.name, report_type: row.report_type, is_active: row.is_active },
    });
    return { id, was_in_use: row.is_active };
  }

  /** A layout the screen may act on: 404 when missing or deleted, 409 when an edit already replaced it. */
  private async liveRow(id: string) {
    const row = await this.prisma.exportLayout.findUnique({ where: { id } });
    if (!row || row.deleted_at) {
      throw new NotFoundException('Export layout not found');
    }
    if (row.replaced_by_id) {
      throw new ConflictException('This layout was edited since. Reload the page and use the latest version.');
    }
    return row;
  }

  /**
   * The layout to use for a report RIGHT NOW: the client's own active layout, else the report-wide one,
   * else the built-in default. Most specific wins, matching every other scoped lookup in the system.
   */
  async resolve(reportType: ReportType, clientId?: string | null): Promise<{ id: string | null; columns: LayoutColumn[] }> {
    const rows = await this.prisma.exportLayout.findMany({
      where: { report_type: reportType, is_active: true, ...ExportLayoutService.LIVE },
      orderBy: { created_at: 'desc' },
    });
    const forClient = clientId ? rows.find((r) => r.client_id === clientId) : undefined;
    const global = rows.find((r) => r.client_id === null);
    const chosen = forClient ?? global;
    if (!chosen) return { id: null, columns: defaultLayout(reportType) };

    const columns = parseColumns(chosen.columns);
    // A stored layout that no longer validates (a field was retired, say) falls back rather than emitting
    // a broken workbook. Reporting a clean default beats failing a download nobody can fix in the moment.
    return validateLayout(reportType, columns).length === 0
      ? { id: chosen.id, columns }
      : { id: null, columns: defaultLayout(reportType) };
  }

  /**
   * The layout FROZEN onto an issued document, read back for a re-render (#2). A document issued before
   * layouts existed — or issued under the default — carries null and re-renders with the built-in default,
   * which is exactly how it was issued. That is what makes a historical re-download byte-identical.
   */
  async resolveFrozen(reportType: ReportType, layoutId: string | null): Promise<LayoutColumn[]> {
    if (!layoutId) return defaultLayout(reportType);
    const row = await this.prisma.exportLayout.findUnique({ where: { id: layoutId } });
    if (!row) return defaultLayout(reportType);
    const columns = parseColumns(row.columns);
    return validateLayout(reportType, columns).length === 0 ? columns : defaultLayout(reportType);
  }
}
