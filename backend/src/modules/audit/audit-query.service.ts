/**
 * AuditQueryService — READ-ONLY access to the append-only audit_log (Super Admin via audit:view).
 *
 * Filters by actor / entity_type / entity_id / action / date range; the same query with entity_type +
 * entity_id powers the per-record History tab. There are NO write/update/delete paths here — the trail is
 * append-only and stays so. — arch §security (audit)
 */
import { Injectable, Optional } from '@nestjs/common';
import { AvatarService } from '../../common/avatar/avatar.service';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { buildPage, resolveOrderBy, toSkipTake } from '../../common/pagination/paginate';
import { AuditQueryDto } from './dto/audit-query.dto';
import { collectAuditIds, isUuid, namesForRow } from './audit-names.logic';

const SORTABLE = ['created_at', 'action', 'entity_type'] as const;

@Injectable()
export class AuditQueryService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly avatars?: AvatarService,
  ) {}

  buildWhere(query: AuditQueryDto): Prisma.AuditLogWhereInput {
    const where: Prisma.AuditLogWhereInput = {};
    if (query.actor_id) where.user_id = query.actor_id;
    if (query.entity_type) where.entity_type = query.entity_type;
    if (query.entity_id) where.entity_id = query.entity_id;
    if (query.action) where.action = query.action;
    if (query.date_from || query.date_to) {
      where.created_at = {
        ...(query.date_from ? { gte: new Date(`${query.date_from}T00:00:00.000Z`) } : {}),
        ...(query.date_to ? { lte: new Date(`${query.date_to}T23:59:59.999Z`) } : {}),
      };
    }
    if (query.search) {
      where.OR = [
        { entity_type: { contains: query.search, mode: 'insensitive' } },
        { action: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    return where;
  }

  async list(query: AuditQueryDto) {
    const { skip, take, page, limit } = toSkipTake(query);
    const where = this.buildWhere(query);
    const orderBy = resolveOrderBy(query.sort, SORTABLE, { created_at: 'desc' });
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy,
        skip,
        take,
        include: { actor: { select: { id: true, full_name: true, email: true, avatar_url: true } } },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    // The actor's photo as a display URL (never the stored path). 2026-11-12
    const actors = rows.flatMap((r) => (r.actor ? [r.actor] : []));
    const urls = this.avatars ? await this.avatars.resolve(actors) : new Map<string, string | null>();
    const withPhotos = rows.map((r) => (r.actor ? { ...r, actor: { ...r.actor, avatar_url: urls.get(r.actor.id) ?? null } } : r));
    // Internal ids become names people know, so no screen ever shows an id. 2026-12-23
    const names = await this.resolveNames(collectAuditIds(rows));
    const withNames = withPhotos.map((r) => ({
      ...r,
      names: namesForRow(r, names),
      record_label: isUuid(r.entity_id) ? (names.get(r.entity_id.toLowerCase()) ?? null) : null,
    }));
    return buildPage(withNames, total, page, limit);
  }

  /** id → display name across the records an audit row can mention. Unknown ids are simply absent. */
  private async resolveNames(ids: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    if (ids.length === 0) return names;
    const where = { id: { in: ids } };
    const [reps, clients, products, users, sales, roles] = await Promise.all([
      this.prisma.rep.findMany({ where, select: { id: true, full_name: true, rep_code: true } }),
      this.prisma.client.findMany({ where, select: { id: true, name: true } }),
      this.prisma.product.findMany({ where, select: { id: true, name: true } }),
      this.prisma.user.findMany({ where, select: { id: true, full_name: true } }),
      this.prisma.sale.findMany({ where, select: { id: true, sale_code: true } }),
      this.prisma.role.findMany({ where, select: { id: true, name: true } }),
    ]);
    for (const r of reps) names.set(r.id, `${r.full_name} (${r.rep_code})`);
    for (const c of clients) names.set(c.id, c.name);
    for (const p of products) names.set(p.id, p.name);
    for (const u of users) if (!names.has(u.id)) names.set(u.id, u.full_name);
    for (const s of sales) names.set(s.id, `Sale ${s.sale_code}`);
    for (const r of roles) names.set(r.id, r.name);
    return names;
  }
}
