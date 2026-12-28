/** Bản in và tệp Excel của bảng chấm công. Khổ A4 tách phần ngày và phần tổng hợp, khổ A3 gộp một bảng. */
import type { FastifyInstance } from 'fastify';
import ExcelJS from 'exceljs';
import { ExportQuery, type TimeCodeItem, type TimeRow, type TimeSheet } from '@qlbs/contracts';
import { dm, headCells, weekday, withAuto } from '@qlbs/rules';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { AppError, parse } from '../lib/errors.ts';
import { sendFile, toDocx, toPdf } from '../print/pdf.ts';
import type { Settings } from '../settings/service.ts';
import { sheetOf } from './months.ts';

type Cell = Record<string, unknown>;
export interface PrintOptions { from: number; to: number; notes: boolean; paper: 'A4' | 'A3' }
export interface PrintHead { parent: string; hospital: string; title: string; place: string; signers: string[] }
const DAY = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'], REST = '#e9edf2', HOLIDAY = '#f6e1d8', HEAD = '#f3f5f8';
const shown = (v: number | string | undefined) => v === undefined || v === 0 || v === '' ? '' : typeof v === 'number' ? String(v).replace('.', ',') : v;
const monthText = (m: string) => `Tháng ${m.slice(5)} năm ${m.slice(0, 4)}`;
/** Cột tổng hợp gồm số lần chấm từng ký hiệu rồi đến các cột tự khai. */
export function summaryOf(x: TimeSheet, usedOnly: boolean) {
  const codes = !x.countTitle ? [] : x.codes.filter((c) => c.active && (!usedOnly || x.rows.some((r) => r.values[c.code])));
  const base = { formula: '', color: '', active: true, updatedAt: '' }, items = [...(codes.length ? [{ ...base, id: -1, kind: 'GROUP' as const, parentId: null, key: '', name: x.countTitle, sortOrder: -2 }] : []), ...codes.map((c, i) => ({ ...base, id: -10 - i, kind: 'NUMBER' as const, parentId: -1, key: c.code, name: c.code, sortOrder: i })), ...x.columns];
  return headCells(items);
}
const legend = (codes: TimeCodeItem[], rows: TimeRow[]) => codes.filter((c) => rows.some((r) => Object.values(r.marks).some((l) => l.includes(c.code)))).map((c) => `${c.code}: ${c.name}`).join('; ');

