/**
 * PeriodExtensionService — keeps a year of future pay periods and billing weeks in place (2026-12-25).
 *
 * Runs daily at 02:30 America/Winnipeg (@nestjs/schedule) and once a minute after the server starts, so a
 * sleeping instance still catches up. It APPENDS only (pure `period-extension.logic.ts`): it never moves,
 * renumbers or deletes a period; moving periods stays the admin's guarded Regenerate on Period calendars.
 * Creates with skipDuplicates on the unique period_number, so two instances racing cannot double up.
 * A system job (audit_log needs a user), so it logs counts to the server log only.
 * Inputs: the calendar shape in force (`PeriodConfigService.shapeFor`) and the last stored period.
 * Owns no table; writes pay_periods / billing_periods rows with status open.
 */
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PeriodKind } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { todayInWinnipeg } from '../../common/timezone';
import { PeriodConfigService } from './period-config.service';
import { planExtension } from './period-extension.logic';

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const utc = (s: string): Date => new Date(`${s}T00:00:00.000Z`);

@Injectable()
export class PeriodExtensionService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PeriodExtensionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly periodConfigs: PeriodConfigService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    setTimeout(() => void this.runScheduled(), 60_000).unref();
  }

  /** The daily run. Never throws: a failed night is logged and retried the next night. */
  @Cron('30 2 * * *', { name: 'period-extension', timeZone: 'America/Winnipeg' })
  async runScheduled(): Promise<void> {
    for (const kind of ['pay', 'billing'] as const) {
      try {
        const added = await this.extend(kind);
        if (added > 0) this.logger.log(`Added ${added} future ${kind} periods`);
      } catch (err) {
        this.logger.error(`Extending ${kind} periods failed: ${(err as Error).message}`);
      }
    }
  }

  /** Append the missing future periods of one calendar. Returns how many were created. */
  async extend(kind: PeriodKind, today = todayInWinnipeg()): Promise<number> {
    const shape = await this.periodConfigs.shapeFor(kind, today);
    const lastRow =
      kind === 'pay'
        ? await this.prisma.payPeriod.findFirst({ orderBy: { period_number: 'desc' }, select: { period_number: true, end_date: true } })
        : await this.prisma.billingPeriod.findFirst({ orderBy: { period_number: 'desc' }, select: { period_number: true, end_date: true } });
    const last = lastRow ? { period_number: lastRow.period_number, end_date: iso(lastRow.end_date) } : null;

    const plan = planExtension(shape, last, today);
    if (plan.skipped) {
      this.logger.warn(`Not extending ${kind} periods: ${plan.skipped}`);
      return 0;
    }
    if (plan.periods.length === 0) return 0;

    if (kind === 'pay') {
      const res = await this.prisma.payPeriod.createMany({
        data: plan.periods.map((p) => ({
          period_number: p.period_number,
          start_date: utc(p.start_date),
          end_date: utc(p.end_date),
          payday: utc(p.payday ?? p.end_date),
          status: 'open' as const,
        })),
        skipDuplicates: true,
      });
      return res.count;
    }
    const res = await this.prisma.billingPeriod.createMany({
      data: plan.periods.map((p) => ({
        period_number: p.period_number,
        start_date: utc(p.start_date),
        end_date: utc(p.end_date),
        status: 'open' as const,
      })),
      skipDuplicates: true,
    });
    return res.count;
  }
}
