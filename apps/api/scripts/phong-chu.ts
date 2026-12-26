/** Đưa phông chữ gốc vào phần mềm từ dòng lệnh: node apps/api/scripts/phong-chu.ts <thư mục chứa tệp .ttf> */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FONT_FACES, type FontFace } from '@qlbs/contracts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db/client.ts';
import * as t from '../src/db/schema/index.ts';
import { saveFont } from '../src/print/fonts.ts';

const dir = process.argv[2] ?? '', files = existsSync(dir) ? readdirSync(dir).filter((x) => /\.ttf$/i.test(x)) : [];
if (!files.length) { console.log('Không có tệp phông chữ nào, bản in dùng phông đi kèm phần mềm.'); process.exit(0); }
const { db, close } = await openDb(loadConfig().databaseUrl), got = new Set<FontFace>();
for (const x of files) try { got.add((await db.transaction((tx) => saveFont(tx, readFileSync(join(dir, x)), null))).face); } catch (e) { console.log(`Bỏ qua ${x}: ${e instanceof Error ? e.message : String(e)}`); }
if (got.size) await db.insert(t.activities).values({ actorName: 'Dòng lệnh máy chủ', area: 'print', action: 'UPDATE', entity: 'print-font', entityId: '', summary: `Nạp phông Times New Roman gốc, ${got.size} kiểu chữ` });
await close(); console.log(`Phông chữ bản in: ${got.size}/4 kiểu Times New Roman gốc (${[...got].map((x) => FONT_FACES[x].toLowerCase()).join(', ')})`);
