/**
 * PayRunService — the orchestrator. COMPOSES the config provider + commission engine + sales; it never
 * reimplements commission math. Draft = preview (nothing frozen). Finalize = the money action: ATOMIC +
 * IDEMPOTENT (#8), freezes immutable snapshots (#2), transitions sales Validated→In Pay Run→Paid (§16),
 * applies bonuses, composes net. No tiers and no 70/30 (client decision 2026-11-13): each item pays one flat
 * rep rate and the rep is paid in full; Redwave applies any tier or split manually, outside the system.
 * — SRS §9 (PAY-001..011), arch §9
 *
 * Since 2026-11-16 (client decision: "Pay runs will no longer be fixed") a run is a COMMISSION REPORT over a
 * sale_date RANGE, optionally one client and/or one rep; "Mark as paid" is the same finalize. Legacy runs keep
 * their pay period and still list, display and export. The window logic is pure (`run-window.logic.ts`).
 * Clawbacks apply no deduction any more ("Remove clawbacks"): the seam is bound to the zero provider.
 *
 * Idempotency is STATE-BASED (pay_runs has no key column): re-finalizing a non-draft run is a no-op,
 * and the freeze is further guarded: inside the transaction a sale moves validated → in_pay_run only if it
 * is STILL validated, so two overlapping reports can never pay the same sale (#8).
 * Money math uses decimal.js; conversion to Prisma Decimal (`.toFixed(2)`) happens only on write.
 */
import { NOT_UNASSIGNED_REP, UNASSIGNED_REP_CODE } from '../../common/placeholders/placeholders';
import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { AvatarService } from '../../common/avatar/avatar.service';
import { Prisma } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { ScopeService } from '../../common/scope/scope.service';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { CommissionConfigProvider } from '../commission/commission-config.provider';
import { CommissionEngineService } from '../engine/commission-engine.service';
import { ActivationInput } from '../engine/engine.types';
import { mapToEngineProductType, toActivationInput } from './activation-mapping.logic';
import { buildPayrollReport, PayrollSaleInput } from './payroll-report.logic';
import { DomainError } from '../../common/errors/domain-error';
import { winnipegDateOnly } from '../../common/timezone';
import { buildPage, resolveOrderBy, toSkipTake } from '../../common/pagination/paginate';
import {
  DateSpan,
  isoDate,
  parseRange,
  RunWindow,
  runDisplayLabel,
  uncoveredSpans,
  windowOfRun,
} from './run-window.logic';

/**
 * Exactly what a payroll line needs off a sale — written out rather than derived, so the list is a
 * readable statement of the report's inputs. Note what is ABSENT: nothing from the client-billing stream
 * appears here, and nothing downstream can reach it (#3).
 */
type SalesForPayroll = {
  id: string;
  sale_date: Date;
  customer_name: string;
  street: string | null;
  city: string | null;
  province_state: string | null;
  postal_code: string | null;
  is_greenfield: boolean;
  rep: { rep_code: string; external_code: string | null; full_name: string } | null;
  client: { client_code: string } | null;
  sale_items: { id: string; product_type: string; counts_toward_tally: boolean; product: { name: string } | null }[];
}[];
import { buildLineAmounts, computeNet } from './line-amounts.logic';
import { EXPENSE_TOTAL_PROVIDER, ExpenseTotalProvider } from './seams/expense-total.provider';
import { CLAWBACK_TOTAL_PROVIDER, ClawbackTotalProvider } from './seams/clawback-total.provider';
import { NOTIFICATION_EMITTER, NotificationEmitter } from '../../common/notifications/notification-emitter';
import { CreatePayRunDto, ListPayRunsQuery, PayrollReportFilterQuery } from './dto/create-pay-run.dto';
import { SetBonusDto } from './dto/bonus.dto';
import { ExportPayRunDto } from './dto/export.dto';

/**
 * The sale shape behind a PAYROLL REPORT line: the agent as the workbook keys them (external_code), the
 * channel, and the product name. Shared by finalize and `backfillPayrollLines` so both build the line from
 * the same data. Rep-pay stream only — nothing here reaches the client-billing rate tables (#3).
 */
const PAYROLL_SALE_INCLUDE = {
  sale_items: { include: { product: { select: { name: true } } } },
  rep: { select: { rep_code: true, external_code: true, full_name: true } },
  client: { select: { client_code: true, name: true } },
} satisfies Prisma.SaleInclude;

/** Every run read carries its (optional, legacy) pay period, which `windowOfRun` needs. */
const RUN_INCLUDE = { pay_period: true } satisfies Prisma.PayRunInclude;
type RunRow = Prisma.PayRunGetPayload<{ include: typeof RUN_INCLUDE }>;
const RUN_SORT = ['created_at', 'run_date', 'status', 'date_from', 'date_to'] as const;

const iso = isoDate;
/** A run whose snapshots are frozen — the only runs that have (or should have) payroll lines. */
const isFinalizedStatus = (status: string): boolean => status === 'finalized' || status === 'exported';
const dec = (value: { toString(): string }): Decimal => new Decimal(value.toString());
const money = (value: Decimal): string => value.toFixed(2);

/** What `backfillPayrollLines` did (or would do, in a dry run) for one run. */
export interface PayrollBackfillResult {
  pay_run_id: string;
  /** Legacy period runs only; null for a date-range report. */
  period_number: number | null;
  /** "Pay period #N" or the date range. */
  display_label: string;
  outcome: 'written' | 'would_write' | 'skipped_has_lines';
  reps: { rep_code: string; sales: number; commission: string }[];
}

type RepBonus = { amount: Decimal; note: string | null };
type DbClient = Prisma.TransactionClient;

