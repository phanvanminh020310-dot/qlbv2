/** Bản in và Excel cho mọi báo cáo dạng bảng: khai cột, dòng, dòng cộng là có cả ba loại tệp. */
import ExcelJS from 'exceljs';
import { cellOf, dayOfTime, dmyy, isDay, isNumber, type ColumnDef } from '@qlbs/rules';

export interface Column { key: string; label: string; type: 'text' | 'number' | 'money' | 'date'; width: number; align?: 'right'; /** Không ngắt đôi, như cột mã, cột tiền. */ keep?: boolean }
export type Cell = string | number | null | undefined;
export interface TableReport { title: string; note: string; columns: Column[]; rows: Record<string, Cell>[]; total: Record<string, number> }
export interface Letterhead { parent: string; hospital: string; place: string }
export const headOf = (l: { key: string; value: unknown }[]): Letterhead & { director: string } => { const v = Object.fromEntries(l.map((x) => [x.key, String(x.value ?? '').trim()])); return { parent: v['hospital.parentName'] ?? '', hospital: v['hospital.name'] ?? '', place: v['hospital.place'] ?? '', director: v['hospital.director'] ?? '' }; };
const FONT = 'Times New Roman', LINE = { style: 'thin' as const, color: { argb: 'FF94A3B8' } }, BORDER = { top: LINE, left: LINE, bottom: LINE, right: LINE }, right = (c: Column) => c.type === 'number' || c.type === 'money';
/** Số tiền giữ phần lẻ nếu hồ sơ có, để cộng các dòng ra đúng dòng tổng. */
export const money = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const show = (c: Column, v: Cell) => (v == null || v === '' ? '' : right(c) ? money(Number(v)) : c.type === 'date' ? dmyy(String(v)) : String(v));

/** Thêm một trang tính. Ngày là ngày thật và số là số thật để lọc, cộng tiếp được trong Excel. */
export function addTable(wb: ExcelJS.Workbook, name: string, r: TableReport, h?: Letterhead) {
  const ws = wb.addWorksheet(name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } }), n = r.columns.length, wide = (t: string, font: Partial<ExcelJS.Font>, align: 'left' | 'center') => { const i = ws.addRow([t]).number; if (n > 1) ws.mergeCells(i, 1, i, n); ws.getCell(i, 1).font = { name: FONT, size: 11, ...font }; ws.getCell(i, 1).alignment = { horizontal: align, wrapText: true, vertical: 'middle' }; };
  if (h) wide(h.hospital, { bold: true }, 'left'); wide(r.title, { bold: true, size: 14 }, 'center'); if (r.note) wide(r.note, { italic: true }, 'center'); ws.addRow([]);
  const top = ws.addRow(r.columns.map((c) => c.label)); top.height = 32; top.eachCell((c) => { c.font = { name: FONT, size: 11, bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = BORDER; });
  const put = (v: (Cell | Date)[], bold: boolean) => { const row = ws.addRow(v); r.columns.forEach((c, i) => { const x = row.getCell(i + 1); x.font = { name: FONT, size: 11, bold }; x.border = BORDER; x.alignment = { horizontal: right(c) || c.align ? 'right' : c.type === 'date' ? 'center' : 'left', vertical: 'middle', wrapText: true }; if (right(c)) x.numFmt = Number.isInteger(Number(x.value ?? 0)) ? '#,##0' : '#,##0.00'; if (c.type === 'date') x.numFmt = 'dd/mm/yyyy'; }); };
  for (const x of r.rows) put(r.columns.map((c) => { const v = x[c.key]; return v == null || v === '' ? null : c.type === 'date' ? new Date(`${String(v)}T00:00:00Z`) : right(c) ? Number(v) : String(v); }), false);
  if (Object.keys(r.total).length) put(r.columns.map((c, i) => (c.key in r.total ? r.total[c.key]! : i ? null : 'Cộng')), true);
  r.columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; }); ws.views = [{ state: 'frozen', ySplit: top.number }]; ws.pageSetup.printTitlesRow = `${top.number}:${top.number}`; if (r.rows.length) ws.autoFilter = { from: { row: top.number, column: 1 }, to: { row: top.number + r.rows.length, column: n } };
}
export async function tableXlsx(r: TableReport, h: Letterhead) { const wb = new ExcelJS.Workbook(); addTable(wb, r.title, r, h); return Buffer.from(await wb.xlsx.writeBuffer()); }

/** Đưa một danh sách trên màn hình ra Excel: đúng các cột đang xem, đúng thứ tự, có dòng cộng. */
export function gridReport(title: string, note: string, cols: ColumnDef[], items: object[]): TableReport {
  const cell = (r: object, c: ColumnDef): Cell => { const v = cellOf(r, c.key); return v === null || v === undefined || v === '' ? '' : Array.isArray(v) ? v.join(', ') : c.labels ? c.labels[String(v)] ?? String(v) : c.type === 'time' ? dayOfTime(String(v)) : v; };
  const rows = items.map((r) => Object.fromEntries(cols.map((c) => [c.key, cell(r, c)]))), sums = cols.filter((c) => c.sum);
  return { title, note, rows, total: Object.fromEntries(sums.map((c) => [c.key, rows.reduce((n, r) => n + Number(r[c.key] || 0), 0)])), columns: cols.map((c) => ({ key: c.key, label: c.label, type: isDay(c.type) ? 'date' as const : isNumber(c.type) ? c.type as 'number' | 'money' : 'text' as const, width: Math.max(8, Math.round(c.width / 7)) })) };
}

