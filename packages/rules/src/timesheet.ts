/**
 * Cách tính bảng chấm công. Hàm thuần, máy chủ và giao diện dùng chung.
 * Quy tắc giữ nguyên của phần mềm cũ; `tools/doi-chieu` chạy hai bản trên cùng dữ liệu để so.
 */
import { addDays, dmyy, weekday } from './time.ts';

/** DUTY trực · EXTRA tăng cường · REST nghỉ bù trực */
export type TimeRole = 'NONE' | 'DUTY' | 'EXTRA' | 'REST';
export interface TimeCode { code: string; value: number; role: TimeRole; cutsWorkday: boolean }
/** Một ký hiệu của một người trong một ngày. `here` là chấm tại đơn vị đang xem. */
export interface Mark { day: string; code: string; here: boolean }
/** Hạn dùng ca trực để nghỉ bù. */
export type RestExpiry = 'MONTH_BRIDGE' | 'NEXT_MONTH' | 'NONE';
export type LockPolicy = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type DayClass = 'WORK' | 'WEEKEND' | 'HOLIDAY';
export interface WorkCalendar { holidays: ReadonlySet<string>; workdays: ReadonlySet<string> }

/** Ngày lễ luôn đứng trên cuối tuần và ngày làm bù. */
export const dayClass = (day: string, c: WorkCalendar): DayClass => c.holidays.has(day) ? 'HOLIDAY' : c.workdays.has(day) || weekday(day) < 6 ? 'WORK' : 'WEEKEND';
export const monthOf = (day: string) => day.slice(0, 7);
export const addMonths = (month: string, n: number) => { const x = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + n; return `${Math.floor(x / 12)}-${String((x % 12) + 1).padStart(2, '0')}`; };
export const monthDays = (month: string) => { const out: string[] = []; for (let d = `${month}-01`; monthOf(d) === month; d = addDays(d, 1)) out.push(d); return out; };
const gap = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
export const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function dayLocked(day: string, now: string, p: LockPolicy): boolean {
  if (p === 'NONE' || day >= now) return false;
  if (p === 'DAILY') return true;
  if (p === 'WEEKLY') return addDays(day, 1 - weekday(day)) < addDays(now, 1 - weekday(now));
  return p === 'MONTHLY' ? monthOf(day) < monthOf(now) : day.slice(0, 4) < now.slice(0, 4);
}
/** Ô tự nhập là số của cả tháng nên chỉ khoá khi tháng (hoặc năm) đã qua. */
export const monthLocked = (month: string, now: string, p: LockPolicy) => p === 'NONE' ? false : p === 'YEARLY' ? month.slice(0, 4) < now.slice(0, 4) : month < monthOf(now);

export interface RestDay {
  day: string; amount: number; /** Phần đã trừ được vào một ca trực. */ paired: number; dutyDay: string | null; excess: number;
  problem: null | 'OFF_DAY' | 'NO_DUTY' | 'TOO_MUCH'; /** Số ca trực trong hạn, và số còn chưa bù. */ credit: number; left: number;
}
export interface RestLedger { days: RestDay[]; /** Ngày trực chưa được nghỉ bù. */ open: Set<string>; limit: number }
/**
 * Sổ nghỉ bù: mỗi ngày nghỉ bù (cả ngày hay nửa ngày) dùng trọn một ca trực gần nhất trước đó còn chưa bù và còn hạn.
 * Chỉ ngày có duy nhất ký hiệu trực mới sinh ca để bù. Ca trực cuối tháng được bù vào lần nhập đầu tiên của tháng sau;
 * nếu lần đầu ấy lại là ca trực thì ca tháng cũ hết hạn.
 */
