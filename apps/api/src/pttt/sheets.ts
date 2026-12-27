/** Nhập danh sách theo yêu cầu khoa gửi hằng tháng: mỗi dòng một ca, tiền chia lấy đúng số khoa ghi, tên người theo từng vị trí. */
import type { FastifyInstance } from 'fastify';
import { and, eq, isNull, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { PtttSheetImport } from '@qlbs/contracts';
import { PTTT_ROLES, foldKey, parseDong } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { people as p, ptttSheetRows as l, ptttSheets as s, units as u } from '../db/schema/index.ts';
import { AppError, parse } from '../lib/errors.ts';
import { canIn } from '../lib/reach.ts';
import { cellText } from '../lib/sheet.ts';
import { sendFile } from '../print/pdf.ts';
import { nameKey } from './summary.ts';

const MOST = 20_000, CHUNK = 500, vn = (n: number) => n.toLocaleString('vi-VN'), mmyy = (v: string) => `${v.slice(5)}/${v.slice(0, 4)}`;
/** Cột của tệp; sáu cột cuối là họ tên theo thứ tự PTTT_ROLES. */
const HEADS = ['Khoa', 'Tháng', 'Nhóm kỹ thuật', 'Mã BN', 'Người bệnh', 'Dịch vụ', 'Tiền chia', 'Khoa chính', 'Khoa phối hợp', 'Cách chia', ...PTTT_ROLES] as const, NEED = ['Khoa', 'Tháng', 'Nhóm kỹ thuật', 'Tiền chia'];
const monthOf = (v: string) => { const a = /^(\d{4})-(\d{1,2})(?:-\d{2})?$/.exec(v), b = /^(\d{1,2})[/.-](\d{4})$/.exec(v), y = a?.[1] ?? b?.[2], n = Number(a?.[2] ?? b?.[1]); return y && n >= 1 && n <= 12 ? `${y}-${String(n).padStart(2, '0')}` : null; };
interface Line { unitId: number; month: string; groupName: string; kcb: string; patient: string; service: string; base: number; mainUnitId: number; partnerUnitId: number | null; method: 'CHI_TIET' | 'QUY'; team: { personId: number | null; name: string }[] }

async function read(db: Pick<Db, 'select'>, body: Buffer) {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(body as unknown as ArrayBuffer).catch(() => { throw new AppError(400, 'Không đọc được tệp. Hãy lưu lại dạng .xlsx rồi thử lại.'); });
  const ws = wb.worksheets.find((x) => x.state === 'visible'); if (!ws) throw new AppError(400, 'Tệp không có trang nào'); if (ws.rowCount > MOST) throw new AppError(400, `Mỗi lần nhập tối đa ${vn(MOST)} dòng`);
  const at = new Map<string, number>(); ws.getRow(1).eachCell((x, n) => { at.set(foldKey(cellText(x.value)), n); }); const miss = NEED.filter((x) => !at.has(foldKey(x))); if (miss.length) throw new AppError(400, `Dòng đầu của trang ${ws.name} thiếu cột: ${miss.join(', ')}. Hãy dùng tệp mẫu.`);
  const units = new Map<string, number>(), names = new Map<number, string>(); for (const x of await db.select({ id: u.id, code: u.code, name: u.name }).from(u).where(isNull(u.deletedAt))) { units.set(foldKey(x.code), x.id); names.set(x.id, x.name); if (!units.has(foldKey(x.name))) units.set(foldKey(x.name), x.id); }
  const exact = new Map<string, number[]>(), loose = new Map<string, string>(); for (const x of await db.select({ id: p.id, name: p.fullName }).from(p).where(and(eq(p.active, true), isNull(p.deletedAt)))) { const k = nameKey(x.name); exact.set(k, [...(exact.get(k) ?? []), x.id]); loose.set(foldKey(x.name), x.name); }
  const lines: Line[] = [], errors: PtttSheetImport['errors'] = [], unknown = new Map<string, { name: string; count: number; why: string }>();
  for (let i = 2; i <= ws.rowCount; i++) {
    const row = ws.getRow(i), g = (h: string) => { const n = at.get(foldKey(h)); return n ? cellText(row.getCell(n).value).normalize('NFC').replace(/\s+/g, ' ').trim() : ''; }, bad = (text: string) => { errors.push({ row: i, text }); }; if (HEADS.every((h) => !g(h))) continue;
    const unitId = units.get(foldKey(g('Khoa'))), month = monthOf(g('Tháng')), groupName = g('Nhóm kỹ thuật'), base = parseDong(g('Tiền chia')), main = g('Khoa chính'), partner = g('Khoa phối hợp'), mainUnitId = main ? units.get(foldKey(main)) : unitId, partnerUnitId = partner ? units.get(foldKey(partner)) : null, how = foldKey(g('Cách chia'));
    if (!unitId) { bad(g('Khoa') ? `Không có khoa "${g('Khoa')}" trong danh mục đơn vị` : 'Thiếu khoa'); continue; } if (!month) { bad('Tháng ghi dạng 11/2026'); continue; } if (!groupName || groupName.length > 100) { bad('Thiếu nhóm kỹ thuật, hoặc tên nhóm quá 100 chữ'); continue; }
    if (!base) { bad('Tiền chia phải là số đồng nguyên lớn hơn 0'); continue; } if (!mainUnitId || partnerUnitId === undefined) { bad(`Không có khoa "${mainUnitId ? partner : main}" trong danh mục đơn vị`); continue; } if (partnerUnitId === mainUnitId) { bad('Khoa phối hợp trùng khoa chính'); continue; } if (how && !['tung vi tri', 'chuyen quy khoa'].includes(how)) { bad('Cách chia ghi "Từng vị trí" hoặc "Chuyển quỹ khoa"'); continue; }
    const method = how === 'chuyen quy khoa' ? 'QUY' as const : 'CHI_TIET' as const, typed = PTTT_ROLES.map((x) => g(x)); if (typed.slice(method === 'QUY' ? 0 : partnerUnitId ? 6 : 3).some((x) => x)) { bad(method === 'QUY' ? 'Dòng chuyển quỹ khoa thì không ghi tên người' : 'Có người của khoa phối hợp nhưng chưa ghi khoa phối hợp'); continue; } if (typed.some((x) => x.length > 150)) { bad('Có họ tên quá dài'); continue; }
    lines.push({ unitId, month, groupName, kcb: g('Mã BN').slice(0, 50), patient: g('Người bệnh').slice(0, 200), service: g('Dịch vụ').slice(0, 1000), base, mainUnitId, partnerUnitId, method, team: method === 'QUY' ? [] : typed.map((name) => {
      // Chỉ gắn khi đúng một người có tên giống hệt. Trùng tên hay viết khác thì để người dùng xem, không tự ghép.
      if (!name) return { personId: null, name }; const k = nameKey(name), hit = exact.get(k) ?? []; if (hit.length === 1) return { personId: hit[0]!, name }; const near = loose.get(foldKey(name)), w = unknown.get(k) ?? { name, count: 0, why: hit.length ? `Có ${hit.length} người cùng tên` : near ? `Gần giống "${near}"` : 'Không có trong danh sách nhân sự' }; w.count++; unknown.set(k, w); return { personId: null, name };
    }) });
  }
  if (!lines.length && !errors.length) throw new AppError(400, 'Tệp không có dòng số liệu nào'); return { lines, errors, names, unknown: [...unknown.values()].sort((a, b) => b.count - a.count) };
}

export function registerPtttSheets(app: FastifyInstance, db: Db) {
  const edit = { preHandler: need('pttt.entry') };
  app.get('/api/pttt/sheets/template', edit, async (_req, reply) => {
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('SoLieu', { views: [{ state: 'frozen', ySplit: 1 }] }), note = wb.addWorksheet('HuongDan'); ws.addRow([...HEADS]).font = { bold: true }; HEADS.forEach((_, i) => { ws.getColumn(i + 1).width = 20; });
    for (const x of ['Mỗi dòng là một ca. Dòng đầu giữ nguyên tên cột.', 'Khoa: mã hoặc tên khoa gửi số liệu, đúng như danh mục đơn vị. Tháng: dạng 11/2026.', 'Nhóm kỹ thuật: tên cột sẽ hiện trong bảng tổng hợp, ví dụ Siêu âm thai.', 'Tiền chia: số tiền còn lại sau khi trừ vật tư, hao phí.', 'Khoa chính: để trống nếu là chính khoa gửi. Khoa phối hợp: để trống nếu chỉ một khoa làm.', 'Cách chia: để trống hoặc "Từng vị trí"; ghi "Chuyển quỹ khoa" nếu cả phần khối điều trị vào quỹ khoa, khi đó không ghi tên người.', 'Các cột vị trí: ghi đủ họ tên như trong hồ sơ nhân sự. Ba cột sau chỉ dùng khi có khoa phối hợp.', 'Nhập lại một tháng thì số liệu cũ của khoa trong tháng đó được thay toàn bộ.']) note.addRow([x]); note.getColumn(1).width = 110;
    return sendFile(reply, 'xlsx', 'Mẫu nhập số liệu PT-TT', Buffer.from(await wb.xlsx.writeBuffer()));
  });
  /** `save=0` chỉ đọc thử. Còn dòng lỗi thì không ghi gì; lưu thì thay cả bảng của khoa trong tháng. */
  app.post('/api/pttt/sheets/import', { ...edit, bodyLimit: 12 * 1_048_576 }, async (req): Promise<PtttSheetImport> => {
    const { save } = parse(z.object({ save: z.enum(['0', '1']).default('0') }), req.query), { me } = sessionOf(req); if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Chọn tệp Excel .xlsx'); const { lines, errors, names, unknown } = await read(db, req.body);
    const piles = new Map<string, Line[]>(); for (const x of lines) { const k = `${x.month} ${x.unitId}`; piles.set(k, [...(piles.get(k) ?? []), x]); } const banned = [...new Set(lines.map((x) => x.unitId))].filter((x) => !canIn(me, 'pttt.entry', x)); if (banned.length) throw new AppError(403, `Bạn không được nhập số liệu cho ${banned.map((x) => names.get(x)).join(', ')}`);
    const blocks = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('pttt:sheets'))`); const out: PtttSheetImport['blocks'] = [];
      if (save === '1' && errors.length) throw new AppError(400, `Còn ${vn(errors.length)} dòng lỗi nên chưa lưu gì. Hãy sửa tệp rồi thử lại.`);
      for (const [, x] of [...piles].sort(([a], [b]) => a.localeCompare(b))) {
        const { unitId, month } = x[0]!, [old] = await tx.select({ id: s.id }).from(s).where(and(eq(s.unitId, unitId), eq(s.month, month))), base = x.reduce((n, y) => n + y.base, 0); out.push({ unit: names.get(unitId)!, month, rows: x.length, base, replace: !!old }); if (save !== '1') continue;
        if (old) await tx.delete(s).where(eq(s.id, old.id)); const [h] = await tx.insert(s).values({ unitId, month, createdBy: me.id }).returning({ id: s.id }); for (let i = 0; i < x.length; i += CHUNK) await tx.insert(l).values(x.slice(i, i + CHUNK).map(({ unitId: _u, month: _m, ...y }) => ({ ...y, sheetId: h!.id })));
        await record(tx, req, { area: 'pttt', action: 'IMPORT', entity: 'pttt-sheet', entityId: h!.id, unitId, summary: `${old ? 'Nhập lại' : 'Nhập'} số liệu PT/TT tháng ${mmyy(month)} của ${names.get(unitId)}: ${vn(x.length)} ca, tiền đem chia ${vn(base)} đ` });
      }
      return out;
    });
    const what = `${vn(lines.length)} ca của ${blocks.length} bảng khoa, tháng`; return { message: save === '1' ? `Đã lưu ${what}` : errors.length ? `${vn(errors.length)} dòng cần sửa` : `Sẽ lưu ${what}`, blocks, unknown: unknown.slice(0, 300), errors: errors.slice(0, 200) };
  });
}
