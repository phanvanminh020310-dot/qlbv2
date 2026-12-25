/**
 * Chép dữ liệu từ cơ sở dữ liệu cũ (chỉ đọc) sang cơ sở dữ liệu mới.
 * Ghi trong một giao dịch: đối chiếu lệch thì bỏ hết, bản mới giữ nguyên như trước khi chạy.
 */
import { BANG, KHOA_VAN_HANH, type Bang } from './nguon.ts';

export interface Khach { query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }
export interface KetQua { bang: string; cu: number; moi: number; khop: boolean; cotBoLai: string[]; cotChiMoiCo: string[] }

const q = (s: string) => `"${s.replaceAll('"', '""')}"`;
const cot = async (k: Khach, bang: string) =>
  (await k.query(`select column_name as c, data_type as t from information_schema.columns where table_schema='public' and table_name=$1 order by ordinal_position`, [bang])).rows as { c: string; t: string }[];

/** Dấu vân tay của toàn bộ nội dung, tính bằng cùng một cách ở hai bên. */
const vanTay = async (k: Khach, b: Bang, cots: string[]) => {
  const dong = `jsonb_build_array(${cots.map(q).join(',')})::text`;
  const r = await k.query(`select count(*)::int as n, coalesce(md5(string_agg(md5(${dong}), '' order by md5(${dong}))), '') as v from ${q(b.ten)}${b.loc ? ` where ${b.loc}` : ''}`);
  return r.rows[0] as { n: number; v: string };
};

export async function chuyen(cu: Khach, moi: Khach): Promise<KetQua[]> {
  const kq: KetQua[] = [];
  await cu.query('begin transaction isolation level repeatable read read only');
  try {
    await moi.query('begin');
    try {
      await cu.query("set local time zone 'UTC'"); await moi.query("set local time zone 'UTC'");
      const dung = await moi.query('select 1 from settings where key = $1', [KHOA_VAN_HANH]);
      if (dung.rows.length) throw new Error('Bản mới đã dùng thật nên không được ghi đè.');
      await moi.query(`truncate ${BANG.map((b) => q(b.ten)).join(', ')} restart identity cascade`);
      for (const b of BANG) {
        const [c, m] = [await cot(cu, b.ten), await cot(moi, b.ten)];
        if (!c.length) throw new Error(`Bản cũ không có bảng ${b.ten}`);
        const chung = m.filter((x) => c.some((y) => y.c === x.c));
        const ten = chung.map((x) => x.c);
        const rows = (await cu.query(`select ${ten.map(q).join(',')} from ${q(b.ten)}${b.loc ? ` where ${b.loc}` : ''}`)).rows;
        const lo = Math.max(1, Math.floor(20_000 / ten.length));
        for (let i = 0; i < rows.length; i += lo) {
          const phan = rows.slice(i, i + lo), gt: unknown[] = [];
          const dong = phan.map((r) => `(${chung.map((x) => { const v = r[x.c]; gt.push(x.t === 'jsonb' && v !== null ? JSON.stringify(v) : v); return `$${gt.length}${x.t === 'jsonb' ? '::jsonb' : ''}`; }).join(',')})`);
          await moi.query(`insert into ${q(b.ten)} (${ten.map(q).join(',')}) values ${dong.join(',')}`, gt);
        }
        if (b.khoa.length === 1 && b.khoa[0] === 'id') await moi.query(`select setval(pg_get_serial_sequence('${b.ten}', 'id'), greatest(coalesce((select max(id) from ${q(b.ten)}), 0), 1), exists(select 1 from ${q(b.ten)}))`);
        const [x, y] = [await vanTay(cu, b, ten), await vanTay(moi, b, ten)];
        kq.push({ bang: b.ten, cu: x.n, moi: y.n, khop: x.n === y.n && x.v === y.v, cotBoLai: c.filter((z) => !ten.includes(z.c)).map((z) => z.c), cotChiMoiCo: m.filter((z) => !ten.includes(z.c)).map((z) => z.c) });
      }
      const lech = kq.filter((k) => !k.khop);
      if (lech.length) throw new Error(`Đối chiếu lệch ở: ${lech.map((k) => `${k.bang} (cũ ${k.cu}, mới ${k.moi})`).join(', ')}`);
      await moi.query('commit');
    } catch (e) { await moi.query('rollback'); throw e; }
  } finally { await cu.query('rollback'); }
  return kq;
}
