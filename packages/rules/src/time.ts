/** Ngày giờ của bệnh viện: luôn là giờ Việt Nam (UTC+7), ngày viết dạng 2026-12-31. Hàm thuần. */
const VN = 7 * 3_600_000, DAY = 86_400_000;
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const today = (now = Date.now()) => iso(now + VN);
export const addDays = (day: string, n: number) => iso(utc(day) + n * DAY);
/** 1 là Thứ Hai, 7 là Chủ nhật. */
export const weekday = (day: string) => new Date(utc(day)).getUTCDay() || 7;
export const monday = (day: string) => addDays(day, 1 - weekday(day));
export const daysBetween = (from: string, to: string): string[] => Array.from({ length: Math.max(0, Math.min(400, Math.round((utc(to) - utc(from)) / DAY) + 1)) }, (_, i) => addDays(from, i));
/** Nửa đêm đầu ngày, tính bằng mili giây. */
export const dayMs = (day: string) => utc(day) - VN;
export const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const dm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
export const dmyy = (day: string) => `${dm(day)}/${day.slice(0, 4)}`;
export const WEEKDAYS = ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
export function weekNo(day: string): { year: number; week: number } {
  const thursday = addDays(monday(day), 3), year = Number(thursday.slice(0, 4));
  return { year, week: Math.floor((utc(thursday) - utc(`${year}-01-01`)) / (7 * DAY)) + 1 };
}
/** Khoảng giờ thật của một ca; giờ kết thúc không lớn hơn giờ bắt đầu nghĩa là sang ngày hôm sau. */
export function shiftSpan(day: string, start: string, end: string) {
  const a = dayMs(day) + minutes(start) * 60_000; let b = dayMs(day) + minutes(end) * 60_000;
  if (b <= a) b += DAY;
  return { start: a, end: b, hours: (b - a) / 3_600_000 };
}
/** Có từ 2 giờ trở lên trong khoảng 22 giờ đến 6 giờ sáng. */
export function isNight(start: string, end: string): boolean {
  const a = minutes(start); let b = minutes(end); if (b <= a) b += 1440;
  const over = (x: number, y: number) => Math.max(0, Math.min(b, y) - Math.max(a, x));
  return over(1320, 1800) + over(0, 360) >= 120;
}
