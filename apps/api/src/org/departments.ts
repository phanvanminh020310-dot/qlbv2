import type { FastifyInstance } from 'fastify';
import { and, asc, count, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { DepartmentInput, type DepartmentItem } from '@qlbs/contracts';
import { diff, writeAudit } from '../audit/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { departments as d, users } from '../db/schema.ts';
import { assertFresh, idOf, pgCode } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export function registerDepartments(app: FastifyInstance, db: Db) {
  const taken = () => new AppError(409, 'Mã đơn vị đã có', { code: 'Mã đơn vị đã có' });
  const dup = (e: unknown): never => { if (pgCode(e) === '23505') throw taken(); throw e; };
  const vals = (v: DepartmentInput) => ({ code: v.code, name: v.name, shortName: v.shortName, kind: v.kind, parentId: v.parentId, headName: v.headName, phone: v.phone, email: v.email, note: v.note, reportEnabled: v.reportEnabled, sortOrder: v.sortOrder, active: v.active });
  /** Đơn vị đổi chỗ làm đổi cả cây, nên chỉ một người được sửa cây tại một thời điểm. */
  const lockTree = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(4100, 1)`);
  async function parentOf(tx: Tx, parentId: number | null, self?: { id: number; path: string }) {
    if (!parentId) return null;
    const bad = (m: string) => new AppError(400, m, { parentId: m });
    const [p] = await tx.select().from(d).where(and(eq(d.id, parentId), isNull(d.deletedAt))).limit(1);
    if (!p) throw bad('Đơn vị cấp trên không còn dùng');
    if (self && (p.id === self.id || p.path.startsWith(self.path))) throw bad('Không chọn được chính nó hay đơn vị trực thuộc của nó làm cấp trên');
    return p;
  }
  const whole = (req: Parameters<typeof sessionOf>[0]) => { if (sessionOf(req).me.dataScope !== 'ALL') throw new AppError(403, 'Chỉ người có phạm vi toàn viện mới sửa được cơ cấu khoa phòng'); };

  app.get('/api/departments', { preHandler: need('department.view', 'user.view') }, async (req): Promise<DepartmentItem[]> => {
    const { me } = sessionOf(req);
    const mine = me.dataScope === 'ALL' ? undefined : inArray(d.id, me.departmentIds.length ? me.departmentIds : [-1]);
    const rows = await db.select({
      id: d.id, code: d.code, name: d.name, shortName: d.shortName, kind: d.kind, parentId: d.parentId, level: d.level, path: d.path, headName: d.headName, phone: d.phone, email: d.email, note: d.note,
      reportEnabled: d.reportEnabled, sortOrder: d.sortOrder, active: d.active, updatedAt: d.updatedAt, userCount: count(users.id),
    }).from(d).leftJoin(users, and(eq(users.departmentId, d.id), eq(users.active, true), isNull(users.deletedAt))).where(and(isNull(d.deletedAt), mine)).groupBy(d.id).orderBy(asc(d.sortOrder), asc(d.name));
    return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
  });
  app.post('/api/departments', { preHandler: need('department.create') }, async (req, reply) => {
    whole(req); const v = parse(DepartmentInput, req.body);
    await db.transaction(async (tx) => {
      await lockTree(tx); const p = await parentOf(tx, v.parentId);
      const [r] = await tx.insert(d).values({ ...vals(v), level: (p?.level ?? 0) + 1 }).returning({ id: d.id });
      await tx.update(d).set({ path: `${p?.path || '/'}${r!.id}/` }).where(eq(d.id, r!.id));
      await writeAudit(tx, req, { action: 'CREATE', entity: 'department', entityId: r!.id, description: `Thêm đơn vị ${v.name}`, after: vals(v), departmentId: r!.id });
    }).catch(dup);
    return reply.status(201).send({ message: `Đã thêm ${v.name}` });
  });
  app.put('/api/departments/:id', { preHandler: need('department.update') }, async (req) => {
    whole(req); const id = idOf(req), v = parse(DepartmentInput, req.body);
    await db.transaction(async (tx) => {
      await lockTree(tx);
      const [r] = await tx.select().from(d).where(and(eq(d.id, id), isNull(d.deletedAt))).for('update').limit(1);
      if (!r) throw new AppError(404, 'Không tìm thấy đơn vị');
      assertFresh(r, v.updatedAt);
      const df = diff(vals(r as unknown as DepartmentInput), vals(v)); if (!df.changed) return;
      const path = r.path || `/${id}/`, p = await parentOf(tx, v.parentId, { id, path }), level = (p?.level ?? 0) + 1, next = `${p?.path || '/'}${id}/`;
      await tx.update(d).set({ ...vals(v), level, path: next, updatedAt: new Date() }).where(eq(d.id, id));
      if (next !== path || level !== r.level) await tx.update(d).set({ path: sql`${next} || substr(${d.path}, ${path.length + 1})`, level: sql`${d.level} + ${level - r.level}`, updatedAt: new Date() }).where(and(sql`starts_with(${d.path}, ${path})`, ne(d.id, id)));
      await writeAudit(tx, req, { action: 'UPDATE', entity: 'department', entityId: id, description: `Sửa đơn vị ${v.name}`, before: df.before, after: df.after, departmentId: id });
    }).catch(dup);
    return { message: `Đã lưu ${v.name}` };
  });
  app.delete('/api/departments/:id', { preHandler: need('department.delete') }, async (req) => {
    whole(req); const id = idOf(req);
    const name = await db.transaction(async (tx) => {
      await lockTree(tx);
      const [r] = await tx.select().from(d).where(and(eq(d.id, id), isNull(d.deletedAt))).for('update').limit(1);
      if (!r) throw new AppError(404, 'Không tìm thấy đơn vị');
      const [c] = await tx.select({ n: count() }).from(d).where(and(eq(d.parentId, id), isNull(d.deletedAt)));
      if (c?.n) throw new AppError(400, `Còn ${c.n} đơn vị trực thuộc. Hãy chuyển hoặc xoá các đơn vị đó trước.`);
      const [u] = await tx.select({ n: count() }).from(users).where(and(eq(users.departmentId, id), isNull(users.deletedAt)));
      if (u?.n) throw new AppError(400, `Còn ${u.n} người thuộc đơn vị này. Hãy chuyển họ sang đơn vị khác, hoặc chọn ngừng dùng.`);
      await tx.update(d).set({ active: false, deletedAt: new Date(), updatedAt: new Date() }).where(eq(d.id, id));
      await writeAudit(tx, req, { action: 'DELETE', entity: 'department', entityId: id, description: `Xoá đơn vị ${r.name}`, before: { code: r.code, name: r.name }, departmentId: id });
      return r.name;
    });
    return { message: `Đã xoá ${name}` };
  });
}