function sheetBlock(x: TimeSheet, h: PrintHead, o: PrintOptions, first: boolean): Cell[] {
  const wide = o.paper === 'A3', page = wide ? 1190.55 : 841.89, room = page - 48, days = x.days.filter((d) => { const n = Number(d.day.slice(8)); return n >= o.from && n <= o.to; }), sum = summaryOf(x, true), PAD = 2;
  const fixed = [16, 96, 64], fixedAll = fixed.reduce((a, b) => a + b + PAD, 0);
  const table = (withDays: boolean, withSum: boolean): Cell => {
    const headRows = Math.max(withDays ? 2 : 1, withSum ? sum.rows : 1), nDay = withDays ? days.length : 0, weights = withSum ? sum.columns.map((c) => (c.kind === 'TEXT' ? 3 : 1)) : [], free = room - fixedAll, dayW = nDay ? Math.min(withSum ? 11.5 : 24, Math.floor((free / nDay - PAD) * 10) / 10) : 0, rest = free - nDay * (dayW + PAD), total = weights.reduce((a, b) => a + b, 0), unit = total ? Math.min(wide ? 46 : 70, rest / total) : 0;
    const head: Cell[][] = Array.from({ length: headRows }, () => Array.from({ length: fixed.length + nDay + weights.length }, () => ({}))), H = (text: string, more: Cell = {}): Cell => ({ text, bold: true, alignment: 'center', fillColor: HEAD, ...more });
    ['TT', 'Họ và tên', 'Chức danh, chức vụ'].forEach((t, i) => { head[0]![i] = H(t, { rowSpan: headRows, margin: [0, (headRows - 1) * 4, 0, 0] }); });
    if (withDays) days.forEach((d, i) => { const fill = d.type === 'HOLIDAY' ? HOLIDAY : d.type === 'WEEKEND' ? REST : HEAD, col = fixed.length + i; head[0]![col] = H(String(Number(d.day.slice(8))), { fillColor: fill }); head[1]![col] = H(DAY[weekday(d.day)]!, { fillColor: fill, bold: false, ...(headRows > 2 ? { rowSpan: headRows - 1 } : {}) }); });
    if (withSum) for (const c of sum.cells) head[c.row]![fixed.length + nDay + c.col] = H(c.item.name, { colSpan: c.cols, rowSpan: c.row + c.rows === sum.rows ? c.rows + headRows - sum.rows : c.rows });
    const body = x.rows.map((r, i): Cell[] => [{ text: String(i + 1), alignment: 'center' }, { text: r.name }, { text: r.title }, ...(withDays ? days.map((d) => ({ text: (r.marks[d.day] ?? []).join(' '), alignment: 'center', ...(d.type === 'WORK' ? {} : { fillColor: d.type === 'HOLIDAY' ? HOLIDAY : REST }) })) : []), ...(withSum ? sum.columns.map((c) => ({ text: shown(withAuto(r, c.key)), alignment: c.kind === 'TEXT' ? 'left' : 'center' })) : [])]);
    return { table: { headerRows: headRows, dontBreakRows: true, keepWithHeaderRows: 1, widths: [...fixed, ...Array.from({ length: nDay }, () => dayW), ...weights.map((w) => Math.floor((unit * w - PAD) * 10) / 10)], body: [...head, ...body] }, layout: { hLineWidth: () => 0.4, vLineWidth: () => 0.4, hLineColor: () => '#7b8794', vLineColor: () => '#7b8794', paddingLeft: () => 1, paddingRight: () => 1, paddingTop: () => 2, paddingBottom: () => 2 }, fontSize: 7, margin: [0, 6, 0, 0] };
  };
  const range = days.length === x.days.length ? '' : ` (từ ngày ${o.from} đến ngày ${Number(days.at(-1)?.day.slice(8) ?? o.to)})`, notes = o.notes ? x.rows.flatMap((r) => days.filter((d) => r.notes[d.day]).map((d) => `${r.name}, ${dm(d.day)}: ${r.notes[d.day]}`)) : [], text = legend(x.codes, x.rows);
  const now = x.today, signs: Cell = { unbreakable: true, margin: [0, 10, 0, 0], stack: [{ text: `${h.place ? `${h.place}, ` : ''}ngày ${now.slice(8)} tháng ${now.slice(5, 7)} năm ${now.slice(0, 4)}`, italics: true, alignment: 'right', fontSize: 10 }, { columns: h.signers.map((s) => ({ width: '*', stack: [{ text: s, bold: true, alignment: 'center' }, { text: '(Ký, ghi rõ họ tên)', italics: true, fontSize: 9, alignment: 'center' }, { text: ' ', margin: [0, 0, 0, 44] }] })), margin: [0, 4, 0, 0] }] };
  const top: Cell = { ...(first ? {} : { pageBreak: 'before' }), columns: [{ width: 230, stack: [{ text: h.parent, alignment: 'center', fontSize: 10 }, { text: h.hospital, bold: true, alignment: 'center', fontSize: 10 }, { text: x.unit.name, alignment: 'center', fontSize: 10 }] }, { width: '*', stack: [{ text: h.title, bold: true, fontSize: 14, alignment: 'center' }, { text: `${monthText(x.month)}${range}`, alignment: 'center', fontSize: 11 }] }, { width: 230, stack: [{ text: x.state === 'LOCKED' ? 'Đã khoá sổ' : x.state === 'SENT' ? 'Đã nộp, chưa khoá sổ' : 'Bản đang chấm', italics: true, alignment: 'center', fontSize: 10 }] }] };
  const tail: Cell[] = [...(text ? [{ text: [{ text: 'Ký hiệu. ', bold: true }, text], fontSize: 8, margin: [0, 6, 0, 0] }] : []), ...(notes.length ? [{ text: [{ text: 'Ghi chú. ', bold: true }, notes.join('; ')], fontSize: 8, margin: [0, 4, 0, 0] }] : [])];
  if (wide || !sum.columns.length) return [top, table(true, sum.columns.length > 0), ...tail, signs];
  return [top, table(true, false), ...tail, { pageBreak: 'before', text: `Bảng tổng hợp ${monthText(x.month).toLowerCase()}, ${x.unit.name}`, bold: true, fontSize: 12, alignment: 'center' }, table(false, true), signs];
}
export const buildTimeDoc = (sheets: TimeSheet[], h: PrintHead, o: PrintOptions) => ({
  pageSize: o.paper, pageOrientation: 'landscape', pageMargins: [24, 24, 24, 28], defaultStyle: { font: 'TimesNewRoman', fontSize: 10 }, info: { title: `${h.title} ${monthText(sheets[0]!.month).toLowerCase()}` },
  footer: (page: number, pages: number) => ({ text: `Trang ${page}/${pages}`, alignment: 'right', fontSize: 8, margin: [24, 8, 24, 0] }), content: sheets.flatMap((x, i) => sheetBlock(x, h, o, i === 0)),
});

