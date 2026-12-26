/**
 * Diễn tập cập nhật: phiên bản mới chạy thử trên bản sao của dữ liệu thật, trước khi thay phiên bản đang dùng.
 * Nạp bản sao lưu mới nhất vào chỗ riêng, chạy các bước đổi dữ liệu, mở phần mềm và gọi mọi trang đọc. Có lỗi thì thoát mã khác 0.
 * Dòng cuối `DI_TRU=<n>`: phiên bản này có n bước đổi dữ liệu mới.
 */
import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { SUPER_ADMIN } from '@qlbs/rules';
import { buildApp } from '../src/app.ts';
import { withClient } from '../src/backup/pg.ts';
import { Backups } from '../src/backup/service.ts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db/client.ts';
import * as t from '../src/db/schema/index.ts';
import { Settings } from '../src/settings/service.ts';

const cfg = loadConfig(), log = { info: console.log, error: (e: unknown, m: string) => console.error(m, e) };
const steps = (url: string) => withClient(url, async (c) => Number((await c.query<{ n: string }>('select count(*) n from drizzle.__drizzle_migrations')).rows[0]!.n));
const bad: string[] = []; let fresh = 0, called = 0;
await new Backups(cfg, new Settings(null as never), log, async () => undefined).rehearse(async (url) => {
  const before = await steps(url), { db, close } = await openDb(url); fresh = await steps(url) - before;
  // Trỏ mọi thứ vào chỗ thử; không bật lịch chạy nền nào.
  const app = await buildApp(db, { ...cfg, databaseUrl: url, liveHost: '' });
  try {
    const [who] = await db.select({ id: t.grants.personId }).from(t.grants).innerJoin(t.roles, eq(t.roles.id, t.grants.roleId)).innerJoin(t.accounts, eq(t.accounts.personId, t.grants.personId)).where(eq(t.roles.code, SUPER_ADMIN)).limit(1);
    if (!who) throw new Error('Không có tài khoản Quản trị tối cao để thử');
    const token = randomBytes(32).toString('base64url');
    await db.insert(t.sessions).values({ tokenHash: createHash('sha256').update(token).digest('hex'), personId: who.id, expiresAt: new Date(Date.now() + 600_000) });
    for (const path of ['/', ...app.reads]) {
      let timer: NodeJS.Timeout | undefined;
      const r = await Promise.race([app.inject({ method: 'GET', url: path, cookies: { qlbs_phien: token } }), new Promise<null>((ok) => { timer = setTimeout(() => ok(null), 20_000); })]); clearTimeout(timer); called++;
      if (!r) bad.push(`${path}: không trả lời`); else if (r.statusCode >= 500) bad.push(`${path}: lỗi ${r.statusCode}`); else if (path === '/api/auth/me' && r.statusCode !== 200) bad.push(`${path}: không nhận phiên đăng nhập`);
    }
  } finally { await Promise.race([app.close(), new Promise((ok) => setTimeout(ok, 5_000))]); await close(); }
}).catch((e: unknown) => { bad.push(e instanceof Error ? e.message : String(e)); });
console.log(bad.length ? `Diễn tập KHÔNG ĐẠT:\n${bad.map((b) => ` - ${b}`).join('\n')}` : `Diễn tập đạt: ${called} trang đọc đều trả lời, ${fresh} bước đổi dữ liệu mới.`);
console.log(`DI_TRU=${fresh}`); process.exit(bad.length ? 1 : 0);
