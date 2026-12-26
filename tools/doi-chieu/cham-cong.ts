/** So từng ô bảng công giữa bản cũ và bản mới. Chạy: DATABASE_URL=… node tools/doi-chieu/cham-cong.ts < cu.json (tệp do cham-cong-cu.cjs xuất) */
import { text } from 'node:stream/consumers';
import { round, toNumber } from '../../packages/rules/src/index.ts';
import { openDb } from '../../apps/api/src/db/client.ts';
import { Settings } from '../../apps/api/src/settings/service.ts';
import { contextOf, daysOf, rowsOf, rulesOf } from '../../apps/api/src/time/store.ts';

interface Nguoi { id: number; values: Record<string, string | number>; warnings: number; member: string[] | null; rest: Record<string, string>; marks: Record<string, string[]>; notes: string[] }
const cu = JSON.parse(await text(process.stdin)) as { ms: number; sheets: { unit: number; month: string; days: string[]; codes: string[]; columns: string[]; people: Nguoi[] }[] };
const mo = await openDb(process.env.DATABASE_URL!), lech = new Map<string, string[]>(); let so = 0, nguoi = 0, ms = 0, lau = 0;
const ghi = (loai: string, o: string, a: unknown, b: unknown) => { so++; const x = JSON.stringify(a ?? null), y = JSON.stringify(b ?? null); if (x !== y) lech.set(loai, [...(lech.get(loai) ?? []), `${o}: cũ ${x}, mới ${y}`]); };
const gia = (v: unknown) => (v === '' || v === undefined || v === null ? '' : typeof v === 'number' ? round(v) : /^-?\d+([.,]\d+)?$/.test(String(v).trim()) ? toNumber(String(v)) : v), xep = (o: Record<string, unknown>) => Object.entries(o).sort(([a], [b]) => a.localeCompare(b));
try {
  const conf = new Settings(mo.db), ctx = await contextOf(mo.db, await rulesOf(conf));
  for (const s of cu.sheets) {
    const t = performance.now(), rows = await rowsOf(mo.db, ctx, s.unit, s.month), het = performance.now() - t, o = `đơn vị ${s.unit}, ${s.month}`; ms += het; lau = Math.max(lau, het);
    ghi('Loại ngày', o, s.days, daysOf(s.month, ctx).map((d) => d.type)); ghi('Danh sách và thứ tự người', o, s.people.map((p) => p.id), rows.map((r) => r.id));
    const moi = new Map(rows.map((r) => [r.id, r]));
    for (const p of s.people) {
      const r = moi.get(p.id), n = `${o}, người ${p.id}`; nguoi++; if (!r) { ghi('Thiếu người', n, p.id, null); continue; }
      for (const k of [...s.codes, ...s.columns]) ghi(`Cột ${k}`, n, gia(p.values[k]), gia(r.values[k]));
      ghi('Ký hiệu từng ngày', n, xep(p.marks), xep(r.marks)); ghi('Ghi chú', n, p.notes, Object.keys(r.notes).sort()); ghi('Ngày thuộc khoa', n, p.member, r.member); ghi('Số cảnh báo', n, p.warnings, r.warnings.length); ghi('Nghỉ bù còn nhập được', n, xep(p.rest), xep(r.rest));
    }
  }
} finally { await mo.close(); }
console.log(`Đã so ${so.toLocaleString('vi-VN')} ô của ${cu.sheets.length} bảng, ${nguoi} lượt người.`);
console.log(`Thời gian tính một bảng: bản cũ trung bình ${(cu.ms / cu.sheets.length).toFixed(0)} ms, bản mới trung bình ${(ms / cu.sheets.length).toFixed(0)} ms, lâu nhất ${lau.toFixed(0)} ms.`);
for (const [k, l] of lech) console.log(`LỆCH ${k}: ${l.length} chỗ\n  ${l.slice(0, 5).join('\n  ').slice(0, 1500)}`);
console.log(lech.size ? 'KHÔNG KHỚP' : 'Khớp hoàn toàn'); process.exitCode = lech.size ? 1 : 0;
