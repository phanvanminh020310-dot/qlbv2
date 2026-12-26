/** Ngày lễ trong năm. Phần âm lịch theo thuật toán lịch Việt Nam (múi giờ +7), dùng được từ 1900 đến 2100. */
import { addDays, dmyy, weekday } from './time.ts';
const TZ_VIETNAM = 7, floor = Math.floor, two = (n: number) => String(n).padStart(2, '0');

/** Julian day number for a Gregorian date. */
function jdFromDate(day: number, month: number, year: number) {
  const a = floor((14 - month) / 12); const y = year + 4800 - a; const m = month + 12 * a - 3;
  return day + floor((153 * m + 2) / 5) + 365 * y + floor(y / 4) - floor(y / 100) + floor(y / 400) - 32045;
}

/** Gregorian date from a Julian day number. */
function dateFromJd(jd: number) {
  const a = jd + 32044; const b = floor((4 * a + 3) / 146097); const c = a - floor(146097 * b / 4);
  const d = floor((4 * c + 3) / 1461); const e = c - floor(1461 * d / 4); const m = floor((5 * e + 2) / 153);
  return { day: e - floor((153 * m + 2) / 5) + 1, month: m + 3 - 12 * floor(m / 10), year: 100 * b + d - 4800 + floor(m / 10) };
}

/** Astronomical new moon calculation used by the published Vietnamese lunar-calendar algorithm. */
function newMoon(k: number) {
  const time = k / 1236.85; const time2 = time * time; const time3 = time2 * time;
  const dr = Math.PI / 180;
  let jd = 2415020.75933 + 29.53058868 * k + 0.0001178 * time2 - 0.000000155 * time3;
  jd += 0.00033 * Math.sin((166.56 + 132.87 * time - 0.009173 * time2) * dr);
  const m = 359.2242 + 29.10535608 * k - 0.0000333 * time2 - 0.00000347 * time3;
  const mpr = 306.0253 + 385.81691806 * k + 0.0107306 * time2 + 0.00001236 * time3;
  const f = 21.2964 + 390.67050646 * k - 0.0016528 * time2 - 0.00000239 * time3;
  let correction = (0.1734 - 0.000393 * time) * Math.sin(m * dr) + 0.0021 * Math.sin(2 * m * dr);
  correction -= 0.4068 * Math.sin(mpr * dr) + 0.0161 * Math.sin(2 * mpr * dr) - 0.0004 * Math.sin(3 * mpr * dr);
  correction += 0.0104 * Math.sin(2 * f * dr) - 0.0051 * Math.sin((m + mpr) * dr) - 0.0074 * Math.sin((m - mpr) * dr);
  correction += 0.0004 * Math.sin((2 * f + m) * dr) - 0.0004 * Math.sin((2 * f - m) * dr) - 0.0006 * Math.sin((2 * f + mpr) * dr);
  correction += 0.001 * Math.sin((2 * f - mpr) * dr) + 0.0005 * Math.sin((2 * mpr + m) * dr);
  if (time < -11) correction += 0.001 + 0.000839 * time + 0.0002261 * time2 - 0.00000845 * time * time3;
  else correction -= 0.000278 + 0.000265 * time + 0.000262 * time2;
  return jd + correction;
}

