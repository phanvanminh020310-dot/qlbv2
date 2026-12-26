/** Đăng ký lịch học. Chỉ để in trên lịch khám và nhắc người xếp lịch; công thì chấm ở bảng công. */
import type { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, inArray, isNull, lte, or, type SQL } from 'drizzle-orm';
import { StudyDecision, StudyInput, StudyQuery, type Me, type StudyBoard, type StudyItem } from '@qlbs/contracts';
import { daysBetween, dmyy } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import { can, canIn } from '../lib/reach.ts';
import { peopleBy, unitShort } from './store.ts';

const { absences: s, people, units, catalogItems } = t;
const PART = { DAY: 'cả ngày', MORNING: 'buổi sáng', AFTERNOON: 'buổi chiều', EVENING: 'buổi tối' };
type Row = typeof s.$inferSelect;
type Vals = Pick<Row, 'fromDay' | 'toDay' | 'part' | 'weekdays' | 'note'>;
const studyText = (v: Vals) => `học ${PART[v.part]} ${v.fromDay === v.toDay ? `ngày ${dmyy(v.fromDay)}` : `từ ${dmyy(v.fromDay)} đến ${dmyy(v.toDay)}`}`;
const vals = (v: StudyInput): Vals => ({ fromDay: v.fromDay, toDay: v.toDay, part: v.part, weekdays: v.fromDay === v.toDay ? [] : [...new Set(v.weekdays)].sort(), note: v.note });

