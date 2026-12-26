/** Mang khuôn mặt sang: mở bằng khoá cũ, mã hoá lại bằng khoá riêng của bản mới, rồi đọc lại và so từng người. */
import { createDecipheriv, scryptSync } from 'node:crypto';
import { packVector, similarity, unpackVector, type FaceVault } from '../../apps/api/src/people/vault.ts';
import type { Khach } from './chuyen.ts';

export const khoaCu = (secret: string) => scryptSync(secret, 'hospital_biometric_vault', 32);
export function moCu(key: Buffer, s: string): number[] {
  const [iv, tag, data] = s.split(':').map((x) => Buffer.from(x, 'hex')); if (!iv || !tag || !data) throw new Error('sai định dạng');
  const d = createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag);
  const v = JSON.parse(Buffer.concat([d.update(data), d.final()]).toString('utf8')) as unknown;
  if (!Array.isArray(v) || v.length < 64 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new Error('đặc trưng không hợp lệ');
  return v;
}
export function anhCu(s: string): { type: string; data: Buffer } {
  const m = /^data:(image\/[a-z]+);base64,/.exec(s), data = Buffer.from(m ? s.slice(m[0].length) : s, 'base64');
  const type = data[0] === 0xff && data[1] === 0xd8 ? 'image/jpeg' : data.subarray(1, 4).toString() === 'PNG' ? 'image/png' : data.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : ''; if (!type) throw new Error('ảnh không đọc được');
  return { type, data };
}
export async function chuyenKhuonMat(cu: Khach, moi: Khach, ketCu: Buffer, ket: FaceVault): Promise<{ cu: number; moi: number; kemNhat: number }> {
  const rows = (await cu.query(`select b.user_id as id, b.face_descriptor as v, coalesce(b.avatar_data, '') as a, b.sample_count as n, b.enrolled_at as e, b.updated_at as u from user_biometrics b join users x on x.id = b.user_id where x.deleted_at is null order by b.user_id`)).rows as { id: number; v: string; a: string; n: number; e: string; u: string }[];
  const hong: string[] = [], goc = new Map<number, { v: number[]; a: Buffer }>();
  for (const r of rows) {
    try {
      const v = moCu(ketCu, r.v), a = anhCu(r.a); goc.set(r.id, { v, a: a.data });
      await moi.query('insert into faces (person_id, photo, photo_type, vector, samples, enrolled_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7)', [r.id, ket.seal(a.data, r.id, 'photo'), a.type, ket.seal(packVector(v), r.id, 'vector'), r.n, r.e, r.u]);
    } catch (e) { hong.push(`mã số ${r.id}: ${(e as Error).message}`); }
  }
  if (hong.length) throw new Error(`Không mang được ${hong.length}/${rows.length} khuôn mặt (${hong.slice(0, 3).join('; ')})`);
  const lai = (await moi.query('select person_id as id, photo, vector from faces')).rows as { id: number; photo: Uint8Array; vector: Uint8Array }[]; let kemNhat = 1;
  for (const r of lai) {
    const g = goc.get(r.id); if (!g || !ket.open(Buffer.from(r.photo), r.id, 'photo').equals(g.a)) throw new Error(`Ảnh đọc lại không khớp, mã số ${r.id}`);
    kemNhat = Math.min(kemNhat, similarity(g.v, unpackVector(ket.open(Buffer.from(r.vector), r.id, 'vector'))));
  }
  if (lai.length !== rows.length || kemNhat < 0.999999) throw new Error(`Khuôn mặt đọc lại không khớp (cũ ${rows.length}, mới ${lai.length}, giống nhau thấp nhất ${kemNhat})`);
  return { cu: rows.length, moi: lai.length, kemNhat };
}
