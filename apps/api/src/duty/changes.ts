/** Đổi bác sĩ khi lịch đã chốt: người xếp lịch của khoa chọn người thay, người điều hành lịch duyệt. Bác sĩ chỉ nhờ được khoa mình. */
import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq, inArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { ChangeAnswer, ChangeInput, ChangeQuery, type ChangeItem, type ChangePage, type Me, type StandIn } from '@qlbs/contracts';
import { blocked, isLocked } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import type { Settings } from '../settings/service.ts';
import { applyEdit, checkMany, limitsOf, lockWeek, mayArrange, peopleBy, postsById, slotText, type FullPerson, type FullPost } from './store.ts';
import { tell } from './weeks.ts';

const { dutyChanges: c, dutyAssignments: a, dutyWeeks: w, people } = t;
const SIZE = 30, OPEN = ['UNIT', 'REVIEW'] as const, LINK = '/lich-kham/doi-lich';

const runs = (me: Me) => me.access['duty.run'] !== undefined, keeps = (me: Me, unitId: number | null) => runs(me) || mayArrange(me, unitId);
/** Sửa được lịch ngay, không phải chờ ai duyệt: đúng như lúc xếp lịch. */
const direct = (me: Me, locked: boolean, unitIds: (number | null)[]) => runs(me) || (!locked && unitIds.every((u) => mayArrange(me, u)));
/** Người xếp lịch của chính khoa đó; khoa chưa có ai thì báo người điều hành lịch. */
async function keepersOf(tx: Tx, unitId: number | null) { const run = await holdersOf(tx, 'duty.run'), own = (await holdersOf(tx, 'duty.arrange', unitId)).filter((x) => !run.includes(x)); return own.length ? own : run; }