export function registerStudy(app: FastifyInstance, db: Db) {
  const item = (me: Me, r: Row, by = ''): StudyItem => { const edit = canIn(me, 'away.edit', r.unitId); return { id: r.id, personId: r.personId, unitId: r.unitId, fromDay: r.fromDay, toDay: r.toDay, part: r.part, weekdays: r.weekdays, note: r.note, state: r.state, answer: r.answer, by, canEdit: edit ? r.state !== 'CANCELLED' : r.personId === me.id && r.state === 'WAIT', canDecide: edit && r.state === 'WAIT', updatedAt: r.updatedAt.toISOString() }; };
  async function same(tx: Tx, v: Vals, ids: number[], except = 0) {
    const rows = await tx.select({ p: s.personId, name: people.fullName, id: s.id, weekdays: s.weekdays }).from(s).innerJoin(people, eq(people.id, s.personId)).where(and(inArray(s.personId, ids), inArray(s.state, ['OK', 'WAIT']), eq(s.kind, 'STUDY'), eq(s.part, v.part), lte(s.fromDay, v.fromDay), gte(s.toDay, v.toDay))), hit = rows.find((r) => r.id !== except && (!r.weekdays.length || r.weekdays.join() === v.weekdays.join()));
    if (hit) throw new AppError(409, `${hit.name} đã đăng ký buổi học này rồi`, { personIds: `${hit.name} đã đăng ký buổi học này rồi` });
  }
  const load = async (tx: Tx, id: number) => { const [r] = await tx.select().from(s).where(and(eq(s.id, id), eq(s.kind, 'STUDY'))).for('update'); if (!r) throw new AppError(404, 'Không tìm thấy lịch học này'); return r; };

  app.get('/api/study', async (req): Promise<StudyBoard> => {
    const q = parse(StudyQuery, req.query), { me } = sessionOf(req); if (q.from > q.to || daysBetween(q.from, q.to).length > 62) throw new AppError(400, 'Chỉ xem được tối đa 62 ngày một lần');
    const reach = me.access['away.edit'] === 'ALL' || me.access['duty.run'] !== undefined ? 'ALL' as const : [...new Set([...(me.access['away.edit'] ?? []) as number[], ...(me.access['duty.arrange'] ?? []) as number[]])];
    const list = await db.select({ id: units.id, name: unitShort }).from(units).where(and(isNull(units.deletedAt), eq(units.active, true), reach === 'ALL' ? undefined : inArray(units.id, reach.length ? reach : [0]))).orderBy(asc(units.sortOrder), asc(units.name)), unitId = q.unitId && list.some((u) => u.id === q.unitId) ? q.unitId : undefined;
    const inScope = (): SQL | undefined => unitId ? eq(people.unitId, unitId) : reach === 'ALL' ? undefined : reach.length ? or(inArray(people.unitId, reach), eq(people.id, me.id)) : eq(people.id, me.id);
    const range = and(lte(s.fromDay, q.to), gte(s.toDay, q.from)), rows = await db.select({ s, who: people.fullName, unit: unitShort }).from(s).innerJoin(people, eq(people.id, s.personId)).leftJoin(units, eq(units.id, s.unitId)).where(and(inScope(), eq(s.kind, 'STUDY'), or(and(range, inArray(s.state, ['OK', 'WAIT'])), eq(s.state, 'WAIT')))).orderBy(asc(s.fromDay), asc(s.id));
    const shown = [...new Set(rows.map((r) => r.s.personId))], staff = await db.select({ id: people.id, name: people.fullName, profession: catalogItems.name, unitId: people.unitId, unit: unitShort }).from(people).leftJoin(units, eq(units.id, people.unitId)).leftJoin(catalogItems, eq(catalogItems.id, people.professionId)).where(and(inScope(), or(and(eq(people.active, true), isNull(people.deletedAt)), shown.length ? inArray(people.id, shown) : undefined))).orderBy(asc(units.sortOrder), asc(units.name), asc(people.fullName));
    const by = new Map((await db.select({ id: people.id, n: people.fullName }).from(people).where(inArray(people.id, [0, ...new Set(rows.map((r) => r.s.createdBy ?? 0))]))).map((x) => [x.id, x.n]));
    return { canEdit: can(me, 'away.edit'), units: list, people: staff.map((x) => ({ ...x, profession: x.profession ?? '', unitId: x.unitId ?? 0, unit: x.unit })), items: rows.filter((r) => r.s.fromDay <= q.to && r.s.toDay >= q.from).map((r) => item(me, r.s, by.get(r.s.createdBy ?? 0))), waiting: rows.filter((r) => r.s.state === 'WAIT').map((r) => ({ ...item(me, r.s, by.get(r.s.createdBy ?? 0)), person: r.who, unit: r.unit })) };
  });
  app.post('/api/study', async (req, reply) => {
    const v = parse(StudyInput, req.body), { me } = sessionOf(req), x = vals(v), ids = [...new Set(v.personIds)]; if (daysBetween(v.fromDay, v.toDay).length > 366) throw new AppError(400, 'Mỗi lần đăng ký tối đa một năm', { toDay: 'Tối đa một năm' });
    const message = await db.transaction(async (tx) => {
      const who = await peopleBy(tx, ids); if (who.length !== ids.length) throw new AppError(404, 'Có người không còn trong danh sách');
      const direct = who.every((p) => canIn(me, 'away.edit', p.unitId)); if (!direct && !(ids.length === 1 && ids[0] === me.id)) throw new AppError(403, 'Có người ngoài phạm vi của bạn'); await same(tx, x, ids);
      const rows = await tx.insert(s).values(who.map((p) => ({ ...x, kind: 'STUDY' as const, personId: p.id, unitId: p.unitId, state: direct ? 'OK' as const : 'WAIT' as const, createdBy: me.id }))).returning({ id: s.id }), names = who.length > 5 ? `${who.length} người` : who.map((p) => p.name).join(', ');
      await record(tx, req, { area: 'away', action: 'CREATE', entity: 'absence', entityId: rows[0]!.id, summary: `${names}: ${studyText(x)}${x.note ? ` (${x.note})` : ''}`, unitId: who[0]!.unitId });
      if (!direct) { await notify(tx, await holdersOf(tx, 'away.edit', who[0]!.unitId), { area: 'away', title: `${me.fullName} xin ${studyText(x)}`, body: x.note, link: '/lich-kham/lich-hoc' }, me.id); return 'Đã gửi. Chờ khoa duyệt.'; }
      await notify(tx, ids, { area: 'away', title: `Đã đăng ký cho bạn ${studyText(x)}`, body: x.note, link: '/lich-kham/lich-hoc' }, me.id); return 'Đã lưu';
    });
    return reply.status(201).send({ message });
  });
  app.put('/api/study/:id', async (req) => {
    const id = idOf(req), v = parse(StudyInput, req.body), { me } = sessionOf(req), x = vals(v);
    const message = await db.transaction(async (tx) => {
      const r = await load(tx, id); if (!item(me, r).canEdit) throw new AppError(403, 'Bạn không sửa được mục này'); assertFresh(r, v.updatedAt); const old: Vals = { fromDay: r.fromDay, toDay: r.toDay, part: r.part, weekdays: r.weekdays, note: r.note }, d = diff(old, x); if (!d.changed) return 'Không có gì thay đổi';
      await same(tx, x, [r.personId], id); await tx.update(s).set({ ...x, updatedAt: new Date() }).where(eq(s.id, id)); const who = await peopleBy(tx, [r.personId]);
      await record(tx, req, { area: 'away', action: 'UPDATE', entity: 'absence', entityId: id, summary: `Sửa lịch học của ${who[0]!.name}: ${studyText(x)}`, before: d.before, after: d.after, unitId: r.unitId }); return 'Đã lưu';
    });
    return { message };
  });
  app.post('/api/study/:id/decision', async (req) => {
    const id = idOf(req), v = parse(StudyDecision, req.body), { me } = sessionOf(req);
    const message = await db.transaction(async (tx) => {
      const r = await load(tx, id), i = item(me, r), who = await peopleBy(tx, [r.personId]), name = who[0]!.name, now = new Date(), log = (action: string, text: string) => record(tx, req, { area: 'away', action, entity: 'absence', entityId: id, summary: `${text} ${name}: ${studyText(r)}${v.answer ? `. Lý do: ${v.answer}` : ''}`, unitId: r.unitId });
      if (v.action === 'cancel') { if (!i.canEdit) throw new AppError(403, 'Bạn không bỏ được lịch học này'); await tx.update(s).set({ state: 'CANCELLED', decidedBy: me.id, decidedAt: now, answer: v.answer, updatedAt: now }).where(eq(s.id, id)); await log('CANCEL', 'Bỏ lịch học của'); await notify(tx, [r.personId], { area: 'away', title: `Đã bỏ lịch ${studyText(r)}`, body: v.answer, link: '/lich-kham/lich-hoc' }, me.id); return 'Đã bỏ'; }
      if (r.state !== 'WAIT') throw new AppError(409, 'Mục này đã được xử lý'); if (!i.canDecide) throw new AppError(403, 'Bạn không duyệt được mục này'); if (v.action === 'reject' && !v.answer) throw new AppError(400, 'Hãy ghi lý do', { answer: 'Ghi lý do' });
      const ok = v.action === 'approve'; await tx.update(s).set({ state: ok ? 'OK' : 'REJECTED', decidedBy: me.id, decidedAt: now, answer: v.answer, updatedAt: now }).where(eq(s.id, id)); await log(ok ? 'APPROVE' : 'REJECT', ok ? 'Duyệt lịch học của' : 'Không duyệt lịch học của');
      await notify(tx, [r.personId], { area: 'away', title: `${ok ? 'Đã duyệt' : 'Không duyệt'}: ${studyText(r)}`, body: v.answer, link: '/lich-kham/lich-hoc', urgent: !ok }, me.id); return ok ? 'Đã duyệt' : 'Đã từ chối';
    });
    return { message };
  });
}
