/** Vắng mặt: nghỉ, ốm, học, công tác. Khai một chỗ, lịch khám tự biết và xử lý luôn ca bị ảnh hưởng. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, eq, gte, inArray, isNull, lte, or, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { AwayDecision, AwayInput, AwayQuery, type AwayBoard, type AwayClash, type AwayItem, type Me } from '@qlbs/contracts';
import { addDays, awayHits, daysBetween, dmyy, isLocked, type Away, type DutyLimits } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import { can, canIn } from '../lib/reach.ts';
import type { Settings } from '../settings/service.ts';
import { askReplace } from './changes.ts';
import { applyEdit, dutiesOf, editText, limitsOf, lockWeek, mayArrange, peopleBy, unitShort, type FullPerson, type FullPost } from './store.ts';
import { tell } from './weeks.ts';

const { absences: s, people, units, catalogItems } = t;
export const AWAY_LABEL = { LEAVE: 'Nghỉ phép', SICK: 'Nghỉ ốm', STUDY: 'Đi học', TRIP: 'Công tác', OTHER: 'Vắng lý do khác' };
const PART = { DAY: 'cả ngày', MORNING: 'buổi sáng', AFTERNOON: 'buổi chiều', EVENING: 'buổi tối' };
type Row = typeof s.$inferSelect;
type Vals = Pick<Row, 'kind' | 'fromDay' | 'toDay' | 'part' | 'weekdays' | 'note'>;
const awayText = (v: Vals) => `${AWAY_LABEL[v.kind].toLowerCase()} ${PART[v.part]} ${v.fromDay === v.toDay ? `ngày ${dmyy(v.fromDay)}` : `từ ${dmyy(v.fromDay)} đến ${dmyy(v.toDay)}`}`;
const toAway = (v: Vals): Away => ({ from: v.fromDay, to: v.toDay, part: v.part, study: v.kind === 'STUDY', weekdays: v.weekdays });
const vals = (v: AwayInput): Vals => ({ kind: v.kind, fromDay: v.fromDay, toDay: v.toDay, part: v.part, weekdays: v.fromDay === v.toDay ? [] : [...new Set(v.weekdays)].sort(), note: v.note });
type Replace = NonNullable<AwayInput['replace']>;

export function registerAway(app: FastifyInstance, db: Db, conf: Settings) {
  const item = (me: Me, r: Row, by = ''): AwayItem => { const edit = canIn(me, 'away.edit', r.unitId); return { id: r.id, personId: r.personId, unitId: r.unitId, kind: r.kind, fromDay: r.fromDay, toDay: r.toDay, part: r.part, weekdays: r.weekdays, note: r.note, state: r.state, answer: r.answer, by, canEdit: edit ? r.state !== 'CANCELLED' : r.personId === me.id && r.state === 'WAIT', canDecide: edit && r.state === 'WAIT', updatedAt: r.updatedAt.toISOString() }; };
  /** Ca khám sắp tới nằm trong thời gian vắng. Đi học không tính vì bệnh viện vẫn cho vừa học vừa khám. */
  async function clashes(tx: Pick<Db, 'select'>, v: Vals, ids: number[]): Promise<{ post: FullPost; personId: number }[]> {
    if (v.kind === 'STUDY') return [];
    const rows = await dutiesOf(tx, ids, addDays(v.fromDay, -1), v.toDay), now = Date.now();
    return [...rows].flatMap(([personId, posts]) => posts.filter((p) => p.end > now && awayHits(toAway(v), p)).map((post) => ({ post, personId }))).sort((x, y) => x.post.start - y.post.start || x.personId - y.personId);
  }
  /** Bỏ người vắng khỏi lịch và xếp người thay. Phần nào mình không có quyền sửa thì tự thành yêu cầu gửi người điều hành. */
  async function settle(tx: Tx, req: FastifyRequest, v: Vals, who: FullPerson[], replace: Replace | undefined, limits: DutyLimits) {
    const { me } = sessionOf(req), hit = await clashes(tx, v, who.map((x) => x.id)); if (!hit.length) return '';
    const plan = new Map((replace ?? []).map((x) => [`${x.postId}|${x.personId}`, x.byId])), open = hit.filter((x) => !plan.has(`${x.post.id}|${x.personId}`));
    if (open.length) throw new AppError(409, `Còn ${open.length} ca khám trong thời gian vắng. Hãy chọn người thay hoặc để trống.`, { clash: String(open.length) });
    let done = 0, asked = 0;
    for (const id of [...new Set(hit.map((x) => x.post.weekId))].sort((x, y) => x - y)) {
      const week = await lockWeek(tx, id), rows = hit.filter((x) => x.post.weekId === id), subs = new Map((await peopleBy(tx, rows.map((x) => plan.get(`${x.post.id}|${x.personId}`) ?? 0).filter(Boolean))).map((x) => [x.id, x]));
      const free: typeof rows = [];
      for (const x of rows) {
        const out = who.find((p) => p.id === x.personId)!, byId = plan.get(`${x.post.id}|${x.personId}`) ?? null, ok = me.access['duty.run'] !== undefined || (!isLocked(week) && x.post.start > Date.now() && mayArrange(me, out.unitId) && (!byId || mayArrange(me, subs.get(byId)?.unitId ?? null)));
        if (ok) free.push(x); else { await askReplace(tx, { week, post: x.post, out, inId: byId, askerId: me.id, asker: me.fullName, reason: `${AWAY_LABEL[v.kind]}${v.note ? `: ${v.note}` : ''}`, urgent: x.post.start - Date.now() < 2 * 86_400_000 }); asked++; }
      }
      if (!free.length) continue;
      const slots = free.map((x) => ({ postId: x.post.id, personId: x.personId })), res = await applyEdit(tx, limits, { remove: slots, add: slots.flatMap((x) => { const by = plan.get(`${x.postId}|${x.personId}`); return by ? [{ postId: x.postId, personId: by }] : []; }), source: 'REPLACED', note: AWAY_LABEL[v.kind], by: me.id }), text = editText(res);
      await record(tx, req, { area: 'duty', action: 'REPLACE', entity: 'duty_week', entityId: id, summary: `${text.charAt(0).toUpperCase()}${text.slice(1)}. Lý do: ${AWAY_LABEL[v.kind]}`, unitId: who[0]?.unitId }); await tell(tx, week, res, me.id, AWAY_LABEL[v.kind]); done += free.length;
    }
    return [done ? `đã xử lý ${done} ca khám` : '', asked ? `đã gửi ${asked} yêu cầu người thay` : ''].filter(Boolean).join(', ');
  }
  async function same(tx: Tx, v: Vals, ids: number[], except = 0) {
    const rows = await tx.select({ p: s.personId, name: people.fullName, id: s.id, weekdays: s.weekdays }).from(s).innerJoin(people, eq(people.id, s.personId)).where(and(inArray(s.personId, ids), inArray(s.state, ['OK', 'WAIT']), eq(s.kind, v.kind), eq(s.part, v.part), lte(s.fromDay, v.fromDay), gte(s.toDay, v.toDay))), hit = rows.find((r) => r.id !== except && (!r.weekdays.length || r.weekdays.join() === v.weekdays.join()));
    if (hit) throw new AppError(409, `${hit.name} đã có mục này rồi`, { personIds: `${hit.name} đã có mục này rồi` });
  }
  const load = async (tx: Tx, id: number) => { const [r] = await tx.select().from(s).where(eq(s.id, id)).for('update'); if (!r) throw new AppError(404, 'Không tìm thấy mục này'); return r; };

  app.get('/api/away', async (req): Promise<AwayBoard> => {
    const q = parse(AwayQuery, req.query), { me } = sessionOf(req); if (q.from > q.to || daysBetween(q.from, q.to).length > 62) throw new AppError(400, 'Chỉ xem được tối đa 62 ngày một lần');
    const reach = me.access['away.edit'] === 'ALL' || me.access['duty.run'] !== undefined ? 'ALL' as const : [...new Set([...(me.access['away.edit'] ?? []) as number[], ...(me.access['duty.arrange'] ?? []) as number[]])];
    const list = await db.select({ id: units.id, name: unitShort }).from(units).where(and(isNull(units.deletedAt), eq(units.active, true), reach === 'ALL' ? undefined : inArray(units.id, reach.length ? reach : [0]))).orderBy(asc(units.sortOrder), asc(units.name)), unitId = q.unitId && list.some((u) => u.id === q.unitId) ? q.unitId : undefined;
    const inScope = (): SQL | undefined => unitId ? eq(people.unitId, unitId) : reach === 'ALL' ? undefined : reach.length ? or(inArray(people.unitId, reach), eq(people.id, me.id)) : eq(people.id, me.id);
    const range = and(lte(s.fromDay, q.to), gte(s.toDay, q.from)), rows = await db.select({ s, who: people.fullName, unit: unitShort }).from(s).innerJoin(people, eq(people.id, s.personId)).leftJoin(units, eq(units.id, s.unitId)).where(and(inScope(), or(and(range, inArray(s.state, ['OK', 'WAIT'])), and(eq(s.state, 'WAIT'), gte(s.toDay, q.from))))).orderBy(asc(s.fromDay), asc(s.id));
    const shown = [...new Set(rows.map((r) => r.s.personId))], staff = await db.select({ id: people.id, name: people.fullName, profession: catalogItems.name, unitId: people.unitId, unit: unitShort }).from(people).leftJoin(units, eq(units.id, people.unitId)).leftJoin(catalogItems, eq(catalogItems.id, people.professionId)).where(and(inScope(), or(and(eq(people.active, true), isNull(people.deletedAt)), shown.length ? inArray(people.id, shown) : undefined))).orderBy(asc(units.sortOrder), asc(units.name), asc(people.fullName));
    const by = new Map((await db.select({ id: people.id, n: people.fullName }).from(people).where(inArray(people.id, [0, ...new Set(rows.map((r) => r.s.createdBy ?? 0))]))).map((x) => [x.id, x.n]));
    return { canEdit: can(me, 'away.edit'), units: list, people: staff.map((x) => ({ ...x, profession: x.profession ?? '', unitId: x.unitId ?? 0, unit: x.unit })), items: rows.filter((r) => r.s.fromDay <= q.to).map((r) => item(me, r.s, by.get(r.s.createdBy ?? 0))), waiting: rows.filter((r) => r.s.state === 'WAIT').map((r) => ({ ...item(me, r.s, by.get(r.s.createdBy ?? 0)), person: r.who, unit: r.unit })) };
  });
  app.post('/api/away/clashes', async (req): Promise<AwayClash[]> => {
    const v = parse(AwayInput, req.body), { me } = sessionOf(req), who = new Map((await peopleBy(db, v.personIds)).map((x) => [x.id, x])); for (const x of who.values()) if (x.id !== me.id && !canIn(me, 'away.edit', x.unitId)) throw new AppError(403, `${x.name} ngoài phạm vi của bạn`);
    const hit = await clashes(db, vals(v), v.personIds), weeks = new Map((hit.length ? await db.select().from(t.dutyWeeks).where(inArray(t.dutyWeeks.id, hit.map((x) => x.post.weekId))) : []).map((w) => [w.id, w]));
    return hit.map(({ post, personId }) => ({ postId: post.id, personId, person: who.get(personId)?.name ?? '', day: post.day, room: post.roomCode, shift: post.shiftName, locked: isLocked(weeks.get(post.weekId)!) }));
  });
  app.post('/api/away', async (req, reply) => {
    const v = parse(AwayInput, req.body), { me } = sessionOf(req), x = vals(v), limits = await limitsOf(conf), ids = [...new Set(v.personIds)]; if (daysBetween(v.fromDay, v.toDay).length > 366) throw new AppError(400, 'Mỗi lần khai tối đa một năm', { toDay: 'Tối đa một năm' });
    const message = await db.transaction(async (tx) => {
      const who = await peopleBy(tx, ids); if (who.length !== ids.length) throw new AppError(404, 'Có người không còn trong danh sách');
      const direct = who.every((p) => canIn(me, 'away.edit', p.unitId)); if (!direct && !(ids.length === 1 && ids[0] === me.id)) throw new AppError(403, 'Có người ngoài phạm vi của bạn'); await same(tx, x, ids);
      const rows = await tx.insert(s).values(who.map((p) => ({ ...x, personId: p.id, unitId: p.unitId, state: direct ? 'OK' as const : 'WAIT' as const, createdBy: me.id }))).returning({ id: s.id }), names = who.length > 5 ? `${who.length} người` : who.map((p) => p.name).join(', ');
      await record(tx, req, { area: 'away', action: 'CREATE', entity: 'absence', entityId: rows[0]!.id, summary: `${names}: ${awayText(x)}${x.note ? ` (${x.note})` : ''}`, unitId: who[0]!.unitId });
      if (!direct) { await notify(tx, await holdersOf(tx, 'away.edit', who[0]!.unitId), { area: 'away', title: `${me.fullName} xin ${awayText(x)}`, body: x.note, link: '/lich-kham/vang-mat' }, me.id); return 'Đã gửi. Chờ khoa duyệt.'; }
      const more = await settle(tx, req, x, who, v.replace, limits); await notify(tx, ids, { area: 'away', title: `Đã ghi bạn ${awayText(x)}`, body: x.note, link: '/lich-kham/vang-mat' }, me.id); return `Đã lưu${more ? `, ${more}` : ''}`;
    });
    return reply.status(201).send({ message });
  });
  app.put('/api/away/:id', async (req) => {
    const id = idOf(req), v = parse(AwayInput, req.body), { me } = sessionOf(req), x = vals(v), limits = await limitsOf(conf);
    const message = await db.transaction(async (tx) => {
      const r = await load(tx, id); if (!item(me, r).canEdit) throw new AppError(403, 'Bạn không sửa được mục này'); assertFresh(r, v.updatedAt); const old: Vals = { kind: r.kind, fromDay: r.fromDay, toDay: r.toDay, part: r.part, weekdays: r.weekdays, note: r.note }, d = diff(old, x); if (!d.changed) return 'Không có gì thay đổi';
      await same(tx, x, [r.personId], id); await tx.update(s).set({ ...x, updatedAt: new Date() }).where(eq(s.id, id)); const who = await peopleBy(tx, [r.personId]);
      await record(tx, req, { area: 'away', action: 'UPDATE', entity: 'absence', entityId: id, summary: `Sửa vắng mặt của ${who[0]!.name}: ${awayText(x)}`, before: d.before, after: d.after, unitId: r.unitId }); const more = r.state === 'OK' ? await settle(tx, req, x, who, v.replace, limits) : ''; return `Đã lưu${more ? `, ${more}` : ''}`;
    });
    return { message };
  });
  app.post('/api/away/:id/decision', async (req) => {
    const id = idOf(req), v = parse(AwayDecision, req.body), { me } = sessionOf(req), limits = await limitsOf(conf);
    const message = await db.transaction(async (tx) => {
      const r = await load(tx, id), i = item(me, r), who = await peopleBy(tx, [r.personId]), name = who[0]!.name, now = new Date(), log = (action: string, text: string) => record(tx, req, { area: 'away', action, entity: 'absence', entityId: id, summary: `${text} ${name}: ${awayText(r)}${v.answer ? `. Lý do: ${v.answer}` : ''}`, unitId: r.unitId });
      if (v.action === 'cancel') { if (!i.canEdit) throw new AppError(403, 'Bạn không bỏ được mục này'); await tx.update(s).set({ state: 'CANCELLED', decidedBy: me.id, decidedAt: now, answer: v.answer, updatedAt: now }).where(eq(s.id, id)); await log('CANCEL', 'Bỏ vắng mặt của'); await notify(tx, [r.personId], { area: 'away', title: `Đã bỏ mục ${awayText(r)}`, body: v.answer, link: '/lich-kham/vang-mat' }, me.id); return 'Đã bỏ'; }
      if (r.state !== 'WAIT') throw new AppError(409, 'Mục này đã được xử lý'); if (!i.canDecide) throw new AppError(403, 'Bạn không duyệt được mục này'); if (v.action === 'reject' && !v.answer) throw new AppError(400, 'Hãy ghi lý do', { answer: 'Ghi lý do' });
      const ok = v.action === 'approve'; await tx.update(s).set({ state: ok ? 'OK' : 'REJECTED', decidedBy: me.id, decidedAt: now, answer: v.answer, updatedAt: now }).where(eq(s.id, id)); await log(ok ? 'APPROVE' : 'REJECT', ok ? 'Duyệt vắng mặt của' : 'Không duyệt vắng mặt của');
      const more = ok ? await settle(tx, req, r, who, v.replace, limits) : ''; await notify(tx, [r.personId], { area: 'away', title: `${ok ? 'Đã duyệt' : 'Không duyệt'}: ${awayText(r)}`, body: v.answer, link: '/lich-kham/vang-mat', urgent: !ok }, me.id); return `${ok ? 'Đã duyệt' : 'Đã từ chối'}${more ? `, ${more}` : ''}`;
    });
    return { message };
  });
  app.get('/api/away/:id/clashes', async (req) => { const id = idOf(req), { me } = sessionOf(req), [r] = await db.select().from(s).where(eq(s.id, id)); if (!r || (!canIn(me, 'away.edit', r.unitId) && r.personId !== me.id)) throw new AppError(404, 'Không tìm thấy mục này'); parse(z.object({}).loose(), req.query); const [p] = await peopleBy(db, [r.personId]); return (await clashes(db, r, [r.personId])).map(({ post, personId }): AwayClash => ({ postId: post.id, personId, person: p!.name, day: post.day, room: post.roomCode, shift: post.shiftName, locked: false })); });
}
