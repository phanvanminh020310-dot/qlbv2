/**
 * Bản Excel của khung in kiểm kê: cùng cột, cùng tiêu đề, cùng khối ký với bản PDF ở `print-stocktake.ts`, để in thẳng từ máy người dùng.
 * Mỗi bảng một trang tính (toàn viện rồi từng khoa). Dòng nhóm và dòng tổng là công thức, sửa số là tổng đổi theo.
 */
import ExcelJS from 'exceljs';
import { SUMMARY_KEYS, moneyWords, type SummaryNumbers } from '@qlbs/rules';
import { addTable, breakPages, fold, saveBook, sheetName, type Letterhead, type TableReport } from '../print/table.ts';
import { dot, roman, type StocktakePrint } from './print-stocktake.ts';

type Cell = ExcelJS.Cell;
const FONT = 'Times New Roman', EDGE = { style: 'thin' as const, color: { argb: 'FF000000' } }, BOX = { top: EDGE, left: EDGE, bottom: EDGE, right: EDGE }, SECTION = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFF8CBAD' } }, NUMBER = '#,##0;-#,##0;"-"';
/** Độ rộng cột theo điểm in, đúng bằng bản PDF; cột Danh mục lấy phần còn lại của khổ A4 ngang. */
const POINTS = (detail?: boolean) => [21, detail ? 50 : 37, detail ? 122 : 135, 29, 55, 23, 23, 23, 23, 23, 65, 23, 23, 23, 23, 23, 23, 23, 23, 23, 25, 25, 23, 63];
const COLS = 24, FIRST = 6, NOTE = 24, COST = FIRST + SUMMARY_KEYS.indexOf('realCost'), letter = (n: number) => String.fromCharCode(64 + n);

