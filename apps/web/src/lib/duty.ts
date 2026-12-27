import { queryOptions, keepPreviousData } from '@tanstack/react-query';
import { StudyBoard, ChangePage, ClosedDay, DutyBoard, DutyLogItem, LiveRoom, MyDuty, NoticeList, RoomItem, ShiftItem, StandIn, type SlotRef, type DutyPerson } from '@qlbs/contracts';
import { WEEKDAYS, addDays, checkDuty, dm, dmyy, monday, sessionRows, shiftSpan, today, weekNo, weekday, type DutyPost, type DutyProblem } from '@qlbs/rules';
import { api } from './api.ts';

/** Lịch là việc nhiều người cùng làm: tự lấy lại đều đặn để không xếp trên bản cũ. */
export const boardQuery = (day: string) => queryOptions({ queryKey: ['duty', 'board', monday(day)], queryFn: () => api(DutyBoard, `/duty/board?day=${day}`), staleTime: 5_000, refetchInterval: 20_000, placeholderData: keepPreviousData });
export const liveQuery = queryOptions({ queryKey: ['duty', 'live'], queryFn: () => api(LiveRoom.array(), '/duty/live'), staleTime: 5_000, refetchInterval: 30_000 });
export const myDutyQuery = queryOptions({ queryKey: ['duty', 'mine'], queryFn: () => api(MyDuty.array(), '/duty/mine') });
export const standInsQuery = (postId: number, outId: number) => queryOptions({ queryKey: ['duty', 'stand-ins', postId, outId], queryFn: () => api(StandIn.array(), `/duty/posts/${postId}/stand-ins?out=${outId}`), staleTime: 5_000 });
export const changesQuery = (show: 'open' | 'done', page: number) => queryOptions({ queryKey: ['duty', 'changes', show, page], queryFn: () => api(ChangePage, `/duty/changes?show=${show}&page=${page}`), staleTime: 5_000, refetchInterval: 30_000, placeholderData: keepPreviousData });
export const logQuery = (week: number) => queryOptions({ queryKey: ['duty', 'log', week], queryFn: () => api(DutyLogItem.array(), `/duty/weeks/${week}/log`), staleTime: 0 });
export const roomsQuery = queryOptions({ queryKey: ['duty', 'rooms'], queryFn: () => api(RoomItem.array(), '/duty/rooms') });
export const shiftsQuery = queryOptions({ queryKey: ['duty', 'shifts'], queryFn: () => api(ShiftItem.array(), '/duty/shifts') });
export const closedQuery = queryOptions({ queryKey: ['duty', 'closed'], queryFn: () => api(ClosedDay.array(), '/duty/closed-days') });
export const studyQuery = (from: string, to: string, unitId?: number) => queryOptions({ queryKey: ['study', from, to, unitId ?? 0], queryFn: () => api(StudyBoard, `/study?from=${from}&to=${to}${unitId ? `&unitId=${unitId}` : ''}`), staleTime: 5_000, placeholderData: keepPreviousData });
export const noticesQuery = queryOptions({ queryKey: ['notices'], queryFn: () => api(NoticeList, '/notices'), staleTime: 10_000, refetchInterval: 45_000 });

export const weekTitle = (start: string) => `Tuần ${weekNo(start).week}, ${dm(start)} đến ${dmyy(addDays(start, 6))}`;
export const dayName = (day: string) => `${WEEKDAYS[weekday(day)]} ${dm(day)}`;
export const slotName = (s: SlotRef) => `${s.room}, ca ${s.shift.toLowerCase().replace(/^ca /, '')}, ${dayName(s.day)}`;
export const PART = { DAY: 'Cả ngày', MORNING: 'Sáng', AFTERNOON: 'Chiều', EVENING: 'Tối' };

/** Tra cứu nhanh trên dữ liệu một tuần. Kiểm tra xếp người dùng đúng bộ quy tắc của máy chủ nên báo ngay khi chọn. */
export function indexBoard(b: DutyBoard) {
  const room = new Map(b.rooms.map((x) => [x.id, x])), shift = new Map(b.shifts.map((x) => [x.id, x])), person = new Map(b.people.map((x) => [x.id, x]));
  const full = (x: { id: number; day: string; roomId: number; shiftId: number; need: number }): DutyPost => { const r = room.get(x.roomId)!, s = shift.get(x.shiftId)!; return { ...x, roomCode: r.code, roomUnitId: r.unitId, shiftCode: s.code, night: s.night, ...shiftSpan(x.day, s.startTime, s.endTime) }; };
  const posts = new Map(b.posts.map((x) => [x.id, { ...x, ...full(x) }])), cells = new Map<string, typeof b.posts>(), byPerson = new Map<number, DutyPost[]>();
  const add = (id: number, p: DutyPost) => { const l = byPerson.get(id); if (l) l.push(p); else byPerson.set(id, [p]); };
  for (const p of [...b.posts].sort((x, y) => posts.get(x.id)!.start - posts.get(y.id)!.start || x.shiftId - y.shiftId)) { const k = `${p.roomId}|${p.day}`, l = cells.get(k); if (l) l.push(p); else cells.set(k, [p]); for (const w of p.who) add(w.id, posts.get(p.id)!); }
  b.near.forEach((n, i) => { if (room.has(n.roomId) && shift.has(n.shiftId)) add(n.personId, full({ id: -1 - i, day: n.day, roomId: n.roomId, shiftId: n.shiftId, need: 1 })); });
  const check = (postId: number, u: DutyPerson, without: number[] = []): DutyProblem[] => {
    const post = posts.get(postId)!, others = (byPerson.get(u.id) ?? []).filter((p) => !without.includes(p.id));
    return checkDuty({ post, person: u, limits: b.limits, aways: u.aways, others, already: others.some((p) => p.id === postId), now: Math.min(Date.now(), post.start - 1) });
  };
  return { room, shift, person, posts, cells, byPerson, check, rows: sessionRows(b.shifts, b.posts) };
}
export type BoardIndex = ReturnType<typeof indexBoard>;
/**
 * Vì sao ô này không sửa thẳng được và phải làm gì tiếp. `ask` là đúng điều kiện hiện nút Đổi, nên câu chữ không bao giờ bảo bấm
 * một nút không có trên màn hình. `keeper`: người xếp lịch của khoa; còn lại là bác sĩ xem ca của mình.
 */
export function fixedHint(posts: { start: number; startTime: string; day: string; who: number[] }[], locked: boolean, ask: (start: number, personId: number) => boolean, keeper: boolean, now = Date.now()): string | null {
  const next = posts.filter((p) => p.start > now), first = posts[0];
  if (!first) return null;
  if (!next.length) return first.day === today(now) ? `Ca đã bắt đầu lúc ${first.startTime} nên không đổi được nữa. Cần thay người gấp thì báo người điều hành lịch.` : 'Ca đã qua nên không đổi được nữa.';
  if (!locked) return null;
  if (next.some((p) => p.who.some((id) => ask(p.start, id)))) return keeper ? 'Lịch đã chốt. Bấm nút Đổi cạnh tên bác sĩ để chọn người thay, người điều hành lịch sẽ duyệt.' : 'Không khám được ca này thì bấm Nhờ đổi, người xếp lịch của khoa sẽ chọn người thay.';
  return next.some((p) => p.who.length) ? 'Lịch đã chốt. Bạn chỉ đổi được bác sĩ khoa mình.' : 'Lịch đã chốt nên không xếp thêm được. Cần người khám thì báo người điều hành lịch.';
}
export { today };
