/** Nhập tệp cảnh báo BHYT xuất từ HIS: nhiều trang tính, tự nhận cột, gom các dòng cùng lượt khám. */
import type { FastifyInstance } from 'fastify';
import { and, eq, inArray } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { z } from 'zod';
import { ImportSheets, type ClaimImport } from '@qlbs/contracts';
import { claimKey, mapClaimColumns, type ClaimField, type ClaimMap } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { claimBatches as b, claimIssues as ci, claims as c, claimSheets as cs, people as p } from '../db/schema/index.ts';
import { AppError, parse } from '../lib/errors.ts';
import { notify } from '../lib/notices.ts';
import { cellText } from '../lib/sheet.ts';
import { plain } from '../lib/text.ts';
import { fixers } from './claims.ts';

const LIMIT = 15 * 1_048_576, MAX = 20_000, vn = (n: number) => n.toLocaleString('vi-VN');
/** Tệp HIS đặt tiền tố trước tên thẻ (x:workbook) nên bộ đọc không thấy trang tính: bỏ tiền tố rồi đọc lại. */
async function open(buf: Buffer): Promise<ExcelJS.Workbook> {
  const read = async (x: Buffer) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x as unknown as ArrayBuffer); if (!wb.worksheets.length) throw new Error('trống'); return wb; };
  try { return await read(buf); } catch { /* thử cách hai */ }
  try {
    const zip = await JSZip.loadAsync(buf); let total = 0;
    for (const f of Object.values(zip.files)) { if (f.dir || !/^(xl\/.*|docProps\/app)\.xml$/.test(f.name)) continue; const xml = await f.async('string'); if ((total += xml.length) > 200_000_000) throw new Error('quá lớn'); zip.file(f.name, xml.replace(/^\uFEFF/, '').replace(/<(\/?)[A-Za-z0-9_]+:/g, '<$1').replace(/\sxmlns:(?!r=)[A-Za-z0-9_]+="[^"]*"/g, '')); }
    return await read(await zip.generateAsync({ type: 'nodebuffer' }));
  } catch { throw new AppError(400, 'Không đọc được tệp. Hãy chọn tệp Excel .xlsx xuất từ HIS.'); }
}
function rowsOf(ws: ExcelJS.Worksheet) {
  const all: string[][] = []; ws.eachRow({ includeEmpty: false }, (r) => { const l: string[] = []; for (let i = 1; i <= Math.max(r.cellCount, 1); i++) l.push(cellText(r.getCell(i).value).trim()); all.push(l); });
  return { headers: (all[0] ?? []).map((h, i) => h || `Cột ${i + 1}`), rows: all.slice(1).filter((r) => r.some(Boolean)) };
}
type Line = Record<ClaimField, string>;
const EMPTY: Line = { code: '', error: '', detail: '', drugCode: '', substance: '', drugName: '', dxHave: '', dxRule: '', doctor: '', unit: '' };

export function registerClaimImport(app: FastifyInstance, db: Db) {
  const Query = z.object({ name: z.string().trim().max(200).default('Tệp BHYT.xlsx'), batch: z.coerce.number().int().positive().optional(), title: z.string().trim().max(200).default(''), save: z.enum(['0', '1']).default('0'), sheets: z.string().max(20_000).optional() });
  app.post('/api/claims/import', { preHandler: need('claim.run'), bodyLimit: LIMIT }, async (req): Promise<ClaimImport> => {
    const q = parse(Query, req.query), { me } = sessionOf(req); if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Chọn tệp Excel .xlsx');
    let raw: unknown; try { raw = q.sheets ? JSON.parse(q.sheets) : null; } catch { throw new AppError(400, 'Yêu cầu chưa đúng'); }
    const picked = raw ? parse(ImportSheets, raw) : null, wb = await open(req.body), saved = new Map((await db.select().from(cs)).map((x) => [x.name, x.map])), anyMap = [...saved.values()].at(-1);
    const list = wb.worksheets.map((ws) => { const { headers, rows } = rowsOf(ws), mine = picked?.find((x) => x.name === ws.name), map = mine ? mine.map as ClaimMap : mapClaimColumns(headers, saved.get(ws.name) ?? anyMap); return { name: ws.name, headers, rows, map, on: !!mine }; });
    // Lần đầu mở tệp: chọn sẵn các trang đã dùng lần trước; chưa có thì mọi trang có cột mã lượt khám.
    if (!picked) { const known = list.filter((x) => saved.has(x.name) && x.map.code); for (const x of known.length ? known : list.filter((y) => y.map.code && y.rows.length)) x.on = true; }
    const out: ClaimImport = { message: '', batchId: q.batch ?? null, fileName: q.name, sheets: [], claims: 0, issues: 0, auto: 0 };

    await db.transaction(async (tx) => {
      const had = new Set<string>(), mine = new Map<string, typeof c.$inferSelect>();
      if (q.batch) {
        const [x] = await tx.select().from(b).where(eq(b.id, q.batch)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy đợt này');
        for (const r of await tx.select({ c, i: ci }).from(c).innerJoin(ci, eq(ci.claimId, c.id)).where(eq(c.batchId, q.batch))) { had.add(claimKey({ ...r.i, code: r.c.code })); mine.set(r.c.code.toUpperCase(), r.c); }
      }
      const add = new Map<string, { code: string; doctor: string; unit: string; lines: (Line & { sheet: string })[] }>(); let total = 0;
      for (const s of list) {
        const cols = (Object.entries(s.map) as [ClaimField, string | undefined][]).filter(([, h]) => h).map(([f, h]) => [f, s.headers.indexOf(h!)] as const).filter(([, i]) => i >= 0), info = { add: 0, same: 0, bad: 0 }, sample: Record<string, string>[] = [];
        if (s.on && !cols.some(([f]) => f === 'code')) { if (q.save === '1') throw new AppError(400, `Trang ${s.name}: chưa chọn cột mã lượt khám`); }
        else if (s.on) for (const r of s.rows) {
          if (++total > MAX) throw new AppError(400, `Mỗi lần nhập tối đa ${vn(MAX)} dòng. Hãy bỏ chọn bớt trang tính.`);
          const l = { ...EMPTY }; for (const [f, i] of cols) l[f] = (r[i] ?? '').normalize('NFC').slice(0, 4000); if (!l.code) { info.bad++; continue; }
          const k = claimKey(l); if (had.has(k)) { info.same++; continue; } had.add(k); info.add++; if (sample.length < 5) sample.push(l);
          const key = l.code.toUpperCase(), x = add.get(key) ?? { code: l.code, doctor: '', unit: '', lines: [] }; x.doctor ||= l.doctor; x.unit ||= l.unit; x.lines.push({ ...l, sheet: s.name }); add.set(key, x);
        }
        out.sheets.push({ name: s.name, headers: s.headers.slice(0, 100), rows: s.rows.length, on: s.on, map: s.map, ...info, sample });
      }
      out.claims = add.size; out.issues = [...add.values()].reduce((n, x) => n + x.lines.length, 0);
      const closed = [...add.keys()].filter((k) => mine.get(k)?.state === 'CLOSED'); if (closed.length) throw new AppError(409, `Đợt này đã đối chiếu xong ${vn(closed.length)} lượt có trong tệp, ví dụ ${mine.get(closed[0]!)!.code}. Hãy nhập vào đợt mới.`);
      // Tệp có tên bác sĩ thì giao luôn, chỉ khi tên khớp đúng một người có quyền sửa lỗi.
      const doctors = new Map<string, number>(); if ([...add.values()].some((x) => x.doctor)) { const ids = [...await fixers(tx, ['claim.fix'])], twice = new Set<string>(); for (const x of ids.length ? await tx.select({ id: p.id, name: p.fullName }).from(p).where(and(inArray(p.id, ids), eq(p.active, true))) : []) { const k = plain(x.name).replace(/\s+/g, ' '); if (doctors.has(k)) twice.add(k); doctors.set(k, x.id); } for (const k of twice) doctors.delete(k); }
      const whose = (d: string) => doctors.get(plain(d).replace(/^(ts|ths|bs|bscki+|bsck[i12]+|pgs|gs|cn)[.\s]+/g, '').replace(/^(bs|ts|ths)[.\s]+/g, '').replace(/\s+/g, ' ').trim()) ?? null; out.auto = [...add.entries()].filter(([k, x]) => !mine.has(k) && whose(x.doctor)).length;
      if (q.save !== '1') { out.message = out.issues ? `Sẽ thêm ${vn(out.claims)} lượt khám, ${vn(out.issues)} dòng lỗi` : list.some((s) => s.on) ? 'Mọi dòng trong tệp đã có ở đợt này' : 'Chọn ít nhất một trang tính'; return; }
      if (!out.issues) throw new AppError(400, 'Không có dòng mới nào để nhập');
      const at = new Date(), used = list.filter((s) => s.on).map((s) => s.name); let id = q.batch;
      if (id) { const [x] = await tx.select().from(b).where(eq(b.id, id)); await tx.update(b).set({ fileName: q.name, sheets: [...new Set([...x!.sheets, ...used])], importedAt: at, updatedAt: at }).where(eq(b.id, id)); }
      else { const [x] = await tx.insert(b).values({ name: q.title || q.name.replace(/\.xlsx?$/i, ''), fileName: q.name, sheets: used, importedAt: at, createdBy: me.id }).returning({ id: b.id }); id = x!.id; }
      const news = [...add].filter(([k]) => !mine.has(k)), ids = new Map([...mine].map(([k, x]) => [k, x.id])), given = new Map<number, number>();
      for (let i = 0; i < news.length; i += 1000) for (const [n, x] of (await tx.insert(c).values(news.slice(i, i + 1000).map(([, x]) => { const who = whose(x.doctor); if (who) given.set(who, (given.get(who) ?? 0) + 1); return { batchId: id!, code: x.code, doctor: x.doctor, unit: x.unit, assigneeId: who, assignedAt: who ? at : null, assignedBy: who ? me.id : null }; })).returning({ id: c.id })).entries()) ids.set(news[i + n]![0], x.id);
      const lines = [...add].flatMap(([k, x]) => x.lines.map((l) => ({ claimId: ids.get(k)!, error: l.error, detail: l.detail, drugCode: l.drugCode, substance: l.substance, drugName: l.drugName, dxHave: l.dxHave, dxRule: l.dxRule, sheet: l.sheet })));
      for (let i = 0; i < lines.length; i += 1000) await tx.insert(ci).values(lines.slice(i, i + 1000));
      // Lượt đã báo sửa xong mà tệp mới còn lỗi khác thì phải làm tiếp.
      const again = [...add.keys()].map((k) => mine.get(k)).filter((x) => x?.state === 'FIXED').map((x) => x!.id); if (again.length) await tx.update(c).set({ state: 'CONFIRMED', fixedAt: null, fixedBy: null, updatedAt: at }).where(inArray(c.id, again));
      for (const s of list.filter((x) => x.on)) await tx.insert(cs).values({ name: s.name, map: s.map, updatedBy: me.id }).onConflictDoUpdate({ target: cs.name, set: { map: s.map, updatedBy: me.id, updatedAt: at } });
      for (const [who, n] of given) await notify(tx, [who], { area: 'claim', title: `Bạn được giao ${vn(n)} lượt BHYT cần sửa`, link: '/bhyt' }, me.id);
      out.batchId = id; out.message = `Đã thêm ${vn(out.claims)} lượt khám, ${vn(out.issues)} dòng lỗi${out.auto ? `; tự giao ${vn(out.auto)} lượt theo tên bác sĩ` : ''}`;
      await record(tx, req, { area: 'claim', action: 'IMPORT', entity: 'claim_batch', entityId: id, summary: `Nhập ${q.name}: ${vn(out.claims)} lượt khám, ${vn(out.issues)} dòng lỗi`, after: { sheets: used } });
    });
    return out;
  });
}
