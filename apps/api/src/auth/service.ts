import { createHash, randomBytes, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, count, desc, eq, gt, isNull, lt, ne, sql } from 'drizzle-orm';
import type { ChangePasswordInput, LoginInput, Me, SessionItem } from '@qlbs/contracts';
import { SUPER_ADMIN, effectivePermissions, effectiveScope, widestScope } from '@qlbs/rules';
import type { Config } from '../config.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { AppError } from '../lib/errors.ts';
import type { Settings } from '../settings/service.ts';

export interface Client { ip: string; userAgent: string }
export interface Session { id: number; me: Me }
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const DUMMY = bcrypt.hashSync('khong-dung', 10);
const WRONG = 'Sai tên đăng nhập hoặc mật khẩu';
/** Cả bệnh viện có thể ra mạng bằng một địa chỉ, nên mức này phải rộng; từng tài khoản đã có khoá riêng. */
const IP_LIMIT = 100;

export class AuthService {
  private readonly db: Db; private readonly cfg: Config; private readonly conf: Settings;
  constructor(db: Db, cfg: Config, conf: Settings) { this.db = db; this.cfg = cfg; this.conf = conf; }

  async login(input: LoginInput, client: Client): Promise<{ token: string; expiresAt: Date }> {
    const since = new Date(Date.now() - 15 * 60_000);
    const [fails] = await this.db.select({ n: count() }).from(t.loginLogs)
      .where(and(eq(t.loginLogs.ip, client.ip), eq(t.loginLogs.success, false), gt(t.loginLogs.createdAt, since)));
    if ((fails?.n ?? 0) >= IP_LIMIT) throw new AppError(429, 'Máy này đăng nhập sai quá nhiều lần. Hãy thử lại sau 15 phút.');

    const [user] = await this.db.select().from(t.users).where(and(eq(t.users.username, input.username), isNull(t.users.deletedAt))).limit(1);
    // Luôn so mật khẩu để thời gian trả lời không cho biết tài khoản có tồn tại hay không.
    const ok = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY);
    const log = (success: boolean, reason = '') => this.db.insert(t.loginLogs)
      .values({ userId: user?.id ?? null, username: input.username, success, reason, ip: client.ip.slice(0, 64), userAgent: client.userAgent.slice(0, 400) });

