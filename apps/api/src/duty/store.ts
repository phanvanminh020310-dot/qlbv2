/** Đọc và sửa lịch khám. Mọi đường sửa (xếp tay, đổi bác sĩ) đều đi qua `applyEdit`. */
import { and, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { Me } from '@qlbs/contracts';
import { addDays, blocked, checkDuty, dm, isLocked, monday, shiftSpan, type Away, type DutyLimits, type DutyPost, type DutyProblem } from '@qlbs/rules';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import type { DutySource } from '../db/schema/duty.ts';
import type { Tx } from '../lib/db.ts';
import { AppError } from '../lib/errors.ts';
import { canIn } from '../lib/reach.ts';
import type { Settings } from '../settings/service.ts';

const { dutyPosts, dutyAssignments, dutyWeeks, dutyShifts, clinicRooms, people, units, absences, catalogItems, dutyChanges, timeMarks, timeCodes } = t;
export type Week = typeof dutyWeeks.$inferSelect;
type Read = Pick<Db, 'select'>;
export interface FullPost extends DutyPost { weekId: number; roomName: string; location: string; shiftName: string; startTime: string; endTime: string; note: string }
export interface FullPerson { id: number; name: string; unitId: number | null; unit: string; active: boolean; doctor: boolean }
export const unitShort = sql<string>`coalesce(nullif(${units.shortName}, ''), ${units.name}, '')`;
/** P2 đứng trước P10. */
export const byRoom = (x: { sortOrder: number; code: string }, y: { sortOrder: number; code: string }) => x.sortOrder - y.sortOrder || x.code.localeCompare(y.code, 'vi', { numeric: true });
export const slotText = (p: FullPost) => `${p.roomCode} ${p.shiftName.toLowerCase()} ngày ${dm(p.day)}`;

/** Đọc trước khi mở giao dịch: đọc bên trong sẽ cần thêm một kết nối và có thể tự khoá nhau. */
export async function limitsOf(conf: Settings): Promise<DutyLimits> {
  const v = Object.fromEntries((await conf.all()).map((s) => [s.key, s.value]));
  return { perDay: v['duty.perDay'] as number, perWeek: v['duty.perWeek'] as number, nightPerWeek: v['duty.nightPerWeek'] as number, hoursPerDay: v['duty.hoursPerDay'] as number, hoursPerWeek: v['duty.hoursPerWeek'] as number, restHours: v['duty.restHours'] as number, otherUnit: v['duty.otherUnit'] as DutyLimits['otherUnit'] };
}
const postCols = { p: dutyPosts, code: clinicRooms.code, roomName: clinicRooms.name, location: clinicRooms.location, unitId: clinicRooms.unitId, s: dutyShifts };
type PostRow = { p: typeof dutyPosts.$inferSelect; code: string; roomName: string; location: string; unitId: number | null; s: typeof dutyShifts.$inferSelect };
const toPost = ({ p, code, roomName, location, unitId, s }: PostRow): FullPost => ({ id: p.id, weekId: p.weekId, day: p.day, roomId: p.roomId, roomCode: code, roomName, location, roomUnitId: unitId, shiftId: p.shiftId, shiftCode: s.code, shiftName: s.name, startTime: s.startTime, endTime: s.endTime, night: s.night, need: p.need, note: p.note, ...shiftSpan(p.day, s.startTime, s.endTime) });
const fromPosts = (db: Read) => db.select(postCols).from(dutyPosts).innerJoin(clinicRooms, eq(clinicRooms.id, dutyPosts.roomId)).innerJoin(dutyShifts, eq(dutyShifts.id, dutyPosts.shiftId));

export const postsOf = async (db: Read, weekId: number) => (await fromPosts(db).where(eq(dutyPosts.weekId, weekId))).map(toPost);
export const postsById = async (db: Read, ids: number[]) => new Map(ids.length ? (await fromPosts(db).where(inArray(dutyPosts.id, ids))).map((r) => [r.p.id, toPost(r)]) : []);
/** Mọi ca của những người này trong khoảng ngày, không kể tuần nào. */
export async function dutiesOf(db: Read, ids: number[], from: string, to: string): Promise<Map<number, FullPost[]>> {
  const out = new Map<number, FullPost[]>(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const rows = await db.select({ ...postCols, who: dutyAssignments.personId }).from(dutyPosts).innerJoin(clinicRooms, eq(clinicRooms.id, dutyPosts.roomId)).innerJoin(dutyShifts, eq(dutyShifts.id, dutyPosts.shiftId)).innerJoin(dutyAssignments, eq(dutyAssignments.postId, dutyPosts.id))
    .where(and(inArray(dutyAssignments.personId, ids), gte(dutyPosts.day, from), lte(dutyPosts.day, to)));
  for (const r of rows) out.get(r.who)!.push(toPost(r));
  return out;
}
/** Lịch học, và ngày bảng công đang chấm ký hiệu có nghĩa là vắng (phép, ốm, công tác). Phần mềm đọc thẳng bảng công nên không ai phải khai lần nữa. */
export async function awaysOf(db: Read, ids: number[], from: string, to: string): Promise<Map<number, Away[]>> {
  const out = new Map<number, Away[]>(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const rows = await db.select().from(absences).where(and(inArray(absences.personId, ids), eq(absences.kind, 'STUDY'), eq(absences.state, 'OK'), lte(absences.fromDay, to), gte(absences.toDay, from)));
  for (const r of rows) out.get(r.personId)!.push({ from: r.fromDay, to: r.toDay, part: r.part, weekdays: r.weekdays });
  const marks = await db.select({ personId: timeMarks.personId, day: timeMarks.day, name: timeCodes.name }).from(timeMarks).innerJoin(timeCodes, eq(timeCodes.id, timeMarks.codeId)).where(and(inArray(timeMarks.personId, ids), gte(timeMarks.day, from), lte(timeMarks.day, to), isNotNull(timeCodes.away)));
  for (const r of marks) out.get(r.personId)!.push({ from: r.day, to: r.day, part: 'DAY', mark: r.name });
  return out;
}
export async function peopleBy(db: Read, ids: number[] | 'DOCTORS', extra: number[] = []): Promise<FullPerson[]> {
  const doctor = sql<boolean>`coalesce((${catalogItems.flags}->>'doctor')::boolean, false)`;
  const some = (v: number[]) => (v.length ? inArray(people.id, v) : sql`false`);
  return db.select({ id: people.id, name: people.fullName, unitId: people.unitId, unit: unitShort, active: sql<boolean>`${people.active} and ${people.deletedAt} is null`, doctor }).from(people).leftJoin(units, eq(units.id, people.unitId)).leftJoin(catalogItems, eq(catalogItems.id, people.professionId))
    .where(ids === 'DOCTORS' ? or(and(eq(people.active, true), isNull(people.deletedAt), doctor), some(extra)) : some([...ids, ...extra])).orderBy(people.fullName, people.id);
}
/** Mỗi lúc chỉ một người sửa một tuần, nên không thể xếp chồng hay quá số ca khi hai người bấm cùng lúc. */
export async function lockWeek(tx: Tx, id: number): Promise<Week> {
  await tx.execute(sql`select pg_advisory_xact_lock(4200, ${id})`);
  const [w] = await tx.select().from(dutyWeeks).where(eq(dutyWeeks.id, id)).for('update').limit(1);
  if (!w) throw new AppError(404, 'Tuần này không còn nữa. Hãy tải lại trang.');
  return w;
}

/** Kiểm nhiều người cho cùng một ca trong một lượt đọc. Mốc chốt và ca đã qua do bên gọi quyết định vì còn tuỳ quyền. */
export async function checkMany(db: Read, limits: DutyLimits, post: FullPost, list: FullPerson[]): Promise<Map<number, { problems: DutyProblem[]; shifts: number }>> {
  const from = addDays(monday(post.day), -1), ids = list.map((x) => x.id), duties = await dutiesOf(db, ids, from, addDays(from, 8)), aways = await awaysOf(db, ids, post.day, addDays(post.day, 1)), now = Math.min(Date.now(), post.start - 1);
  return new Map(list.map((person) => {
    const others = duties.get(person.id)!;
    return [person.id, { problems: checkDuty({ post, person, limits, aways: aways.get(person.id)!, others, already: others.some((d) => d.id === post.id), now }), shifts: new Set(others.filter((d) => d.weekId === post.weekId).map((d) => `${d.day}|${d.shiftId}`)).size }];
  }));
}

export interface Slot { postId: number; personId: number }
export interface EditPlan { remove: Slot[]; add: Slot[]; source: DutySource; note?: string; by: number; /** Bỏ qua các lý do chặn, trừ việc đã có sẵn trong ô. */ anyway?: boolean; keepChange?: number }
export interface EditResult { out: { post: FullPost; person: FullPerson }[]; in: { post: FullPost; person: FullPerson }[]; warnings: string[]; forced: string[] }
/** Bên gọi đã khoá tuần, đã kiểm tra quyền và mốc chốt. Bỏ trước rồi thêm, từng người kiểm tra với lịch vừa sửa xong. */
export async function applyEdit(tx: Tx, limits: DutyLimits, plan: EditPlan): Promise<EditResult> {
  const posts = await postsById(tx, [...new Set([...plan.remove, ...plan.add].map((x) => x.postId))]), who = new Map((await peopleBy(tx, [...new Set([...plan.remove, ...plan.add].map((x) => x.personId))])).map((p) => [p.id, p]));
  const get = (s: Slot) => { const post = posts.get(s.postId), person = who.get(s.personId); if (!post || !person) throw new AppError(409, 'Lịch vừa có người sửa. Hãy xem lại rồi làm tiếp.'); return { post, person }; };
  const res: EditResult = { out: [], in: [], warnings: [], forced: [] };
  for (const s of plan.remove) {
    const x = get(s), gone = await tx.delete(dutyAssignments).where(and(eq(dutyAssignments.postId, s.postId), eq(dutyAssignments.personId, s.personId))).returning({ id: dutyAssignments.id });
    if (!gone.length) throw new AppError(409, `${x.person.name} không còn ở ${slotText(x.post)}. Lịch vừa có người sửa.`);
    res.out.push(x);
    await tx.update(dutyChanges).set({ state: 'CANCELLED', answer: 'Lịch đã đổi nên yêu cầu không còn hiệu lực', updatedAt: new Date() })
      .where(and(inArray(dutyChanges.state, ['UNIT', 'REVIEW']), or(and(eq(dutyChanges.postId, s.postId), eq(dutyChanges.outId, s.personId)), and(eq(dutyChanges.otherPostId, s.postId), eq(dutyChanges.inId, s.personId))), sql`${dutyChanges.id} <> ${plan.keepChange ?? 0}`));
  }
  const adds = plan.add.map((s) => ({ s, ...get(s) })).sort((a, b) => a.post.start - b.post.start || a.post.id - b.post.id);
  for (const { s, post, person } of adds) {
    const list = (await checkMany(tx, limits, post, [person])).get(person.id)!.problems, stop = blocked(list);
    const text = (p: { text: string }) => `${person.name}, ${slotText(post)}: ${p.text.charAt(0).toLowerCase()}${p.text.slice(1)}`;
    if (stop.length && (!plan.anyway || stop.some((p) => p.code === 'ALREADY'))) throw new AppError(409, `${text(stop[0]!)}.`, { [stop.some((p) => p.code === 'ALREADY') ? 'already' : 'rule']: stop.map((p) => p.text).join('; ') });
    res.forced.push(...stop.map(text)); res.warnings.push(...list.filter((p) => !p.block).map(text));
    await tx.insert(dutyAssignments).values({ postId: s.postId, personId: s.personId, source: plan.source, note: plan.note ?? '', createdBy: plan.by });
    res.in.push({ post, person });
  }
  return res;
}
const groupNames = (rows: EditResult['in']) => { const m = new Map<string, string[]>(); for (const { post, person } of rows) { const l = m.get(person.name), s = slotText(post); if (l) l.push(s); else m.set(person.name, [s]); } return [...m].map(([n, l]) => `${n} (${l.join('; ')})`).join(', '); };
export const editText = (r: EditResult) => [r.in.length ? `xếp ${groupNames(r.in)}` : '', r.out.length ? `bỏ ${groupNames(r.out)}` : ''].filter(Boolean).join('; ');
/** Người ở đơn vị mình phụ trách, hoặc mình lập lịch toàn viện. */
export const mayArrange = (me: Me, unitId: number | null) => canIn(me, 'duty.arrange', unitId) || me.access['duty.run'] === 'ALL';
export const frozen = (w: Week, p: { start: number }, now = Date.now()) => (isLocked(w, now) ? 'LOCKED' : p.start <= now && w.state !== 'DRAFT' ? 'PAST' : null);
