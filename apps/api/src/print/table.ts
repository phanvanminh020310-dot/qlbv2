/** Bản in và Excel cho mọi báo cáo dạng bảng: khai cột, dòng, dòng cộng là có cả ba loại tệp. */
import ExcelJS from 'exceljs';
import { cellOf, dayOfTime, dmyy, isDay, isNumber, type ColumnDef } from '@qlbs/rules';

export interface Column { key: string; label: string; type: 'text' | 'number' | 'money' | 'date'; width: number; align?: 'right'; /** Không ngắt đôi, như cột mã, cột tiền. */ keep?: boolean }
export type Cell = string | number | null | undefined;
export interface TableReport { title: string; note: string; columns: Column[]; rows: Record<string, Cell>[]; total: Record<string, number> }
export interface Letterhead { parent: string; hospital: string; place: string }
export const headOf = (l: { key: string; value: unknown }[]): Letterhead & { director: string } => { const v = Object.fromEntries(l.map((x) => [x.key, String(x.value ?? '').trim()])); return { parent: v['hospital.parentName'] ?? '', hospital: v['hospital.name'] ?? '', place: v['hospital.place'] ?? '', director: v['hospital.director'] ?? '' }; };
const SIGNS = ['Người lập', 'Kế toán', 'Thủ trưởng đơn vị'];
const FONT = 'Times New Roman', INK = Object.fromEntries(['top', 'left', 'bottom', 'right'].map((x) => [x, { style: 'thin', color: { argb: 'FF475569' } }])) as Partial<ExcelJS.Borders>, LINE = { style: 'thin' as const, color: { argb: 'FF94A3B8' } }, BORDER = { top: LINE, left: LINE, bottom: LINE, right: LINE }, right = (c: Column) => c.type === 'number' || c.type === 'money';
/** Số tiền giữ phần lẻ nếu hồ sơ có, để cộng các dòng ra đúng dòng tổng. */
export const money = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const show = (c: Column, v: Cell) => (v == null || v === '' ? '' : right(c) ? money(Number(v)) : c.type === 'date' ? dmyy(String(v)) : String(v));

