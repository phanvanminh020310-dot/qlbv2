/** Xin đổi người trong lịch đã công bố: nhờ người thay, nhường ca, đổi ca. */
import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ChangeAnswer, ChangeInput, ChangeQuery, type ChangeItem, type ChangePage, type Doctor, type Me } from '@qlbs/contracts';
import { isLocked, monday } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import type { Settings } from '../settings/service.ts';
import { applyEdit, limitsOf, lockWeek, mayArrange, peopleBy, postsById, slotText, type FullPerson, type FullPost, type Week } from './store.ts';
import { tell } from './weeks.ts';

const { dutyChanges: c, dutyAssignments: a, dutyWeeks: w, people } = t;
const SIZE = 30, OPEN = ['PEER', 'REVIEW'] as const, LINK = '/lich-kham/doi-lich';
const WORD = { REPLACE: 'xin người thay', GIVE: 'nhường ca', SWAP: 'đổi ca' };

/** Sau khi chốt chỉ người điều hành lịch duyệt; trước đó người xếp lịch của khoa cũng duyệt được. */
const mayDecide = (me: Me, locked: boolean, unitIds: (number | null)[]) => me.access['duty.run'] !== undefined || (!locked && me.access['duty.arrange'] !== undefined && unitIds.every((u) => mayArrange(me, u)));
export async function askReplace(tx: Tx, x: { week: Week; post: FullPost; out: FullPerson; inId: number | null; askerId: number; asker: string; reason: string; urgent: boolean }) {
  const [old] = await tx.select({ id: c.id }).from(c).where(and(eq(c.postId, x.post.id), eq(c.outId, x.out.id), inArray(c.state, [...OPEN]))).limit(1);
  if (old) return;
  await tx.insert(c).values({ weekId: x.week.id, postId: x.post.id, kind: 'REPLACE', state: 'REVIEW', askerId: x.askerId, outId: x.out.id, inId: x.inId, reason: x.reason, urgent: x.urgent });
  await notify(tx, await holdersOf(tx, isLocked(x.week) ? 'duty.run' : 'duty.arrange', x.out.unitId), { area: 'duty', title: `${x.out.name} cần người thay`, body: `${slotText(x.post)}. ${x.reason}`, link: LINK, urgent: x.urgent }, x.askerId);
}

