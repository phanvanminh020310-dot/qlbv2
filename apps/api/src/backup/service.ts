/**
 * Sao lưu và phục hồi.
 * Mỗi bản là một thư mục: csdl.dump, tep.tar.gz (nếu có tệp), manifest.json. Ghi vào thư mục tạm rồi mới đổi tên, nên không có bản dở dang.
 * Phục hồi vào một cơ sở dữ liệu riêng, đối chiếu đủ rồi mới đổi tên thế chỗ. Lỗi ở bất kỳ bước nào trước đó thì dữ liệu đang dùng không bị đụng tới.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, readFileSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough, Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { BackupItem, BackupStatus } from '@qlbs/contracts';
import { keepBackups, lastSlot, type BackupKind } from '@qlbs/rules';
import { z } from 'zod';
import type { Config } from '../config.ts';
import { openDb } from '../db/client.ts';
import { activities } from '../db/schema/index.ts';
import { AppError } from '../lib/errors.ts';
import type { Settings } from '../settings/service.ts';
import { allowConnections, counts, createDb, dbName, dropDb, dump, flush, listDbs, load, run, sha256, swapDb, withClient, withDb } from './pg.ts';

const NAME = /^\d{8}-\d{6}-(tu-dong|thu-cong|truoc-phuc-hoi|tai-len)$/;
const DUMP = 'csdl.dump', FILES = 'tep.tar.gz', MANIFEST = 'manifest.json';
const Part = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/), size: z.number() });
const Manifest = z.object({
  format: z.literal('qlbs-moi'), kind: z.enum(['tu-dong', 'thu-cong', 'truoc-phuc-hoi', 'tai-len']), createdAt: z.iso.datetime(), by: z.string(), note: z.string(), app: z.string(),
  migration: z.number(), counts: z.record(z.string(), z.number()), dump: Part, files: Part.nullable(), testedAt: z.string().nullable(), problem: z.string(),
  /** Dấu nhận biết khoá khuôn mặt, để báo trước khi mang bản sao lưu sang máy có khoá khác. */
  faceKey: z.string().default(''),
});
type Manifest = z.infer<typeof Manifest>;
type JobKind = NonNullable<BackupStatus['job']>['kind'];
type Log = { info: (m: string) => void; error: (e: unknown, m: string) => void };
const say = (e: unknown) => e instanceof Error ? e.message : String(e);
const MAX_UPLOAD = 20 * 1024 ** 3;

/** Bước di trú mới nhất mà phiên bản phần mềm này biết. */
const known = () => Math.max(...(JSON.parse(readFileSync(join(import.meta.dirname, '../../drizzle/meta/_journal.json'), 'utf8')) as { entries: { when: number }[] }).entries.map((e) => e.when));

export class Backups {
  private readonly cfg: Config; private readonly conf: Settings; private readonly log: Log;
  /** Đóng kết nối và khởi động lại sau khi thay cơ sở dữ liệu; máy chủ thật để Docker bật lại. */
  private readonly restart: () => Promise<void>;
  readonly dir: string; readonly files: string;
  job: BackupStatus['job'] = null; last: BackupStatus['last'] = null; restoring = false;
  private timer: NodeJS.Timeout | null = null; private failedAt = 0;
  constructor(cfg: Config, conf: Settings, log: Log, restart: () => Promise<void>) {
    this.cfg = cfg; this.conf = conf; this.log = log; this.restart = restart; this.dir = join(cfg.dataDir, 'sao-luu'); this.files = join(cfg.dataDir, 'tep');
  }
  get available() { return /^postgres(ql)?:/.test(this.cfg.databaseUrl); }
  private get url() { return this.cfg.databaseUrl; }