/** Tên trang tính: Excel chỉ nhận 31 ký tự, cấm vài dấu và không cho trùng tên. */
export function sheetName(wb: ExcelJS.Workbook, name: string) {
  const base = name.replace(/[\\/]/g, '-').replace(/[?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim() || 'Trang', has = (x: string) => wb.worksheets.some((w) => w.name.toLowerCase() === x.toLowerCase());
  /** Tên dài thì cắt ở khoảng trắng, không cắt giữa chữ. */
  const cut = (n: number) => { if (base.length <= n) return base; const s = base.slice(0, n + 1), at = s.lastIndexOf(' '); return s.slice(0, at > n * 0.6 ? at : n).replace(/[\s,-]+$/, ''); }; let x = cut(31);
  for (let i = 2; has(x); i++) x = `${cut(30 - String(i).length)} ${i}`; return x;
}
/** Ước số dòng khi chữ xuống hàng theo từng từ, hoặc sau dấu gạch nối, trong ô rộng `room` điểm. Excel không tự giãn ô gộp và hay thiếu một dòng khi in, nên chiều cao dòng đặt sẵn theo số này. */
export const fold = (text: string, size: number, room: number) => text.split('\n').reduce((n, part) => { let lines = 1, used = 0; for (const w of part.split(/ |(?<=-)(?=\S)/)) { const k = spread(w) * size * 0.88, gap = used ? size * 0.25 : 0; if (used && used + gap + k > room) { lines++; used = k; } else used += gap + k; while (used > room) { lines++; used -= room; } } return n + lines; }, 0);
/** Đặt sẵn chỗ ngắt từng trang giấy, vì máy in khác nhau thì Excel tự ngắt mỗi nơi một kiểu. `blocks` là những dòng phải nằm chung một trang, như dòng tổng, ngày tháng và chỗ ký. Mọi dòng phải có sẵn chiều cao. Excel chỉ nhận 1.026 chỗ ngắt mỗi trang tính, quá nữa thì để Excel tự ngắt. */
export function breakPages(ws: ExcelJS.Worksheet, blocks: [number, number][]) {
  const m = ws.pageSetup.margins!, [w, h] = ws.pageSetup.orientation === 'landscape' ? [841.9, 595.3] : [595.3, 841.9], wide = ws.columns.reduce((n, c) => n + (c.width ?? 9) * 5.25, 0), scale = Math.min(1, (w! - (m.left + m.right) * 72) / wide), page = ((h! - (m.top + m.bottom) * 72) / scale) * 0.97, high = (r: number) => ws.getRow(r).height || 15, sum = (a: number, b: number) => { let n = 0; for (let r = a; r <= b; r++) n += high(r); return n; };
  const [t1, t2] = (ws.pageSetup.printTitlesRow ?? '1:0').split(':').map(Number) as [number, number], head = sum(t1, t2), first = new Map(blocks); let used = 0, cuts = 0;
  for (let r = 1; r <= ws.rowCount; r++) { const end = first.get(r), start = r > t2 ? head : 0, need = end ? sum(r, end) : high(r); if (used + need > page && used > start) { if (++cuts > 1000) return; ws.getRow(r - 1).addPageBreak(); used = start; } used += high(r); }
}
export const saveBook = async (wb: ExcelJS.Workbook) => Buffer.from(await wb.xlsx.writeBuffer());
/** Thêm một trang tính. Ngày là ngày thật và số là số thật để lọc, cộng tiếp được trong Excel. */
export function addTable(wb: ExcelJS.Workbook, name: string, r: TableReport, h?: Letterhead) {
  const ws = wb.addWorksheet(sheetName(wb, name), { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } }), n = r.columns.length, wide = (t: string, font: Partial<ExcelJS.Font>, align: 'left' | 'center') => { const i = ws.addRow([t]).number; if (n > 1) ws.mergeCells(i, 1, i, n); ws.getCell(i, 1).font = { name: FONT, size: 11, ...font }; ws.getCell(i, 1).alignment = { horizontal: align, wrapText: true, vertical: 'middle' }; };
  if (h) wide(h.hospital, { bold: true }, 'left'); wide(r.title, { bold: true, size: 14 }, 'center'); if (r.note) wide(r.note, { italic: true }, 'center'); ws.addRow([]);
  const top = ws.addRow(r.columns.map((c) => c.label)); top.height = 32; top.eachCell((c) => { c.font = { name: FONT, size: 11, bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = BORDER; });
  const put = (v: (Cell | Date)[], bold: boolean) => { const row = ws.addRow(v); r.columns.forEach((c, i) => { const x = row.getCell(i + 1); x.font = { name: FONT, size: 11, bold }; x.border = BORDER; x.alignment = { horizontal: right(c) || c.align ? 'right' : c.type === 'date' ? 'center' : 'left', vertical: 'middle', wrapText: true }; if (right(c)) x.numFmt = Number.isInteger(Number(x.value ?? 0)) ? '#,##0' : '#,##0.00'; if (c.type === 'date') x.numFmt = 'dd/mm/yyyy'; }); };
  for (const x of r.rows) put(r.columns.map((c) => { const v = x[c.key]; return v == null || v === '' ? null : c.type === 'date' ? new Date(`${String(v)}T00:00:00Z`) : right(c) ? Number(v) : String(v); }), false);
  if (Object.keys(r.total).length) put(r.columns.map((c, i) => (c.key in r.total ? r.total[c.key]! : i ? null : 'Cộng')), true);
  r.columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; }); ws.views = [{ state: 'frozen', ySplit: top.number }]; ws.pageSetup.printTitlesRow = `${top.number}:${top.number}`; if (r.rows.length) ws.autoFilter = { from: { row: top.number, column: 1 }, to: { row: top.number + r.rows.length, column: n } };
}
export async function tableXlsx(r: TableReport, h: Letterhead) { const wb = new ExcelJS.Workbook(); addTable(wb, r.title, r, h); return saveBook(wb); }

