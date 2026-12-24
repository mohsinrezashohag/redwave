/**
 * ExpensesService — ITEM-FIRST expenses: create one/several items, list (paginated + scoped), detail,
 * edit (gated), and the per-item approval workflow (single + bulk). Owns expense_items / expense_km_logs
 * / expense_km_stops. The legacy expense_reports table is retained only as optional grouping/history.
 *
 * The expense ITEM is the atomic unit (item-first): each carries its own submitter, status, approver,
 * and a pay_period DERIVED from its expense_date — so an approved item is paid in the cycle of its date
 * (same-cycle payout, EXP-009), read by the Pay Run seam. Money/distance are exact decimals, never float
 * (#1); the km amount is COMPUTED server-side (never trusted from the client). Approval is per ITEM;
 * edit-rights are gated (pre-approval → expenses:edit; after approval → Super Admin only, EXP-007). Meal
 * eligibility is the approver's judgement, not auto-enforced. — SRS §11 (EXP-001..011)
 */
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { ScopeService } from '../../common/scope/scope.service';
import { NOTIFICATION_EMITTER, NotificationEmitter } from '../../common/notifications/notification-emitter';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { buildPage, resolveOrderBy, toSkipTake } from '../../common/pagination/paginate';
import { StorageService } from '../../common/storage/storage.service';
import { winnipegDateOnly } from '../../common/timezone';
import { FxRateService } from '../../common/fx/fx-rate.service';
import { convertToCad } from '../../common/fx/fx.logic';
import { FilesService } from '../files/files.service';
import { MapsService } from './maps.service';
import { KmRateService } from './km-rate.service';
import { CreateExpenseItemsDto } from './dto/create-items.dto';
import { ExpenseItemInput } from './dto/expense-item.input';
import { UpdateExpenseItemDto } from './dto/update-item.dto';
import { ReviewDto, ReviewDecision } from './dto/review.dto';
import { BulkReviewDto } from './dto/bulk-review.dto';
import { ListExpenseItemsQuery } from './dto/list-items.query';
import { computeKm, TripType } from './km.logic';
import { CategorySchema, parseFieldDefs } from './field-schema.logic';
import { validateExpenseItem, ValidatableItem, ValidationResult } from './validation.logic';

const dateOnly = (value: string): Date => new Date(`${value}T00:00:00.000Z`);
const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

/** Pre-stored_files receipt values: a long-lived signed URL or a `local://` fallback ref (Batch 5). */
const isLegacyReceiptRef = (value: string): boolean =>
  value.startsWith('http://') || value.startsWith('https://') || value.startsWith('local://');

const ITEM_INCLUDE = {
  km_log: { include: { stops: { orderBy: { stop_order: 'asc' } } } },
  // Names ride with the item so a list or export never depends on a capped reps lookup.
  rep: { select: { full_name: true, rep_code: true } },
  submitter: { select: { full_name: true } },
} as const satisfies Prisma.ExpenseItemInclude;

/** Sortable columns for the item list (the orderBy-injection allowlist). */
const SORTABLE = ['expense_date', 'amount', 'status', 'category', 'created_at'] as const;

/** The content (non-lifecycle) of one item, ready to write. km_log is nested-created for km items. */
interface ItemContent {
  category: string;
  client_id: string | null;
  expense_date: Date;
  amount: string;
  // Stored-FX (frozen at APPROVAL for foreign; CAD is frozen here at create). — #12
  original_currency: string;
  fx_rate: string | null; // '1' for CAD; null until frozen for foreign
  amount_cad: string | null; // = amount for CAD; null until frozen for foreign
  is_personal: boolean;
  tags: string[];
  field_values: Prisma.InputJsonValue; // per-type capture values ({key:value}); METADATA ONLY (#1)
  description: string;
  receipt_url: string | null;
  pay_period_id: string | null;
  km_log?: { create: Prisma.ExpenseKmLogUncheckedCreateWithoutExpense_itemInput };
}

/** Category key → its resolved field schema (per-type fields + soft caps), for validation. — EXP-002a/013 */
export type ConfigMap = Map<string, CategorySchema>;

