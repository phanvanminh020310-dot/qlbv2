/** Các lệnh làm việc trực tiếp với PostgreSQL cho sao lưu và phục hồi. */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import pg from 'pg';

export const dbName = (url: string) => decodeURIComponent(new URL(url).pathname.slice(1));
export const withDb = (url: string, name: string) => { const u = new URL(url); u.pathname = `/${encodeURIComponent(name)}`; return u.href; };
const ident = (s: string) => `"${s.replaceAll('"', '""')}"`;
/** Mật khẩu đi qua biến môi trường, không nằm trong dòng lệnh. */
const env = (url: string) => { const u = new URL(url); return { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: dbName(url) }; };

export function run(cmd: string, args: string[], extra: NodeJS.ProcessEnv = process.env, cwd?: string): Promise<string> {
  return new Promise((ok, fail) => {
    const p = spawn(cmd, args, { env: extra, ...(cwd ? { cwd } : {}), stdio: ['ignore', 'pipe', 'pipe'] }); let out = '', err = '';
    p.stdout.setEncoding('utf8').on('data', (c: string) => { out += c; }); p.stderr.setEncoding('utf8').on('data', (c: string) => { err = (err + c).slice(-4000); });
    p.on('error', (e) => fail(new Error(`Không chạy được ${cmd}: ${e.message}`)));
    p.on('close', (code) => code === 0 ? ok(out) : fail(new Error(`${cmd} báo lỗi: ${err.trim().split('\n').slice(-3).join(' ') || `mã ${code}`}`)));
  });
}
export async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  c.on('error', () => undefined);
  await c.connect();
  try { return await fn(c); } finally { await c.end().catch(() => undefined); }
}
/** Phiên đăng nhập không nằm trong bản sao lưu: phục hồi xong mọi người đăng nhập lại. */
const SKIP = ['sessions'];
export async function counts(c: pg.Client): Promise<Record<string, number>> {
  const { rows } = await c.query<{ t: string }>(`select tablename t from pg_tables where schemaname = 'public' order by 1`), out: Record<string, number> = {};
  for (const { t } of rows) if (!SKIP.includes(t)) out[t] = Number((await c.query<{ n: string }>(`select count(*) n from public.${ident(t)}`)).rows[0]!.n);
  return out;
}
export const lastMigration = async (c: pg.Client) => Number((await c.query<{ m: string | null }>('select max(created_at) m from drizzle.__drizzle_migrations')).rows[0]?.m ?? 0);

/** Đếm và chép trên cùng một ảnh chụp dữ liệu, nên số đếm luôn khớp dù đang có người nhập liệu. */
export const dump = (url: string, file: string, compress: 'none' | '6') => withClient(url, async (c) => {
  await c.query('begin transaction isolation level repeatable read read only');
  const { rows } = await c.query<{ s: string }>('select pg_export_snapshot() s');
  const n = await counts(c), migration = await lastMigration(c);
  await run('pg_dump', ['--format=custom', `--compress=${compress}`, '--no-owner', '--no-privileges', `--snapshot=${rows[0]!.s}`, ...SKIP.map((t) => `--exclude-table-data=public.${t}`), `--file=${file}`], env(url));
  await c.query('commit');
  return { counts: n, migration };
});
const admin = (url: string) => withDb(url, 'postgres');
export const createDb = (url: string, name: string) => withClient(admin(url), (c) => c.query(`create database ${ident(name)} template template0`));
export const dropDb = (url: string, name: string) => withClient(admin(url), (c) => c.query(`drop database if exists ${ident(name)} with (force)`));
export const listDbs = (url: string) => withClient(admin(url), async (c) => (await c.query<{ n: string }>('select datname n from pg_database where not datistemplate')).rows.map((r) => r.n));
/**
 * `scratch`: chỗ nạp thử rồi bỏ. Các bảng không ghi nhật ký thay đổi, nên vừa nhanh vừa không làm phình kho sao lưu liên tục.
 */
export const load = async (url: string, name: string, file: string, scratch: boolean) => {
  const go = (...more: string[]) => run('pg_restore', ['--no-owner', '--no-privileges', '--exit-on-error', ...more, `--dbname=${name}`, file], env(withDb(url, name)));
  if (!scratch) { await go(); return; }
  await go('--section=pre-data');
  await withClient(withDb(url, name), (c) => c.query(`do $$ declare r record; begin for r in select oid::regclass t from pg_class where relkind = 'r' and relpersistence = 'p' and relnamespace not in (select oid from pg_namespace where nspname like 'pg\\_%' or nspname = 'information_schema') loop execute format('alter table %s set unlogged', r.t); end loop; end $$`));
  await go('--section=data'); await go('--section=post-data');
};
export const allowConnections = (url: string, name: string, on: boolean) => withClient(admin(url), (c) => c.query(`alter database ${ident(name)} with allow_connections ${on}`));
/** Đổi tên hai cơ sở dữ liệu trong một giao dịch: hoặc xong cả hai, hoặc giữ nguyên. */
export const swapDb = (url: string, main: string, fresh: string, old: string) => withClient(admin(url), async (c) => {
  await c.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = any($1) and pid <> pg_backend_pid()', [[main, fresh]]);
  await c.query('begin');
  await c.query(`alter database ${ident(main)} rename to ${ident(old)}`);
  await c.query(`alter database ${ident(fresh)} rename to ${ident(main)}`);
  await c.query('commit');
});

export async function sha256(file: string): Promise<string> { const h = createHash('sha256'); for await (const c of createReadStream(file)) h.update(c as Buffer); return h.digest('hex'); }
/** Đợi dữ liệu xuống đĩa thật, để mất điện ngay sau đó bản sao lưu vẫn nguyên vẹn. */
export async function flush(path: string) { const f = await open(path, 'r+').catch(() => null); if (f) { await f.sync().catch(() => undefined); await f.close(); } }
