/** Trao đổi, tệp đính kèm và dòng thời gian của một phiếu hay một việc. Phân hệ chỉ cần cho biết ai xem được và ai cần được báo. */
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, desc, eq, isNull, notInArray } from 'drizzle-orm';
import { CommentInput, type Me, type Talk, type TimelineItem } from '@qlbs/contracts';
import { record, type Area } from '../activity/log.ts';
import { sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { activities, comments as c, fileData, files as f, people as p } from '../db/schema/index.ts';
import { idOf } from './db.ts';
import { AppError, parse } from './errors.ts';
import { notify } from './notices.ts';
import { plain } from './text.ts';

export interface TalkTarget { area: Area; title: string; link: string; /** Còn ghi thêm được không. */ write: boolean; /** Người cần được báo khi có trao đổi mới. */ people: (number | null)[] }
/** Ném lỗi 404 khi người này không được xem. */
export type TalkOf = (db: Pick<Db, 'select' | 'selectDistinct'>, me: Me, id: number) => Promise<TalkTarget>;
const MAX = 12 * 1_048_576, ZIP = '504b0304', OLE = 'd0cf11e0a1b11ae1';
const TYPES: Record<string, { type: string; magic: string }> = {
  png: { type: 'image/png', magic: '89504e470d0a1a0a' }, jpg: { type: 'image/jpeg', magic: 'ffd8ff' }, jpeg: { type: 'image/jpeg', magic: 'ffd8ff' }, webp: { type: 'image/webp', magic: '52494646' }, pdf: { type: 'application/pdf', magic: '25504446' },
  docx: { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: ZIP }, xlsx: { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', magic: ZIP }, doc: { type: 'application/msword', magic: OLE }, xls: { type: 'application/vnd.ms-excel', magic: OLE },
};
/** Kiểu tệp xét theo nội dung, không tin tên tệp hay trình duyệt. */
export function fileType(name: string, data: Buffer): string | null { const t = TYPES[name.split('.').pop()?.toLowerCase() ?? '']; return t && data.subarray(0, 8).toString('hex').startsWith(t.magic) ? t.type : null; }
export async function readBody(body: unknown, max = MAX): Promise<Buffer> {
  if (Buffer.isBuffer(body)) return body; if (!body || typeof (body as Readable).pipe !== 'function') throw new AppError(400, 'Chọn tệp để tải lên');
  const parts: Buffer[] = []; let n = 0; for await (const x of body as AsyncIterable<Buffer>) { if ((n += x.length) > max) throw new AppError(413, 'Tệp quá lớn, tối đa 12 MB'); parts.push(x); } return Buffer.concat(parts);
}

export function registerTalk(app: FastifyInstance, db: Db, kinds: Record<string, TalkOf>) {
  const target = async (tx: Parameters<TalkOf>[0], req: FastifyRequest) => { const entity = (req.params as { entity?: string }).entity ?? '', of = Object.hasOwn(kinds, entity) ? kinds[entity] : undefined; if (!of) throw new AppError(404, 'Không tìm thấy'); const id = idOf(req), { me } = sessionOf(req); return { entity, id, me, t: await of(tx, me, id) }; };
  const open = (t: TalkTarget) => { if (!t.write) throw new AppError(409, 'Đã kết thúc nên không ghi thêm được'); };
  app.get('/api/talk/:entity/:id', async (req): Promise<Talk> => {
    const { entity, id, me, t } = await target(db, req), [l, a] = await Promise.all([
      db.select({ c, by: p.fullName }).from(c).leftJoin(p, eq(p.id, c.personId)).where(and(eq(c.entity, entity), eq(c.entityId, id), isNull(c.deletedAt))).orderBy(asc(c.id)).limit(500),
      db.select({ f, by: p.fullName }).from(f).leftJoin(p, eq(p.id, f.uploadedBy)).where(and(eq(f.entity, entity), eq(f.entityId, id), isNull(f.deletedAt))).orderBy(asc(f.id)).limit(200)]), own = (by: number | null) => t.write && (me.isSuperAdmin || by === me.id);
    return { write: t.write, comments: l.map(({ c: x, by }) => ({ id: x.id, by: by ?? '', byId: x.personId, body: x.body, at: x.createdAt.toISOString(), can: own(x.personId) })), files: a.map(({ f: x, by }) => ({ id: x.id, name: x.name, type: x.type, size: x.size, by: by ?? '', at: x.createdAt.toISOString(), can: own(x.uploadedBy) })) };
  });
  app.post('/api/talk/:entity/:id/comments', async (req, reply) => {
    const y = parse(CommentInput, req.body);
    await db.transaction(async (tx) => { const { entity, id, me, t } = await target(tx, req); open(t); await tx.insert(c).values({ entity, entityId: id, personId: me.id, body: y.body }); await record(tx, req, { area: t.area, action: 'COMMENT', entity, entityId: id, summary: `Trao đổi ở ${t.title}: ${y.body}` }); await notify(tx, t.people, { area: t.area, title: `${me.fullName} trao đổi ở ${t.title}`, body: y.body, link: t.link }, me.id); });
    return reply.status(201).send({ message: 'Đã gửi' });
  });
  app.delete('/api/talk/:entity/:id/comments/:no', async (req) => {
    const no = Number((req.params as { no: string }).no) || 0;
    await db.transaction(async (tx) => { const { entity, id, me, t } = await target(tx, req); open(t); const [x] = await tx.select().from(c).where(and(eq(c.id, no), eq(c.entity, entity), eq(c.entityId, id), isNull(c.deletedAt))).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy trao đổi này'); if (!me.isSuperAdmin && x.personId !== me.id) throw new AppError(403, 'Chỉ người viết mới xoá được'); await tx.update(c).set({ deletedAt: new Date() }).where(eq(c.id, no)); await record(tx, req, { area: t.area, action: 'DELETE', entity, entityId: id, summary: `Xoá một trao đổi ở ${t.title}` }); });
    return { message: 'Đã xoá trao đổi' };
  });
  app.post('/api/talk/:entity/:id/files', async (req, reply) => {
    // Hỏi quyền trước rồi mới nhận tệp, để người ngoài không bắt máy chủ nhận dữ liệu lớn.
    open((await target(db, req)).t); const raw = String((req.query as { name?: string }).name ?? '').split(/[\\/]/).pop()!.replace(/[\u0000-\u001f"<>|:*?]/g, ' ').trim(), name = raw.length > 150 ? `${raw.slice(0, 140)}.${raw.split('.').pop()!.slice(0, 5)}` : raw, data = await readBody(req.body); if (!name) throw new AppError(400, 'Tệp chưa có tên'); if (!data.length) throw new AppError(400, 'Tệp trống');
    const type = fileType(name, data); if (!type) throw new AppError(400, 'Chỉ nhận ảnh, PDF, Word và Excel');
    await db.transaction(async (tx) => { const { entity, id, me, t } = await target(tx, req); open(t); const [x] = await tx.insert(f).values({ entity, entityId: id, name, type, size: data.length, sha256: createHash('sha256').update(data).digest('hex'), uploadedBy: me.id }).returning({ id: f.id }); await tx.insert(fileData).values({ fileId: x!.id, data }); await record(tx, req, { area: t.area, action: 'FILE', entity, entityId: id, summary: `Đính kèm ${name} vào ${t.title}` }); });
    return reply.status(201).send({ message: `Đã đính kèm ${name}` });
  });
  app.get('/api/talk/:entity/:id/files/:no', async (req, reply) => {
    const { entity, id } = await target(db, req), [x] = await db.select({ f, data: fileData.data }).from(f).innerJoin(fileData, eq(fileData.fileId, f.id)).where(and(eq(f.id, Number((req.params as { no: string }).no) || 0), eq(f.entity, entity), eq(f.entityId, id), isNull(f.deletedAt))); if (!x) throw new AppError(404, 'Không tìm thấy tệp này');
    const show = /^image\/|pdf$/.test(x.f.type), ascii = plain(x.f.name).replace(/[^a-z0-9._-]+/g, '-');
    return reply.type(x.f.type).header('cache-control', 'private, no-store').header('x-content-type-options', 'nosniff').header('content-disposition', `${show ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(x.f.name)}`).send(x.data);
  });
  app.delete('/api/talk/:entity/:id/files/:no', async (req) => {
    const no = Number((req.params as { no: string }).no) || 0;
    const name = await db.transaction(async (tx) => { const { entity, id, me, t } = await target(tx, req); open(t); const [x] = await tx.select().from(f).where(and(eq(f.id, no), eq(f.entity, entity), eq(f.entityId, id), isNull(f.deletedAt))).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy tệp này'); if (!me.isSuperAdmin && x.uploadedBy !== me.id) throw new AppError(403, 'Chỉ người đính kèm mới xoá được'); await tx.update(f).set({ deletedAt: new Date() }).where(eq(f.id, no)); await record(tx, req, { area: t.area, action: 'DELETE', entity, entityId: id, summary: `Bỏ tệp ${x.name} khỏi ${t.title}` }); return x.name; });
    return { message: `Đã bỏ ${name}` };
  });
  /** Trao đổi đã hiện riêng nên không lặp lại ở dòng thời gian. */
  app.get('/api/talk/:entity/:id/history', async (req): Promise<TimelineItem[]> => {
    const { entity, id } = await target(db, req), l = await db.select().from(activities).where(and(eq(activities.entity, entity), eq(activities.entityId, String(id)), notInArray(activities.action, ['COMMENT']))).orderBy(desc(activities.at), desc(activities.id)).limit(200);
    return l.map((x) => ({ id: x.id, at: x.at.toISOString(), by: x.actorName, action: x.action, text: x.summary }));
  });
}
