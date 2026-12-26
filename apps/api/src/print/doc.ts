/** Dựng văn bản từ mẫu bệnh viện tự sửa: một mẫu ra cả PDF lẫn Word. */
import { parseDoc, type DocSpan } from '@qlbs/rules';
import { docHead, signRow, type Letterhead } from './table.ts';

export interface SignBox { title: string; name?: string; /** Lúc ký trên phần mềm; trống là chừa chỗ ký tay. */ at?: string }
export interface DocMake { title: string; body: string; data: Record<string, string>; head: Letterhead; signs: SignBox[]; blocks?: Record<string, object>; landscape?: boolean; fontSize?: number }
/** Mỗi phần của ô ký là một hàng nên giờ ký và họ tên luôn thẳng hàng, dù chức danh dài phải xuống dòng. */
const signCells = (l: SignBox[]) => {
  if (!l.some((s) => s.at)) return signRow(l); const row = (f: (s: SignBox) => object) => l.map((s) => ({ alignment: 'center', ...f(s) }));
  return { layout: 'noBorders', unbreakable: true, margin: [0, 14, 0, 0], table: { widths: l.map(() => '*'), dontBreakRows: true, body: [row((s) => ({ text: s.title.toUpperCase(), bold: true, fontSize: 11 })), row((s) => ({ text: s.at ? '(Đã ký trên phần mềm)' : '(Ký, ghi rõ họ tên)', italics: true, fontSize: 10 })), row((s) => ({ text: s.at || ' ', fontSize: 10, margin: [0, 14, 0, 0] })), row((s) => ({ text: s.name || ' ', bold: true, margin: [0, 14, 0, 0] }))] } };
};
export function makeDoc(m: DocMake): object {
  const size = m.fontSize ?? 13, text = (spans: DocSpan[]) => (spans.length ? spans : [{ text: ' ' }]), out: object[] = []; let rows: DocSpan[][][] = [];
  const flush = () => { if (!rows.length) return; const n = Math.max(...rows.map((r) => r.length)); out.push({ table: { widths: Array<string>(n).fill('*'), body: rows.map((r) => Array.from({ length: n }, (_, i) => ({ text: text(r[i] ?? []) }))) }, margin: [0, 4, 0, 6] }); rows = []; };
  for (const l of parseDoc(m.body, m.data)) {
    if (l.kind === 'row') { rows.push(l.cells); continue; } flush();
    if (l.kind === 'head') out.push(docHead(m.head)); else if (l.kind === 'gap') out.push({ text: ' ', fontSize: size * 0.6 }); else if (l.kind === 'page') out.push({ text: '', pageBreak: 'after' });
    else if (l.kind === 'sign') { for (let i = 0; i < m.signs.length; i += 4) out.push(signCells(m.signs.slice(i, i + 4))); } else if (l.kind === 'block') { const b = m.blocks?.[l.name]; if (b) out.push(b); }
    else if (l.kind === 'title') out.push({ text: text(l.spans), fontSize: size + 3, alignment: 'center', margin: [0, 4, 0, 4] }); else if (l.kind === 'bullet') out.push({ columns: [{ width: 14, text: '-' }, { width: '*', text: text(l.spans), alignment: 'justify' }], margin: [12, 1.5, 0, 1.5] });
    else out.push({ text: text(l.spans), alignment: l.kind === 'center' ? 'center' : l.kind === 'right' ? 'right' : 'justify', margin: [0, 2, 0, 2] });
  }
  flush();
  return { pageSize: 'A4', pageOrientation: m.landscape ? 'landscape' : 'portrait', pageMargins: [56, 42, 42, 42], defaultStyle: { font: 'TimesNewRoman', fontSize: size, lineHeight: 1.15 }, info: { title: m.title }, content: out, footer: (p: number, n: number) => (n > 1 ? { text: `Trang ${p}/${n}`, alignment: 'center', fontSize: 9, margin: [0, 12, 0, 0] } : null) };
}
