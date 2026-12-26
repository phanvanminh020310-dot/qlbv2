/** Tài khoản đăng nhập và quyền của một người. */
import type { FastifyInstance } from 'fastify';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { AccountAction, AccountInput, GrantInput } from '@qlbs/contracts';
import { PERMISSIONS, SUPER_ADMIN, grantProblem, isPermission, scopeReach, type GrantScope, type Permission } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import { hashPassword, temporaryPassword, usernameIs, type AuthService } from '../auth/service.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { dayStart, dmy } from '../lib/text.ts';
import { usernameTaken } from './routes.ts';
import { keepOneSuper, lockPerson, unitNames, uniq } from './service.ts';

const { accounts: a, grants: g, roles, sessions, units } = t;
const SAY: Record<AccountAction, string> = { lock: 'Khoá tài khoản', open: 'Mở lại tài khoản', unpause: 'Bỏ tạm khoá do nhập sai mật khẩu', 'sign-out': 'Đăng xuất mọi thiết bị', 'reset-password': 'Cấp mật khẩu tạm' };

export function registerAccounts(app: FastifyInstance, db: Db, auth: AuthService) {
  /** Mở tài khoản cho người chưa có, hoặc đổi tên đăng nhập. */
  app.put('/api/people/:id/account', { preHandler: need('people.account') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), { username } = parse(AccountInput, req.body), password = temporaryPassword(), passwordHash = await hashPassword(password);
    return db.transaction(async (tx) => {
      const { p } = await lockPerson(tx, auth, me, id, 'people.account');
      const [dup] = await tx.select({ id: a.personId }).from(a).where(usernameIs(username)).limit(1), [old] = await tx.select().from(a).where(eq(a.personId, id));
      if (dup && dup.id !== id) throw new AppError(409, 'Tên đăng nhập này đã có người dùng', { username: 'Tên đăng nhập này đã có người dùng' });
      if (old) {
        if (old.username === username) return { id, message: 'Không có gì thay đổi' };
        await tx.update(a).set({ username, updatedAt: new Date() }).where(eq(a.personId, id));
        await record(tx, req, { area: 'account', action: 'UPDATE', entity: 'person', entityId: id, summary: `Đổi tên đăng nhập của ${p.fullName}`, before: { username: old.username }, after: { username }, unitId: p.unitId });
        return { id, message: `Đã đổi tên đăng nhập thành ${username}` };
      }
      if (!p.active) throw new AppError(400, 'Người này đã nghỉ việc nên không mở tài khoản được');
      await tx.insert(a).values({ personId: id, username, passwordHash, passwordChange: 'REQUIRED' });
      await record(tx, req, { area: 'account', action: 'CREATE', entity: 'person', entityId: id, summary: `Mở tài khoản ${username} cho ${p.fullName}`, unitId: p.unitId });
      return { id, message: `Đã mở tài khoản cho ${p.fullName}`, temporaryPassword: password };
    }).catch(usernameTaken);
  });

  app.post('/api/people/:id/account', { preHandler: need('people.account') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), { action } = parse(AccountAction, req.body);
    if (id === me.id && ['lock', 'sign-out'].includes(action)) throw new AppError(400, 'Bạn không thể tự khoá hay đăng xuất tài khoản đang dùng ở đây');
    if (id === me.id && action === 'reset-password') throw new AppError(400, 'Hãy đổi mật khẩu của mình ở trang Tài khoản');
    const password = action === 'reset-password' ? temporaryPassword() : undefined, passwordHash = password && await hashPassword(password);
    const name = await db.transaction(async (tx) => {
      const { p, holder } = await lockPerson(tx, auth, me, id, 'people.account');
      const [acc] = await tx.select({ u: a.username }).from(a).where(eq(a.personId, id)); if (!acc) throw new AppError(400, 'Người này chưa có tài khoản');
      if (holder.isSuperAdmin && action === 'lock') await keepOneSuper(tx, id);
      const set: Record<AccountAction, Partial<typeof a.$inferInsert> | null> = {
        lock: { active: false }, open: { active: true, lockedUntil: null, failedCount: 0 }, unpause: { lockedUntil: null, failedCount: 0 }, 'sign-out': null, 'reset-password': { passwordHash, passwordChange: 'REQUIRED', lockedUntil: null, failedCount: 0 } };
      if (set[action]) await tx.update(a).set({ ...set[action], updatedAt: new Date() }).where(eq(a.personId, id));
      if (['lock', 'sign-out', 'reset-password'].includes(action)) await tx.delete(sessions).where(eq(sessions.personId, id));
      await record(tx, req, { area: 'account', action: action.toUpperCase().replace('-', '_'), entity: 'person', entityId: id, summary: `${SAY[action]}: ${p.fullName} (${acc.u})`, unitId: p.unitId });
      return p.fullName;
    });
    return { id, message: `${SAY[action]}: ${name}`, temporaryPassword: password };
  });

  const scopeText = async (tx: Tx, scope: GrantScope, ids: number[]) => scope === 'ALL' ? 'toàn viện' : scope === 'HOME' ? 'đơn vị của người đó' : scope === 'SELF' ? 'phần của chính mình' : [...(await unitNames(tx, ids)).values()].join(', ');
  /** Giao vai trò hoặc quyền lẻ. Đã có thì thay phạm vi và hạn dùng. */
  app.post('/api/people/:id/grants', { preHandler: need('people.grant') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), v = parse(GrantInput, req.body), unitIds = v.scope === 'UNITS' ? uniq(v.unitIds) : [];
    const expiresAt = v.expiresOn ? dayStart(v.expiresOn, 1) : null;
    if (expiresAt && expiresAt <= new Date()) throw new AppError(400, 'Ngày hết hạn phải từ hôm nay trở đi', { expiresOn: 'Ngày hết hạn phải từ hôm nay trở đi' });
    return db.transaction(async (tx) => {
      const { p } = await lockPerson(tx, auth, me, id, 'people.grant');
      const [role] = v.roleId ? await tx.select().from(roles).where(and(eq(roles.id, v.roleId), eq(roles.active, true))).for('share') : [];
      if (v.roleId && !role) throw new AppError(400, 'Vai trò không còn dùng', { roleId: 'Vai trò không còn dùng' });
      if (v.permission && !isPermission(v.permission)) throw new AppError(400, 'Quyền này không có trong danh mục', { permission: 'Chọn quyền' });
      if (role?.code === SUPER_ADMIN && !me.isSuperAdmin) throw new AppError(403, 'Chỉ Quản trị tối cao mới được giao vai trò Quản trị tối cao');
      const permissions = role ? role.permissions : [v.permission!], reach = scopeReach(v.scope, unitIds, p.unitId);
      const whole = permissions.filter((x) => isPermission(x) && PERMISSIONS[x].wholeOnly);
      if (v.scope !== 'ALL' && whole.length && (v.permission || whole.length === permissions.length)) throw new AppError(400, 'Quyền này chỉ dùng được với phạm vi toàn viện', { scope: 'Chọn toàn viện' });
      if (v.scope === 'HOME' && !p.unitId) throw new AppError(400, 'Người này chưa thuộc đơn vị nào. Hãy chọn đơn vị cụ thể.', { scope: 'Chọn đơn vị cụ thể' });
      if (unitIds.length && (await tx.select({ id: units.id }).from(units).where(and(sql`${units.id} = any(${sql.param(unitIds)}::int[])`, sql`${units.deletedAt} is null`))).length !== unitIds.length) throw new AppError(400, 'Có đơn vị không còn dùng', { unitIds: 'Có đơn vị không còn dùng' });
      const bad = grantProblem(me, { permissions, reach, toId: id }); if (bad) throw new AppError(403, bad);
      const set = { scope: v.scope, unitIds, expiresAt, reason: v.reason, grantedBy: me.id }, name = role?.name ?? PERMISSIONS[v.permission as Permission].label;
      const mine = and(eq(g.personId, id), role ? eq(g.roleId, role.id) : eq(g.permission, v.permission!)), [old] = await tx.select().from(g).where(mine);
      if (old && role?.code === SUPER_ADMIN && expiresAt) await keepOneSuper(tx, id);
      if (old) await tx.update(g).set(set).where(eq(g.id, old.id)); else await tx.insert(g).values({ personId: id, roleId: role?.id ?? null, permission: role ? null : v.permission, ...set });
      const until = expiresAt ? `, đến hết ${dmy(v.expiresOn!)}` : '';
      await record(tx, req, { area: 'account', action: old ? 'GRANT_CHANGE' : 'GRANT', entity: 'person', entityId: id, summary: `${old ? 'Đổi phạm vi' : 'Giao'} "${name}" cho ${p.fullName}: ${await scopeText(tx, v.scope, unitIds)}${until}${v.reason ? `. ${v.reason}` : ''}`, unitId: p.unitId });
      return { message: `Đã giao ${name} cho ${p.fullName}` };
    });
  });
  app.delete('/api/people/:id/grants/:grantId', { preHandler: need('people.grant') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), grantId = Number((req.params as { grantId: string }).grantId) || 0;
    return db.transaction(async (tx) => {
      const { p } = await lockPerson(tx, auth, me, id, 'people.grant');
      const [old] = await tx.select({ g, code: roles.code, name: roles.name, permissions: roles.permissions }).from(g).leftJoin(roles, eq(roles.id, g.roleId)).where(and(eq(g.id, grantId), eq(g.personId, id), isNotNull(g.personId)));
      if (!old) throw new AppError(404, 'Phần giao này không còn');
      const bad = grantProblem(me, { permissions: old.permissions ?? [old.g.permission!], reach: scopeReach(old.g.scope, old.g.unitIds, p.unitId), toId: id }); if (bad) throw new AppError(403, bad.replace('giao', 'gỡ'));
      if (old.code === SUPER_ADMIN) await keepOneSuper(tx, id);
      await tx.delete(g).where(eq(g.id, grantId));
      const name = old.name ?? PERMISSIONS[old.g.permission as Permission]?.label ?? old.g.permission;
      await record(tx, req, { area: 'account', action: 'REVOKE', entity: 'person', entityId: id, summary: `Gỡ "${name}" của ${p.fullName}`, before: { scope: await scopeText(tx, old.g.scope, old.g.unitIds) }, unitId: p.unitId });
      return { message: `Đã gỡ ${name}` };
    });
  });
}