/** A validatable Prisma-row shape (km_log optionally included). */
export type ItemForValidation = {
  category: string;
  amount: Prisma.Decimal;
  description?: string | null;
  receipt_url: string | null;
  field_values: Prisma.JsonValue;
  km_log?: { billable_km: Prisma.Decimal } | null;
};

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly maps: MapsService,
    private readonly kmRates: KmRateService,
    private readonly fx: FxRateService,
    private readonly storage: StorageService,
    private readonly files: FilesService,
    @Inject(NOTIFICATION_EMITTER) private readonly emitter: NotificationEmitter,
  ) {}

  // ── Create (one or several items INTO a folder) ─────────────────────────────────────
  async createItems(dto: CreateExpenseItemsDto, user: AuthUser) {
    // Every item belongs to a folder (report-as-folder, EXP-001). The caller must be able to manage it
    // (owner or an editor in scope); the item inherits the folder's rep. Items are created as DRAFT — the
    // approver notification fires only when the FOLDER is submitted (submitReport). — EXP-001/006
    const report = await this.assertManageableReport(dto.expense_report_id, user);
    const repId = report.rep_id ?? null;
    const configs = await this.loadConfigs();

    // KM dedup: one km item per (rep, expense_date) — within the batch and against existing items.
    this.assertNoDupKmWithinBatch(dto.items, configs);
    await this.assertNoExistingKmForDays(repId, dto.items, configs);

    // Resolve each item's pay period from ITS OWN expense_date (EXP-009), cached per distinct date.
    const periodCache = new Map<string, string | null>();
    const contents: ItemContent[] = [];
    for (const item of dto.items) {
      const payPeriodId = await this.resolvePayPeriodId(item.expense_date, periodCache);
      contents.push(await this.buildItemContent(item, configs, payPeriodId, user));
    }

    const created = await this.prisma.$transaction((tx) =>
      Promise.all(
        contents.map((content) =>
          tx.expenseItem.create({
            data: { ...content, expense_report_id: report.id, submitted_by: user.id, rep_id: repId, status: 'draft' },
            include: ITEM_INCLUDE,
          }),
        ),
      ),
    );

    await this.audit.log({
      actorId: user.id,
      entityType: 'expense_items',
      entityId: created[0].id,
      action: 'create',
      after: { expense_report_id: report.id, rep_id: repId, status: 'draft', item_ids: created.map((i) => i.id), count: created.length },
    });
    return created;
  }

  /**
   * Load a folder the caller may MANAGE (add/submit/rename/delete): the OWNER (submitted_by), or an editor
   * whose scope covers the folder's rep (roster) or all (Admin/SA). Throws 404/403. Reused by item create +
   * the folder service. — §5 (server-side authorization)
   */
  async assertManageableReport(reportId: string, user: AuthUser): Promise<{ id: string; submitted_by: string; rep_id: string | null }> {
    const report = await this.prisma.expenseReport.findUnique({
      where: { id: reportId },
      select: { id: true, submitted_by: true, rep_id: true },
    });
    if (!report) {
      throw new NotFoundException('Expense report not found');
    }
    if (report.submitted_by === user.id) return report; // the owner
    const scope = await this.scope.getRepScope(user);
    if (scope.level === 'all') return report; // Admin / Super Admin
    if (report.rep_id && scope.repIds.includes(report.rep_id)) return report; // a manager's roster
    throw new ForbiddenException('you cannot modify this expense report');
  }

  /**
   * Submit a folder: transition its DRAFT/SENT_BACK items → submitted (per rep/day km rules already hold),
   * then notify the approver (moved off item create). Only reviewable-forward items move; approved/rejected
   * are untouched. Returns the count moved. — EXP-001/006
   */
  async submitReportItems(reportId: string, user: AuthUser): Promise<number> {
    await this.assertManageableReport(reportId, user);
    const items = await this.prisma.expenseItem.findMany({
      where: { expense_report_id: reportId, status: { in: ['draft', 'sent_back'] } },
      select: { id: true, rep_id: true },
    });
    if (items.length === 0) return 0;
    await this.prisma.expenseItem.updateMany({
      where: { id: { in: items.map((i) => i.id) } },
      data: { status: 'submitted' },
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'expense_reports',
      entityId: reportId,
      action: 'submit',
      after: { submitted_item_ids: items.map((i) => i.id), count: items.length },
    });
    // Best-effort: notify the approver — the rep's field manager, else Admins/Super Admins. — expense_submitted
    const repId = items.find((i) => i.rep_id)?.rep_id ?? null;
    const base = {
      eventType: 'expense_submitted' as const,
      title: `Expense report submitted by ${user.full_name}`,
      body: `${items.length} expense item(s) need your review.`,
      relatedEntityType: 'expense_reports',
      relatedEntityId: reportId,
      variables: { submitter_name: user.full_name, count: String(items.length) },
    };
    const manager = repId ? await this.prisma.rep.findUnique({ where: { id: repId }, select: { field_manager_id: true } }) : null;
    if (manager?.field_manager_id) {
      await this.emitter.emitMany([manager.field_manager_id], base);
    } else {
      await this.emitter.emitRole('Admin', base);
      await this.emitter.emitRole('Super Admin', base);
    }
    return items.length;
  }

  // ── List / detail ───────────────────────────────────────────────────────────────
  async list(query: ListExpenseItemsQuery, user: AuthUser) {
    const and: Prisma.ExpenseItemWhereInput[] = [await this.scopeWhere(user)];
    if (query.status) and.push({ status: query.status });
    if (query.category) and.push({ category: query.category });
    if (query.rep_id) and.push({ rep_id: query.rep_id });
    if (query.client_id) and.push({ client_id: query.client_id });
    if (query.pay_period_id) and.push({ pay_period_id: query.pay_period_id });
    if (query.from) and.push({ expense_date: { gte: dateOnly(query.from) } });
    if (query.to) and.push({ expense_date: { lte: dateOnly(query.to) } });
    if (query.search) and.push({ description: { contains: query.search, mode: 'insensitive' } });

    const where: Prisma.ExpenseItemWhereInput = { AND: and };
    const { skip, take, page, limit } = toSkipTake(query);
    const orderBy = resolveOrderBy(query.sort, SORTABLE, { expense_date: 'desc' });
    const [data, total, configs] = await Promise.all([
      this.prisma.expenseItem.findMany({ where, include: ITEM_INCLUDE, orderBy, skip, take }),
      this.prisma.expenseItem.count({ where }),
      this.loadConfigs(),
    ]);
    // Attach the DERIVED validation (alerts + warnings + counts) to each item. — EXP-013
    return buildPage(data.map((item) => this.withValidation(item, configs)), total, page, limit);
  }

  /**
   * Aggregate the validation flags across a scoped, filtered set (the approvals queue / list) — the interim
   * home for the report-header count until the report-as-folder rework lands. — EXP-013 / EXP-001a
   */
  async validationSummary(query: ListExpenseItemsQuery, user: AuthUser) {
    const and: Prisma.ExpenseItemWhereInput[] = [await this.scopeWhere(user)];
    if (query.status) and.push({ status: query.status });
    if (query.category) and.push({ category: query.category });
    if (query.rep_id) and.push({ rep_id: query.rep_id });
    if (query.client_id) and.push({ client_id: query.client_id });
    if (query.pay_period_id) and.push({ pay_period_id: query.pay_period_id });
    if (query.from) and.push({ expense_date: { gte: dateOnly(query.from) } });
    if (query.to) and.push({ expense_date: { lte: dateOnly(query.to) } });
    if (query.search) and.push({ description: { contains: query.search, mode: 'insensitive' } });

    const [items, configs] = await Promise.all([
      this.prisma.expenseItem.findMany({
        where: { AND: and },
        select: { category: true, amount: true, receipt_url: true, field_values: true, km_log: { select: { billable_km: true } } },
      }),
      this.loadConfigs(),
    ]);
    let alert_count = 0;
    let warning_count = 0;
    let alert_items = 0;
    let warning_items = 0;
    for (const item of items) {
      const v = this.itemValidation(item, configs);
      alert_count += v.alert_count;
      warning_count += v.warning_count;
      if (v.alert_count > 0) alert_items += 1;
      if (v.warning_count > 0) warning_items += 1;
    }
    return { total: items.length, flagged: alert_items + warning_items, alert_items, warning_items, alert_count, warning_count };
  }

  /** Raw item fetch (scoped) — used internally by edit/review/receipt (no validation block). */
  private async findOneRaw(id: string, user: AuthUser) {
    const item = await this.prisma.expenseItem.findFirst({
      where: { AND: [{ id }, await this.scopeWhere(user)] },
      include: ITEM_INCLUDE,
    });
    if (!item) {
      throw new NotFoundException('Expense item not found');
    }
    return item;
  }

  /** Detail read — the raw item + its DERIVED validation block. */
  async findOne(id: string, user: AuthUser) {
    const item = await this.findOneRaw(id, user);
    return this.withValidation(item, await this.loadConfigs());
  }

  /**
   * Access-controlled receipt URL: the SAME item visibility as the detail GET (scoped in the query), then
   * a fresh 60s signed URL for the stored path. Legacy values (pre-stored_files long-lived URLs) pass
   * through as-is; `local://` fallback refs are not servable. Issuance is audited (who/path/when).
   */
  async receiptUrl(id: string, user: AuthUser): Promise<{ url: string }> {
    const item = await this.findOneRaw(id, user); // 404 if not visible — no leak
    if (!item.receipt_url) {
      throw new NotFoundException('this item has no receipt');
    }
    let url: string;
    if (item.receipt_url.startsWith('http://') || item.receipt_url.startsWith('https://')) {
      url = item.receipt_url; // legacy stored signed URL (Batch 5) — served as recorded
    } else if (item.receipt_url.startsWith('local://')) {
      throw new NotFoundException('the receipt file is not available (storage was not configured at upload time)');
    } else {
      this.storage.assertConfigured(); // 503 — a stored path needs storage to sign
      const signed = await this.storage.signedUrl(item.receipt_url, 60);
      if (!signed) {
        throw new NotFoundException('the receipt file is not available');
      }
      url = signed;
    }
    await this.audit.log({
      actorId: user.id,
      entityType: 'expense_items',
      entityId: item.id,
      action: 'download',
      after: { path: item.receipt_url },
    });
    return { url };
  }

  /** Admin-level actor (Admin or Super Admin) — allowed to correct an already-approved item. — EXP-007 */
  private isElevated(user: AuthUser): boolean {
    return user.isSuperAdmin || user.roleNames.includes('Admin');
  }

  /**
   * Authorize an item edit: while UNAPPROVED the OWNER may edit (or an editor holding expenses:edit, whose
   * scope findOneRaw already applied); once APPROVED only an Admin/Super Admin may correct it. — EXP-007 / §5
   */
  private async assertCanEditItem(item: { id: string; submitted_by: string; status: string }, user: AuthUser): Promise<void> {
    if (item.status === 'approved') {
      if (!this.isElevated(user)) {
        await this.audit.log({
          actorId: user.id,
          entityType: 'expense_items',
          entityId: item.id,
          action: 'access_denied',
          after: { reason: 'edit of an approved item requires Admin or Super Admin', status: item.status },
        });
        throw new ForbiddenException('an approved expense item can only be corrected by an Admin or Super Admin');
      }
      return;
    }
    if (item.submitted_by !== user.id && !user.permissions.has('expenses:edit')) {
      throw new ForbiddenException('you cannot edit this expense item');
    }
  }

  // ── Edit (gated by ownership + state, EXP-007) ──────────────────────────────────────
  async editItem(id: string, dto: UpdateExpenseItemDto, user: AuthUser) {
    const item = await this.findOneRaw(id, user); // also enforces scope (a non-admin sees only own/roster)
    await this.assertCanEditItem(item, user); // owner while unapproved; Admin/SA once approved — §5

    const configs = await this.loadConfigs();
    if (this.isKmItem(dto.category, configs)) {
      await this.assertNoExistingKmForDays(item.rep_id, [dto], configs, id);
    }
    const periodCache = new Map<string, string | null>();
    const payPeriodId = await this.resolvePayPeriodId(dto.expense_date, periodCache);
    const content = await this.buildItemContent(dto, configs, payPeriodId, user);

    const updated = await this.prisma.$transaction(async (tx) => {
      // Re-derive the km log/stops wholesale (delete old, create new) so an edit can switch category.
      const oldLog = await tx.expenseKmLog.findUnique({
        where: { expense_item_id: id },
        select: { id: true },
      });
      if (oldLog) {
        await tx.expenseKmStop.deleteMany({ where: { km_log_id: oldLog.id } });
        await tx.expenseKmLog.delete({ where: { id: oldLog.id } });
      }
      return tx.expenseItem.update({
        where: { id },
        data: {
          category: content.category,
          client_id: content.client_id,
          expense_date: content.expense_date,
          amount: content.amount,
          original_currency: content.original_currency,
          fx_rate: content.fx_rate,
          amount_cad: content.amount_cad,
          is_personal: content.is_personal,
          tags: content.tags,
          field_values: content.field_values,
          description: content.description,
          receipt_url: content.receipt_url,
          pay_period_id: content.pay_period_id,
          ...(content.km_log ? { km_log: content.km_log } : {}),
        },
        include: ITEM_INCLUDE,
      });
    });

    await this.audit.log({
      actorId: user.id,
      entityType: 'expense_items',
      entityId: id,
      action: 'edit',
      before: { status: item.status, category: item.category, amount: item.amount.toString() },
      after: { category: updated.category, amount: updated.amount.toString() },
    });
    return updated;
  }

  // ── Delete (draft/sent_back, own) ─────────────────────────────────────────────────
  async deleteItem(id: string, user: AuthUser) {
    const item = await this.findOneRaw(id, user);
    // Only a not-yet-approved item may be removed; approved items are preserved (ledger). — EXP-007
    if (item.status === 'approved') {
      throw new UnprocessableEntityException('an approved expense item cannot be deleted');
    }
    // The OWNER may remove their own unapproved item; otherwise expenses:delete is required. — §5
    if (item.submitted_by !== user.id && !user.permissions.has('expenses:delete')) {
      throw new ForbiddenException('you cannot delete this expense item');
    }
    await this.prisma.$transaction(async (tx) => {
      const log = await tx.expenseKmLog.findUnique({ where: { expense_item_id: id }, select: { id: true } });
      if (log) {
        await tx.expenseKmStop.deleteMany({ where: { km_log_id: log.id } });
        await tx.expenseKmLog.delete({ where: { id: log.id } });
      }
      await tx.expenseItem.delete({ where: { id } });
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'expense_items',
      entityId: id,
      action: 'delete',
      before: { status: item.status, category: item.category },
    });
    return { id, deleted: true };
  }

  // ── Approval workflow (single) ─────────────────────────────────────────────────────
  async review(id: string, dto: ReviewDto, user: AuthUser) {
    const item = await this.findOneRaw(id, user);
    // dto.fx_rate is the approver's FX override to freeze on a foreign item (else the FX source, else 422).
    const updated = await this.transitionOne(item, dto.decision, dto.note ?? null, user, dto.fx_rate);
    if (!updated) {
      throw new UnprocessableEntityException(`cannot review an item in status '${item.status}'`);
    }
    return updated;
  }

  // ── Approval workflow (bulk) ───────────────────────────────────────────────────────
  async bulkReview(dto: BulkReviewDto, user: AuthUser) {
    const scopeWhere = await this.scopeWhere(user);
    const items = await this.prisma.expenseItem.findMany({
      where: { AND: [{ id: { in: dto.ids } }, scopeWhere] },
      include: ITEM_INCLUDE,
    });
    let reviewed = 0;
    for (const item of items) {
      try {
        // Bulk carries NO per-item FX override — a foreign item needing a manual rate throws and is skipped.
        const updated = await this.transitionOne(item, dto.decision, dto.note ?? null, user);
        if (updated) reviewed += 1;
      } catch {
        // e.g. approving a foreign item with no override + FX source off → 422; skip it (reported below).
      }
    }
    return { reviewed, skipped: dto.ids.length - reviewed };
  }

  /**
   * Transition one item per the decision. Returns the updated row, or null when the item is not in a
   * reviewable status (submitted | sent_back) so the caller can skip/raise. Sets approved_by/at on
   * approve; clears them on reject/send_back. — SRS §11 state machine
   */
  private async transitionOne(
    item: {
      id: string;
      status: string;
      submitted_by: string;
      expense_date: Date;
      pay_period_id: string | null;
      amount: Prisma.Decimal;
      original_currency: string;
      amount_cad: Prisma.Decimal | null;
    },
    decision: ReviewDecision,
    note: string | null,
    user: AuthUser,
    fxOverride?: string,
  ) {
    if (item.status !== 'submitted' && item.status !== 'sent_back') {
      return null;
    }
    const nextStatus =
      decision === ReviewDecision.approve
        ? 'approved'
        : decision === ReviewDecision.reject
          ? 'rejected'
          : 'sent_back';

    // Freeze FX at APPROVAL for a FOREIGN item not yet converted (#12; CAD was frozen at create). Resolve
    // the rate: approver override → Bank of Canada Valet → 422 (never guess). Frozen once, never re-run.
    const fxFreeze: { fx_rate?: string; fx_rate_date?: Date; amount_cad?: string } = {};
    if (decision === ReviewDecision.approve && item.original_currency !== 'CAD' && item.amount_cad == null) {
      const freezeDate = winnipegDateOnly();
      const rate =
        fxOverride != null ? new Decimal(fxOverride) : await this.fx.getRateToCad(item.original_currency, freezeDate);
      if (rate == null) {
        throw new UnprocessableEntityException(
          `An exchange rate is required to approve a ${item.original_currency} expense. Enter the rate, or turn on the exchange-rate source.`,
        );
      }
      fxFreeze.fx_rate = rate.toFixed(8);
      fxFreeze.fx_rate_date = freezeDate;
      fxFreeze.amount_cad = convertToCad(item.amount.toString(), rate).toFixed(2);
    }

    const updated = await this.prisma.expenseItem.update({
      where: { id: item.id },
      data: {
        status: nextStatus,
        approved_by: decision === ReviewDecision.approve ? user.id : null,
        approved_at: decision === ReviewDecision.approve ? new Date() : null,
        ...fxFreeze,
      },
      include: ITEM_INCLUDE,
    });

    await this.audit.log({
      actorId: user.id,
      entityType: 'expense_items',
      entityId: item.id,
      action: 'approve',
      before: { status: item.status },
      after: { status: nextStatus, decision, note },
    });

    // Best-effort: notify the submitter of the decision. — expense_approved / _rejected / _sent_back
    const when = isoDate(item.expense_date);
    const event =
      nextStatus === 'approved'
        ? { eventType: 'expense_approved', title: 'Expense item approved', body: `Your expense item for ${when} was approved.` }
        : nextStatus === 'rejected'
          ? { eventType: 'expense_rejected', title: 'Expense item rejected', body: `Your expense item for ${when} was rejected. ${note ?? ''}` }
          : { eventType: 'expense_sent_back', title: 'Expense item needs changes', body: `Your expense item for ${when} was sent back. ${note ?? ''}` };
    await this.emitter.emitMany([item.submitted_by], {
      ...event,
      relatedEntityType: 'expense_items',
      relatedEntityId: item.id,
      variables: { expense_date: when, note: note ?? '', reviewer_name: user.full_name },
    });
    return updated;
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────────
  /**
   * The category keys whose BEHAVIOUR is km. Normally exactly one (`km`), but resolved from the catalogue
   * rather than assumed, so the mileage rules follow behaviour wherever an SA puts it. — packet 10
   */
  private kmCategoryKeys(configs: ConfigMap): string[] {
    return [...configs.values()].filter((c) => c.behaviour === 'km').map((c) => c.category_key);
  }

  /** True when this item is a mileage claim — by catalogue BEHAVIOUR, never by category name. */
  private isKmItem(category: string, configs: ConfigMap): boolean {
    return configs.get(category)?.behaviour === 'km';
  }

  /** Within one batch: one mileage claim per day (duplicate km dates → 422). — EXP-004 */
  private assertNoDupKmWithinBatch(items: ExpenseItemInput[], configs: ConfigMap): void {
    const seen = new Set<string>();
    for (const item of items) {
      if (!this.isKmItem(item.category, configs)) continue;
      if (seen.has(item.expense_date)) {
        throw new UnprocessableEntityException(
          `only one km log is allowed per day (duplicate ${item.expense_date})`,
        );
      }
      seen.add(item.expense_date);
    }
  }

  /** Against existing items: one km item per (rep, expense_date), ignoring rejected items. — EXP-004 */
  private async assertNoExistingKmForDays(
    repId: string | null,
    items: ExpenseItemInput[],
    configs: ConfigMap,
    excludeItemId?: string,
  ): Promise<void> {
    const kmDates = items.filter((i) => this.isKmItem(i.category, configs)).map((i) => dateOnly(i.expense_date));
    if (kmDates.length === 0) return;
    const kmKeys = this.kmCategoryKeys(configs);
    const clash = await this.prisma.expenseItem.findFirst({
      where: {
        // One mileage claim per rep per day across EVERY km-behaviour category, not just one key.
        category: { in: kmKeys },
        rep_id: repId,
        expense_date: { in: kmDates },
        status: { not: 'rejected' },
        ...(excludeItemId ? { id: { not: excludeItemId } } : {}),
      },
      select: { expense_date: true },
    });
    if (clash) {
      throw new UnprocessableEntityException(
        `a km log already exists for ${isoDate(clash.expense_date)} (one per day per rep)`,
      );
    }
  }

  /** Build one item's CONTENT (validates receipt/km rules); throws 422 on violation. — EXP-002..004 */
  private async buildItemContent(
    item: ExpenseItemInput,
    configs: ConfigMap,
    payPeriodId: string | null,
    user: AuthUser,
  ): Promise<ItemContent> {
    if (this.isKmItem(item.category, configs)) {
      // km item: a km log is required; amount is COMPUTED (never trusted from the client). — EXP-004
      if (!item.km) {
        throw new UnprocessableEntityException('a km item requires a km log');
      }
      const tripType = item.km.trip_type as TripType;
      // Distance is AUTHORITATIVE server-side: re-derive from the stops via Maps when configured,
      // else fall back to the client total_km (no-geocoder mode). The amount is always computed here.
      // A ROUND trip measures the closed loop (return to the first stop appended automatically);
      // the −30/−60 deduction itself is unchanged (km.logic). — BRD §6.3 / SRS EXP-004
      const routeKm = await this.maps.routeDistanceKm(item.km.stops, { roundTrip: tripType === 'round' });
      const totalKm = routeKm ?? new Decimal(item.km.total_km);
      // Per-client, effective-dated REP reimbursement rate for the item's date (client-specific → global
      // → the $0.45 default). Two-stream (#3); the amount is always computed server-side (#1). — EXP-004
      const ratePerKm = await this.kmRates.resolveRepRate(item.client_id ?? null, dateOnly(item.expense_date));
      const { deductionKm, billableKm, computedAmount } = computeKm(totalKm, tripType, ratePerKm);
      const fieldValues = this.pickFieldValues(item.field_values, configs.get(item.category));
      // Alerts block save (e.g. an SA-added required km field). km has no amount/receipt alert (computed). — EXP-013
      this.assertNoAlerts(
        { category: item.category, amount: computedAmount.toFixed(2), receipt_url: null, field_values: item.field_values ?? null, km: { billable_km: billableKm.toString() } },
        configs.get(item.category),
      );
      return {
        // The category the user actually chose — not a hardcoded 'km' — so a second km-behaviour category
        // keeps its own key on the item.
        category: item.category,
        client_id: item.client_id ?? null,
        expense_date: dateOnly(item.expense_date),
        amount: computedAmount.toFixed(2),
        // km is always CAD (the rep km rate is CAD) → frozen at create, no FX at approval.
        original_currency: 'CAD',
        fx_rate: '1',
        amount_cad: computedAmount.toFixed(2),
        is_personal: item.is_personal ?? false,
        tags: item.tags ?? [],
        field_values: fieldValues,
        description: item.description ?? '',
        receipt_url: null, // km never requires a receipt
        pay_period_id: payPeriodId,
        km_log: {
          create: {
            trip_type: item.km.trip_type,
            total_km: totalKm.toFixed(2), // the server-derived (or fallback) authoritative distance
            deduction_km: deductionKm.toString(),
            billable_km: billableKm.toString(),
            rate_per_km: ratePerKm.toString(),
            computed_amount: computedAmount.toFixed(2),
            stops: {
              create: item.km.stops.map((s) => ({
                stop_order: s.stop_order,
                address: s.address,
                lat: s.lat,
                lng: s.lng,
              })),
            },
          },
        },
      };
    }

    // non-km item: no km log; the Alert engine enforces amount + receipt + required per-type fields (EXP-013).
    if (item.km) {
      throw new UnprocessableEntityException('a km log is only valid on a km item');
    }
    const config = configs.get(item.category);
    if (!config || !config.is_active) {
      throw new UnprocessableEntityException(`expense category '${item.category}' is not available`);
    }
    // Blocking validation: missing amount / required receipt / required per-type field → 422 with alerts[].
    this.assertNoAlerts(
      { category: item.category, amount: item.amount ?? null, description: item.description ?? null, receipt_url: item.receipt_url ?? null, field_values: item.field_values ?? null, km: null },
      config,
    );
    // CLAIM the receipt path: must exist in stored_files AND be the caller's own upload (Admin/SA exempt)
    // — an unknown/foreign reference is rejected (422). Legacy values (full URLs from the pre-stored_files
    // pipeline, or local:// fallback refs) pass through unchanged so existing items stay editable.
    // — security.md (file storage, claim validation)
    if (item.receipt_url && !isLegacyReceiptRef(item.receipt_url)) {
      await this.files.claim(item.receipt_url, user, 'receipt');
    }
    // Currency (default CAD). CAD → freeze the identity conversion at create; a foreign amount freezes its
    // FX rate + CAD value at APPROVAL (#12), so fx_rate/amount_cad stay null until then.
    const currency = (item.currency ?? 'CAD').toUpperCase();
    if (currency !== 'CAD') {
      await this.assertCurrencySupported(currency);
    }
    return {
      category: item.category,
      client_id: item.client_id ?? null,
      expense_date: dateOnly(item.expense_date),
      amount: item.amount as string, // the Alert engine already asserted it is present
      original_currency: currency,
      fx_rate: currency === 'CAD' ? '1' : null,
      amount_cad: currency === 'CAD' ? (item.amount as string) : null,
      is_personal: item.is_personal ?? false,
      tags: item.tags ?? [],
      field_values: this.pickFieldValues(item.field_values, config),
      description: item.description ?? '',
      receipt_url: item.receipt_url ?? null,
      pay_period_id: payPeriodId,
    };
  }

  /** A non-CAD currency must exist + be active in the catalogue (else 422 — never a raw FK 500). */
  private async assertCurrencySupported(code: string): Promise<void> {
    const currency = await this.prisma.currency.findFirst({ where: { code, is_active: true }, select: { code: true } });
    if (!currency) {
      throw new UnprocessableEntityException(`currency '${code}' is not a supported active currency`);
    }
  }

  /** Resolve the pay period whose [start,end] contains the item's expense_date (#7/EXP-009). */
  private async resolvePayPeriodId(date: string, cache: Map<string, string | null>): Promise<string | null> {
    if (cache.has(date)) return cache.get(date) ?? null;
    const period = await this.prisma.payPeriod.findFirst({
      where: { start_date: { lte: dateOnly(date) }, end_date: { gte: dateOnly(date) } },
      select: { id: true },
    });
    const id = period?.id ?? null;
    cache.set(date, id);
    return id;
  }

  /** Load the per-category field schemas (public — reused by the folder service for aggregate validation). */
  async loadConfigs(): Promise<ConfigMap> {
    const rows = await this.prisma.expenseFieldConfig.findMany({
      select: { category_key: true, behaviour: true, requires_receipt: true, requires_description: true, is_active: true, fields: true, amount_soft_cap: true },
    });
    return new Map(
      rows.map((r) => [
        r.category_key,
        {
          category_key: r.category_key,
          behaviour: r.behaviour,
          requires_receipt: r.requires_receipt,
          requires_description: r.requires_description,
          is_active: r.is_active,
          amount_soft_cap: r.amount_soft_cap?.toString() ?? null,
          fields: parseFieldDefs(r.fields),
        } satisfies CategorySchema,
      ]),
    );
  }

  /** Keep only the schema's declared field keys with non-blank string values (drop unknown/blank). #1 metadata. */
  private pickFieldValues(raw: Record<string, unknown> | undefined | null, schema: CategorySchema | undefined): Prisma.InputJsonValue {
    if (!raw || !schema) return {};
    const out: Record<string, string> = {};
    for (const def of schema.fields) {
      const v = raw[def.key];
      if (typeof v === 'string' && v.trim() !== '') out[def.key] = v;
      else if (typeof v === 'number') out[def.key] = String(v);
    }
    return out;
  }

  /** Run the Alert/Warning engine on an item + its schema; throw 422 with the alerts if any BLOCK save. — EXP-013 */
  private assertNoAlerts(input: ValidatableItem, schema: CategorySchema | undefined): void {
    const { alerts } = validateExpenseItem(input, schema);
    if (alerts.length > 0) {
      throw new UnprocessableEntityException({ message: 'this expense item has validation alerts that must be fixed', alerts });
    }
  }

  /** Compute the derived validation (alerts + warnings + counts) for a stored item, from the loaded configs. */
  itemValidation(item: ItemForValidation, configs: ConfigMap): ValidationResult & { alert_count: number; warning_count: number } {
    const input: ValidatableItem = {
      category: item.category,
      amount: item.amount?.toString() ?? null,
      description: item.description ?? null,
      receipt_url: item.receipt_url,
      field_values: (item.field_values ?? null) as Record<string, unknown> | null,
      km: item.km_log ? { billable_km: item.km_log.billable_km.toString() } : null,
    };
    const result = validateExpenseItem(input, configs.get(item.category));
    return { ...result, alert_count: result.alerts.length, warning_count: result.warnings.length };
  }

  /** Attach the derived `validation` block to an item response (read paths). */
  private withValidation<T extends ItemForValidation>(item: T, configs: ConfigMap): T & { validation: ReturnType<ExpensesService['itemValidation']> } {
    return { ...item, validation: this.itemValidation(item, configs) };
  }

  /** Scope fragment: own (submitted_by) or roster (rep_id) items; Super Admin/Admin → all. — §5 */
  private async scopeWhere(user: AuthUser): Promise<Prisma.ExpenseItemWhereInput> {
    const scope = await this.scope.getRepScope(user);
    if (scope.level === 'all') {
      return {};
    }
    return { OR: [{ submitted_by: user.id }, { rep_id: { in: scope.repIds } }] };
  }
}