  // ---------- đọc ----------
  private path(name: string) { if (!NAME.test(name)) throw new AppError(404, 'Không tìm thấy bản sao lưu'); return join(this.dir, name); }
  private async manifest(name: string): Promise<Manifest> {
    const raw = await readFile(join(this.path(name), MANIFEST), 'utf8').catch(() => { throw new AppError(404, 'Không tìm thấy bản sao lưu'); });
    let v: unknown = null; try { v = JSON.parse(raw); } catch { /* báo ở dưới */ }
    const r = Manifest.safeParse(v); if (!r.success) throw new AppError(400, 'Tệp mô tả của bản sao lưu bị hỏng');
    return r.data;
  }
  async items(): Promise<BackupItem[]> {
    const names = (await readdir(this.dir).catch(() => [] as string[])).filter((n) => NAME.test(n)).sort().reverse();
    return Promise.all(names.map(async (name): Promise<BackupItem> => {
      try {
        const m = await this.manifest(name), n = Object.values(m.counts);
        return { name, kind: m.kind, createdAt: m.createdAt, by: m.by, note: m.note, size: m.dump.size + (m.files?.size ?? 0), tables: n.length, rows: n.reduce((a, b) => a + b, 0), testedAt: m.testedAt, problem: m.problem };
      } catch (e) {
        const at = (await stat(join(this.dir, name))).mtime.toISOString();
        return { name, kind: NAME.exec(name)![1] as BackupKind, createdAt: at, by: '', note: '', size: 0, tables: 0, rows: 0, testedAt: null, problem: say(e) };
      }
    }));
  }
  async status(): Promise<BackupStatus> {
    const none = { available: false, items: [], job: null, last: null, auto: false, nextAt: null, overdue: false, freeBytes: 0, usedBytes: 0, databaseBytes: 0 };
    if (!this.available) return { ...none, reason: 'Máy này đang chạy bản dùng thử nên không có sao lưu.' };
    const [items, auto, time, disk, databaseBytes] = await Promise.all([this.items(), this.conf.get<boolean>('backup.auto'), this.conf.get<string>('backup.time'), this.free(), this.dbSize()]);
    const now = Date.now(), good = items.filter((i) => !i.problem && (i.kind === 'tu-dong' || i.kind === 'thu-cong')).map((i) => Date.parse(i.createdAt));
    return {
      available: true, reason: '', items, job: this.job, last: this.last, auto, nextAt: auto ? new Date(lastSlot(now, time) + 86_400_000).toISOString() : null,
      overdue: !good.length || now - Math.max(...good) > 26 * 3_600_000, freeBytes: disk, usedBytes: items.reduce((a, b) => a + b.size, 0), databaseBytes,
    };
  }
  private async free() { await mkdir(this.dir, { recursive: true, mode: 0o700 }); const s = await statfs(this.dir); return s.bavail * s.bsize; }
  private dbSize() { return withClient(this.url, async (c) => Number((await c.query<{ n: string }>('select pg_database_size(current_database()) n')).rows[0]!.n)); }

  // ---------- chạy từng việc một ----------
  /** Bắt đầu và trả lời ngay; giao diện theo dõi tiến độ bằng `status`. */
  start(kind: JobKind, first: string, work: () => Promise<string>): Promise<boolean> {
    if (!this.available) throw new AppError(400, 'Máy này đang chạy bản dùng thử nên không có sao lưu.');
    if (this.job) throw new AppError(409, 'Đang có việc sao lưu hoặc phục hồi khác chạy. Hãy đợi xong rồi thử lại.');
    this.job = { kind, step: first, startedAt: new Date().toISOString() };
    return work().then((message) => { this.last = { ok: true, message, at: new Date().toISOString() }; this.log.info(message); return true; })
      .catch((e: unknown) => { this.last = { ok: false, message: say(e), at: new Date().toISOString() }; this.log.error(e, 'Sao lưu, phục hồi gặp lỗi'); return false; })
      .finally(() => { this.job = null; });
  }
  private step(step: string) { if (this.job) this.job = { ...this.job, step }; }
  private async room(need: number) {
    const free = await this.free();
    if (free < need) throw new Error(`Đĩa không đủ chỗ: cần khoảng ${Math.ceil(need / 1e6)} MB, chỉ còn ${Math.floor(free / 1e6)} MB. Chưa có gì bị thay đổi.`);
  }

  // ---------- sao lưu ----------
  async create(kind: BackupKind, by: string, note: string): Promise<string> {
    await this.room((await this.dbSize()) + 300e6);
    const now = new Date(), stamp = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-'), name = `${stamp}-${kind}`, tmp = join(this.dir, `.tam-${name}`);
    await rm(tmp, { recursive: true, force: true }); await mkdir(tmp, { recursive: true, mode: 0o700 });
    try {
      this.step('Đang chép cơ sở dữ liệu');
      const d = await dump(this.url, join(tmp, DUMP));
      let files: Manifest['files'] = null;
      if ((await readdir(this.files).catch(() => [])).length) { this.step('Đang chép tệp'); await run('tar', ['-czf', join(tmp, FILES), '-C', this.files, '.']); files = await this.part(join(tmp, FILES)); }
      const m: Manifest = { format: 'qlbs-moi', kind, createdAt: now.toISOString(), by, note, app: this.cfg.version, migration: d.migration, counts: d.counts, dump: await this.part(join(tmp, DUMP)), files, testedAt: null, problem: '', faceKey: this.faceKeyMark() };
      await this.writeManifest(tmp, m);
      await rename(tmp, join(this.dir, name));
      return name;
    } catch (e) { await rm(tmp, { recursive: true, force: true }); throw e; }
  }
  private faceKeyMark() { return createHash('sha256').update(`dau-khoa:${this.cfg.faceKey}`).digest('hex').slice(0, 12); }
  private async part(file: string) { await flush(file); return { sha256: await sha256(file), size: (await stat(file)).size }; }
  private async writeManifest(dir: string, m: Manifest) { const f = join(dir, MANIFEST); await writeFile(`${f}.tam`, JSON.stringify(m, null, 1), { mode: 0o600 }); await flush(`${f}.tam`); await rename(`${f}.tam`, f); }

