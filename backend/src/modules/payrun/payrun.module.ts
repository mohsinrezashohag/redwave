import { Module } from '@nestjs/common';
import { EngineModule } from '../engine/engine.module';
import { CommissionModule } from '../commission/commission.module';
import { ClawbackModule } from '../clawback/clawback.module';
import { ExpensesModule } from '../expenses/expenses.module';
import {
  PayPeriodController,
  PayRunController,
  PayStatementsController,
} from './pay-run.controller';
import { PayPeriodService } from './pay-period.service';
import { PayRunService } from './pay-run.service';
import { PeriodConfigService } from './period-config.service';
import { PeriodExtensionService } from './period-extension.service';
import { PeriodConfigController } from './period-config.controller';
import { PayrollExcelRenderer } from './renderers/payroll-excel.renderer';
import { ExportLayoutService } from '../../common/export/export-layout.service';

@Module({
  // Composes the pure engine + the config provider (does not reimplement their logic).
  // ClawbackModule + ExpensesModule supply the real CLAWBACK_TOTAL_PROVIDER / EXPENSE_TOTAL_PROVIDER
  // (re-binding the seams Pay Run left open). Pay Run's own finalize logic is unchanged.
  imports: [EngineModule, CommissionModule, ClawbackModule, ExpensesModule],
  controllers: [
    PayPeriodController,
    PayRunController,
    PayStatementsController,
    PeriodConfigController,
    ],
  providers: [PayPeriodService, PayRunService, PayrollExcelRenderer, PeriodConfigService, PeriodExtensionService, ExportLayoutService],
  exports: [PayRunService],
})
export class PayRunModule {}
