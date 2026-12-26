/**
 * RepEquipmentService — assets issued to a rep (iPad, ID card, car magnet…) with a deposit and a lifecycle
 * state. deposit_amount is exact Decimal (arrives as a decimal string, never a float, #1). State moves
 * assigned → returned / withheld. — SRS HRM-006
 *
 * 2026-12-27 (team request "view and options like documents"): an asset may carry ONE optional photo or PDF
 * (`file_path`, claimed from the unified upload pipeline, purpose `asset`), opened through a short-TTL signed
 * URL and never returned raw (responses carry `has_file`). HR may edit the details and replace the file.
 * Delete moves an asset to "Recently deleted" for 30 days (restorable, hrm:delete), then
 * `RepDocumentPurgeService` removes the object and the row, exactly like rep documents. Every live read
 * filters `deleted_at: null`.
 *
 * Owns: rep_equipment.
 */
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RepEquipment } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { StorageService } from '../../common/storage/storage.service';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { winnipegDateOnly } from '../../common/timezone';
import { FilesService } from '../files/files.service';
import { CreateRepEquipmentDto, UpdateRepEquipmentDto } from './dto/rep-equipment.dto';
import { isRestorable, purgeDueDate } from './rep-documents.logic';

const dateOnly = (value: string): Date => new Date(`${value}T00:00:00.000Z`);
const iso = (date: Date): string => date.toISOString().slice(0, 10);
const LIVE = { deleted_at: null } as const;

/** The response shape: the storage path and the bin columns never leave the server. */
export function toEquipmentView(e: RepEquipment) {
  return {
    id: e.id,
    rep_id: e.rep_id,
    equipment_type: e.equipment_type,
    identifier: e.identifier,
    deposit_amount: e.deposit_amount,
    assigned_date: e.assigned_date,
    returned_date: e.returned_date,
    status: e.status,
    has_file: !!e.file_path,
  };
}

