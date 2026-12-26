import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Backups } from '../src/backup/service.ts';
import { loadConfig } from '../src/config.ts';

// Sao lưu và phục hồi đầy đủ cần PostgreSQL thật: thử trên máy chủ. Ở đây chỉ giữ phần không cần cơ sở dữ liệu.
let dir = '', b: Backups; const name = '20260101-010000-thu-cong', data = Buffer.from('noi dung sao luu '.repeat(500));
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'qlbs-')); const d = join(dir, 'sao-luu', name); await mkdir(d, { recursive: true }); await writeFile(join(d, 'csdl.dump'), data);
  const dump = { sha256: createHash('sha256').update(data).digest('hex'), size: data.length };
  await writeFile(join(d, 'manifest.json'), JSON.stringify({ format: 'qlbs-moi', kind: 'thu-cong', createdAt: '2026-01-01T00:00:00.000Z', by: 'A', note: '', app: '1', migration: 1, counts: { users: 2 }, dump, files: null, testedAt: null, problem: '' }));
  await mkdir(join(dir, 'sao-luu', '20260102-010000-tu-dong')); await mkdir(join(dir, 'sao-luu', '.tam-x'));
  b = new Backups(loadConfig({ DATA_DIR: dir }), null as never, { info: () => undefined, error: () => undefined }, async () => undefined);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

it('tải về đủ nội dung dù người nhận đến muộn', async () => {
  const { stream, file } = await b.download(name); await new Promise((r) => setTimeout(r, 1_000));
  const out: Buffer[] = []; for await (const c of stream) out.push(c as Buffer);
  const all = Buffer.concat(out); expect(file).toBe(`qlbs-${name}.tar`); expect(all.length % 512).toBe(0); expect(all.includes(data)).toBe(true); expect(all.includes('"format":"qlbs-moi"')).toBe(true);
});
it('liệt kê bản tốt, báo bản hỏng, bỏ qua bản đang ghi dở; tên lạ bị từ chối', async () => {
  const l = await b.items(); expect(l.map((i) => [i.name, !!i.problem])).toEqual([['20260102-010000-tu-dong', true], [name, false]]); expect(l[1]).toMatchObject({ rows: 2, tables: 1, size: data.length });
  await expect(b.download('../../etc')).rejects.toThrow('Không tìm thấy');
});