const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`;
export async function buildTimeXlsx(sheets: TimeSheet[], h: PrintHead, o: PrintOptions): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(), line = { style: 'thin' as const, color: { argb: 'FFB4BDC8' } }, border = { top: line, left: line, bottom: line, right: line }, names = new Set<string>();
  const tab = (s: string) => { const base = s.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || 'Bảng'; let n = base; for (let i = 2; names.has(n.toLowerCase()); i++) n = `${base} ${i}`; names.add(n.toLowerCase()); return n; };
  const draw = (title: string, sub: string, list: TimeSheet[], withDays: boolean, withUnit: boolean) => {
    const x = list[0]!, sum = summaryOf(x, false), days = withDays ? x.days.filter((d) => { const n = Number(d.day.slice(8)); return n >= o.from && n <= o.to; }) : [], left = ['TT', 'Mã NV', 'Họ và tên', 'Chức danh, chức vụ', ...(x.showType ? ['Loại nhân viên'] : []), ...(withUnit ? ['Đơn vị'] : [])], rows = Math.max(2, sum.rows), top = 4, cols = left.length + days.length + sum.columns.length;
    const ws = wb.addWorksheet(tab(title), { views: [{ state: 'frozen', xSplit: 3, ySplit: top + rows - 1 }], pageSetup: { paperSize: 8 as ExcelJS.PaperSize, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${top}:${top + rows - 1}` } });
    [[h.hospital, 11], [`${h.title}: ${title}`, 14], [sub, 11]].forEach(([v, size], i) => { ws.mergeCells(i + 1, 1, i + 1, Math.min(cols, 20)); const c = ws.getCell(i + 1, 1); c.value = v as string; c.font = { name: 'Times New Roman', size: size as number, bold: i < 2 }; });
    const put = (r: number, c: number, v: string, span: [number, number] = [1, 1], fill = HEAD) => { if (span[0] > 1 || span[1] > 1) ws.mergeCells(r, c, r + span[0] - 1, c + span[1] - 1); const x = ws.getCell(r, c); x.value = v; for (let i = 0; i < span[0]; i++) for (let j = 0; j < span[1]; j++) { const y = ws.getCell(r + i, c + j); y.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(fill) } }; y.border = border; } x.font = { name: 'Times New Roman', size: 10, bold: true }; x.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; };
    left.forEach((t, i) => put(top, i + 1, t, [rows, 1])); const fillOf = (d: (typeof days)[number]) => (d.type === 'HOLIDAY' ? HOLIDAY : d.type === 'WEEKEND' ? REST : HEAD);
    days.forEach((d, i) => { put(top, left.length + i + 1, String(Number(d.day.slice(8))), [1, 1], fillOf(d)); put(top + 1, left.length + i + 1, DAY[weekday(d.day)]!, [rows - 1, 1], fillOf(d)); });
    for (const c of sum.cells) put(top + c.row, left.length + days.length + c.col + 1, c.item.name, [c.row + c.rows === sum.rows ? c.rows + rows - sum.rows : c.rows, c.cols], c.item.color && c.item.kind === 'GROUP' ? tint(c.item.color) : HEAD);
    let n = 0; for (const s of list) for (const r of s.rows) {
      const row = ws.addRow([++n, r.staffCode, r.name, r.title, ...(x.showType ? [r.employeeType] : []), ...(withUnit ? [s.unit.name] : []), ...days.map((d) => (r.marks[d.day] ?? []).join(', ') || null), ...sum.columns.map((c) => { const v = withAuto(r, c.key); return v === undefined || v === '' ? null : v; })]);
      for (let c = 1; c <= cols; c++) { const cell = row.getCell(c), d = days[c - left.length - 1]; cell.border = border; cell.font = { name: 'Times New Roman', size: 10 }; cell.alignment = { vertical: 'middle', horizontal: c === 1 || c > left.length ? 'center' : 'left', wrapText: c > left.length + days.length }; if (d && d.type !== 'WORK') cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(fillOf(d)) } }; if (d && r.notes[d.day]) cell.note = r.notes[d.day]!; }
    }
    [5, 12, 26, 24, ...(x.showType ? [16] : []), ...(withUnit ? [24] : []), ...days.map(() => 6), ...sum.columns.map((c) => (c.kind === 'TEXT' ? 26 : c.key.length <= 5 && x.codes.some((k) => k.code === c.key) ? 6 : 11))].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    ws.addRow([]); const text = legend(x.codes, list.flatMap((s) => s.rows)); if (text && withDays) { const r = ws.addRow([`Ký hiệu. ${text}`]); r.getCell(1).font = { name: 'Times New Roman', size: 10, italic: true }; }
  };
  const month = monthText(sheets[0]!.month); if (sheets.length > 1) draw('Tổng hợp', `${month}, ${sheets.length} đơn vị`, sheets, false, true); for (const s of sheets) draw(s.unit.name, `${month}${s.state === 'LOCKED' ? ', đã khoá sổ' : ''}`, [s], true, false);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
