import { ExportLayoutService } from '../../common/export/export-layout.service';
import { Module } from '@nestjs/common';
import { SaleEditRequestsController, SalesController } from './sales.controller';
import { SalesService } from './sales.service';
import { SalesSettingsController } from './sales-settings.controller';
import { SalesSettingsService } from './sales-settings.service';
import { CommissionModule } from '../commission/commission.module';
import { EngineModule } from '../engine/engine.module';

@Module({
  // Commission + Engine: the export shows each unpaid item's rep rate in force (read only). 2026-11-15
  imports: [CommissionModule, EngineModule],
  controllers: [SalesController, SaleEditRequestsController, SalesSettingsController],
  providers: [SalesService, SalesSettingsService, ExportLayoutService],
  // Exported so the Import module (later) can drive validation via the same logic.
  exports: [SalesService],
})
export class SalesModule {}
