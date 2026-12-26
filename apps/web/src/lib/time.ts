import { queryOptions } from '@tanstack/react-query';
import { CalendarItem, MyMonth, TimeLogItem, TimeSetup, TimeSheet, TimeUnit, type TimeCodeItem, type TimeColumnItem, type TimeRow } from '@qlbs/contracts';
import { WEEKDAYS, dm, headCells, weekday } from '@qlbs/rules';
import { api } from './api.ts';

export const monthTitle = (m: string) => `Tháng ${Number(m.slice(5))}/${m.slice(0, 4)}`;
export const dayName = (d: string) => `${WEEKDAYS[weekday(d)]} ${dm(d)}`;
export const D2 = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
export const num = (v: number | string | undefined) => (v === undefined || v === 0 || v === '' ? '' : typeof v === 'number' ? v.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) : v);
/** Nền nhạt lấy từ màu đã khai cho ký hiệu, dùng được cả nền sáng và nền tối. */
export const codeTint = (c: TimeCodeItem | undefined, part = 24) => (c?.color ? { background: `color-mix(in oklab, ${c.color} ${part}%, transparent)` } : undefined);

export const timeUnitsQuery = (month: string) => queryOptions({ queryKey: ['time', 'units', month], queryFn: () => api(TimeUnit.array(), `/time/units?month=${month}`), placeholderData: (o: TimeUnit[] | undefined) => o });
export const sheetKey = (unitId: number, month: string) => ['time', 'sheet', unitId, month];
export const sheetQuery = (unitId: number, month: string) => queryOptions({ queryKey: sheetKey(unitId, month), queryFn: () => api(TimeSheet, `/time/sheet?unitId=${unitId}&month=${month}`), enabled: unitId > 0 });
export const myMonthQuery = (month: string) => queryOptions({ queryKey: ['time', 'me', month], queryFn: () => api(MyMonth, `/time/me?month=${month}`), placeholderData: (o: MyMonth | undefined) => o });
export const timeSetupQuery = queryOptions({ queryKey: ['time', 'setup'], queryFn: () => api(TimeSetup, '/time/setup') });
export const calendarQuery = (year: number) => queryOptions({ queryKey: ['time', 'calendar', year], queryFn: () => api(CalendarItem.array(), `/time/calendar?year=${year}`) });
export const timeLogQuery = (unitId: number, month: string) => queryOptions({ queryKey: ['time', 'log', unitId, month], queryFn: () => api(TimeLogItem.array(), `/time/log?unitId=${unitId}&month=${month}`), staleTime: 0 });

/** Phần tổng hợp: số lần chấm từng ký hiệu có dùng, rồi đến các cột tự khai. */
export function summary(x: { codes: TimeCodeItem[]; columns: TimeColumnItem[]; rows: TimeRow[]; countTitle?: string }) {
  const base = { formula: '', color: '', active: true, updatedAt: '' }, title = x.countTitle ?? 'Số lần chấm', used = !title ? [] : x.codes.filter((c) => c.active && x.rows.some((r) => r.values[c.code]));
  return headCells<TimeColumnItem>([...(used.length ? [{ ...base, id: -1, kind: 'GROUP' as const, parentId: null, key: '', name: title, sortOrder: -2 }] : []), ...used.map((c, i) => ({ ...base, id: -10 - i, kind: 'FORMULA' as const, parentId: -1, key: c.code, name: c.code, sortOrder: i })), ...x.columns]);
}
export const needsLook = (r: TimeRow) => r.warnings.length > 0 || Object.keys(r.problems).length > 0;
/** Ngày đã khai vắng mặt mà bảng còn trống, và ký hiệu nên điền. */
export function awayFill(x: TimeSheet) {
  const by = new Map(x.codes.filter((c) => c.active && c.away).map((c) => [`${c.away}|${c.value < 1}`, c.code])), out: { personId: number; day: string; code: string }[] = [], open = new Map(x.days.map((d) => [d.day, d]));
  for (const r of x.rows) for (const [day, a] of Object.entries(r.away)) { const d = open.get(day), code = by.get(`${a.kind}|${a.half}`); if (d && !d.locked && d.type === 'WORK' && code && !r.marks[day] && (!r.member || r.member.includes(day))) out.push({ personId: r.id, day, code }); }
  return out;
}
