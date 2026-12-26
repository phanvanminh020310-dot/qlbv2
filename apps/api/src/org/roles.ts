import type { FastifyInstance } from 'fastify';
import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';
import { RoleInput, type RoleItem } from '@qlbs/contracts';
import { DEFAULT_ROLES, PERMISSIONS, SUPER_ADMIN, grantProblem, isPermission, type Permission } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { grants, people, roles } from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';

/** Có đủ vai trò có sẵn; vai trò đã có thì giữ nguyên chỉnh sửa của bệnh viện. Vai trò tối cao luôn đủ quyền. */
export async function seedRoles(db: Pick<Db, 'insert'>) {
  await db.insert(roles).values(DEFAULT_ROLES.map((r, i) => ({ code: r.code, name: r.name, description: r.description, scope: r.scope, permissions: r.permissions, builtin: true, sortOrder: (i + 1) * 10 }))).onConflictDoNothing();
}
export function registerRoles(app: FastifyInstance, db: Db) {
  const labels = (codes: string[]) => codes.map((c) => PERMISSIONS[c as Permission]?.label ?? c).sort();
  const clean = (v: RoleInput) => {
    const list = [...new Set(v.permissions)], unknown = list.find((x) => !isPermission(x)); if (unknown) throw new AppError(400, 'Có quyền không nằm trong danh mục', { permissions: 'Có quyền không nằm trong danh mục' });
    const whole = v.scope === 'ALL' ? [] : list.filter((x) => PERMISSIONS[x as Permission].wholeOnly);
    if (whole.length) { const m = `"${PERMISSIONS[whole[0] as Permission].label}" chỉ dùng được với vai trò toàn viện`; throw new AppError(400, m, { permissions: m }); }
    return list.sort();
  };
  const load = async (tx: Tx, id: number) => { const [r] = await tx.select().from(roles).where(eq(roles.id, id)).for('update').limit(1); if (!r) throw new AppError(404, 'Không tìm thấy vai trò'); return r; };
  const holders = async (tx: Pick<Db, 'select'>, id: number) => (await tx.select({ n: count() }).from(grants).innerJoin(people, and(eq(people.id, grants.personId), isNull(people.deletedAt))).where(eq(grants.roleId, id)))[0]!.n;

  app.get('/api/roles', { preHandler: need('people.view', 'role.edit') }, async (): Promise<RoleItem[]> => {
    const rows = await db.select({ r: roles, n: sql<number>`(select count(*) from grants g join people p on p.id = g.person_id and p.deleted_at is null where g.role_id = roles.id and (g.expires_at is null or g.expires_at > now()))::int` }).from(roles).orderBy(asc(roles.sortOrder), asc(roles.name));
    return rows.map(({ r, n }) => ({ id: r.id, code: r.code, name: r.name, description: r.description, scope: r.scope, permissions: r.code === SUPER_ADMIN ? Object.keys(PERMISSIONS) : r.permissions, builtin: r.builtin, active: r.active, sortOrder: r.sortOrder, people: n, updatedAt: r.updatedAt.toISOString() }));
  });
  app.post('/api/roles', { preHandler: need('role.edit') }, async (req, reply) => {
    const { me } = sessionOf(req), v = parse(RoleInput, req.body), permissions = clean(v);
    const bad = grantProblem(me, { permissions, reach: 'ALL' }); if (bad) throw new AppError(403, bad);
    const id = await db.transaction(async (tx) => {
      const [r] = await tx.insert(roles).values({ code: `RIENG_${Date.now().toString(36).toUpperCase()}`, name: v.name, description: v.description, scope: v.scope, permissions, active: v.active, sortOrder: 500 }).returning({ id: roles.id });
      await record(tx, req, { area: 'org', action: 'CREATE', entity: 'role', entityId: r!.id, summary: `Thêm vai trò ${v.name}`, after: { name: v.name, scope: v.scope, permissions: labels(permissions) } });
      return r!.id;
    });
    return reply.status(201).send({ id, message: `Đã thêm vai trò ${v.name}` });
  });
  app.put('/api/roles/:id', { preHandler: need('role.edit') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), v = parse(RoleInput, req.body), permissions = clean(v);
    await db.transaction(async (tx) => {
      const r = await load(tx, id);
      if (r.code === SUPER_ADMIN) throw new AppError(400, 'Vai trò Quản trị tối cao luôn có toàn quyền và không sửa được');
      assertFresh(r, v.updatedAt);
      if (r.builtin && !v.active) throw new AppError(400, 'Không ngừng dùng được vai trò có sẵn');
      // Mở lại vai trò đang ngừng cũng là cấp toàn bộ quyền của nó. Bỏ quyền thì không cần xét.
      const giving = v.active && !r.active ? permissions : permissions.filter((x) => !r.permissions.includes(x));
      const bad = giving.length ? grantProblem(me, { permissions: giving, reach: 'ALL' }) : null; if (bad) throw new AppError(403, bad);
      if (!me.isSuperAdmin && giving.length && (await tx.select({ id: grants.id }).from(grants).where(and(eq(grants.roleId, id), eq(grants.personId, me.id)))).length) throw new AppError(403, 'Bạn đang giữ vai trò này nên không thể tự thêm quyền cho nó. Hãy nhờ người quản trị khác.');
      const view = (x: { name: string; description: string; scope: string; active: boolean; permissions: string[] }) => ({ name: x.name, description: x.description, scope: x.scope, active: x.active, permissions: labels(x.permissions) });
      const d = diff(view(r), view({ ...v, permissions })); if (!d.changed) return;
      await tx.update(roles).set({ name: v.name, description: v.description, scope: v.scope, active: v.active, permissions, updatedAt: new Date() }).where(eq(roles.id, id));
      await record(tx, req, { area: 'org', action: 'UPDATE', entity: 'role', entityId: id, summary: `Sửa vai trò ${v.name}`, before: d.before, after: d.after });
    });
    return { id, message: `Đã lưu vai trò ${v.name}` };
  });
  app.delete('/api/roles/:id', { preHandler: need('role.edit') }, async (req) => {
    const id = idOf(req);
    const name = await db.transaction(async (tx) => {
      const r = await load(tx, id); if (r.builtin) throw new AppError(400, 'Không xoá được vai trò có sẵn');
      const n = await holders(tx, id); if (n) throw new AppError(400, `Còn ${n} người đang có vai trò này. Hãy gỡ vai trò của họ trước.`);
      await tx.delete(grants).where(eq(grants.roleId, id)); await tx.delete(roles).where(eq(roles.id, id));
      await record(tx, req, { area: 'org', action: 'DELETE', entity: 'role', entityId: id, summary: `Xoá vai trò ${r.name}`, before: { name: r.name, scope: r.scope, permissions: labels(r.permissions) } });
      return r.name;
    });
    return { message: `Đã xoá vai trò ${name}` };
  });
}
