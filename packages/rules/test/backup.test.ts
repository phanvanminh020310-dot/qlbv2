import { expect, it } from 'vitest';
import { keepBackups, lastSlot, type Kept } from '../src/backup.ts';

const DAY = 86_400_000, END = Date.UTC(2026, 11, 24, 16, 30); // 23:30 giờ Việt Nam
const night = (ago: number): Kept => ({ name: new Date(END - ago * DAY).toISOString().slice(0, 10), kind: 'tu-dong', at: END - ago * DAY });
const p = { last: 3, daily: 7, weekly: 4, monthly: 6 };

it('một năm sao lưu hằng đêm: giữ đủ mốc ngày, tuần, tháng', () => {
  const kept = keepBackups(Array.from({ length: 365 }, (_, i) => night(i)), p);
  for (let i = 0; i < 7; i++) expect(kept).toContain(night(i).name);
  for (const d of ['2026-12-20', '2026-12-13', '2026-12-06', '2026-11-30', '2026-10-31', '2026-09-30', '2026-08-31', '2026-07-31']) expect(kept).toContain(d);
  expect(kept.size).toBeLessThanOrEqual(20);
});
it('bản tải lên và bản trước phục hồi không đẩy mất bản tự động', () => {
  const aux = [1, 2, 3, 4, 5].map((n): Kept => ({ name: `phu${n}`, kind: n % 2 ? 'truoc-phuc-hoi' : 'tai-len', at: END + n * 3_600_000 }));
  const kept = keepBackups([...aux, ...[0, 1, 2, 3].map(night)], { last: 3, daily: 0, weekly: 0, monthly: 0 });
  expect([...kept].sort()).toEqual([night(2).name, night(1).name, night(0).name, 'phu3', 'phu4', 'phu5']);
});
it('luôn giữ ít nhất một bản dù cấu hình bằng 0', () => expect(keepBackups([night(0), night(1)], { last: 0, daily: 0, weekly: 0, monthly: 0 }).size).toBe(1));
it('mốc giờ tính theo giờ Việt Nam', () => {
  expect(lastSlot(END, '23:30')).toBe(END); expect(lastSlot(END - 1, '23:30')).toBe(END - DAY);
  expect(lastSlot(Date.UTC(2026, 11, 24, 18), '00:30')).toBe(Date.UTC(2026, 11, 24, 17, 30));
});
