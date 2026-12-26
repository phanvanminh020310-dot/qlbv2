/** So trang in lịch khám của từng tuần giữa bản cũ và bản mới. Chạy: DATABASE_URL=… node tools/doi-chieu/lich-in.ts < lich-cu.json */
import { text } from 'node:stream/consumers';
import { eq } from 'drizzle-orm';
import { openDb } from '../../apps/api/src/db/client.ts';
import { dutyWeeks } from '../../apps/api/src/db/schema/index.ts';
import { buildSchedulePrintDoc } from '../../apps/api/src/duty/print-layout.ts';
import { printInput } from '../../apps/api/src/duty/print.ts';
import { Settings } from '../../apps/api/src/settings/service.ts';

const cu = JSON.parse(await text(process.stdin)) as Record<string, unknown>, mo = await openDb(process.env.DATABASE_URL!); let lech = 0;
/** Các chỗ khác nhau; tên người được thay bằng độ dài để kết quả in ra không lộ danh tính. */
const khac = (a: unknown, b: unknown, o = ''): string[] => { if (JSON.stringify(a) === JSON.stringify(b)) return []; if (a && b && typeof a === 'object' && typeof b === 'object') return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => khac((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${o}.${k}`)); const g = (v: unknown) => (typeof v === 'string' ? `chữ dài ${v.length}` : JSON.stringify(v)?.slice(0, 60)); return [`${o}: cũ ${g(a)}, mới ${g(b)}`]; };
try {
  const conf = new Settings(mo.db);
  for (const [id, a] of Object.entries(cu)) { const [w] = await mo.db.select().from(dutyWeeks).where(eq(dutyWeeks.id, Number(id))), b = w && JSON.parse(JSON.stringify(buildSchedulePrintDoc(await printInput(mo.db, conf, w)))), k = khac(a, b); if (k.length) lech++; console.log(`Tuần ${w?.startDay ?? id}: ${k.length ? `KHÁC ${k.length} chỗ\n  ${k.slice(0, 6).join('\n  ')}` : 'giống từng ký tự'}`); }
} finally { await mo.close(); }
process.exitCode = lech ? 1 : 0;
