/** Xem bảng tháng, bảng của chính mình, tình hình các đơn vị; nộp và khoá bảng. */
import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Month, MonthAction, type Me, type MyMonth, type TimeLogItem, type TimeSheet, type TimeUnit } from '@qlbs/contracts';
import { addMonths, monthDays, today } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { AppError, parse } from '../lib/errors.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import { can, canIn } from '../lib/reach.ts';
import type { Settings } from '../settings/service.ts';
import { monthGate } from './marks.ts';
import { codeItem, columnItem, contextOf, daysOf, rowsOf, rulesOf, stateOf, valuesLocked, type Reader, type Context } from './store.ts';

const { timeMarks: m, timeMonths, units, people: p, personUnits: pu, activities } = t;
const unitName = sql<string>`coalesce(nullif(${units.shortName}, ''), ${units.name})`, label = (month: string) => `${month.slice(5)}/${month.slice(0, 4)}`;
export const mayView = (me: Me, unitId: number) => canIn(me, 'time.view', unitId) || canIn(me, 'time.edit', unitId);
const live = async (db: Reader, x: Context, unitId: number, month: string) => ({ days: daysOf(month, x), codes: x.setup.codes.map(codeItem), columns: x.setup.columns.map(columnItem), rows: await rowsOf(db, x, unitId, month) });