/** Trang tính in ra là thành văn bản: phần đầu, bảng, ngày tháng và chỗ ký như bản PDF. Cột mã, số, ngày đủ rộng để không bị ngắt; cột chữ chia phần còn lại. */
export function addPrintTable(wb: ExcelJS.Workbook, name: string, r: TableReport, h: Letterhead, day: string, signs = SIGNS) {
  const n = r.columns.length, size = 10, room = 148, tag = (c: Column) => ['serial', 'hostname'].includes(c.key), need = (c: Column) => (Math.max(...r.rows.map((x) => spread(show(c, x[c.key]))), c.key in r.total ? spread(money(r.total[c.key]!)) * 1.08 : 0, ...c.label.split(' ').map((w) => spread(w) * 1.1)) * size * (96 / 72) + 9) / 7, tight = new Set(r.columns.filter((c) => right(c) || c.type === 'date' || c.keep || c.key === 'code' || (tag(c) && need(c) <= 20)).map((c) => c.key)), solid = (c: Column) => tight.has(c.key);
  const wide = r.columns.reduce((k, c) => k + c.width, 0), fixed = r.columns.map((c) => (solid(c) ? need(c) : tag(c) ? 20 : 0)), free = r.columns.reduce((k, c, i) => k + (fixed[i] ? 0 : c.width), 0), rest = Math.max(free * 0.7, Math.min(free * 1.15, room - fixed.reduce((k, w) => k + w, 0))), widths = r.columns.map((c, i) => fixed[i] || Math.max(7, (c.width / free) * rest)), flat = wide > 95;
  const ws = wb.addWorksheet(sheetName(wb, name), { pageSetup: { paperSize: 9, orientation: flat ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, firstPageNumber: 1, horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.7, header: 0.2, footer: 0.25 } }, headerFooter: { oddFooter: '&C&"Times New Roman,Regular"&9Trang &P' } });
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; }); const all = widths.reduce((k, w) => k + w, 0), upTo = (part: number) => { let c = 1, k = widths[0]!; while (c < n && k + widths[c]! / 2 < all * part) k += widths[c++]!; return c; }, half = Math.min(n - 1, Math.max(1, upTo(0.5)));
  const put = (row: number, a: number, b: number, value: ExcelJS.CellValue, font: Partial<ExcelJS.Font>, horizontal: 'left' | 'center' | 'right' = 'center') => { if (b > a) ws.mergeCells(row, a, row, b); const c = ws.getCell(row, a); c.value = value; c.font = { name: FONT, size: 11, ...font }; c.alignment = { horizontal, vertical: 'middle', wrapText: true }; return c; };
  put(1, 1, half, h.parent.toUpperCase(), {}); put(1, half + 1, n, 'CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM', { bold: true }); put(2, 1, half, h.hospital.toUpperCase(), { bold: true }); put(2, half + 1, n, 'Độc lập - Tự do - Hạnh phúc', { bold: true, size: 12 }); ws.getRow(3).height = 8;
  put(4, 1, n, r.title.toUpperCase(), { bold: true, size: 15 }); ws.getRow(4).height = 24; put(5, 1, n, r.note, { italic: true }); ws.getRow(5).height = 16 * fold(r.note, 11, all * 5.25 - 4); for (const k of [1, 2]) ws.getRow(k).height = 16; ws.getRow(6).height = 6;
  const top = 7, first = top + 1, last = top + r.rows.length; r.columns.forEach((c, i) => { const x = put(top, i + 1, i + 1, c.label, { bold: true, size }); x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }; x.border = INK; });
  const tall = (row: number, bold: boolean, text: (c: Column) => string) => { ws.getRow(row).height = Math.max(...r.columns.map((c, i) => (bold || !solid(c) ? fold(text(c), size * (bold ? 1.06 : 1), widths[i]! * 5.25 - 4) : 1))) * size * 1.36 + (bold ? 5 : 2); }; tall(top, true, (c) => c.label);
  const style = (x: ExcelJS.Cell, c: Column, bold: boolean) => { x.font = { name: FONT, size, bold }; x.border = INK; x.alignment = { horizontal: right(c) || c.align ? 'right' : c.type === 'date' ? 'center' : 'left', vertical: 'top', wrapText: !solid(c) }; if (right(c)) x.numFmt = '#,##0'; if (c.type === 'date') x.numFmt = 'dd/mm/yyyy'; };
  r.rows.forEach((y, k) => { tall(first + k, false, (c) => show(c, y[c.key])); r.columns.forEach((c, i) => { const v = y[c.key], x = ws.getCell(first + k, i + 1); x.value = v == null || v === '' ? null : c.type === 'date' ? new Date(`${String(v)}T00:00:00Z`) : right(c) ? Number(v) : String(v); style(x, c, false); if (right(c) && !Number.isInteger(Number(v ?? 0))) x.numFmt = '#,##0.##'; }); });
  let at = last; if (Object.keys(r.total).length) {
    at += 1; const lead = Math.max(1, r.columns.findIndex((c) => c.key in r.total)); r.columns.forEach((c, i) => { const x = ws.getCell(at, i + 1); if (c.key in r.total) x.value = r.rows.length ? { formula: `SUM(${ws.getColumn(i + 1).letter}${first}:${ws.getColumn(i + 1).letter}${last})`, result: r.total[c.key]! } : 0; style(x, c, true); if (c.key in r.total && !Number.isInteger(r.total[c.key]!)) x.numFmt = '#,##0.##'; }); if (lead > 1) ws.mergeCells(at, 1, at, lead); const x = ws.getCell(at, 1); x.value = 'Cộng'; x.alignment = { horizontal: lead > 1 ? 'center' : 'left', vertical: 'top' };
  }
  at += 1; ws.getRow(at).height = 8; at += 1; put(at, Math.min(n, half + 1), n, dayText(h, day), { italic: true }, 'right'); ws.getRow(at).height = 17; at += 1;
  signs.forEach((s, k) => { const a = k ? upTo(k / signs.length) + 1 : 1, b = k === signs.length - 1 ? n : upTo((k + 1) / signs.length); put(at, a, b, s.toUpperCase(), { bold: true }); put(at + 1, a, b, '(Ký, ghi rõ họ tên)', { italic: true, size: 10 }); put(at + 2, a, b, '', {}); }); ws.getRow(at + 2).height = 56;
  ws.getRow(at).height = 17; ws.getRow(at + 1).height = 15; ws.pageSetup.printTitlesRow = `${top}:${top}`; breakPages(ws, [[at - 1, at + 2]]); ws.pageSetup.printArea = `A1:${ws.getColumn(n).letter}${at + 2}`; ws.views = [{ state: 'frozen', ySplit: top, showGridLines: false }]; if (r.rows.length) ws.autoFilter = { from: { row: top, column: 1 }, to: { row: last, column: n } };
}
export async function printXlsx(l: { name: string; report: TableReport }[], h: Letterhead, day: string) { const wb = new ExcelJS.Workbook(); for (const x of l) addPrintTable(wb, x.name, x.report, h, day); return saveBook(wb); }

