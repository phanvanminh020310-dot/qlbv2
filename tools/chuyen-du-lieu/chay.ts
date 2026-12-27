/** Chạy: OLD_DATABASE_URL=… DATABASE_URL=… KHOA_KHUON_MAT=… KHOA_KHUON_MAT_CU=… node tools/chuyen-du-lieu/chay.ts [--ghi-de | --bo-sung <phân hệ>] [--bao-cao <tệp>] */
import { writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import pg from 'pg';
import { openDb } from '../../apps/api/src/db/client.ts';
import { FaceVault } from '../../apps/api/src/people/vault.ts';
import { boSung, chuyen, type DocTep } from './chuyen.ts';
import { khoaCu } from './khuon-mat.ts';

const { OLD_DATABASE_URL: cuUrl, DATABASE_URL: moiUrl, KHOA_KHUON_MAT: khoa, KHOA_KHUON_MAT_CU: khoaMatCu } = process.env, tham = process.argv.slice(2);
if (!cuUrl || !moiUrl) throw new Error('Cần OLD_DATABASE_URL (bản cũ) và DATABASE_URL (bản mới)');
if (!khoa || !khoaMatCu) throw new Error('Cần KHOA_KHUON_MAT (bản mới) và KHOA_KHUON_MAT_CU (bản cũ)');
if (cuUrl === moiUrl) throw new Error('Hai địa chỉ đang trỏ cùng một cơ sở dữ liệu');
await (await openDb(moiUrl)).close(); // tạo bảng nếu chưa có
const cu = new pg.Client({ connectionString: cuUrl }), moi = new pg.Client({ connectionString: moiUrl });
// Giữ ngày giờ dạng chữ: đối tượng Date của JavaScript làm mất phần micro giây.
for (const c of [cu, moi]) { for (const oid of [1082, 1114, 1184]) c.setTypeParser(oid, (v: string) => v); await c.connect(); }
const kho = process.env.TEP_CU && resolve(process.env.TEP_CU), docTep: DocTep | undefined = kho ? (p) => { const f = resolve(kho, p); if (!f.startsWith(kho + sep)) throw new Error('Đường dẫn tệp không hợp lệ'); return readFile(f); } : undefined;
const inBang = (b: Awaited<ReturnType<typeof boSung>>) => console.table(b.map((k) => ({ 'Bảng mới': k.bang, 'Bản cũ': k.cu, 'Bản mới': k.moi, 'Khớp': k.khop ? 'có' : 'KHÔNG' }))), them = tham.indexOf('--bo-sung');
try {
  if (them >= 0) inBang(await boSung(cu, moi, tham[them + 1] ?? '', docTep));
  else {
  const kq = await chuyen(cu, moi, { ketCu: khoaCu(khoaMatCu), ket: new FaceVault(khoa), ghiDe: tham.includes('--ghi-de'), docTep });
  inBang(kq.bang);
  console.log(`Khuôn mặt: ${kq.khuonMat.moi}/${kq.khuonMat.cu}, đọc lại giống bản gốc ít nhất ${kq.khuonMat.kemNhat.toFixed(8)}`);
  console.log(`Quyền: ${kq.giao} lần giao. Thiếu việc: ${kq.soQuyen.filter((s) => s.thieu.length).length} người; nên xem lại phạm vi: ${kq.soQuyen.filter((s) => s.rong.length).length} người; thêm việc: ${kq.soQuyen.filter((s) => s.them.length).length} người.`);
  if (kq.thoiXepLich.length) console.log(`Không mang quyền xếp lịch của ${kq.thoiXepLich.length} bác sĩ không phải thư ký khoa. Cần giữ ai thì giao lại vai trò Xếp lịch khám ở trang Nhân sự.`);
  const i = tham.indexOf('--bao-cao'); if (i >= 0 && tham[i + 1]) writeFileSync(tham[i + 1]!, JSON.stringify(kq.soQuyen, null, 1));
  }
} finally { await cu.end(); await moi.end(); }
