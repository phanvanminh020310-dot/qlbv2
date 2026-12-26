import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, count, desc, eq, exists, gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { ExceptionInput, UserAction, UserInput, UserQuery, type Me, type UserDetail, type UserPage } from '@qlbs/contracts';
import { DUTY_STAFF_ROLE, SUPER_ADMIN, grantProblem, isDoctor } from '@qlbs/rules';
import { diff, writeAudit } from '../audit/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import { hashPassword, temporaryPassword, type AuthService } from '../auth/service.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { assertFresh, idOf, pgCode, sameText } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { has, today } from '../lib/text.ts';
import { can, userScope } from './scope.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
const { users } = t;
const added = (now: number[], before: number[]) => now.filter((x) => !before.includes(x));
const uniq = (v: number[]) => [...new Set(v)].sort((a, b) => a - b);

export function registerUsers(app: FastifyInstance, db: Db, auth: AuthService) {
  /** Khoá dòng để hai người không sửa chồng lên nhau, đồng thời kiểm tra phạm vi và tài khoản tối cao. */
  async function lock(tx: Tx, me: Me, id: number) {
    const [u] = await tx.select().from(users).where(and(eq(users.id, id), userScope(me))).for('update').limit(1);
    if (!u) throw new AppError(404, 'Không tìm thấy người dùng này trong phạm vi của bạn');
    const own = await tx.select({ id: t.roles.id, code: t.roles.code }).from(t.userRoles).innerJoin(t.roles, eq(t.roles.id, t.userRoles.roleId)).where(eq(t.userRoles.userId, id));
    const isSuper = own.some((r) => r.code === SUPER_ADMIN);
    if (isSuper && !me.isSuperAdmin) throw new AppError(403, 'Chỉ Quản trị tối cao mới được thao tác trên tài khoản Quản trị tối cao');
    return { u, roleIds: uniq(own.map((r) => r.id)), isSuper };
  }
  /** Luôn còn ít nhất một Quản trị tối cao đăng nhập được. Khoá dòng vai trò để hai lần gỡ cùng lúc không lọt. */
  async function assertAnotherSuper(tx: Tx, id: number) {
    await tx.select({ id: t.roles.id }).from(t.roles).where(eq(t.roles.code, SUPER_ADMIN)).for('update');
    const [n] = await tx.select({ n: count() }).from(t.userRoles).innerJoin(t.roles, and(eq(t.roles.id, t.userRoles.roleId), eq(t.roles.code, SUPER_ADMIN)))
      .innerJoin(users, and(eq(users.id, t.userRoles.userId), eq(users.active, true), isNull(users.deletedAt))).where(ne(users.id, id));
    if (!n?.n) throw new AppError(400, 'Đây là Quản trị tối cao cuối cùng còn dùng được nên không thể khoá, xoá hay gỡ vai trò');
  }
  async function assertUsername(tx: Tx, username: string, except: number) {
    const [dup] = await tx.select({ id: users.id }).from(users).where(and(sameText(users.username, username), isNull(users.deletedAt), ne(users.id, except))).limit(1);
    if (dup) throw new AppError(409, 'Tên đăng nhập này đã có người dùng', { username: 'Tên đăng nhập này đã có người dùng' });
  }
  /** Kiểm tra các mục chọn từ danh mục; mục đang dùng từ trước thì được giữ dù danh mục đã ngừng. */
  async function check(tx: Tx, me: Me, v: UserInput, old: { departmentId: number | null; title: string; employeeTypeId: number | null; positionIds: number[]; roleIds: number[]; scopeDepartmentIds: number[] }, self: boolean) {
    const bad = (field: string, message: string) => new AppError(400, message, { [field]: message });
    const newDeps = uniq(added([...(v.departmentId ? [v.departmentId] : []), ...v.scopeDepartmentIds], [...(old.departmentId ? [old.departmentId] : []), ...old.scopeDepartmentIds]));
    if (newDeps.length && (await tx.select({ id: t.departments.id }).from(t.departments).where(and(inArray(t.departments.id, newDeps), eq(t.departments.active, true), isNull(t.departments.deletedAt)))).length !== newDeps.length) throw bad('departmentId', 'Khoa phòng không còn dùng');
    const outside = grantProblem(me, { departmentIds: newDeps }); if (outside) throw new AppError(403, outside, { departmentId: outside });
    if (me.dataScope !== 'ALL' && !v.departmentId && !self) throw bad('departmentId', 'Chọn khoa phòng');
    if (v.title && v.title !== old.title && !(await tx.select({ id: t.jobTitles.id }).from(t.jobTitles).where(and(eq(t.jobTitles.name, v.title), eq(t.jobTitles.active, true))).limit(1)).length) throw bad('title', 'Chức danh không có trong danh mục');
    if (v.employeeTypeId && v.employeeTypeId !== old.employeeTypeId && !(await tx.select({ id: t.employeeTypes.id }).from(t.employeeTypes).where(and(eq(t.employeeTypes.id, v.employeeTypeId), eq(t.employeeTypes.active, true))).limit(1)).length) throw bad('employeeTypeId', 'Loại nhân viên không còn dùng');
    const newPos = added(v.positionIds, old.positionIds);
    if (newPos.length && (await tx.select({ id: t.managementPositions.id }).from(t.managementPositions).where(and(inArray(t.managementPositions.id, newPos), eq(t.managementPositions.active, true)))).length !== newPos.length) throw bad('positionIds', 'Chức vụ không còn dùng');

    const newRoles = added(v.roleIds, old.roleIds), dropped = added(old.roleIds, v.roleIds), newScopes = added(v.scopeDepartmentIds, old.scopeDepartmentIds), droppedScopes = added(old.scopeDepartmentIds, v.scopeDepartmentIds);
    if ((newRoles.length || dropped.length || newScopes.length || droppedScopes.length) && !can(me, 'user.assign-role')) throw new AppError(403, 'Bạn chưa được cấp quyền gán vai trò');
    if (self && !me.isSuperAdmin && (newRoles.length || newScopes.length || v.departmentId !== old.departmentId)) throw new AppError(403, 'Bạn không thể tự mở rộng quyền hay đổi khoa của chính mình. Hãy nhờ người quản trị khác.');
    if (newRoles.length) {
      const list = await tx.select({ id: t.roles.id, code: t.roles.code, scope: t.roles.dataScope }).from(t.roles).where(and(inArray(t.roles.id, newRoles), eq(t.roles.active, true)));
      if (list.length !== newRoles.length) throw bad('roleIds', 'Vai trò không còn dùng');
      if (list.some((r) => r.code === SUPER_ADMIN) && !me.isSuperAdmin) throw new AppError(403, 'Chỉ Quản trị tối cao mới được gán vai trò Quản trị tối cao');
      const perms = await tx.select({ code: t.permissions.code }).from(t.rolePermissions).innerJoin(t.permissions, eq(t.permissions.id, t.rolePermissions.permissionId)).where(inArray(t.rolePermissions.roleId, newRoles));
      for (const r of list) { const p = grantProblem(me, { permissions: perms.map((x) => x.code), scope: r.scope }); if (p) throw new AppError(403, p, { roleIds: p }); }
    }
  }
  async function withDuty(tx: Tx, v: UserInput) {
    const roleIds = uniq(v.roleIds);
    if (isDoctor(v.title)) { const [r] = await tx.select({ id: t.roles.id }).from(t.roles).where(eq(t.roles.code, DUTY_STAFF_ROLE)).limit(1); if (r) return uniq([...roleIds, r.id]); }
    return roleIds;
  }
  async function saveLinks(tx: Tx, id: number, by: number, v: UserInput, roleIds: number[], oldRoles: number[]) {
    const gone = added(oldRoles, roleIds), fresh = added(roleIds, oldRoles);
    if (gone.length) await tx.delete(t.userRoles).where(and(eq(t.userRoles.userId, id), inArray(t.userRoles.roleId, gone)));
    if (fresh.length) await tx.insert(t.userRoles).values(fresh.map((roleId) => ({ userId: id, roleId, grantedBy: by })));
    await tx.delete(t.userDepartmentScopes).where(eq(t.userDepartmentScopes.userId, id));
    if (v.scopeDepartmentIds.length) await tx.insert(t.userDepartmentScopes).values(uniq(v.scopeDepartmentIds).map((departmentId) => ({ userId: id, departmentId })));
    await tx.delete(t.userManagementPositions).where(eq(t.userManagementPositions.userId, id));
    if (v.positionIds.length) await tx.insert(t.userManagementPositions).values(uniq(v.positionIds).map((managementPositionId) => ({ userId: id, managementPositionId })));
    const names = v.positionIds.length ? await tx.select({ n: t.managementPositions.name }).from(t.managementPositions).where(inArray(t.managementPositions.id, v.positionIds)).orderBy(asc(t.managementPositions.sortOrder), asc(t.managementPositions.name)) : [];
    await tx.update(users).set({ managementPosition: names.map((n) => n.n).join('; ') }).where(eq(users.id, id));
  }
  /** Chuyển khoa chỉ ghi thêm mốc, không sửa mốc cũ: chấm công các tháng trước phải giữ nguyên khoa. */
  async function moveDepartment(tx: Tx, id: number, by: number, from: number | null, to: number, day: string) {
    const h = t.departmentHistory, rows = await tx.select().from(h).where(eq(h.userId, id)).orderBy(asc(h.effectiveFrom));
    if (!rows.length && from) await tx.insert(h).values({ userId: id, departmentId: from, effectiveFrom: '1900-01-01', createdBy: by });
    const last = rows.at(-1);
    const stop = (m: string) => new AppError(400, m, { departmentFrom: m });
    if (last && day < last.effectiveFrom) throw stop(`Ngày chuyển phải sau lần chuyển khoa gần nhất (${last.effectiveFrom.split('-').reverse().join('/')})`);
    if (last && day === last.effectiveFrom) { if (last.departmentId !== to) throw stop('Ngày này đã có một lần chuyển khoa khác. Hãy chọn ngày sau đó.'); return; }
    await tx.insert(h).values({ userId: id, departmentId: to, effectiveFrom: day, createdBy: by });
  }
  const guardDup = (e: unknown): never => { if (pgCode(e) === '23505') throw new AppError(409, 'Tên đăng nhập này đã có người dùng', { username: 'Tên đăng nhập này đã có người dùng' }); throw e; };
  const row = (v: UserInput) => ({ manv: v.manv, username: v.username, fullName: v.fullName, title: v.title, phone: v.phone, email: v.email, note: v.note, employeeTypeId: v.employeeTypeId, departmentId: v.departmentId });

  app.get('/api/users', { preHandler: need('user.view') }, async (req): Promise<UserPage> => {
    const q = parse(UserQuery, req.query), { me } = sessionOf(req);
    if (q.status === 'deleted' && !can(me, 'user.delete')) throw new AppError(403, 'Bạn chưa được cấp quyền xem tài khoản đã xoá');
    const where = and(q.status === 'deleted' ? isNotNull(users.deletedAt) : isNull(users.deletedAt), userScope(me),
      q.status === 'all' || q.status === 'deleted' ? undefined : eq(users.active, q.status === 'active'),
      q.departmentId ? eq(users.departmentId, q.departmentId) : undefined,
      q.roleId ? exists(db.select({ x: sql`1` }).from(t.userRoles).where(and(eq(t.userRoles.userId, users.id), eq(t.userRoles.roleId, q.roleId)))) : undefined,
      q.q ? or(has(users.fullName, q.q), has(users.username, q.q), has(users.manv, q.q), has(users.title, q.q), has(users.phone, q.q)) : undefined);
    const [total] = await db.select({ n: count() }).from(users).where(where);
    const rows = await db.select({
      id: users.id, manv: users.manv, username: users.username, fullName: users.fullName, title: users.title, phone: users.phone, active: users.active, deletedAt: users.deletedAt, lockedUntil: users.lockedUntil,
      lastLoginAt: users.lastLoginAt, departmentName: t.departments.name, employeeType: t.employeeTypes.name,
    }).from(users).leftJoin(t.departments, eq(t.departments.id, users.departmentId)).leftJoin(t.employeeTypes, eq(t.employeeTypes.id, users.employeeTypeId))
      .where(where).orderBy(asc(t.departments.sortOrder), asc(t.departments.name), asc(users.fullName), asc(users.id)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
    const own = rows.length ? await db.select({ userId: t.userRoles.userId, name: t.roles.name }).from(t.userRoles).innerJoin(t.roles, eq(t.roles.id, t.userRoles.roleId))
      .where(inArray(t.userRoles.userId, rows.map((r) => r.id))).orderBy(t.roles.priority) : [];
    return {
      total: total?.n ?? 0, page: q.page, pageSize: q.pageSize,
      items: rows.map(({ deletedAt, ...r }) => ({ ...r, deleted: !!deletedAt, lockedUntil: r.lockedUntil && r.lockedUntil > new Date() ? r.lockedUntil.toISOString() : null, departmentName: r.departmentName ?? '', employeeType: r.employeeType ?? '', lastLoginAt: r.lastLoginAt?.toISOString() ?? null, roles: own.filter((o) => o.userId === r.id).map((o) => o.name) })),
    };
  });

  app.get('/api/users/:id', { preHandler: need('user.view') }, async (req): Promise<UserDetail> => {
    const { me } = sessionOf(req), id = idOf(req);
    const [u] = await db.select({ u: users, dep: t.departments.name }).from(users).leftJoin(t.departments, eq(t.departments.id, users.departmentId)).where(and(eq(users.id, id), userScope(me))).limit(1);
    if (!u || (u.u.deletedAt && !can(me, 'user.delete'))) throw new AppError(404, 'Không tìm thấy người dùng này trong phạm vi của bạn');
    const [pos, roles, scopes, exc, [ses], history, holder] = await Promise.all([
      db.select({ id: t.userManagementPositions.managementPositionId }).from(t.userManagementPositions).where(eq(t.userManagementPositions.userId, id)),
      db.select({ id: t.userRoles.roleId }).from(t.userRoles).where(eq(t.userRoles.userId, id)),
      db.select({ id: t.userDepartmentScopes.departmentId }).from(t.userDepartmentScopes).where(eq(t.userDepartmentScopes.userId, id)),
      db.select({ permissionId: t.permissions.id, code: t.permissions.code, name: t.permissions.name, effect: t.userPermissionOverrides.effect, reason: t.userPermissionOverrides.reason, expiresAt: t.userPermissionOverrides.expiresAt })
        .from(t.userPermissionOverrides).innerJoin(t.permissions, eq(t.permissions.id, t.userPermissionOverrides.permissionId)).where(eq(t.userPermissionOverrides.userId, id)).orderBy(t.permissions.code),
      db.select({ n: count() }).from(t.sessions).where(and(eq(t.sessions.userId, id), gt(t.sessions.expiresAt, new Date()))),
      db.select({ departmentName: t.departments.name, from: t.departmentHistory.effectiveFrom }).from(t.departmentHistory).innerJoin(t.departments, eq(t.departments.id, t.departmentHistory.departmentId)).where(eq(t.departmentHistory.userId, id)).orderBy(desc(t.departmentHistory.effectiveFrom)),
      auth.loadHolder(id),
    ]);
    const { u: x, dep } = u;
    return {
      id, manv: x.manv, username: x.username, fullName: x.fullName, title: x.title, phone: x.phone, email: x.email, note: x.note, employeeTypeId: x.employeeTypeId, departmentId: x.departmentId, departmentName: dep ?? '',
      positionIds: uniq(pos.map((p) => p.id)), roleIds: uniq(roles.map((r) => r.id)), scopeDepartmentIds: uniq(scopes.map((s) => s.id)), active: x.active, deleted: !!x.deletedAt,
      lockedUntil: x.lockedUntil && x.lockedUntil > new Date() ? x.lockedUntil.toISOString() : null, lastLoginAt: x.lastLoginAt?.toISOString() ?? null, createdAt: x.createdAt.toISOString(), updatedAt: x.updatedAt.toISOString(),
      isSuperAdmin: holder.isSuperAdmin, dataScope: holder.dataScope, permissions: holder.permissions, sessions: ses?.n ?? 0, history,
      exceptions: exc.map((e) => ({ ...e, expiresAt: e.expiresAt?.toISOString() ?? null, expired: !!e.expiresAt && e.expiresAt <= new Date() })),
    };
  });

  app.post('/api/users', { preHandler: need('user.create') }, async (req, reply) => {
    const { me } = sessionOf(req), v = parse(UserInput, req.body), password = temporaryPassword(), passwordHash = await hashPassword(password);
    const id = await db.transaction(async (tx) => {
      await assertUsername(tx, v.username, 0);
      await check(tx, me, v, { departmentId: null, title: '', employeeTypeId: null, positionIds: [], roleIds: [], scopeDepartmentIds: [] }, false);
      const roleIds = await withDuty(tx, v);
      const [n] = await tx.insert(users).values({ ...row(v), passwordHash, tempPassword: true, mustChangePassword: true }).returning({ id: users.id });
      await saveLinks(tx, n!.id, me.id, v, roleIds, []);
      if (v.departmentId) await tx.insert(t.departmentHistory).values({ userId: n!.id, departmentId: v.departmentId, effectiveFrom: v.departmentFrom ?? today(), createdBy: me.id });
      await writeAudit(tx, req, { action: 'CREATE', entity: 'user', entityId: n!.id, description: `Thêm người dùng ${v.fullName} (${v.username})`, after: { ...row(v), roleIds, scopeDepartmentIds: v.scopeDepartmentIds, positionIds: v.positionIds }, departmentId: v.departmentId });
      return n!.id;
    }).catch(guardDup);
    return reply.status(201).send({ id, message: `Đã thêm ${v.fullName}`, temporaryPassword: password });
  });

  app.put('/api/users/:id', { preHandler: need('user.update') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), v = parse(UserInput, req.body);
    await db.transaction(async (tx) => {
      const { u, roleIds: oldRoles, isSuper } = await lock(tx, me, id);
      if (u.deletedAt) throw new AppError(400, 'Tài khoản đã xoá. Hãy phục hồi trước khi sửa.');
      assertFresh(u, v.updatedAt);
      const pos = (await tx.select({ id: t.userManagementPositions.managementPositionId }).from(t.userManagementPositions).where(eq(t.userManagementPositions.userId, id))).map((p) => p.id);
      const scopes = (await tx.select({ id: t.userDepartmentScopes.departmentId }).from(t.userDepartmentScopes).where(eq(t.userDepartmentScopes.userId, id))).map((p) => p.id);
      if (v.username !== u.username) await assertUsername(tx, v.username, id);
      await check(tx, me, v, { departmentId: u.departmentId, title: u.title, employeeTypeId: u.employeeTypeId, positionIds: pos, roleIds: oldRoles, scopeDepartmentIds: scopes }, id === me.id);
      const roleIds = await withDuty(tx, v);
      if (isSuper) { const [s] = await tx.select({ id: t.roles.id }).from(t.roles).where(eq(t.roles.code, SUPER_ADMIN)); if (!roleIds.includes(s!.id)) await assertAnotherSuper(tx, id); }
      const d = diff({ ...row(u as unknown as UserInput), roleIds: oldRoles, scopeDepartmentIds: uniq(scopes), positionIds: uniq(pos) }, { ...row(v), roleIds, scopeDepartmentIds: uniq(v.scopeDepartmentIds), positionIds: uniq(v.positionIds) });
      if (!d.changed) return;
      if (v.departmentId && v.departmentId !== u.departmentId) await moveDepartment(tx, id, me.id, u.departmentId, v.departmentId, v.departmentFrom ?? today());
      await tx.update(users).set({ ...row(v), updatedAt: new Date() }).where(eq(users.id, id));
      await saveLinks(tx, id, me.id, v, roleIds, oldRoles);
      await writeAudit(tx, req, { action: 'UPDATE', entity: 'user', entityId: id, description: `Sửa người dùng ${v.fullName} (${v.username})`, before: d.before, after: d.after, departmentId: v.departmentId });
    }).catch(guardDup);
    return { id, message: `Đã lưu ${v.fullName}` };
  });

  const PERM: Record<UserAction, string> = { lock: 'user.update', activate: 'user.update', unlock: 'user.update', logout: 'user.update', delete: 'user.delete', restore: 'user.delete', 'reset-password': 'user.reset-password' };
  const SAY: Record<UserAction, string> = { lock: 'Khoá tài khoản', activate: 'Mở lại tài khoản', unlock: 'Bỏ tạm khoá do nhập sai mật khẩu', logout: 'Đăng xuất mọi thiết bị', delete: 'Xoá tài khoản', restore: 'Phục hồi tài khoản', 'reset-password': 'Cấp mật khẩu tạm' };
  app.post('/api/users/:id/action', async (req) => {
    const { me } = sessionOf(req), id = idOf(req), { action } = parse(UserAction, req.body);
    if (!can(me, PERM[action])) throw new AppError(403, 'Bạn chưa được cấp quyền dùng chức năng này');
    if (id === me.id && ['lock', 'delete', 'logout'].includes(action)) throw new AppError(400, 'Bạn không thể tự khoá, xoá hay đăng xuất tài khoản đang dùng ở đây');
    if (id === me.id && action === 'reset-password') throw new AppError(400, 'Hãy đổi mật khẩu của mình ở trang Tài khoản');
    const password = action === 'reset-password' ? temporaryPassword() : undefined, passwordHash = password && await hashPassword(password);
    const name = await db.transaction(async (tx) => {
      const { u, isSuper } = await lock(tx, me, id);
      if (u.deletedAt && action !== 'restore') throw new AppError(400, 'Tài khoản này đã xoá');
      if (isSuper && (action === 'lock' || action === 'delete')) await assertAnotherSuper(tx, id);
      if (action === 'reset-password') {
        // Cấp lại mật khẩu của người nhiều quyền hơn mình cũng là một cách tự nâng quyền.
        const h = await auth.loadHolder(id, tx), p = grantProblem(me, { permissions: h.permissions, scope: h.dataScope });
        if (p) throw new AppError(403, 'Tài khoản này có quyền cao hơn bạn nên bạn không cấp lại mật khẩu được');
      }
      if (action === 'restore') await assertUsername(tx, u.username, id);
      const now = new Date();
      const set: Partial<typeof users.$inferInsert> = {
        lock: { active: false }, activate: { active: true, lockedUntil: null, failedLoginCount: 0 }, unlock: { lockedUntil: null, failedLoginCount: 0 }, logout: {}, delete: { active: false, deletedAt: now }, restore: { active: true, deletedAt: null },
        'reset-password': { passwordHash, tempPassword: true, mustChangePassword: true, lockedUntil: null, failedLoginCount: 0 },
      }[action];
      if (action !== 'logout') await tx.update(users).set({ ...set, updatedAt: now }).where(eq(users.id, id));
      if (['lock', 'delete', 'logout', 'reset-password'].includes(action)) await tx.delete(t.sessions).where(eq(t.sessions.userId, id));
      await writeAudit(tx, req, { action: action === 'delete' ? 'DELETE' : 'UPDATE', entity: 'user', entityId: id, description: `${SAY[action]}: ${u.fullName} (${u.username})`, departmentId: u.departmentId });
      return u.fullName;
    });
    return { id, message: `${SAY[action]}: ${name}`, temporaryPassword: password };
  });

  async function exception(req: FastifyRequest, id: number, permissionId: number, run: (tx: Tx, code: string) => Promise<{ text: string; grants: boolean; reason?: string }>) {
    const { me } = sessionOf(req);
    if (id === me.id && !me.isSuperAdmin) throw new AppError(403, 'Bạn không thể tự đổi quyền của chính mình. Hãy nhờ người quản trị khác.');
    return db.transaction(async (tx) => {
      const { u, isSuper } = await lock(tx, me, id);
      if (isSuper) throw new AppError(400, 'Quản trị tối cao luôn có toàn quyền nên không cần quyền riêng');
      const [p] = await tx.select().from(t.permissions).where(eq(t.permissions.id, permissionId)).limit(1);
      if (!p) throw new AppError(400, 'Quyền này không có trong danh mục', { permissionId: 'Chọn quyền' });
      const r = await run(tx, p.code);
      if (r.grants) { const bad = grantProblem(me, { permissions: [p.code] }); if (bad) throw new AppError(403, bad); }
      await writeAudit(tx, req, { action: 'UPDATE', entity: 'user', entityId: id, description: `${r.text} quyền "${p.name}" riêng cho ${u.fullName}${r.reason ? `. Lý do: ${r.reason}` : ''}`, departmentId: u.departmentId });
      return { message: `${r.text} quyền ${p.name}` };
    });
  }
  app.post('/api/users/:id/exceptions', { preHandler: need('user.assign-role') }, async (req) => {
    const id = idOf(req), v = parse(ExceptionInput, req.body), expiresAt = v.expiresAt ? new Date(Date.parse(`${v.expiresAt}T00:00:00+07:00`) + 86_400_000) : null;
    if (expiresAt && expiresAt <= new Date()) throw new AppError(400, 'Ngày hết hạn phải từ hôm nay trở đi', { expiresAt: 'Ngày hết hạn phải từ hôm nay trở đi' });
    return exception(req, id, v.permissionId, async (tx) => {
      const by = sessionOf(req).me.id, set = { effect: v.effect, reason: v.reason, expiresAt, grantedBy: by, updatedAt: new Date() }, o = t.userPermissionOverrides;
      const [old] = await tx.select().from(o).where(and(eq(o.userId, id), eq(o.permissionId, v.permissionId))).limit(1);
      await tx.insert(o).values({ userId: id, permissionId: v.permissionId, ...set }).onConflictDoUpdate({ target: [o.userId, o.permissionId], set });
      // Đặt hạn cho một lệnh thu hồi đang vô hạn cũng là trả lại quyền sau này.
      return { text: v.effect === 'GRANT' ? 'Cấp thêm' : 'Thu hồi', grants: v.effect === 'GRANT' || old?.effect === 'DENY', reason: v.reason };
    });
  });
  app.delete('/api/users/:id/exceptions/:permissionId', { preHandler: need('user.assign-role') }, async (req) => {
    const id = idOf(req), permissionId = Number((req.params as { permissionId: string }).permissionId) || 0;
    return exception(req, id, permissionId, async (tx) => {
      const o = t.userPermissionOverrides, [old] = await tx.delete(o).where(and(eq(o.userId, id), eq(o.permissionId, permissionId))).returning();
      if (!old) throw new AppError(404, 'Người này không có quyền riêng đó');
      return { text: old.effect === 'GRANT' ? 'Bỏ phần cấp thêm' : 'Bỏ lệnh thu hồi', grants: old.effect === 'DENY' };
    });
  });
}
