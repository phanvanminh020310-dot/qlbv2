import { createRequire } from 'node:module';
import type { FastifyReply } from 'fastify';
import { plain } from '../lib/text.ts';
import { pdfmakeToDocx } from './docx.ts';
import { fontSet } from './fonts.ts';

const PdfPrinter = createRequire(import.meta.url)('pdfmake') as new (fonts: object) => { createPdfKitDocument(doc: unknown): NodeJS.ReadableStream & { end(): void } };

export async function toPdf(doc: object): Promise<Buffer> {
  const f = await fontSet(), fonts = { TimesNewRoman: { normal: f.regular, bold: f.bold, italics: f.italic, bolditalics: f.boldItalic } };
  return new Promise((ok, fail) => {
    const out: Buffer[] = [], d = new PdfPrinter(fonts).createPdfKitDocument(doc);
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