export function registerDutyChanges(app: FastifyInstance, db: Db, conf: Settings) {
  app.get('/api/duty/changes', async (req): Promise<ChangePage> => {
    const q = parse(ChangeQuery, req.query), { me } = sessionOf(req), out = alias(people, 'o'), into = alias(people, 'i'), asker = alias(people, 'k'), picker = alias(people, 'c'), by = alias(people, 'd');
    const reach = runs(me) ? 'ALL' as const : me.access['duty.arrange'], mine = or(eq(c.askerId, me.id), eq(c.outId, me.id), eq(c.inId, me.id));
    const where = and(q.show === 'open' ? inArray(c.state, [...OPEN]) : inArray(c.state, ['DONE', 'REJECTED', 'CANCELLED']), reach === 'ALL' ? undefined : reach?.length ? or(mine, inArray(out.unitId, reach), inArray(into.unitId, reach)) : mine);
    const from = () => db.select({ c, week: w, out: { name: out.fullName, unitId: out.unitId }, into: { name: into.fullName, unitId: into.unitId }, asker: asker.fullName, picker: picker.fullName, by: by.fullName }).from(c).innerJoin(w, eq(w.id, c.weekId)).innerJoin(out, eq(out.id, c.outId)).leftJoin(into, eq(into.id, c.inId)).innerJoin(asker, eq(asker.id, c.askerId)).leftJoin(picker, eq(picker.id, c.pickedBy)).leftJoin(by, eq(by.id, c.decidedBy));
    const [rows, [n]] = await Promise.all([from().where(where).orderBy(desc(c.urgent), desc(c.createdAt)).limit(SIZE).offset((q.page - 1) * SIZE), db.select({ n: count() }).from(c).innerJoin(out, eq(out.id, c.outId)).leftJoin(into, eq(into.id, c.inId)).where(where)]);
    const posts = await postsById(db, [...new Set(rows.flatMap((r) => [r.c.postId, r.c.otherPostId ?? 0]).filter(Boolean))]), slot = (id: number) => { const p = posts.get(id)!; return { postId: id, day: p.day, room: p.roomCode, shift: p.shiftName }; };
    return { total: n!.n, page: q.page, pageSize: SIZE, items: rows.map((r): ChangeItem => {
      const can: ChangeItem['can'] = [], home = !runs(me) && mayArrange(me, r.out.unitId), open = r.c.state === 'UNIT' || r.c.state === 'REVIEW';
      if (r.c.state === 'UNIT' && keeps(me, r.out.unitId)) can.push('assign', 'reject'); if (r.c.state === 'REVIEW' && direct(me, isLocked(r.week), [r.out.unitId, ...(r.c.inId ? [r.into!.unitId] : [])])) can.push('approve', 'reject');
      if (open && !can.length && (r.c.askerId === me.id || home)) can.push('cancel');
      return { id: r.c.id, kind: r.c.kind, state: r.c.state, slot: slot(r.c.postId), other: r.c.otherPostId ? slot(r.c.otherPostId) : null, asker: r.asker, picker: r.picker && r.c.pickedBy !== r.c.askerId ? r.picker : '', outId: r.c.outId, out: r.out.name, inId: r.c.inId, in: r.into?.name ?? '', urgent: r.c.urgent, reason: r.c.reason, answer: r.c.answer, at: r.c.createdAt.toISOString(), decidedAt: r.c.decidedAt?.toISOString() ?? null, decidedBy: r.by ?? '', can, turn: r.c.state === 'UNIT' ? home : can.includes('approve') };
    }) };
  });

  /** Ai vào thay được ở một ca, người cùng khoa đứng trước. Lý do vắng của người ngoài phạm vi thì chỉ nói là có báo vắng. */
  app.get('/api/duty/posts/:id/stand-ins', async (req): Promise<StandIn[]> => {
    const id = idOf(req), { out: outId } = parse(z.object({ out: z.coerce.number().int().positive() }), req.query), { me } = sessionOf(req), limits = await limitsOf(conf), p = (await postsById(db, [id])).get(id), [out] = await peopleBy(db, [outId]);
    if (!p || !out) throw new AppError(404, 'Ca này không còn trong lịch'); if (!keeps(me, out.unitId)) throw new AppError(403, 'Chỉ người xếp lịch của khoa mới chọn được người thay');
    const list = (await peopleBy(db, 'DOCTORS')).filter((x) => x.id !== outId), found = await checkMany(db, limits, p, list), rank = { ok: 0, warn: 1, stop: 2 };
    return list.map((x): StandIn => { const f = found.get(x.id)!, stop = blocked(f.problems), first = stop[0] ?? f.problems[0], hide = first && (first.code === 'AWAY' || first.code === 'STUDY') && !keeps(me, x.unitId); return { id: x.id, name: x.name, unit: x.unit, near: out.unitId !== null && x.unitId === out.unitId, state: stop.length ? 'stop' : first ? 'warn' : 'ok', note: hide ? 'Có báo vắng' : first?.text ?? '', shifts: f.shifts }; })
      .sort((x, y) => Number(y.near) - Number(x.near) || rank[x.state] - rank[y.state] || x.name.localeCompare(y.name, 'vi'));
  });

  /** Người thay phải là bác sĩ đang làm việc và không vướng quy định; điều hành lịch vẫn có thể duyệt vượt khi ghi lý do. */
  const fit = async (tx: Tx, limits: Awaited<ReturnType<typeof limitsOf>>, p: FullPost, out: FullPerson, into: FullPerson | undefined): Promise<FullPerson> => {
    if (!into || into.id === out.id) throw new AppError(400, 'Hãy chọn người thay', { inId: 'Chọn người thay' }); if (!into.active || !into.doctor) throw new AppError(400, 'Người thay phải là bác sĩ đang làm việc', { inId: 'Chọn bác sĩ đang làm việc' });
    const [bad] = blocked((await checkMany(tx, limits, p, [into])).get(into.id)!.problems); if (bad) throw new AppError(409, `${into.name}: ${bad.text}. Hãy chọn người khác.`, { inId: bad.text }); return into;
  };

  app.post('/api/duty/changes', async (req, reply) => {
    const v = parse(ChangeInput, req.body), { me } = sessionOf(req), limits = await limitsOf(conf);
    const message = await db.transaction(async (tx) => {
      const p = (await postsById(tx, [v.postId])).get(v.postId); if (!p) throw new AppError(404, 'Ca này không còn trong lịch'); const week = await lockWeek(tx, p.weekId), who = new Map((await peopleBy(tx, [v.outId, ...(v.inId ? [v.inId] : [])])).map((x) => [x.id, x])), out = who.get(v.outId), keeper = !!out && keeps(me, out.unitId);
      if (!out || (!keeper && v.outId !== me.id)) throw new AppError(403, 'Chỉ người xếp lịch của khoa mới đổi được bác sĩ khoa mình');
      if (week.state === 'DRAFT') throw new AppError(409, 'Lịch chưa công bố nên cứ sửa thẳng trên lịch'); if (p.start <= Date.now()) throw new AppError(409, 'Ca này đã bắt đầu hoặc đã qua');
      if (!(await tx.select({ id: a.id }).from(a).where(and(eq(a.postId, p.id), eq(a.personId, out.id)))).length) throw new AppError(409, 'Lịch vừa thay đổi. Hãy tải lại trang.');
      const [old] = await tx.select({ id: c.id }).from(c).where(and(eq(c.postId, p.id), eq(c.outId, out.id), inArray(c.state, [...OPEN]))).limit(1); if (old) throw new AppError(409, 'Ca này đã có một yêu cầu đang chờ');
      const into = keeper ? await fit(tx, limits, p, out, v.inId ? who.get(v.inId) : undefined) : null; if (into && direct(me, isLocked(week), [out.unitId, into.unitId])) throw new AppError(409, 'Bạn sửa thẳng được trên lịch, không cần gửi yêu cầu');
      const [r] = await tx.insert(c).values({ weekId: p.weekId, postId: p.id, kind: 'REPLACE', state: into ? 'REVIEW' : 'UNIT', askerId: me.id, outId: out.id, inId: into?.id ?? null, pickedBy: into ? me.id : null, urgent: v.urgent, reason: v.reason }).returning({ id: c.id }), text = into ? `${into.name} thay ${out.name}, ${slotText(p)}` : `${out.name} nhờ đổi ${slotText(p)}`;
      await record(tx, req, { area: 'duty', action: 'CHANGE_ASK', entity: 'duty_week', entityId: p.weekId, summary: `Xin đổi: ${text}. Lý do: ${v.reason}`, unitId: out.unitId });
      await notify(tx, into ? await holdersOf(tx, 'duty.run') : await keepersOf(tx, out.unitId), { area: 'duty', title: into ? 'Chờ duyệt đổi bác sĩ' : `${out.name} nhờ khoa đổi ca`, body: `${into ? text : slotText(p)}. ${v.reason}`, link: `${LINK}?id=${r!.id}`, urgent: v.urgent }, me.id);
      return into ? 'Đã gửi. Chờ người điều hành lịch duyệt.' : 'Đã gửi. Chờ người xếp lịch của khoa chọn người thay.';
    });
    return reply.status(201).send({ message });
  });

  app.post('/api/duty/changes/:id', async (req) => {
    const id = idOf(req), v = parse(ChangeAnswer, req.body), { me } = sessionOf(req), limits = await limitsOf(conf);
    const message = await db.transaction(async (tx) => {
      const [first] = await tx.select().from(c).where(eq(c.id, id)); if (!first) throw new AppError(404, 'Không tìm thấy yêu cầu');
      const p = (await postsById(tx, [first.postId])).get(first.postId)!, week = await lockWeek(tx, p.weekId), [r] = await tx.select().from(c).where(eq(c.id, id)).for('update'); if (!r || (r.state !== 'UNIT' && r.state !== 'REVIEW')) throw new AppError(409, 'Yêu cầu này đã được xử lý');
      const inId = v.inId ?? r.inId, who = new Map((await peopleBy(tx, [r.outId, ...(inId ? [inId] : [])])).map((x) => [x.id, x])), out = who.get(r.outId)!, into = inId ? who.get(inId) : undefined, now = direct(me, isLocked(week), [out.unitId, ...(into ? [into.unitId] : [])]), keeper = keeps(me, out.unitId);
      const slot = slotText(p), text = `${into ? `${into.name} thay ${out.name}` : `đổi ${out.name}`}, ${slot}`, senders = [r.askerId, r.pickedBy], deny = () => new AppError(403, 'Bạn không xử lý được yêu cầu này');
      const log = (action: string, s: string) => record(tx, req, { area: 'duty', action, entity: 'duty_week', entityId: p.weekId, summary: `${s}${v.answer ? `. Lý do: ${v.answer}` : ''}`, unitId: out.unitId }), end = (state: 'DONE' | 'REJECTED' | 'CANCELLED', extra: object = {}) => tx.update(c).set({ state, answer: v.answer, decidedBy: me.id, decidedAt: new Date(), updatedAt: new Date(), ...extra }).where(eq(c.id, id));
      if (v.action === 'cancel') { if (r.askerId !== me.id && !keeper) throw deny(); await end('CANCELLED'); await log('CHANGE_CANCEL', `Rút yêu cầu: ${text}`); await notify(tx, senders, { area: 'duty', title: 'Yêu cầu đổi bác sĩ đã rút', body: text, link: LINK }, me.id); return 'Đã rút yêu cầu'; }
      if (r.state === 'UNIT' ? !keeper : !now) throw deny();
      if (v.action === 'reject') { if (!v.answer) throw new AppError(400, 'Hãy ghi lý do từ chối', { answer: 'Ghi lý do từ chối' }); await end('REJECTED'); await log('CHANGE_REJECT', `Không đổi: ${text}`); await notify(tx, senders, { area: 'duty', title: 'Yêu cầu đổi bác sĩ không được duyệt', body: `${text}. ${v.answer}`, link: LINK }, me.id); return 'Đã từ chối'; }
      if ((v.action === 'assign') !== (r.state === 'UNIT')) throw new AppError(409, 'Yêu cầu này vừa chuyển bước. Hãy tải lại trang.'); if (p.start <= Date.now() && !runs(me)) throw new AppError(409, 'Ca này đã bắt đầu hoặc đã qua');
      if (!now) {
        const by = await fit(tx, limits, p, out, into); await tx.update(c).set({ state: 'REVIEW', inId: by.id, pickedBy: me.id, answer: v.answer, updatedAt: new Date() }).where(eq(c.id, id)); await log('CHANGE_PICK', `Chọn người thay: ${text}`);
        await notify(tx, [r.askerId], { area: 'duty', title: `Khoa đã chọn ${by.name} thay bạn`, body: `${slot}. Đang chờ duyệt.`, link: LINK }, me.id); await notify(tx, await holdersOf(tx, 'duty.run'), { area: 'duty', title: 'Chờ duyệt đổi bác sĩ', body: `${text}. ${r.reason}`, link: `${LINK}?id=${id}`, urgent: r.urgent }, me.id); return 'Đã chọn người thay. Chờ người điều hành lịch duyệt.';
      }
      if (!into || into.id === out.id) throw new AppError(400, 'Hãy chọn người thay', { inId: 'Chọn người thay' }); if (v.anyway && (!runs(me) || !v.answer)) throw new AppError(403, 'Xếp vượt quy định cần quyền điều hành lịch và phải ghi lý do', { answer: 'Ghi lý do' });
      const res = await applyEdit(tx, limits, { remove: [{ postId: p.id, personId: out.id }], add: [{ postId: p.id, personId: into.id }], source: 'REPLACED', note: r.reason, by: me.id, anyway: v.anyway, keepChange: id });
      await end('DONE', { inId: into.id, pickedBy: r.pickedBy ?? me.id }); await log('CHANGE_DONE', `Đã đổi: ${text}${res.forced.length ? `. Vượt quy định: ${res.forced.join('; ')}` : ''}`); await tell(tx, week, res, me.id, v.answer);
      await notify(tx, senders.filter((x) => x !== out.id && x !== into.id), { area: 'duty', title: 'Yêu cầu đổi bác sĩ đã được duyệt', body: text, link: LINK }, me.id); return 'Đã duyệt và sửa lịch';
    });
    return { message };
  });
}