export function addStocktake(wb: ExcelJS.Workbook, name: string, x: StocktakePrint) {
  const ws = wb.addWorksheet(sheetName(wb, name), { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, firstPageNumber: 1, horizontalCentered: true, margins: { left: 0.3, right: 0.3, top: 0.3, bottom: 0.7, header: 0.2, footer: 0.25 } }, headerFooter: { oddFooter: '&R&"Times New Roman,Regular"&8Trang &P' } });
  const points = POINTS(x.detail); points.forEach((p, i) => { ws.getColumn(i + 1).width = Math.round((p * 96 / 72 / 7) * 100) / 100; });
  const wide = (from: number, to: number) => points.slice(from - 1, to).reduce((n, p) => n + p, 0);
  const lines = (text: string, size: number, room: number) => fold(text, size, room - 4), whole: [number, number][] = [];
  let at = 0;
  const put = (row: number, from: number, to: number, value: ExcelJS.CellValue, font: Partial<ExcelJS.Font>, align: Partial<ExcelJS.Alignment> = {}, last = row): Cell => { if (to > from || last > row) ws.mergeCells(row, from, last, to); const c = ws.getCell(row, from); c.value = value; c.font = { name: FONT, size: 11, ...font }; c.alignment = { vertical: 'middle', wrapText: true, ...align }; return c; };
  const line = (text: string, font: Partial<ExcelJS.Font>, from = 1, to = COLS, horizontal: 'left' | 'center' = 'center') => { at += 1; put(at, from, to, text, font, { horizontal }); const size = font.size ?? 11; ws.getRow(at).height = lines(text, size, wide(from, to)) * size * 1.3 + 1; };

  if (x.parentOrgName) line(x.parentOrgName.toUpperCase(), {}, 1, 8);
  line(x.hospitalName.toUpperCase(), { bold: true }, 1, 8); at += 1; ws.getRow(at).height = 6;
  line(x.title, { bold: true, size: 15 }); if (x.subtitle) line(x.subtitle, { italic: true, size: 10 }); if (x.scopeText) line(`Phạm vi: ${x.scopeText}`, { size: 9.5 }); if (x.draft) line('(Đợt kiểm kê chưa hoàn tất — số liệu tạm tính)', { italic: true, size: 9, color: { argb: 'FFB91C1C' } });
  at += 1; ws.getRow(at).height = 6;

  // Tiêu đề ba tầng và dòng đánh số cột, lặp lại ở mọi trang in.
  const top = at + 1, head = (row: number, from: number, text: string, to = from, last = row, up = false) => put(row, from, to, text, { bold: true, size: 7.5 }, { horizontal: 'center', ...(up ? { textRotation: 90 } : {}) }, last);
  ['TT', 'Mã\nsố', 'Danh mục', 'ĐVT', 'Đơn giá'].forEach((s, i) => head(top, i + 1, s, i + 1, top + 2));
  head(top, 6, `Số lượng KK ngày\n01.01.${x.snapshotDate.slice(0, 4)}`, 6, top + 2, true); head(top, 7, 'Số lượng\ntăng giảm', 8, top + 1); head(top, 9, `Số lượng KK 0h\nngày ${dot(x.snapshotDate)}`, 11); head(top, 12, 'Số lượng\nchênh\nlệch', 13, top + 1); head(top, 14, 'Phân cấp\nchất lượng', 18, top + 1); head(top, 19, 'Phân bố', 21, top + 1); head(top, 22, 'SL không\nthích hợp\nvới n.vụ', 23, top + 1); head(top, NOTE, 'Ghi chú', NOTE, top + 2, true);
  head(top + 1, 9, 'SL sổ sách', 9, top + 2, true); head(top + 1, 10, 'Thực tế kiểm kê', 11);
  ([[7, 'Tăng'], [8, 'Giảm'], [10, 'SL thực tế'], [12, 'Thừa'], [13, 'Thiếu'], [19, 'Kho cấp bộ'], [20, 'Kho đơn vị'], [21, 'Cơ sở\nsản xuất'], [22, 'Đề nghị\nđiều đi'], [23, 'Xin thanh lý']] as const).forEach(([c, s]) => head(top + 2, c, s, c, top + 2, true));
  head(top + 2, COST, 'Thành tiền'); [1, 2, 3, 4, 5].forEach((n) => head(top + 2, 13 + n, String(n)));
  for (let c = 1; c <= COLS; c++) put(top + 3, c, c, c <= 5 ? 'ABCDE'[c - 1]! : c - 5, { italic: true, size: 6.5 }, { horizontal: 'center' });
  [26, 13, 56, 10].forEach((h, i) => { ws.getRow(top + i).height = h; for (let c = 1; c <= COLS; c++) ws.getCell(top + i, c).border = BOX; }); at = top + 3;

  const figures = (row: number, v: SummaryNumbers, bold: boolean, sum?: (col: string) => string) => SUMMARY_KEYS.forEach((k, i) => { const c = ws.getCell(row, FIRST + i); c.value = sum ? { formula: sum(letter(FIRST + i)), result: v[k] } : v[k]; c.numFmt = NUMBER; c.font = { name: FONT, size: 8, bold }; c.alignment = { horizontal: k === 'realCost' && v[k] ? 'right' : 'center', vertical: 'top' }; });
  const frame = (row: number, fill = false) => { for (let c = 1; c <= COLS; c++) { const y = ws.getCell(row, c); y.border = BOX; if (fill) y.fill = SECTION; } }, small = { size: 8 }, top2 = { vertical: 'top' as const }, groups: number[] = [];
  x.sections.forEach((s, si) => {
    const own = at += 1; groups.push(own); put(own, 1, 1, roman(si + 1), { ...small, bold: true }, { ...top2, horizontal: 'center', wrapText: false, shrinkToFit: true }); put(own, 3, 3, s.name, { ...small, bold: true }, top2); ws.getRow(own).height = lines(s.name, 8.4, points[2]!) * 10.5 + 3.5; if (s.rows.length) whole.push([own, own + 1]); figures(own, s, true, (c) => (s.rows.length ? `SUM(${c}${own + 1}:${c}${own + s.rows.length})` : '0')); frame(own, true);
    s.rows.forEach((r, i) => {
      at += 1; put(at, 1, 1, i + 1, small, { ...top2, horizontal: 'center' }); put(at, 2, 2, r.code, { ...small, bold: true }, { ...top2, horizontal: 'center' });
      put(at, 3, 3, r.detail ? { richText: [{ text: `${r.name}\n`, font: { name: FONT, size: 8 } }, { text: r.detail, font: { name: FONT, size: 6.8, italic: true } }] } : r.name, small, top2);
      put(at, 4, 4, r.unit, small, { ...top2, horizontal: 'center' }); put(at, 5, 5, r.unitPrice, small, { ...top2, horizontal: r.unitPrice ? 'right' : 'center' }).numFmt = NUMBER; figures(at, r, false); put(at, NOTE, NOTE, r.note, { size: 7 }, top2); frame(at);
      ws.getRow(at).height = Math.max(lines(r.code, 8.4, points[1]!) * 10.5, lines(r.name, 8, points[2]!) * 10.5 + (r.detail ? lines(r.detail, 6.8, points[2]!) * 9 : 0), lines(r.note, 7, points[NOTE - 1]!) * 9.2) + 3.5;
    });
  });
  if (!x.sections.length) { at += 1; put(at, 1, COLS, x.emptyText ?? 'Không có dữ liệu kiểm kê', { ...small, italic: true }, { horizontal: 'center' }); ws.getRow(at).height = 15; frame(at); }
  const total = at += 1; put(total, 1, 5, 'TỔNG CỘNG', { ...small, bold: true }, { ...top2, horizontal: 'center' }); figures(total, x.total, true, (c) => (groups.length ? `SUM(${groups.map((g) => `${c}${g}`).join(',')})` : '0')); frame(total); ws.getRow(total).height = 14;

  at += 1; ws.getRow(at).height = 8;
  const say = (label: string, value: ExcelJS.CellValue, font: Partial<ExcelJS.Font>, text = '') => { at += 1; put(at, 2, 3, label, font, { horizontal: 'right' }); const c = put(at, 4, COLS, value, font, { horizontal: 'left', indent: 1 }); ws.getRow(at).height = lines(text, 11, wide(4, COLS)) * 14 + 1; return c; };
  say('Thành tiền:', { formula: `${letter(COST)}${total}`, result: x.total.realCost }, { bold: true }).numFmt = `#,##0" đồng${x.valueByBook ? ' (tạm tính theo sổ sách — đợt chưa quét kiểm kê)' : ''}"`;
  const words = `${moneyWords(x.total.realCost)}.`; say('Bằng chữ:', words, { italic: true }, words); if (x.conclusion) say('Kết luận:', x.conclusion, {}, x.conclusion); whole.push([total, at]);

  if (x.appendix?.length) {
    const parts: [number, number, string][] = [[1, 1, 'TT'], [2, 3, 'Mã tài sản'], [4, 9, 'Tên tài sản'], [10, 11, 'Serial'], [12, 16, 'Khoa/phòng thực tế'], [17, 20, 'Người kiểm'], [21, COLS, 'Ghi chú']];
    const add = (l: string[], bold: boolean) => { at += 1; parts.forEach(([a, b], i) => put(at, a, b, i || bold ? l[i]! : Number(l[i]), { size: 8.5, bold }, { horizontal: bold || !i ? 'center' : 'left' })); frame(at); ws.getRow(at).height = Math.max(...parts.map(([a, b], i) => lines(l[i]!, 8.5, wide(a, b)))) * 11.4 + 4; };
    at += 1; ws.getRow(at).height = 8; whole.push([at, at + 3]); line(x.appendixTitle ?? 'PHỤ LỤC: THIẾT BỊ THỪA / NGOÀI SỔ SÁCH, BỔ SUNG, HỒ SƠ ĐÃ XOÁ VÀ NGOÀI PHẠM VI TRONG ĐỢT', { bold: true }); add(parts.map((p) => p[2]), true);
    x.appendix.forEach((r, i) => add([String(i + 1), r.code, r.name, r.serial, r.department || 'Kho / chưa cấp phát', r.checkedBy, r.note], false));
  }

  at += 1; const dated = at; put(at, 2, COLS, x.placeDateText, { italic: true, size: 10.5 }, { horizontal: 'left' }); ws.getRow(at).height = 22;
  // Khối ký: mỗi hàng tối đa sáu người, chia đều theo bề rộng trang giấy.
  const signs = x.signatures, each = signs.length <= 6 ? Math.max(1, signs.length) : Math.ceil(signs.length / Math.ceil(signs.length / 6)), all = wide(1, COLS);
  for (let i = 0; i < signs.length; i += each) {
    const row = signs.slice(i, i + each), ends = row.map((_, k) => { let c = 1; while (c < COLS && wide(1, c) < (all * (k + 1)) / row.length - 6) c++; return k === row.length - 1 ? COLS : c; }), span = (k: number) => [k ? ends[k - 1]! + 1 : 1, ends[k]!] as const, name = at + 3; whole.push([i ? at + 1 : dated, name]);
    row.forEach((s, k) => { const [a, b] = span(k); put(at + 1, a, b, s.title.toUpperCase(), { bold: true, size: 10.5 }, { horizontal: 'center', vertical: 'top' }); put(name, a, b, s.names.filter(Boolean).join('\n'), { bold: true, size: 10.5 }, { horizontal: 'center', vertical: 'top' }); });
    const high = (f: (s: (typeof row)[number]) => string) => Math.max(...row.map((s, k) => lines(f(s), 10.5, wide(...span(k))))) * 14 + 2; ws.getRow(at + 1).height = high((s) => s.title.toUpperCase()); ws.getRow(at + 2).height = 46; ws.getRow(name).height = high((s) => s.names.join('\n') || ' '); at = name + (i + each < signs.length ? 1 : 0);
  }
  ws.pageSetup.printTitlesRow = `${top}:${top + 3}`; breakPages(ws, whole); ws.pageSetup.printArea = `A1:${letter(COLS)}${at}`; ws.views = [{ state: 'frozen', ySplit: top + 3, showGridLines: false }];
}

export async function buildStocktakeXlsx(pages: { name: string; page: StocktakePrint }[], lists: { name: string; report: TableReport }[], h: Letterhead): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(); for (const p of pages) addStocktake(wb, p.name, p.page); for (const l of lists) addTable(wb, l.name, l.report, h); return saveBook(wb);
}
