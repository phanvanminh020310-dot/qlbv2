/** Phần các việc về tài sản cùng dùng: cây nhóm, phạm vi, mã số, đồng bộ đợt kiểm kê đang chạy. */
import { and, asc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { CountScope, Me } from '@qlbs/contracts';
import { TRACKED, countResult, today } from '@qlbs/rules';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { AppError } from '../lib/errors.ts';
import { can, canIn } from '../lib/reach.ts';

export type Reader = Pick<Db, 'select' | 'selectDistinct'>;
export type AssetRow = typeof t.assets.$inferSelect;
export type LineRow = typeof t.stocktakeLines.$inferSelect;
const { assets: a, assetBooks: b, assetGroups: g, places, units, stocktakes: st, stocktakeLines: sl } = t;

/** Ai được thấy nguyên giá: người ghi sổ, người duyệt và kế toán. */
export const seesMoney = (me: Me) => can(me, 'asset.edit') || can(me, 'asset.approve') || can(me, 'asset.finance');
export const mustIn = (me: Me, p: 'asset.edit' | 'asset.approve' | 'asset.view', x: { unitId: number | null; code: string; holderId?: number | null }) => {
  if (canIn(me, p, x.unitId) || (p === 'asset.view' && x.holderId === me.id)) return; throw new AppError(403, `Tài sản ${x.code} ngoài phạm vi của bạn`);
};
/** Các mục đã chọn cùng mọi mục con. */
export function under(ids: number[], all: { id: number; parentId: number | null }[]): number[] {
  const out = new Set(ids); for (let grew = ids.length > 0; grew;) { grew = false; for (const x of all) if (x.parentId && out.has(x.parentId) && !out.has(x.id)) { out.add(x.id); grew = true; } } return [...out];
}
export const treeOf = (db: Reader, x: typeof g | typeof places) => db.select({ id: x.id, parentId: x.parentId }).from(x);
/** Điều kiện chọn tài sản thuộc phạm vi một đợt kiểm kê. Chốt sổ và đồng bộ dùng chung nên không lệch nhau. */
export async function scopeWhere(db: Reader, s: CountScope): Promise<SQL> {
  const l: (SQL | undefined)[] = [isNull(a.deletedAt), inArray(a.status, TRACKED)];
  if (s.bookIds.length) l.push(inArray(a.bookId, s.bookIds));
  if (s.unitIds.length) l.push(s.store ? or(inArray(a.unitId, s.unitIds), isNull(a.unitId)) : inArray(a.unitId, s.unitIds)); else if (!s.store) l.push(sql`${a.unitId} is not null`);
  if (s.placeIds.length) l.push(inArray(a.placeId, under(s.placeIds, await treeOf(db, places)))); if (s.groupIds.length) l.push(inArray(a.groupId, under(s.groupIds, await treeOf(db, g))));
  return and(...l)!;
}
/** Mã kế tiếp theo sổ và nhóm. Mã đã xoá không cấp lại vì tem cũ có thể còn dán trên máy. */
export async function nextCodes(tx: Tx, book: string, group: string, n: number): Promise<string[]> {
  const head = group && group !== book ? `${book}-${group}-` : `${book}-`; await tx.execute(sql`select pg_advisory_xact_lock(720, hashtext(${head}))`);
  const [r] = await tx.select({ n: sql<number>`coalesce(max(substr(${a.code}, ${sql.raw(String(head.length + 1))})::int), 0)::int` }).from(a).where(and(sql`upper(${a.code}) like ${`${head}%`}`, sql`substr(${a.code}, ${sql.raw(String(head.length + 1))}) ~ '^[0-9]{1,9}$'`));
  return Array.from({ length: n }, (_, i) => `${head}${String((r?.n ?? 0) + i + 1).padStart(6, '0')}`);
}
/** Số chứng từ, số đợt kiểm kê: đánh lại từ 1 mỗi tháng hoặc mỗi năm theo phần đầu. */
export async function nextNo(tx: Tx, x: typeof t.vouchers | typeof st, head: string): Promise<string> {
  await tx.execute(sql`select pg_advisory_xact_lock(721, hashtext(${head}))`); const at = sql.raw(String(head.length + 1));
  const [r] = await tx.select({ n: sql<number>`coalesce(max(substr(${x.code}, ${at})::int), 0)::int` }).from(x).where(and(sql`${x.code} like ${`${head}%`}`, sql`substr(${x.code}, ${at}) ~ '^[0-9]{1,6}$'`)); return `${head}${String((r?.n ?? 0) + 1).padStart(3, '0')}`;
}
/** Vị trí phải thuộc khoa đó hoặc là chỗ dùng chung. */
export async function checkPlace(tx: Tx, placeId: number | null, unitId: number | null, old?: number | null) {
  if (!placeId || placeId === old) return; const [x] = await tx.select().from(places).where(eq(places.id, placeId)); const bad = (m: string) => new AppError(400, m, { placeId: m, toPlaceId: m });
  if (!x?.active) throw bad('Vị trí này không còn dùng'); if (x.unitId && x.unitId !== unitId) throw bad(`Vị trí ${x.name} thuộc khoa khác`);
}
export const checkUnit = async (tx: Tx, unitId: number | null, field = 'unitId') => { if (!unitId) return; const [x] = await tx.select({ ok: units.active }).from(units).where(and(eq(units.id, unitId), isNull(units.deletedAt))); if (!x?.ok) throw new AppError(400, 'Đơn vị này không còn dùng', { [field]: 'Đơn vị này không còn dùng' }); };

export const bookOf = (x: Pick<AssetRow, 'unitId' | 'placeId' | 'status' | 'condition' | 'cost' | 'worn'>) => ({ bookUnitId: x.unitId, bookPlaceId: x.placeId, bookStatus: x.status, bookCondition: x.condition, bookCost: x.cost, bookLeft: x.cost - x.worn });
/** Dòng còn tính vào số liệu của đợt. */
export const counted = sql`${sl.sync} not in ('DELETED', 'OUT')`;
/**
 * So hồ sơ tài sản với các đợt đang kiểm rồi sửa phần lệch. Gọi ngay sau mỗi lần đổi hồ sơ, và một lần nữa khi mở đợt,
 * nên đổi bằng đường nào thì đợt kiểm kê cũng về đúng. Không xoá dòng nào; đợt đã khoá sổ giữ nguyên.
 */
export async function syncCounts(tx: Tx, only: { assetIds?: number[]; stocktakeId?: number } = {}): Promise<number> {
  if (only.assetIds && !only.assetIds.length) return 0; let n = 0;
  // Khoá chung: đợt không bị khoá sổ giữa chừng.
  const takes = await tx.select().from(st).where(and(eq(st.state, 'COUNTING'), only.stocktakeId ? eq(st.id, only.stocktakeId) : undefined)).orderBy(asc(st.id)).for('share');
  const some = only.assetIds ? sql`${a.id} = any(${sql.param(only.assetIds)}::int[])` : undefined;
  for (const s of takes) {
    const scope = await scopeWhere(tx, s.scope), inside = sql<boolean>`coalesce((${scope}), false)`;
    const rows = await tx.select({ l: sl, x: a, inside }).from(sl).innerJoin(a, eq(a.id, sl.assetId)).where(and(eq(sl.stocktakeId, s.id), some, or(
      sql`(${a.deletedAt} is not null and ${sl.sync} <> 'DELETED')`,
      and(isNull(a.deletedAt), or(eq(sl.sync, 'DELETED'), sql`(${sl.voucherId} is null and (${sl.bookUnitId}, ${sl.bookPlaceId}, ${sl.bookStatus}, ${sl.bookCondition}, ${sl.bookCost}, ${sl.bookLeft}) is distinct from (${a.unitId}, ${a.placeId}, ${a.status}, ${a.condition}, ${a.cost}, ${a.cost} - ${a.worn}))`,
        sql`(${inside} and (not ${sl.expected} or ${sl.sync} = 'OUT'))`, sql`(not ${inside} and ${sl.expected} and ${sl.sync} <> 'OUT')`))))).orderBy(asc(sl.id)).for('update', { of: sl });
    for (const { l, x, inside: ok } of rows) {
      const first = l.first ?? { code: x.code, name: x.name, unitId: l.bookUnitId, placeId: l.bookPlaceId, status: l.bookStatus, condition: l.bookCondition, cost: l.bookCost, left: l.bookLeft, sync: l.sync }; n++;
      if (x.deletedAt) { await tx.update(sl).set({ sync: 'DELETED', code: l.code || x.code, first }).where(eq(sl.id, l.id)); continue; }
      // Ra khỏi phạm vi (thanh lý, báo mất, đổi sổ) thì thôi tính dù đã đếm, để tổng luôn khớp danh mục. Dòng đã lập chứng từ xử lý thì giữ sổ sách lúc đếm làm bằng chứng.
      const kept = !!l.voucherId && l.expected, book = kept ? {} : bookOf(x), out = !ok && l.expected, next = { ...l, ...book, expected: ok || l.expected };
      // Đã đếm khớp rồi mới điều chuyển, báo hỏng: thực tế đi theo sổ, không biến thành sai vị trí.
      if (l.state === 'SEEN' && l.expected && !kept) { if (l.unitId === l.bookUnitId) next.unitId = next.bookUnitId; if (l.placeId === l.bookPlaceId) next.placeId = next.bookPlaceId; if (l.condition === l.bookCondition) next.condition = next.bookCondition; }
      const sync = out ? 'OUT' as const : l.sync === 'DELETED' || l.sync === 'OUT' || (ok && !l.expected) ? (!l.expected || first.sync === 'ADDED' ? 'ADDED' as const : '' as const) : l.sync;
      await tx.update(sl).set({ ...book, expected: next.expected, unitId: next.unitId, placeId: next.placeId, condition: next.condition, result: out ? '' : countResult(next), sync, first }).where(eq(sl.id, l.id));
    }
    const fresh = await tx.select().from(a).where(and(scope, some, sql`not exists (select 1 from stocktake_lines x where x.stocktake_id = ${s.id} and x.asset_id = assets.id)`));
    for (let i = 0; i < fresh.length; i += 500) n += (await tx.insert(sl).values(fresh.slice(i, i + 500).map((x) => ({ stocktakeId: s.id, assetId: x.id, ...bookOf(x), sync: 'ADDED' as const }))).onConflictDoNothing().returning({ id: sl.id })).length;
  }
  return n;
}
/** Ngày hôm nay, kiểm tra ngày chứng từ không ở tương lai. */
export const notFuture = (day: string, field = 'day') => { if (day > today()) throw new AppError(400, 'Ngày không được ở tương lai', { [field]: 'Ngày không được ở tương lai' }); };
export const bookById = async (tx: Reader, id: number) => { const [x] = await tx.select().from(b).where(eq(b.id, id)); if (!x) throw new AppError(400, 'Sổ tài sản không còn', { bookId: 'Chọn lại sổ' }); return x; };