@Injectable()
export class PayRunService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly config: CommissionConfigProvider,
    private readonly engine: CommissionEngineService,
    @Inject(EXPENSE_TOTAL_PROVIDER) private readonly expenseSeam: ExpenseTotalProvider,
    @Inject(CLAWBACK_TOTAL_PROVIDER) private readonly clawbackSeam: ClawbackTotalProvider,
    @Inject(NOTIFICATION_EMITTER) private readonly emitter: NotificationEmitter,
    @Optional() private readonly avatars?: AvatarService,
  ) {}

  // ── Draft ───────────────────────────────────────────────────────────────────────────────────

  /**
   * Create / refresh a DRAFT. Two shapes, exactly one required:
   *   - `date_from` + `date_to` (+ optional client / rep / label): the date-range commission report
   *     (client decision 2026-11-16). The same range + client + rep reuses its open draft (a refresh).
   *   - `pay_period_id`: the LEGACY period run, kept for compatibility; the app no longer sends it.
   */
  async createDraft(dto: CreatePayRunDto, user: AuthUser) {
    const hasRange = dto.date_from !== undefined || dto.date_to !== undefined;
    if (dto.pay_period_id && hasRange) {
      throw new DomainError('PAY_RUN_WINDOW_AMBIGUOUS', 'Send a date range or a pay period, not both.');
    }
    if (dto.pay_period_id) {
      return this.createPeriodDraft(dto.pay_period_id, user);
    }
    if (!dto.date_from || !dto.date_to) {
      throw new DomainError('PAY_RUN_WINDOW_REQUIRED', 'Choose a start date and an end date for the report.');
    }
    return this.createRangeDraft(dto, user);
  }

  private async createRangeDraft(dto: CreatePayRunDto, user: AuthUser) {
    const { from, to } = parseRange(dto.date_from!, dto.date_to!);
    const clientId = dto.client_id ?? null;
    const repId = dto.rep_id ?? null;
    if (clientId && !(await this.prisma.client.findUnique({ where: { id: clientId }, select: { id: true } }))) {
      throw new NotFoundException('Client not found');
    }
    if (repId) {
      if (!(await this.prisma.rep.findUnique({ where: { id: repId }, select: { id: true } }))) {
        throw new NotFoundException('Rep not found');
      }
      // A manager may only report on their own roster (scope in the query, §5).
      const scoped = await this.scopeRepIds(user);
      if (scoped && !scoped.includes(repId)) {
        throw new ForbiddenException('That rep is outside your scope');
      }
    }
    const label = dto.label?.trim() ? dto.label.trim() : null;

    const existing = await this.prisma.payRun.findFirst({
      where: { pay_period_id: null, status: 'draft', date_from: from, date_to: to, client_id: clientId, rep_id: repId },
    });
    const run = existing
      ? label !== null && label !== existing.label
        ? await this.prisma.payRun.update({ where: { id: existing.id }, data: { label } })
        : existing
      : await this.prisma.payRun.create({
          data: {
            pay_period_id: null,
            date_from: from,
            date_to: to,
            client_id: clientId,
            rep_id: repId,
            label,
            run_date: winnipegDateOnly(),
            status: 'draft',
            executed_by: user.id,
          },
        });

    const window = windowOfRun({ ...run, pay_period: null });
    await this.computeDraftLines(run.id, window, user);
    await this.audit.log({
      actorId: user.id,
      entityType: 'pay_runs',
      entityId: run.id,
      action: existing ? 'refresh' : 'create',
      after: { date_from: iso(from), date_to: iso(to), client_id: clientId, rep_id: repId, label, status: 'draft' },
    });
    return this.getRun(run.id, user);
  }

  /** LEGACY: a draft for a pre-loaded pay period (one finalized run per period). */
  private async createPeriodDraft(payPeriodId: string, user: AuthUser) {
    const period = await this.prisma.payPeriod.findUnique({ where: { id: payPeriodId } });
    if (!period) {
      throw new NotFoundException('Pay period not found');
    }
    const finalized = await this.prisma.payRun.findFirst({
      where: { pay_period_id: period.id, status: { in: ['finalized', 'exported'] } },
    });
    if (finalized) {
      throw new ConflictException('a finalized pay run already exists for this period');
    }
    const run =
      (await this.prisma.payRun.findFirst({
        where: { pay_period_id: period.id, status: 'draft' },
      })) ??
      (await this.prisma.payRun.create({
        data: {
          pay_period_id: period.id,
          run_date: new Date(),
          status: 'draft',
          executed_by: user.id,
        },
      }));

    await this.computeDraftLines(run.id, windowOfRun({ ...run, pay_period: period }), user);
    await this.audit.log({
      actorId: user.id,
      entityType: 'pay_runs',
      entityId: run.id,
      action: 'create',
      after: { pay_period_id: period.id, status: 'draft' },
    });
    return this.getRun(run.id, user);
  }

  private async computeDraftLines(runId: string, window: RunWindow, user: AuthUser) {
    const reps = await this.repsWithValidatedSales(window, await this.scopeRepIds(user));
    const existingBonuses = await this.bonusesByRep(runId);
    const config = await this.config.getEngineConfig(iso(window.to)); // once per run, as-of close

    await this.prisma.$transaction(
      async (tx) => {
        await tx.payRunLine.deleteMany({ where: { pay_run_id: runId } });
        for (const repId of reps) {
          const { result } = await this.gatherAndRun(tx, repId, window, config);
          const bonus = existingBonuses.get(repId) ?? { amount: new Decimal(0), note: null };
          const amounts = buildLineAmounts(result, {
            expense: await this.expenseFor(tx, repId, window, runId),
            bonus: bonus.amount,
            clawback: await this.clawbackSeam.getClawbackTotal(repId, window.payPeriodId),
          });
          await tx.payRunLine.create({ data: this.lineData(runId, repId, amounts, bonus.note) });
        }
      },
      { timeout: 120_000 },
    );
  }

  /**
   * DELETE a DRAFT report (nothing was frozen or paid, so nothing is lost). A finalized run is the ledger
   * record of a payment and can never be deleted (409).
   */
  async deleteDraft(runId: string, user: AuthUser) {
    const run = await this.prisma.payRun.findUnique({ where: { id: runId } });
    if (!run) {
      throw new NotFoundException('Pay run not found');
    }
    if (run.status !== 'draft') {
      throw new ConflictException('only a draft report can be deleted; a paid report is a permanent record');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.payRunLine.deleteMany({ where: { pay_run_id: runId } });
      await tx.payRun.delete({ where: { id: runId } });
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'pay_runs',
      entityId: runId,
      action: 'delete',
      before: { status: run.status, pay_period_id: run.pay_period_id, date_from: run.date_from, date_to: run.date_to },
    });
    return { id: runId, deleted: true };
  }

  // ── Bonus (draft only) ────────────────────────────────────────────────────────────────────────

  async setBonus(runId: string, lineId: string, dto: SetBonusDto, user: AuthUser) {
    const run = await this.prisma.payRun.findUnique({ where: { id: runId } });
    if (!run) {
      throw new NotFoundException('Pay run not found');
    }
    if (run.status !== 'draft') {
      throw new ConflictException('bonuses can only be set on a draft run');
    }
    const line = await this.prisma.payRunLine.findFirst({
      where: { id: lineId, pay_run_id: runId },
    });
    if (!line) {
      throw new NotFoundException('Pay run line not found');
    }
    const bonus = new Decimal(dto.amount);
    const net = computeNet({
      commission: dec(line.commission),
      expense: dec(line.expense_total),
      incentive: dec(line.incentive_total),
      bonus,
      clawback: dec(line.clawback_total),
    });
    const updated = await this.prisma.payRunLine.update({
      where: { id: lineId },
      data: { bonus_amount: money(bonus), bonus_note: dto.note ?? null, net_payout: money(net) },
      // Include rep so the bonus response is a full PayRunLine (uniform with getLines). — Batch A #2
      include: { rep: { select: { id: true, rep_code: true, full_name: true } } },
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'pay_run_lines',
      entityId: lineId,
      action: 'bonus',
      after: { bonus_amount: money(bonus), note: dto.note ?? null },
    });
    return updated;
  }

  // ── Finalize (atomic + idempotent) ────────────────────────────────────────────────────────────

  async finalize(runId: string, user: AuthUser) {
    const run = await this.prisma.payRun.findUnique({
      where: { id: runId },
      include: { pay_period: true },
    });
    if (!run) {
      throw new NotFoundException('Pay run not found');
    }
    // STATE-BASED IDEMPOTENCY: re-finalizing a non-draft run is a no-op (no double-pay/-freeze). (#8)
    if (run.status !== 'draft') {
      return this.getRun(runId, user);
    }

    const window = windowOfRun(run);
    const reps = await this.repsWithValidatedSales(window, await this.scopeRepIds(user));
    const existingBonuses = await this.bonusesByRep(run.id);
    const config = await this.config.getEngineConfig(iso(window.to));

    // Collected during the tx; emitted AFTER it commits (best-effort, never inside the money tx).
    const notices: { repId: string; net: Decimal }[] = [];
    let paidReps = 0;

    // EVERYTHING in one transaction — a mid-step throw rolls back entirely (no partial pay run). (#8)
    await this.prisma.$transaction(
      async (tx) => {
        await tx.payRunLine.deleteMany({ where: { pay_run_id: run.id } });

        for (const repId of reps) {
          // Re-read INSIDE the tx: only sales STILL validated are taken, so a sale another report paid
          // after this draft was built is never paid twice.
          const { result, sales } = await this.gatherAndRun(tx, repId, window, config);
          const bonus = existingBonuses.get(repId) ?? { amount: new Decimal(0), note: null };
          if (sales.length === 0 && bonus.amount.isZero()) {
            continue; // everything this rep had in range was paid by another report meanwhile
          }

          // (b) Claim the rep's sales Validated → in_pay_run → paid (§16). The `status: 'validated'` guard
          // makes the claim exclusive: a concurrent finalize that got there first leaves fewer rows to move,
          // and the whole transaction rolls back rather than paying a sale twice (#8).
          const saleIds = sales.map((s) => s.id);
          if (saleIds.length > 0) {
            const moved = await tx.sale.updateMany({
              where: { id: { in: saleIds }, status: 'validated' },
              data: { status: 'in_pay_run', pay_run_id: run.id },
            });
            if (moved.count !== saleIds.length) {
              throw new ConflictException(
                'Some of these sales were just paid by another report. Refresh the report and try again.',
              );
            }
            await tx.sale.updateMany({
              where: { id: { in: saleIds }, pay_run_id: run.id, status: 'in_pay_run' },
              data: { status: 'paid' },
            });
          }

          // (a) FREEZE the immutable snapshots onto each sale_item (#2).
          for (const item of result.items) {
            await tx.saleItem.update({
              where: { id: item.id },
              data: {
                rate_applied: money(item.rateApplied),
                commission_paid: money(item.commissionPaid),
                incentive_id: item.incentiveId,
                incentive_amount: money(item.incentiveAmount),
              },
            });
          }

          // (a2) Freeze the PAYROLL REPORT lines from the SAME engine result, so the report and the
          // snapshots can never disagree. Re-finalize is guarded, but clear first so a re-run cannot
          // double the rows.
          await tx.payrollReportLine.deleteMany({
            where: { pay_run_id: run.id, sale_id: { in: sales.map((s2) => s2.id) } },
          });
          await this.writePayrollLines(tx, run.id, sales, result);

          // (c) Clawbacks: the seam is bound to the ZERO provider since 2026-11-16 ("Remove clawbacks"), so
          // this reads 0 and marks nothing. Kept on the seam so the rule can be re-enabled by one binding. — §3 #6
          const clawback = await this.clawbackSeam.getClawbackTotal(repId, window.payPeriodId);

          // (e/f) Compose net via the seams + bonus.
          const expense = await this.expenseFor(tx, repId, window, run.id);
          const amounts = buildLineAmounts(result, {
            expense,
            bonus: bonus.amount,
            clawback,
          });
          await tx.payRunLine.create({ data: this.lineData(run.id, repId, amounts, bonus.note) });
          notices.push({ repId, net: amounts.net_payout });
          paidReps += 1;

          // (h) Mark the rep's pending clawbacks applied (a no-op with the zero provider). (CLAW-006/008)
          await this.clawbackSeam.markApplied(repId, window.payPeriodId, run.id, tx);
        }

        // (g) Mark the run finalized. Only a LEGACY period run marks its pay period paid: a date-range report
        // says nothing about a whole pay period.
        await tx.payRun.update({ where: { id: run.id }, data: { status: 'finalized' } });
        if (window.kind === 'period' && window.payPeriodId) {
          await tx.payPeriod.update({ where: { id: window.payPeriodId }, data: { status: 'paid' } });
        }
      },
      { timeout: 120_000 },
    );

    await this.audit.log({
      actorId: user.id,
      entityType: 'pay_runs',
      entityId: run.id,
      action: 'finalize',
      after: {
        kind: window.kind,
        pay_period_id: window.payPeriodId,
        date_from: iso(window.from),
        date_to: iso(window.to),
        client_id: window.clientId,
        rep_id: window.repId,
        rep_count: paidReps,
      },
    });

    // Best-effort, post-commit: notify each paid rep. — pay_run_finalized
    const repUsers = await this.prisma.rep.findMany({
      where: { id: { in: notices.map((n) => n.repId) } },
      select: { id: true, user_id: true },
    });
    const userByRep = new Map(repUsers.map((r) => [r.id, r.user_id]));
    // A legacy run names its period; a range report names its dates (or the admin's label).
    const periodNo = window.kind === 'period' ? String(window.periodNumber) : runDisplayLabel(window, run.label);
    const body =
      window.kind === 'period'
        ? (net: string) => `Pay period ${periodNo} is finalized. Net payout ${net}.`
        : (net: string) => `Your commission for ${iso(window.from)} to ${iso(window.to)} is paid. Net payout ${net}.`;
    for (const n of notices) {
      const userId = userByRep.get(n.repId);
      await this.emitter.emitMany([userId], {
        eventType: 'pay_run_finalized',
        title: 'Your pay is ready',
        body: body(money(n.net)),
        relatedEntityType: 'pay_runs',
        relatedEntityId: run.id,
        variables: { period_number: periodNo, net_payout: money(n.net) },
      });
    }
    return this.getRun(runId, user);
  }

  // ── Export (ADP; status + audit record — no dedicated table) ──────────────────────────────────

  /**
   * The PAYROLL REPORT for a run — Redwave's own workbook shape, read from the FROZEN lines.
   *
   * Read-only and never re-priced (#2): the lines were written at finalize from the same engine result
   * that froze the snapshots. A run that has not finalized has no lines, and that is reported honestly as
   * an empty report rather than by computing what is not yet owed.
   *
   * Rep-pay stream only — nothing here touches the client-billing rate tables (#3).
   */
  async payrollReport(runId: string, user: AuthUser, filter: PayrollReportFilterQuery = {}) {
    const run = await this.prisma.payRun.findUnique({
      where: { id: runId },
      include: RUN_INCLUDE,
    });
    if (!run) {
      throw new NotFoundException('Pay run not found');
    }
    const window = windowOfRun(run);
    // Scope in the QUERY (§5): a manager sees only their roster's rows. Plus the optional export filter:
    // every rep (default), one client, or one rep.
    const repIds = await this.scopeRepIds(user);
    const narrowed = repIds !== null || !!filter.client_id || !!filter.rep_id;
    const saleIds = narrowed
      ? (
          await this.prisma.sale.findMany({
            where: {
              pay_run_id: runId,
              ...(repIds ? { rep_id: { in: repIds } } : {}),
              ...(filter.rep_id ? { AND: [{ rep_id: filter.rep_id }] } : {}),
              ...(filter.client_id ? { client_id: filter.client_id } : {}),
            },
            select: { id: true },
          })
        ).map((s) => s.id)
      : null;

    const lines = await this.prisma.payrollReportLine.findMany({
      where: { pay_run_id: runId, ...(saleIds ? { sale_id: { in: saleIds } } : {}) },
      orderBy: { sort_order: 'asc' },
    });

    const sum = (pick: (l: (typeof lines)[number]) => Prisma.Decimal) =>
      lines.reduce((acc, l) => acc.plus(pick(l)), new Prisma.Decimal(0)).toFixed(2);

    return {
      pay_run_id: run.id,
      period_number: window.periodNumber,
      kind: window.kind,
      display_label: runDisplayLabel(window, run.label),
      period_start: iso(window.from),
      period_end: iso(window.to),
      run_status: run.status,
      // From the run's STATUS, not from whether lines exist: a run finalized before payroll lines existed
      // (packet 02) has none until `backfillPayrollLines` runs, and must not claim "not finalized".
      is_finalized: isFinalizedStatus(run.status),
      lines: lines.map((l) => ({
        sale_id: l.sale_id,
        sale_date: l.sale_date ? iso(l.sale_date) : null,
        rep_external_code: l.rep_external_code,
        rep_code: l.rep_code,
        rep_name: l.rep_name,
        customer_name: l.customer_name,
        address: l.address,
        channel: l.channel,
        product_name: l.product_name,
        has_internet: l.has_internet,
        has_tv: l.has_tv,
        has_home_phone: l.has_home_phone,
        is_greenfield: l.is_greenfield,
        internet_rate: (l.internet_rate ?? new Prisma.Decimal(0)).toFixed(2),
        tv_rate: (l.tv_rate ?? new Prisma.Decimal(0)).toFixed(2),
        hp_rate: (l.hp_rate ?? new Prisma.Decimal(0)).toFixed(2),
        greenfield: (l.greenfield ?? new Prisma.Decimal(0)).toFixed(2),
        spiff: (l.spiff ?? new Prisma.Decimal(0)).toFixed(2),
        other_total: (l.other_total ?? new Prisma.Decimal(0)).toFixed(2),
        total_100: l.total_100.toFixed(2),
      })),
      total_100: sum((l) => l.total_100),
    };
  }

  /**
   * ONE REP's pay statement for a run — what was sold and what it paid.
   *
   * Built from the SAME frozen `payroll_report_lines` as the payroll report, filtered to one rep, so the
   * two reconcile by construction rather than by agreement between two calculations (#2). Nothing is
   * recomputed.
   *
   * SELF-SCOPING IS RESOLVED FROM THE TOKEN, never from a caller-supplied id — see `myPayStatement`, which
   * takes no repId at all. This admin-facing method DOES take one, and is gated by `payrun:view`, which a
   * rep does not have.
   *
   * #3 — the returned shape carries no client rate, no margin and no org-wide total. A rep-facing document
   * is the rep stream only.
   */
  private async buildRepStatement(runId: string, repId: string) {
    const run = await this.prisma.payRun.findUnique({
      where: { id: runId },
      include: RUN_INCLUDE,
    });
    if (!run) {
      throw new NotFoundException('Pay run not found');
    }
    const window = windowOfRun(run);

    const lines = await this.prisma.payrollReportLine.findMany({
      where: { pay_run_id: runId, sale_id: { in: (await this.saleIdsForRep(runId, repId)) } },
      orderBy: { sort_order: 'asc' },
    });

    const rep = await this.prisma.rep.findUnique({
      where: { id: repId },
      select: { rep_code: true, external_code: true, full_name: true },
    });

    const sum = (pick: (l: (typeof lines)[number]) => Prisma.Decimal) =>
      lines.reduce((acc, l) => acc.plus(pick(l)), new Prisma.Decimal(0)).toFixed(2);

    return {
      pay_run_id: run.id,
      period_number: window.periodNumber,
      kind: window.kind,
      display_label: runDisplayLabel(window, run.label),
      period_start: iso(window.from),
      period_end: iso(window.to),
      rep_code: rep?.rep_code ?? null,
      rep_name: rep?.full_name ?? null,
      // Lines are empty until the run finalizes — before that nothing is owed, and a zeroed statement would
      // read as "you earned nothing" rather than "not yet calculated". The flag itself comes from the run's
      // STATUS, so a finalized run with no recorded lines says so honestly instead of "not finalized".
      is_finalized: isFinalizedStatus(run.status),
      lines: lines.map((l) => ({
        sale_id: l.sale_id,
        sale_date: l.sale_date ? iso(l.sale_date) : null,
        customer_name: l.customer_name,
        address: l.address,
        channel: l.channel,
        product_name: l.product_name,
        has_internet: l.has_internet,
        has_tv: l.has_tv,
        has_home_phone: l.has_home_phone,
        is_greenfield: l.is_greenfield,
        // The REP amount for each component — never a client rate (#3).
        internet_rate: (l.internet_rate ?? new Prisma.Decimal(0)).toFixed(2),
        tv_rate: (l.tv_rate ?? new Prisma.Decimal(0)).toFixed(2),
        hp_rate: (l.hp_rate ?? new Prisma.Decimal(0)).toFixed(2),
        greenfield: (l.greenfield ?? new Prisma.Decimal(0)).toFixed(2),
        spiff: (l.spiff ?? new Prisma.Decimal(0)).toFixed(2),
        other_total: (l.other_total ?? new Prisma.Decimal(0)).toFixed(2),
        total_100: l.total_100.toFixed(2),
      })),
      total_100: sum((l) => l.total_100),
    };
  }

  /**
   * OPERATOR BACKFILL — rebuild `payroll_report_lines` for a run that was finalized BEFORE that table
   * existed (packet 02, migration 20260704000000). Without it, such a run's pay statements and payroll
   * workbook are empty although the run was paid.
   *
   * Built ONLY from the frozen snapshots — `sale_items.rate_applied` + `incentive_amount`, the exact two
   * values finalize hands `writePayrollLines` from the engine result. The engine is NOT re-run; no snapshot
   * is written (#2); no client rate is read (#3).
   *
   * Safe by construction:
   *   - only `finalized`/`exported` runs; a run that already has ANY line is skipped (idempotent, and a
   *     finalize-written run is never touched);
   *   - RECONCILED before writing: per rep, Σ rate_applied must equal the frozen `pay_run_lines` commission.
   *     Any mismatch throws and the run's transaction writes nothing;
   *   - one `$transaction` per run (#8), one audit row per run.
   *
   * `dryRun` performs every read and every check, and writes nothing.
   */
  async backfillPayrollLines(
    runId: string,
    opts: { dryRun: boolean; actorId: string },
  ): Promise<PayrollBackfillResult> {
    const run = await this.prisma.payRun.findUnique({ where: { id: runId }, include: RUN_INCLUDE });
    if (!run) {
      throw new NotFoundException('Pay run not found');
    }
    if (!isFinalizedStatus(run.status)) {
      throw new ConflictException('only a finalized pay run has payroll lines to backfill');
    }
    const window = windowOfRun(run);
    const runName = runDisplayLabel(window, run.label);
    const base = { pay_run_id: run.id, period_number: window.periodNumber, display_label: runName };

    const existing = await this.prisma.payrollReportLine.count({ where: { pay_run_id: run.id } });
    if (existing > 0) {
      return { ...base, outcome: 'skipped_has_lines', reps: [] };
    }

    const [runLines, sales] = await Promise.all([
      this.prisma.payRunLine.findMany({
        where: { pay_run_id: run.id },
        include: { rep: { select: { rep_code: true } } },
      }),
      this.prisma.sale.findMany({ where: { pay_run_id: run.id }, include: PAYROLL_SALE_INCLUDE }),
    ]);

    // Per rep: the snapshot items in the shape `writePayrollLines` takes from the engine result.
    const plans = runLines.map((line) => {
      const repSales = sales.filter((s) => s.rep_id === line.rep_id);
      const items = repSales.flatMap((s) =>
        s.sale_items
          .filter((i) => i.commission_paid !== null) // not frozen ⇒ was not paid in this run
          .map((i) => ({
            id: i.id,
            productType: i.product_type,
            rateApplied: dec(i.rate_applied ?? 0),
            incentiveAmount: dec(i.incentive_amount ?? 0),
          })),
      );
      const total = items.reduce((acc, i) => acc.plus(i.rateApplied), new Decimal(0));
      if (!total.equals(dec(line.commission))) {
        throw new ConflictException(
          `payroll backfill refused for run ${runName}, rep ${line.rep.rep_code}: ` +
            `snapshots give commission ${money(total)}, but the frozen pay-run line has ${money(dec(line.commission))}`,
        );
      }
      return {
        repSales,
        items,
        summary: { rep_code: line.rep.rep_code, sales: repSales.length, commission: money(total) },
      };
    });

    // A paid sale whose rep has no pay-run line would be silently dropped — refuse instead.
    const covered = new Set(runLines.map((l) => l.rep_id));
    const orphan = sales.find((s) => !covered.has(s.rep_id));
    if (orphan) {
      throw new ConflictException(
        `payroll backfill refused for run ${runName}: sale ${orphan.id} has no pay-run line for its rep`,
      );
    }

    const reps = plans.map((p) => p.summary);
    if (opts.dryRun) {
      return { ...base, outcome: 'would_write', reps };
    }

    // Same 120 s budget as finalize: one INSERT per sale, and Prisma's 5 s default expired mid-run on
    // production (38 sales over the pooler) — the tx rolled back cleanly, but wrote nothing.
    await this.prisma.$transaction(
      async (tx) => {
        for (const plan of plans) {
          await this.writePayrollLines(tx, run.id, plan.repSales, { items: plan.items });
        }
      },
      { timeout: 120_000 },
    );
    await this.audit.log({
      actorId: opts.actorId,
      entityType: 'pay_runs',
      entityId: run.id,
      action: 'backfill_payroll_lines',
      after: { period_number: window.periodNumber, display_label: runName, reps },
    });
    return { ...base, outcome: 'written', reps };
  }

  /** Every finalized/exported run, oldest first — the operator script's work list. */
  async finalizedRunIds(): Promise<string[]> {
    const runs = await this.prisma.payRun.findMany({
      where: { status: { in: ['finalized', 'exported'] } },
      select: { id: true },
      orderBy: { created_at: 'asc' },
    });
    return runs.map((r) => r.id);
  }

  /** The sales in this run that belong to ONE rep — the filter that scopes a statement. */
  private async saleIdsForRep(runId: string, repId: string): Promise<string[]> {
    const sales = await this.prisma.sale.findMany({
      where: { pay_run_id: runId, rep_id: repId },
      select: { id: true },
    });
    return sales.map((s) => s.id);
  }

  /** ADMIN: any rep's statement for a run. Gated by payrun:view at the controller. */
  async repPayStatement(runId: string, repId: string) {
    return this.buildRepStatement(runId, repId);
  }

  /**
   * SELF-SERVICE: the caller's OWN statement. Takes NO repId — the rep is resolved from the authenticated
   * user, so "someone else's statement" cannot be expressed by this endpoint at all. That is the whole
   * protection, and it is stronger than validating an id would be.
   *
   * A user with no linked rep is 403, not an empty 200: an empty list would imply "you have no statements"
   * when the truth is "you are not a rep".
   */
  async myPayStatement(runId: string, user: AuthUser) {
    if (!user.repId) {
      throw new ForbiddenException('Your account is not linked to a rep');
    }
    return this.buildRepStatement(runId, user.repId);
  }

  /** SELF-SERVICE: the finalized runs the caller has a statement for, newest first. */
  async myPayStatements(user: AuthUser) {
    if (!user.repId) {
      throw new ForbiddenException('Your account is not linked to a rep');
    }
    const sales = await this.prisma.sale.findMany({
      where: { rep_id: user.repId, pay_run_id: { not: null } },
      select: { pay_run_id: true },
      distinct: ['pay_run_id'],
    });
    const runIds = sales.map((s) => s.pay_run_id).filter((id): id is string => id !== null);
    const runs = await this.prisma.payRun.findMany({
      where: { id: { in: runIds } },
      include: RUN_INCLUDE,
      orderBy: { run_date: 'desc' },
    });
    // Both kinds: a legacy period run and a date-range commission report (2026-11-16).
    return runs.map((r) => {
      const window = windowOfRun(r);
      return {
        pay_run_id: r.id,
        period_number: window.periodNumber,
        kind: window.kind,
        display_label: runDisplayLabel(window, r.label),
        period_start: iso(window.from),
        period_end: iso(window.to),
        run_status: r.status,
      };
    });
  }

  async exportRun(runId: string, dto: ExportPayRunDto, user: AuthUser) {
    const run = await this.prisma.payRun.findUnique({ where: { id: runId } });
    if (!run) {
      throw new NotFoundException('Pay run not found');
    }
    if (run.status !== 'finalized' && run.status !== 'exported') {
      throw new ConflictException('only a finalized pay run can be exported');
    }
    // Scope the exported rows to the caller's reps — a manager exports only their roster, a rep only their
    // own; admin/SA (null) export all. Without this an export would leak every rep's pay. — CLAUDE §5 (PII)
    const repIds = await this.scopeRepIds(user);
    // Optional one-rep export. The ADP file pays WHOLE reps (net includes expenses and bonus), so it filters
    // by rep only; a one-client file is a report generated for that client.
    if (dto.rep_id && repIds && !repIds.includes(dto.rep_id)) {
      throw new ForbiddenException('That rep is outside your scope');
    }
    const repWhere = dto.rep_id ? { rep_id: dto.rep_id } : repIds ? { rep_id: { in: repIds } } : {};
    const lines = await this.prisma.payRunLine.findMany({
      where: { pay_run_id: runId, ...repWhere },
      include: { rep: { select: { rep_code: true, full_name: true } } },
      orderBy: { rep: { rep_code: 'asc' } },
    });
    const format = dto.format ?? 'csv';
    // Always 2 dp ("2019.50", never "2019.5"): Decimal#toString drops trailing zeros, and a payroll import
    // expects fixed cents. Values are stored at 2 dp, so toFixed(2) changes the TEXT only, never the amount.
    const cents = (v: { toFixed(dp: number): string }) => v.toFixed(2);
    // The commission column is the full amount paid (no tiers, no split since 2026-11-13).
    const rows = lines.map((l) => ({
      rep_code: l.rep.rep_code,
      rep_name: l.rep.full_name,
      commission: cents(l.commission),
      expense_total: cents(l.expense_total),
      incentive_total: cents(l.incentive_total),
      bonus_amount: cents(l.bonus_amount),
      clawback_total: cents(l.clawback_total),
      net_payout: cents(l.net_payout),
    }));
    const content = format === 'csv' ? this.toCsv(rows) : JSON.stringify(rows);

    if (run.status !== 'exported') {
      await this.prisma.payRun.update({ where: { id: runId }, data: { status: 'exported' } });
    }
    // No pay-run export table in the data model — the audit row IS the stored export record. (§12)
    await this.audit.log({
      actorId: user.id,
      entityType: 'pay_runs',
      entityId: runId,
      action: 'export',
      after: { format, line_count: rows.length, rep_id: dto.rep_id ?? null },
    });
    return { pay_run_id: runId, format, line_count: rows.length, content };
  }

  // ── Reads ─────────────────────────────────────────────────────────────────────────────────────

  /**
   * The commission-report history, paginated (arch §5.1): legacy period runs and date-range reports alike,
   * newest first. Filters: status, kind, client, rep.
   */
  async listRuns(query: ListPayRunsQuery = {}) {
    const { skip, take, page, limit } = toSkipTake({ page: query.page, limit: query.limit });
    const where: Prisma.PayRunWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.kind === 'period' ? { pay_period_id: { not: null } } : {}),
      ...(query.kind === 'range' ? { pay_period_id: null } : {}),
      ...(query.client_id ? { client_id: query.client_id } : {}),
      ...(query.rep_id ? { rep_id: query.rep_id } : {}),
      ...(query.search ? { label: { contains: query.search, mode: 'insensitive' as const } } : {}),
    };
    const orderBy = resolveOrderBy(query.sort, RUN_SORT, { created_at: 'desc' });
    const [rows, total] = await Promise.all([
      this.prisma.payRun.findMany({ where, include: RUN_INCLUDE, orderBy, skip, take }),
      this.prisma.payRun.count({ where }),
    ]);
    return buildPage(await this.toSummaries(rows), total, page, limit);
  }

  async getRun(runId: string, user: AuthUser) {
    const run = await this.prisma.payRun.findUnique({
      where: { id: runId },
      include: RUN_INCLUDE,
    });
    if (!run) {
      throw new NotFoundException('Pay run not found');
    }
    const [summary] = await this.toSummaries([run]);
    return {
      ...summary,
      lines: await this.getLines(runId, user),
      sales_with_import_warnings: run.status === 'draft' ? await this.salesWithImportWarnings(windowOfRun(run), user) : 0,
      sales_without_rep: run.status === 'draft' ? await this.salesWithoutRep(windowOfRun(run), user) : 0,
      sales_awaiting_validation: run.status === 'draft' ? await this.salesAwaitingValidation(windowOfRun(run), user) : 0,
    };
  }

  /**
   * How many sales in a DRAFT report's window are still waiting for validation (2026-12-25: every sale goes
   * to the manager). The report pays only validated sales, so these would be left out and the rep paid
   * short (CLAUDE §1); the report says so before Mark as paid. Same window and scope as the report.
   */
  private async salesAwaitingValidation(window: RunWindow, user: AuthUser): Promise<number> {
    const repIds = await this.scopeRepIds(user);
    if (window.repId && repIds && !repIds.includes(window.repId)) return 0;
    const repWhere = window.repId ? { rep_id: window.repId } : repIds ? { rep_id: { in: repIds } } : {};
    return this.prisma.sale.count({
      where: {
        status: 'entered',
        sale_date: { gte: window.from, lte: window.to },
        ...(window.clientId ? { client_id: window.clientId } : {}),
        ...repWhere,
        rep: NOT_UNASSIGNED_REP,
      },
    });
  }

  /**
   * How many sales a DRAFT report would pay that an import left data empty on and nobody has checked yet
   * (2026-11-30). A dropped add-on means the rep would be paid short (CLAUDE §1), so the report warns before
   * Mark as paid. Same window, scope and status as the report itself.
   */
  private async salesWithImportWarnings(window: RunWindow, user: AuthUser): Promise<number> {
    const repIds = await this.scopeRepIds(user);
    if (window.repId && repIds && !repIds.includes(window.repId)) return 0;
    const repWhere = window.repId ? { rep_id: window.repId } : repIds ? { rep_id: { in: repIds } } : {};
    return this.prisma.sale.count({
      where: {
        status: 'validated',
        sale_date: { gte: window.from, lte: window.to },
        ...(window.clientId ? { client_id: window.clientId } : {}),
        ...repWhere,
        NOT: { import_warnings: { isEmpty: true } },
        rep: NOT_UNASSIGNED_REP, // counted separately, as sales_without_rep
      },
    });
  }

  /**
   * How many validated sales in a DRAFT report's window sit on the system Unassigned rep (2026-11-30): the
   * import put them there because the file's rep was missing or unknown. Nobody is paid for them, so the
   * report leaves them out and says how many, until someone assigns the right rep. Scope-free on purpose:
   * the Unassigned rep is in nobody's roster, and the count carries no money.
   */
  private async salesWithoutRep(window: RunWindow, user: AuthUser): Promise<number> {
    if (window.repId) return 0;
    const repIds = await this.scopeRepIds(user);
    if (repIds) return 0; // a manager's report covers their roster only
    return this.prisma.sale.count({
      where: {
        status: 'validated',
        sale_date: { gte: window.from, lte: window.to },
        ...(window.clientId ? { client_id: window.clientId } : {}),
        rep: { rep_code: UNASSIGNED_REP_CODE },
      },
    });
  }

  /**
   * ONE REP's sales in a report — the per-sale drill-down. A PAID run shows the FROZEN snapshots (#2); a
   * DRAFT shows the rate in force on each sale date, from the same engine call the draft used (never stored,
   * never recomputed in the UI). Rep stream only: no client billing rate is read (#3). Scoped (§5).
   */
  async runSales(runId: string, repId: string, user: AuthUser) {
    const repIds = await this.scopeRepIds(user);
    if (repIds && !repIds.includes(repId)) {
      throw new ForbiddenException('That rep is outside your scope');
    }
    const run = await this.prisma.payRun.findUnique({ where: { id: runId }, include: RUN_INCLUDE });
    if (!run) {
      throw new NotFoundException('Pay run not found');
    }
    const window = windowOfRun(run);
    const paid = run.status !== 'draft';

    type Item = { id: string; product_type: string; product_name: string | null; rate: Decimal; incentive: Decimal };
    type SaleRow = Prisma.SaleGetPayload<{ include: typeof PAYROLL_SALE_INCLUDE }>;
    let rows: { sale: SaleRow; items: Item[] }[] = [];
    if (paid) {
      const sales = await this.prisma.sale.findMany({
        where: { pay_run_id: runId, rep_id: repId },
        include: PAYROLL_SALE_INCLUDE,
        orderBy: [{ sale_date: 'asc' }, { sale_code: 'asc' }],
      });
      rows = sales.map((sale) => ({
        sale,
        items: sale.sale_items
          .filter((i) => i.commission_paid !== null) // frozen ⇒ paid in this run
          .map((i) => ({
            id: i.id,
            product_type: i.product_type,
            product_name: i.product?.name ?? null,
            rate: dec(i.rate_applied ?? 0),
            incentive: dec(i.incentive_amount ?? 0),
          })),
      }));
    } else if (!window.repId || window.repId === repId) {
      const config = await this.config.getEngineConfig(iso(window.to));
      const { result, sales } = await this.gatherAndRun(this.prisma, repId, window, config);
      const byId = new Map(result.items.map((i) => [i.id, i]));
      rows = [...sales]
        .sort((a, b) => a.sale_date.getTime() - b.sale_date.getTime() || a.sale_code.localeCompare(b.sale_code))
        .map((sale) => ({
          sale,
          items: sale.sale_items.flatMap((i) => {
            const c = byId.get(i.id);
            return c
              ? [{ id: i.id, product_type: i.product_type, product_name: i.product?.name ?? null, rate: c.rateApplied, incentive: c.incentiveAmount }]
              : [];
          }),
        }));
    }

    let grand = new Decimal(0);
    const out = rows.map(({ sale, items }) => {
      const total = items.reduce((acc, i) => acc.plus(i.rate).plus(i.incentive), new Decimal(0));
      grand = grand.plus(total);
      return {
        sale_id: sale.id,
        sale_code: sale.sale_code,
        sale_date: iso(sale.sale_date),
        customer_name: sale.customer_name,
        client_code: sale.client?.client_code ?? '',
        client_name: sale.client?.name ?? '',
        status: sale.status,
        items: items.map((i) => ({
          id: i.id,
          product_type: i.product_type,
          product_name: i.product_name,
          rate_applied: money(i.rate),
          incentive_amount: money(i.incentive),
          commission_paid: money(i.rate.plus(i.incentive)),
        })),
        total: money(total),
      };
    });
    return {
      pay_run_id: runId,
      rep_id: repId,
      basis: paid ? ('paid' as const) : ('estimated' as const),
      sales: out,
      total: money(grand),
    };
  }

  /** Header shape for the list/detail: the window, its label and the scoped client/rep names. */
  private async toSummaries(runs: RunRow[]) {
    const clientIds = [...new Set(runs.map((r) => r.client_id).filter((id): id is string => !!id))];
    const repIds = [...new Set(runs.map((r) => r.rep_id).filter((id): id is string => !!id))];
    const [clients, reps] = await Promise.all([
      clientIds.length
        ? this.prisma.client.findMany({ where: { id: { in: clientIds } }, select: { id: true, client_code: true, name: true } })
        : Promise.resolve([] as { id: string; client_code: string; name: string }[]),
      repIds.length
        ? this.prisma.rep.findMany({ where: { id: { in: repIds } }, select: { id: true, rep_code: true, full_name: true } })
        : Promise.resolve([] as { id: string; rep_code: string; full_name: string }[]),
    ]);
    const clientById = new Map(clients.map((c) => [c.id, c]));
    const repById = new Map(reps.map((r) => [r.id, r]));
    return runs.map((run) => {
      const window = windowOfRun(run);
      return {
        ...run,
        kind: window.kind,
        display_label: runDisplayLabel(window, run.label),
        window_start: iso(window.from),
        window_end: iso(window.to),
        client: run.client_id ? clientById.get(run.client_id) ?? null : null,
        scope_rep: run.rep_id ? repById.get(run.rep_id) ?? null : null,
      };
    });
  }

  async getLines(runId: string, user: AuthUser) {
    const repIds = await this.scopeRepIds(user);
    const lines = await this.prisma.payRunLine.findMany({
      where: { pay_run_id: runId, ...(repIds ? { rep_id: { in: repIds } } : {}) },
      include: { rep: { select: { id: true, rep_code: true, full_name: true } } },
      orderBy: { rep: { rep_code: 'asc' } },
    });
    // Each rep's photo (HR headshot) on the line's rep. 2026-11-12
    const photos = this.avatars ? await this.avatars.resolveReps(lines.map((l) => l.rep_id)) : new Map<string, string | null>();
    return lines.map((l) => ({ ...l, rep: { ...l.rep, photo_url: photos.get(l.rep_id) ?? null } }));
  }

  // ── internals ─────────────────────────────────────────────────────────────────────────────────

  /** Gather a rep's validated sales in the period and run the engine. Pure engine call (no DB writes). */
  private async gatherAndRun(
    tx: DbClient,
    repId: string,
    window: RunWindow,
    config: Awaited<ReturnType<CommissionConfigProvider['getEngineConfig']>>,
  ) {
    const sales = await tx.sale.findMany({
      where: {
        rep_id: repId,
        // ONLY still-validated sales: a sale already paid (or claimed by another run) is never taken again.
        status: 'validated',
        sale_date: { gte: window.from, lte: window.to }, // sale_date governs (#7)
        ...(window.clientId ? { client_id: window.clientId } : {}),
      },
      include: PAYROLL_SALE_INCLUDE,
    });
    const activations: ActivationInput[] = [];
    for (const sale of sales) {
      for (const item of sale.sale_items) {
        activations.push(
          toActivationInput({
            id: item.id,
            product_type: item.product_type,
            counts_toward_tally: item.counts_toward_tally,
            client_id: sale.client_id,
            sale_date: iso(sale.sale_date),
            // For the per-product RATE lookup only — the tally is untouched (#5).
            product_id: item.product_id,
          }),
        );
      }
    }
    return { result: this.engine.computePeriod({ activations, config }), sales };
  }

  /**
   * Freeze this rep's PAYROLL REPORT lines — Redwave's own workbook shape, one row per SALE.
   *
   * Written at finalize, in the same transaction, because that is the moment the snapshots freeze (#2/#8).
   * Every amount comes from the engine result already computed above — the same values being written onto
   * `sale_items` — so the report can never disagree with what was paid, and nothing is recomputed at
   * render time.
   *
   * #3: rep-pay stream only. No client billing rate is read here or anywhere downstream of it.
   * #9: greenfield gets its OWN column; it is paid its own rate, so folding it into internet would
   *     misreport both.
   */
  private async writePayrollLines(
    tx: Prisma.TransactionClient,
    runId: string,
    sales: SalesForPayroll,
    result: { items: { id: string; productType: string; rateApplied: Decimal; incentiveAmount: Decimal }[] },
  ): Promise<void> {
    const byItemId = new Map(result.items.map((i) => [i.id, i]));

    const inputs: PayrollSaleInput[] = sales.map((sale) => {
      const components = {
        internet: new Decimal(0),
        tv: new Decimal(0),
        home_phone: new Decimal(0),
        greenfield: new Decimal(0),
        spiff: new Decimal(0),
        other: new Decimal(0),
      };
      let productName: string | null = null;
      let hasInternet = false;
      let hasTv = false;
      let hasHomePhone = false;

      for (const item of sale.sale_items) {
        const computed = byItemId.get(item.id);
        if (!computed) continue; // not part of this run's engine result
        // Classify EXACTLY as the engine did (mapToEngineProductType), so the column a line lands in and
        // the rate it was paid can never come from two different opinions of what the item is.
        const kind = mapToEngineProductType(item.product_type, item.counts_toward_tally);
        const amount = computed.rateApplied;
        if (kind === 'internet') {
          components.internet = components.internet.plus(amount);
          hasInternet = true;
          productName ??= item.product?.name ?? null;
        } else if (kind === 'greenfield_internet') {
          components.greenfield = components.greenfield.plus(amount);
          productName ??= item.product?.name ?? null;
        } else if (kind === 'tv') {
          components.tv = components.tv.plus(amount);
          hasTv = true;
        } else if (kind === 'home_phone') {
          components.home_phone = components.home_phone.plus(amount);
          hasHomePhone = true;
        } else {
          components.other = components.other.plus(amount);
        }
        components.spiff = components.spiff.plus(computed.incentiveAmount);
      }

      const address = [sale.street, sale.city, sale.province_state, sale.postal_code]
        .filter((part): part is string => !!part && part.trim().length > 0)
        .join(', ');

      return {
        sale_id: sale.id,
        sale_date: iso(sale.sale_date),
        rep_external_code: sale.rep?.external_code ?? null,
        rep_code: sale.rep?.rep_code ?? '',
        rep_name: sale.rep?.full_name ?? '',
        customer_name: sale.customer_name,
        address: address.length > 0 ? address : null,
        channel: sale.client?.client_code ?? '',
        product_name: productName,
        has_internet: hasInternet,
        has_tv: hasTv,
        has_home_phone: hasHomePhone,
        is_greenfield: sale.is_greenfield,
        components,
      };
    });

    const report = buildPayrollReport(inputs);
    for (const line of report.lines) {
      await tx.payrollReportLine.create({
        data: {
          pay_run_id: runId,
          sale_id: line.sale_id,
          sort_order: line.sort_order,
          sale_date: new Date(`${line.sale_date}T00:00:00.000Z`),
          rep_external_code: line.rep_external_code,
          rep_code: line.rep_code,
          rep_name: line.rep_name,
          customer_name: line.customer_name,
          address: line.address,
          channel: line.channel,
          product_name: line.product_name,
          has_internet: line.has_internet,
          has_tv: line.has_tv,
          has_home_phone: line.has_home_phone,
          is_greenfield: line.is_greenfield,
          internet_rate: money(line.internet_rate),
          tv_rate: money(line.tv_rate),
          hp_rate: money(line.hp_rate),
          greenfield: money(line.greenfield),
          spiff: money(line.spiff),
          other_total: money(line.other_total),
          total_100: money(line.total_100),
        },
      });
    }
  }

  private lineData(
    runId: string,
    repId: string,
    amounts: ReturnType<typeof buildLineAmounts>,
    note: string | null,
  ): Prisma.PayRunLineUncheckedCreateInput {
    return {
      pay_run_id: runId,
      rep_id: repId,
      commission: money(amounts.commission),
      expense_total: money(amounts.expense_total),
      incentive_total: money(amounts.incentive_total),
      bonus_amount: money(amounts.bonus_amount),
      bonus_note: note,
      clawback_total: money(amounts.clawback_total),
      net_payout: money(amounts.net_payout),
    };
  }

  private async repsWithValidatedSales(
    window: RunWindow,
    repIds: string[] | null,
  ): Promise<string[]> {
    // A one-rep report outside the caller's scope covers nobody (scope in the query, §5).
    if (window.repId && repIds && !repIds.includes(window.repId)) {
      return [];
    }
    const repWhere = window.repId ? { rep_id: window.repId } : repIds ? { rep_id: { in: repIds } } : {};
    const rows = await this.prisma.sale.findMany({
      where: {
        status: 'validated',
        sale_date: { gte: window.from, lte: window.to },
        ...(window.clientId ? { client_id: window.clientId } : {}),
        ...repWhere,
        // The system Unassigned rep is never paid (2026-11-30): its sales wait until a real rep is assigned.
        rep: NOT_UNASSIGNED_REP,
      },
      select: { rep_id: true },
      distinct: ['rep_id'],
    });
    return rows.map((r) => r.rep_id);
  }

  /**
   * The approved expenses this run reimburses a rep.
   *
   *   - LEGACY period run: the period seam, unchanged (items carry their own pay_period_id, EXP-009).
   *   - Range report for ONE CLIENT: none. It is a client commission report; the rep's expenses belong to
   *     the all-clients report, so they are never split or paid twice across client reports.
   *   - Range report for all clients: items whose OWN expense_date is in range, MINUS the days an earlier
   *     finalized all-clients run (range or legacy period) that paid this rep already covered. Expense items
   *     carry no "paid in run" marker, so this coverage rule is what keeps overlapping reports from
   *     reimbursing the same expense twice. Read on the caller's client, so finalize reads it in its tx.
   */
  private async expenseFor(db: DbClient, repId: string, window: RunWindow, runId: string): Promise<Decimal> {
    if (window.kind === 'period') {
      return this.expenseSeam.getApprovedExpenseTotal(repId, window.payPeriodId!);
    }
    if (window.clientId || !this.expenseSeam.getApprovedExpenseTotalForRange) {
      return new Decimal(0);
    }
    const prior = await db.payRun.findMany({
      where: {
        id: { not: runId },
        status: { in: ['finalized', 'exported'] },
        client_id: null,
        pay_run_lines: { some: { rep_id: repId } },
      },
      include: RUN_INCLUDE,
    });
    const covered: DateSpan[] = prior.map((r) => windowOfRun(r)).map((w) => ({ from: w.from, to: w.to }));
    let total = new Decimal(0);
    for (const span of uncoveredSpans({ from: window.from, to: window.to }, covered)) {
      total = total.plus(await this.expenseSeam.getApprovedExpenseTotalForRange(repId, span.from, span.to));
    }
    return total;
  }

  private async bonusesByRep(runId: string): Promise<Map<string, RepBonus>> {
    const lines = await this.prisma.payRunLine.findMany({
      where: { pay_run_id: runId },
      select: { rep_id: true, bonus_amount: true, bonus_note: true },
    });
    return new Map(
      lines.map((l) => [l.rep_id, { amount: dec(l.bonus_amount), note: l.bonus_note }]),
    );
  }

  private async scopeRepIds(user: AuthUser): Promise<string[] | null> {
    const scope = await this.scope.getRepScope(user);
    return scope.level === 'all' ? null : scope.repIds;
  }

  private toCsv(rows: Array<Record<string, string>>): string {
    if (rows.length === 0) {
      return '';
    }
    // RFC 4180 quoting: a value with a comma, quote or newline (e.g. a rep named "Lee, Jordan") is wrapped
    // in quotes with inner quotes doubled — otherwise it would shift every later column in the ADP file.
    const field = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const headers = Object.keys(rows[0]);
    const lines = [headers.map(field).join(',')];
    for (const row of rows) {
      lines.push(headers.map((h) => field(row[h])).join(','));
    }
    return lines.join('\n');
  }
}
