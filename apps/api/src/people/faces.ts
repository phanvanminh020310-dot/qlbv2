import type { FastifyInstance } from 'fastify';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { FaceInput } from '@qlbs/contracts';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { faces, people, units } from '../db/schema/index.ts';
import { idOf } from '../lib/db.ts';
import { EngineDown, type FaceEngine } from '../kiosk/engine.ts';
import { AppError, parse } from '../lib/errors.ts';
import { canIn } from '../lib/reach.ts';
import { packVector, similarity, unpackVector, type FaceVault } from './vault.ts';

/** Giống nhau từ mức này là cùng một người: không cho hai hồ sơ chung một khuôn mặt. */
const SAME = 0.65;

export function registerFaces(app: FastifyInstance, db: Db, vault: FaceVault, engine: FaceEngine) {
  const find = async (id: number) => {
    const [r] = await db.select({ f: faces, name: people.fullName, unitId: people.unitId }).from(faces).innerJoin(people, eq(people.id, faces.personId)).where(eq(faces.personId, id)).limit(1);
    if (!r) throw new AppError(404, 'Người này chưa có khuôn mặt'); return r;
  };
  /** Chính chủ xem ảnh của mình; người khác phải có quyền và để lại nhật ký. */
  app.get('/api/people/:id/face', async (req, reply) => {
    const { me } = sessionOf(req), id = idOf(req), r = await find(id);
    if (id !== me.id) {
      if (!canIn(me, 'face.manage', r.unitId)) throw new AppError(403, 'Bạn chưa được giao quyền xem khuôn mặt của người khác');
      await record(db, req, { area: 'face', action: 'VIEW', entity: 'person', entityId: id, summary: `Xem ảnh khuôn mặt của ${r.name}`, unitId: r.unitId });
    }
    return reply.type(r.f.photoType).header('cache-control', 'private, no-store').send(vault.open(r.f.photo, id, 'photo'));
  });
  app.put('/api/people/:id/face', { preHandler: need('face.manage'), bodyLimit: 5 * 1_048_576 }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), { image } = parse(FaceInput, req.body), [p] = await db.select().from(people).where(and(eq(people.id, id), isNull(people.deletedAt))).limit(1);
    if (!p || !canIn(me, 'face.manage', p.unitId)) throw new AppError(404, 'Không tìm thấy người này trong phạm vi của bạn');
    const vector = await engine.extract(image).catch((e: unknown) => { if (!(e instanceof EngineDown)) throw e; req.log.error(e.message); throw new AppError(503, 'Dịch vụ nhận diện khuôn mặt chưa chạy. Hãy thử lại sau ít phút.'); });
    if (!vector) throw new AppError(400, 'Không thấy rõ khuôn mặt. Hãy chụp thẳng, đủ sáng, không đeo khẩu trang.');
    for (const f of await db.select({ id: faces.personId, vector: faces.vector, name: people.fullName, unit: units.name }).from(faces).innerJoin(people, eq(people.id, faces.personId)).leftJoin(units, eq(units.id, people.unitId)).where(ne(faces.personId, id))) {
      let same = false; try { same = similarity(vector, unpackVector(vault.open(f.vector, f.id, 'vector'))) >= SAME; } catch { req.log.warn(`Không mở được khuôn mặt của người ${f.id}`); }
      if (same) { await record(db, req, { area: 'face', action: 'SAME', entity: 'person', entityId: id, unitId: p.unitId, summary: `Không nhận khuôn mặt chụp cho ${p.fullName} vì trùng với ${f.name}` }); throw new AppError(409, `Khuôn mặt này đã có ở hồ sơ của ${f.name}${f.unit ? `, ${f.unit}` : ''}. Mỗi người chỉ dùng khuôn mặt của mình.`); }
    }
    const photo = Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'), set = { photo: vault.seal(photo, id, 'photo'), photoType: image.startsWith('data:image/png') ? 'image/png' : 'image/jpeg', vector: vault.seal(packVector(vector), id, 'vector'), samples: 1 };
    await db.transaction(async (tx) => {
      const [old] = await tx.select({ id: faces.personId }).from(faces).where(eq(faces.personId, id)).for('update'); await tx.insert(faces).values({ personId: id, ...set }).onConflictDoUpdate({ target: faces.personId, set: { ...set, enrolledAt: new Date(), updatedAt: new Date() } });
      await record(tx, req, { area: 'face', action: old ? 'UPDATE' : 'CREATE', entity: 'person', entityId: id, unitId: p.unitId, summary: `${old ? 'Chụp lại' : 'Chụp'} khuôn mặt của ${p.fullName}` });
    });
    return { message: `Đã lưu khuôn mặt của ${p.fullName}` };
  });
  app.delete('/api/people/:id/face', { preHandler: need('face.manage') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), r = await find(id);
    if (!canIn(me, 'face.manage', r.unitId)) throw new AppError(404, 'Không tìm thấy người này trong phạm vi của bạn');
    await db.transaction(async (tx) => { await tx.delete(faces).where(eq(faces.personId, id)); await record(tx, req, { area: 'face', action: 'DELETE', entity: 'person', entityId: id, summary: `Xoá khuôn mặt của ${r.name}`, unitId: r.unitId }); });
    return { message: `Đã xoá khuôn mặt của ${r.name}` };
  });
}
