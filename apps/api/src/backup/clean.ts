/**
 * Tự dọn dữ liệu tạm mỗi đêm và báo người phụ trách khi sao lưu hoặc đĩa có vấn đề.
 * Chỉ đụng tới thứ không còn dùng: phiên hết hạn, thông báo đã đọc từ lâu, bản dữ liệu bị thay sau khi phục hồi. Không bao giờ dọn dữ liệu nghiệp vụ hay nhật ký thao tác.
 */
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, gt, isNotNull, lt } from 'drizzle-orm';
import type { BackupStatus, CleanRun } from '@qlbs/contracts';
import type { Db } from '../db/client.ts';
import { notices, sessions, signIns } from '../db/schema/index.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import type { Settings } from '../settings/service.ts';
import { dbName, dropDb, listDbs } from './pg.ts';
import type { Backups } from './service.ts';

const DAY = 86_400_000, KEEP_OLD = 14 * DAY;
/** Lúc tạo của bản dữ liệu bị thay, đọc từ tên `<tên>_truoc_<mốc>`; tên khác thì không phải của mình, không đụng. */
export function replacedAt(name: string, main: string): number | null {
  const m = new RegExp(`^${main.replace(/[^\w]/g, '\\$&')}_truoc_(\\d{13}|\\d{8})$`).exec(name)?.[1];
  if (!m) return null;
  return m.length === 13 ? Number(m) : Date.parse(`${m.slice(0, 4)}-${m.slice(4, 6)}-${m.slice(6)}T00:00:00Z`) || null;
}
/** Các việc cần người xử lý, kèm khoá để mỗi việc chỉ báo một lần trong ngày. */
export function troubles(s: Pick<BackupStatus, 'available' | 'overdue' | 'auto' | 'live' | 'host' | 'items' | 'last'>, now = Date.now()): { title: string; body: string }[] {
  if (!s.available) return [];
  const out: { title: string; body: string }[] = [], h = s.host;
  if (s.overdue) out.push({ title: 'Hơn một ngày chưa có bản sao lưu tốt', body: s.auto ? 'Lịch tự động không chạy được. Mở trang Sao lưu để xem lý do.' : 'Lịch tự động đang tắt.' });
  if (s.last && !s.last.ok && now - Date.parse(s.last.at) < DAY) out.push({ title: 'Lần sao lưu hoặc soát kho gần nhất bị lỗi', body: s.last.message });
  if (s.live?.problem && !s.live.waiting) out.push({ title: 'Sao lưu liên tục đang có lỗi', body: s.live.problem });
  if (h && h.total > 0 && h.used / h.total >= 0.85) out.push({ title: `Đĩa máy chủ đã dùng ${Math.round((h.used / h.total) * 100)}%`, body: 'Cần dọn bớt hoặc thêm đĩa trước khi đầy.' });
  if (h && now - Date.parse(h.at) > 3 * DAY) out.push({ title: 'Lịch dọn rác máy chủ không chạy', body: 'Đã hơn ba ngày không có lần dọn nào.' });
  else if (h?.problem) out.push({ title: 'Lần dọn rác máy chủ gần nhất bị lỗi', body: h.problem });
  return out;
}

export class Cleaner {
  private readonly db: Db; private readonly conf: Settings; private readonly b: Backups; private readonly url: string; private readonly data: string; private day = ''; private timer: NodeJS.Timeout | null = null;
  constructor(db: Db, conf: Settings, b: Backups, databaseUrl: string, dataDir: string) { this.db = db; this.conf = conf; this.b = b; this.url = databaseUrl; this.data = dataDir; }

