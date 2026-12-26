/** Lịch khám theo tuần: xem, lập tuần, mở phòng, xếp người, công bố, chốt. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, count, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CellsInput, Day, DutyEdit, NewWeekInput, PostInput, WeekAction, WeekInput, type DutyBoard, type DutyLogItem, type LiveRoom, type MyDuty, type WeekItem } from '@qlbs/contracts';
import { addDays, blocked, checkDuty, daysBetween, defaultLockAt, dm, dmyy, isLocked, monday, shiftSpan, today, weekNo } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, pgCode, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { notify } from '../lib/notices.ts';
import type { Settings } from '../settings/service.ts';
import { applyEdit, awaysOf, byRoom, dutiesOf, editText, frozen, limitsOf, lockWeek, mayArrange, peopleBy, postsById, postsOf, slotText, type EditResult, type FullPost, type Week } from './store.ts';

const { dutyWeeks: w, dutyPosts: p, dutyAssignments: a, clinicRooms, dutyShifts, calendarDays, dutyChanges, activities, roomVisits, people, units } = t;
export const weekName = (start: string) => `tuần ${weekNo(start).week} (${dm(start)}–${dmyy(addDays(start, 6))})`;
const link = (start: string) => `/lich-kham?tuan=${start}`;

/** Báo cho người có thay đổi, chỉ khi lịch đã công bố. */
export async function tell(tx: Tx, week: Week, r: EditResult, by: number, reason = '') {
  if (week.state === 'DRAFT') return;
  const per = new Map<number, { in: string[]; out: string[] }>(), of = (id: number) => per.get(id) ?? per.set(id, { in: [], out: [] }).get(id)!;
  for (const x of r.in) of(x.person.id).in.push(slotText(x.post)); for (const x of r.out) of(x.person.id).out.push(slotText(x.post));
  for (const [id, v] of per) await notify(tx, [id], { area: 'duty', title: v.in.length && v.out.length ? 'Ca khám của bạn đã đổi' : v.in.length ? 'Bạn có ca khám mới' : 'Bạn được bỏ khỏi ca khám', body: [v.out.length ? `Bỏ: ${v.out.join('; ')}` : '', v.in.length ? `Mới: ${v.in.join('; ')}` : '', reason].filter(Boolean).join('. '), link: link(week.startDay), urgent: r.out.length > 0 }, by);
}