export function restLedger(codes: TimeCode[], marks: Mark[], cal: WorkCalendar, expiry: RestExpiry): RestLedger {
  const by = new Map(codes.map((c) => [c.code, c])), isWork = (d: string) => dayClass(d, cal) === 'WORK', limit = Math.max(1, ...codes.filter((c) => c.role === 'REST').map((c) => c.value));
  const perDay = new Map<string, Set<string>>(), rest = new Map<string, number>();
  for (const m of marks) { const s = perDay.get(m.day); if (s) s.add(m.code); else perDay.set(m.day, new Set([m.code])); const c = by.get(m.code); if (c?.role === 'REST') rest.set(m.day, round((rest.get(m.day) ?? 0) + c.value)); }
  const duty = [...perDay].filter(([, s]) => { const c = s.size === 1 ? by.get([...s][0]!) : undefined; return c?.role === 'DUTY' && c.value > 0; }).map(([d]) => d).sort(), restDays = [...rest].filter(([, n]) => n > 0).sort(([a], [b]) => (a < b ? -1 : 1));
  const last = new Map(duty.map((d) => [monthOf(d), d])), first = new Map<string, string>(), open = new Set(duty);
  for (const d of [...duty, ...restDays.map(([d]) => d).filter(isWork)].sort()) if (!first.has(monthOf(d))) first.set(monthOf(d), d);
  const nextWork = (d: string) => { let x = addDays(d, 1); for (let i = 1; i < 31 && !isWork(x); i++) x = addDays(x, 1); return x; };
  const valid = (d: string, r: string) => {
    const g = gap(d, r); if (expiry === 'NONE') return true; if (expiry === 'NEXT_MONTH') return g <= 1; if (g === 0) return true;
    const f = first.get(monthOf(r)); return g === 1 && (last.get(monthOf(d)) === d || gap(d, nextWork(d)) > 0) && (!f || r <= f);
  };
  const days = restDays.map(([day, amount]): RestDay => {
    const near = duty.filter((d) => d < day && valid(d, day)).reverse(), left = near.filter((d) => open.has(d)), off = !isWork(day);
    // Lần nhập đầu tháng ưu tiên ca cuối tháng trước, vì ca đó hết hạn ngay sau lần này.
    const carried = expiry === 'MONTH_BRIDGE' && first.get(monthOf(day)) === day ? left.find((d) => monthOf(d) < monthOf(day)) : undefined, dutyDay = off ? null : carried ?? left[0] ?? null;
    if (dutyDay) open.delete(dutyDay);
    const paired = dutyDay ? Math.min(amount, limit) : 0, excess = round(amount - paired);
    return { day, amount, paired, dutyDay, excess, problem: excess <= 0 ? null : off ? 'OFF_DAY' : paired > 0 ? 'TOO_MUCH' : 'NO_DUTY', credit: near.length, left: left.length };
  });
  return { days, open, limit };
}
/** Những ngày còn nhập được nghỉ bù và ca trực sẽ bị trừ. */
export function restCredits(codes: TimeCode[], marks: Mark[], cal: WorkCalendar, expiry: RestExpiry, days: string[]): Record<string, string> {
  const role = new Map(codes.map((c) => [c.code, c.role])), firstDuty = marks.reduce((a, m) => (role.get(m.code) === 'DUTY' && m.day < a ? m.day : a), '9999'), out: Record<string, string> = {};
  const probe: TimeCode = { code: '\u0000', value: 1, role: 'REST', cutsWorkday: false }, all = [...codes, probe], used = (l: RestLedger) => l.days.filter((d) => d.dutyDay).length, whole = used(restLedger(codes, marks, cal, expiry));
  for (const day of days) {
    if (day <= firstDuty || dayClass(day, cal) !== 'WORK') continue;
    const others = marks.filter((m) => m.day !== day || role.get(m.code) !== 'REST'), base = others.length === marks.length ? whole : used(restLedger(codes, others, cal, expiry)), next = restLedger(all, [...others, { day, code: probe.code, here: true }], cal, expiry);
    if (used(next) > base) out[day] = next.days.find((d) => d.day === day)?.dutyDay ?? '';
  }
  return out;
}
export const EXPIRY_TEXT: Record<RestExpiry, string> = { NONE: 'ca trực được bù không giới hạn thời gian', NEXT_MONTH: 'ca trực được bù đến hết tháng sau', MONTH_BRIDGE: 'ca trực chỉ được bù trong tháng, riêng ca cuối tháng được bù vào lần nhập đầu tiên của tháng sau' };