/** Màu nhạt của một màu để làm nền tiêu đề, chữ đen vẫn đọc rõ. */
const tint = (hex: string) => /^#[0-9a-f]{6}$/i.test(hex) ? `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * 0.22).toString(16).padStart(2, '0')).join('')}` : HEAD;

export function registerTimePrint(app: FastifyInstance, db: Db, conf: Settings) {
  app.get('/api/time/export', { preHandler: need('time.view', 'time.edit') }, async (req, reply) => {
    const q = parse(ExportQuery, req.query), { me } = sessionOf(req), sheets: TimeSheet[] = []; for (const u of q.unitIds) { const s = await sheetOf(db, conf, me, u, q.month); if (s.rows.length) sheets.push(s); } if (!sheets.length) throw new AppError(400, 'Đơn vị đã chọn chưa có ai trong tháng này');
    const v = Object.fromEntries((await conf.all()).map((x) => [x.key, String(x.value).trim()])), h: PrintHead = { parent: v['hospital.parentName']!, hospital: v['hospital.name']!, title: v['print.timeTitle']!, place: v['hospital.place']!, signers: v['print.timeSigners']!.split(';').map((s) => s.trim()).filter(Boolean).slice(0, 6) }, o: PrintOptions = { from: q.from, to: q.to, notes: q.notes === '1', paper: q.paper };
    const file = q.as === 'xlsx' ? await buildTimeXlsx(sheets, h, o) : q.as === 'pdf' ? await toPdf(buildTimeDoc(sheets, h, o)) : await toDocx(buildTimeDoc(sheets, h, o), h.hospital);
    return sendFile(reply, q.as, `Chấm công ${q.month.slice(5)}-${q.month.slice(0, 4)}${sheets.length === 1 ? ` ${sheets[0]!.unit.name}` : ''}`, file);
  });
}
