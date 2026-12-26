import { createHash, randomBytes, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, asc, count, desc, eq, gt, isNull, lt, ne, sql } from 'drizzle-orm';
import type { ChangePasswordInput, LoginInput, Me, SessionItem } from '@qlbs/contracts';
import { DOCTOR_PERMISSIONS, SUPER_ADMIN, fullAccess, resolveAccess, type Holder } from '@qlbs/rules';
import type { Config } from '../config.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { AppError } from '../lib/errors.ts';
import type { Settings } from '../settings/service.ts';

export interface Client { ip: string; device: string }
export interface Session { id: number; me: Me }
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const DUMMY = bcrypt.hashSync('khong-dung', 10);
const WRONG = 'Sai tên đăng nhập hoặc mật khẩu';
/** Cả bệnh viện có thể ra mạng bằng một địa chỉ, nên mức này phải rộng; từng tài khoản đã có khoá riêng. */
const IP_LIMIT = 100;
export const usernameIs = (v: string) => sql`lower(btrim(${t.accounts.username})) = ${v.trim().toLowerCase()}`;

export class AuthService {
  private readonly db: Db; private readonly cfg: Config; private readonly conf: Settings;
  constructor(db: Db, cfg: Config, conf: Settings) { this.db = db; this.cfg = cfg; this.conf = conf; }

