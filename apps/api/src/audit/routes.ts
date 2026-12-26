import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { AuditQuery, type AuditItem, type AuditPage, type Me } from '@qlbs/contracts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { auditLogs, loginLogs, users } from '../db/schema.ts';
import { parse } from '../lib/errors.ts';
import { has } from '../lib/text.ts';

const SIZE = 50;
const SECRET = /password$|secret|token|pin$|hash|cipher|vector|embedding|template|signature|image|logo|avatar/i;
const show = (k: string, v: unknown) => v === null || v === undefined || v === '' ? '' : typeof v === 'boolean' ? (v ? 'có' : 'không') : SECRET.test(k) ? '(đã ẩn)' : (typeof v === 'object' ? JSON.stringify(v, (key, x: unknown) => (key && SECRET.test(key) ? '(đã ẩn)' : x)) : String(v)).slice(0, 500);
/** Nhật ký cũ ghi cả bản trước và sau; ở đây chỉ nêu ô khác nhau. */
export function changes(before: unknown, after: unknown): AuditItem['changes'] {
  const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? (Array.isArray(v) ? { 'danh sách': v } : v as Record<string, unknown>) : {};
  const b = obj(before), a = obj(after);
  return [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null)).slice(0, 40).map((k) => ({ field: k, before: show(k, b[k]), after: show(k, a[k]) }));
}

export function registerAudit(app: FastifyInstance, db: Db) {
  /** Người không có phạm vi toàn viện chỉ xem được nhật ký của người thuộc phạm vi mình. */
  const scope = (me: Me, col: AnyPgColumn) => me.dataScope === 'ALL' ? undefined
    : me.dataScope === 'DEPT' && me.departmentIds.length ? inArray(col, db.select({ id: users.id }).from(users).where(inArray(users.departmentId, me.departmentIds))) : eq(col, me.id);
  const range = (col: AnyPgColumn, from?: string, to?: string): (SQL | undefined)[] => [
    from ? gte(col, new Date(`${from}T00:00:00+07:00`)) : undefined, to ? lt(col, new Date(Date.parse(`${to}T00:00:00+07:00`) + 86_400_000)) : undefined];

  app.get('/api/audit', { preHandler: need('audit.log.view') }, async (req): Promise<AuditPage> => {
    const q = parse(AuditQuery, req.query), { me } = sessionOf(req), offset = (q.page - 1) * SIZE;
    if (q.kind === 'dang-nhap') {
      const where = and(scope(me, loginLogs.userId), ...range(loginLogs.createdAt, q.from, q.to), q.q ? or(has(loginLogs.username, q.q), has(users.fullName, q.q), has(loginLogs.ip, q.q)) : undefined);
      const [n] = await db.select({ n: count() }).from(loginLogs).leftJoin(users, eq(users.id, loginLogs.userId)).where(where);
      const rows = await db.select({ l: loginLogs, name: users.fullName }).from(loginLogs).leftJoin(users, eq(users.id, loginLogs.userId)).where(where).orderBy(desc(loginLogs.createdAt), desc(loginLogs.id)).limit(SIZE).offset(offset);
      return { total: n?.n ?? 0, page: q.page, pageSize: SIZE, modules: [], items: rows.map(({ l, name }) => ({ id: l.id, at: l.createdAt.toISOString(), who: name ?? '', username: l.username, module: 'AUTH', action: l.success ? 'LOGIN' : 'LOGIN_FAILED', description: l.success ? 'Đăng nhập' : l.reason || 'Đăng nhập không thành công', ip: l.ip, userAgent: l.userAgent, ok: l.success, changes: [] })) };
    }
    const where = and(scope(me, auditLogs.userId), ...range(auditLogs.createdAt, q.from, q.to), q.module ? eq(auditLogs.module, q.module) : undefined,
      q.q ? or(has(auditLogs.description, q.q), has(auditLogs.fullName, q.q), has(auditLogs.username, q.q)) : undefined);
    const [n] = await db.select({ n: count() }).from(auditLogs).where(where);
    const rows = await db.select().from(auditLogs).where(where).orderBy(desc(auditLogs.createdAt), desc(auditLogs.id)).limit(SIZE).offset(offset);
    const modules = await db.selectDistinct({ m: auditLogs.module }).from(auditLogs).orderBy(sql`1`);
    return { total: n?.n ?? 0, page: q.page, pageSize: SIZE, modules: modules.map((m) => m.m), items: rows.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), who: r.fullName, username: r.username, module: r.module, action: r.action, description: r.description, ip: r.ip, userAgent: r.userAgent, ok: !/FAIL|DENIED/.test(r.action), changes: changes(r.beforeData, r.afterData) })) };
  });
}
