import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { ActivityQuery, type ActivityItem, type ActivityPage } from '@qlbs/contracts';
import type { Reach } from '@qlbs/rules';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { activities as a, people, signIns as s } from '../db/schema/index.ts';
import { parse } from '../lib/errors.ts';
import { dayStart, has, plain } from '../lib/text.ts';
import { readable } from './names.ts';

const SIZE = 50;
const SECRET = /password|secret|token|pin$|hash|cipher|vector|embedding|template|signature|image|logo|avatar|photo/i;
const show = (k: string, v: unknown) => v === null || v === undefined || v === '' ? '' : typeof v === 'boolean' ? (v ? 'có' : 'không') : SECRET.test(k) ? '(đã ẩn)'
  : (Array.isArray(v) && v.every((x) => typeof x !== 'object') ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v, (key, x: unknown) => (key && SECRET.test(key) ? '(đã ẩn)' : x)) : String(v)).slice(0, 500);
/** Nhật ký cũ ghi cả bản trước và sau; ở đây chỉ nêu ô khác nhau. */
export function changes(before: unknown, after: unknown): ActivityItem['changes'] {
  const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? (Array.isArray(v) ? { 'danh sách': v } : v as Record<string, unknown>) : {};
  const b = obj(before), f = obj(after);
  return [...new Set([...Object.keys(b), ...Object.keys(f)])].filter((k) => JSON.stringify(b[k] ?? null) !== JSON.stringify(f[k] ?? null)).slice(0, 40).map((k) => ({ field: k, before: show(k, b[k]), after: show(k, f[k]) }));
}

export function registerActivity(app: FastifyInstance, db: Db) {
  /** Phạm vi khoa thì chỉ xem được việc do người của khoa mình làm. */
  const scope = (reach: Reach, me: number, col: AnyPgColumn) => reach === 'ALL' ? undefined : reach.length ? inArray(col, db.select({ id: people.id }).from(people).where(inArray(people.unitId, reach))) : eq(col, me);
  const range = (col: AnyPgColumn, from?: string, to?: string): (SQL | undefined)[] => [from ? gte(col, dayStart(from)) : undefined, to ? lt(col, dayStart(to, 1)) : undefined];

  app.get('/api/activities', { preHandler: need('audit.view') }, async (req): Promise<ActivityPage> => {
    const q = parse(ActivityQuery, req.query), { me } = sessionOf(req), reach = me.access['audit.view']!, offset = (q.page - 1) * SIZE;
    if (q.kind === 'dang-nhap') {
      const where = and(scope(reach, me.id, s.personId), ...range(s.at, q.from, q.to), q.q ? or(sql`position(${plain(q.q)} in lower(${s.username})) > 0`, has(people.search, q.q), sql`position(${q.q} in ${s.ip}) > 0`) : undefined);
      const [[n], rows] = await Promise.all([db.select({ n: count() }).from(s).leftJoin(people, eq(people.id, s.personId)).where(where),
        db.select({ l: s, name: people.fullName }).from(s).leftJoin(people, eq(people.id, s.personId)).where(where).orderBy(desc(s.at), desc(s.id)).limit(SIZE).offset(offset)]);
      return { total: n?.n ?? 0, page: q.page, pageSize: SIZE, areas: [], items: rows.map(({ l, name }) => ({ id: l.id, at: l.at.toISOString(), who: name || l.username, area: 'account', action: l.ok ? 'SIGN_IN' : 'SIGN_IN_FAILED', summary: l.ok ? 'Đăng nhập' : l.reason || 'Đăng nhập không thành công', ip: l.ip, device: l.device, ok: l.ok, changes: [] })) };
    }
    const where = and(scope(reach, me.id, a.actorId), ...range(a.at, q.from, q.to), q.area ? eq(a.area, q.area) : undefined, q.q ? has(a.search, q.q) : undefined);
    const [[n], rows, areas] = await Promise.all([db.select({ n: count() }).from(a).where(where), db.select().from(a).where(where).orderBy(desc(a.at), desc(a.id)).limit(SIZE).offset(offset), db.selectDistinct({ m: a.area }).from(a).orderBy(a.area)]);
    return { total: n?.n ?? 0, page: q.page, pageSize: SIZE, areas: areas.map((m) => m.m), items: (await readable(db, rows)).map((r) => ({ id: r.id, at: r.at.toISOString(), who: r.actorName, area: r.area, action: r.action, summary: r.summary, ip: r.ip, device: r.device, ok: !/FAIL|DENIED/.test(r.action), changes: changes(r.before, r.after) })) };
  });
}
