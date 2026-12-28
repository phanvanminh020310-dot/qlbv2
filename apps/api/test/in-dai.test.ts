import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { toPdfAside } from '../src/print/aside.ts';
import type { TableReport } from '../src/print/table.ts';

/** Phần chữ và nét vẽ của từng trang, bỏ qua phông và ngày tạo. */
const pages = (b: Buffer) => { const s = b.toString('latin1'), l: string[] = []; for (const m of s.matchAll(/(?<!end)stream\r?\n/g)) { const at = m.index + m[0].length; try { const x = inflateSync(b.subarray(at, s.indexOf('endstream', at))).toString('latin1'); if (/\bBT\b/.test(x)) l.push(x); } catch { /* không phải luồng nén */ } } return l; };
const report = (n: number): TableReport => ({ title: 'Báo cáo thử', note: '', columns: [{ key: 'a', label: 'Tên', type: 'text', width: 40 }, { key: 'b', label: 'Tiền', type: 'money', width: 20 }], rows: Array.from({ length: n }, (_, i) => ({ a: `Thiết bị ${i}`, b: i * 1000 })), total: { b: 1 } }), head = { parent: '', hospital: 'Bệnh viện', place: '' };
const print = (rows: number, r = report(200)) => toPdfAside('table', rows, r, head, '2026-12-28');

describe('bản in dài', () => {
  it('dựng ở luồng riêng ra giống hệt dựng tại chỗ, phần mềm vẫn chạy trong lúc chờ', async () => {
    let beats = 0; const t = setInterval(() => { beats++; }, 10), far = await print(200); clearInterval(t); const near = await print(1);
    expect(pages(far).length).toBeGreaterThan(3); expect(pages(far)).toEqual(pages(near)); expect(beats).toBeGreaterThan(10);
  }, 60_000);
  it('một bản hỏng không làm kẹt các bản sau', async () => {
    const bad = print(200, { ...report(1), columns: null as never }), good = print(200); await expect(bad).rejects.toThrow(); expect((await good).subarray(0, 4).toString()).toBe('%PDF');
  }, 60_000);
});