  // ---------- phục hồi thử ----------
  private async verify(name: string): Promise<Manifest> {
    const m = await this.manifest(name), dir = this.path(name);
    for (const [file, part] of [[DUMP, m.dump], ...(m.files ? [[FILES, m.files]] : [])] as [string, z.infer<typeof Part>][]) {
      if (await sha256(join(dir, file)).catch(() => '') !== part.sha256) throw new Error(`Tệp ${file} của bản sao lưu bị thiếu hoặc đã bị thay đổi.`);
    }
    if (m.migration > known()) throw new Error('Bản sao lưu được tạo bởi phiên bản phần mềm mới hơn. Hãy cập nhật phần mềm trước khi phục hồi.');
    return m;
  }
  /** Nạp vào một cơ sở dữ liệu riêng rồi đếm lại từng bảng. */
  private async loadInto(name: string, m: Manifest, target: string) {
    await this.room((await this.dbSize()) + 300e6);
    await dropDb(this.url, target); await createDb(this.url, target); await load(this.url, target, join(this.path(name), DUMP));
    const got = await withClient(withDb(this.url, target), counts), bad = [...new Set([...Object.keys(m.counts), ...Object.keys(got)])].filter((t) => got[t] !== m.counts[t]);
    if (bad.length) throw new Error(`Số dòng sau khi nạp không khớp ở bảng: ${bad.join(', ')}`);
  }
  async test(name: string): Promise<string> {
    const target = `${dbName(this.url)}_thu`; let problem = '';
    this.step('Đang phục hồi thử vào chỗ riêng');
    try { await this.loadInto(name, await this.verify(name), target); } catch (e) { problem = say(e); } finally { await dropDb(this.url, target).catch(() => undefined); }
    const m = await this.manifest(name); await this.writeManifest(this.path(name), { ...m, testedAt: problem ? null : new Date().toISOString(), problem });
    if (problem) throw new Error(`Bản ${name} không phục hồi được. ${problem}`);
    return 'Phục hồi thử thành công: đủ bảng, đủ số dòng.';
  }

