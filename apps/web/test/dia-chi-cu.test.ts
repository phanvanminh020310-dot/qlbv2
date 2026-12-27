import { expect, it } from 'vitest';
import { newPath } from '../src/lib/old-paths.ts';
import { NAV } from '../src/lib/nav.ts';

it('địa chỉ cũ đã lưu mở đúng trang mới', () => {
  for (const [old, now] of [['/login', '/'], ['/dashboard/trang/3', '/'], ['/lich-truc', '/lich-kham'], ['/lich-truc/cua-toi', '/lich-kham'], ['/lich-truc/yeu-cau/', '/lich-kham/doi-lich'], ['/cham-cong-truc', '/cham-cong'], ['/tai-san/danh-sach', '/tai-san'], ['/tai-san/482', '/tai-san'], ['/tai-san/nghiep-vu/tao-moi', '/tai-san/chung-tu'], ['/ho-so-benh-an/57', '/benh-an'], ['/quan-tri/nguoi-dung', '/quan-tri/nhan-su'], ['/ca-nhan/doi-mat-khau', '/tai-khoan']] as const) expect([old, newPath(old)]).toEqual([old, now]);
});
it('không đụng địa chỉ của bản này và không chuyển vòng', () => {
  for (const { items } of NAV) for (const { to } of items) expect([to, newPath(to)]).toEqual([to, null]);
  for (const p of ['/khong-co', '/lich-truc-khac', '/ts/BV-0001']) expect(newPath(p)).toBeNull();
});
