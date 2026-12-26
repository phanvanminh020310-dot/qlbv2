/** Mẫu văn bản bệnh viện tự sửa. Chưa có mẫu riêng thì dùng mẫu có sẵn của phần mềm. */
import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq } from 'drizzle-orm';
import { DocTemplateInput, type DocTemplate } from '@qlbs/contracts';
import { DOC_KINDS, fieldsIn, parseDoc, type DocKind } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { docTemplates as d, people as p } from '../db/schema/index.ts';
import { assertFresh, idOf } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import type { Settings } from '../settings/service.ts';
import { makeDoc } from './doc.ts';
import { sendFile, toPdf } from './pdf.ts';
import { headOf } from './table.ts';

export const listTemplates = (db: Pick<Db, 'select'>, kind: DocKind) => db.select({ id: d.id, name: d.name }).from(d).where(and(eq(d.kind, kind), eq(d.active, true))).orderBy(desc(d.isDefault), asc(d.name));
/** Mẫu được chọn, không chọn thì mẫu mặc định; `0` là mẫu có sẵn. */
export async function templateFor(db: Pick<Db, 'select'>, kind: DocKind, chosen?: number): Promise<{ body: string; landscape: boolean; fontSize: number }> {
  const base = { body: DOC_KINDS[kind].body, landscape: false, fontSize: 13 }; if (chosen === 0) return base;
  const [x] = await db.select().from(d).where(and(eq(d.kind, kind), eq(d.active, true), chosen ? eq(d.id, chosen) : eq(d.isDefault, true))).limit(1); if (chosen && !x) throw new AppError(404, 'Không tìm thấy mẫu in này'); return x ?? base;
}
export function registerDocTemplates(app: FastifyInstance, db: Db, conf: Settings) {
  const setup = { preHandler: need('print.setup') };
  const check = (y: Pick<DocTemplateInput, 'kind' | 'body' | 'isDefault' | 'active'>) => {
    const k = DOC_KINDS[y.kind], bad = fieldsIn(y.body).find((x) => !Object.hasOwn(k.fields, x)), block = parseDoc(y.body, {}).find((l) => l.kind === 'block' && !Object.hasOwn(k.blocks, l.name));
    if (bad) throw new AppError(400, `Không có ô dữ liệu {${bad}} trong loại văn bản này`, { body: `Không có ô {${bad}}` }); if (block?.kind === 'block') throw new AppError(400, `Không có khối ${block.name}`, { body: `Không có khối ${block.name}` }); if (y.isDefault && !y.active) throw new AppError(400, 'Mẫu mặc định phải đang dùng', { active: 'Mẫu mặc định phải đang dùng' });
  };
  app.get('/api/doc-templates', setup, async (): Promise<DocTemplate[]> => (await db.select({ d, by: p.fullName }).from(d).leftJoin(p, eq(p.id, d.updatedBy)).orderBy(asc(d.kind), desc(d.isDefault), asc(d.name))).map(({ d: x, by }) => ({ id: x.id, kind: x.kind, name: x.name, body: x.body, landscape: x.landscape, fontSize: x.fontSize, isDefault: x.isDefault, active: x.active, updatedAt: x.updatedAt.toISOString(), by: by ?? '' })));
  app.post('/api/doc-templates', setup, async (req, reply) => {
    const { updatedAt: _, ...y } = parse(DocTemplateInput, req.body); check(y);
    const id = await db.transaction(async (tx) => { if (y.isDefault) await tx.update(d).set({ isDefault: false }).where(eq(d.kind, y.kind)); const [x] = await tx.insert(d).values({ ...y, updatedBy: sessionOf(req).me.id }).returning({ id: d.id }); await record(tx, req, { area: 'print', action: 'CREATE', entity: 'doc-template', entityId: x!.id, summary: `Thêm mẫu in ${y.name}` }); return x!.id; });
    return reply.status(201).send({ message: `Đã thêm mẫu ${y.name}`, id });
  });
  app.put('/api/doc-templates/:id', setup, async (req) => {
    const id = idOf(req), { updatedAt, ...y } = parse(DocTemplateInput, req.body); check(y);
    await db.transaction(async (tx) => { const [x] = await tx.select().from(d).where(eq(d.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy mẫu này'); assertFresh(x, updatedAt); if (x.kind !== y.kind) throw new AppError(400, 'Không đổi được loại văn bản của mẫu'); const c = diff({ name: x.name, body: x.body, landscape: x.landscape, fontSize: x.fontSize, isDefault: x.isDefault, active: x.active }, { name: y.name, body: y.body, landscape: y.landscape, fontSize: y.fontSize, isDefault: y.isDefault, active: y.active }); if (!c.changed) return;
      if (y.isDefault) await tx.update(d).set({ isDefault: false }).where(eq(d.kind, y.kind)); await tx.update(d).set({ ...y, updatedBy: sessionOf(req).me.id, updatedAt: new Date() }).where(eq(d.id, id)); await record(tx, req, { area: 'print', action: 'UPDATE', entity: 'doc-template', entityId: id, summary: `Sửa mẫu in ${y.name}`, before: c.before, after: c.after }); });
    return { message: 'Đã lưu mẫu in', id };
  });
  app.delete('/api/doc-templates/:id', setup, async (req) => {
    const id = idOf(req), name = await db.transaction(async (tx) => { const [x] = await tx.delete(d).where(eq(d.id, id)).returning(); if (!x) throw new AppError(404, 'Không tìm thấy mẫu này'); await record(tx, req, { area: 'print', action: 'DELETE', entity: 'doc-template', entityId: id, summary: `Xoá mẫu in ${x.name}`, before: { name: x.name, body: x.body } }); return x.name; }); return { message: `Đã xoá mẫu ${name}` };
  });
  /** Xem thử mẫu đang sửa: mỗi ô dữ liệu hiện chính tên của nó. */
  app.post('/api/doc-templates/preview', setup, async (req, reply) => {
    const y = parse(DocTemplateInput.pick({ kind: true, body: true, landscape: true, fontSize: true }), req.body); check({ ...y, isDefault: false, active: true }); const k = DOC_KINDS[y.kind], blocks = Object.fromEntries(Object.entries(k.blocks).map(([n, t]) => [n, { text: `[${t}]`, italics: true, alignment: 'center', margin: [0, 6, 0, 6] }]));
    return sendFile(reply, 'pdf', `Xem thử ${k.label}`, await toPdf(makeDoc({ title: k.label, body: y.body, landscape: y.landscape, fontSize: y.fontSize, data: Object.fromEntries(Object.entries(k.fields).map(([n, t]) => [n, `[${t}]`])), head: headOf(await conf.all()), signs: [{ title: 'Người đề nghị' }, { title: 'Người duyệt' }], blocks })));
  });
}
