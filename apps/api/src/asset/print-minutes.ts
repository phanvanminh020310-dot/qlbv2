/**
 * Biên bản kiểm kê (A4 ngang). Mẫu này giữ y nguyên bản cũ theo yêu cầu của bệnh viện: vị trí, cỡ chữ, độ rộng cột,
 * cách ngắt dòng và cách sang trang đều chép theo. Không sửa bố cục ở đây khi chưa có yêu cầu.
 */
import { Canvas, MM, type TextStyle } from '../print/canvas.ts';

export interface MinutesRow { code: string; nameText: string; placeText: string; bookQty: string; bookCost: string; realQty: string; realCost: string; diffQty: string; diffCost: string; resultText: string }
export interface MinutesPrint {
  parentOrgName: string; hospitalName: string; code: string; inventoryName: string; placeDateText: string; snapshotText: string; decisionText: string; scopeText: string;
  committeeText: string; summaryText: string; detailNote: string; conclusion: string; creatorName: string; chairName: string; approverName: string; items: MinutesRow[];
}
const W = 297, H = 210, TOP = 10, BOTTOM = 12, L = 15, FULL = 267;

export async function buildMinutes(d: MinutesPrint): Promise<Buffer> {
  const pdf = await Canvas.open(W, H, `Biên bản kiểm kê ${d.code}`), put = pdf.put.bind(pdf), mid = { align: 'center' as const };

  put(L, 10, 100, 5, d.parentOrgName, { ...mid, size: 11, upper: true }); put(L, 15, 100, 5, d.hospitalName, { ...mid, size: 11, bold: true, upper: true }); put(L, 21, 100, 5, `Số: ${d.code}`, { ...mid, size: 11 });
  put(162, 10, 120, 5, 'CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM', { ...mid, size: 11, bold: true }); put(162, 15, 120, 5, 'Độc lập - Tự do - Hạnh phúc', { ...mid, bold: true });
  pdf.line(199.5, 20.6, 244.5, 20.6, 0.3); put(162, 22, 120, 5, d.placeDateText, { ...mid, italic: true });
  put(L, 30, FULL, 8, 'BIÊN BẢN KIỂM KÊ TÀI SẢN', { ...mid, size: 15, bold: true }); put(L, 38, FULL, 6, d.inventoryName, { ...mid, italic: true });
  put(L, 46, FULL, 6, d.snapshotText); put(L, 52, FULL, 6, `Căn cứ: ${d.decisionText}`); put(L, 58, FULL, 6, `Phạm vi kiểm kê: ${d.scopeText}`);
  put(L, 64, FULL, 6, 'Hội đồng / Ban kiểm kê gồm:', { bold: true }); put(L + 5, 70, 262, 16, d.committeeText, { line: 1.25 }); put(L, 87, FULL, 6, 'Kết quả kiểm kê:', { bold: true }); put(L + 5, 93, 262, 11, d.summaryText, { line: 1.25 }); put(L, 105, FULL, 6, d.detailNote, { italic: true });

  const COLS: [string, number, (r: MinutesRow, i: number) => string, 'left' | 'center' | 'right'][] = [['STT', 9, (_r, i) => String(i + 1), 'center'], ['Mã tài sản', 27, (r) => r.code, 'left'], ['Tên tài sản', 50, (r) => r.nameText, 'left'], ['Nơi sử dụng (sổ sách)', 36, (r) => r.placeText, 'left'], ['Sổ sách SL', 11, (r) => r.bookQty, 'center'], ['Sổ sách nguyên giá', 23, (r) => r.bookCost, 'right'],
    ['Kiểm kê SL', 11, (r) => r.realQty, 'center'], ['Kiểm kê nguyên giá', 23, (r) => r.realCost, 'right'], ['Chênh lệch SL', 12, (r) => r.diffQty, 'center'], ['Chênh lệch nguyên giá', 23, (r) => r.diffCost, 'right'], ['Kết quả / ghi chú', 42, (r) => r.resultText, 'left']];
  // Tiêu đề và thân bảng theo cột: cột nào căn trái, phải thì tiêu đề cột đó cũng vậy, như mẫu cũ.
  const sum = COLS.reduce((n, c) => n + c[1], 0), cw = COLS.map((c) => (c[1] / sum) * FULL * MM), head: TextStyle = { size: 9.5, bold: true, middle: true, padX: 1, padY: 0.8, shrink: false, fill: '#f1f5f9', border: 0.25 }, body: TextStyle = { size: 9.5, middle: true, padX: 1, padY: 0.6, shrink: false, border: 0.2 };
  const tall = (v: string[], s: TextStyle, min: number) => Math.max(...v.map((x, i) => Math.max(min * MM, pdf.wrap(x, s, s.size, Math.max(4, cw[i]! - s.padX! * 2 * MM)).length * s.size * 1.35 + s.padY! * 2 * MM)));
  let page = 0, y = 111 * MM; const limit = (H - BOTTOM) * MM, next = () => { pdf.page(); page++; y = TOP * MM; }, row = (v: string[], s: TextStyle, h: number) => { let x = L * MM; v.forEach((t, i) => { pdf.box(x, y, cw[i]!, h, t, { ...s, align: COLS[i]![3] }); x += cw[i]!; }); y += h; };
  const titles = COLS.map((c) => c[0]), headH = tall(titles, head, 7); row(titles, head, headH);
  d.items.forEach((r, i) => { const v = COLS.map((c) => c[2](r, i)), h = tall(v, body, 6); if (y + h > limit + 0.5) { next(); row(titles, head, headH); } row(v, body, h); });

  // Phần kết luận và chữ ký đi liền một khối; không đủ chỗ thì sang trang mới.
  let dy = Math.max(0, y / MM - 123); if (183 + dy > H - BOTTOM + 0.01) { next(); dy = TOP - 127; }
  put(L, 127 + dy, FULL, 6, 'Kết luận và kiến nghị của Hội đồng kiểm kê:', { bold: true }); put(L + 5, 133 + dy, 262, 14, d.conclusion, { line: 1.25 });
  [['NGƯỜI LẬP', d.creatorName], ['KẾ TOÁN', ''], ['TRƯỞNG BAN KIỂM KÊ', d.chairName], ['THỦ TRƯỞNG ĐƠN VỊ', d.approverName]].forEach(([title, name], i) => { const x = L + i * 66.75; put(x, 150 + dy, 66.75, 5, title!, { ...mid, size: 11, bold: true }); put(x, 155 + dy, 66.75, 4.5, '(Ký, ghi rõ họ tên)', { ...mid, size: 10, italic: true }); put(x, 178 + dy, 66.75, 5, name!, { ...mid, size: 11, bold: true }); });
  return pdf.done();
}
