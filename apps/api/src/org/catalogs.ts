import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, eq, ne, or, sql } from 'drizzle-orm';
import { CatalogInput, CatalogName, type CatalogItem } from '@qlbs/contracts';
import { diff, record } from '../activity/log.ts';
import { need } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { catalogItems as c, type CatalogKind } from '../db/schema/index.ts';
import { assertFresh, idOf, pgCode, sameText, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';

const LIST: Record<CatalogName, { kind: CatalogKind; label: string }> = { 'chuc-danh': { kind: 'PROFESSION', label: 'chức danh' }, 'chuc-vu': { kind: 'POSITION', label: 'chức vụ' }, 'loai-nhan-vien': { kind: 'EMPLOYEE_TYPE', label: 'loại nhân viên' }, 'nguon-von': { kind: 'FUND', label: 'nguồn vốn' } };
/** Đếm một lần cho mọi loại danh mục: mã số không trùng nhau giữa các loại. Tên cột ghi đủ bảng vì Drizzle bỏ tên bảng khi truy vấn chỉ có một bảng. */
const used = sql<number>`((select count(*) from people p where p.deleted_at is null and (p.profession_id = catalog_items.id or p.employee_type_id = catalog_items.id))
  + (select count(*) from person_positions x join people p on p.id = x.person_id and p.deleted_at is null where x.position_id = catalog_items.id)
  + (select count(*) from assets s where s.deleted_at is null and s.fund_id = catalog_items.id))::int`;

export function registerCatalogs(app: FastifyInstance, db: Db) {
  const pick = (req: FastifyRequest) => { const n = CatalogName.safeParse((req.params as { catalog?: string }).catalog); if (!n.success) throw new AppError(404, 'Không tìm thấy danh mục'); return LIST[n.data]; };
  async function unique(tx: Tx, l: { kind: CatalogKind; label: string }, v: CatalogInput, except: number) {
    const [d] = await tx.select({ code: c.code }).from(c).where(and(eq(c.kind, l.kind), or(sameText(c.code, v.code), sameText(c.name, v.name)), ne(c.id, except))).limit(1); if (!d) return;
    const f = d.code.trim().toLowerCase() === v.code.toLowerCase() ? 'code' : 'name', m = f === 'code' ? 'Mã này đã có' : `Tên ${l.label} này đã có`;
    throw new AppError(409, m, { [f]: m });
  }
  const dup = (e: unknown): never => { if (pgCode(e) === '23505') throw new AppError(409, 'Mã hoặc tên này đã có'); throw e; };
  const vals = (l: { kind: CatalogKind }, v: CatalogInput) => ({ code: v.code, name: v.name, note: v.note, flags: l.kind === 'PROFESSION' && v.doctor ? { doctor: true } : {}, sortOrder: v.sortOrder, active: v.active });
  const load = async (tx: Tx, l: { kind: CatalogKind; label: string }, id: number) => { const [r] = await tx.select().from(c).where(and(eq(c.id, id), eq(c.kind, l.kind))).for('update').limit(1); if (!r) throw new AppError(404, `Không tìm thấy ${l.label}`); return r; };
  const seen = (r: { code: string; name: string; note: string; flags: { doctor?: boolean }; sortOrder: number; active: boolean }) => ({ code: r.code, name: r.name, note: r.note, doctor: !!r.flags.doctor, sortOrder: r.sortOrder, active: r.active });

  app.get('/api/catalogs/:catalog', async (req): Promise<CatalogItem[]> => {
    const rows = await db.select({ c, used }).from(c).where(eq(c.kind, pick(req).kind)).orderBy(asc(c.sortOrder), asc(c.name));
    return rows.map(({ c: r, used: n }) => ({ id: r.id, ...seen(r), used: n, updatedAt: r.updatedAt.toISOString() }));
  });
  app.post('/api/catalogs/:catalog', { preHandler: need('org.edit') }, async (req, reply) => {
    const l = pick(req), v = parse(CatalogInput, req.body);
    await db.transaction(async (tx) => {
      await unique(tx, l, v, 0); const [r] = await tx.insert(c).values({ kind: l.kind, ...vals(l, v) }).returning();
      await record(tx, req, { area: 'org', action: 'CREATE', entity: 'catalog', entityId: r!.id, summary: `Thêm ${l.label} ${v.name}`, after: seen(r!) });
    }).catch(dup);
    return reply.status(201).send({ message: `Đã thêm ${v.name}` });
  });
  app.put('/api/catalogs/:catalog/:id', { preHandler: need('org.edit') }, async (req) => {
    const l = pick(req), id = idOf(req), v = parse(CatalogInput, req.body);
    await db.transaction(async (tx) => {
      const r = await load(tx, l, id); assertFresh(r, v.updatedAt); await unique(tx, l, v, id);
      const next = vals(l, v), d = diff(seen(r), seen({ ...r, ...next })); if (!d.changed) return;
      await tx.update(c).set({ ...next, updatedAt: new Date() }).where(eq(c.id, id));
      await record(tx, req, { area: 'org', action: 'UPDATE', entity: 'catalog', entityId: id, summary: `Sửa ${l.label} ${v.name}`, before: d.before, after: d.after });
    }).catch(dup);
    return { message: `Đã lưu ${v.name}` };
  });
  app.delete('/api/catalogs/:catalog/:id', { preHandler: need('org.edit') }, async (req) => {
    const l = pick(req), id = idOf(req);
    const name = await db.transaction(async (tx) => {
      const r = await load(tx, l, id), [n] = await tx.select({ used }).from(c).where(eq(c.id, id));
      if (n?.used) throw new AppError(409, l.kind === 'FUND' ? `Còn ${n.used} tài sản thuộc nguồn vốn này. Hãy chọn ngừng dùng.` : `Còn ${n.used} người thuộc ${l.label} này. Hãy đổi hồ sơ của họ trước, hoặc chọn ngừng dùng.`);
      await tx.delete(c).where(eq(c.id, id));
      await record(tx, req, { area: 'org', action: 'DELETE', entity: 'catalog', entityId: id, summary: `Xoá ${l.label} ${r.name}`, before: seen(r) });
      return r.name;
    }).catch((e: unknown): never => { if (pgCode(e) === '23503') throw new AppError(409, `Còn hồ sơ đã xoá đang dùng ${l.label} này. Hãy chọn ngừng dùng thay vì xoá.`); throw e; });
    return { message: `Đã xoá ${name}` };
  });
}
