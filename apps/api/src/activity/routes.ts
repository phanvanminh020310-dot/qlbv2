import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { ActivityQuery, ValuesQuery, type ActivityItem, type ActivityPage, type GridValues, type Me } from '@qlbs/contracts';
import { ACTIVITY_COLUMNS, SIGNIN_COLUMNS, type Reach } from '@qlbs/rules';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { activities as a, people, signIns as s } from '../db/schema/index.ts';
import { parse } from '../lib/errors.ts';
import { at, gridCols, gridOrder, gridValues, gridWhere } from '../lib/grid.ts';
import { dayStart, has, plain } from '../lib/text.ts';
import { readable } from './names.ts';

const act = at('activities'), log = at('sign_ins');
const COLS = gridCols(ACTIVITY_COLUMNS, { at: act('at'), who: act('actor_name'), area: act('area'), action: act('action'), summary: act('summary'), ip: act('ip'), device: act('device') });
const SIGN_COLS = gridCols(SIGNIN_COLUMNS, { at: log('at'), who: sql`coalesce((select x.full_name from people x where x.id = sign_ins.person_id), sign_ins.username)`, ok: log('ok'), summary: sql`case when sign_ins.ok then 'Đăng nhập' else coalesce(nullif(sign_ins.reason, ''), 'Đăng nhập không thành công') end`, ip: log('ip'), device: log('device') });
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
  /** Bảng này lớn mãi nên không đếm từng dòng mỗi lần mở trang: đã lớn thì dùng số ước tính của cơ sở dữ liệu. */
  const rowsIn = async <T>(q: SQL) => ((await db.execute(q)) as unknown as { rows: T[] }).rows;
  const roughly = async () => { const [r] = await rowsIn<{ n: number }>(sql`select reltuples::int8::int n from pg_class where oid = 'activities'::regclass`); return r && r.n > 50_000 ? r.n : db.$count(a); };
  /** Nhảy theo chỉ mục từng phân hệ thay vì đọc cả bảng. */
  const areasUsed = async () => (await rowsIn<{ area: string }>(sql`with recursive k as ((select area from activities order by area limit 1) union all select (select x.area from activities x where x.area > k.area order by x.area limit 1) from k where k.area is not null) select area from k where area is not null`)).map((r) => r.area);
  /** Phạm vi khoa thì chỉ xem được việc do người của khoa mình làm. */
  const scope = (reach: Reach, me: number, col: AnyPgColumn) => reach === 'ALL' ? undefined : reach.length ? inArray(col, db.select({ id: people.id }).from(people).where(inArray(people.unitId, reach))) : eq(col, me);
  const range = (col: AnyPgColumn, from?: string, to?: string): (SQL | undefined)[] => [from ? gte(col, dayStart(from)) : undefined, to ? lt(col, dayStart(to, 1)) : undefined];

  const signWhere = (me: Me, q: ActivityQuery, col = '') => and(scope(me.access['audit.view']!, me.id, s.personId), ...range(s.at, q.from, q.to), q.q ? or(sql`position(${plain(q.q)} in lower(${s.username})) > 0`, has(people.search, q.q), sql`position(${q.q} in ${s.ip}) > 0`) : undefined, gridWhere(SIGN_COLS, q.filter, col));
  const actWhere = (me: Me, q: ActivityQuery, col = '') => and(scope(me.access['audit.view']!, me.id, a.actorId), ...range(a.at, q.from, q.to), q.area ? eq(a.area, q.area) : undefined, q.q ? has(a.search, q.q) : undefined, gridWhere(COLS, q.filter, col));
  app.get('/api/activities/values', { preHandler: need('audit.view') }, async (req): Promise<GridValues> => {
    const v = parse(ValuesQuery, req.query), q = parse(ActivityQuery, req.query), { me } = sessionOf(req);
    return q.kind === 'dang-nhap' ? gridValues(SIGN_COLS, v.col, v.find, (sel) => db.select(sel).from(s).leftJoin(people, eq(people.id, s.personId)), signWhere(me, q, v.col)) : gridValues(COLS, v.col, v.find, (sel) => db.select(sel).from(a), actWhere(me, q, v.col));
  });
  app.get('/api/activities', { preHandler: need('audit.view') }, async (req): Promise<ActivityPage> => {
    const q = parse(ActivityQuery, req.query), { me } = sessionOf(req), SIZE = q.pageSize, offset = (q.page - 1) * SIZE;
    if (q.kind === 'dang-nhap') {
      const where = signWhere(me, q);
      const [[n], rows] = await Promise.all([db.select({ n: count() }).from(s).leftJoin(people, eq(people.id, s.personId)).where(where),
        db.select({ l: s, name: people.fullName }).from(s).leftJoin(people, eq(people.id, s.personId)).where(where).orderBy(...gridOrder(SIGN_COLS, q.order, [desc(s.at), desc(s.id)])).limit(SIZE).offset(offset)]);
      return { total: n?.n ?? 0, page: q.page, pageSize: SIZE, areas: [], items: rows.map(({ l, name }) => ({ id: l.id, at: l.at.toISOString(), who: name || l.username, area: 'account', action: l.ok ? 'SIGN_IN' : 'SIGN_IN_FAILED', summary: l.ok ? 'Đăng nhập' : l.reason || 'Đăng nhập không thành công', ip: l.ip, device: l.device, ok: l.ok, changes: [] })) };
    }
    const where = actWhere(me, q);
    const [n, rows, areas] = await Promise.all([where ? db.$count(a, where) : roughly(), db.select().from(a).where(where).orderBy(...gridOrder(COLS, q.order, [desc(a.at), desc(a.id)])).limit(SIZE).offset(offset), areasUsed()]);
    return { total: n, page: q.page, pageSize: SIZE, areas, items: (await readable(db, rows)).map((r) => ({ id: r.id, at: r.at.toISOString(), who: r.actorName, area: r.area, action: r.action, summary: r.summary, ip: r.ip, device: r.device, ok: !/FAIL|DENIED/.test(r.action), changes: changes(r.before, r.after) })) };
  });
}
