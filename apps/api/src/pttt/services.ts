/** Danh mục dịch vụ PT/TT và giá theo ngày áp dụng: tra cứu, sửa, nhập từ Excel. */
import type { FastifyInstance } from 'fastify';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { Day, PtttServiceInput, PtttServiceQuery, ValuesQuery, type GridValues, type PtttImport, type PtttServiceDetail, type PtttServiceItem, type PtttServiceName, type PtttServicePage } from '@qlbs/contracts';
import { PTTT_CLASSES, PTTT_SERVICE_COLUMNS, foldKey, groupText, parseClass, parseDong, parseGroup, sectionName } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { ptttPrices as g, ptttServices as d } from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { at, gridCols, gridOrder, gridValues, gridWhere } from '../lib/grid.ts';
import { cellText } from '../lib/sheet.ts';
import { dmy, has, today } from '../lib/text.ts';

const MOST = 20_000, CHUNK = 1000, vn = (n: number) => n.toLocaleString('vi-VN'), has1 = at('pttt_services');
/** Giá có hiệu lực vào ngày đó; chưa có giá thì là 0. */
const priceOn = (col: 'request' | 'hospital', day: string) => sql<number>`coalesce((select ${sql.raw(`x.${col}`)} from pttt_prices x where x.service_id = pttt_services.id and x.from_day <= ${day}::date order by x.from_day desc limit 1), 0)`;
const cols = (day: string) => gridCols(PTTT_SERVICE_COLUMNS, { ...Object.fromEntries(['hh', 'code', 'name', 'klass', 'pending', 'active', 'section', 'depts'].map((k) => [k, has1(k)])), request: priceOn('request', day), hospital: priceOn('hospital', day) });
const pick = (day: string) => ({ d, request: priceOn('request', day).mapWith(Number), hospital: priceOn('hospital', day).mapWith(Number) });
type Row = { d: typeof d.$inferSelect; request: number; hospital: number };
const show = ({ d: x, request, hospital }: Row): PtttServiceItem => ({ id: x.id, hh: x.hh, code: x.code, name: x.name, groupName: x.groupName, section: x.section, depts: x.depts, klass: x.klass, pending: x.pending, active: x.active, request, hospital, updatedAt: x.updatedAt.toISOString() });
const where = (q: PtttServiceQuery, day: string, skip = '') => and(q.off ? undefined : eq(d.active, true), has(d.search, q.q), gridWhere(cols(day), q.filter, skip));

/** Dịch vụ kèm giá có hiệu lực vào ngày thực hiện. */
export async function serviceOn(tx: Tx, id: number, day: string) { const [x] = await tx.select(pick(day)).from(d).where(eq(d.id, id)); if (!x) throw new AppError(400, 'Dịch vụ không còn trong danh mục', { serviceId: 'Chọn lại dịch vụ' }); return { ...x.d, request: x.request, hospital: x.hospital }; }
async function putPrices(tx: Tx, rows: { serviceId: number; request: number; hospital: number }[], fromDay: string, by: number) {
  for (let i = 0; i < rows.length; i += CHUNK) await tx.insert(g).values(rows.slice(i, i + CHUNK).map((x) => ({ ...x, fromDay, createdBy: by }))).onConflictDoUpdate({ target: [g.serviceId, g.fromDay], set: { request: sql`excluded.request`, hospital: sql`excluded.hospital`, createdBy: by } });
}

