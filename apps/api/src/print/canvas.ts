/** Vẽ bản in theo toạ độ milimét, cho những mẫu phải đúng từng vị trí: biên bản kiểm kê, tem tài sản. */
import { createRequire } from 'node:module';
import { fontSet, type FontSet } from './fonts.ts';

export interface TextStyle { size: number; bold?: boolean; italic?: boolean; align?: 'left' | 'center' | 'right'; /** Giãn dòng, mặc định 1,35. */ line?: number; /** Thu nhỏ chữ cho vừa khung. */ shrink?: boolean; upper?: boolean; middle?: boolean; padX?: number; padY?: number; fill?: string; border?: number }
interface Pdf {
  font(name: string): Pdf; fontSize(n: number): Pdf; widthOfString(s: string, o?: object): number; text(s: string, x: number, y: number, o?: object): Pdf; registerFont(n: string, f: string | Buffer): Pdf; rect(x: number, y: number, w: number, h: number): Pdf; fill(c: string): Pdf; fillColor(c: string): Pdf;
  moveTo(x: number, y: number): Pdf; lineTo(x: number, y: number): Pdf; lineWidth(n: number): Pdf; stroke(c?: string): Pdf; addPage(): Pdf; on(e: string, f: (c: Buffer) => void): Pdf; end(): void;
}
const mine = createRequire(import.meta.url), maker = createRequire(mine.resolve('pdfmake')), PDFDocument = maker('@foliojs-fork/pdfkit') as new (o: object) => Pdf, qrOf = mine('pdfmake/src/qrEnc.js') as { measure(n: object): { _canvas: { x: number; y: number; w: number; h: number; color?: string; type: string }[]; _width: number } };
const PLAIN = { features: { kern: false } };
export const MM = 2.834645669;
/** Chiều cao chữ và đường chân chữ đúng như bộ vẽ bản cũ đã tính cho phông này. */
const TALL = (1825 + 443) / 2048, RISE = TALL - 0.443;

export class Canvas {
  readonly #pdf: Pdf; readonly #out: Buffer[] = [];
  static async open(widthMm: number, heightMm: number, title: string) { return new Canvas(widthMm, heightMm, title, await fontSet()); }
  private constructor(widthMm: number, heightMm: number, title: string, fonts: FontSet) {
    this.#pdf = new PDFDocument({ size: [widthMm * MM, heightMm * MM], margin: 0, info: { Title: title } }); this.#pdf.on('data', (c) => this.#out.push(c)); for (const [n, d] of Object.entries(fonts)) this.#pdf.registerFont(n, d);
  }
  #face(s: TextStyle) { return s.bold ? s.italic ? 'boldItalic' : 'bold' : s.italic ? 'italic' : 'regular'; }
  width(t: string, s: TextStyle, size = s.size) { return t ? this.#pdf.font(this.#face(s)).fontSize(size).widthOfString(t, PLAIN) : 0; }
  /** Ngắt dòng theo từ; từ dài hơn cả ô thì cắt theo ký tự. `max` tính bằng điểm. */
  wrap(text: string, s: TextStyle, size: number, max: number): string[] {
    const out: string[] = [];
    for (const p of text.replace(/\r/g, '').replace(/\t/g, '    ').split('\n')) {
      if (!p) { out.push(''); continue; } let line = '';
      for (const word of p.split(/ +/)) {
        const next = line ? `${line} ${word}` : word; if (this.width(next, s, size) > max && line) { out.push(line); line = word; } else line = next;
        if (this.width(line, s, size) > max) { let part = ''; for (const ch of line) { if (this.width(part + ch, s, size) > max && part) { out.push(part); part = ch; } else part += ch; } line = part; }
      }
      out.push(line);
    }
    return out;
  }
  /** Chữ trong khung, đơn vị điểm, gốc ở góc trên bên trái. */
  box(x: number, y: number, w: number, h: number, raw: string, s: TextStyle) {
    const pdf = this.#pdf, px = (s.padX ?? 0) * MM, py = (s.padY ?? 0) * MM, iw = Math.max(1, w - px * 2), ih = Math.max(1, h - py * 2), text = s.upper ? raw.toLocaleUpperCase('vi-VN') : raw, lh = s.line ?? 1.35; if (s.fill) pdf.rect(x, y, w, h).fill(s.fill);
    let size = s.size, lines = this.wrap(text, s, size, iw); if (s.shrink !== false) for (let i = 0; lines.length * size * lh > ih + 0.5 && size > 5 && i < 40; i++) { size -= 0.25; lines = this.wrap(text, s, size, iw); }
    const step = size * lh, base = (step - TALL * size) / 2 + RISE * size; let at = y + py + (s.middle ? (ih - lines.length * step) / 2 : 0); pdf.fillColor('#000000');
    for (const l of lines) { if (l) { const lw = this.width(l, s, size), lx = s.align === 'center' ? x + px + (iw - lw) / 2 : s.align === 'right' ? x + w - px - lw : x + px; pdf.font(this.#face(s)).fontSize(size).text(l, lx, at + base, { ...PLAIN, lineBreak: false, baseline: 'alphabetic' }); } at += step; }
    if (s.border) { pdf.lineWidth(s.border * MM); for (const [a, b, c, e] of [[x, y, x + w, y], [x + w, y, x + w, y + h], [x, y + h, x + w, y + h], [x, y, x, y + h]] as const) pdf.moveTo(a, b).lineTo(c, e).stroke('#000000'); }
  }
  put(x: number, y: number, w: number, h: number, text: string, s: Partial<TextStyle> = {}) { this.box(x * MM, y * MM, w * MM, h * MM, text, { size: 12, ...s }); }
  line(x1: number, y1: number, x2: number, y2: number, wide = 0.2, color = '#000000') { this.#pdf.lineWidth(wide * MM).moveTo(x1 * MM, y1 * MM).lineTo(x2 * MM, y2 * MM).stroke(color); }
  qr(x: number, y: number, side: number, text: string) {
    const { _canvas: l, _width: full } = qrOf.measure({ qr: text, eccLevel: 'M', fit: 200, foreground: 'black', background: 'white' }), k = (side * MM) / full;
    for (const r of l) if (r.color === 'black') this.#pdf.rect(x * MM + r.x * k, y * MM + r.y * k, r.w * k, r.h * k).fill('#000000');
  }
  page() { this.#pdf.addPage(); }
  done(): Promise<Buffer> { return new Promise((ok) => { this.#pdf.on('end', () => ok(Buffer.concat(this.#out))); this.#pdf.end(); }); }
}