export function registerDutyChanges(app: FastifyInstance, db: Db, conf: Settings) {
  const lockBoth = async (tx: Tx, ids: number[]) => { const m = new Map<number, Week>(); for (const id of [...new Set(ids)].sort((x, y) => x - y)) m.set(id, await lockWeek(tx, id)); return m; };
  const inPost = async (tx: Tx, postId: number, personId: number) => (await tx.select({ id: a.id }).from(a).where(and(eq(a.postId, postId), eq(a.personId, personId)))).length > 0;

  app.get('/api/duty/changes', async (req): Promise<ChangePage> => {
    const q = parse(ChangeQuery, req.query), { me } = sessionOf(req), out = alias(people, 'o'), into = alias(people, 'i'), asker = alias(people, 'k'), by = alias(people, 'd');
    const reach = me.access['duty.run'] !== undefined ? 'ALL' as const : me.access['duty.arrange'], mine = or(eq(c.askerId, me.id), eq(c.outId, me.id), eq(c.inId, me.id));
    const where = and(q.show === 'open' ? inArray(c.state, [...OPEN]) : inArray(c.state, ['DONE', 'REJECTED', 'CANCELLED']), reach === 'ALL' ? undefined : reach?.length ? or(mine, inArray(out.unitId, reach), inArray(into.unitId, reach)) : mine);
    const from = () => db.select({ c, week: w, out: { name: out.fullName, unitId: out.unitId }, into: { name: into.fullName, unitId: into.unitId }, asker: asker.fullName, by: by.fullName }).from(c).innerJoin(w, eq(w.id, c.weekId)).innerJoin(out, eq(out.id, c.outId)).leftJoin(into, eq(into.id, c.inId)).innerJoin(asker, eq(asker.id, c.askerId)).leftJoin(by, eq(by.id, c.decidedBy));
    const [rows, [n]] = await Promise.all([from().where(where).orderBy(desc(c.urgent), desc(c.createdAt)).limit(SIZE).offset((q.page - 1) * SIZE), db.select({ n: count() }).from(c).innerJoin(out, eq(out.id, c.outId)).leftJoin(into, eq(into.id, c.inId)).where(where)]);
    const posts = await postsById(db, [...new Set(rows.flatMap((r) => [r.c.postId, r.c.otherPostId ?? 0]).filter(Boolean))]), slot = (id: number) => { const p = posts.get(id)!; return { postId: id, day: p.day, room: p.roomCode, shift: p.shiftName }; };
    return { total: n!.n, page: q.page, pageSize: SIZE, items: rows.map((r): ChangeItem => {
      const can: ChangeItem['can'] = [], decide = mayDecide(me, isLocked(r.week), [r.out.unitId, ...(r.c.inId ? [r.into!.unitId] : [])]);
      if (r.c.state === 'PEER' && r.c.inId === me.id) can.push('accept', 'decline'); if (r.c.state === 'REVIEW' && decide) can.push('approve', 'reject'); if ((r.c.state === 'PEER' || r.c.state === 'REVIEW') && (r.c.askerId === me.id || r.c.outId === me.id)) can.push('cancel');
      return { id: r.c.id, kind: r.c.kind, state: r.c.state, slot: slot(r.c.postId), other: r.c.otherPostId ? slot(r.c.otherPostId) : null, asker: r.asker, outId: r.c.outId, out: r.out.name, inId: r.c.inId, in: r.into?.name ?? '', urgent: r.c.urgent, reason: r.c.reason, answer: r.c.answer, at: r.c.createdAt.toISOString(), decidedAt: r.c.decidedAt?.toISOString() ?? null, decidedBy: r.by ?? '', can };
    }) };
  });

  app.post('/api/duty/changes', async (req, reply) => {
    const v = parse(ChangeInput, req.body), { me } = sessionOf(req);
    if (v.kind !== 'REPLACE' && (!v.inId || v.inId === v.outId)) throw new AppError(400, 'Hãy chọn người nhận ca', { inId: 'Chọn người nhận ca' }); if (v.kind === 'SWAP' && !v.otherPostId) throw new AppError(400, 'Hãy chọn ca muốn đổi lấy', { otherPostId: 'Chọn ca muốn đổi lấy' });
    const message = await db.transaction(async (tx) => {
      const posts = await postsById(tx, [v.postId, ...(v.kind === 'SWAP' ? [v.otherPostId!] : [])]), p = posts.get(v.postId), o = v.kind === 'SWAP' ? posts.get(v.otherPostId!) : undefined; if (!p || (v.kind === 'SWAP' && !o)) throw new AppError(404, 'Ca này không còn trong lịch');
      const weeks = await lockBoth(tx, [p.weekId, ...(o ? [o.weekId] : [])]), who = new Map((await peopleBy(tx, [v.outId, ...(v.inId ? [v.inId] : [])])).map((x) => [x.id, x])), out = who.get(v.outId), into = v.inId ? who.get(v.inId) : undefined;
      if (!out || (v.outId !== me.id && !mayArrange(me, out.unitId))) throw new AppError(403, 'Bạn chỉ gửi yêu cầu cho ca của mình hoặc của người trong khoa mình xếp lịch');
      if ([...weeks.values()].some((x) => x.state === 'DRAFT')) throw new AppError(409, 'Lịch chưa công bố nên cứ sửa thẳng trên lịch'); if (p.start <= Date.now() || (o && o.start <= Date.now())) throw new AppError(409, 'Ca này đã bắt đầu hoặc đã qua');
      if (!await inPost(tx, p.id, out.id) || (o && !await inPost(tx, o.id, v.inId!))) throw new AppError(409, 'Lịch vừa thay đổi. Hãy tải lại trang.'); if (v.inId && (!into?.active || !into.doctor)) throw new AppError(400, 'Người nhận ca phải là bác sĩ đang làm việc', { inId: 'Chọn bác sĩ đang làm việc' });
      const [old] = await tx.select({ id: c.id }).from(c).where(and(eq(c.postId, p.id), eq(c.outId, out.id), inArray(c.state, [...OPEN]))).limit(1); if (old) throw new AppError(409, 'Ca này đã có một yêu cầu đang chờ');
      const peer = v.kind !== 'REPLACE' && v.inId !== me.id;
      const [r] = await tx.insert(c).values({ weekId: p.weekId, postId: p.id, kind: v.kind, state: peer ? 'PEER' : 'REVIEW', askerId: me.id, outId: out.id, inId: v.inId, otherPostId: o?.id ?? null, urgent: v.urgent, reason: v.reason }).returning({ id: c.id });
      await record(tx, req, { area: 'duty', action: 'CHANGE_ASK', entity: 'duty_week', entityId: p.weekId, summary: `${out.name} ${WORD[v.kind]} ${slotText(p)}${o ? ` lấy ${slotText(o)}` : ''}${into ? ` với ${into.name}` : ''}. Lý do: ${v.reason}`, unitId: out.unitId });
      await notify(tx, peer ? [v.inId] : await holdersOf(tx, [...weeks.values()].some((x) => isLocked(x)) ? 'duty.run' : 'duty.arrange', out.unitId), { area: 'duty', title: peer ? `${out.name} muốn ${v.kind === 'GIVE' ? 'nhường ca cho bạn' : 'đổi ca với bạn'}` : `${out.name} ${WORD[v.kind]}`, body: `${slotText(p)}${o ? ` đổi lấy ${slotText(o)}` : ''}. ${v.reason}`, link: `${LINK}?id=${r!.id}`, urgent: v.urgent }, me.id);
      return peer ? `Đã gửi. Chờ ${into!.name} trả lời.` : 'Đã gửi. Chờ duyệt.';
    });
    return reply.status(201).send({ message });
  });

  app.post('/api/duty/changes/:id', async (req) => {
    const id = idOf(req), v = parse(ChangeAnswer, req.body), { me } = sessionOf(req), review = await conf.get<boolean>('duty.changeReview'), limits = await limitsOf(conf);
    const message = await db.transaction(async (tx) => {
      const [first] = await tx.select().from(c).where(eq(c.id, id)); if (!first) throw new AppError(404, 'Không tìm thấy yêu cầu');
      const posts = await postsById(tx, [first.postId, ...(first.otherPostId ? [first.otherPostId] : [])]), p = posts.get(first.postId)!, o = first.otherPostId ? posts.get(first.otherPostId)! : null, weeks = await lockBoth(tx, [p.weekId, ...(o ? [o.weekId] : [])]);
      const [r] = await tx.select().from(c).where(eq(c.id, id)).for('update'); if (!r || (r.state !== 'PEER' && r.state !== 'REVIEW')) throw new AppError(409, 'Yêu cầu này đã được xử lý');
      const inId = v.inId ?? r.inId, who = new Map((await peopleBy(tx, [r.outId, ...(inId ? [inId] : [])])).map((x) => [x.id, x])), out = who.get(r.outId)!, into = inId ? who.get(inId) : undefined, locked = [...weeks.values()].some((x) => isLocked(x));
      const decide = mayDecide(me, locked, [out.unitId, ...(into ? [into.unitId] : [])]), text = `${out.name} ${WORD[r.kind]} ${slotText(p)}`, deny = () => new AppError(403, 'Bạn không xử lý được yêu cầu này');
      const end = async (state: 'DONE' | 'REJECTED' | 'CANCELLED' | 'REVIEW', extra: object = {}) => { await tx.update(c).set({ state, answer: v.answer, updatedAt: new Date(), ...(state === 'REVIEW' ? { peerAt: new Date() } : { decidedBy: me.id, decidedAt: new Date() }), ...extra }).where(eq(c.id, id)); };
      const log = (action: string, s: string) => record(tx, req, { area: 'duty', action, entity: 'duty_week', entityId: p.weekId, summary: `${s}${v.answer ? `. Lý do: ${v.answer}` : ''}`, unitId: out.unitId }), all = [r.askerId, r.outId, r.inId];
      const apply = async () => {
        if (!into) throw new AppError(400, 'Hãy chọn người thay', { inId: 'Chọn người thay' }); if (r.kind !== 'REPLACE' && into.id !== r.inId) throw new AppError(400, 'Yêu cầu này đã có người nhận ca');
        if (v.anyway && (me.access['duty.run'] === undefined || !v.answer)) throw new AppError(403, 'Xếp vượt quy định cần quyền điều hành lịch và phải ghi lý do', { answer: 'Ghi lý do' });
        if ([p, o].some((x) => x && x.start <= Date.now()) && me.access['duty.run'] === undefined) throw new AppError(409, 'Ca này đã bắt đầu hoặc đã qua');
        const swap = o ? { remove: [{ postId: p.id, personId: out.id }, { postId: o.id, personId: into.id }], add: [{ postId: p.id, personId: into.id }, { postId: o.id, personId: out.id }] } : { remove: [{ postId: p.id, personId: out.id }], add: [{ postId: p.id, personId: into.id }] };
        const res = await applyEdit(tx, limits, { ...swap, source: r.kind === 'REPLACE' ? 'REPLACED' : 'SWAP', note: r.reason, by: me.id, anyway: v.anyway, keepChange: id });
        await end('DONE', { inId: into.id }); await log('CHANGE_DONE', `Xong: ${text}${o ? ` lấy ${slotText(o)}` : ''}, người nhận ${into.name}${res.forced.length ? `. Vượt quy định: ${res.forced.join('; ')}` : ''}`); await tell(tx, weeks.get(p.weekId)!, res, me.id, v.answer);
        if (r.askerId !== out.id && r.askerId !== into.id) await notify(tx, [r.askerId], { area: 'duty', title: 'Yêu cầu đổi lịch đã xong', body: text, link: LINK }, me.id);
      };
      if (v.action === 'cancel') { if (r.askerId !== me.id && r.outId !== me.id) throw deny(); await end('CANCELLED'); await log('CHANGE_CANCEL', `Rút yêu cầu: ${text}`); await notify(tx, all, { area: 'duty', title: 'Yêu cầu đổi lịch đã rút', body: text, link: LINK }, me.id); return 'Đã rút yêu cầu'; }
      if (v.action === 'accept' || v.action === 'decline') {
        if (r.state !== 'PEER' || r.inId !== me.id) throw deny();
        if (v.action === 'decline') { await end('REJECTED'); await log('CHANGE_REJECT', `${me.fullName} không nhận: ${text}`); await notify(tx, all, { area: 'duty', title: `${me.fullName} không nhận ca`, body: text, link: LINK }, me.id); return 'Đã trả lời'; }
        if (!review && !locked) { await apply(); return 'Đã đổi lịch'; }
        await end('REVIEW'); await log('CHANGE_ACCEPT', `${me.fullName} đồng ý: ${text}`); await notify(tx, [r.askerId, r.outId], { area: 'duty', title: `${me.fullName} đã đồng ý`, body: `${text}. Đang chờ duyệt.`, link: LINK }, me.id);
        await notify(tx, await holdersOf(tx, locked ? 'duty.run' : 'duty.arrange', out.unitId), { area: 'duty', title: `Chờ duyệt: ${text}`, body: r.reason, link: `${LINK}?id=${id}`, urgent: r.urgent }, me.id); return 'Đã đồng ý. Chờ duyệt.';
      }
      if (r.state !== 'REVIEW' || !decide) throw deny();
      if (v.action === 'reject') { if (!v.answer) throw new AppError(400, 'Hãy ghi lý do từ chối', { answer: 'Ghi lý do từ chối' }); await end('REJECTED'); await log('CHANGE_REJECT', `Không duyệt: ${text}`); await notify(tx, all, { area: 'duty', title: 'Yêu cầu đổi lịch không được duyệt', body: `${text}. ${v.answer}`, link: LINK }, me.id); return 'Đã từ chối'; }
      await apply(); return 'Đã duyệt và sửa lịch';
    });
    return { message };
  });
  /** Danh sách bác sĩ đang làm việc, để chọn người nhận ca hay người thay. */
  app.get('/api/duty/doctors', async (): Promise<Doctor[]> => (await peopleBy(db, 'DOCTORS')).map((x) => ({ id: x.id, name: x.name, unit: x.unit })));
  /** Các ca sắp tới của một bác sĩ khác, để chọn ca muốn đổi lấy. */
  app.get('/api/duty/people/:id/posts', async (req) => {
    const id = idOf(req), rows = await db.select({ id: a.postId }).from(a).innerJoin(t.dutyPosts, eq(t.dutyPosts.id, a.postId)).innerJoin(w, eq(w.id, t.dutyPosts.weekId)).where(and(eq(a.personId, id), sql`${w.state} <> 'DRAFT'`, sql`${w.startDay} >= ${monday(new Date(Date.now() + 25_200_000).toISOString().slice(0, 10))}`));
    return [...(await postsById(db, rows.map((r) => r.id))).values()].filter((p) => p.start > Date.now()).sort((x, y) => x.start - y.start).map((p) => ({ postId: p.id, day: p.day, room: p.roomCode, shift: p.shiftName }));
  });
}
