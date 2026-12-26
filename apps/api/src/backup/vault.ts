/** Kho bản sao lưu (restic): mã hoá toàn bộ, phần giống nhau giữa các bản chỉ lưu một lần nên thêm một bản gần như không tốn đĩa. */
import { access, mkdir, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { run } from './pg.ts';

const ID = /^[0-9a-f]{64}$/;
/** Tổng dung lượng một thư mục, kể cả thư mục con. */
export async function sizeOf(dir: string): Promise<number> {
  let n = 0;
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) n += e.isDirectory() ? await sizeOf(join(dir, e.name)) : e.isFile() ? (await stat(join(dir, e.name)).catch(() => null))?.size ?? 0 : 0;
  return n;
}
export class Vault {
  readonly dir: string; private readonly key: string; private measured = { at: 0, size: 0 };
  constructor(dir: string, key: string) { this.dir = dir; this.key = key; }
  /** Chưa có khoá thì bản sao lưu nằm nguyên trong thư mục như trước. */
  get on() { return this.key !== ''; }
  /** Khoá đi qua biến môi trường, không nằm trong dòng lệnh. */
  private cmd(args: string[], cwd?: string) {
    if (!this.on) throw new Error('Máy chủ thiếu khoá kho sao lưu (KHOA_SAO_LUU) nên không mở được bản này.');
    return run('restic', ['--no-cache', ...args], { ...process.env, RESTIC_REPOSITORY: this.dir, RESTIC_PASSWORD: this.key, RESTIC_COMPRESSION: 'max', RESTIC_PROGRESS_FPS: '0', TMPDIR: `${this.dir}-tam`, GOGC: '40' }, cwd);
  }
  async open() {
    if (!this.on) return;
    await mkdir(`${this.dir}-tam`, { recursive: true, mode: 0o700 });
    if (!(await access(join(this.dir, 'config')).then(() => true, () => false))) { await mkdir(this.dir, { recursive: true, mode: 0o700 }); await this.cmd(['init', '--repository-version', '2']); }
    // Mỗi lúc chỉ một việc sao lưu chạy, nên khoá còn sót là của lần bị ngắt trước đó.
    await this.cmd(['unlock']);
  }
  async save(cwd: string, what: string[], tags: string[]): Promise<{ id: string; added: number; size: number }> {
    const out = await this.cmd(['backup', '--json', '--host', 'qlbs', ...tags.flatMap((t) => ['--tag', t]), ...what], cwd);
    const s = out.trim().split('\n').map((l) => JSON.parse(l) as { message_type: string; snapshot_id?: string; data_added_packed?: number; total_bytes_processed?: number }).find((x) => x.message_type === 'summary');
    if (!s?.snapshot_id || !ID.test(s.snapshot_id)) throw new Error('Kho sao lưu không xác nhận đã nhận bản mới');
    this.measured.at = 0;
    return { id: s.snapshot_id, added: s.data_added_packed ?? 0, size: s.total_bytes_processed ?? 0 };
  }
  async load(id: string, to: string, only?: string) { if (!ID.test(id)) throw new Error('Mã bản sao lưu trong kho không đúng'); await this.cmd(['restore', id, '--target', to, ...(only ? ['--include', `/${only}`] : [])]); }
  async list(tag: string) { return (JSON.parse(await this.cmd(['snapshots', '--json', '--tag', tag])) as { id: string; tags?: string[] }[]).map((s) => ({ id: s.id, tags: s.tags ?? [] })); }
  /** Bỏ các bản khỏi danh sách; dung lượng chỉ được trả lại khi `prune`. */
  async forget(ids: string[]) { const l = ids.filter((i) => ID.test(i)); if (l.length) await this.cmd(['forget', ...l]); }
  async prune() { await this.cmd(['prune', '--max-unused', '5%', '--repack-small']); this.measured.at = 0; }
  /** Đọc lại toàn bộ kho và đối chiếu mã kiểm tra, để biết sớm khi đĩa hỏng ngầm. */
  async check() { await this.cmd(['check', '--read-data']); }
  async size() { if (!this.on) return 0; if (Date.now() - this.measured.at > 60_000) this.measured = { at: Date.now(), size: await sizeOf(this.dir) }; return this.measured.size; }
}
