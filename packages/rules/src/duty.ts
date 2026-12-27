/** Quy tắc xếp lịch khám. Giao diện và máy chủ dùng chung nên báo giống nhau. Hàm thuần. */
import { addDays, dayMs, dm, monday, weekday } from './time.ts';

export type ShiftSpan = 'HALF' | 'WHOLE' | 'FREE';
/** 0 là không giới hạn. */
export interface DutyLimits { perDay: number; perWeek: number; nightPerWeek: number; hoursPerDay: number; hoursPerWeek: number; restHours: number; otherUnit: 'ALLOW' | 'WARN' | 'BLOCK' }
export const NO_LIMITS: DutyLimits = { perDay: 0, perWeek: 0, nightPerWeek: 0, hoursPerDay: 0, hoursPerWeek: 0, restHours: 0, otherUnit: 'WARN' };

export interface DutyPost { id: number; day: string; roomId: number; roomCode: string; roomUnitId: number | null; shiftId: number; shiftCode: string; night: boolean; start: number; end: number; hours: number; need: number }
export interface DutyPerson { id: number; unitId: number | null; active: boolean; doctor: boolean }
/** Buổi học, hoặc ngày bảng công đang chấm phép, ốm, công tác: khi đó `mark` là tên ký hiệu. Cả hai chỉ nhắc, không chặn. */
export interface Away { from: string; to: string; part: AwayPart; weekdays?: number[]; mark?: string }
export type AwayPart = 'DAY' | 'MORNING' | 'AFTERNOON' | 'EVENING';
export type DutyProblemCode = 'INACTIVE' | 'NOT_DOCTOR' | 'ALREADY' | 'FULL' | 'LOCKED' | 'PAST' | 'AWAY' | 'STUDY' | 'OTHER_UNIT' | 'OVERLAP' | 'REST' | 'PER_DAY' | 'HOURS_DAY' | 'HOURS_WEEK' | 'PER_WEEK' | 'NIGHT_WEEK';
export interface DutyProblem { code: DutyProblemCode; block: boolean; text: string }

const HOUR = 3_600_000, num = (h: number) => (Number.isInteger(h) ? String(h) : h.toFixed(1).replace('.', ','));
export const awayOn = (a: Away, day: string) => a.from <= day && day <= a.to && (!a.weekdays?.length || a.weekdays.includes(weekday(day)));
const PART: Record<AwayPart, [number, number]> = { DAY: [0, 24], MORNING: [0, 12], AFTERNOON: [12, 18], EVENING: [18, 24] };
/** Buổi vắng có chạm vào khoảng giờ của ca không, kể cả phần ca kéo sang hôm sau. */
export function awayHits(a: Away, span: { day: string; start: number; end: number }): boolean {
  for (const day of [span.day, addDays(span.day, 1)]) {
    if (!awayOn(a, day)) continue;
    const [x, y] = PART[a.part];
    if (dayMs(day) + x * HOUR < span.end && span.start < dayMs(day) + y * HOUR) return true;
  }
  return false;
}

export interface DutyCheck {
  post: DutyPost; person: DutyPerson; limits: DutyLimits; aways: Away[];
  /** Các ca khác của người này trong tuần và quanh tuần đó. */
  others: DutyPost[];
  /** Số người khác đang ở ô này; bỏ trống nếu người xếp lịch được xếp quá số cần. */
  filled?: number;
  already?: boolean; locked?: boolean; now: number;
}
/**
 * Cùng ngày, cùng ca, nhiều phòng là một lượt khám: được phép và chỉ tính một lần.
 * Hai ca ban ngày liền nhau được phép; liền ca đêm thì phải có khoảng nghỉ.
 */