  /** Phần nằm trong cơ sở dữ liệu. */
  async rows(now = Date.now()): Promise<string[]> {
    const back = (months: number) => new Date(now - months * 30.4 * DAY), done: string[] = [];
    const [signMonths, noticeMonths] = await Promise.all([this.conf.get<number>('clean.signInMonths'), this.conf.get<number>('clean.noticeMonths')]);
    const note = (n: number, what: string) => { if (n) done.push(`${n.toLocaleString('vi-VN')} ${what}`); };
    note((await this.db.delete(sessions).where(lt(sessions.expiresAt, new Date(now))).returning({ id: sessions.id })).length, 'phiên đăng nhập hết hạn');
    note((await this.db.delete(signIns).where(lt(signIns.at, back(signMonths))).returning({ id: signIns.id })).length, 'dòng lịch sử đăng nhập cũ');
    note((await this.db.delete(notices).where(and(isNotNull(notices.readAt), lt(notices.createdAt, back(noticeMonths)))).returning({ id: notices.id })).length, 'thông báo đã đọc từ lâu');
    return done;
  }
  /** Bản dữ liệu bị thay khi phục hồi được giữ 14 ngày để quay lại, sau đó bỏ. */
  private async replaced(now: number): Promise<string[]> {
    const done: string[] = [];
    if (!(await this.b.items()).some((i) => !i.problem && now - Date.parse(i.createdAt) < 2 * DAY)) return done; // không có bản sao lưu mới thì chưa bỏ gì
    for (const n of await listDbs(this.url)) { const at = replacedAt(n, dbName(this.url)); if (at && now - at > KEEP_OLD) { await dropDb(this.url, n); done.push('một bản dữ liệu cũ sau phục hồi'); } }
    for (const n of await readdir(this.data).catch(() => [] as string[])) { const at = Number(/^tep-truoc-(\d{13})$/.exec(n)?.[1] ?? 0); if (at && now - at > KEEP_OLD) await rm(join(this.data, n), { recursive: true, force: true }); }
    return done;
  }
  async run(now = Date.now()): Promise<CleanRun> {
    const r: CleanRun = { at: new Date(now).toISOString(), ok: true, done: [], problem: '' };
    try { r.done.push(...await this.rows(now), ...await this.replaced(now)); } catch (e) { r.ok = false; r.problem = e instanceof Error ? e.message : String(e); }
    this.b.clean = r; await this.b.live.put('don-dep', r).catch(() => undefined);
    return r;
  }
  async warn(now = Date.now(), status?: BackupStatus) {
    const list = troubles(status ?? await this.b.status(), now); if (!list.length) return 0;
    const to = await holdersOf(this.db, 'backup.run'); let n = 0;
    for (const t of list) {
      const key = t.title.replace(/\d+%/, '');
      const recent = await this.db.select({ title: notices.title }).from(notices).where(and(eq(notices.area, 'system'), gt(notices.createdAt, new Date(now - 20 * 3_600_000))));
      if (recent.some((x) => x.title.replace(/\d+%/, '') === key)) continue;
      await notify(this.db, to, { area: 'system', title: t.title, body: t.body, link: '/quan-tri/sao-luu', urgent: true }); n++;
    }
    return n;
  }
  start(log: (e: unknown, m: string) => void) {
    if (!this.b.available) return;
    const go = async () => {
      const vn = new Date(Date.now() + 7 * 3_600_000), today = vn.toISOString().slice(0, 10);
      if (this.day !== today && vn.getUTCHours() >= 3 && !this.b.job) {
        this.day = today; const last = (await this.b.live.read()).clean; // phần mềm vừa khởi động lại thì không dọn lặp
        if (!last || new Date(Date.parse(last.at) + 7 * 3_600_000).toISOString().slice(0, 10) !== today) await this.b.start('clean', 'Đang dọn dữ liệu tạm', async () => { await this.run(); return ''; }); }
      if (!this.b.job) await this.warn();
    };
    const safe = () => void go().catch((e: unknown) => log(e, 'Dọn dẹp định kỳ gặp lỗi'));
    this.timer = setInterval(safe, 1_800_000); this.timer.unref(); setTimeout(safe, 300_000).unref();
  }
  stop() { if (this.timer) clearInterval(this.timer); }
}
