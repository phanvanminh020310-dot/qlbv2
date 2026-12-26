/** Danh mục mã bệnh ICD-10: tra cứu, sửa, nhập từ Excel. */
import type { FastifyInstance } from 'fastify';
import { and, asc, count, eq, exists, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { IcdInput, IcdQuery, ValuesQuery, type GridValues, type IcdImport, type IcdItem, type IcdPage } from '@qlbs/contracts';
import { ICD_CHAPTERS, ICD_COLUMNS, icdKey, parseIcd } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { icdCodes as d } from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { at, gridCols, gridOrder, gridValues, gridWhere } from '../lib/grid.ts';
import { cellText } from '../lib/sheet.ts';
import { has, plain } from '../lib/text.ts';

const SIZE = 50, vn = (n: number) => n.toLocaleString('vi-VN');
const show = (x: typeof d.$inferSelect): IcdItem => ({ id: x.id, code: x.code, name: x.name, chapter: x.chapter, chapterName: x.chapterName, parent: x.parent, marker: x.marker, leaf: x.leaf, active: x.active, updatedAt: x.updatedAt.toISOString() });
/** Mã nào còn mã con thì không phải mã chi tiết cuối cùng. */
const leaves = (tx: Tx, keys: string[]) => { const k = alias(d, 'k'); return keys.length ? tx.update(d).set({ leaf: sql`not ${exists(tx.select({ one: sql`1` }).from(k).where(sql`k.parent = icd_codes.key`))}` }).where(inArray(d.key, keys)) : null; };

const has1 = at('icd_codes'), COLS = gridCols(ICD_COLUMNS, { code: has1('code'), name: has1('name'), parent: has1('parent'), chapterName: has1('chapter_name'), leaf: has1('leaf'), active: has1('active'), updatedAt: has1('updated_at') });
/** Gõ dạng mã thì tìm theo đầu mã; gõ chữ thì tìm trong tên bệnh. */
function icdWhere(q: IcdQuery, skip = '') {
  const key = icdKey(plain(q.q)), code = /^[a-z]\d/i.test(q.q) && key.length === q.q.replace(/[.\s*†]/g, '').length;
  return and(q.off ? undefined : eq(d.active, true), q.chapter ? eq(d.chapter, q.chapter) : undefined, code ? sql`${d.key} like ${`${key}%`}` : has(d.search, q.q), gridWhere(COLS, q.filter, skip));
}

export function registerIcd(app: FastifyInstance, db: Db) {
  const see = { preHandler: need('claim.fix', 'claim.run', 'icd.edit') }, edit = { preHandler: need('icd.edit') };
  app.get('/api/icd', see, async (req): Promise<IcdPage> => {
    const q = parse(IcdQuery, req.query), where = icdWhere(q);
    const [rows, [n]] = await Promise.all([db.select().from(d).where(where).orderBy(...gridOrder(COLS, q.order, [sql`${d.key}`])).limit(q.pageSize).offset((q.page - 1) * q.pageSize), db.select({ n: count() }).from(d).where(where)]);
    return { items: rows.map(show), total: n!.n, page: q.page, pageSize: q.pageSize, chapters: ICD_CHAPTERS.map(({ code: c, name }) => ({ code: c, name })) };
  });
  app.get('/api/icd/values', see, async (req): Promise<GridValues> => { const v = parse(ValuesQuery, req.query); return gridValues(COLS, v.col, v.find, (sel) => db.select(sel).from(d), icdWhere(parse(IcdQuery, req.query), v.col)); });
  app.get('/api/icd/:id', see, async (req) => { const [x] = await db.select().from(d).where(eq(d.id, idOf(req))); if (!x) throw new AppError(404, 'Không tìm thấy mã bệnh này'); const kids = await db.select().from(d).where(eq(d.parent, x.key)).orderBy(asc(d.key)).limit(200); return { ...show(x), kids: kids.map((k) => ({ code: k.code, name: k.name, id: k.id })) }; });
  const shape = (raw: string) => { const x = parseIcd(raw); if (!x) throw new AppError(400, 'Mã bệnh chưa đúng dạng', { code: 'Mã dạng A00, I10 hoặc E11.9' }); return x; };
  app.post('/api/icd', edit, async (req, reply) => {
    const { updatedAt: _u, ...y } = parse(IcdInput, req.body), x = shape(y.code);
    const id = await db.transaction(async (tx) => { const [r] = await tx.insert(d).values({ ...x, name: y.name, active: y.active }).onConflictDoNothing().returning({ id: d.id }); if (!r) throw new AppError(409, `Mã ${x.code} đã có`, { code: 'Mã này đã có' }); await leaves(tx, [x.key, x.parent].filter(Boolean)); await record(tx, req, { area: 'claim', action: 'CREATE', entity: 'icd', entityId: r.id, summary: `Thêm mã bệnh ${x.code} ${y.name}` }); return r.id; });
    return reply.status(201).send({ id, message: `Đã thêm mã ${x.code}` });
  });
  app.put('/api/icd/:id', edit, async (req) => {
    const id = idOf(req), { updatedAt, ...y } = parse(IcdInput, req.body), x = shape(y.code);
    await db.transaction(async (tx) => {
      const [old] = await tx.select().from(d).where(eq(d.id, id)).for('update'); if (!old) throw new AppError(404, 'Không tìm thấy mã bệnh này'); assertFresh(old, updatedAt); if (old.key !== x.key) throw new AppError(400, 'Không đổi được mã. Hãy ngừng dùng mã này và thêm mã mới.', { code: 'Không đổi được mã' });
      const df = diff({ code: old.code, name: old.name, active: old.active }, { ...y, code: x.code }); if (!df.changed) return; await tx.update(d).set({ code: x.code, marker: x.marker, name: y.name, active: y.active, updatedAt: new Date() }).where(eq(d.id, id)); await record(tx, req, { area: 'claim', action: 'UPDATE', entity: 'icd', entityId: id, summary: `Sửa mã bệnh ${x.code}`, before: df.before, after: df.after });
    }); return { message: 'Đã lưu' };
  });
  app.post('/api/icd/import', { ...edit, bodyLimit: 12 * 1_048_576 }, async (req): Promise<IcdImport> => {
    const { save } = parse(z.object({ save: z.enum(['0', '1']).default('0') }), req.query); if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Chọn tệp Excel .xlsx'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(req.body as unknown as ArrayBuffer).catch(() => { throw new AppError(400, 'Không đọc được tệp. Hãy lưu lại dạng .xlsx rồi thử lại.'); });
    const ws = wb.worksheets[0]; if (!ws) throw new AppError(400, 'Tệp không có trang tính nào'); if (ws.rowCount > 30_000) throw new AppError(400, 'Mỗi lần nhập tối đa 30.000 mã');
    const word = (v: ExcelJS.CellValue) => plain(cellText(v)).replace(/[_\s]+/g, ' ').trim(); let top = 0, cc = 0, cn = 0; for (let i = 1; i <= Math.min(15, ws.rowCount) && !top; i++) { let a = 0, b = 0; ws.getRow(i).eachCell((x, n) => { const w = word(x.value); if (['ma benh', 'ma icd', 'ma icd10', 'ma icd-10', 'ma'].includes(w)) a ||= n; if (['ten benh', 'ten', 'ten tieng viet'].includes(w)) b ||= n; }); if (a && b) { top = i; cc = a; cn = b; } } if (!top) throw new AppError(400, 'Không thấy cột Mã bệnh và Tên bệnh trong tệp');
    const out: IcdImport = { message: '', add: 0, change: 0, same: 0, errors: [] }, rows = new Map<string, NonNullable<ReturnType<typeof parseIcd>> & { name: string }>();
    for (let i = top + 1; i <= ws.rowCount; i++) { const r = ws.getRow(i), c = cellText(r.getCell(cc).value), name = cellText(r.getCell(cn).value).normalize('NFC').slice(0, 500); if (!c && !name) continue; const x = parseIcd(c), bad = !x ? `Mã "${c}" chưa đúng dạng` : !name ? 'Thiếu tên bệnh' : rows.has(x.key) ? `Mã ${x.code} lặp lại trong tệp` : ''; if (bad) { if (out.errors.length < 200) out.errors.push({ row: i, text: bad }); } else rows.set(x!.key, { ...x!, name }); }
    await db.transaction(async (tx) => {
      const old = new Map((await tx.select({ key: d.key, code: d.code, name: d.name }).from(d)).map((x) => [x.key, x])), change = [...rows.values()].filter((x) => { const o = old.get(x.key); if (!o) out.add++; else if (o.name === x.name && o.code === x.code) { out.same++; return false; } else out.change++; return true; });
      if (save !== '1') return; if (out.errors.length) throw new AppError(400, `Còn ${out.errors.length} dòng lỗi nên chưa lưu gì. Hãy sửa tệp rồi thử lại.`); if (!change.length) throw new AppError(400, 'Không có gì thay đổi so với danh mục đang dùng');
      for (let i = 0; i < change.length; i += 1000) await tx.insert(d).values(change.slice(i, i + 1000)).onConflictDoUpdate({ target: d.key, set: { code: sql`excluded.code`, name: sql`excluded.name`, marker: sql`excluded.marker`, updatedAt: new Date() } });
      const near = [...new Set(change.flatMap((x) => [x.key, x.parent]).filter(Boolean))]; for (let i = 0; i < near.length; i += 5000) await leaves(tx, near.slice(i, i + 5000)); await record(tx, req, { area: 'claim', action: 'IMPORT', entity: 'icd', summary: `Nhập danh mục ICD-10: thêm ${vn(out.add)}, sửa ${vn(out.change)}` });
    });
    out.message = save === '1' ? `Đã thêm ${vn(out.add)}, sửa ${vn(out.change)} mã` : out.errors.length ? `${vn(out.errors.length)} dòng cần sửa` : `Sẽ thêm ${vn(out.add)}, sửa ${vn(out.change)} mã`; return out;
  });
}