/** Đưa một danh sách trên màn hình ra Excel: đúng các cột đang xem, đúng thứ tự, có dòng cộng. */
export function gridReport(title: string, note: string, cols: ColumnDef[], items: object[]): TableReport {
  const cell = (r: object, c: ColumnDef): Cell => { const v = cellOf(r, c.key); return v === null || v === undefined || v === '' ? '' : Array.isArray(v) ? v.join(', ') : c.labels ? c.labels[String(v)] ?? String(v) : c.type === 'time' ? dayOfTime(String(v)) : c.type === 'year' ? String(v) : v; };
  const rows = items.map((r) => Object.fromEntries(cols.map((c) => [c.key, cell(r, c)]))), sums = cols.filter((c) => c.sum);
  return { title, note, rows, total: Object.fromEntries(sums.map((c) => [c.key, rows.reduce((n, r) => n + Number(r[c.key] || 0), 0)])), columns: cols.map((c) => ({ key: c.key, label: c.label, type: isDay(c.type) ? 'date' as const : c.type !== 'year' && isNumber(c.type) ? c.type as 'number' | 'money' : 'text' as const, width: Math.max(8, Math.round(c.width / 7)) })) };
}

const plainLine = { hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => '#475569', vLineColor: () => '#475569', paddingLeft: () => 3, paddingRight: () => 3, paddingTop: () => 2, paddingBottom: () => 2 };
/** Phần đầu văn bản: cơ quan bên trái, tên bản in ở giữa. */
export const docHead = (h: Letterhead) => ({ columns: [{ width: '*', stack: [{ text: h.parent.toUpperCase(), fontSize: 11 }, { text: h.hospital.toUpperCase(), bold: true, fontSize: 11 }], alignment: 'center' }, { width: '*', stack: [{ text: 'CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM', bold: true, fontSize: 11 }, { text: 'Độc lập - Tự do - Hạnh phúc', bold: true, fontSize: 12 }], alignment: 'center' }] });
export const dayText = (h: Letterhead, day: string) => `${h.place ? `${h.place}, ngày` : 'Ngày'} ${day.slice(8)} tháng ${day.slice(5, 7)} năm ${day.slice(0, 4)}`;
export const signRow = (l: { title: string; name?: string }[]) => ({ columns: l.map((s) => ({ width: '*', alignment: 'center', stack: [{ text: s.title.toUpperCase(), bold: true }, { text: '(Ký, ghi rõ họ tên)', italics: true, fontSize: 10 }, { text: s.name ?? '', bold: true, margin: [0, 52, 0, 0] }] })), columnGap: 8, margin: [0, 14, 0, 0], unbreakable: true });
/** Ước độ rộng một mã theo cỡ chữ, hơi dư để không bị ngắt ở dấu gạch. */
const spread = (s: string) => [...s].reduce((n, c) => n + (/[-. ]/.test(c) ? 0.35 : /[\d]/.test(c) ? 0.5 : c === c.toLowerCase() ? 0.5 : 0.7), 0.1);
export function pdfTable(r: Pick<TableReport, 'columns' | 'rows' | 'total'>, wide: number, size = 9.5) {
  const sum = r.columns.reduce((n, c) => n + c.width, 0), at = (c: Column) => (right(c) || c.align ? 'right' : c.type === 'date' ? 'center' : 'left'), room = wide - r.columns.length * 6.5, base = r.columns.map((c) => (c.width / sum) * room), ask = r.columns.map((c, i) => (c.keep ? Math.min(room * 0.3, Math.max(base[i]!, ...r.rows.map((x) => spread(show(c, x[c.key])) * size), ...c.label.split(' ').map((w) => spread(w) * size * 1.1), c.key in r.total ? spread(money(r.total[c.key]!)) * size * 1.08 : 0)) : 0)), asked = ask.reduce((n, w) => n + w, 0), most = room * (ask.every(Boolean) ? 1 : 0.85), fit = asked > most ? ask.map((w) => (w * most) / asked) : ask, rest = base.reduce((n, w, i) => n + (fit[i] ? 0 : w), 0), spare = room - fit.reduce((n, w) => n + w, 0), lead = Math.max(1, r.columns.findIndex((c) => c.key in r.total));
  return { fontSize: size, layout: plainLine, table: { headerRows: 1, dontBreakRows: true, widths: base.map((w, i) => fit[i] || (w / rest) * spare), body: [r.columns.map((c) => ({ text: c.label, bold: true, alignment: 'center', fillColor: '#e2e8f0' })), ...r.rows.map((x) => r.columns.map((c) => ({ text: show(c, x[c.key]), alignment: at(c) }))), ...(Object.keys(r.total).length ? [r.columns.map((c, i) => (i && i < lead ? {} : { text: c.key in r.total ? money(r.total[c.key]!) : i ? '' : 'Cộng', bold: true, alignment: i ? at(c) : lead > 1 ? 'center' : 'left', ...(i ? {} : { colSpan: lead }) }))] : [])] } };
}
export function tableDoc(r: TableReport, h: Letterhead, day: string, signs = SIGNS) {
  // Người xem bật thêm nhiều cột thì chữ nhỏ dần, quá nữa thì sang khổ A3 cho còn đọc được.
  const sum = r.columns.reduce((n, c) => n + c.width, 0), wide = sum > 95, big = sum > 300, page = (big ? 1190.55 : wide ? 841.89 : 595.28) - 68, size = wide ? Math.max(5.5, Math.min(9.5, (9.5 * 210 * (page / 773.89)) / sum)) : 9.5;
  // Bảng chật thì mã, số, ngày giữ trọn một dòng, phần còn lại chia cho các cột chữ.
  const full = sum > 210 ? { ...r, columns: r.columns.map((c) => (right(c) || c.type === 'date' || /(^|\.)(code|serial|hostname)$/.test(c.key) ? { ...c, keep: true } : c)) } : r;
  return { pageSize: big ? 'A3' : 'A4', pageOrientation: wide ? 'landscape' : 'portrait', pageMargins: [34, 30, 34, 34], defaultStyle: { font: 'TimesNewRoman', fontSize: 12 }, info: { title: r.title }, footer: (p: number, n: number) => ({ text: `Trang ${p}/${n}`, alignment: 'center', fontSize: 9, margin: [0, 8, 0, 0] }),
    content: [docHead(h), { text: r.title.toUpperCase(), bold: true, fontSize: 15, alignment: 'center', margin: [0, 14, 0, 2] }, { text: r.note, italics: true, alignment: 'center', margin: [0, 0, 0, 8] }, pdfTable(full, page, size), { unbreakable: true, stack: [{ text: dayText(h, day), italics: true, alignment: 'right', margin: [0, 10, 0, 0] }, signRow(signs.map((title) => ({ title })))] }] };
}
