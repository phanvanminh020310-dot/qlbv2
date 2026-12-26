import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { FastifyReply } from 'fastify';
import { plain } from '../lib/text.ts';
import { pdfmakeToDocx } from './docx.ts';

const PdfPrinter = createRequire(import.meta.url)('pdfmake') as new (fonts: object) => { createPdfKitDocument(doc: unknown): NodeJS.ReadableStream & { end(): void } };
const font = (f: string) => fileURLToPath(new URL(`../../assets/fonts/Tinos-${f}.ttf`, import.meta.url));
/** Tinos cùng độ rộng từng ký tự với Times New Roman nên xuống dòng giống hệt. */
const FONTS = { TimesNewRoman: { normal: font('Regular'), bold: font('Bold'), italics: font('Italic'), bolditalics: font('BoldItalic') } };

export function toPdf(doc: object): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const out: Buffer[] = [], d = new PdfPrinter(FONTS).createPdfKitDocument(doc);
    d.on('data', (c: Buffer) => out.push(c)); d.on('end', () => ok(Buffer.concat(out))); d.on('error', fail); d.end();
  });
}
export const toDocx = (doc: object, creator: string) => pdfmakeToDocx(doc as Record<string, unknown>, { fonts: { TimesNewRoman: 'Times New Roman' }, creator });

const TYPES = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
export type FileKind = keyof typeof TYPES;
export function sendFile(reply: FastifyReply, kind: FileKind, name: string, data: Buffer) {
  const ascii = plain(name).replace(/[^a-z0-9._-]+/g, '-');
  return reply.header('content-type', TYPES[kind]).header('cache-control', 'no-store').header('content-disposition', `${kind === 'pdf' ? 'inline' : 'attachment'}; filename="${ascii}.${kind}"; filename*=UTF-8''${encodeURIComponent(name)}.${kind}`).send(data);
}