    if (!user) { await log(false, 'Không có tài khoản'); throw new AppError(401, WRONG); }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const m = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
      throw new AppError(403, `Tài khoản tạm khoá do đăng nhập sai nhiều lần. Hãy thử lại sau ${m} phút.`);
    }
    if (!ok) {
      // Tăng ngay trong câu lệnh để nhiều lần thử cùng lúc không đếm thiếu.
      const [row] = await this.db.update(t.users).set({ failedLoginCount: sql`${t.users.failedLoginCount} + 1` })
        .where(eq(t.users.id, user.id)).returning({ n: t.users.failedLoginCount });
      await log(false, 'Sai mật khẩu');
      if ((row?.n ?? 0) >= this.cfg.maxFailedLogins) {
        await this.db.update(t.users).set({ failedLoginCount: 0, lockedUntil: new Date(Date.now() + this.cfg.lockMinutes * 60_000) }).where(eq(t.users.id, user.id));
        throw new AppError(403, `Sai mật khẩu ${this.cfg.maxFailedLogins} lần nên tài khoản tạm khoá ${this.cfg.lockMinutes} phút.`);
      }
      throw new AppError(401, WRONG);
    }
    if (!user.active) { await log(false, 'Tài khoản đã khoá'); throw new AppError(403, 'Tài khoản đã bị khoá. Hãy liên hệ quản trị phần mềm.'); }

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + (await this.conf.get<number>('system.sessionHours')) * 3_600_000);
    await this.db.transaction(async (tx) => {
      await tx.delete(t.sessions).where(lt(t.sessions.expiresAt, new Date()));
      await tx.insert(t.sessions).values({ tokenHash: hash(token), userId: user.id, ip: client.ip.slice(0, 64), userAgent: client.userAgent.slice(0, 400), expiresAt });
      await tx.update(t.users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(t.users.id, user.id));
    });
    await log(true);
    return { token, expiresAt };
  }

  async resolve(token: string | undefined): Promise<Session | null> {
    if (!token) return null;
    const [s] = await this.db.select({ id: t.sessions.id, userId: t.sessions.userId, seen: t.sessions.lastSeenAt }).from(t.sessions)
      .where(and(eq(t.sessions.tokenHash, hash(token)), gt(t.sessions.expiresAt, new Date()))).limit(1);
    if (!s) return null;
    const me = await this.loadMe(s.userId);
    if (!me) return null;
    if (Date.now() - s.seen.getTime() > 60_000) await this.db.update(t.sessions).set({ lastSeenAt: new Date() }).where(eq(t.sessions.id, s.id));
    return { id: s.id, me };
  }

  /** Quyền và phạm vi đang có hiệu lực. Trong giao dịch thì phải truyền `db` của giao dịch đó. */
  async loadHolder(userId: number, db: Pick<Db, 'select' | 'selectDistinct'> = this.db) {
    const [u] = await db.select({ d: t.users.departmentId }).from(t.users).where(eq(t.users.id, userId)).limit(1);
    const [roles, granted, overrides, scopes, [scopeOverride]] = await Promise.all([
      db.select({ code: t.roles.code, name: t.roles.name, scope: t.roles.dataScope }).from(t.userRoles)
        .innerJoin(t.roles, eq(t.roles.id, t.userRoles.roleId)).where(and(eq(t.userRoles.userId, userId), eq(t.roles.active, true))).orderBy(t.roles.priority),
      db.selectDistinct({ code: t.permissions.code }).from(t.userRoles)
        .innerJoin(t.roles, and(eq(t.roles.id, t.userRoles.roleId), eq(t.roles.active, true)))
        .innerJoin(t.rolePermissions, eq(t.rolePermissions.roleId, t.roles.id))
        .innerJoin(t.permissions, eq(t.permissions.id, t.rolePermissions.permissionId)).where(eq(t.userRoles.userId, userId)),
      db.select({ code: t.permissions.code, effect: t.userPermissionOverrides.effect, expiresAt: t.userPermissionOverrides.expiresAt })
        .from(t.userPermissionOverrides).innerJoin(t.permissions, eq(t.permissions.id, t.userPermissionOverrides.permissionId)).where(eq(t.userPermissionOverrides.userId, userId)),
      db.select({ id: t.userDepartmentScopes.departmentId }).from(t.userDepartmentScopes).where(eq(t.userDepartmentScopes.userId, userId)),
      db.select().from(t.userScopeOverrides).where(eq(t.userScopeOverrides.userId, userId)).limit(1),
    ]);
    const isSuperAdmin = roles.some((r) => r.code === SUPER_ADMIN);
    const permissions = isSuperAdmin
      ? (await db.select({ code: t.permissions.code }).from(t.permissions).orderBy(t.permissions.code)).map((p) => p.code)
      : effectivePermissions(granted.map((p) => p.code), overrides);
    const eff = effectiveScope({
      scope: widestScope(roles.map((r) => r.scope)), isSuperAdmin, override: scopeOverride,
      departmentIds: [...(u?.d ? [u.d] : []), ...scopes.map((s) => s.id)],
    });
    return { roles: roles.map(({ code, name }) => ({ code, name })), permissions, dataScope: eff.scope, departmentIds: eff.departmentIds, isSuperAdmin };
  }
  /** Đọc lại quyền ở mỗi yêu cầu nên đổi vai trò hay khoá tài khoản có hiệu lực ngay. */
  private async loadMe(userId: number): Promise<Me | null> {
    const [u] = await this.db.select({
      id: t.users.id, username: t.users.username, fullName: t.users.fullName, title: t.users.title, departmentId: t.users.departmentId,
      departmentName: t.departments.name, mustChangePassword: t.users.mustChangePassword, tempPassword: t.users.tempPassword,
    }).from(t.users).leftJoin(t.departments, eq(t.departments.id, t.users.departmentId))
      .where(and(eq(t.users.id, userId), eq(t.users.active, true), isNull(t.users.deletedAt))).limit(1);
    if (!u) return null;
    const { tempPassword, ...who } = u;
    return { ...who, ...await this.loadHolder(userId), departmentName: u.departmentName ?? '', mustChangePassword: tempPassword || (u.mustChangePassword && await this.conf.get<boolean>('system.forcePasswordChange')) };
  }

  async logout(sessionId: number) { await this.db.delete(t.sessions).where(eq(t.sessions.id, sessionId)); }

  async sessions(userId: number, current: number): Promise<SessionItem[]> {
    const rows = await this.db.select().from(t.sessions).where(and(eq(t.sessions.userId, userId), gt(t.sessions.expiresAt, new Date()))).orderBy(desc(t.sessions.lastSeenAt));
    return rows.map((s) => ({ id: s.id, current: s.id === current, ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt.toISOString(), lastSeenAt: s.lastSeenAt.toISOString() }));
  }
  /** Đăng xuất mọi thiết bị khác của chính người này. */
  async logoutOthers(userId: number, current: number) { await this.db.delete(t.sessions).where(and(eq(t.sessions.userId, userId), ne(t.sessions.id, current))); }

  async checkPassword(userId: number, password: string): Promise<boolean> {
    const [u] = await this.db.select({ h: t.users.passwordHash }).from(t.users).where(eq(t.users.id, userId)).limit(1);
    return bcrypt.compare(password, u?.h ?? DUMMY);
  }
  async changePassword(userId: number, current: number, input: ChangePasswordInput, done: (tx: Pick<Db, 'insert'>) => Promise<void>) {
    const min = await this.conf.get<number>('system.passwordMinLength');
    if (input.newPassword.length < min) throw new AppError(400, `Mật khẩu mới cần ít nhất ${min} ký tự`, { newPassword: `Mật khẩu mới cần ít nhất ${min} ký tự` });
    if (!(await this.checkPassword(userId, input.currentPassword))) throw new AppError(400, 'Mật khẩu hiện tại chưa đúng', { currentPassword: 'Mật khẩu hiện tại chưa đúng' });
    const passwordHash = await bcrypt.hash(input.newPassword, 12);
    await this.db.transaction(async (tx) => {
      await tx.update(t.users).set({ passwordHash, mustChangePassword: false, tempPassword: false, updatedAt: new Date() }).where(eq(t.users.id, userId));
      await tx.delete(t.sessions).where(and(eq(t.sessions.userId, userId), ne(t.sessions.id, current)));
      await done(tx);
    });
  }
}

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
/** Mật khẩu tạm dễ đọc qua điện thoại: bỏ các chữ dễ nhầm. Hơn 49 bit ngẫu nhiên. */
export const temporaryPassword = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-');
export const hashPassword = (p: string) => bcrypt.hash(p, 12);
