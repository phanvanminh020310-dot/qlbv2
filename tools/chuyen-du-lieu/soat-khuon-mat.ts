/**
 * Soát khuôn mặt đã chuyển: cho dịch vụ nhận diện đọc lại ảnh đã lưu rồi so với đặc trưng đang dùng.
 *
 * Phần mềm cũ đưa thẳng ảnh lớn vào bộ dò mặt, có khi bắt nhầm chỗ không phải mặt; đặc trưng lưu lại sai nên người đó không bao giờ nhận phòng được.
 * Có `--sua` thì tính lại đặc trưng từ chính ảnh đã lưu, và chỉ với ảnh lớn. Ảnh không đổi. Chỉ in mã số, không in họ tên.
 */
import { and, eq } from 'drizzle-orm';
import { loadConfig } from '../../apps/api/src/config.ts';
import { openDb } from '../../apps/api/src/db/client.ts';
import { activities, faces } from '../../apps/api/src/db/schema/index.ts';
import { FaceEngine } from '../../apps/api/src/kiosk/engine.ts';
import { FaceVault, packVector, similarity, unpackVector } from '../../apps/api/src/people/vault.ts';

/** Dưới mức này thì ảnh và đặc trưng không còn là một; từ mức CHUNG trở lên là trùng với người khác. */
const KHOP = 0.9, CHUNG = 0.65;
export const LON = 1280;
/** Cạnh dài của ảnh, đọc từ phần đầu tệp JPEG hoặc PNG; 0 là không đọc được. */
export function canhDai(b: Buffer): number {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return Math.max(b.readUInt32BE(16), b.readUInt32BE(20));
  if (b.length < 4 || b.readUInt16BE(0) !== 0xffd8) return 0;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) { const loai = b[i + 1]!; if (loai >= 0xc0 && loai <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(loai)) return Math.max(b.readUInt16BE(i + 5), b.readUInt16BE(i + 7)); i += 2 + b.readUInt16BE(i + 2); }
  return 0;
}

async function soat(sua: boolean) {
  const c = loadConfig(), { db, close } = await openDb(c.databaseUrl), ket = new FaceVault(c.faceKey), may = new FaceEngine(c.engineUrl, c.engineKey);
  try {
    const l = (await db.select().from(faces)).map((f) => ({ f, anh: ket.open(f.photo, f.personId, 'photo'), v: unpackVector(ket.open(f.vector, f.personId, 'vector')) })); let khop = 0, daSua = 0; const xem: string[] = [];
    for (const { f, anh, v } of l) {
      const moi = await may.extract(`data:${f.photoType};base64,${anh.toString('base64')}`), id = f.personId; if (!moi) { xem.push(`${id}: không thấy mặt trong ảnh`); continue; }
      const giong = similarity(moi, v); if (giong >= KHOP) { khop++; continue; }
      const canh = canhDai(anh), trung = l.find((x) => x.f.personId !== id && similarity(moi, x.v) >= CHUNG);
      if (!sua || canh <= LON || trung) { xem.push(`${id}: giống ${giong.toFixed(2)}, ảnh ${canh} điểm${trung ? `, trùng với mã số ${trung.f.personId}` : ''}`); continue; }
      await db.transaction(async (tx) => {
        const doi = await tx.update(faces).set({ vector: ket.seal(packVector(moi), id, 'vector'), updatedAt: new Date() }).where(and(eq(faces.personId, id), eq(faces.vector, f.vector))).returning({ id: faces.personId }); if (!doi.length) throw new Error(`Khuôn mặt mã số ${id} vừa được chụp lại, chạy soát lần nữa`);
        await tx.insert(activities).values({ actorName: 'Hệ thống', area: 'face', entity: 'person', entityId: String(id), action: 'UPDATE', summary: 'Tính lại đặc trưng khuôn mặt từ ảnh đã lưu, vì phần mềm cũ đọc sai ảnh lớn' });
      }); daSua++;
    }
    console.log(`Khuôn mặt: ${l.length}, khớp ảnh ${khop}, tính lại ${daSua}, cần xem ${xem.length}`); for (const x of xem) console.log('  ', x);
  } finally { await close(); }
}
if (import.meta.main) await soat(process.argv.includes('--sua'));