  async login(input: LoginInput, client: Client): Promise<{ token: string; expiresAt: Date }> {
    const { accounts: a, signIns: l } = t;
    const [fails] = await this.db.select({ n: count() }).from(l).where(and(eq(l.ip, client.ip), eq(l.ok, false), gt(l.at, new Date(Date.now() - 15 * 60_000))));
    if ((fails?.n ?? 0) >= IP_LIMIT) throw new AppError(429, 'Máy này đăng nhập sai quá nhiều lần. Hãy thử lại sau 15 phút.');

    const [row] = await this.db.select({ a, working: t.people.active }).from(a).innerJoin(t.people, and(eq(t.people.id, a.personId), isNull(t.people.deletedAt))).where(usernameIs(input.username)).limit(1);
    const acc = row?.a;
    // Luôn so mật khẩu để thời gian trả lời không cho biết tài khoản có tồn tại hay không.
    const ok = await bcrypt.compare(input.password, acc?.passwordHash ?? DUMMY);
    const log = (good: boolean, reason = '') => this.db.insert(l).values({ personId: acc?.personId ?? null, username: input.username, ok: good, reason, ip: client.ip.slice(0, 64), device: client.device.slice(0, 400) });

    if (!acc) { await log(false, 'Không có tài khoản'); throw new AppError(401, WRONG); }
    if (acc.lockedUntil && acc.lockedUntil > new Date()) {
      throw new AppError(403, `Tài khoản tạm khoá do đăng nhập sai nhiều lần. Hãy thử lại sau ${Math.ceil((acc.lockedUntil.getTime() - Date.now()) / 60_000)} phút.`);
    }
    if (!ok) {
      // Tăng ngay trong câu lệnh để nhiều lần thử cùng lúc không đếm thiếu.
      const [n] = await this.db.update(a).set({ failedCount: sql`${a.failedCount} + 1` }).where(eq(a.personId, acc.personId)).returning({ n: a.failedCount });
      await log(false, 'Sai mật khẩu');
      if ((n?.n ?? 0) >= this.cfg.maxFailedLogins) {
        await this.db.update(a).set({ failedCount: 0, lockedUntil: new Date(Date.now() + this.cfg.lockMinutes * 60_000) }).where(eq(a.personId, acc.personId));
        throw new AppError(403, `Sai mật khẩu ${this.cfg.maxFailedLogins} lần nên tài khoản tạm khoá ${this.cfg.lockMinutes} phút.`);
      }
      throw new AppError(401, WRONG);
    }
    if (!acc.active || !row.working) { await log(false, 'Tài khoản đã khoá'); throw new AppError(403, 'Tài khoản đã bị khoá. Hãy liên hệ quản trị phần mềm.'); }

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + (await this.conf.get<number>('system.sessionHours')) * 3_600_000);
    await this.db.transaction(async (tx) => {
      await tx.delete(t.sessions).where(lt(t.sessions.expiresAt, new Date()));
      await tx.insert(t.sessions).values({ tokenHash: hash(token), personId: acc.personId, ip: client.ip.slice(0, 64), device: client.device.slice(0, 400), expiresAt });
      await tx.update(a).set({ failedCount: 0, lockedUntil: null, lastSignInAt: new Date() }).where(eq(a.personId, acc.personId));
    });
    await log(true);
    return { token, expiresAt };
  }

  /** Đọc lại quyền ở mỗi yêu cầu nên đổi vai trò hay khoá tài khoản có hiệu lực ngay. Hai câu truy vấn cho mỗi yêu cầu. */
  async resolve(token: string | undefined): Promise<Session | null> {
    if (!token) return null;
    const { sessions: s, people: p, accounts: a, units: u, catalogItems: c } = t;
    const [r] = await this.db.select({
      sid: s.id, seen: s.seenAt, id: p.id, username: a.username, fullName: p.fullName, unitId: p.unitId, unitName: u.name, profession: c.name, flags: c.flags, passwordChange: a.passwordChange,
      hasFace: sql<boolean>`exists(select 1 from faces f where f.person_id = ${p.id})`,
      counting: sql<boolean>`exists(select 1 from stocktakes k where k.state = 'COUNTING' and (${p.id} = any(k.member_ids) or k.committee @> jsonb_build_array(jsonb_build_object('personId', ${p.id}))))`,
    }).from(s).innerJoin(a, and(eq(a.personId, s.personId), eq(a.active, true))).innerJoin(p, and(eq(p.id, a.personId), eq(p.active, true), isNull(p.deletedAt)))
      .leftJoin(u, eq(u.id, p.unitId)).leftJoin(c, eq(c.id, p.professionId)).where(and(eq(s.tokenHash, hash(token)), gt(s.expiresAt, new Date()))).limit(1);
    if (!r) return null;
    const h = await this.holder(r.id);
    if (Date.now() - r.seen.getTime() > 60_000) await this.db.update(s).set({ seenAt: new Date() }).where(eq(s.id, r.sid));
    return { id: r.sid, me: {
      id: r.id, username: r.username, fullName: r.fullName, profession: r.profession ?? '', isDoctor: !!r.flags?.doctor, unitId: r.unitId, unitName: r.unitName ?? '', roles: h.roles, access: h.access, isSuperAdmin: h.isSuperAdmin, hasFace: r.hasFace, counting: r.counting,
      mustChangePassword: r.passwordChange === 'REQUIRED' || (r.passwordChange === 'ADVISED' && await this.conf.get<boolean>('system.forcePasswordChange')),
    } };
  }

  /** Quyền đang có hiệu lực của một người. Trong giao dịch thì phải truyền `db` của giao dịch đó. */
  async holder(id: number, db: Pick<Db, 'select'> = this.db): Promise<Holder & { roles: string[] }> {
    const { grants: g, roles: r, people: p, catalogItems: c } = t;
    const rows = await db.select({ unitId: p.unitId, flags: c.flags, grantId: g.id, scope: g.scope, unitIds: g.unitIds, expiresAt: g.expiresAt, permission: g.permission, code: r.code, name: r.name, active: r.active, permissions: r.permissions })
      .from(p).leftJoin(c, eq(c.id, p.professionId)).leftJoin(g, eq(g.personId, p.id)).leftJoin(r, eq(r.id, g.roleId)).where(eq(p.id, id)).orderBy(asc(r.sortOrder), asc(g.id));
    const now = new Date(), live = rows.filter((x) => x.grantId && x.active !== false && (!x.expiresAt || x.expiresAt > now)), isSuperAdmin = live.some((x) => x.code === SUPER_ADMIN);
    const list = live.map((x) => ({ permissions: x.permission ? [x.permission] : x.permissions ?? [], scope: x.scope!, unitIds: x.unitIds! }));
    if (rows[0]?.flags?.doctor) list.push({ permissions: DOCTOR_PERMISSIONS, scope: 'SELF', unitIds: [] });
    return { id, isSuperAdmin, roles: live.flatMap((x) => (x.name ? [x.name] : [])), access: isSuperAdmin ? fullAccess() : resolveAccess(list, rows[0]?.unitId ?? null, now) };
  }

  async logout(sessionId: number) { await this.db.delete(t.sessions).where(eq(t.sessions.id, sessionId)); }
  async sessions(personId: number, current: number): Promise<SessionItem[]> {
    const rows = await this.db.select().from(t.sessions).where(and(eq(t.sessions.personId, personId), gt(t.sessions.expiresAt, new Date()))).orderBy(desc(t.sessions.seenAt));
    return rows.map((s) => ({ id: s.id, current: s.id === current, ip: s.ip, device: s.device, createdAt: s.createdAt.toISOString(), seenAt: s.seenAt.toISOString() }));
  }
  /** Đăng xuất mọi thiết bị khác của chính người này. */
  async logoutOthers(personId: number, current: number) { await this.db.delete(t.sessions).where(and(eq(t.sessions.personId, personId), ne(t.sessions.id, current))); }

  async checkPassword(personId: number, password: string): Promise<boolean> {
    const [u] = await this.db.select({ h: t.accounts.passwordHash }).from(t.accounts).where(eq(t.accounts.personId, personId)).limit(1);
    return bcrypt.compare(password, u?.h ?? DUMMY);
  }
  async changePassword(personId: number, current: number, input: ChangePasswordInput, done: (tx: Pick<Db, 'insert'>) => Promise<void>) {
    const min = await this.conf.get<number>('system.passwordMinLength');
    if (input.newPassword.length < min) throw new AppError(400, `Mật khẩu mới cần ít nhất ${min} ký tự`, { newPassword: `Mật khẩu mới cần ít nhất ${min} ký tự` });
    if (!(await this.checkPassword(personId, input.currentPassword))) throw new AppError(400, 'Mật khẩu hiện tại chưa đúng', { currentPassword: 'Mật khẩu hiện tại chưa đúng' });
    const passwordHash = await hashPassword(input.newPassword);
    await this.db.transaction(async (tx) => {
      await tx.update(t.accounts).set({ passwordHash, passwordChange: 'NONE', updatedAt: new Date() }).where(eq(t.accounts.personId, personId));
      await tx.delete(t.sessions).where(and(eq(t.sessions.personId, personId), ne(t.sessions.id, current)));
      await done(tx);
    });
  }
}

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
/** Mật khẩu tạm dễ đọc qua điện thoại: bỏ các chữ dễ nhầm. Hơn 49 bit ngẫu nhiên. */
export const temporaryPassword = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-');
export const hashPassword = (p: string) => bcrypt.hash(p, 12);
