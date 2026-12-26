/**
 * Chuyển dữ liệu từ cơ sở dữ liệu cũ (chỉ đọc) sang cấu trúc mới.
 * Ghi trong một giao dịch: đối chiếu lệch thì bỏ hết, bản mới giữ nguyên như trước khi chạy.
 */
import { DEFAULT_ROLES } from '../../packages/rules/src/index.ts';
import type { FaceVault } from '../../apps/api/src/people/vault.ts';
import { chuyenKhuonMat } from './khuon-mat.ts';
import { BUOC, KHOA_VAN_HANH } from './nguon.ts';
import { chuyenQuyen, type SoQuyen } from './quyen.ts';

export interface Khach { query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }
export interface KetQua { bang: { bang: string; cu: number; moi: number; khop: boolean }[]; giao: number; soQuyen: SoQuyen[]; khuonMat: { cu: number; moi: number; kemNhat: number } }
export interface TuyChon { ketCu: Buffer; ket: FaceVault; ghiDe?: boolean }

const q = (s: string) => `"${s.replaceAll('"', '""')}"`;
/** Dấu vân tay của toàn bộ nội dung, tính bằng cùng một cách ở hai bên. */
const vanTay = async (k: Khach, tu: string, cots: string[]) => {
  const dong = `jsonb_build_array(${cots.map(q).join(',')})::text`;
  return (await k.query(`select count(*)::int as n, coalesce(md5(string_agg(md5(${dong}), '' order by md5(${dong}))), '') as v from ${tu}`)).rows[0] as { n: number; v: string };
};

export async function chuyen(cu: Khach, moi: Khach, opt: TuyChon): Promise<KetQua> {
  const bang: KetQua['bang'] = [];
  await cu.query('begin transaction isolation level repeatable read read only');
  try {
    await moi.query('begin');
    try {
      await cu.query("set local time zone 'UTC'"); await moi.query("set local time zone 'UTC'");
      if ((await moi.query('select 1 from settings where key = $1', [KHOA_VAN_HANH])).rows.length) throw new Error('Bản mới đã dùng thật nên không được ghi đè.');
      const dung = (await moi.query(`select count(*)::int as n from activities where origin = '' and actor_id is not null`)).rows[0]!.n as number;
      if (dung && !opt.ghiDe) throw new Error(`Bản mới đã có ${dung} thao tác của người dùng. Chạy lại với --ghi-de nếu chắc chắn bỏ các thao tác đó.`);
      const co = (await moi.query(`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows.map((r) => q(String(r.t)));
      await moi.query(`truncate ${co.join(', ')} restart identity`);
      for (const b of BUOC) {
        if (b.chan) { const n = (await cu.query(`select count(*)::int as n from (${b.chan.lay}) x`)).rows[0]!.n as number; if (n) throw new Error(`Bảng ${b.bang}: có ${n} ${b.chan.loi}. Cần xem lại trước khi chuyển.`); }
        const tu = `(${b.lay}) x`, cot = (await moi.query(`select column_name as c, data_type as t from information_schema.columns where table_schema = 'public' and table_name = $1`, [b.bang])).rows as { c: string; t: string }[];
        const rows = (await cu.query(`select * from ${tu}`)).rows, ten = rows[0] ? Object.keys(rows[0]) : [], kieu = new Map(cot.map((x) => [x.c, x.t]));
        const la = ten.filter((c) => !kieu.has(c)); if (la.length) throw new Error(`Bảng ${b.bang} không có cột ${la.join(', ')}`);
        const lo = Math.max(1, Math.floor(20_000 / Math.max(1, ten.length)));
        for (let i = 0; i < rows.length; i += lo) {
          const gt: unknown[] = [], dong = rows.slice(i, i + lo).map((r) => `(${ten.map((c) => { const json = kieu.get(c) === 'jsonb', v = r[c]; gt.push(json && v !== null ? JSON.stringify(v) : v); return `$${gt.length}${json ? '::jsonb' : ''}`; }).join(',')})`);
          await moi.query(`insert into ${q(b.bang)} (${ten.map(q).join(',')}) values ${dong.join(',')}`, gt);
        }
        if (kieu.has('id')) await moi.query(`select setval(pg_get_serial_sequence('${b.bang}', 'id'), greatest(coalesce((select max(id) from ${q(b.bang)}), 0), 1), exists(select 1 from ${q(b.bang)}))`);
        if (!ten.length) { bang.push({ bang: b.bang, cu: 0, moi: 0, khop: true }); continue; }
        const [x, y] = [await vanTay(cu, tu, ten), await vanTay(moi, q(b.bang), ten)];
        bang.push({ bang: b.bang, cu: x.n, moi: y.n, khop: x.n === y.n && x.v === y.v });
      }
      const lech = bang.filter((k) => !k.khop);
      if (lech.length) throw new Error(`Đối chiếu lệch ở: ${lech.map((k) => `${k.bang} (cũ ${k.cu}, mới ${k.moi})`).join(', ')}`);
      for (const [i, r] of DEFAULT_ROLES.entries()) await moi.query('insert into roles (code, name, description, scope, permissions, builtin, sort_order) values ($1, $2, $3, $4, $5::text[], true, $6)', [r.code, r.name, r.description, r.scope, `{${r.permissions.join(',')}}`, (i + 1) * 10]);
      const quyen = await chuyenQuyen(cu, moi), khuonMat = await chuyenKhuonMat(cu, moi, opt.ketCu, opt.ket);
      await moi.query('commit');
      return { bang, giao: quyen.giao, soQuyen: quyen.so, khuonMat };
    } catch (e) { await moi.query('rollback'); throw e; }
  } finally { await cu.query('rollback'); }
}
