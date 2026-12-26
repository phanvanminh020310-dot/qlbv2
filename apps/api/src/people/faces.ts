import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { faces, people } from '../db/schema/index.ts';
import { idOf } from '../lib/db.ts';
import { AppError } from '../lib/errors.ts';
import { canIn } from '../lib/reach.ts';
import type { FaceVault } from './vault.ts';

export function registerFaces(app: FastifyInstance, db: Db, vault: FaceVault) {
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
  app.delete('/api/people/:id/face', { preHandler: need('face.manage') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), r = await find(id);
    if (!canIn(me, 'face.manage', r.unitId)) throw new AppError(404, 'Không tìm thấy người này trong phạm vi của bạn');
    await db.transaction(async (tx) => { await tx.delete(faces).where(eq(faces.personId, id)); await record(tx, req, { area: 'face', action: 'DELETE', entity: 'person', entityId: id, summary: `Xoá khuôn mặt của ${r.name}`, unitId: r.unitId }); });
    return { message: `Đã xoá khuôn mặt của ${r.name}` };
  });
}
