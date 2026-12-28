/** Dựng PDF từ bản khai pdfmake. Tách riêng, không đụng cơ sở dữ liệu, để luồng phụ nạp nhanh. */
import { createRequire } from 'node:module';
import type { FontSet } from './fonts.ts';

const PdfPrinter = createRequire(import.meta.url)('pdfmake') as new (fonts: object) => { createPdfKitDocument(doc: unknown): NodeJS.ReadableStream & { end(): void } };

export const render = (doc: object, f: FontSet): Promise<Buffer> => new Promise((ok, fail) => {
  const out: Buffer[] = [], d = new PdfPrinter({ TimesNewRoman: { normal: f.regular, bold: f.bold, italics: f.italic, bolditalics: f.boldItalic } }).createPdfKitDocument(doc);
  d.on('data', (c: Buffer) => out.push(c)); d.on('end', () => ok(Buffer.concat(out))); d.on('error', fail); d.end();
});
