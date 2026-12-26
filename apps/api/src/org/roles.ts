import type { FastifyInstance } from 'fastify';
import { and, asc, count, eq, inArray, isNull, ne } from 'drizzle-orm';
import { RoleInput, type PermissionItem, type RoleItem } from '@qlbs/contracts';
import { SUPER_ADMIN, grantProblem } from '@qlbs/rules';
import { diff, writeAudit } from '../audit/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { assertFresh, idOf, pgCode, sameText } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';

const { roles, rolePermissions, permissions } = t;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export function registerRoles(app: FastifyInstance, db: Db) {
  const dup = (e: unknown): never => { if (pgCode(e) === '23505') throw new AppError(409, 'Mã vai trò đã có', { code: 'Mã vai trò đã có' }); throw e; };
  const codesOf = async (tx: Tx, ids: number[]) => {
    if (!ids.length) return [];
    const rows = await tx.select({ code: permissions.code }).from(permissions).where(inArray(permissions.id, ids));
    if (rows.length !== new Set(ids).size) throw new AppError(400, 'Có quyền không nằm trong danh mục');
    return rows.map((r) => r.code);
  };
  async function sameName(tx: Tx, code: string, except: number) {
    if ((await tx.select({ id: roles.id }).from(roles).where(and(sameText(roles.code, code), ne(roles.id, except))).limit(1)).length) throw new AppError(409, 'Mã vai trò đã có', { code: 'Mã vai trò đã có' });
  }

  app.get('/api/permissions', { preHandler: need('role.view', 'user.assign-role') }, async (): Promise<PermissionItem[]> =>
    db.select({ id: permissions.id, code: permissions.code, name: permissions.name, module: permissions.module, description: permissions.description }).from(permissions).orderBy(asc(permissions.module), asc(permissions.sortOrder), asc(permissions.code)));

  app.get('/api/roles', { preHandler: need('role.view', 'user.view') }, async (): Promise<RoleItem[]> => {
    const [list, links, people] = await Promise.all([
      db.select().from(roles).orderBy(asc(roles.priority), asc(roles.name)),
      db.select({ r: rolePermissions.roleId, p: rolePermissions.permissionId }).from(rolePermissions),
      db.select({ r: t.userRoles.roleId, n: count() }).from(t.userRoles).innerJoin(t.users, and(eq(t.users.id, t.userRoles.userId), eq(t.users.active, true), isNull(t.users.deletedAt))).groupBy(t.userRoles.roleId),
    ]);
    return list.map((r) => ({ id: r.id, code: r.code, name: r.name, description: r.description, dataScope: r.dataScope, isSystem: r.isSystem, active: r.active, priority: r.priority, updatedAt: r.updatedAt.toISOString(), permissionIds: links.filter((l) => l.r === r.id).map((l) => l.p), userCount: people.find((p) => p.r === r.id)?.n ?? 0 }));
  });

  app.post('/api/roles', { preHandler: need('role.create') }, async (req, reply) => {
    const { me } = sessionOf(req), v = parse(RoleInput, req.body);
    const id = await db.transaction(async (tx) => {
      await sameName(tx, v.code, 0);
      const bad = grantProblem(me, { permissions: await codesOf(tx, v.permissionIds), scope: v.dataScope }); if (bad) throw new AppError(403, bad);
      const [r] = await tx.insert(roles).values({ code: v.code, name: v.name, description: v.description, dataScope: v.dataScope, active: v.active }).returning({ id: roles.id });
      if (v.permissionIds.length) await tx.insert(rolePermissions).values([...new Set(v.permissionIds)].map((permissionId) => ({ roleId: r!.id, permissionId })));
      await writeAudit(tx, req, { action: 'CREATE', entity: 'role', entityId: r!.id, description: `Thêm vai trò ${v.name}`, after: { ...v } });
      return r!.id;
    }).catch(dup);
    return reply.status(201).send({ id, message: `Đã thêm vai trò ${v.name}` });
  });

  app.put('/api/roles/:id', { preHandler: need('role.update') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), v = parse(RoleInput, req.body);
    await db.transaction(async (tx) => {
      const [r] = await tx.select().from(roles).where(eq(roles.id, id)).for('update').limit(1);
      if (!r) throw new AppError(404, 'Không tìm thấy vai trò');
      if (r.code === SUPER_ADMIN) throw new AppError(400, 'Vai trò Quản trị tối cao luôn có toàn quyền và không sửa được');
      assertFresh(r, v.updatedAt);
      if (r.isSystem && v.code !== r.code) throw new AppError(400, 'Không đổi được mã của vai trò có sẵn', { code: 'Không đổi được mã của vai trò có sẵn' });
      if (r.isSystem && !v.active) throw new AppError(400, 'Không ngừng dùng được vai trò có sẵn');
      if (v.code !== r.code) await sameName(tx, v.code, id);
      const old = (await tx.select({ p: rolePermissions.permissionId }).from(rolePermissions).where(eq(rolePermissions.roleId, id))).map((x) => x.p);
      const now = [...new Set(v.permissionIds)], fresh = now.filter((p) => !old.includes(p)), gone = old.filter((p) => !now.includes(p));
      const newCodes = await codesOf(tx, fresh), goneCodes = await codesOf(tx, gone);
      // Mở lại vai trò đang ngừng cũng là cấp toàn bộ quyền của nó.
      const giving = v.active && !r.active ? await codesOf(tx, now) : newCodes;
      const bad = grantProblem(me, { permissions: giving, scope: v.dataScope !== r.dataScope || (v.active && !r.active) ? v.dataScope : undefined }); if (bad) throw new AppError(403, bad);
      const d = diff({ code: r.code, name: r.name, description: r.description, dataScope: r.dataScope, active: r.active }, { code: v.code, name: v.name, description: v.description, dataScope: v.dataScope, active: v.active });
      if (!d.changed && !fresh.length && !gone.length) return;
      await tx.update(roles).set({ code: v.code, name: v.name, description: v.description, dataScope: v.dataScope, active: v.active, updatedAt: new Date() }).where(eq(roles.id, id));
      if (gone.length) await tx.delete(rolePermissions).where(and(eq(rolePermissions.roleId, id), inArray(rolePermissions.permissionId, gone)));
      if (fresh.length) await tx.insert(rolePermissions).values(fresh.map((permissionId) => ({ roleId: id, permissionId })));
      await writeAudit(tx, req, { action: 'UPDATE', entity: 'role', entityId: id, description: `Sửa vai trò ${v.name}${fresh.length ? `, thêm ${fresh.length} quyền` : ''}${gone.length ? `, bỏ ${gone.length} quyền` : ''}`, before: { ...d.before, ...(gone.length ? { quyenBo: goneCodes.join(', ') } : {}) }, after: { ...d.after, ...(fresh.length ? { quyenThem: newCodes.join(', ') } : {}) } });
    }).catch(dup);
    return { id, message: `Đã lưu vai trò ${v.name}` };
  });

  app.delete('/api/roles/:id', { preHandler: need('role.delete') }, async (req) => {
    const id = idOf(req);
    const name = await db.transaction(async (tx) => {
      const [r] = await tx.select().from(roles).where(eq(roles.id, id)).for('update').limit(1);
      if (!r) throw new AppError(404, 'Không tìm thấy vai trò');
      if (r.isSystem) throw new AppError(400, 'Không xoá được vai trò có sẵn');
      const [n] = await tx.select({ n: count() }).from(t.userRoles).innerJoin(t.users, and(eq(t.users.id, t.userRoles.userId), isNull(t.users.deletedAt))).where(eq(t.userRoles.roleId, id));
      if (n?.n) throw new AppError(400, `Còn ${n.n} người đang có vai trò này. Hãy gỡ vai trò của họ trước.`);
      const codes = await codesOf(tx, (await tx.select({ p: rolePermissions.permissionId }).from(rolePermissions).where(eq(rolePermissions.roleId, id))).map((x) => x.p));
      await tx.delete(roles).where(eq(roles.id, id));
      await writeAudit(tx, req, { action: 'DELETE', entity: 'role', entityId: id, description: `Xoá vai trò ${r.name}`, before: { code: r.code, name: r.name, dataScope: r.dataScope, quyen: codes.join(', ') } });
      return r.name;
    });
    return { message: `Đã xoá vai trò ${name}` };
  });
}