export function registerDutyWeeks(app: FastifyInstance, db: Db, conf: Settings) {
  const run = { preHandler: need('duty.run') };
  const stats = async (rows: Week[]): Promise<WeekItem[]> => {
    if (!rows.length) return [];
    const n = sql<number>`(select count(*)::int from duty_assignments x where x.post_id = duty_posts.id)`;
    const s = new Map((await db.select({ id: p.weekId, posts: count(), missing: sql<number>`count(*) filter (where ${n} < ${p.need})::int` }).from(p).where(inArray(p.weekId, rows.map((x) => x.id))).groupBy(p.weekId)).map((x) => [x.id, x]));
    const who = new Map((await db.select({ id: p.weekId, n: sql<number>`count(distinct ${a.personId})::int` }).from(a).innerJoin(p, eq(p.id, a.postId)).where(inArray(p.weekId, rows.map((x) => x.id))).groupBy(p.weekId)).map((x) => [x.id, x.n]));
    return rows.map((x) => ({ id: x.id, startDay: x.startDay, state: x.state, locked: isLocked(x), lockAt: x.lockAt.toISOString(), note: x.note, posts: s.get(x.id)?.posts ?? 0, missing: s.get(x.id)?.missing ?? 0, people: who.get(x.id) ?? 0, updatedAt: x.updatedAt.toISOString() }));
  };
  const arranger = (req: FastifyRequest) => { const { access } = sessionOf(req).me; return { arrange: access['duty.arrange'] !== undefined || access['duty.run'] !== undefined, run: access['duty.run'] !== undefined }; };
  const closedIn = async (tx: Pick<Db, 'select'>, from: string, to: string) => (await tx.select({ day: calendarDays.day, name: calendarDays.name }).from(calendarDays).where(and(eq(calendarDays.kind, 'CLINIC_CLOSED'), gte(calendarDays.day, from), lte(calendarDays.day, to))));
  /** Sau khi chốt, hoặc ca đã qua, chỉ người điều hành lịch sửa được và phải ghi lý do. */
  function guard(week: Week, posts: { start: number }[], canRun: boolean, reason: string) {
    const f = posts.map((x) => frozen(week, x)).find(Boolean) ?? (isLocked(week) ? 'LOCKED' : null);
    if (!f) return false;
    if (!canRun) throw new AppError(409, f === 'LOCKED' ? 'Lịch tuần này đã chốt. Hãy gửi yêu cầu đổi lịch.' : 'Ca này đã bắt đầu hoặc đã qua nên không sửa được.', { locked: f });
    if (!reason) throw new AppError(400, f === 'LOCKED' ? 'Lịch đã chốt. Hãy ghi lý do thay đổi.' : 'Ca đã qua. Hãy ghi lý do thay đổi.', { reason: 'Ghi lý do thay đổi' });
    return true;
  }

  app.get('/api/duty/board', async (req): Promise<DutyBoard> => {
    const { me } = sessionOf(req), q = parse(z.object({ day: Day.optional() }), req.query), can = arranger(req);
    const all = await db.select({ id: w.id, startDay: w.startDay, state: w.state }).from(w).where(can.arrange ? undefined : sql`${w.state} <> 'DRAFT'`).orderBy(desc(w.startDay)).limit(260);
    const start = monday(q.day ?? today()), end = addDays(start, 6), [week] = await db.select().from(w).where(eq(w.startDay, start)).limit(1), seen = week && (can.arrange || week.state !== 'DRAFT') ? week : undefined;
    const [rooms, shifts, closed, limits, posts, item] = await Promise.all([db.select().from(clinicRooms).then((l) => l.sort(byRoom)), db.select().from(dutyShifts).orderBy(asc(dutyShifts.sortOrder), asc(dutyShifts.id)), closedIn(db, start, end), limitsOf(conf),
      seen ? db.select().from(p).where(eq(p.weekId, seen.id)) : [], stats(seen ? [seen] : [])]);
    const who = posts.length ? await db.select({ postId: a.postId, id: a.personId, source: a.source, note: a.note }).from(a).innerJoin(p, eq(p.id, a.postId)).where(eq(p.weekId, seen!.id)).orderBy(asc(a.id)) : [];
    const inPost = new Map<number, typeof who>(); for (const x of who) { const l = inPost.get(x.postId); if (l) l.push(x); else inPost.set(x.postId, [x]); }
    const inWeek = new Set(who.map((x) => x.id)), ids = [...inWeek], staff = await peopleBy(db, can.arrange ? 'DOCTORS' : ids, ids), staffIds = staff.map((x) => x.id);
    // Lý do vắng là chuyện riêng: chỉ người xếp lịch mới nhận được, và chỉ của người trong phạm vi mình hoặc đang có trong lịch.
    const aways = can.arrange ? await awaysOf(db, staffIds, start, addDays(end, 1)) : new Map();
    const near = can.arrange && seen ? await db.select({ personId: a.personId, day: p.day, roomId: p.roomId, shiftId: p.shiftId }).from(a).innerJoin(p, eq(p.id, a.postId)).where(inArray(p.day, [addDays(start, -1), addDays(end, 1)])) : [];
    const usedR = new Set([...posts.map((x) => x.roomId), ...near.map((x) => x.roomId)]), usedS = new Set([...posts.map((x) => x.shiftId), ...near.map((x) => x.shiftId)]);
    const [wait] = await db.select({ n: count() }).from(dutyChanges).where(or(and(eq(dutyChanges.state, 'PEER'), eq(dutyChanges.inId, me.id)), can.run ? eq(dutyChanges.state, 'REVIEW') : undefined));
    const self = staff.find((x) => x.id === me.id) ?? (await peopleBy(db, [me.id]))[0];
    return { startDay: start, week: item[0] ?? null, today: today(), weeks: all, closed, limits, near, waiting: wait!.n, canArrange: can.arrange, canRun: can.run,
      canSelf: !!seen && !!self?.doctor && seen.state === 'OPEN' && !isLocked(seen) && await conf.get<boolean>('duty.selfRegister'),
      rooms: rooms.filter((x) => usedR.has(x.id) || (can.run && x.active)).map((x) => ({ id: x.id, code: x.code, name: x.name, unitId: x.unitId, location: x.location })),
      shifts: shifts.filter((x) => usedS.has(x.id) || x.active).map((x) => ({ id: x.id, code: x.code, name: x.name, startTime: x.startTime, endTime: x.endTime, span: x.span, night: x.night, sortOrder: x.sortOrder, active: x.active })),
      posts: posts.map((x) => ({ id: x.id, day: x.day, roomId: x.roomId, shiftId: x.shiftId, need: x.need, note: x.note, who: (inPost.get(x.id) ?? []).map((y) => ({ id: y.id, source: y.source, note: can.arrange ? y.note : '' })) })),
      people: staff.map((x) => { const mine = mayArrange(me, x.unitId); return { id: x.id, name: x.name, unitId: x.unitId, unit: x.unit, doctor: x.doctor, active: x.active, mine, aways: mine || inWeek.has(x.id) ? aways.get(x.id) ?? [] : [] }; }) };
  });

  app.post('/api/duty/weeks', run, async (req, reply) => {
    const v = parse(NewWeekInput, req.body), { me } = sessionOf(req), start = monday(v.startDay), end = addDays(start, 6), limits = await limitsOf(conf);
    const out = await db.transaction(async (tx) => {
      const [week] = await tx.insert(w).values({ startDay: start, lockAt: new Date(defaultLockAt(start)), createdBy: me.id }).returning(), closed = new Set((await closedIn(tx, start, end)).map((x) => x.day));
      const rooms = new Set((await tx.select({ id: clinicRooms.id }).from(clinicRooms).where(eq(clinicRooms.active, true))).map((x) => x.id)), shifts = (await tx.select().from(dutyShifts).where(eq(dutyShifts.active, true))), okShift = new Set(shifts.map((x) => x.id));
      let source: FullPost[] = [], shift = 0;
      if (v.copyFrom) { const [from] = await tx.select().from(w).where(eq(w.id, v.copyFrom)); if (!from) throw new AppError(404, 'Không tìm thấy tuần để chép'); source = await postsOf(tx, from.id); shift = Math.round((Date.parse(start) - Date.parse(from.startDay)) / 86_400_000); }
      const rows = v.copyFrom ? source.filter((x) => rooms.has(x.roomId) && okShift.has(x.shiftId)).map((x) => ({ weekId: week!.id, day: addDays(x.day, shift), roomId: x.roomId, shiftId: x.shiftId, need: x.need, note: x.note }))
        : daysBetween(start, end).flatMap((day) => [...rooms].flatMap((roomId) => shifts.filter((s) => s.span === 'HALF').map((s) => ({ weekId: week!.id, day, roomId, shiftId: s.id, need: 1, note: '' }))));
      const open = rows.filter((x) => !closed.has(x.day)), made: { id: number; day: string; roomId: number; shiftId: number }[] = [];
      for (let i = 0; i < open.length; i += 1000) made.push(...await tx.insert(p).values(open.slice(i, i + 1000)).returning({ id: p.id, day: p.day, roomId: p.roomId, shiftId: p.shiftId }));
      let placed = 0; const skipped: string[] = [], noted: string[] = [];
      if (v.copyFrom && v.withPeople && made.length) {
        const key = (x: { day: string; roomId: number; shiftId: number }) => `${x.day}|${x.roomId}|${x.shiftId}`, to = new Map(made.map((x) => [key(x), x.id])), posts = await postsById(tx, made.map((x) => x.id));
        const old = await tx.select({ postId: a.postId, personId: a.personId }).from(a).where(inArray(a.postId, source.map((x) => x.id))).orderBy(asc(a.id)), byId = new Map(source.map((x) => [x.id, x])), ids = [...new Set(old.map((x) => x.personId))];
        const who = new Map((await peopleBy(tx, ids)).map((x) => [x.id, x])), aways = await awaysOf(tx, ids, start, addDays(end, 1)), near = await dutiesOf(tx, ids, addDays(start, -1), addDays(end, 1)), add: (typeof a.$inferInsert)[] = [];
        for (const o of old) {
          const x = byId.get(o.postId)!, id = to.get(key({ ...x, day: addDays(x.day, shift) })), post = id && posts.get(id), person = who.get(o.personId)!; if (!post) continue;
          const all = checkDuty({ post, person, limits, aways: aways.get(person.id)!, others: near.get(person.id)!, now: 0 }), list = blocked(all), mark = all.find((q) => q.code === 'AWAY');
          if (list.length) { skipped.push(`${person.name}, ${slotText(post)}: ${list[0]!.text.toLowerCase()}`); continue; }
          if (mark) noted.push(`${person.name}, ${slotText(post)}: ${mark.text.charAt(0).toLowerCase()}${mark.text.slice(1)}, vẫn giữ trong lịch`);
          near.get(person.id)!.push(post); add.push({ postId: post.id, personId: person.id, createdBy: me.id }); placed++;
        }
        for (let i = 0; i < add.length; i += 1000) await tx.insert(a).values(add.slice(i, i + 1000));
      }
      await record(tx, req, { area: 'duty', action: 'CREATE', entity: 'duty_week', entityId: week!.id, summary: `Lập lịch khám ${weekName(start)}: ${made.length} ô, chép ${placed} lượt xếp${skipped.length ? `, bỏ qua ${skipped.length} lượt` : ''}` });
      return { made: made.length, placed, warnings: [...skipped, ...noted] };
    }).catch((e: unknown): never => { if (pgCode(e) === '23505') throw new AppError(409, 'Tuần này đã có lịch'); throw e; });
    return reply.status(201).send({ message: `Đã lập ${weekName(start)}: ${out.made} ô${v.withPeople ? `, ${out.placed} lượt xếp` : ''}`, warnings: out.warnings });
  });
  app.put('/api/duty/weeks/:id', run, async (req) => {
    const id = idOf(req), v = parse(WeekInput, req.body);
    await db.transaction(async (tx) => {
      const x = await lockWeek(tx, id); assertFresh(x, v.updatedAt); const lockAt = new Date(v.lockAt);
      if (isLocked(x) && +lockAt !== +x.lockAt) throw new AppError(409, 'Lịch đã chốt. Muốn đổi mốc thì mở chốt trước.', { lockAt: 'Lịch đã chốt' });
      await tx.update(w).set({ lockAt, note: v.note, updatedAt: new Date() }).where(eq(w.id, id));
      await record(tx, req, { area: 'duty', action: 'UPDATE', entity: 'duty_week', entityId: id, summary: `Sửa thông tin ${weekName(x.startDay)}`, before: { lockAt: x.lockAt.toISOString(), note: x.note }, after: { lockAt: v.lockAt, note: v.note } });
    });
    return { message: 'Đã lưu' };
  });
  app.post('/api/duty/weeks/:id/state', run, async (req) => {
    const id = idOf(req), v = parse(WeekAction, req.body), { me } = sessionOf(req), askFull = await conf.get<boolean>('duty.fullBeforeOpen');
    const message = await db.transaction(async (tx) => {
      const x = await lockWeek(tx, id), now = new Date(), name = weekName(x.startDay), log = (action: string, summary: string) => record(tx, req, { area: 'duty', action, entity: 'duty_week', entityId: id, summary: v.reason ? `${summary}. Lý do: ${v.reason}` : summary });
      if (v.action === 'open') {
        if (x.state !== 'DRAFT') throw new AppError(409, 'Lịch này đã công bố');
        const rows = await tx.select({ post: p.id, need: p.need, n: sql<number>`(select count(*)::int from duty_assignments z where z.post_id = duty_posts.id)` }).from(p).where(eq(p.weekId, id)), missing = rows.filter((r) => r.n < r.need).length;
        if (!rows.length) throw new AppError(400, 'Tuần này chưa mở phòng nào');
        if (missing && !v.anyway && askFull) throw new AppError(409, `Còn ${missing} ô chưa đủ người. Vẫn công bố?`, { anyway: String(missing) });
        await tx.update(w).set({ state: 'OPEN', openedAt: now, updatedAt: now }).where(eq(w.id, id)); await log('PUBLISH', `Công bố lịch khám ${name}${missing ? `, còn ${missing} ô chưa đủ người` : ''}`);
        const per = await tx.select({ id: a.personId, n: count() }).from(a).innerJoin(p, eq(p.id, a.postId)).where(eq(p.weekId, id)).groupBy(a.personId), by = new Map<number, number[]>();
        for (const r of per) { const l = by.get(r.n); if (l) l.push(r.id); else by.set(r.n, [r.id]); }
        for (const [n, ids] of by) await notify(tx, ids, { area: 'duty', title: `Đã có lịch khám ${name}`, body: `Bạn có ${n} ca khám.`, link: link(x.startDay) }, me.id);
        return `Đã công bố và báo cho ${per.length} bác sĩ`;
      }
      if (v.action === 'lock') {
        if (x.state === 'DRAFT') throw new AppError(409, 'Hãy công bố lịch trước khi chốt'); if (isLocked(x)) throw new AppError(409, 'Lịch này đã chốt');
        await tx.update(w).set({ state: 'LOCKED', lockedAt: now, updatedAt: now }).where(eq(w.id, id)); await log('LOCK', `Chốt lịch khám ${name}`); return 'Đã chốt lịch';
      }
      if (!isLocked(x)) throw new AppError(409, 'Lịch này chưa chốt'); if (!v.reason) throw new AppError(400, 'Hãy ghi lý do mở chốt', { reason: 'Ghi lý do mở chốt' });
      const lockAt = v.lockAt ? new Date(v.lockAt) : null; if (!lockAt || lockAt <= now) throw new AppError(400, 'Mốc chốt mới phải ở sau lúc này', { lockAt: 'Mốc chốt mới phải ở sau lúc này' });
      await tx.update(w).set({ state: 'OPEN', lockedAt: null, lockAt, updatedAt: now }).where(eq(w.id, id)); await log('UNLOCK', `Mở chốt lịch khám ${name}`); return 'Đã mở chốt';
    });
    return { message };
  });
  app.delete('/api/duty/weeks/:id', run, async (req) => {
    const id = idOf(req), { me } = sessionOf(req), { reason } = parse(z.object({ reason: z.string().trim().max(500).default('') }), req.query);
    await db.transaction(async (tx) => {
      const x = await lockWeek(tx, id), rows = await tx.select({ day: p.day, who: a.personId }).from(a).innerJoin(p, eq(p.id, a.postId)).where(eq(p.weekId, id)), past = rows.filter((r) => r.day <= today()).length;
      if (past && x.state !== 'DRAFT') throw new AppError(409, `Tuần này đã có ${past} lượt khám diễn ra nên phải giữ lại để đối chiếu`);
      if (x.state !== 'DRAFT' && !reason) throw new AppError(400, 'Lịch đã công bố. Hãy ghi lý do xoá.', { reason: 'Ghi lý do xoá' });
      await record(tx, req, { area: 'duty', action: 'DELETE', entity: 'duty_week', entityId: id, summary: `Xoá lịch khám ${weekName(x.startDay)} (${rows.length} lượt xếp)${reason ? `. Lý do: ${reason}` : ''}` });
      if (x.state !== 'DRAFT') await notify(tx, rows.map((r) => r.who), { area: 'duty', title: `Lịch khám ${weekName(x.startDay)} đã huỷ`, body: reason, urgent: true }, me.id);
      await tx.delete(w).where(eq(w.id, id));
    });
    return { message: 'Đã xoá lịch tuần này' };
  });

  /** Mở, đóng hay đổi cách mở phòng; người đang xếp được mang theo khi còn hợp lý. */
  app.put('/api/duty/weeks/:id/cells', run, async (req) => {
    const id = idOf(req), v = parse(CellsInput, req.body), { me } = sessionOf(req);
    const message = await db.transaction(async (tx) => {
      const x = await lockWeek(tx, id), end = addDays(x.startDay, 6), keys = new Set(v.cells.map((c) => `${c.day}|${c.roomId}`)), wanted = v.mode === 'CLOSED' ? [] : await tx.select().from(dutyShifts).where(and(eq(dutyShifts.active, true), eq(dutyShifts.span, v.mode)));
      if (v.cells.some((c) => c.day < x.startDay || c.day > end)) throw new AppError(400, 'Có ngày nằm ngoài tuần này');
      if (v.mode !== 'CLOSED' && !wanted.length) throw new AppError(400, v.mode === 'WHOLE' ? 'Chưa có ca cả ngày nào đang dùng' : 'Chưa có ca theo buổi nào đang dùng');
      const roomIds = [...new Set(v.cells.map((c) => c.roomId))], rooms = await tx.select().from(clinicRooms).where(inArray(clinicRooms.id, roomIds)); if (rooms.length !== roomIds.length) throw new AppError(404, 'Có phòng không còn nữa');
      const now = (await postsOf(tx, id)).filter((q) => keys.has(`${q.day}|${q.roomId}`)), spans = new Map((await tx.select({ id: dutyShifts.id, span: dutyShifts.span }).from(dutyShifts)).map((s) => [s.id, s.span]));
      const gone = now.filter((q) => (v.mode === 'CLOSED' ? true : spans.get(q.shiftId) !== v.mode && spans.get(q.shiftId) !== 'FREE')), have = new Set(now.map((q) => `${q.day}|${q.roomId}|${q.shiftId}`));
      guard(x, [...gone, ...v.cells.flatMap((c) => wanted.map((s) => shiftSpan(c.day, s.startTime, s.endTime)))], true, v.reason);
      const who = gone.length ? await tx.select({ postId: a.postId, personId: a.personId, source: a.source, note: a.note, createdBy: a.createdBy }).from(a).where(inArray(a.postId, gone.map((q) => q.id))) : [], add: (typeof p.$inferInsert)[] = [];
      for (const c of v.cells) for (const s of wanted) if (!have.has(`${c.day}|${c.roomId}|${s.id}`)) add.push({ weekId: id, day: c.day, roomId: c.roomId, shiftId: s.id, need: Math.max(1, ...gone.filter((q) => q.day === c.day && q.roomId === c.roomId).map((q) => q.need)) });
      // Đổi từ buổi sang cả ngày: chỉ người có mặt ở mọi buổi mới được mang sang.
      const carry: { day: string; roomId: number; personId: number; row: (typeof who)[number] }[] = [], lost: number[] = [];
      for (const c of v.cells) { const cell = gone.filter((q) => q.day === c.day && q.roomId === c.roomId), inCell = who.filter((r) => cell.some((q) => q.id === r.postId)); for (const personId of new Set(inCell.map((r) => r.personId))) { const rows = inCell.filter((r) => r.personId === personId); if (v.mode !== 'CLOSED' && rows.length === cell.length) carry.push({ ...c, personId, row: rows[0]! }); else lost.push(personId); } }
      if (lost.length && !v.anyway) throw new AppError(409, `${new Set(lost).size} bác sĩ đang xếp ở đây sẽ bị bỏ khỏi lịch. Vẫn đổi?`, { anyway: String(new Set(lost).size) });
      const names = new Map((await peopleBy(tx, [...new Set(who.map((r) => r.personId))])).map((q) => [q.id, q]));
      if (gone.length) await tx.delete(p).where(inArray(p.id, gone.map((q) => q.id)));
      const made = add.length ? await tx.insert(p).values(add).returning({ id: p.id, day: p.day, roomId: p.roomId }) : [], rows = made.flatMap((m) => carry.filter((c) => c.day === m.day && c.roomId === m.roomId).map((c) => ({ postId: m.id, personId: c.personId, source: c.row.source, note: c.row.note, createdBy: c.row.createdBy })));
      if (rows.length) await tx.insert(a).values(rows);
      const label = v.mode === 'CLOSED' ? 'Đóng phòng' : v.mode === 'WHOLE' ? 'Mở phòng cả ngày' : 'Mở phòng theo buổi', where = v.cells.length > 6 ? `${v.cells.length} ô` : v.cells.map((c) => `${rooms.find((r) => r.id === c.roomId)!.code} ngày ${dm(c.day)}`).join('; ');
      await record(tx, req, { area: 'duty', action: 'ROOM', entity: 'duty_week', entityId: id, summary: `${label}: ${where}${lost.length ? `. Bỏ ${[...new Set(lost)].map((i) => names.get(i)!.name).join(', ')}` : ''}${v.reason ? `. Lý do: ${v.reason}` : ''}` });
      if (x.state !== 'DRAFT') await notify(tx, lost, { area: 'duty', title: 'Bạn được bỏ khỏi ca khám', body: `${label}: ${where}`, link: link(x.startDay), urgent: true }, me.id);
      return `${label}: ${where}`;
    });
    return { message };
  });
  app.put('/api/duty/posts/:id', run, async (req) => {
    const id = idOf(req), v = parse(PostInput, req.body);
    await db.transaction(async (tx) => {
      const q = (await postsById(tx, [id])).get(id); if (!q) throw new AppError(404, 'Ô này không còn nữa'); const x = await lockWeek(tx, q.weekId); guard(x, [q], true, v.reason);
      await tx.update(p).set({ need: v.need, note: v.note }).where(eq(p.id, id));
      await record(tx, req, { area: 'duty', action: 'ROOM', entity: 'duty_week', entityId: x.id, summary: `Sửa ô ${slotText(q)}: cần ${v.need} người${v.note ? `, ghi chú "${v.note}"` : ''}${v.reason ? `. Lý do: ${v.reason}` : ''}`, before: { need: q.need, note: q.note }, after: { need: v.need, note: v.note } });
    });
    return { message: 'Đã lưu' };
  });

  /** Xếp người. Khoa nào xếp người khoa đó; phòng điều hành xếp được mọi người. */
  app.post('/api/duty/weeks/:id/people', { preHandler: need('duty.arrange', 'duty.run') }, async (req) => {
    const id = idOf(req), v = parse(DutyEdit, req.body), { me } = sessionOf(req), canRun = me.access['duty.run'] !== undefined, limits = await limitsOf(conf);
    const r = await db.transaction(async (tx) => {
      const x = await lockWeek(tx, id), all = [...v.remove, ...v.add], posts = await postsById(tx, [...new Set(all.map((s) => s.postId))]), who = await peopleBy(tx, [...new Set(all.map((s) => s.personId))]);
      if ([...posts.values()].some((q) => q.weekId !== id) || posts.size !== new Set(all.map((s) => s.postId)).size) throw new AppError(409, 'Lịch vừa có người sửa. Hãy xem lại rồi làm tiếp.');
      const other = who.find((q) => !mayArrange(me, q.unitId)); if (other) throw new AppError(403, `${other.name} thuộc ${other.unit || 'đơn vị khác'}, ngoài phạm vi bạn được xếp`);
      const late = guard(x, [...posts.values()], canRun, v.reason); if (v.anyway && !canRun) throw new AppError(403, 'Chỉ người điều hành lịch khám mới được xếp vượt quy định'); if (v.anyway && !v.reason) throw new AppError(400, 'Hãy ghi lý do xếp vượt quy định', { reason: 'Ghi lý do' });
      const res = await applyEdit(tx, limits, { remove: v.remove, add: v.add, source: late || v.anyway ? 'ADJUSTED' : 'ARRANGED', note: v.reason, by: me.id, anyway: v.anyway }), text = editText(res);
      await record(tx, req, { area: 'duty', action: v.anyway && res.forced.length ? 'OVERRIDE' : !res.out.length ? 'ASSIGN' : !res.in.length ? 'UNASSIGN' : 'MOVE', entity: 'duty_week', entityId: id, summary: `${text.charAt(0).toUpperCase()}${text.slice(1)}${res.forced.length ? `. Vượt quy định: ${res.forced.join('; ')}` : ''}${v.reason ? `. Lý do: ${v.reason}` : ''}`, unitId: who[0]?.unitId });
      await tell(tx, x, res, me.id, v.reason); return res;
    });
    const text = editText(r);
    return { message: text.length < 120 ? `Đã ${text}` : r.in.length ? (r.out.length ? 'Đã đổi lịch' : 'Đã xếp vào lịch') : 'Đã bỏ khỏi lịch', warnings: [...r.forced, ...r.warnings] };
  });

  /** Bác sĩ tự nhận ca trống, tự bỏ ca mình đã nhận. */
  app.post('/api/duty/posts/:id/self', async (req) => {
    const id = idOf(req), { me } = sessionOf(req), { on } = parse(z.object({ on: z.boolean() }), req.body), allow = await conf.get<boolean>('duty.selfRegister'), limits = await limitsOf(conf);
    await db.transaction(async (tx) => {
      const q0 = (await postsById(tx, [id])).get(id); if (!q0) throw new AppError(404, 'Ô này không còn nữa'); const x = await lockWeek(tx, q0.weekId);
      if (x.state === 'DRAFT') throw new AppError(409, 'Lịch này chưa công bố'); if (isLocked(x)) throw new AppError(409, 'Lịch đã chốt. Hãy gửi yêu cầu đổi lịch.'); if (q0.start <= Date.now()) throw new AppError(409, 'Ca này đã bắt đầu hoặc đã qua');
      if (on && !allow) throw new AppError(403, 'Bệnh viện chưa cho tự nhận ca. Hãy nhờ người xếp lịch của khoa.');
      if (!on) { const [mine] = await tx.select().from(a).where(and(eq(a.postId, id), eq(a.personId, me.id))); if (mine && mine.source !== 'SELF') throw new AppError(409, 'Ca này do người xếp lịch xếp. Hãy gửi yêu cầu đổi lịch.'); }
      const s = [{ postId: id, personId: me.id }], res = await applyEdit(tx, limits, { remove: on ? [] : s, add: on ? s : [], source: 'SELF', by: me.id, capacity: true });
      await record(tx, req, { area: 'duty', action: on ? 'SELF_ASSIGN' : 'SELF_UNASSIGN', entity: 'duty_week', entityId: x.id, summary: `${me.fullName} tự ${on ? 'nhận' : 'bỏ'} ${slotText((res.in[0] ?? res.out[0])!.post)}`, unitId: res.in[0]?.person.unitId });
    });
    return { message: on ? 'Đã nhận ca' : 'Đã bỏ ca' };
  });

  app.get('/api/duty/mine', async (req): Promise<MyDuty[]> => {
    const { me } = sessionOf(req), q = parse(z.object({ from: Day.optional(), to: Day.optional() }), req.query), from = q.from ?? today(), to = q.to ?? addDays(from, 42);
    const rows = (await dutiesOf(db, [me.id], from, to)).get(me.id)!, ids = [...new Set(rows.map((r) => r.weekId))]; if (!rows.length) return [];
    const weeks = new Map((await db.select().from(w).where(inArray(w.id, ids))).map((x) => [x.id, x])), self = new Set((await db.select({ id: a.postId }).from(a).where(and(eq(a.personId, me.id), eq(a.source, 'SELF'), inArray(a.postId, rows.map((r) => r.id))))).map((x) => x.id));
    const wait = new Set((await db.select({ id: dutyChanges.postId }).from(dutyChanges).where(and(eq(dutyChanges.outId, me.id), inArray(dutyChanges.state, ['PEER', 'REVIEW'])))).map((x) => x.id));
    return rows.filter((r) => weeks.get(r.weekId)!.state !== 'DRAFT').sort((x, y) => x.start - y.start).map((r) => ({ postId: r.id, day: r.day, room: r.roomCode, roomName: r.roomName, shift: r.shiftName, start: r.startTime, end: r.endTime, location: r.location, state: weeks.get(r.weekId)!.state, locked: isLocked(weeks.get(r.weekId)!), self: self.has(r.id), waiting: wait.has(r.id) }));
  });
  app.get('/api/duty/weeks/:id/log', { preHandler: need('duty.arrange', 'duty.run') }, async (req): Promise<DutyLogItem[]> => (await db.select().from(activities).where(and(eq(activities.entity, 'duty_week'), eq(activities.entityId, String(idOf(req))))).orderBy(desc(activities.at), desc(activities.id)).limit(300)).map((x) => { const [summary, reason = ''] = x.summary.split('. Lý do: '); return { id: x.id, at: x.at.toISOString(), who: x.actorName, action: x.action, summary: summary!, reason }; }));

  /** Hôm nay ai ngồi phòng nào, đã nhận phòng chưa. */
  app.get('/api/duty/live', async (req): Promise<LiveRoom[]> => {
    const { day = today() } = parse(z.object({ day: Day.optional() }), req.query), can = arranger(req);
    const [week] = await db.select().from(w).where(eq(w.startDay, monday(day))); if (!week || (week.state === 'DRAFT' && !can.arrange)) return [];
    const posts = (await postsOf(db, week.id)).filter((x) => x.day === day).sort((x, y) => x.start - y.start || x.roomCode.localeCompare(y.roomCode, 'vi', { numeric: true })); if (!posts.length) return [];
    const who = await db.select({ postId: a.postId, id: a.personId, name: people.fullName, unit: sql<string>`coalesce(nullif(${units.shortName}, ''), ${units.name}, '')` }).from(a).innerJoin(people, and(eq(people.id, a.personId), isNull(people.deletedAt))).leftJoin(units, eq(units.id, people.unitId)).where(inArray(a.postId, posts.map((x) => x.id)));
    const visits = await db.select({ postId: roomVisits.postId, id: roomVisits.personId, at: roomVisits.arrivedAt, method: roomVisits.method }).from(roomVisits).where(inArray(roomVisits.postId, posts.map((x) => x.id))).orderBy(asc(roomVisits.arrivedAt)), aways = can.arrange ? await awaysOf(db, [...new Set(who.map((x) => x.id))], day, day) : null;
    return posts.map((x) => ({ roomId: x.roomId, room: x.roomCode, name: x.roomName, shift: x.shiftName, start: x.startTime, end: x.endTime, need: x.need, people: who.filter((y) => y.postId === x.id).map((y) => { const s = visits.find((z) => z.postId === x.id && z.id === y.id); return { id: y.id, name: y.name, unit: y.unit, away: !!aways?.get(y.id)?.some((z) => z.mark), arrivedAt: s?.at.toISOString() ?? null, byPin: s?.method === 'PIN' }; }) }));
  });
}
