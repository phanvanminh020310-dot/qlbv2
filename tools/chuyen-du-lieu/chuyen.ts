/**
 * Chuyển dữ liệu từ cơ sở dữ liệu cũ (chỉ đọc) sang cấu trúc mới.
 * Ghi trong một giao dịch: đối chiếu lệch thì bỏ hết, bản mới giữ nguyên như trước khi chạy.
 */
import { createHash } from 'node:crypto';
import { DEFAULT_ROLES } from '../../packages/rules/src/index.ts';
import type { FaceVault } from '../../apps/api/src/people/vault.ts';
import { chuyenKhuonMat } from './khuon-mat.ts';
import { BO_SUNG, BUOC, KHOA_VAN_HANH, type Buoc } from './nguon.ts';
import { chuyenQuyen, type SoQuyen } from './quyen.ts';

export interface Khach { query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }
export interface KetQua { bang: { bang: string; cu: number; moi: number; khop: boolean }[]; giao: number; soQuyen: SoQuyen[]; /** Bác sĩ có quyền xếp lịch khoa ở bản cũ nhưng không phải thư ký khoa. */ thoiXepLich: string[]; khuonMat: { cu: number; moi: number; kemNhat: number } }
export interface TuyChon { ketCu: Buffer; ket: FaceVault; ghiDe?: boolean; docTep?: DocTep }
/** Đọc nội dung một tệp đính kèm của bản cũ theo đường dẫn ghi trong cơ sở dữ liệu cũ. */
export type DocTep = (duongDan: string) => Promise<Buffer>

const q = (s: string) => `"${s.replaceAll('"', '""')}"`;
/** Dấu vân tay của toàn bộ nội dung, tính bằng cùng một cách ở hai bên. */
const vanTay = async (k: Khach, tu: string, cots: string[]) => {
  const dong = `jsonb_build_array(${cots.map(q).join(',')})::text`;
  return (await k.query(`select count(*)::int as n, coalesce(md5(string_agg(md5(${dong}), '' order by md5(${dong}))), '') as v from ${tu}`)).rows[0] as { n: number; v: string };
};

/** Chép một bảng rồi so dấu vân tay của mọi cột vừa chép giữa hai bên. */
async function chep(cu: Khach, moi: Khach, b: Buoc, { loc = 'true', boId = false } = {}) {
  if (b.chan) { const n = (await cu.query(`select count(*)::int as n from (${b.chan.lay}) x`)).rows[0]!.n as number; if (n) throw new Error(`Bảng ${b.bang}: có ${n} ${b.chan.loi}. Cần xem lại trước khi chuyển.`); }
  const tu = `(select * from (${b.lay}) y where ${loc}) x`, cot = (await moi.query(`select column_name as c, data_type as t from information_schema.columns where table_schema = 'public' and table_name = $1`, [b.bang])).rows as { c: string; t: string }[];
  const mau = (await cu.query(`select * from ${tu} limit 1`)).rows[0], ten = Object.keys(mau ?? {}).filter((c) => !boId || c !== 'id'), kieu = new Map(cot.map((x) => [x.c, x.t]));
  const la = ten.filter((c) => !kieu.has(c)); if (la.length) throw new Error(`Bảng ${b.bang} không có cột ${la.join(', ')}`);
  // Ô jsonb lấy ở dạng chữ: đi qua đối tượng JavaScript thì 3.50 thành 3.5.
  const rows = ten.length ? (await cu.query(`select ${ten.map((c) => (kieu.get(c) === 'jsonb' ? `to_jsonb(${q(c)})::text as ${q(c)}` : q(c))).join(', ')} from ${tu}${boId ? ' order by id' : ''}`)).rows : [];
  const lo = Math.max(1, Math.floor(20_000 / Math.max(1, ten.length)));
  for (let i = 0; i < rows.length; i += lo) {
    const gt: unknown[] = [], dong = rows.slice(i, i + lo).map((r) => `(${ten.map((c) => { gt.push(r[c]); return `$${gt.length}${kieu.get(c) === 'jsonb' ? '::text::jsonb' : ''}`; }).join(',')})`);
    await moi.query(`insert into ${q(b.bang)} (${ten.map(q).join(',')}) values ${dong.join(',')}`, gt);
  }
  if (kieu.has('id')) await moi.query(`select setval(pg_get_serial_sequence('${b.bang}', 'id'), greatest(coalesce((select max(id) from ${q(b.bang)}), 0), 1), exists(select 1 from ${q(b.bang)}))`);
  if (!ten.length) return { bang: b.bang, cu: 0, moi: 0, khop: true };
  const x = await vanTay(cu, tu, ten), y = await vanTay(moi, `(select * from ${q(b.bang)} where ${loc}) x`, ten);
  return { bang: b.bang, cu: x.n, moi: y.n, khop: x.n === y.n && x.v === y.v };
}
/** Đưa nội dung tệp vào cơ sở dữ liệu để đi cùng bản sao lưu; thiếu tệp hoặc sai dung lượng thì dừng. */
async function chepTep(moi: Khach, doc?: DocTep): Promise<KetQua['bang'][number]> {
  const l = (await moi.query(`select id, name, size, path from files where path <> '' and not exists (select 1 from file_data d where d.file_id = files.id) order by id`)).rows as { id: number; name: string; size: number; path: string }[]; if (l.length && !doc) throw new Error(`Có ${l.length} tệp đính kèm nhưng chưa chỉ nơi đọc tệp của bản cũ`);
  for (const f of l) { const d = await doc!(f.path).catch(() => { throw new Error(`Không đọc được tệp số ${f.id} của bản cũ`); }); if (d.length !== f.size) throw new Error(`Tệp số ${f.id} dài ${d.length} byte, bản cũ ghi ${f.size}`); await moi.query('insert into file_data (file_id, data) values ($1, $2)', [f.id, d]); await moi.query(`update files set sha256 = $2, path = '' where id = $1`, [f.id, createHash('sha256').update(d).digest('hex')]); }
  const n = (await moi.query('select count(*)::int as n from file_data d join files f on f.id = d.file_id where f.id = any($1::int[]) and octet_length(d.data) = f.size', [l.map((f) => f.id)])).rows[0]!.n as number; return { bang: 'file_data', cu: l.length, moi: n, khop: n === l.length };
}
const phaiKhop = (bang: KetQua['bang']) => { const lech = bang.filter((k) => !k.khop); if (lech.length) throw new Error(`Đối chiếu lệch ở: ${lech.map((k) => `${k.bang} (cũ ${k.cu}, mới ${k.moi})`).join(', ')}`); };
/** Đọc bản cũ ở một thời điểm, ghi bản mới trong một giao dịch; có lỗi thì bỏ hết. */
async function trongGiaoDich<T>(cu: Khach, moi: Khach, viec: () => Promise<T>): Promise<T> {
  await cu.query('begin transaction isolation level repeatable read read only');
  try {
    await moi.query('begin');
    try {
      await cu.query("set local time zone 'UTC'"); await moi.query("set local time zone 'UTC'");
      if ((await moi.query('select 1 from settings where key = $1', [KHOA_VAN_HANH])).rows.length) throw new Error('Bản mới đã dùng thật nên không được ghi đè.');
      const kq = await viec(); await moi.query('commit'); return kq;
    } catch (e) { await moi.query('rollback'); throw e; }
  } finally { await cu.query('rollback'); }
}