export function checkDuty(c: DutyCheck): DutyProblem[] {
  const out: DutyProblem[] = [], { post: s, person: u, limits: r } = c, bad = (code: DutyProblemCode, text: string, block = true) => out.push({ code, block, text });
  const same = (d: DutyPost) => d.day === s.day && d.shiftId === s.shiftId, others = c.others.filter((d) => d.id !== s.id);
  if (!u.active) bad('INACTIVE', 'Đã nghỉ việc');
  if (!u.doctor) bad('NOT_DOCTOR', 'Không phải bác sĩ');
  if (c.already) bad('ALREADY', 'Đã có trong ô này');
  else if (c.filled !== undefined && c.filled >= s.need) bad('FULL', 'Ô này đã đủ người');
  if (c.locked) bad('LOCKED', 'Lịch đã chốt');
  if (s.start <= c.now) bad('PAST', 'Ca đã bắt đầu hoặc đã qua');
  const hits = c.aways.filter((a) => awayHits(a, s)), mark = hits.find((a) => a.mark)?.mark;
  if (mark) bad('AWAY', `Bảng công đang chấm ${mark}`, false);
  if (hits.some((a) => !a.mark)) bad('STUDY', 'Có lịch học', false);
  if (s.roomUnitId && u.unitId !== s.roomUnitId && r.otherUnit !== 'ALLOW') bad('OTHER_UNIT', 'Khác khoa với phòng này', r.otherUnit === 'BLOCK');

  const where = (d: DutyPost) => `${d.shiftCode} ${d.roomCode} ngày ${dm(d.day)}`;
  let clash: DutyPost | undefined, near: DutyPost | undefined, gap = 0;
  for (const d of others) {
    if (same(d) && d.roomId !== s.roomId) continue;
    if (d.start < s.end && s.start < d.end) { clash ??= d; continue; }
    const g = s.start >= d.end ? s.start - d.end : d.start - s.end;
    if (near) continue;
    if (g === 0 ? s.night || d.night : r.restHours > 0 && g < r.restHours * HOUR) { near = d; gap = g; }
  }
  if (clash) bad('OVERLAP', `Trùng giờ với ca ${where(clash)}`);
  if (near) bad('REST', gap ? `Chỉ nghỉ ${num(gap / HOUR)} giờ so với ca ${where(near)}, cần ${num(r.restHours)} giờ` : `Liền ca đêm ${where(near)}, cần có khoảng nghỉ`);

  const once = (rows: DutyPost[]) => [...new Map(rows.map((d) => [`${d.day}:${d.shiftId}`, d])).values()], sum = (rows: DutyPost[]) => rows.reduce((a, d) => a + d.hours, 0), extra = others.some(same) ? 0 : 1;
  const day = once(others.filter((d) => d.day === s.day)), week = once(others.filter((d) => monday(d.day) === monday(s.day)));
  if (r.perDay && day.length + extra > r.perDay) bad('PER_DAY', `Quá ${r.perDay} ca trong ngày`);
  if (r.hoursPerDay && sum(day) + extra * s.hours > r.hoursPerDay + 1e-9) bad('HOURS_DAY', `Quá ${num(r.hoursPerDay)} giờ khám trong ngày`);
  if (r.hoursPerWeek && sum(week) + extra * s.hours > r.hoursPerWeek + 1e-9) bad('HOURS_WEEK', `Quá ${num(r.hoursPerWeek)} giờ khám trong tuần`);
  if (r.perWeek && week.length + extra > r.perWeek) bad('PER_WEEK', `Quá ${r.perWeek} ca trong tuần`);
  if (s.night && r.nightPerWeek && week.filter((d) => d.night).length + extra > r.nightPerWeek) bad('NIGHT_WEEK', `Quá ${r.nightPerWeek} ca đêm trong tuần`);
  return out;
}
/** Ca khám, phần cần để chia dòng trong bảng lịch tuần. */
export interface SessionShift { id: number; code: string; name: string; span: ShiftSpan; night: boolean; active: boolean; startTime: string; sortOrder: number }
/** Một dòng của phòng. `whole`: dòng này nhận cả ca cả ngày. */
export interface SessionRow { shift: SessionShift; whole: boolean }
/**
 * Bảng lịch tuần có cột Buổi: mỗi buổi một dòng, mọi phòng chia dòng như nhau. Ca cả ngày nằm trong các dòng buổi;
 * tuần nào chỉ mở cả ngày thì mỗi phòng một dòng. Ca riêng (ca đêm, ca đã ngừng dùng) thêm dòng ở đúng phòng có mở.
 */
export function sessionRows(shifts: SessionShift[], posts: { roomId: number; shiftId: number }[]): (roomId: number) => SessionRow[] {
  const order = [...shifts].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.sortOrder - b.sortOrder || a.id - b.id), used = new Set(posts.map((p) => p.shiftId)), byRoom = new Map<number, Set<number>>();
  for (const p of posts) { const s = byRoom.get(p.roomId); if (s) s.add(p.shiftId); else byRoom.set(p.roomId, new Set([p.shiftId])); }
  const half = (s: SessionShift) => s.span === 'HALF' && !s.night && s.active, parts = order.some((s) => half(s) && used.has(s.id)) || !used.size ? order.filter(half) : [], split = parts.length > 0, base = split ? parts : order.filter((s) => s.span === 'WHOLE' && used.has(s.id));
  return (roomId) => {
    const own = byRoom.get(roomId), more = own ? order.filter((s) => own.has(s.id) && !base.includes(s) && !(split && s.span === 'WHOLE')) : [];
    return [...base.map((shift) => ({ shift, whole: split })), ...more.map((shift) => ({ shift, whole: false }))];
  };
}
export const blocked = (list: DutyProblem[]) => list.filter((p) => p.block);

export type WeekState = 'DRAFT' | 'OPEN' | 'LOCKED';
/** Lịch đã công bố tự chốt khi tới mốc. */
export const isLocked = (w: { state: WeekState; lockAt: string | Date }, now = Date.now()) => w.state === 'LOCKED' || (w.state === 'OPEN' && new Date(w.lockAt).getTime() <= now);
/** 17 giờ Chủ nhật ngay trước tuần khám. */
export const defaultLockAt = (startDay: string) => new Date(dayMs(addDays(monday(startDay), -1)) + 17 * HOUR).toISOString();