interface Line { hh: string; code: string; name: string; groupName: string; section: string; depts: number | null; request: number; hospital: number; klass?: string; pending?: string }
/** Đọc trang DanhMuc và trang LoaiPTTT nếu có. Các trang khác, kể cả danh sách nhân viên, không được đọc tới. */
export async function readServices(body: Buffer): Promise<{ rows: Line[]; errors: PtttImport['errors'] }> {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(body as unknown as ArrayBuffer).catch(() => { throw new AppError(400, 'Không đọc được tệp. Hãy lưu lại dạng .xlsx rồi thử lại.'); });
  const sheet = (name: string) => wb.worksheets.find((s) => foldKey(s.name).replace(/ /g, '') === name), main = sheet('danhmuc'), kinds = sheet('loaipttt'); if (!main) throw new AppError(400, 'Tệp không có trang DanhMuc');
  for (const s of [main, kinds]) if (s && s.rowCount > MOST) throw new AppError(400, `Mỗi lần nhập tối đa ${vn(MOST)} dòng`);
  const heads = (s: ExcelJS.Worksheet, want: string[]) => { const m = new Map<string, number>(); s.getRow(1).eachCell((x, n) => { m.set(foldKey(cellText(x.value)), n); }); const miss = want.filter((w) => !m.has(foldKey(w))); if (miss.length) throw new AppError(400, `Trang ${s.name} thiếu cột: ${miss.join(', ')}`); return want.map((w) => m.get(foldKey(w))!); };
  const errors: PtttImport['errors'] = [], rows = new Map<string, Line>(), bad = (row: number, text: string) => { errors.push({ row, text }); }, read = (s: ExcelJS.Worksheet, i: number, l: number[]) => l.map((n) => cellText(s.getRow(i).getCell(n).value).normalize('NFC').trim());
  const top = heads(main, ['Mã HH', 'Mã DV', 'Tên dịch vụ', 'Giá yêu cầu', 'Viện phí', 'Nhóm']);
  // Hai cột riêng là tuỳ chọn: có thì lấy theo cột riêng, không thì tách từ cột Nhóm.
  const has2 = (name: string) => { let n = 0; main.getRow(1).eachCell((x, i) => { if (foldKey(cellText(x.value)) === foldKey(name)) n = i; }); return n; }, atSection = has2('Mục'), atDepts = has2('Số khoa');
  const split = (i: number, raw: string) => { const g = parseGroup(raw), [a, b] = read(main, i, [atSection || 1, atDepts || 1]) as [string, string], k = parseGroup(b).depts ?? (b === '1' ? 1 : b === '2' ? 2 : null); return { section: atSection ? parseGroup(a).section : g.section, depts: atDepts ? k : g.depts, wrong: atSection && a && !parseGroup(a).section ? `Không nhận ra mục "${a}"` : atDepts && b && !k ? 'Số khoa chỉ ghi 1 hoặc 2' : '' }; };
  for (let i = 2; i <= main.rowCount; i++) {
    const [hh, code, name, a, b, groupName] = read(main, i, top) as [string, string, string, string, string, string]; if (!hh && !code && !name) continue; const request = parseDong(a), hospital = parseDong(b), { wrong, ...g } = split(i, groupName);
    if (!hh || !code || !name) bad(i, 'Thiếu mã HH, mã DV hoặc tên'); else if (hh.length > 30 || code.length > 50 || name.length > 1000 || groupName.length > 100) bad(i, 'Có ô quá dài'); else if (request === null || hospital === null) bad(i, 'Giá không phải số đồng nguyên'); else if (wrong) bad(i, wrong); else if (rows.has(hh)) bad(i, `Mã HH ${hh} lặp lại trong tệp`); else rows.set(hh, { hh, code, name, ...g, groupName: groupText(g.section, g.depts) || groupName, request, hospital });
  }
  if (kinds) {
    // Đã có trang loại thì trang đó là đủ: mã không nằm trong trang nghĩa là không có loại.
    for (const x of rows.values()) Object.assign(x, { klass: '', pending: '' }); const l = heads(kinds, ['Mã HH', 'Loại PT/TT', 'Chờ KHTH xác nhận']);
    for (let i = 2; i <= kinds.rowCount; i++) { const [hh, k, pending] = read(kinds, i, l) as [string, string, string]; if (!hh) continue; const x = rows.get(hh), klass = parseClass(k); if (!x) bad(i, `Trang LoaiPTTT: mã HH ${hh} không có trong DanhMuc`); else if (klass === null) bad(i, 'Trang LoaiPTTT: không nhận ra loại PT/TT'); else Object.assign(x, { klass, pending: pending.slice(0, 500) }); }
  }
  if (!rows.size && !errors.length) throw new AppError(400, 'Trang DanhMuc không có dòng dữ liệu'); return { rows: [...rows.values()], errors };
}