function newMoonDay(k: number) { return floor(newMoon(k) + 0.5 + TZ_VIETNAM / 24); }
function sunLongitude(jdn: number) {
  const time = (jdn - 2451545.5 - TZ_VIETNAM / 24) / 36525;
  const time2 = time * time; const dr = Math.PI / 180;
  const m = 357.52910 + 35999.05030 * time - 0.0001559 * time2 - 0.00000048 * time * time2;
  const l0 = 280.46645 + 36000.76983 * time + 0.0003032 * time2;
  let dl = (1.914600 - 0.004817 * time - 0.000014 * time2) * Math.sin(dr * m);
  dl += (0.019993 - 0.000101 * time) * Math.sin(2 * dr * m) + 0.000290 * Math.sin(3 * dr * m);
  let longitude = (l0 + dl) * dr; longitude -= Math.PI * 2 * floor(longitude / (Math.PI * 2));
  return floor(longitude / Math.PI * 6);
}
function lunarMonth11(year: number) {
  const offset = jdFromDate(31, 12, year) - 2415021;
  const k = floor(offset / 29.530588853); let month = newMoonDay(k);
  if (sunLongitude(month) >= 9) month = newMoonDay(k - 1);
  return month;
}
function leapMonthOffset(a11: number) {
  const k = floor(0.5 + (a11 - 2415021.076998695) / 29.530588853); let last = 0; let index = 1;
  let arc = sunLongitude(newMoonDay(k + index));
  do { last = arc; index += 1; arc = sunLongitude(newMoonDay(k + index)); } while (arc !== last && index < 14);
  return index - 1;
}

/** Đổi ngày âm lịch (tháng thường) sang dương lịch. */
export function lunarToSolar(day: number, month: number, year: number): string {
  const [a, b] = month < 11 ? [lunarMonth11(year - 1), lunarMonth11(year)] : [lunarMonth11(year), lunarMonth11(year + 1)], k = floor(0.5 + (a - 2415021.076998695) / 29.530588853);
  let off = month - 11; if (off < 0) off += 12;
  if (b - a > 365 && off >= leapMonthOffset(a)) off += 1;
  const r = dateFromJd(newMoonDay(k + off) + day - 1);
  return `${r.year}-${two(r.month)}-${two(r.day)}`;
}
export interface HolidayPlan { year: number; /** Ngày đầu đợt Tết so với mùng 1. */ tetFrom: number; tetDays: number; sept: 'BEFORE' | 'AFTER'; makeUp: boolean }
export interface PlannedDay { day: string; name: string; ruleKey: string }
/** Bản dự thảo để người phụ trách đối chiếu thông báo nghỉ chính thức rồi mới lưu. */
export function planHolidays(p: HolidayPlan): PlannedDay[] {
  const y = p.year, tet = lunarToSolar(1, 1, y), l: PlannedDay[] = [
    { day: `${y}-01-01`, name: 'Tết Dương lịch', ruleKey: 'NEW_YEAR' }, ...Array.from({ length: p.tetDays }, (_, i) => ({ day: addDays(tet, p.tetFrom + i), name: `Tết Nguyên đán, ngày ${i + 1}`, ruleKey: `TET_${i + 1}` })),
    { day: lunarToSolar(10, 3, y), name: 'Giỗ Tổ Hùng Vương', ruleKey: 'HUNG_KINGS' }, { day: `${y}-04-30`, name: 'Ngày Giải phóng miền Nam', ruleKey: 'REUNIFICATION' }, { day: `${y}-05-01`, name: 'Ngày Quốc tế Lao động', ruleKey: 'LABOUR_DAY' },
    { day: `${y}-09-02`, name: 'Quốc khánh', ruleKey: 'NATIONAL_DAY' }, { day: `${y}-09-0${p.sept === 'BEFORE' ? 1 : 3}`, name: 'Nghỉ Quốc khánh', ruleKey: 'NATIONAL_DAY_ADJACENT' }];
  const fixed = [...new Map(l.map((d) => [d.day, d])).values()].sort((a, b) => (a.day < b.day ? -1 : 1)), taken = new Set(fixed.map((d) => d.day)), more: PlannedDay[] = [];
  if (p.makeUp) for (const d of fixed) { if (weekday(d.day) < 6) continue; let x = addDays(d.day, 1); while (weekday(x) > 5 || taken.has(x)) x = addDays(x, 1); taken.add(x); more.push({ day: x, name: `Nghỉ bù ${d.name} (${dmyy(d.day)})`, ruleKey: `SUBSTITUTE_${d.ruleKey}` }); }
  return [...fixed, ...more].sort((a, b) => (a.day < b.day ? -1 : 1));
}
