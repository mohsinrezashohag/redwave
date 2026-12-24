/**
 * SalesSettingsService — the singleton org-level sales policy (2026-12-25).
 *
 * `require_manager_validation` decides whether a sale entered by hand waits (`entered`) for the rep's
 * manager or an Admin to validate it, or is validated on entry. It is read at runtime by
 * `SalesService.create` (never hard-coded, CLAUDE §3 #10). The import path is never held by it.
 * Owns: sales_settings.
 */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { UpdateSalesSettingsDto } from './dto/sales-settings.dto';

@Injectable()
export class SalesSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get() {
    const row = await this.prisma.salesSetting.findFirst();
    // No row yet reads as ON (the schema default).
    return { require_manager_validation: row?.require_manager_validation ?? true, updated_at: row?.updated_at ?? null };
  }

  async update(dto: UpdateSalesSettingsDto, actorId: string) {
    const row = (await this.prisma.salesSetting.findFirst()) ?? (await this.prisma.salesSetting.create({ data: {} }));
    const before = { require_manager_validation: row.require_manager_validation };
    await this.prisma.salesSetting.update({
      where: { id: row.id },
      data: { require_manager_validation: dto.require_manager_validation, updated_by: actorId },
    });
    const after = await this.get();
    await this.audit.log({
      actorId,
      entityType: 'sales_settings',
      entityId: row.id,
      action: 'update',
      before,
      after: { require_manager_validation: after.require_manager_validation },
    });
    return after;
  }
}
