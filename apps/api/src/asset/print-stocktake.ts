/**
 * Khung in kiểm kê (A4 ngang), dùng chung cho bảng tổng hợp, bản chi tiết, bản chênh lệch và bảng của từng khoa.
 * Bảng tổng hợp giữ y nguyên bản cũ theo yêu cầu của bệnh viện: không sửa bố cục, cỡ chữ, độ rộng cột.
 */
import { SUMMARY_KEYS, moneyWords, type SummaryKey, type SummaryNumbers, type SummarySection } from '@qlbs/rules';

export interface StocktakePrint {
  parentOrgName: string;
  hospitalName: string;
  title: string;
  subtitle: string;
  scopeText: string;
  /** yyyy-mm-dd — ngày chốt sổ */
  snapshotDate: string;
  placeDateText: string;
  draft: boolean;
  /** Thành tiền đang tạm tính theo sổ sách (đợt chưa quét) */
  valueByBook?: boolean;
  sections: SummarySection[];
  total: SummaryNumbers;
  signatures: { title: string; names: string[] }[];
  /** Phụ lục từng chiếc: thiết bị Thừa/ngoài sổ, bổ sung trong đợt, hồ sơ đã xoá trong đợt */
  appendix?: { code: string; name: string; serial: string; department: string; checkedBy: string; note: string }[];
  appendixTitle?: string;
  /** Mỗi tài sản một dòng: cột Mã số rộng hơn để đủ mã tài sản. */
  detail?: boolean;
  emptyText?: string;
  conclusion?: string;
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
export const roman = (n: number) => ROMAN[n] ?? String(n);
const num = (v: number) => (v ? Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '-');
export const dot = (iso: string) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '…');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Ô tiêu đề chữ dọc (xoay 90°, đọc từ dưới lên) — giống ô xoay chữ trong Excel */
function vertical(lines: string[], height: number, width = 20, fontSize = 7.5, bold = true) {
  const lh = fontSize * 1.15;
  const x0 = width / 2 - ((lines.length - 1) * lh) / 2 + fontSize * 0.35;
  const texts = lines
    .map((t, i) => `<text x="0" y="0" transform="translate(${(x0 + i * lh).toFixed(2)},${(height / 2).toFixed(2)}) rotate(-90)" text-anchor="middle" font-family="TimesNewRoman" font-size="${fontSize}" font-weight="${bold ? 'bold' : 'normal'}">${esc(t)}</text>`)
    .join('');
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${texts}</svg>`, width, height, alignment: 'center' as const };
}

const NUMERIC_COLS: readonly SummaryKey[] = SUMMARY_KEYS;

function page(input: StocktakePrint) {
  const H1 = 26; // tầng 1
  const H2 = 13; // tầng 2
  const H3 = 56; // tầng 3 (chữ dọc)
  const HALL = H1 + H2 + H3;
  const hs = { bold: true, fontSize: 7.5, alignment: 'center' as const };
  const mid = (text: string, total = HALL, extra: Record<string, unknown> = {}) => ({ text, ...hs, margin: [0, Math.max(0, total / 2 - 6), 0, 0], ...extra });
  const ph = {}; // ô bị gộp (colSpan/rowSpan)

  const header1 = [
    { ...mid('TT'), rowSpan: 3 }, { ...mid('Mã\nsố', HALL - 4), rowSpan: 3 }, { ...mid('Danh mục'), rowSpan: 3 }, { ...mid('ĐVT'), rowSpan: 3 }, { ...mid('Đơn giá'), rowSpan: 3 },
    { ...vertical(['Số lượng KK ngày', `01.01.${input.snapshotDate.slice(0, 4)}`], HALL - 4, 20), rowSpan: 3 },
    { text: 'Số lượng\ntăng giảm', ...hs, colSpan: 2, rowSpan: 2, margin: [0, 6, 0, 0] }, ph,
    { text: `Số lượng KK 0h\nngày ${dot(input.snapshotDate)}`, ...hs, colSpan: 3 }, ph, ph,
    { text: 'Số lượng\nchênh\nlệch', ...hs, colSpan: 2, rowSpan: 2 }, ph,
    { text: 'Phân cấp\nchất lượng', ...hs, colSpan: 5, rowSpan: 2, margin: [0, 6, 0, 0] }, ph, ph, ph, ph,
    { text: 'Phân bố', ...hs, colSpan: 3, rowSpan: 2, margin: [0, 10, 0, 0] }, ph, ph,
    { text: 'SL không\nthích hợp\nvới n.vụ', ...hs, colSpan: 2, rowSpan: 2 }, ph,
    { ...vertical(['Ghi chú'], HALL - 4, 18), rowSpan: 3 },
  ];
  const header2 = [
    ph, ph, ph, ph, ph, ph, ph, ph,
    { ...vertical(['SL sổ sách'], H2 + H3 - 4, 20), rowSpan: 2 },
    { text: 'Thực tế kiểm kê', ...hs, colSpan: 2 }, ph,
    ph, ph, ph, ph, ph, ph, ph, ph, ph, ph, ph, ph, ph,
  ];
  const v3 = (lines: string[], w = 20) => vertical(lines, H3 - 4, w);
  const header3 = [
    ph, ph, ph, ph, ph, ph,
    v3(['Tăng']), v3(['Giảm']), ph, v3(['SL thực tế']), { ...mid('Thành tiền', H3) }, v3(['Thừa']), v3(['Thiếu']),
    ...[1, 2, 3, 4, 5].map((g) => ({ ...mid(String(g), H3) })),
    v3(['Kho cấp bộ']), v3(['Kho đơn vị']), v3(['Cơ sở', 'sản xuất'], 22), v3(['Đề nghị', 'điều đi'], 22), v3(['Xin thanh lý']),
    ph,
  ];
  const numbering = ['A', 'B', 'C', 'D', 'E', ...NUMERIC_COLS.map((_, i) => String(i + 1)), String(NUMERIC_COLS.length + 1)].map((t) => ({ text: t, fontSize: 6.5, italics: true, alignment: 'center' as const }));

  const body: unknown[][] = [header1, header2, header3, numbering];
  const sectionFill = '#F8CBAD';
  const numCells = (r: SummaryNumbers, extra: Record<string, unknown> = {}) => NUMERIC_COLS.map((k) => ({ text: num(r[k]), alignment: (k === 'realCost' && r[k] ? 'right' : 'center') as 'right' | 'center', ...extra }));
  input.sections.forEach((s, si) => {
    const st = { bold: true, fillColor: sectionFill };
    body.push([{ text: roman(si + 1), alignment: 'center', ...st }, { text: '', ...st }, { text: s.name, ...st }, { text: '', ...st }, { text: '', ...st }, ...numCells(s, st), { text: ' ', ...st }]);
    s.rows.forEach((r, ri) =>
      body.push([
        { text: String(ri + 1), alignment: 'center' },
        { text: r.code, bold: true, alignment: 'center' },
        r.detail ? { text: [`${r.name}\n`, { text: r.detail, italics: true, fontSize: 6.8 }] } : { text: r.name },
        { text: r.unit, alignment: 'center' },
        { text: num(r.unitPrice), alignment: r.unitPrice ? 'right' : 'center' },
        ...numCells(r),
        { text: r.note, fontSize: 7 },
      ]),
    );
  });
  if (!input.sections.length) body.push([{ text: input.emptyText ?? 'Không có dữ liệu kiểm kê', colSpan: 5 + NUMERIC_COLS.length + 1, italics: true, alignment: 'center' }, ...Array(5 + NUMERIC_COLS.length).fill(ph)]);
  body.push([{ text: 'TỔNG CỘNG', colSpan: 5, bold: true, alignment: 'center' }, ph, ph, ph, ph, ...numCells(input.total, { bold: true }), { text: '' }]);

  // Độ rộng (pt) theo tỉ lệ bảng Excel gốc; cột Danh mục lấy phần còn lại (~135pt trên A4 ngang)
  const widths: (number | string)[] = [18, input.detail ? 47 : 34, '*', 26, 52, 20, 20, 20, 20, 20, 62, 20, 20, 20, 20, 20, 20, 20, 20, 20, 22, 22, 20, 60];
  // Khối ký giống mẫu Excel: một hàng chức danh (IN HOA) → khoảng trống ký → một hàng "Cấp bậc Họ tên"; tối đa 6 người/hàng
  const sigRows: unknown[] = [];
  const sigs = input.signatures;
  const perRow = sigs.length <= 6 ? Math.max(1, sigs.length) : Math.ceil(sigs.length / Math.ceil(sigs.length / 6));
  for (let i = 0; i < sigs.length; i += perRow) {
    const chunk = sigs.slice(i, i + perRow);
    sigRows.push({
      columns: chunk.map((s) => ({
        width: '*',
        stack: [
          { text: s.title.toUpperCase(), bold: true, alignment: 'center', fontSize: 10.5 },
          { text: s.names.filter(Boolean).join('\n') || ' ', bold: true, alignment: 'center', fontSize: 10.5, margin: [0, 54, 0, 0] },
        ],
      })),
      columnGap: 6,
      margin: [0, i ? 16 : 4, 0, 0],
      unbreakable: true,
    });
  }

  const content: unknown[] = [
    {
      columns: [
        { width: '45%', stack: [{ text: input.parentOrgName.toUpperCase(), alignment: 'center', fontSize: 11 }, { text: input.hospitalName.toUpperCase(), bold: true, alignment: 'center', fontSize: 11 }] },
        { width: '*', text: '' },
      ],
    },
    { text: input.title, bold: true, fontSize: 15, alignment: 'center', margin: [0, 8, 0, 0] },
    ...(input.subtitle ? [{ text: input.subtitle, italics: true, fontSize: 10, alignment: 'center', margin: [0, 2, 0, 0] }] : []),
    ...(input.scopeText ? [{ text: `Phạm vi: ${input.scopeText}`, fontSize: 9.5, alignment: 'center', margin: [0, 1, 0, 0] }] : []),
    ...(input.draft ? [{ text: '(Đợt kiểm kê chưa hoàn tất — số liệu tạm tính)', italics: true, color: '#b91c1c', fontSize: 9, alignment: 'center', margin: [0, 1, 0, 0] }] : []),
    {
      margin: [0, 6, 0, 0],
      fontSize: 8,
      table: { headerRows: 4, dontBreakRows: true, widths, body, heights: (row: number) => (row === 0 ? H1 : row === 1 ? H2 : row === 2 ? H3 : undefined) },
      layout: { paddingLeft: () => 1.5, paddingRight: () => 1.5, paddingTop: () => 1.5, paddingBottom: () => 1.5, hLineWidth: () => 0.6, vLineWidth: () => 0.6 },
    },
    {
      stack: [
        {
          columns: [
            { width: 70, text: 'Thành tiền:', bold: true, fontSize: 11 },
            { width: '*', text: `${num(input.total.realCost)} đồng${input.valueByBook ? ' (tạm tính theo sổ sách — đợt chưa quét kiểm kê)' : ''}`, bold: true, fontSize: 11 },
          ],
        },
        {
          columns: [
            { width: 70, text: 'Bằng chữ:', italics: true, fontSize: 11 },
            { width: '*', text: `${moneyWords(input.total.realCost)}.`, italics: true, fontSize: 11 },
          ],
          margin: [0, 2, 0, 0],
        },
        ...(input.conclusion ? [{ columns: [{ width: 70, text: 'Kết luận:', bold: true, fontSize: 11 }, { width: '*', text: input.conclusion, fontSize: 11 }], margin: [0, 2, 0, 0] }] : []),
      ],
      margin: [60, 8, 0, 0],
      unbreakable: true,
    },
    ...(input.appendix?.length
      ? [{
          stack: [
            { text: input.appendixTitle ?? 'PHỤ LỤC: THIẾT BỊ THỪA / NGOÀI SỔ SÁCH, BỔ SUNG, HỒ SƠ ĐÃ XOÁ VÀ NGOÀI PHẠM VI TRONG ĐỢT', bold: true, fontSize: 11, alignment: 'center', margin: [0, 14, 0, 4] },
            {
              fontSize: 8.5,
              table: {
                headerRows: 1,
                widths: [24, 90, '*', 110, 130, 110, 170],
                body: [
                  ['TT', 'Mã tài sản', 'Tên tài sản', 'Serial', 'Khoa/phòng thực tế', 'Người kiểm', 'Ghi chú'].map((t) => ({ text: t, bold: true, alignment: 'center' })),
                  ...input.appendix.map((r, i) => [
                    { text: String(i + 1), alignment: 'center' }, { text: r.code }, { text: r.name }, { text: r.serial },
                    { text: r.department || 'Kho / chưa cấp phát' }, { text: r.checkedBy }, { text: r.note },
                  ]),
                ],
              },
              layout: { paddingLeft: () => 3, paddingRight: () => 3, paddingTop: () => 2, paddingBottom: () => 2, hLineWidth: () => 0.6, vLineWidth: () => 0.6 },
            },
          ],
        }]
      : []),
    {
      stack: [{ text: input.placeDateText, italics: true, fontSize: 10.5, margin: [20, 8, 0, 4] }, ...sigRows],
      unbreakable: true,
    },
  ];

  return content;
}

/** Nhiều bảng thì mỗi bảng sang trang mới và đánh số trang riêng, để tách ra gửi từng khoa. */
export function buildStocktakeDoc(first: StocktakePrint, ...more: StocktakePrint[]) {
  const parts = [first, ...more].map(page);
  for (const p of parts.slice(1)) (p[0] as Record<string, unknown>).pageBreak = 'before';
  // Trang đầu của từng bảng, pdfmake ghi vào dòng tên bảng lúc xếp chữ nên chân trang đọc lại được.
  const starts = () => parts.map((p) => (p[1] as { positions?: { pageNumber: number }[] }).positions?.[0]?.pageNumber ?? 1);
  return {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [22, 22, 22, 26],
    defaultStyle: { font: 'TimesNewRoman', fontSize: 9, lineHeight: 1.05 },
    info: { title: first.title },
    footer: (now: number, pages: number) => { const at = starts(), i = at.findLastIndex((n) => n <= now), from = at[i] ?? 1, to = (at[i + 1] ?? pages + 1) - 1; return { text: `Trang ${now - from + 1}/${to - from + 1}`, alignment: 'right', fontSize: 8, margin: [0, 6, 22, 0] }; },
    content: parts.flat(),
  };
}