  // ---------- phục hồi thật ----------
  private get journal() { return join(this.cfg.dataDir, 'phuc-hoi.json'); }
  private get result() { return join(this.cfg.dataDir, 'phuc-hoi-ket-qua.json'); }
  async restore(name: string, who: { id: number; fullName: string; ip: string }): Promise<string> {
    const main = dbName(this.url), stamp = Date.now(), fresh = `${main}_moi`, old = `${main}_truoc_${stamp}`, newFiles = join(this.cfg.dataDir, 'tep-moi'), oldFiles = join(this.cfg.dataDir, `tep-truoc-${stamp}`);
    this.restoring = true; let locked = false;
    try {
      this.step('Đang kiểm tra bản sao lưu'); const m = await this.verify(name);
      this.step('Đang sao lưu dữ liệu hiện tại'); const safe = await this.create('truoc-phuc-hoi', who.fullName, `Tự tạo trước khi phục hồi bản ${name}`);
      this.step('Đang nạp bản sao lưu'); await this.loadInto(name, m, fresh);
      const { db, close } = await openDb(withDb(this.url, fresh)); // chạy tiếp các bước di trú còn thiếu
      try { await db.insert(activities).values({ actorId: who.id, actorName: who.fullName, ip: who.ip, area: 'system', action: 'RESTORE', entity: 'backup', entityId: name, summary: `Phục hồi dữ liệu từ bản sao lưu ${name}. Dữ liệu ngay trước đó nằm ở bản ${safe}.` }); } finally { await close(); }
      await rm(newFiles, { recursive: true, force: true }); await mkdir(newFiles, { recursive: true, mode: 0o700 });
      if (m.files) { this.step('Đang nạp tệp'); await run('tar', ['-xzf', join(this.path(name), FILES), '-C', newFiles]); }
      for (const n of await listDbs(this.url)) if (n.startsWith(`${main}_truoc_`)) await dropDb(this.url, n); // chỉ giữ một bản thế chỗ gần nhất
      for (const n of await readdir(this.cfg.dataDir)) if (n.startsWith('tep-truoc-')) await rm(join(this.cfg.dataDir, n), { recursive: true, force: true });
      this.step('Đang thay dữ liệu');
      await writeFile(this.journal, JSON.stringify({ fresh, old, newFiles, oldFiles })); await flush(this.journal);
      locked = true; await allowConnections(this.url, main, false); await swapDb(this.url, main, fresh, old); await allowConnections(this.url, main, true);
      const message = `Đã phục hồi bản ${name}. Dữ liệu ngay trước đó nằm ở bản ${safe}.`;
      await writeFile(this.result, JSON.stringify({ ok: true, message, at: new Date().toISOString() }));
      await this.finish(); await this.restart();
      return message;
    } catch (e) {
      if (locked) { // có thể đã ngắt kết nối đang dùng: để lần khởi động sau tự dọn theo nhật ký
        await writeFile(this.result, JSON.stringify({ ok: false, message: `Phục hồi không thành công, dữ liệu cũ vẫn giữ nguyên. ${say(e)}`, at: new Date().toISOString() }));
        await this.finish().catch((x: unknown) => this.log.error(x, 'Dọn dở sau phục hồi')); await this.restart();
      } else { await dropDb(this.url, fresh).catch(() => undefined); await rm(newFiles, { recursive: true, force: true }); }
      this.restoring = false; throw e;
    }
  }
  /** Chạy lúc khởi động và sau khi đổi tên: đưa mọi thứ về đúng một trong hai trạng thái, trước hoặc sau phục hồi. */
  async finish(): Promise<void> {
    if (!this.available) return;
    const raw = await readFile(this.journal, 'utf8').catch(() => null);
    if (!raw) { // chưa tới bước thay thì bị ngắt: chỉ còn bản nạp dở, bỏ đi cho nhẹ đĩa
      const all = await listDbs(this.url); for (const n of ['_moi', '_thu'].map((x) => dbName(this.url) + x)) if (all.includes(n)) await dropDb(this.url, n);
      await rm(join(this.cfg.dataDir, 'tep-moi'), { recursive: true, force: true }); return;
    }
    const j = z.object({ fresh: z.string(), old: z.string(), newFiles: z.string(), oldFiles: z.string() }).parse(JSON.parse(raw)), main = dbName(this.url), dbs = await listDbs(this.url);
    if (dbs.includes(j.old)) { // đã đổi tên xong: hoàn tất phần tệp
      if ((await stat(j.newFiles).catch(() => null)) && !(await stat(j.oldFiles).catch(() => null))) { await mkdir(this.files, { recursive: true, mode: 0o700 }); await rename(this.files, j.oldFiles); }
      if (await stat(j.newFiles).catch(() => null)) await rename(j.newFiles, this.files);
      await allowConnections(this.url, main, true);
    } else { await allowConnections(this.url, main, true); await dropDb(this.url, j.fresh); await rm(j.newFiles, { recursive: true, force: true }); }
    await rm(this.journal, { force: true });
  }