export async function sheetOf(db: Db, conf: Settings, me: Me, unitId: number, month: string): Promise<TimeSheet> {
  const [unit] = await db.select({ id: units.id, name: units.name }).from(units).where(eq(units.id, unitId)); if (!unit || !mayView(me, unitId)) throw new AppError(404, 'Không tìm thấy đơn vị này');
  const rules = await rulesOf(conf), s = await stateOf(db, unitId, month), body = s?.frozen ?? await live(db, await contextOf(db, rules), unitId, month), [by] = s?.by ? await db.select({ n: p.fullName }).from(p).where(eq(p.id, s.by)) : [], state = s?.state ?? 'OPEN', setup = can(me, 'time.setup');
  return { month, unit, today: today(), ...body, days: body.days.map((d) => ({ ...d, locked: state === 'LOCKED' || (d.locked && !setup) })), state, stateBy: by?.n ?? '', stateAt: s?.at.toISOString() ?? null, stateNote: s?.note ?? '', showType: rules.showType, countTitle: rules.countTitle, canEdit: canIn(me, 'time.edit', unitId) && state !== 'LOCKED' && (state === 'OPEN' || setup), canClose: can(me, 'time.close'), valuesLocked: state === 'LOCKED' || (valuesLocked(month, rules) && !setup) };
}
export function registerTimeMonths(app: FastifyInstance, db: Db, conf: Settings) {
  const Q = z.object({ unitId: z.coerce.number().int().positive(), month: Month }), M = z.object({ month: Month }), see = { preHandler: need('time.view', 'time.edit') };
  app.get('/api/time/sheet', see, async (req): Promise<TimeSheet> => { const q = parse(Q, req.query); return sheetOf(db, conf, sessionOf(req).me, q.unitId, q.month); });

  app.get('/api/time/units', see, async (req): Promise<TimeUnit[]> => {
    const { month } = parse(M, req.query), { me } = sessionOf(req), from = `${month}-01`, to = `${addMonths(month, 1)}-01`, list = (await db.select({ id: units.id, name: units.name }).from(units).where(and(isNull(units.deletedAt), eq(units.active, true))).orderBy(asc(units.sortOrder), asc(units.name))).filter((u) => mayView(me, u.id)); if (!list.length) return [];
    const inMonth = and(gte(m.day, from), lt(m.day, to)), [staff, moves, marks, last, states] = await Promise.all([
      db.select({ id: p.id, unitId: p.unitId }).from(p).where(and(isNull(p.deletedAt), or(eq(p.active, true), inArray(p.id, db.select({ x: t.personLeaves.personId }).from(t.personLeaves).where(gte(t.personLeaves.lastDay, from)))))), db.select().from(pu).where(lt(pu.fromDay, to)).orderBy(asc(pu.personId), asc(pu.fromDay)),
      db.select({ unitId: m.unitId, people: sql<number>`count(distinct ${m.personId})::int`, n: sql<number>`count(distinct (${m.personId}, ${m.day}))::int` }).from(m).where(inMonth).groupBy(m.unitId), db.selectDistinctOn([m.unitId], { unitId: m.unitId, at: m.at, by: p.fullName }).from(m).leftJoin(p, eq(p.id, m.by)).where(inMonth).orderBy(m.unitId, desc(m.at)), db.select({ unitId: timeMonths.unitId, state: timeMonths.state }).from(timeMonths).where(eq(timeMonths.month, month))]);
    // Ai đã có mốc chuyển đơn vị thì tính theo mốc; ai chưa có mốc nào thì theo đơn vị hiện tại.
    const later = new Set((await db.selectDistinct({ id: pu.personId }).from(pu).where(gte(pu.fromDay, to))).map((x) => x.id)), hist = new Map<number, typeof moves>(); for (const x of moves) { const l = hist.get(x.personId); if (l) l.push(x); else hist.set(x.personId, [x]); }
    const total = new Map<number, number>(); for (const s of staff) { const h = hist.get(s.id), at = h ? new Set(h.filter((_, i) => (h[i + 1]?.fromDay ?? '9999') > from).map((x) => x.unitId)) : later.has(s.id) || !s.unitId ? new Set<number>() : new Set([s.unitId]); for (const u of at) total.set(u, (total.get(u) ?? 0) + 1); }
    const M1 = new Map(marks.map((x) => [x.unitId, x])), L = new Map(last.map((x) => [x.unitId, x])), S = new Map(states.map((x) => [x.unitId, x.state]));
    return list.map((u) => ({ id: u.id, name: u.name, people: total.get(u.id) ?? 0, marked: M1.get(u.id)?.people ?? 0, marks: M1.get(u.id)?.n ?? 0, lastAt: L.get(u.id)?.at.toISOString() ?? null, lastBy: L.get(u.id)?.by ?? '', state: S.get(u.id) ?? 'OPEN', canEdit: canIn(me, 'time.edit', u.id) })).filter((u) => u.people || u.marked || u.state !== 'OPEN');
  });

  app.get('/api/time/me', async (req): Promise<MyMonth> => {
    const { month } = parse(M, req.query), { me } = sessionOf(req), rules = await rulesOf(conf), x = await contextOf(db, rules), days = monthDays(month), from = days[0]!, to = days.at(-1)!;
    const at = new Set([...(await db.selectDistinct({ u: m.unitId }).from(m).where(and(eq(m.personId, me.id), gte(m.day, from), lte(m.day, to)))).map((r) => r.u), ...(await db.select({ u: pu.unitId }).from(pu).where(and(eq(pu.personId, me.id), lte(pu.fromDay, to)))).map((r) => r.u), ...(me.unitId ? [me.unitId] : [])]);
    const names = new Map((at.size ? await db.select({ id: units.id, n: unitName }).from(units).where(inArray(units.id, [...at])) : []).map((u) => [u.id, u.n])), parts: MyMonth['parts'] = [];
    for (const u of at) { const s = await stateOf(db, u, month), row = s?.frozen ? s.frozen.rows.find((r) => r.id === me.id) : (await rowsOf(db, x, u, month, [me.id]))[0]; if (row) parts.push({ unit: names.get(u) ?? '', state: s?.state ?? 'OPEN', row }); }
    return { month, days: daysOf(month, x), codes: x.setup.codes.map(codeItem), columns: x.setup.columns.map(columnItem), parts };
  });

  app.get('/api/time/log', see, async (req): Promise<TimeLogItem[]> => {
    const q = parse(Q, req.query); if (!mayView(sessionOf(req).me, q.unitId)) throw new AppError(404, 'Không tìm thấy đơn vị này');
    return (await db.select().from(activities).where(and(eq(activities.entity, 'time_month'), eq(activities.entityId, `${q.unitId}:${q.month}`))).orderBy(desc(activities.id)).limit(200)).map((x) => ({ id: x.id, at: x.at.toISOString(), who: x.actorName, summary: x.summary }));
  });

  app.post('/api/time/months', see, async (req) => {
    const v = parse(MonthAction, req.body), { me } = sessionOf(req), own = v.action === 'send' || v.action === 'withdraw', ids = [...new Set(v.unitIds)].sort((a, b) => a - b), rules = await rulesOf(conf);
    if (!own && !can(me, 'time.close')) throw new AppError(403, 'Bạn không có quyền khoá, trả bảng chấm công'); if (own && !ids.every((u) => canIn(me, 'time.edit', u))) throw new AppError(403, 'Bạn không được chấm công cho đơn vị này');
    if ((v.action === 'return' || v.action === 'unlock') && !v.reason) throw new AppError(400, 'Hãy ghi lý do', { reason: 'Ghi lý do' });
    const FROM = { send: ['OPEN'], withdraw: ['SENT'], return: ['SENT'], lock: ['OPEN', 'SENT'], unlock: ['LOCKED'] }[v.action], TO = { send: 'SENT', withdraw: 'OPEN', return: 'OPEN', lock: 'LOCKED', unlock: 'OPEN' } as const, WORD = { send: 'Nộp', withdraw: 'Rút lại', return: 'Trả lại', lock: 'Khoá', unlock: 'Mở khoá' }[v.action];
    const done = await db.transaction(async (tx) => {
      const names = new Map((await tx.select({ id: units.id, n: units.name }).from(units).where(inArray(units.id, ids))).map((u) => [u.id, u.n])); if (names.size !== ids.length) throw new AppError(404, 'Có đơn vị không còn trong danh sách');
      for (const u of ids) await monthGate(tx, u, v.month, true);
      const x = v.action === 'lock' ? await contextOf(tx, rules) : null; let n = 0;
      for (const u of ids) {
        const state = (await stateOf(tx, u, v.month))?.state ?? 'OPEN'; if (!FROM.includes(state)) { if (ids.length > 1) continue; throw new AppError(409, `Bảng của ${names.get(u)} vừa được người khác đổi trạng thái`); }
        const vals = { state: TO[v.action], note: v.reason, by: me.id, at: new Date(), frozen: x ? await live(tx, x, u, v.month) : null };
        await tx.insert(timeMonths).values({ unitId: u, month: v.month, ...vals }).onConflictDoUpdate({ target: [timeMonths.unitId, timeMonths.month], set: vals });
        await record(tx, req, { area: 'time', action: v.action.toUpperCase(), entity: 'time_month', entityId: `${u}:${v.month}`, unitId: u, summary: `${WORD} bảng chấm công tháng ${label(v.month)} của ${names.get(u)}${v.reason ? `. Lý do: ${v.reason}` : ''}` });
        const to = v.action === 'send' ? await holdersOf(tx, 'time.close') : own ? [] : await holdersOf(tx, 'time.edit', u);
        // Người có quyền toàn viện không cần nhận thông báo của từng khoa một.
        const all = v.action === 'send' ? [] : await holdersOf(tx, 'time.edit'); await notify(tx, to.filter((i) => !all.includes(i)), { area: 'time', title: `${names.get(u)}: đã ${WORD.toLowerCase()} bảng chấm công tháng ${label(v.month)}`, body: v.reason, link: `/cham-cong?thang=${v.month}&donvi=${u}`, urgent: v.action === 'return' }, me.id); n++;
      }
      return n;
    });
    return { message: done === 1 ? `Đã ${WORD.toLowerCase()} bảng tháng ${label(v.month)}` : done ? `Đã ${WORD.toLowerCase()} ${done} bảng tháng ${label(v.month)}` : 'Không có bảng nào cần đổi' };
  });
}
