/**
 * Phông chữ của mọi bản in. Bệnh viện đã tải Times New Roman gốc lên thì dùng đúng tệp đó.
 * Chưa có thì dùng Tinos đi kèm phần mềm: cùng độ rộng từng ký tự nên xuống dòng giống hệt, chỉ khác nét chữ.
 * Tệp phông nằm trong cơ sở dữ liệu nên đi cùng bản sao lưu.
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { FONT_FACES, type FontFace, type PrintFont } from '@qlbs/contracts';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { people as p, printFonts as f } from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { AppError } from '../lib/errors.ts';

const mine = createRequire(import.meta.url), maker = createRequire(mine.resolve('pdfmake'));
const kit = maker('@foliojs-fork/fontkit') as { create(b: Buffer): { familyName?: string; subfamilyName?: string; hasGlyphForCodePoint?(n: number): boolean } };
const spare = (x: string) => fileURLToPath(new URL(`../../assets/fonts/Tinos-${x}.ttf`, import.meta.url)), SPARE: Record<FontFace, string> = { regular: spare('Regular'), bold: spare('Bold'), italic: spare('Italic'), boldItalic: spare('BoldItalic') };
export type FontSet = Record<FontFace, string | Buffer>;
const FACES = Object.keys(FONT_FACES) as FontFace[], VIET = 'ĐđĂăÂâÊêÔôƠơƯưÀàẢảÃãẠạẤấẦầẨẩẪẫẬậẮắẰằẲẳẴẵẶặẺẻẼẽẸẹẾếỀềỂểỄễỆệỈỉĨĩỊịỌọỐốỒồỔổỖỗỘộỚớỜờỞởỠỡỢợŨũỤụỨứỪừỬửỮữỰựỲỳỶỷỸỹỴỵ';

/** Đọc tên và kiểu chữ ghi trong chính tệp phông, không tin tên tệp. */
export function readFont(data: Buffer): { face: FontFace; name: string } {
  let x: ReturnType<typeof kit.create>; try { x = kit.create(data); } catch { throw new AppError(400, 'Tệp này không phải phông chữ .ttf'); }
  const name = x.familyName?.trim(), style = (x.subfamilyName ?? '').toLowerCase(); if (!name || !x.hasGlyphForCodePoint) throw new AppError(400, 'Tệp này không phải phông chữ .ttf');
  if (name.toLowerCase() !== 'times new roman') throw new AppError(400, `Tệp này là phông ${name}. Bản in của phần mềm dùng Times New Roman.`);
  if ([...VIET].some((c) => !x.hasGlyphForCodePoint!(c.codePointAt(0)!))) throw new AppError(400, 'Tệp phông này thiếu chữ tiếng Việt');
  const bold = style.includes('bold'), italic = /italic|oblique/.test(style); return { face: bold && italic ? 'boldItalic' : bold ? 'bold' : italic ? 'italic' : 'regular', name };
}
export async function saveFont(tx: Tx, data: Buffer, by: number | null) {
  const x = readFont(data), v = { name: x.name, sha256: createHash('sha256').update(data).digest('hex'), data, updatedBy: by, updatedAt: new Date() };
  await tx.insert(f).values({ face: x.face, ...v }).onConflictDoUpdate({ target: f.face, set: v }); return x;
}

let from: Db | null = null; const have = new Map<FontFace, { sha: string; data: Buffer }>();
export const useFonts = (db: Db) => { from = db; };
/** Phông đang dùng. Chỉ đọc lại tệp khi nó vừa đổi, kể cả đổi do phục hồi dữ liệu; không hỏi được thì dùng phông đã có để vẫn in được. */
export async function fontSet(): Promise<FontSet> {
  if (from) try {
    const now = new Map((await from.select({ face: f.face, sha: f.sha256 }).from(f)).map((r) => [r.face, r.sha]));
    for (const x of FACES) { const sha = now.get(x); if (!sha) have.delete(x); else if (have.get(x)?.sha !== sha) { const [r] = await from.select({ data: f.data }).from(f).where(eq(f.face, x)); if (r) have.set(x, { sha, data: r.data }); } }
  } catch { /* giữ phông đang có */ }
  return Object.fromEntries(FACES.map((x) => [x, have.get(x)?.data ?? SPARE[x]])) as FontSet;
}

export function registerPrintFonts(app: FastifyInstance, db: Db) {
  useFonts(db); const setup = need('print.setup');
  app.addContentTypeParser('font/ttf', { parseAs: 'buffer', bodyLimit: 8 * 1_048_576 }, (_req, body, done) => done(null, body));
  app.get('/api/print-fonts', { preHandler: setup }, async (): Promise<PrintFont[]> => {
    const l = new Map((await db.select({ face: f.face, at: f.updatedAt, by: p.fullName }).from(f).leftJoin(p, eq(p.id, f.updatedBy))).map((r) => [r.face, r]));
    return FACES.map((face) => ({ face, original: l.has(face), updatedAt: l.get(face)?.at.toISOString() ?? null, by: l.get(face)?.by ?? '' }));
  });
  app.put('/api/print-fonts', { preHandler: setup, bodyLimit: 8 * 1_048_576 }, async (req) => {
    if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Chọn tệp phông chữ .ttf'); const data = req.body;
    const x = await db.transaction(async (tx) => { const y = await saveFont(tx, data, sessionOf(req).me.id); await record(tx, req, { area: 'print', action: 'UPDATE', entity: 'print-font', entityId: y.face, summary: `Tải phông ${y.name}, kiểu ${FONT_FACES[y.face].toLowerCase()}` }); return y; });
    return { message: `Đã nhận ${x.name}, kiểu ${FONT_FACES[x.face].toLowerCase()}`, face: x.face };
  });
}
