import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { NoticeList } from '@qlbs/contracts';
import { SUPER_ADMIN, type Permission } from '@qlbs/rules';
import { sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { accounts, grants, notices, people, roles } from '../db/schema/index.ts';

export interface Notice { area: string; title: string; body?: string; link?: string; urgent?: boolean }
/** Ghi trong cùng giao dịch: việc không thành thì cũng không có thông báo. */
export async function notify(db: Pick<Db, 'insert'>, ids: (number | null | undefined)[], n: Notice, except?: number) {
  const to = [...new Set(ids)].filter((x): x is number => !!x && x !== except);
  if (to.length) await db.insert(notices).values(to.map((personId) => ({ personId, area: n.area, title: n.title.slice(0, 200), body: (n.body ?? '').slice(0, 1000), link: n.link ?? '', urgent: n.urgent ?? false })));
}
/** Những người đang giữ một quyền ở đơn vị đó. Bỏ trống đơn vị là chỉ tính người có quyền toàn viện. */
export async function holdersOf(db: Pick<Db, 'selectDistinct'>, p: Permission, unitId?: number | null): Promise<number[]> {
  const near = unitId ? or(eq(grants.scope, 'ALL'), and(eq(grants.scope, 'HOME'), eq(people.unitId, unitId)), and(eq(grants.scope, 'UNITS'), sql`${unitId} = any(${grants.unitIds})`)) : eq(grants.scope, 'ALL');
  const rows = await db.selectDistinct({ id: grants.personId }).from(grants).innerJoin(people, and(eq(people.id, grants.personId), eq(people.active, true), isNull(people.deletedAt))).innerJoin(accounts, and(eq(accounts.personId, people.id), eq(accounts.active, true))).leftJoin(roles, eq(roles.id, grants.roleId))
    .where(and(or(isNull(grants.expiresAt), sql`${grants.expiresAt} > now()`), near, or(eq(grants.permission, p), and(eq(roles.active, true), or(eq(roles.code, SUPER_ADMIN), sql`${p} = any(${roles.permissions})`)))));
  return rows.map((r) => r.id);
}

export function registerNotices(app: FastifyInstance, db: Db) {
  app.get('/api/notices', async (req): Promise<NoticeList> => {
    const mine = eq(notices.personId, sessionOf(req).me.id);
    const [items, [n]] = await Promise.all([db.select().from(notices).where(mine).orderBy(desc(notices.id)).limit(40), db.select({ n: count() }).from(notices).where(and(mine, isNull(notices.readAt)))]);
    return { unread: n!.n, items: items.map((r) => ({ id: r.id, area: r.area, title: r.title, body: r.body, link: r.link, urgent: r.urgent, at: r.createdAt.toISOString(), read: r.readAt !== null })) };
  });
  app.post('/api/notices/read', async (req) => {
    const ids = (req.body as { ids?: unknown } | null)?.ids, only = Array.isArray(ids) ? ids.filter((x): x is number => Number.isInteger(x)).slice(0, 200) : null;
    await db.update(notices).set({ readAt: new Date() }).where(and(eq(notices.personId, sessionOf(req).me.id), isNull(notices.readAt), only ? inArray(notices.id, only.length ? only : [0]) : undefined));
    return { message: 'Đã đánh dấu đã đọc' };
  });
}
