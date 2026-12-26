/** Danh mục của phần tài sản: sổ, nhóm, mẫu máy, vị trí, nhà cung cấp. */
import type { FastifyInstance } from 'fastify';
import { asc, eq, sql } from 'drizzle-orm';
import { BookInput, GroupInput, ModelInput, PlaceInput, SupplierInput, type AssetSetup } from '@qlbs/contracts';
import type { z } from 'zod';
import { diff, record } from '../activity/log.ts';
import { need } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, pgCode, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { checkUnit, treeOf, under } from './store.ts';

const { assetBooks: b, assetGroups: g, assetModels: m, places: pl, suppliers: s, catalogItems: c } = t;
const used = (from: string, where: string) => sql<number>`(select count(*) from ${sql.raw(from)} x where ${sql.raw(where)})::int`;
interface Row { id: number; name: string; active: boolean; updatedAt: Date }

export function registerAssetSetup(app: FastifyInstance, db: Db) {
  const run = { preHandler: need('asset.setup') };
  app.get('/api/assets/setup', run, async (): Promise<AssetSetup> => {
    const live = 'x.deleted_at is null and ', [books, groups, models, places, suppliers, funds] = await Promise.all([
      db.select({ r: b, n: used('assets', `${live}x.book_id = asset_books.id`) }).from(b).orderBy(asc(b.sortOrder), asc(b.name)), db.select({ r: g, n: used('assets', `${live}x.group_id = asset_groups.id`) }).from(g).orderBy(asc(g.sortOrder), asc(g.name)), db.select({ r: m, n: used('assets', `${live}x.model_id = asset_models.id`) }).from(m).orderBy(asc(m.sortOrder), asc(m.code)),
      db.select({ r: pl, n: used('assets', `${live}x.place_id = places.id`) }).from(pl).orderBy(asc(pl.sortOrder), asc(pl.name)), db.select({ r: s, n: used('assets', `${live}x.supplier_id = suppliers.id`) }).from(s).orderBy(asc(s.name)), db.select({ id: c.id, name: c.name, active: c.active }).from(c).where(eq(c.kind, 'FUND')).orderBy(asc(c.sortOrder), asc(c.name))]);
    const out = <T extends Row>(l: { r: T; n: number }[]) => l.map(({ r, n }) => ({ ...r, used: n, updatedAt: r.updatedAt.toISOString() })); return { books: out(books), groups: out(groups), models: out(models), places: out(places).map(({ search: _s, ...x }) => x), suppliers: out(suppliers), funds };
  });

  const bad = (field: string, text: string, code = 400) => new AppError(code, text, { [field]: text });
  /** Không đặt mục vào trong chính nó. */
  const noLoop = async (tx: Tx, x: typeof g | typeof pl, id: number, parentId: number | null) => { if (parentId && id && under([id], await treeOf(tx, x)).includes(parentId)) throw bad('parentId', 'Không đặt mục vào trong chính nó'); };
  /** Mỗi danh mục: thêm, sửa, xoá theo cùng một cách. Mục đang dùng thì không xoá, chỉ ngừng dùng. */
  function crud<S extends z.ZodType<{ name: string; active: boolean; updatedAt?: string }>>(path: string, label: string, table: typeof b | typeof g | typeof m | typeof pl | typeof s, schema: S, o: { dup: [string, string]; users: [string, string][]; check?: (tx: Tx, v: z.infer<S>, old: Record<string, unknown> | null) => Promise<void> }) {
    const url = `/api/assets/setup/${path}`, x = table as typeof s, vals = (v: z.infer<S>) => { const { updatedAt: _u, ...r } = v as { updatedAt?: string }; return r as Record<string, unknown>; }, dup = (e: unknown): never => { if (pgCode(e) === '23505') throw bad(o.dup[0], o.dup[1], 409); throw e; };
    const load = async (tx: Tx, id: number) => { const [r] = await tx.select().from(x).where(eq(x.id, id)).for('update'); if (!r) throw new AppError(404, `Không tìm thấy ${label}`); return r as unknown as Row & Record<string, unknown>; };
    app.post(url, run, async (req, reply) => { const v = parse(schema, req.body) as z.infer<S>, id = await db.transaction(async (tx) => { await o.check?.(tx, v, null); const [r] = await tx.insert(x).values(vals(v) as never).returning({ id: x.id }); await record(tx, req, { area: 'asset', action: 'CREATE', entity: `asset_${path}`, entityId: r!.id, summary: `Thêm ${label} ${v.name}`, after: vals(v) }); return r!.id; }).catch(dup); return reply.status(201).send({ message: `Đã thêm ${v.name}`, id }); });
    app.put(`${url}/:id`, run, async (req) => { const id = idOf(req), v = parse(schema, req.body) as z.infer<S>; await db.transaction(async (tx) => { const old = await load(tx, id); assertFresh(old, v.updatedAt); const d = diff(old, vals(v)); if (!d.changed) return; await o.check?.(tx, v, old); await tx.update(x).set({ ...vals(v), updatedAt: new Date() } as never).where(eq(x.id, id)); await record(tx, req, { area: 'asset', action: 'UPDATE', entity: `asset_${path}`, entityId: id, summary: `Sửa ${label} ${v.name}`, before: d.before, after: d.after }); }).catch(dup); return { message: `Đã lưu ${v.name}` }; });
    app.delete(`${url}/:id`, run, async (req) => { const id = idOf(req), name = await db.transaction(async (tx) => { const old = await load(tx, id); for (const [from, col] of o.users) { const r = await tx.execute(sql`select 1 from ${sql.raw(from)} where ${sql.raw(col)} = ${id} limit 1`) as unknown as { rows: unknown[] }; if (r.rows.length) throw new AppError(409, `${old.name} đang được dùng nên không xoá được. Có thể ngừng dùng.`); } await tx.delete(x).where(eq(x.id, id)); await record(tx, req, { area: 'asset', action: 'DELETE', entity: `asset_${path}`, entityId: id, summary: `Xoá ${label} ${old.name}` }); return old.name; }); return { message: `Đã xoá ${name}` }; });
  }
  crud('books', 'sổ', b, BookInput, { dup: ['code', 'Mã sổ này đã có'], users: [['assets', 'book_id'], ['asset_groups', 'book_id'], ['asset_models', 'book_id'], ['vouchers', 'book_id']], check: async (tx, v, old) => { if (v.unitId !== old?.unitId) await checkUnit(tx, v.unitId); } });
  crud('groups', 'nhóm', g, GroupInput, { dup: ['code', 'Mã nhóm này đã có'], users: [['assets', 'group_id'], ['asset_groups', 'parent_id'], ['asset_models', 'group_id']], check: async (tx, v, old) => {
    if (old && old.bookId !== v.bookId && ((await tx.execute(sql`select 1 from assets where group_id = ${old.id as number} limit 1`)) as unknown as { rows: unknown[] }).rows.length) throw bad('bookId', 'Nhóm đã có tài sản nên không chuyển sang sổ khác được'); if (v.parentId) { const [p] = await tx.select().from(g).where(eq(g.id, v.parentId)); if (!p || p.bookId !== v.bookId) throw bad('parentId', 'Nhóm cha phải cùng sổ'); } await noLoop(tx, g, Number(old?.id ?? 0), v.parentId); } });
  crud('models', 'mẫu máy', m, ModelInput, { dup: ['code', 'Mã mẫu máy này đã có'], users: [['assets', 'model_id']], check: async (tx, v) => { if (v.groupId) { const [p] = await tx.select().from(g).where(eq(g.id, v.groupId)); if (!p || p.bookId !== v.bookId) throw bad('groupId', 'Nhóm phải cùng sổ'); } } });
  crud('places', 'vị trí', pl, PlaceInput, { dup: ['code', 'Mã vị trí này đã có'], users: [['assets', 'place_id'], ['places', 'parent_id'], ['vouchers', 'to_place_id'], ['stocktake_lines', 'book_place_id'], ['stocktake_lines', 'place_id']], check: async (tx, v, old) => { if (v.unitId !== old?.unitId) await checkUnit(tx, v.unitId); await noLoop(tx, pl, Number(old?.id ?? 0), v.parentId); } });
  crud('suppliers', 'nhà cung cấp', s, SupplierInput, { dup: ['name', 'Tên này đã có'], users: [['assets', 'supplier_id'], ['vouchers', 'supplier_id']] });
}
