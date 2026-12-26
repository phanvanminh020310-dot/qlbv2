import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, count, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { CatalogInput, CatalogName, type CatalogItem } from '@qlbs/contracts';
import { diff, writeAudit } from '../audit/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { employeeTypes, jobTitles, managementPositions, userManagementPositions, users } from '../db/schema.ts';
import { assertFresh, idOf, pgCode, sameText } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { can } from './scope.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Table = typeof jobTitles;
// Ba danh mục có cùng cột, chỉ khác cách đếm người dùng và cách đổi tên theo.
const LIST: Record<CatalogName, { table: Table; perm: string; label: string }> = {
  'chuc-danh': { table: jobTitles, perm: 'job_title', label: 'chức danh' },
  'chuc-vu': { table: managementPositions as unknown as Table, perm: 'management_position', label: 'chức vụ' },
  'loai-nhan-vien': { table: employeeTypes as unknown as Table, perm: 'employee_type', label: 'loại nhân viên' },
};

export function registerCatalogs(app: FastifyInstance, db: Db) {
  const pick = (req: FastifyRequest, action: string) => {
    const name = CatalogName.safeParse((req.params as { catalog?: string }).catalog); if (!name.success) throw new AppError(404, 'Không tìm thấy danh mục');
    const c = LIST[name.data]; if (!can(sessionOf(req).me, `${c.perm}.${action}`)) throw new AppError(403, 'Bạn chưa được cấp quyền dùng chức năng này');
    return { ...c, name: name.data };
  };
  const counts = async (tx: Pick<Db, 'select'>, name: CatalogName): Promise<Map<string | number, number>> => {
    const live = isNull(users.deletedAt), key = sql<string>`lower(btrim(${users.title}))`;
    const rows: { k: string | number | null; n: number }[] = name === 'chuc-danh' ? await tx.select({ k: key, n: count() }).from(users).where(live).groupBy(key)
      : name === 'loai-nhan-vien' ? await tx.select({ k: users.employeeTypeId, n: count() }).from(users).where(live).groupBy(users.employeeTypeId)
        : await tx.select({ k: userManagementPositions.managementPositionId, n: count() }).from(userManagementPositions).innerJoin(users, and(eq(users.id, userManagementPositions.userId), live)).groupBy(userManagementPositions.managementPositionId);
    return new Map(rows.filter((r) => r.k !== null).map((r) => [r.k!, r.n]));
  };
  const keyOf = (name: CatalogName, r: { id: number; name: string }) => name === 'chuc-danh' ? r.name.trim().toLowerCase() : r.id;
  async function unique(tx: Tx, c: { table: Table; label: string }, v: CatalogInput, except: number) {
    const [d] = await tx.select({ code: c.table.code }).from(c.table).where(and(or(sameText(c.table.code, v.code), sameText(c.table.name, v.name)), ne(c.table.id, except))).limit(1);
    if (!d) return;
    const f = d.code.trim().toLowerCase() === v.code.toLowerCase() ? 'code' : 'name', m = f === 'code' ? 'Mã này đã có' : `Tên ${c.label} này đã có`;
    throw new AppError(409, m, { [f]: m });
  }
  const dup = (e: unknown): never => { if (pgCode(e) === '23505') throw new AppError(409, 'Mã hoặc tên này đã có'); throw e; };
  const vals = (v: CatalogInput) => ({ code: v.code, name: v.name, note: v.note, sortOrder: v.sortOrder, active: v.active });

  app.get('/api/catalogs/:catalog', async (req): Promise<CatalogItem[]> => {
    const { me } = sessionOf(req), n = CatalogName.safeParse((req.params as { catalog: string }).catalog);
    const c = n.success && can(me, 'user.view') ? { ...LIST[n.data], name: n.data } : pick(req, 'view');
    const [rows, m] = await Promise.all([db.select().from(c.table).orderBy(asc(c.table.sortOrder), asc(c.table.name)), counts(db, c.name)]);
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, note: r.note, sortOrder: r.sortOrder, active: r.active, updatedAt: r.updatedAt.toISOString(), userCount: m.get(keyOf(c.name, r)) ?? 0 }));
  });
  app.post('/api/catalogs/:catalog', async (req, reply) => {
    const c = pick(req, 'create'), v = parse(CatalogInput, req.body);
    await db.transaction(async (tx) => {
      await unique(tx, c, v, 0);
      const [r] = await tx.insert(c.table).values(vals(v)).returning({ id: c.table.id });
      await writeAudit(tx, req, { action: 'CREATE', entity: c.perm, entityId: r!.id, description: `Thêm ${c.label} ${v.name}`, after: vals(v) });
    }).catch(dup);
    return reply.status(201).send({ message: `Đã thêm ${v.name}` });
  });
  app.put('/api/catalogs/:catalog/:id', async (req) => {
    const c = pick(req, 'update'), id = idOf(req), v = parse(CatalogInput, req.body);
    await db.transaction(async (tx) => {
      const [r] = await tx.select().from(c.table).where(eq(c.table.id, id)).for('update').limit(1);
      if (!r) throw new AppError(404, `Không tìm thấy ${c.label}`);
      assertFresh(r, v.updatedAt); await unique(tx, c, v, id);
      const d = diff({ code: r.code, name: r.name, note: r.note, sortOrder: r.sortOrder, active: r.active }, vals(v)); if (!d.changed) return;
      await tx.update(c.table).set({ ...vals(v), updatedAt: new Date() }).where(eq(c.table.id, id));
      // Hồ sơ người dùng lưu tên chức danh, chức vụ dạng chữ nên phải đổi theo.
      if (v.name !== r.name && c.name === 'chuc-danh') await tx.update(users).set({ title: v.name, updatedAt: new Date() }).where(sameText(users.title, r.name));
      if ((v.name !== r.name || v.sortOrder !== r.sortOrder) && c.name === 'chuc-vu') await tx.execute(sql`update users u set management_position = x.names, updated_at = now() from (
        select l.user_id, string_agg(p.name, '; ' order by p.sort_order, p.name) as names from user_management_positions l join management_positions p on p.id = l.management_position_id
        where l.user_id in (select user_id from user_management_positions where management_position_id = ${id}) group by l.user_id) x where u.id = x.user_id`);
      await writeAudit(tx, req, { action: 'UPDATE', entity: c.perm, entityId: id, description: `Sửa ${c.label} ${v.name}`, before: d.before, after: d.after });
    }).catch(dup);
    return { message: `Đã lưu ${v.name}` };
  });
  app.delete('/api/catalogs/:catalog/:id', async (req) => {
    const c = pick(req, 'delete'), id = idOf(req);
    const name = await db.transaction(async (tx) => {
      const [r] = await tx.select().from(c.table).where(eq(c.table.id, id)).for('update').limit(1);
      if (!r) throw new AppError(404, `Không tìm thấy ${c.label}`);
      const n = (await counts(tx, c.name)).get(keyOf(c.name, r)) ?? 0;
      if (n) throw new AppError(409, `Còn ${n} người dùng thuộc ${c.label} này. Hãy đổi hồ sơ của họ trước, hoặc chọn ngừng dùng.`);
      await tx.delete(c.table).where(eq(c.table.id, id));
      await writeAudit(tx, req, { action: 'DELETE', entity: c.perm, entityId: id, description: `Xoá ${c.label} ${r.name}`, before: { code: r.code, name: r.name, note: r.note } });
      return r.name;
    }).catch((e: unknown): never => { if (pgCode(e) === '23503') throw new AppError(409, `Còn hồ sơ đã xoá đang dùng ${c.label} này. Hãy chọn ngừng dùng thay vì xoá.`); throw e; });
    return { message: `Đã xoá ${name}` };
  });
}