export const chuyen = (cu: Khach, moi: Khach, opt: TuyChon): Promise<KetQua> => trongGiaoDich(cu, moi, async () => {
  const bang: KetQua['bang'] = [], dung = (await moi.query(`select count(*)::int as n from activities where origin = '' and actor_id is not null`)).rows[0]!.n as number;
  if (dung && !opt.ghiDe) throw new Error(`Bản mới đã có ${dung} thao tác của người dùng. Chạy lại với --ghi-de nếu chắc chắn bỏ các thao tác đó.`);
  const co = (await moi.query(`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows.map((r) => q(String(r.t)));
  await moi.query(`truncate ${co.join(', ')} restart identity`);
  for (const b of BUOC) bang.push(await chep(cu, moi, b)); bang.push(await chepTep(moi, opt.docTep)); phaiKhop(bang);
  for (const [i, r] of DEFAULT_ROLES.entries()) await moi.query('insert into roles (code, name, description, scope, permissions, builtin, sort_order) values ($1, $2, $3, $4, $5::text[], true, $6)', [r.code, r.name, r.description, r.scope, `{${r.permissions.join(',')}}`, (i + 1) * 10]);
  const quyen = await chuyenQuyen(cu, moi), khuonMat = await chuyenKhuonMat(cu, moi, opt.ketCu, opt.ket);
  return { bang, giao: quyen.giao, soQuyen: quyen.so, thoiXepLich: quyen.thoiXepLich, khuonMat };
});

/** Thêm dữ liệu của một phân hệ mới viết xong; mọi thứ đang có trong bản mới giữ nguyên. */
export const boSung = (cu: Khach, moi: Khach, phan: string, docTep?: DocTep): Promise<KetQua['bang']> => trongGiaoDich(cu, moi, async () => {
  const viec = BO_SUNG[phan], bang: KetQua['bang'] = []; if (!viec) throw new Error(`Không có phân hệ ${phan}. Chọn: ${Object.keys(BO_SUNG).join(', ')}`);
  for (const v of viec) { const n = (await moi.query(`select count(*)::int as n from ${q(v.bang)} where ${v.loc ?? 'true'}`)).rows[0]!.n as number; if (n) throw new Error(`Bảng ${v.bang} của bản mới đã có ${n} dòng của phân hệ này nên không bổ sung.`); }
  for (const v of viec) bang.push(await chep(cu, moi, BUOC.find((b) => b.bang === v.bang)!, v)); if (viec.some((v) => v.bang === 'files')) bang.push(await chepTep(moi, docTep)); phaiKhop(bang); return bang;
});
