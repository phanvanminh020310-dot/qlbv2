/** Chạy: OLD_DATABASE_URL=… DATABASE_URL=… node tools/chuyen-du-lieu/chay.ts */
import pg from 'pg';
import { openDb } from '../../apps/api/src/db/client.ts';
import { chuyen } from './chuyen.ts';

const { OLD_DATABASE_URL: cuUrl, DATABASE_URL: moiUrl } = process.env;
if (!cuUrl || !moiUrl) throw new Error('Cần OLD_DATABASE_URL (bản cũ) và DATABASE_URL (bản mới)');
if (cuUrl === moiUrl) throw new Error('Hai địa chỉ đang trỏ cùng một cơ sở dữ liệu');
await (await openDb(moiUrl)).close(); // tạo bảng nếu chưa có
const cu = new pg.Client({ connectionString: cuUrl }), moi = new pg.Client({ connectionString: moiUrl });
// Giữ ngày giờ dạng chữ: đối tượng Date của JavaScript làm mất phần micro giây.
for (const c of [cu, moi]) { for (const oid of [1082, 1114, 1184]) c.setTypeParser(oid, (v: string) => v); await c.connect(); }
try {
  const kq = await chuyen(cu, moi);
  console.table(kq.map((k) => ({ 'Bảng': k.bang, 'Bản cũ': k.cu, 'Bản mới': k.moi, 'Khớp': k.khop ? 'có' : 'KHÔNG', 'Cột bỏ lại': k.cotBoLai.join(', ') })));
} finally { await cu.end(); await moi.end(); }