/** Số liệu có sẵn để đặt công thức cho cột. */
export const METRICS = [
  { key: 'SYS_NGAY_CONG', label: 'Ngày công', about: 'Ngày làm việc thuộc đơn vị này, trừ các ký hiệu có đánh dấu trừ ngày công' },
  { key: 'SYS_TRUC_NGAY_THUONG', label: 'Trực ngày thường', about: 'Ký hiệu trực vào ngày làm việc' }, { key: 'SYS_TRUC_NGAY_NGHI', label: 'Trực ngày nghỉ', about: 'Ký hiệu trực vào Thứ Bảy, Chủ nhật' }, { key: 'SYS_TRUC_NGAY_LE', label: 'Trực ngày lễ', about: 'Ký hiệu trực vào ngày lễ, kể cả lễ trùng cuối tuần' },
  { key: 'SYS_NGHI_BU_TRUC_NGAY_THUONG', label: 'Nghỉ bù trực ngày thường', about: 'Nghỉ bù trong tháng đã trừ vào ca trực ngày thường' }, { key: 'SYS_NGHI_BU_TRUC_NGAY_NGHI', label: 'Nghỉ bù trực ngày nghỉ', about: 'Nghỉ bù trong tháng đã trừ vào ca trực cuối tuần' }, { key: 'SYS_NGHI_BU_TRUC_NGAY_LE', label: 'Nghỉ bù trực ngày lễ', about: 'Nghỉ bù trong tháng đã trừ vào ca trực ngày lễ' },
  { key: 'SYS_LAM_THEM_NGAY_THUONG', label: 'Làm thêm ngày thường', about: '(Số ca trực trừ số nghỉ bù) chia 2, tính cho ngày thường' }, { key: 'SYS_LAM_THEM_NGAY_NGHI', label: 'Làm thêm ngày nghỉ', about: '(Số ca trực trừ số nghỉ bù) chia 2, tính cho cuối tuần' }, { key: 'SYS_LAM_THEM_NGAY_LE', label: 'Làm thêm ngày lễ', about: '(Số ca trực trừ số nghỉ bù) chia 2, tính cho ngày lễ' },
  { key: 'SYS_TANG_CUONG_NGAY_THUONG', label: 'Tăng cường ngày thường', about: 'Ký hiệu tăng cường vào ngày làm việc' }, { key: 'SYS_TANG_CUONG_NGAY_NGHI', label: 'Tăng cường ngày nghỉ', about: 'Ký hiệu tăng cường vào cuối tuần' }, { key: 'SYS_TANG_CUONG_NGAY_LE', label: 'Tăng cường ngày lễ', about: 'Ký hiệu tăng cường vào ngày lễ' },
  { key: 'SYS_TRUC_CHUA_NGHI_BU', label: 'Trực chưa nghỉ bù', about: 'Ca trực trong tháng đến nay chưa được nghỉ bù' }, { key: 'SYS_NGHI_BU_CHUA_GAN', label: 'Nghỉ bù sai quy tắc', about: 'Nghỉ bù vượt số ca trực còn hạn, hoặc rơi vào ngày nghỉ' },
  { key: 'SYS_TRUC_TICH_LUY', label: 'Tổng trực từ trước đến nay', about: 'Mọi tháng, mọi đơn vị' }, { key: 'SYS_NGHI_BU_TICH_LUY', label: 'Tổng nghỉ bù từ trước đến nay', about: 'Mọi tháng, mọi đơn vị' },
] as const;
export const METRIC_KEYS: ReadonlySet<string> = new Set(METRICS.map((m) => m.key));
/** Hai số này cần đọc toàn bộ lịch sử chấm công. */
export const LIFETIME_METRICS = ['SYS_TRUC_TICH_LUY', 'SYS_NGHI_BU_TICH_LUY'];
const SUFFIX: Record<DayClass, string> = { WORK: 'NGAY_THUONG', WEEKEND: 'NGAY_NGHI', HOLIDAY: 'NGAY_LE' }, num = (n: number) => String(round(n)).replace('.', ',');