@Injectable()
export class RepEquipmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly storage: StorageService,
  ) {}

  async list(repId: string) {
    await this.assertRepExists(repId);
    const rows = await this.prisma.repEquipment.findMany({
      where: { rep_id: repId, ...LIVE },
      orderBy: { assigned_date: 'desc' },
    });
    return rows.map(toEquipmentView);
  }

  async assign(repId: string, dto: CreateRepEquipmentDto, user: AuthUser) {
    await this.assertRepExists(repId);
    if (dto.file_path) await this.files.claim(dto.file_path, user, 'asset');
    const equipment = await this.prisma.repEquipment.create({
      data: {
        rep_id: repId,
        equipment_type: dto.equipment_type,
        identifier: dto.identifier,
        deposit_amount: dto.deposit_amount, // decimal STRING → Prisma Decimal (exact; never float)
        assigned_date: dateOnly(dto.assigned_date),
        status: 'assigned',
        returned_date: null,
        file_path: dto.file_path ?? null,
      },
    });
    await this.audit.log({
      actorId: user.id,
      entityType: 'rep_equipment',
      entityId: equipment.id,
      action: 'create',
      after: this.auditView(equipment),
    });
    return toEquipmentView(equipment);
  }

  async update(id: string, dto: UpdateRepEquipmentDto, user: AuthUser) {
    const before = await this.liveItem(id);

    const data: Prisma.RepEquipmentUncheckedUpdateInput = {};
    if (dto.status !== undefined) {
      data.status = dto.status;
    }
    if (dto.status === 'returned') {
      // Returning sets the returned date (provided, or default today).
      data.returned_date = dto.returned_date ? dateOnly(dto.returned_date) : winnipegDateOnly();
    } else if (dto.returned_date !== undefined) {
      data.returned_date = dto.returned_date ? dateOnly(dto.returned_date) : null;
    }
    if (dto.equipment_type !== undefined) data.equipment_type = dto.equipment_type;
    if (dto.identifier !== undefined) data.identifier = dto.identifier;
    if (dto.deposit_amount !== undefined) data.deposit_amount = dto.deposit_amount; // exact decimal string (#1)
    if (dto.assigned_date !== undefined) data.assigned_date = dateOnly(dto.assigned_date);
    const replacing = !!dto.file_path && dto.file_path !== before.file_path;
    if (replacing) {
      await this.files.claim(dto.file_path as string, user, 'asset');
      data.file_path = dto.file_path;
    }

    const updated = await this.prisma.repEquipment.update({ where: { id }, data });
    // The replaced object is no longer referenced by anything: free it (best effort, after the row is saved).
    if (replacing && before.file_path) await this.storage.remove([before.file_path]);
    await this.audit.log({
      actorId: user.id,
      entityType: 'rep_equipment',
      entityId: id,
      action: 'update',
      before: this.auditView(before),
      after: this.auditView(updated),
    });
    return toEquipmentView(updated);
  }

  /**
   * A short-TTL signed URL for the asset's photo / PDF. `repId` restricts it to one rep's assets (the rep's own
   * view passes theirs, so another rep's asset is a 404).
   */
  async fileUrl(id: string, repId?: string): Promise<{ url: string; filename: string }> {
    const item = await this.prisma.repEquipment.findFirst({
      where: { id, ...LIVE, ...(repId ? { rep_id: repId } : {}) },
      select: { equipment_type: true, identifier: true, file_path: true },
    });
    if (!item) throw new NotFoundException('Asset not found');
    if (!item.file_path) throw new NotFoundException('No file is attached to this asset');
    const url = await this.storage.signedUrl(item.file_path);
    if (!url) throw new NotFoundException('The file is not available right now');
    return { url, filename: `${item.equipment_type} ${item.identifier}` };
  }

  /** Move an asset to Recently deleted (restorable for 30 days). */
  async remove(id: string, actorId: string): Promise<{ success: true; purge_on: string }> {
    const item = await this.liveItem(id);
    const now = new Date();
    await this.prisma.repEquipment.update({ where: { id }, data: { deleted_at: now, deleted_by: actorId } });
    await this.audit.log({
      actorId,
      entityType: 'rep_equipment',
      entityId: id,
      action: 'delete',
      before: this.auditView(item),
    });
    return { success: true, purge_on: purgeDueDate(now).toISOString() };
  }

  /** Recently deleted assets of a rep, newest first, with who deleted each and when it goes for good. */
  async listDeleted(repId: string) {
    await this.assertRepExists(repId);
    const rows = await this.prisma.repEquipment.findMany({
      where: { rep_id: repId, deleted_at: { not: null } },
      orderBy: { deleted_at: 'desc' },
      include: { deleter: { select: { full_name: true } } },
    });
    return rows.map(({ deleter, ...row }) => ({
      ...toEquipmentView(row),
      deleted_by_name: deleter?.full_name ?? null,
      purge_on: purgeDueDate(row.deleted_at as Date).toISOString(),
    }));
  }

  /** Bring an asset back from Recently deleted, while the 30 days last. */
  async restore(id: string, actorId: string, now: Date = new Date()) {
    const item = await this.prisma.repEquipment.findFirst({ where: { id, deleted_at: { not: null } } });
    if (!item || !item.deleted_at) throw new NotFoundException('Asset not found in Recently deleted');
    if (!isRestorable(item.deleted_at, now)) {
      throw new ConflictException('This asset was deleted more than 30 days ago and can no longer be restored');
    }
    const restored = await this.prisma.repEquipment.update({
      where: { id },
      data: { deleted_at: null, deleted_by: null },
    });
    await this.audit.log({
      actorId,
      entityType: 'rep_equipment',
      entityId: id,
      action: 'restore',
      after: this.auditView(restored),
    });
    return toEquipmentView(restored);
  }

  /** JSON-primitive projection for the audit log (Decimal → string, dates → 'YYYY-MM-DD'; never the path). */
  private auditView(e: RepEquipment) {
    return {
      rep_id: e.rep_id,
      equipment_type: e.equipment_type,
      identifier: e.identifier,
      deposit_amount: e.deposit_amount.toString(),
      assigned_date: iso(e.assigned_date),
      returned_date: e.returned_date ? iso(e.returned_date) : null,
      status: e.status,
      has_file: !!e.file_path,
    };
  }

  private async liveItem(id: string): Promise<RepEquipment> {
    const item = await this.prisma.repEquipment.findFirst({ where: { id, ...LIVE } });
    if (!item) throw new NotFoundException('Asset not found');
    return item;
  }

  private async assertRepExists(repId: string): Promise<void> {
    const rep = await this.prisma.rep.findUnique({ where: { id: repId }, select: { id: true } });
    if (!rep) {
      throw new NotFoundException('Rep not found');
    }
  }
}
