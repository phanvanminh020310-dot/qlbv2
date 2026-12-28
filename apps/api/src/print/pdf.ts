import type { FastifyReply } from 'fastify';
import { plain } from '../lib/text.ts';
import { pdfmakeToDocx } from './docx.ts';
import { fontSet } from './fonts.ts';
import { render } from './render.ts';

export const toPdf = async (doc: object): Promise<Buffer> => render(doc, await fontSet());
export const toDocx = (doc: object, creator: string) => pdfmakeToDocx(doc as Record<string, unknown>, { fonts: { TimesNewRoman: 'Times New Roman' }, creator });

const TYPES = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
export type FileKind = keyof typeof TYPES;
export function sendFile(reply: FastifyReply, kind: FileKind, name: string, data: Buffer) {
  const ascii = plain(name).replace(/[^a-z0-9._-]+/g, '-');
  return reply.header('content-type', TYPES[kind]).header('cache-control', 'no-store').header('content-disposition', `${kind === 'pdf' ? 'inline' : 'attachment'}; filename="${ascii}.${kind}"; filename*=UTF-8''${encodeURIComponent(name)}.${kind}`).send(data);
}