export function registerPtttServices(app: FastifyInstance, db: Db) {
  const see = { preHandler: need('pttt.view', 'pttt.entry', 'pttt.setup') }, edit = { preHandler: need('pttt.setup') };
  app.get('/api/pttt/services', see, async (req): Promise<PtttServicePage> => {
    const q = parse(PtttServiceQuery, req.query), day = q.day ?? today(), w = where(q, day);
    const [rows, [n]] = await Promise.all([db.select(pick(day)).from(d).where(w).orderBy(...gridOrder(cols(day), q.order, [sql`${d.name}`, sql`${d.id}`])).limit(q.pageSize).offset((q.page - 1) * q.pageSize), db.select({ n: count() }).from(d).where(w)]);
    return { items: rows.map(show), total: n!.n, page: q.page, pageSize: q.pageSize };
  });
  app.get('/api/pttt/services/values', see, async (req): Promise<GridValues> => { const v = parse(ValuesQuery, req.query), q = parse(PtttServiceQuery, req.query), day = q.day ?? today(); return gridValues(cols(day), v.col, v.find, (sel) => db.select(sel).from(d), where(q, day, v.col)); });
  /** Ô chọn dịch vụ trên phiếu: vài chục mục khớp nhất, kèm giá vào ngày thực hiện. `id` để lấy lại giá của mục đang chọn. */
  app.get('/api/pttt/services/names', see, async (req): Promise<PtttServiceName[]> => {
    const q = parse(PtttServiceQuery, req.query), { id } = parse(z.object({ id: z.coerce.number().int().positive().optional().catch(undefined) }), req.query), day = q.day ?? today();
    return (await db.select(pick(day)).from(d).where(id ? eq(d.id, id) : and(eq(d.active, true), has(d.search, q.q))).orderBy(asc(d.name), asc(d.id)).limit(40)).map((x) => { const { active: _a, updatedAt: _u, ...y } = show(x); return y; });
  });
  app.get('/api/pttt/services/:id', see, async (req): Promise<PtttServiceDetail> => {
    const id = idOf(req), [x] = await db.select(pick(today())).from(d).where(eq(d.id, id)); if (!x) throw new AppError(404, 'Không tìm thấy dịch vụ này');
    const prices = await db.select().from(g).where(eq(g.serviceId, id)).orderBy(desc(g.fromDay)).limit(100); return { ...show(x), prices: prices.map((p) => ({ fromDay: p.fromDay, request: p.request, hospital: p.hospital })) };
  });
  const facts = (x: { hh: string; code: string; name: string; groupName: string; section: string; depts: number | null; klass: string; pending: string; active: boolean; request: number; hospital: number }) => ({ 'Mã HH': x.hh, 'Mã DV': x.code, 'Tên': x.name, 'Mục': sectionName(x.section), 'Số khoa làm': x.depts ? `DVKT ${x.depts} khoa` : 'Chưa ghi', 'Loại PT/TT': PTTT_CLASSES[x.klass] ?? '', 'Chờ xác nhận loại': x.pending, 'Đang dùng': x.active ? 'Có' : 'Không', 'Giá yêu cầu': vn(x.request), 'Viện phí': vn(x.hospital) });
  const save = async (tx: Tx, id: number | null, y: PtttServiceInput) => {
    const { updatedAt: _u, request: _r, hospital: _h, fromDay: _f, ...v } = y, [same] = await tx.select({ id: d.id }).from(d).where(eq(d.hh, y.hh)); if (same && same.id !== id) throw new AppError(409, `Mã HH ${y.hh} đã có`, { hh: 'Mã này đã có' });
    const [x] = id ? await tx.update(d).set({ ...v, updatedAt: new Date() }).where(eq(d.id, id)).returning({ id: d.id }) : await tx.insert(d).values(v).onConflictDoNothing().returning({ id: d.id }); if (!x) throw new AppError(409, `Mã HH ${y.hh} đã có`, { hh: 'Mã này đã có' }); return x.id;
  };
  app.post('/api/pttt/services', edit, async (req, reply) => {
    const y = parse(PtttServiceInput, req.body);
    const id = await db.transaction(async (tx) => { const n = await save(tx, null, y); await putPrices(tx, [{ serviceId: n, request: y.request, hospital: y.hospital }], y.fromDay, sessionOf(req).me.id); await record(tx, req, { area: 'pttt', action: 'CREATE', entity: 'pttt-service', entityId: n, summary: `Thêm dịch vụ ${y.code} ${y.name}`, after: facts(y) }); return n; });
    return reply.status(201).send({ id, message: `Đã thêm ${y.code}` });
  });
  app.put('/api/pttt/services/:id', edit, async (req) => {
    const id = idOf(req), y = parse(PtttServiceInput, req.body);
    await db.transaction(async (tx) => {
      const [lock] = await tx.select().from(d).where(eq(d.id, id)).for('update'); if (!lock) throw new AppError(404, 'Không tìm thấy dịch vụ này'); assertFresh(lock, y.updatedAt);
      const old = await serviceOn(tx, id, y.fromDay), df = diff(facts(old), facts(y)); if (!df.changed) return; const price = old.request !== y.request || old.hospital !== y.hospital;
      await save(tx, id, y); if (price) await putPrices(tx, [{ serviceId: id, request: y.request, hospital: y.hospital }], y.fromDay, sessionOf(req).me.id);
      await record(tx, req, { area: 'pttt', action: 'UPDATE', entity: 'pttt-service', entityId: id, summary: `Sửa dịch vụ ${y.code}${price ? `, giá áp dụng từ ${dmy(y.fromDay)}` : ''}`, before: df.before, after: df.after });
    }); return { message: 'Đã lưu' };
  });
  /** Mã không có trong tệp thì giữ nguyên. Còn dòng lỗi thì không ghi gì. */
  app.post('/api/pttt/services/import', { ...edit, bodyLimit: 12 * 1_048_576 }, async (req): Promise<PtttImport> => {
    const { save: go, day } = parse(z.object({ save: z.enum(['0', '1']).default('0'), day: Day }), req.query); if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Chọn tệp Excel .xlsx'); const { rows, errors } = await readServices(req.body);
    const out: PtttImport = { message: '', add: 0, price: 0, info: 0, same: 0, errors: errors.slice(0, 200) };
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('pttt:services'))`); const old = new Map((await tx.select(pick(day)).from(d)).map((x) => [x.d.hh, x])), info: Line[] = [], price: Line[] = [];
      for (const x of rows) {
        const o = old.get(x.hh); if (!o) { out.add++; info.push(x); price.push(x); continue; }
        const a = o.d.code !== x.code || o.d.name !== x.name || o.d.section !== x.section || o.d.depts !== x.depts || (!x.section && !x.depts && o.d.groupName !== x.groupName) || (x.klass !== undefined && (o.d.klass !== x.klass || o.d.pending !== x.pending)), b = o.request !== x.request || o.hospital !== x.hospital; if (a) { out.info++; info.push(x); } if (b) { out.price++; price.push(x); } if (!a && !b) out.same++;
      }
      if (go !== '1') return; if (errors.length) throw new AppError(400, `Còn ${vn(errors.length)} dòng lỗi nên chưa lưu gì. Hãy sửa tệp rồi thử lại.`); if (!info.length && !price.length) throw new AppError(400, 'Không có gì thay đổi so với danh mục đang dùng');
      for (let i = 0; i < info.length; i += CHUNK) await tx.insert(d).values(info.slice(i, i + CHUNK).map((x) => ({ hh: x.hh, code: x.code, name: x.name, groupName: x.groupName, section: x.section, depts: x.depts, klass: x.klass ?? old.get(x.hh)?.d.klass ?? '', pending: x.pending ?? old.get(x.hh)?.d.pending ?? '' }))).onConflictDoUpdate({ target: d.hh, set: { code: sql`excluded.code`, name: sql`excluded.name`, groupName: sql`excluded.group_name`, section: sql`excluded.section`, depts: sql`excluded.depts`, klass: sql`excluded.klass`, pending: sql`excluded.pending`, updatedAt: new Date() } });
      for (let i = 0; i < price.length; i += CHUNK) { const part = price.slice(i, i + CHUNK), ids = new Map((await tx.select({ id: d.id, hh: d.hh }).from(d).where(inArray(d.hh, part.map((x) => x.hh)))).map((x) => [x.hh, x.id])); await putPrices(tx, part.map((x) => ({ serviceId: ids.get(x.hh)!, request: x.request, hospital: x.hospital })), day, sessionOf(req).me.id); }
      await record(tx, req, { area: 'pttt', action: 'IMPORT', entity: 'pttt-service', summary: `Nhập danh mục PT/TT: thêm ${vn(out.add)}, đổi giá ${vn(out.price)} từ ${dmy(day)}, sửa thông tin ${vn(out.info)}` });
    });
    const text = `thêm ${vn(out.add)}, đổi giá ${vn(out.price)}, sửa thông tin ${vn(out.info)} dịch vụ`; out.message = go === '1' ? `Đã ${text}` : errors.length ? `${vn(errors.length)} dòng cần sửa` : `Sẽ ${text}`; return out;
  });
}
