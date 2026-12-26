/** Lúc này ai đang trực phòng nào, và máy nào đang được mở. */
import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { addDays, awayHits, shiftSpan, today, weekday } from '@qlbs/rules';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { awaysOf } from '../duty/store.ts';

const { dutyPosts: p, dutyWeeks: w, dutyShifts: s, dutyAssignments: a, clinicRooms: r, people, kioskUnlocks: u } = t;
type Read = Pick<Db, 'select'>;
export interface OnDuty { roomId: number; postId: number; day: string; shift: string; shiftCode: string; startTime: string; endTime: string; start: number; end: number; personId: number; name: string }
/** Ca đang diễn ra đúng giờ này, tuần đã công bố, người đang làm việc và không vắng mặt. */
export async function onDuty(db: Read, now = Date.now(), roomId?: number): Promise<OnDuty[]> {
  const day = today(now), rows = await db.select({ roomId: p.roomId, postId: p.id, day: p.day, shift: s.name, shiftCode: s.code, startTime: s.startTime, endTime: s.endTime, personId: people.id, name: people.fullName })
    .from(a).innerJoin(p, eq(p.id, a.postId)).innerJoin(w, eq(w.id, p.weekId)).innerJoin(s, eq(s.id, p.shiftId)).innerJoin(r, eq(r.id, p.roomId)).innerJoin(people, eq(people.id, a.personId))
    .where(and(inArray(p.day, [addDays(day, -1), day]), ne(w.state, 'DRAFT'), eq(r.active, true), eq(people.active, true), isNull(people.deletedAt), roomId === undefined ? undefined : eq(p.roomId, roomId))).orderBy(asc(s.startTime), asc(a.id));
  const live = rows.map((x) => ({ ...x, ...shiftSpan(x.day, x.startTime, x.endTime) })).filter((x) => x.start <= now && now < x.end); if (!live.length) return [];
  const aways = await awaysOf(db, [...new Set(live.map((x) => x.personId))], addDays(day, -1), addDays(day, 1));
  return live.filter((x) => !aways.get(x.personId)!.some((v) => !v.study && awayHits(v, x)));
}
export const signOf = (l: OnDuty[]) => l.map((x) => `${x.postId}:${x.personId}:${x.end}`).sort().join('|');
export const freeDay = (rule: string, l: OnDuty[]) => { const days = rule === 'SAT_SUN' ? [6, 7] : rule === 'SUN' ? [7] : []; return l.length > 0 && l.every((x) => days.includes(weekday(x.day))); };

export type Unlock = typeof u.$inferSelect;
/** Những lần mở còn hiệu lực của các phòng. Hết ca, đổi ca hay đổi người thì lần mở đó hết hiệu lực dù chưa ai đóng. */
export async function unlocksOf(db: Read, duty: OnDuty[], now = Date.now(), roomId?: number): Promise<{ open: Unlock[]; stale: Unlock[] }> {
  const rows = await db.select().from(u).where(and(isNull(u.endedAt), roomId === undefined ? undefined : eq(u.roomId, roomId))).orderBy(asc(u.openedAt), asc(u.id)), open: Unlock[] = [], stale: Unlock[] = [];
  for (const x of rows) { const here = duty.filter((d) => d.roomId === x.roomId); (x.until.getTime() > now && (x.method === 'FACE' ? here.some((d) => d.postId === x.postId && d.personId === x.personId) : !!here.length && signOf(here) === x.roster) ? open : stale).push(x); }
  return { open, stale };
}
/** Mở khẩn cấp cả phòng đứng trước, rồi tới lần mở mới nhất của riêng máy. */
export const openFor = (open: Unlock[], roomId: number, terminalId: number) => open.findLast((x) => x.roomId === roomId && x.terminalId === null) ?? open.findLast((x) => x.terminalId === terminalId);