const plainLine = { hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => '#475569', vLineColor: () => '#475569', paddingLeft: () => 3, paddingRight: () => 3, paddingTop: () => 2, paddingBottom: () => 2 };
/** Phần đầu văn bản: cơ quan bên trái, tên bản in ở giữa. */
export const docHead = (h: Letterhead) => ({ columns: [{ width: '*', stack: [{ text: h.parent.toUpperCase(), fontSize: 11 }, { text: h.hospital.toUpperCase(), bold: true, fontSize: 11 }], alignment: 'center' }, { width: '*', stack: [{ text: 'CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM', bold: true, fontSize: 11 }, { text: 'Độc lập - Tự do - Hạnh phúc', bold: true, fontSize: 12 }], alignment: 'center' }] });
export const dayText = (h: Letterhead, day: string) => `${h.place ? `${h.place}, ngày` : 'Ngày'} ${day.slice(8)} tháng ${day.slice(5, 7)} năm ${day.slice(0, 4)}`;
export const signRow = (l: { title: string; name?: string }[]) => ({ columns: l.map((s) => ({ width: '*', alignment: 'center', stack: [{ text: s.title.toUpperCase(), bold: true }, { text: '(Ký, ghi rõ họ tên)', italics: true, fontSize: 10 }, { text: s.name ?? '', bold: true, margin: [0, 52, 0, 0] }] })), columnGap: 8, margin: [0, 14, 0, 0], unbreakable: true });
/** Ước độ rộng một mã theo cỡ chữ, hơi dư để không bị ngắt ở dấu gạch. */
const spread = (s: string) => [...s].reduce((n, c) => n + (/[-. ]/.test(c) ? 0.35 : /[\d]/.test(c) ? 0.5 : c === c.toLowerCase() ? 0.5 : 0.7), 0.1);
export function pdfTable(r: Pick<TableReport, 'columns' | 'rows' | 'total'>, wide: number, size = 9.5) {
  const sum = r.columns.reduce((n, c) => n + c.width, 0), at = (c: Column) => (right(c) || c.align ? 'right' : c.type === 'date' ? 'center' : 'left'), room = wide - r.columns.length * 6.5, base = r.columns.map((c) => (c.width / sum) * room), fit = r.columns.map((c, i) => (c.keep ? Math.min(room * 0.3, Math.max(base[i]!, ...r.rows.map((x) => spread(show(c, x[c.key])) * size), c.key in r.total ? spread(money(r.total[c.key]!)) * size : 0)) : 0)), rest = base.reduce((n, w, i) => n + (fit[i] ? 0 : w), 0), spare = room - fit.reduce((n, w) => n + w, 0), lead = Math.max(1, r.columns.findIndex((c) => c.key in r.total));
  return { fontSize: size, layout: plainLine, table: { headerRows: 1, dontBreakRows: true, widths: base.map((w, i) => fit[i] || (w / rest) * spare), body: [r.columns.map((c) => ({ text: c.label, bold: true, alignment: 'center', fillColor: '#e2e8f0' })), ...r.rows.map((x) => r.columns.map((c) => ({ text: show(c, x[c.key]), alignment: at(c) }))), ...(Object.keys(r.total).length ? [r.columns.map((c, i) => (i && i < lead ? {} : { text: c.key in r.total ? money(r.total[c.key]!) : i ? '' : 'Cộng', bold: true, alignment: i ? at(c) : lead > 1 ? 'center' : 'left', ...(i ? {} : { colSpan: lead }) }))] : [])] } };
}
export function tableDoc(r: TableReport, h: Letterhead, day: string, signs = ['Người lập', 'Kế toán', 'Thủ trưởng đơn vị']) {
  const wide = r.columns.reduce((n, c) => n + c.width, 0) > 95, page = (wide ? 841.89 : 595.28) - 68;
  return { pageSize: 'A4', pageOrientation: wide ? 'landscape' : 'portrait', pageMargins: [34, 30, 34, 34], defaultStyle: { font: 'TimesNewRoman', fontSize: 12 }, info: { title: r.title }, footer: (p: number, n: number) => ({ text: `Trang ${p}/${n}`, alignment: 'center', fontSize: 9, margin: [0, 8, 0, 0] }),
    content: [docHead(h), { text: r.title.toUpperCase(), bold: true, fontSize: 15, alignment: 'center', margin: [0, 14, 0, 2] }, { text: r.note, italics: true, alignment: 'center', margin: [0, 0, 0, 8] }, pdfTable(r, page), { text: dayText(h, day), italics: true, alignment: 'right', margin: [0, 10, 0, 0] }, signRow(signs.map((title) => ({ title })))] };
}
