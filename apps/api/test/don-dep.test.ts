import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { BackupStatus } from '@qlbs/contracts';
import { replacedAt, troubles } from '../src/backup/clean.ts';
import { notices, sessions, signIns } from '../src/db/schema/index.ts';
import { setup } from './helpers.ts';

const DAY = 86_400_000, now = Date.UTC(2026, 11, 26, 3); let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { s = await setup(); }); afterAll(() => s.close());

it('chỉ nhận đúng tên bản dữ liệu bị thay sau phục hồi', () => {
  expect(replacedAt('qlbs_truoc_1798000000000', 'qlbs')).toBe(1798000000000); expect(replacedAt('qlbs_truoc_20261226', 'qlbs')).toBe(Date.UTC(2026, 11, 26));
  for (const n of ['qlbs', 'postgres', 'qlbs_truoc_cap_nhat', 'qlbs_truoc_', 'qlbs_moi', 'khac_truoc_1798000000000', 'xqlbs_truoc_20261226', 'qlbs_truoc_202612261']) expect(replacedAt(n, 'qlbs')).toBeNull();
});
it('dọn phiên hết hạn, lịch sử quá hạn; giữ phiên đang dùng, thông báo chưa đọc và nhật ký thao tác', async () => {
  await s.db.insert(sessions).values([{ tokenHash: 'het', personId: 2, expiresAt: new Date(now - 1) }, { tokenHash: 'con', personId: 2, expiresAt: new Date(now + DAY) }]);
  await s.db.insert(signIns).values([{ username: 'a', ok: true, at: new Date(now - 800 * DAY) }, { username: 'a', ok: true, at: new Date(now - 30 * DAY) }]);
  const old = new Date(now - 400 * DAY);
  await s.db.insert(notices).values([{ personId: 2, area: 'x', title: 'cũ đã đọc', createdAt: old, readAt: old }, { personId: 2, area: 'x', title: 'cũ chưa đọc', createdAt: old }, { personId: 2, area: 'x', title: 'mới đã đọc', createdAt: new Date(now - DAY), readAt: new Date(now) }]);
  await s.db.execute(sql`insert into activities(at, actor_name, area, action, entity, summary) values (${old.toISOString()}, 'A', 'system', 'X', 'y', 'nhật ký cũ')`);
  const logs = await s.count('activities');
  expect(await s.app.cleaner.rows(now)).toEqual(['1 phiên đăng nhập hết hạn', '1 dòng lịch sử đăng nhập cũ', '1 thông báo đã đọc từ lâu']);
  expect((await s.db.select().from(sessions)).map((x) => x.tokenHash)).toEqual(['con']); expect((await s.db.select().from(notices)).map((x) => x.title).sort()).toEqual(['cũ chưa đọc', 'mới đã đọc']); expect(await s.count('activities')).toBe(logs);
  expect(await s.app.cleaner.rows(now)).toEqual([]);
});
const good = { available: true, overdue: false, auto: true, items: [], last: null, live: { from: '', to: '', copies: 1, bytes: 1, lastAt: null, problem: '', waiting: false, drill: null }, host: { at: new Date(now).toISOString(), total: 100, used: 10, images: 0, cache: 0, freed: 0, problem: '' } } as unknown as BackupStatus;
it('chỉ báo khi thật sự có việc cần xử lý', () => {
  expect(troubles(good, now)).toEqual([]);
  expect(troubles({ ...good, live: { ...good.live!, problem: 'Đang tạo bản đầu tiên.', waiting: true } }, now)).toEqual([]);
  const t = (x: Partial<BackupStatus>) => troubles({ ...good, ...x }, now).map((y) => y.title);
  expect(t({ overdue: true })).toEqual(['Hơn một ngày chưa có bản sao lưu tốt']); expect(t({ live: { ...good.live!, problem: 'x' } })).toEqual(['Sao lưu liên tục đang có lỗi']);
  const hong = { ok: false, message: 'x', at: new Date(now - 1000).toISOString() }; expect(t({ last: hong })).toEqual(['Lần sao lưu hoặc soát kho gần nhất bị lỗi']); expect(t({ last: { ...hong, at: new Date(now - 2 * DAY).toISOString() } })).toEqual([]);
  expect(t({ host: { ...good.host!, used: 90 } })).toEqual(['Đĩa máy chủ đã dùng 90%']); expect(t({ host: { ...good.host!, at: new Date(now - 4 * DAY).toISOString() } })).toEqual(['Lịch dọn rác máy chủ không chạy']);
});
it('mỗi việc chỉ báo một lần trong ngày, tới đúng người giữ quyền sao lưu', async () => {
  const full = (used: number) => ({ ...good, host: { ...good.host!, used } }), at = Date.now(), st = (used: number) => { const x = full(used); x.host.at = new Date(at).toISOString(); return x; };
  expect(await s.app.cleaner.warn(at, st(90))).toBe(1); expect(await s.app.cleaner.warn(at, st(91))).toBe(0); expect(await s.app.cleaner.warn(at + DAY, st(92))).toBe(1);
  const sent = (await s.db.select().from(notices)).filter((n) => n.area === 'system'); expect(new Set(sent.map((n) => n.personId))).toEqual(new Set([1])); expect(sent[0]!.urgent).toBe(true);
});
it('mọi trang chỉ đọc đều trả lời, không lỗi máy chủ: đây cũng là phép thử của diễn tập cập nhật', async () => {
  const { cookie } = await s.login('quantri'), bad: string[] = [];
  expect(s.app.reads.length).toBeGreaterThan(50); expect(s.app.reads).toContain('/api/auth/me');
  for (const p of s.app.reads) { const r = await Promise.race([s.app.inject({ method: 'GET', url: p, cookies: cookie }), new Promise<null>((ok) => setTimeout(() => ok(null), 3_000))]); if (!r || r.statusCode >= 500) bad.push(`${p} ${r?.statusCode ?? 'treo'}`); }
  expect(bad).toEqual([]);
}, 60_000);
it('lấy lại dữ liệu theo giờ và dọn dẹp cần đúng quyền, bản thử không có sao lưu thì báo rõ', async () => {
  const { cookie: khong } = await s.login('duocsi'); expect((await s.call(khong, 'POST', '/backups/moment', { at: new Date().toISOString() })).code).toBe(403); expect((await s.call(khong, 'POST', '/backups/clean')).code).toBe(403);
});