export interface MetricInput { days: string[]; /** Ngày thuộc đơn vị này; null là cả tháng. */ member: ReadonlySet<string> | null; codes: TimeCode[]; marks: Mark[]; cal: WorkCalendar; expiry: RestExpiry }
export function timeMetrics(x: MetricInput): { values: Record<string, number>; warnings: string[]; ledger: RestLedger } {
  const v: Record<string, number> = Object.fromEntries(METRICS.map((m) => [m.key, 0])), warnings: string[] = [], by = new Map(x.codes.map((c) => [c.code, c])), shown = new Set(x.days), add = (k: string, n: number) => { v[k] = v[k]! + n; };
  const perDay = new Map<string, Set<string>>(), extra: Record<DayClass, number> = { WORK: 0, WEEKEND: 0, HOLIDAY: 0 }, ledger = restLedger(x.codes, x.marks, x.cal, x.expiry), inMonth = (d: string) => !x.member || x.member.has(d);
  for (const m of x.marks) { const s = perDay.get(m.day); if (s) s.add(m.code); else perDay.set(m.day, new Set([m.code])); }
  for (const d of x.days) if (dayClass(d, x.cal) === 'WORK' && inMonth(d)) add('SYS_NGAY_CONG', 1);
  const restHere = new Set<string>();
  for (const m of x.marks) {
    const c = by.get(m.code); if (!c) continue;
    if (c.role === 'DUTY') add('SYS_TRUC_TICH_LUY', c.value); if (c.role === 'REST') add('SYS_NGHI_BU_TICH_LUY', c.value);
    if (!m.here || !shown.has(m.day)) continue;
    const k = dayClass(m.day, x.cal);
    if (c.cutsWorkday && k === 'WORK' && inMonth(m.day)) add('SYS_NGAY_CONG', -c.value);
    if (c.role === 'REST') restHere.add(m.day); if (c.role === 'EXTRA') add(`SYS_TANG_CUONG_${SUFFIX[k]}`, c.value);
    if (c.role === 'DUTY') { add(`SYS_TRUC_${SUFFIX[k]}`, c.value); if (perDay.get(m.day)!.size === 1) extra[k] += 1; if (ledger.open.has(m.day)) add('SYS_TRUC_CHUA_NGHI_BU', 1); }
  }
  for (const r of ledger.days) {
    if (!restHere.has(r.day)) continue;
    // Nghỉ bù cho ca trực tháng trước vẫn trừ vào làm thêm của tháng này.
    if (r.dutyDay) { const k = dayClass(r.dutyDay, x.cal); add(`SYS_NGHI_BU_TRUC_${SUFFIX[k]}`, r.paired); extra[k] -= r.paired; }
    if (r.excess > 0) { add('SYS_NGHI_BU_CHUA_GAN', r.excess); warnings.push(`${dmyy(r.day)}: ${restProblem(r, ledger.limit, x.cal, x.expiry)}`); }
  }
  for (const k of ['WORK', 'WEEKEND', 'HOLIDAY'] as const) v[`SYS_LAM_THEM_${SUFFIX[k]}`] = Math.max(0, extra[k] / 2);
  v.SYS_NGAY_CONG = Math.max(0, v.SYS_NGAY_CONG!);
  for (const k of Object.keys(v)) v[k] = round(v[k]!);
  return { values: v, warnings, ledger };
}
export const restProblem = (r: RestDay, limit: number, cal: WorkCalendar, expiry: RestExpiry) =>
  r.problem === 'OFF_DAY' ? `là ${cal.holidays.has(r.day) ? 'ngày lễ' : weekday(r.day) === 7 ? 'Chủ nhật' : 'Thứ Bảy'}, nghỉ bù chỉ nhập vào ngày làm việc`
    : r.problem === 'TOO_MUCH' ? `nghỉ bù ${num(r.amount)} trong một ngày, nhiều nhất là ${num(limit)}`
      : r.credit > 0 ? `đã nghỉ bù hết ${r.credit} ca trực còn hạn (${EXPIRY_TEXT[expiry]})` : `trước đó không có ca trực nào còn được nghỉ bù (${EXPIRY_TEXT[expiry]})`;

/** Đơn vị của một người vào một ngày. Trước mốc đầu tiên là chưa vào làm; chưa có mốc nào thì lấy đơn vị hiện tại. */
/** Một lần nghỉ việc: `lastDay` là ngày làm việc cuối, `backDay` là ngày đi làm lại nếu có. */
export interface Leave { lastDay: string; backDay: string | null }
/** Ngày đó người này còn làm việc không. Mọi bảng chấm theo ngày đều hỏi qua đây cùng với `unitOn`. */
export const worksOn = (leaves: readonly Leave[] | undefined, day: string) => !leaves?.some((l) => day > l.lastDay && (!l.backDay || day < l.backDay));
export function unitOn(history: { fromDay: string; unitId: number }[], current: number | null, day: string): number | null {
  if (!history.length) return current;
  let id: number | null = null; for (const h of history) { if (h.fromDay > day) break; id = h.unitId; }
  return id;
}
