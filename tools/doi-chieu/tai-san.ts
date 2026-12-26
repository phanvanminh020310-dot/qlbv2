/** So bản in kiểm kê (từng nét vẽ) và hao mòn từng tài sản với bản cũ. Chạy: DATABASE_URL=… PDFJS=… node tools/doi-chieu/tai-san.ts < tai-san-cu.json */
import { text } from 'node:stream/consumers';
import Fastify from 'fastify';
import type { Me } from '@qlbs/contracts';
import { PERMISSIONS } from '@qlbs/rules';
import { registerAssetPrint } from '../../apps/api/src/asset/print.ts';
import { registerWear } from '../../apps/api/src/asset/wear.ts';
import { openDb } from '../../apps/api/src/db/client.ts';
import { Settings } from '../../apps/api/src/settings/service.ts';

const cu = JSON.parse(await text(process.stdin)) as { in: Record<string, string>; haoMon: Record<string, number[][]> }, mo = await openDb(process.env.DATABASE_URL!); let lech = 0;
// Đọc trang in bằng pdfjs (đường dẫn trong PDFJS), không cần cài vào phần mềm.
interface Muc { str: string; transform: number[]; height: number } interface Trang { getTextContent(): Promise<{ items: Muc[] }>; getViewport(o: object): { width: number; height: number }; getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }> }
const pdfjs = (await import(process.env.PDFJS!)) as { getDocument(o: object): { promise: Promise<{ numPages: number; getPage(n: number): Promise<Trang>; destroy(): Promise<void> }> }; OPS: Record<string, number> };
/** Mỗi trang: khổ giấy, từng dòng chữ kèm chỗ đứng, từng nét kẻ. Hai bộ vẽ cắt chữ thành đoạn khác nhau nên ghép lại theo dòng và ô. */
async function doc(pdf: Buffer) {
  const f = await pdfjs.getDocument({ data: new Uint8Array(pdf), verbosity: 0, useSystemFonts: false, disableFontFace: true }).promise, out: { kho: string; chu: { x: number; y: number; s: string; co: number }[] }[] = [];
  for (let n = 1; n <= f.numPages; n++) {
    const t = await f.getPage(n), v = t.getViewport({ scale: 1 }), chu = (await t.getTextContent()).items.filter((m) => m.str?.trim()).map((m) => ({ x: m.transform[4]!, y: m.transform[5]!, s: m.str.normalize('NFC').replace(/\s+/g, ''), co: Math.hypot(m.transform[0]!, m.transform[1]!) }));
    chu.sort((a, b) => (Math.abs(a.y - b.y) > 0.6 ? b.y - a.y : a.x - b.x)); out.push({ kho: `${v.width.toFixed(0)}x${v.height.toFixed(0)}`, chu });
  }
  await f.destroy(); return out;
}
const app = Fastify(), access = Object.fromEntries(Object.keys(PERMISSIONS).map((k) => [k, 'ALL'])), me = { id: 0, isSuperAdmin: true, access } as unknown as Me;
app.addHook('onRequest', async (req) => { (req as unknown as { session: object }).session = { id: 0, me }; });
registerAssetPrint(app, mo.db, new Settings(mo.db)); registerWear(app, mo.db);
try {
  for (const [k, b64] of Object.entries(cu.in)) {
    const [id, q] = k.split('|'), r = await app.inject(`/api/stocktakes/${id}/print?${q}`); if (r.statusCode !== 200) { lech++; console.log(k, r.statusCode, r.body.slice(0, 200)); continue; }
    const a = await doc(Buffer.from(b64, 'base64')), b = await doc(r.rawPayload); let khac = 0, doi = 0, xa = 0, kyTu = 0, dau = '';
    for (let t = 0; t < Math.max(a.length, b.length); t++) {
      const x = a[t], y = b[t], ca = x?.chu.map((c) => c.s).join('') ?? '', cb = y?.chu.map((c) => c.s).join('') ?? ''; kyTu += ca.length;
      if (x?.kho !== y?.kho || ca !== cb) { khac++; let n = 0; while (n < ca.length && ca[n] === cb[n]) n++; if (khac <= 3) dau += `\n    trang ${t + 1} (${x?.kho}, ${y?.kho}) ký tự ${n}: "${ca.slice(Math.max(0, n - 12), n + 30)}" | "${cb.slice(Math.max(0, n - 12), n + 30)}"`; continue; }
      // Cùng chữ thì so chỗ đứng của đầu mỗi đoạn.
      const cho = (l: NonNullable<typeof x>['chu']) => { const m = new Map<number, { x: number; y: number; co: number }>(); let n = 0; for (const c of l) { m.set(n, c); n += c.s.length; } return m; }, mb = cho(y!.chu); for (const [n, c] of cho(x!.chu)) { const e = mb.get(n); if (!e) continue; doi++; xa = Math.max(xa, Math.abs(e.x - c.x), Math.abs(e.y - c.y), Math.abs(e.co - c.co)); }
    }
    if (khac || xa > 0.6) lech++; console.log(`${k}: ${a.length} trang cũ, ${b.length} trang mới, ${kyTu} ký tự, ${khac} trang khác chữ; ${doi} đoạn chữ, chỗ đứng lệch nhiều nhất ${xa.toFixed(2)} điểm. ${dau}`);
  }
  for (const [nam, l] of Object.entries(cu.haoMon)) {
    const r = await app.inject(`/api/wear?year=${nam}`), m = new Map((r.json().lines as { assetId: number; amount: number; catchUp: number; after: number; left: number; rate: number }[]).map((x) => [x.assetId, [x.assetId, x.amount, x.catchUp, x.after, x.left, x.rate]]));
    const khac = l.filter((x) => { const y = m.get(x[0]!); return !y || x.some((v, i) => Math.abs(v - y[i]!) > 0.005); }); if (khac.length || m.size !== l.length) lech++;
    console.log(`Hao mòn ${nam}: ${l.length} tài sản cũ, ${m.size} mới, ${khac.length} khác; tổng năm ${l.reduce((n, x) => n + x[1]!, 0).toLocaleString('vi-VN')}`, khac.slice(0, 3).map((x) => [x, m.get(x[0]!)]));
  }
} finally { await app.close(); await mo.close(); }
process.exitCode = lech ? 1 : 0;
