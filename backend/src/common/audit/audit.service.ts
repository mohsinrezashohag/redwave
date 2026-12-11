/**
 * AuditService — appends to audit_log (who changed what, when, before/after).
 *
 * Called explicitly from service methods on create/update/delete/approve of auth & config
 * entities, and from PermissionsGuard on authorization denials. Explicit service-level logging
 * (rather than a magic interceptor) is used because only the service knows the accurate
 * before-state of an update. — SRS AUTH-006, CLAUDE §5
 */
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { currentIp } from './request-context';

export interface AuditEntry {
  /** The acting user's id (audit_log.user_id). */
  actorId: string;
  /** Table/entity affected (audit_log.entity_type). */
  entityType: string;
  /** Row affected (audit_log.entity_id). */
  entityId: string;
  /** create / update / delete / approve / reject / access_denied / login / logout … */
  action: string;
  before?: unknown;
  after?: unknown;
}

const toJson = (value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull =>
  value === undefined || value === null ? Prisma.JsonNull : (value as Prisma.InputJsonValue);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * audit_log.entity_id is a UUID column. Some entities are keyed by text (a product type's key, a period
 * number), and passing that straight in made Postgres refuse the INSERT, failing the whole request with
 * "An unexpected error occurred" AFTER the real change was saved (billing all-clients export, margin denial,
 * product types, period calendars, 2026-11/12). A non-UUID entity id is therefore filed under the actor and
 * kept verbatim in the entry as `entity_key`, so nothing is lost and no caller can trip this again.
 */
export function auditRow(entry: AuditEntry): { entity_id: string; after: unknown } {
  if (UUID.test(entry.entityId)) return { entity_id: entry.entityId, after: entry.after };
  const after =
    entry.after && typeof entry.after === 'object' && !Array.isArray(entry.after)
      ? { ...(entry.after as Record<string, unknown>), entity_key: entry.entityId }
      : { entity_key: entry.entityId, ...(entry.after === undefined || entry.after === null ? {} : { value: entry.after }) };
  return { entity_id: entry.actorId, after };
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry): Promise<void> {
    const row = auditRow(entry);
    await this.prisma.auditLog.create({
      data: {
        user_id: entry.actorId,
        entity_type: entry.entityType,
        entity_id: row.entity_id,
        action: entry.action,
        before_json: toJson(entry.before),
        after_json: toJson(row.after),
        ip_address: currentIp() ?? null, // actor IP from the request context (null for jobs/seeds)
      },
    });
  }
}
