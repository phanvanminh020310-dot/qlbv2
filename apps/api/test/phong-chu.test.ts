import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import * as t from '../src/db/schema/index.ts';
import { setup, type Jar } from './helpers.ts';

let x: Awaited<ReturnType<typeof setup>>, boss: Jar, head: Jar;
beforeAll(async () => { x = await setup(); boss = (await x.login('quantri')).cookie; head = (await x.login('truongkhoa')).cookie; }, 60_000);
afterAll(() => x.close());

const tinos = (f: string) => readFileSync(new URL(`../assets/fonts/Tinos-${f}.ttf`, import.meta.url));
/** Tệp phông thử: chữ của Tinos, tên trong tệp đổi thành tên khác. Không để tệp gốc của Microsoft trong mã nguồn. */
function renamed(src: Buffer, family: string, style: string, ps: string) {
  const text = [[1, family], [2, style], [6, ps]] as const, body = text.map(([, s]) => Buffer.from(s, 'utf16le').swap16()), top = Buffer.alloc(6 + 12 * text.length); let at = 0;
  top.writeUInt16BE(text.length, 2); top.writeUInt16BE(top.length, 4);
  text.forEach(([id], i) => { [3, 1, 0x409, id, body[i]!.length, at].forEach((v, k) => top.writeUInt16BE(v, 6 + i * 12 + k * 2)); at += body[i]!.length; });
  const table = Buffer.concat([top, ...body]), out = Buffer.concat([src, Buffer.alloc((4 - (src.length % 4)) % 4), table]), start = out.length - table.length;
  for (let i = 0; i < src.readUInt16BE(4); i++) { const r = 12 + i * 16; if (src.toString('latin1', r, r + 4) === 'name') { out.writeUInt32BE(start, r + 8); out.writeUInt32BE(table.length, r + 12); } }
  return out;
}
const FILES = [['Regular', 'Regular', 'TimesNewRomanPSMT', 'regular'], ['Bold', 'Bold', 'TimesNewRomanPS-BoldMT', 'bold'], ['Italic', 'Italic', 'TimesNewRomanPS-ItalicMT', 'italic'], ['BoldItalic', 'Bold Italic', 'TimesNewRomanPS-BoldItalicMT', 'boldItalic']] as const;
const put = async (who: Jar, data: Buffer) => { const r = await x.app.inject({ method: 'PUT', url: '/api/print-fonts', cookies: who, headers: { 'content-type': 'font/ttf' }, payload: data }); return { code: r.statusCode, body: r.json() as { message: string; face?: string } }; };
const print = async () => (await x.app.inject({ method: 'POST', url: '/api/doc-templates/preview', cookies: boss, payload: { kind: 'record', body: '# {soPhieu}\n**đậm** __nghiêng__ thường' } })).rawPayload.toString('latin1');

it('chưa có tệp gốc thì in bằng phông thay thế, có rồi thì mọi kiểu chữ dùng đúng Times New Roman', async () => {
  expect((await x.call(boss, 'GET', '/print-fonts')).body.map((f: { original: boolean }) => f.original)).toEqual([false, false, false, false]); expect(await print()).toContain('+Tinos');
  for (const [file, style, ps, face] of FILES) expect(await put(boss, renamed(tinos(file), 'Times New Roman', style, ps))).toMatchObject({ code: 200, body: { face } });
  const pdf = await print(); expect(pdf).not.toContain('Tinos'); for (const ps of ['TimesNewRomanPSMT', 'TimesNewRomanPS-BoldMT', 'TimesNewRomanPS-ItalicMT']) expect(pdf).toContain(`+${ps}`);
  expect((await x.call(boss, 'GET', '/print-fonts')).body).toEqual(FILES.map(([, , , face]) => expect.objectContaining({ face, original: true, by: 'Trần Quốc Bảo' })));
  expect(await x.count(`activities where entity = 'print-font'`)).toBe(4);
  // Dữ liệu được phục hồi về lúc chưa có phông: bản in theo đúng dữ liệu, không cần bật lại phần mềm.
  await x.db.delete(t.printFonts); expect(await print()).toContain('+Tinos');
});
it('từ chối tệp không phải Times New Roman, tệp hỏng và người không có quyền', async () => {
  expect(await put(boss, tinos('Regular'))).toMatchObject({ code: 400, body: { message: 'Tệp này là phông Tinos. Bản in của phần mềm dùng Times New Roman.' } });
  expect(await put(boss, Buffer.from('khong phai phong'))).toMatchObject({ code: 400, body: { message: 'Tệp này không phải phông chữ .ttf' } });
  expect((await put(head, tinos('Regular'))).code).toBe(403); expect((await x.call(head, 'GET', '/print-fonts')).code).toBe(403); expect(await x.count('print_fonts')).toBe(0);
});