  // ---------- tải về, tải lên, xoá ----------
  async download(name: string): Promise<{ stream: Readable; file: string }> {
    const m = await this.manifest(name), p = spawn('tar', ['-cf', '-', '-C', this.path(name), MANIFEST, DUMP, ...(m.files ? [FILES] : [])], { stdio: ['ignore', 'pipe', 'ignore'] });
    // Phải nối ống ngay: tiến trình con kết thúc trước khi có người đọc thì Node bỏ hết dữ liệu còn trong ống.
    const out = new PassThrough(); p.stdout.pipe(out, { end: false });
    p.on('error', (e) => out.destroy(e)); p.on('close', (c) => { if (c === 0) out.end(); else out.destroy(new Error('Gói bản sao lưu bị lỗi')); });
    out.on('close', () => p.kill()); // người dùng bỏ giữa chừng
    return { stream: out, file: `qlbs-${name}.tar` };
  }
  async upload(body: Readable, by: string): Promise<string> {
    const tmp = join(this.dir, '.tam-tai-len'), tar = join(tmp, 'goi.tar'), out = join(tmp, 'ra'); let size = 0;
    await rm(tmp, { recursive: true, force: true }); await mkdir(out, { recursive: true, mode: 0o700 });
    try {
      const spare = (await this.free()) - 1e9;
      const cap = new Transform({ transform(c: Buffer, _e, cb) { size += c.length; cb(size > Math.min(MAX_UPLOAD, spare / 2) ? new Error('Tệp quá lớn so với chỗ trống trên đĩa') : null, c); } });
      await pipeline(body, cap, createWriteStream(tar, { mode: 0o600 }));
      this.step('Đang kiểm tra tệp');
      const bad = new Error('Tệp này không phải bản sao lưu của phần mềm mới.');
      const names = (await run('tar', ['-tf', tar]).catch(() => { throw bad; })).trim().split('\n'), kinds = (await run('tar', ['-tvf', tar])).trim().split('\n');
      // Chỉ nhận đúng các tệp thường đã biết tên: không có đường dẫn lạ hay liên kết.
      if (new Set(names).size !== names.length || names.some((n) => ![MANIFEST, DUMP, FILES].includes(n)) || !names.includes(MANIFEST) || !names.includes(DUMP) || kinds.some((k) => !k.startsWith('-'))) throw bad;
      await run('tar', ['-xf', tar, '-C', out]);
      const parsed = Manifest.safeParse(await readFile(join(out, MANIFEST), 'utf8').then((x) => JSON.parse(x) as unknown).catch(() => null)); if (!parsed.success) throw bad;
      const stamp = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-'), name = `${stamp}-tai-len`;
      await this.writeManifest(out, { ...parsed.data, kind: 'tai-len', by, note: `Tải lên; bản gốc tạo ngày ${parsed.data.createdAt.slice(0, 10).split('-').reverse().join('/')}`, createdAt: new Date().toISOString(), testedAt: null, problem: '' });
      await rename(out, join(this.dir, name));
      try { await this.test(name); } catch (e) { await rm(join(this.dir, name), { recursive: true, force: true }); throw e; }
      return name;
    } finally { await rm(tmp, { recursive: true, force: true }); }
  }
  async remove(name: string) {
    const dir = this.path(name), items = await this.items(); if (!items.some((i) => i.name === name)) throw new AppError(404, 'Không tìm thấy bản sao lưu');
    if (this.job) throw new AppError(409, 'Đang có việc sao lưu hoặc phục hồi khác chạy. Hãy đợi xong rồi thử lại.');
    const good = items.filter((i) => !i.problem); if (good.length === 1 && good[0]!.name === name) throw new AppError(400, 'Đây là bản sao lưu tốt cuối cùng nên không xoá được');
    await rm(dir, { recursive: true, force: true });
  }

  // ---------- tự chạy hằng ngày ----------
  async tick(now = Date.now()): Promise<void> {
    if (!this.available || this.job || !(await this.conf.get<boolean>('backup.auto')) || now - this.failedAt < 30 * 60_000) return;
    const slot = lastSlot(now, await this.conf.get<string>('backup.time'));
    if ((await this.items()).some((i) => i.kind === 'tu-dong' && !i.problem && Date.parse(i.createdAt) >= slot) || this.job) return;
    const ok = await this.start('backup', 'Đang chuẩn bị', async () => {
      const name = await this.create('tu-dong', 'Tự động', '');
      // Bản tự động hỏng thì bỏ ngay, để những lần chạy lại không chất đầy đĩa.
      await this.test(name).catch(async (e: unknown) => { await rm(this.path(name), { recursive: true, force: true }); throw e; });
      // Chỉ dọn bản cũ khi bản mới đã phục hồi thử được.
      const [last, daily, weekly, monthly] = await Promise.all(['keepCount', 'keepDaily', 'keepWeekly', 'keepMonthly'].map((k) => this.conf.get<number>(`backup.${k}`))) as [number, number, number, number];
      const items = (await this.items()).filter((i) => !i.problem), keep = keepBackups(items.map((i) => ({ name: i.name, kind: i.kind, at: Date.parse(i.createdAt) })), { last, daily, weekly, monthly });
      const drop = items.filter((i) => !keep.has(i.name)); for (const i of drop) await rm(this.path(i.name), { recursive: true, force: true });
      return `Đã tự sao lưu và phục hồi thử thành công${drop.length ? `, dọn ${drop.length} bản cũ` : ''}.`;
    });
    if (!ok) this.failedAt = now;
  }
  async boot() {
    if (!this.available) return;
    this.last = await readFile(this.result, 'utf8').then((x) => JSON.parse(x) as BackupStatus['last']).catch(() => null);
    for (const n of await readdir(this.dir).catch(() => [] as string[])) if (n.startsWith('.tam-')) await rm(join(this.dir, n), { recursive: true, force: true });
    const go = () => void this.tick().catch((e: unknown) => this.log.error(e, 'Lịch sao lưu gặp lỗi'));
    this.timer = setInterval(go, 60_000); this.timer.unref(); setTimeout(go, 15_000).unref();
  }
  stop() { if (this.timer) clearInterval(this.timer); }
}
