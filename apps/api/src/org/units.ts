import type { FastifyInstance } from 'fastify';
import { and, asc, count, eq, isNull, ne, sql } from 'drizzle-orm';
import { UnitInput, type UnitItem } from '@qlbs/contracts';
import { diff, record } from '../activity/log.ts';
import { need } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { people, units as u } from '../db/schema/index.ts';
import { assertFresh, idOf, pgCode, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';

type Row = typeof u.$inferSelect;
/** Xếp theo cây: cấp trên đứng trước cấp dưới, cùng cấp theo thứ tự đã đặt. */
export function treeOrder<T extends { id: number; parentId: number | null }>(rows: T[]): (T & { depth: number })[] {
  const ids = new Set(rows.map((r) => r.id)), kids = new Map<number | null, T[]>();
  for (const r of rows) { const k = r.parentId && ids.has(r.parentId) ? r.parentId : null, l = kids.get(k); if (l) l.push(r); else kids.set(k, [r]); }
  const out: (T & { depth: number })[] = [], walk = (k: number | null, depth: number) => { for (const r of kids.get(k) ?? []) { out.push({ ...r, depth }); walk(r.id, depth + 1); } };
  walk(null, 0); return out;
}

export function registerUnits(app: FastifyInstance, db: Db) {
  const taken = () => new AppError(409, 'Mã đơn vị đã có', { code: 'Mã đơn vị đã có' });
  const dup = (e: unknown): never => { if (pgCode(e) === '23505') throw taken(); throw e; };
  const vals = (v: UnitInput | Row) => ({ code: v.code, name: v.name, shortName: v.shortName, kind: v.kind, parentId: v.parentId, headName: v.headName, phone: v.phone, email: v.email, note: v.note, sortOrder: v.sortOrder, active: v.active });
  /** Đổi cấp trên ảnh hưởng cả cây, nên mỗi lúc chỉ một người được sửa cây. */
  const lockTree = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(4100, 1)`);
  async function checkParent(tx: Tx, parentId: number | null, self?: number) {
    if (!parentId) return;
    const bad = (m: string) => new AppError(400, m, { parentId: m }), all = await tx.select({ id: u.id, p: u.parentId }).from(u).where(isNull(u.deletedAt)), up = new Map(all.map((x) => [x.id, x.p]));
    if (!up.has(parentId)) throw bad('Đơn vị cấp trên không còn dùng');
    for (let x: number | null | undefined = parentId, i = 0; x && i <= all.length; x = up.get(x), i++) if (x === self) throw bad('Không chọn được chính nó hay đơn vị trực thuộc của nó làm cấp trên');
  }
  const load = async (tx: Tx, id: number) => { const [r] = await tx.select().from(u).where(and(eq(u.id, id), isNull(u.deletedAt))).for('update').limit(1); if (!r) throw new AppError(404, 'Không tìm thấy đơn vị'); return r; };

  // Tên đơn vị không phải điều bí mật: ai đăng nhập cũng cần để chọn khoa và đọc lịch.
  app.get('/api/units', async (): Promise<UnitItem[]> => {
    const rows = await db.select({ u, people: count(people.id) }).from(u).leftJoin(people, and(eq(people.unitId, u.id), eq(people.active, true), isNull(people.deletedAt))).where(isNull(u.deletedAt)).groupBy(u.id).orderBy(asc(u.sortOrder), asc(u.name));
    return treeOrder(rows.map(({ u: r, people: n }) => ({ id: r.id, ...vals(r), people: n, updatedAt: r.updatedAt.toISOString() })));
  });
  app.post('/api/units', { preHandler: need('org.edit') }, async (req, reply) => {
    const v = parse(UnitInput, req.body);
    await db.transaction(async (tx) => {
      await lockTree(tx); await checkParent(tx, v.parentId);
      const [r] = await tx.insert(u).values(vals(v)).returning({ id: u.id });
      await record(tx, req, { area: 'org', action: 'CREATE', entity: 'unit', entityId: r!.id, summary: `Thêm đơn vị ${v.name}`, after: vals(v), unitId: r!.id });
    }).catch(dup);
    return reply.status(201).send({ message: `Đã thêm ${v.name}` });
  });
  app.put('/api/units/:id', { preHandler: need('org.edit') }, async (req) => {
    const id = idOf(req), v = parse(UnitInput, req.body);
    await db.transaction(async (tx) => {
      await lockTree(tx); const r = await load(tx, id); assertFresh(r, v.updatedAt);
      const d = diff(vals(r), vals(v)); if (!d.changed) return;
      await checkParent(tx, v.parentId, id);
      await tx.update(u).set({ ...vals(v), updatedAt: new Date() }).where(eq(u.id, id));
      await record(tx, req, { area: 'org', action: 'UPDATE', entity: 'unit', entityId: id, summary: `Sửa đơn vị ${v.name}`, before: d.before, after: d.after, unitId: id });
    }).catch(dup);
    return { message: `Đã lưu ${v.name}` };
  });
  app.delete('/api/units/:id', { preHandler: need('org.edit') }, async (req) => {
    const id = idOf(req);
    const name = await db.transaction(async (tx) => {
      await lockTree(tx); const r = await load(tx, id);
      const [k] = await tx.select({ n: count() }).from(u).where(and(eq(u.parentId, id), isNull(u.deletedAt), ne(u.id, id)));
      if (k?.n) throw new AppError(400, `Còn ${k.n} đơn vị trực thuộc. Hãy chuyển hoặc xoá các đơn vị đó trước.`);
      const [n] = await tx.select({ n: count() }).from(people).where(and(eq(people.unitId, id), isNull(people.deletedAt)));
      if (n?.n) throw new AppError(400, `Còn ${n.n} người thuộc đơn vị này. Hãy chuyển họ sang đơn vị khác, hoặc chọn ngừng dùng.`);
      await tx.update(u).set({ active: false, deletedAt: new Date(), updatedAt: new Date() }).where(eq(u.id, id));
      await record(tx, req, { area: 'org', action: 'DELETE', entity: 'unit', entityId: id, summary: `Xoá đơn vị ${r.name}`, before: { code: r.code, name: r.name }, unitId: id });
      return r.name;
    });
    return { message: `Đã xoá ${name}` };
  });
}
