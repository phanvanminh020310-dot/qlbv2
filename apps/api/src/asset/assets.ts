/** Danh sách và hồ sơ tài sản, việc đến hạn. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { AssetInput, AssetQuery, DueQuery, NewAssetInput, ValuesQuery, type AssetCells, type AssetDetail, type AssetEvent, type AssetItem, type AssetOptions, type AssetPage, type DueInput, type DueItem, type GridValues, type Me } from '@qlbs/contracts';
import { STATUSES, TRACKED, addDays, codeInTag, daysBetween, plusMonths, today } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { readable } from '../activity/names.ts';
import { changes } from '../activity/routes.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { gridOrder, gridValues, gridWhere } from '../lib/grid.ts';
import { can, canIn, within } from '../lib/reach.ts';
import { has } from '../lib/text.ts';
import { FULL_NAME, assetColumns } from './columns.ts';
import { bookById, checkPlace, checkUnit, mustIn, nextCodes, notFuture, seesMoney, syncCounts, treeOf, under, type AssetRow, type Reader } from './store.ts';
import { loadWear, wearAsset, wearDate } from './wear.ts';

const { assets: a, assetBooks: b, assetGroups: g, assetModels: m, places: pl, units, people: p, catalogItems: c, suppliers: s, assetDues: d, vouchers: v, voucherLines: vl, wearLines: wl, wearRuns: wr, stocktakes: st, stocktakeLines: sl } = t;
const left = sql<number>`(${a.cost} - ${a.worn})`.mapWith(Number), soonest = sql<string | null>`(select min(x.due_on)::text from asset_dues x where x.asset_id = assets.id)`;
export const GONE = ['RETIRED', 'LOST'] as const;
/** Bộ lọc của danh sách, cũng dùng cho xuất Excel. */
export async function assetWhere(db: Reader, me: Me, q: AssetQuery, skip = ''): Promise<SQL | undefined> {
  const byCols = q.filter ? gridWhere((await assetColumns(db, me)).cols, q.filter, skip) : undefined, text = codeInTag(q.q), groups = q.groupId ? under([q.groupId], await treeOf(db, g)) : null;
  const show = q.status ? undefined : q.show === 'GONE' ? inArray(a.status, [...GONE]) : inArray(a.status, TRACKED);
  return and(byCols, isNull(a.deletedAt), within(me.access['asset.view'], a.unitId, { col: a.holderId, id: me.id }), show, q.status ? eq(a.status, q.status) : undefined, q.condition ? eq(a.condition, q.condition) : undefined, q.bookId ? eq(a.bookId, q.bookId) : undefined, groups ? inArray(a.groupId, groups) : undefined,
    q.unitId === undefined ? undefined : q.unitId ? eq(a.unitId, q.unitId) : isNull(a.unitId), q.placeId ? eq(a.placeId, q.placeId) : undefined, q.modelId ? eq(a.modelId, q.modelId) : undefined,
    q.show === 'FLAW' ? or(eq(a.cost, 0), and(eq(a.status, 'USED'), isNull(a.unitId)), sql`(${a.usedOn} is null and ${a.status} = 'USED')`, sql`exists (select 1 from places x where x.id = ${a.placeId} and x.unit_id <> ${a.unitId})`) : undefined, text ? or(has(a.search, text), has(sql`fold_vi(assets.specs)` as never, text), has(sql`fold_vi(${FULL_NAME})` as never, text), sql`exists (select 1 from people x where x.id = ${a.holderId} and ${has(sql`x.search` as never, text)})`) : undefined);
}
/** Thứ tự sẵn có là theo khoa rồi vị trí; người dùng chọn cột nào thì theo cột đó trước. */
export async function assetOrder(db: Reader, me: Me, order?: string): Promise<SQL[]> { const normal = [sql`${units.sortOrder} nulls last`, asc(units.name), asc(pl.name), asc(g.sortOrder), asc(a.code)]; return order ? gridOrder((await assetColumns(db, me)).cols, order, normal) : normal; }

/** Kiểm tra các mục chọn; mục đang dùng từ trước được giữ dù danh mục đã ngừng. */
async function check(tx: Tx, x: AssetInput, unitId: number | null, old: AssetRow | null) {
  const bad = (field: string, text: string) => new AppError(400, text, { [field]: text }), [grp] = await tx.select().from(g).where(eq(g.id, x.groupId)); if (!grp || grp.bookId !== x.bookId || (!grp.active && old?.groupId !== grp.id)) throw bad('groupId', 'Chọn lại nhóm của sổ này');
  if (x.modelId) { const [y] = await tx.select().from(m).where(eq(m.id, x.modelId)); if (!y || y.bookId !== x.bookId || (!y.active && old?.modelId !== y.id)) throw bad('modelId', 'Mẫu máy này không còn dùng'); }
  if (x.fundId && x.fundId !== old?.fundId && !(await tx.select({ id: c.id }).from(c).where(and(eq(c.id, x.fundId), eq(c.kind, 'FUND'), eq(c.active, true)))).length) throw bad('fundId', 'Nguồn vốn này không còn dùng'); if (x.supplierId && x.supplierId !== old?.supplierId && !(await tx.select({ id: s.id }).from(s).where(and(eq(s.id, x.supplierId), eq(s.active, true)))).length) throw bad('supplierId', 'Nhà cung cấp này không còn dùng');
  if (x.holderId && x.holderId !== old?.holderId && !(await tx.select({ id: p.id }).from(p).where(and(eq(p.id, x.holderId), eq(p.active, true), isNull(p.deletedAt)))).length) throw bad('holderId', 'Người này không còn làm việc');
  await checkPlace(tx, x.placeId, unitId, old?.placeId); if (x.holderId && !unitId) throw bad('holderId', 'Tài sản trong kho không có người giữ'); if (x.gotOn) notFuture(x.gotOn, 'gotOn'); if (x.usedOn) notFuture(x.usedOn, 'usedOn');
  const book = await bookById(tx, x.bookId), keys = new Map(book.fields.map((f) => [f.key, f])), extra: Record<string, string> = {};
  for (const [k, val] of Object.entries(x.extra)) { if (!val) continue; const f = keys.get(k); if (!f) { if (old?.extra[k] === val) extra[k] = val; continue; } if (val !== old?.extra[k] && ((f.type === 'select' && !f.options.includes(val)) || (f.type === 'number' && !/^-?\d+([.,]\d+)?$/.test(val)) || (f.type === 'date' && !/^\d{4}-\d\d-\d\d$/.test(val)))) throw bad(`extra.${k}`, `${f.label}: giá trị chưa đúng`); extra[k] = val; }
  return { book, group: grp, extra };
}
const fields = (x: AssetInput) => ({ groupId: x.groupId, modelId: x.modelId, name: x.name, hostname: x.hostname, modelName: x.modelName, serial: x.serial, maker: x.maker, madeIn: x.madeIn, madeYear: x.madeYear, specs: x.specs, extra: x.extra, unitName: x.unitName, quantity: x.quantity, condition: x.condition, grade: x.grade, placeId: x.placeId, holderId: x.holderId, gotOn: x.gotOn, usedOn: x.usedOn, fundId: x.fundId, supplierId: x.supplierId, papers: x.papers, cost: x.cost, wearFrom: x.wearFrom, lifeMonths: x.lifeMonths, rate: x.rate, openWorn: x.openWorn, openYear: x.openWorn ? x.openYear : 0, note: x.note });
/** Hạn kế tiếp tính từ lần gần nhất nếu không tự nhập. */
const dueRows = (assetId: number, l: DueInput[]) => l.filter((x) => x.dueOn || x.lastOn || x.everyMonths).map((x) => ({ assetId, kind: x.kind, everyMonths: x.everyMonths, lastOn: x.lastOn, dueOn: x.dueOn ?? (x.lastOn && x.everyMonths ? plusMonths(x.lastOn, x.everyMonths) : null) }));
const sameSerial = async (tx: Tx, serials: string[], except = 0) => { const l = serials.filter(Boolean).map((x) => x.toLowerCase()); if (!l.length) return; const [x] = await tx.select({ code: a.code, serial: a.serial }).from(a).where(and(isNull(a.deletedAt), ne(a.id, except), inArray(sql`lower(${a.serial})`, l))).limit(1); if (x) throw new AppError(409, `Số máy ${x.serial} đã có ở tài sản ${x.code}`, { serial: `Đã có ở tài sản ${x.code}` }); };

/** Thêm một lần một hay nhiều chiếc giống nhau. */
export async function createAssets(tx: Tx, req: FastifyRequest, x: NewAssetInput, sync = true) {
  const { me } = sessionOf(req); if (!canIn(me, 'asset.edit', x.unitId)) throw new AppError(403, x.unitId ? 'Đơn vị này ngoài phạm vi của bạn' : 'Bạn chỉ thêm được tài sản cho đơn vị của mình', { unitId: 'Chọn lại đơn vị' });
  const serials = x.serials.map((y) => y.trim()).filter(Boolean), n = Math.max(x.copies, serials.length || 1); if (serials.length && serials.length !== n) throw new AppError(400, `Có ${serials.length} số máy cho ${n} chiếc. Nhập đủ hoặc để trống.`, { serials: 'Số lượng chưa khớp' }); if (new Set(serials.map((y) => y.toLowerCase())).size !== serials.length) throw new AppError(400, 'Có số máy bị trùng', { serials: 'Có số máy bị trùng' });
  await checkUnit(tx, x.unitId); const { book, group, extra } = await check(tx, x, x.unitId, null); await sameSerial(tx, serials.length ? serials : [x.serial]); if (!book.active) throw new AppError(400, 'Sổ này đã ngừng dùng');
  const day = today(), used = x.unitId ? x.usedOn ?? x.gotOn ?? day : x.usedOn, dues = x.dues.length ? x.dues : ([['CARE', group.careMonths], ['CALIBRATE', group.calibrateMonths]] as const).filter(([, k]) => k > 0).map(([kind, everyMonths]) => ({ kind, everyMonths, lastOn: null, dueOn: plusMonths(used ?? day, everyMonths) }));
  const codes = await nextCodes(tx, book.prefix, group.prefix, n), base = { ...fields(x), extra, bookId: x.bookId, unitId: x.unitId, status: x.unitId ? 'USED' as const : 'STORED' as const, usedOn: used, worn: x.openWorn, wornYear: x.openWorn ? x.openYear : 0, createdBy: me.id };
  const rows = await tx.insert(a).values(codes.map((code, i) => ({ ...base, code, serial: serials[i] ?? (n === 1 ? x.serial : '') }))).returning({ id: a.id, code: a.code }), due = rows.flatMap((r) => dueRows(r.id, dues)); if (due.length) await tx.insert(d).values(due);
  await record(tx, req, ...rows.map((r) => ({ area: 'asset' as const, action: 'CREATE', entity: 'asset', entityId: r.id, unitId: x.unitId, summary: `Thêm tài sản ${r.code} ${x.name}` }))); if (sync) await syncCounts(tx, { assetIds: rows.map((r) => r.id) }); return rows;
}
/** Sửa hồ sơ. Khoa và trạng thái không đổi ở đây mà qua chứng từ. */
export async function updateAsset(tx: Tx, req: FastifyRequest, id: number, x: AssetInput, sync = true): Promise<{ code: string; changed: boolean }> {
  const { me } = sessionOf(req);
  const [old] = await tx.select().from(a).where(and(eq(a.id, id), isNull(a.deletedAt))).for('update'); if (!old) throw new AppError(404, 'Không tìm thấy tài sản này'); mustIn(me, 'asset.edit', old); assertFresh(old, x.updatedAt); if (x.bookId !== old.bookId) throw new AppError(400, 'Tài sản đã vào sổ thì không đổi sổ được', { bookId: 'Không đổi được' });
  const { extra } = await check(tx, x, old.unitId, old); if (x.serial.toLowerCase() !== old.serial.toLowerCase()) await sameSerial(tx, [x.serial], id);
  const next = { ...fields(x), extra }, [run] = await tx.select({ year: wr.year }).from(wl).innerJoin(wr, and(eq(wr.id, wl.runId), eq(wr.state, 'DONE'))).where(eq(wl.assetId, id)).orderBy(desc(wr.year)).limit(1);
  if (run && (next.cost !== old.cost || next.openWorn !== old.openWorn || next.openYear !== old.openYear)) throw new AppError(409, `Đã chốt hao mòn năm ${run.year}. Muốn đổi nguyên giá thì lập chứng từ Đánh giá lại hoặc Nâng cấp.`, { cost: 'Đã chốt hao mòn' });
  const was = (await tx.select().from(d).where(eq(d.assetId, id))).map((y) => ({ kind: y.kind, everyMonths: y.everyMonths, lastOn: y.lastOn, dueOn: y.dueOn })), due = dueRows(id, x.dues), flat = (l: object[]) => JSON.stringify(l.map((y) => Object.entries(y).filter(([k]) => k !== 'assetId').map((z) => z.join('=')).join()).sort());
  const ch = diff({ ...Object.fromEntries(Object.keys(next).map((k) => [k, old[k as keyof AssetRow]])), dues: flat(was) }, { ...next, dues: flat(due) }); if (!ch.changed) return { code: old.code, changed: false };
  await tx.update(a).set({ ...next, ...(run ? {} : { worn: next.openWorn, wornYear: next.openYear }), updatedAt: new Date() }).where(eq(a.id, id)); if (flat(was) !== flat(due)) { await tx.delete(d).where(eq(d.assetId, id)); if (due.length) await tx.insert(d).values(due); }
  if (ch.after.dues) { delete ch.after.dues; delete ch.before.dues; } await record(tx, req, { area: 'asset', action: 'UPDATE', entity: 'asset', entityId: id, unitId: old.unitId, summary: `Sửa hồ sơ ${old.code}`, before: ch.before, after: ch.after }); if (sync) await syncCounts(tx, { assetIds: [id] }); return { code: old.code, changed: true };
}

/** Đủ thông tin hiện ra của tài sản, dùng cho danh sách và Excel. */
export const assetRows = (db: Reader, specs: SQL<string>) => db.select({ x: a, name: FULL_NAME, specs, book: b.name, group: g.name, model: m.name, unit: units.name, place: pl.name, holder: p.fullName, fund: c.name, supplier: s.name, left, dueOn: soonest }).from(a).innerJoin(b, eq(b.id, a.bookId)).innerJoin(g, eq(g.id, a.groupId)).leftJoin(m, eq(m.id, a.modelId)).leftJoin(units, eq(units.id, a.unitId)).leftJoin(pl, eq(pl.id, a.placeId)).leftJoin(p, eq(p.id, a.holderId)).leftJoin(c, eq(c.id, a.fundId)).leftJoin(s, eq(s.id, a.supplierId));
type Row = Awaited<ReturnType<typeof assetRows>>[number];
export const toItem = (r: Row, money: boolean): AssetItem => ({ id: r.x.id, code: r.x.code, name: r.name, hostname: r.x.hostname, serial: r.x.serial, model: r.model ?? r.x.modelName, group: r.group, bookId: r.x.bookId, unitId: r.x.unitId, unit: r.unit ?? (r.x.status === 'STORED' ? 'Trong kho' : 'Chưa giao'), place: r.place ?? '', holder: r.holder ?? '', status: r.x.status, condition: r.x.condition, usedOn: r.x.usedOn, cost: money ? r.x.cost : null, left: money ? r.left : null, worn: money ? r.x.worn : null, dueOn: r.dueOn,
  specs: r.specs, book: r.book, unitName: r.x.unitName, quantity: r.x.quantity, grade: r.x.grade, rate: r.x.rate, lifeMonths: r.x.lifeMonths, wornYear: r.x.wornYear || null, maker: r.x.maker, madeIn: r.x.madeIn, madeYear: r.x.madeYear, gotOn: r.x.gotOn, fund: r.fund ?? '', supplier: r.supplier ?? '', papers: r.x.papers, countedAt: r.x.countedAt?.toISOString() ?? null, note: r.x.note, createdAt: r.x.createdAt.toISOString(), updatedAt: r.x.updatedAt.toISOString(), extra: Object.fromEntries(Object.entries(r.x.extra).map(([k, v]) => [k, String(v ?? '')])) });

/** Hồ sơ gắn kèm các dòng của bảng khác. Bỏ ô trống cho gọn; người không được xem tiền thì không có các ô tiền. */
export async function assetCells(db: Reader, me: Me, ids: (number | null)[], specs?: SQL<string>): Promise<Map<number, AssetCells>> {
  const l = [...new Set(ids.filter((x): x is number => !!x))], out = new Map<number, AssetCells>(); if (!l.length) return out; const money = seesMoney(me), sp = specs ?? (await assetColumns(db, me)).specs, some = (x: object) => Object.entries(x).filter(([, y]) => y !== null && y !== '');
  for (const r of await assetRows(db, sp).where(sql`${a.id} = any(${sql.param(l)}::int[])`)) { const { id, bookId: _b, unitId: _u, extra, ...x } = toItem(r, money); out.set(id, { ...Object.fromEntries(some(x)), extra: Object.fromEntries(some(extra)) }); } return out;
}

export function registerAssets(app: FastifyInstance, db: Db) {
  const view = { preHandler: need('asset.view') }, edit = { preHandler: need('asset.edit') };
  app.get('/api/assets', view, async (req): Promise<AssetPage> => {
    const q = parse(AssetQuery, req.query), { me } = sessionOf(req), money = seesMoney(me), [where, order, { specs }] = await Promise.all([assetWhere(db, me, q), assetOrder(db, me, q.order), assetColumns(db, me)]), sum = (x: SQL) => sql<number>`coalesce(sum(${x}), 0)`.mapWith(Number);
    const [[n], page] = await Promise.all([db.select({ n: count(), cost: sum(sql`${a.cost}`), worn: sum(sql`${a.worn}`), quantity: sum(sql`${a.quantity}`) }).from(a).where(where), db.select({ id: a.id }).from(a).innerJoin(g, eq(g.id, a.groupId)).leftJoin(units, eq(units.id, a.unitId)).leftJoin(pl, eq(pl.id, a.placeId)).where(where).orderBy(...order).limit(q.pageSize).offset((q.page - 1) * q.pageSize)]);
    // Xếp thứ tự trên cột hẹp trước, rồi mới lấy đủ thông tin của đúng một trang.
    const at = new Map(page.map((r, i) => [r.id, i])), rows = page.length ? (await assetRows(db, specs).where(inArray(a.id, page.map((r) => r.id)))).sort((r, s) => at.get(r.x.id)! - at.get(s.x.id)!) : [];
    return { items: rows.map((r) => toItem(r, money)), total: n!.n, quantity: n!.quantity, cost: money ? n!.cost : null, worn: money ? n!.worn : null, left: money ? n!.cost - n!.worn : null, page: q.page, pageSize: q.pageSize };
  });
  /** Các giá trị đang có của một cột, để bày ra trong bộ lọc. */
  app.get('/api/assets/values', view, async (req): Promise<GridValues> => {
    const v = parse(ValuesQuery, req.query), q = parse(AssetQuery, req.query), { me } = sessionOf(req);
    return gridValues((await assetColumns(db, me)).cols, v.col, v.find, (sel) => db.select(sel).from(a), await assetWhere(db, me, q, v.col));
  });
  /** Danh mục để chọn; tải một lần dùng cho mọi biểu mẫu tài sản. */
  app.get('/api/assets/options', async (req): Promise<AssetOptions> => {
    const { me } = sessionOf(req); if (!can(me, 'asset.view') && !can(me, 'asset.count') && !(await db.select({ id: st.id }).from(st).where(and(eq(st.state, 'COUNTING'), sql`(${me.id} = any(${st.memberIds}) or ${st.committee} @> ${JSON.stringify([{ personId: me.id }])}::jsonb)`)).limit(1)).length) throw new AppError(403, 'Bạn chưa có quyền xem tài sản');
    const [books, groups, models, places, funds, suppliers] = await Promise.all([db.select().from(b).where(eq(b.active, true)).orderBy(asc(b.sortOrder), asc(b.name)), db.select().from(g).where(eq(g.active, true)).orderBy(asc(g.sortOrder), asc(g.name)), db.select().from(m).where(eq(m.active, true)).orderBy(asc(m.sortOrder), asc(m.code)),
      db.select({ id: pl.id, unitId: pl.unitId, name: pl.name }).from(pl).where(eq(pl.active, true)).orderBy(asc(pl.sortOrder), asc(pl.name)), db.select({ id: c.id, name: c.name }).from(c).where(and(eq(c.kind, 'FUND'), eq(c.active, true))).orderBy(asc(c.sortOrder), asc(c.name)), db.select({ id: s.id, name: s.name }).from(s).where(eq(s.active, true)).orderBy(asc(s.name))]);
    const tree: AssetOptions['groups'] = [], ids = new Set(groups.map((x) => x.id)), walk = (parent: number | null, depth: number) => { for (const x of groups) if ((x.parentId && ids.has(x.parentId) ? x.parentId : null) === parent && depth < 12) { tree.push({ id: x.id, bookId: x.bookId, parentId: x.parentId, name: x.name, depth, nature: x.nature, lifeMonths: x.lifeMonths, rate: x.rate, careMonths: x.careMonths, calibrateMonths: x.calibrateMonths }); walk(x.id, depth + 1); } }; walk(null, 0);
    return { books: books.map((x) => ({ id: x.id, name: x.name, shortName: x.shortName, fields: x.fields, vouchers: x.vouchers })), groups: tree, models: models.map((x) => ({ id: x.id, bookId: x.bookId, groupId: x.groupId, code: x.code, name: x.name, unitName: x.unitName, price: x.price })), places, funds, suppliers };
  });
  /** Quét tem hoặc gõ mã, số máy: trả về đúng một tài sản. */
  app.get('/api/assets/find', view, async (req) => {
    const code = codeInTag(String((req.query as { code?: unknown }).code ?? '')), { me } = sessionOf(req); if (!code) throw new AppError(400, 'Chưa có mã');
    const same = (x: typeof a.code | typeof a.serial | typeof a.hostname) => sql`lower(${x}) = lower(${code})`;
    const l = await db.select({ id: a.id, code: a.code, unitId: a.unitId, holderId: a.holderId }).from(a).where(and(isNull(a.deletedAt), or(same(a.code), same(a.serial), same(a.hostname)))).orderBy(sql`case when lower(${a.code}) = lower(${code}) then 0 when lower(${a.serial}) = lower(${code}) then 1 else 2 end`, asc(a.code)).limit(1);
    if (!l[0]) throw new AppError(404, `Không có tài sản nào mang mã ${code}`); mustIn(me, 'asset.view', l[0]); return { id: l[0].id, code: l[0].code };
  });
  app.get('/api/assets/dues', view, async (req): Promise<DueItem[]> => {
    const q = parse(DueQuery, req.query), { me } = sessionOf(req), now = today();
    const l = await db.select({ x: a, name: FULL_NAME, d, unit: units.name, place: pl.name }).from(d).innerJoin(a, eq(a.id, d.assetId)).leftJoin(units, eq(units.id, a.unitId)).leftJoin(pl, eq(pl.id, a.placeId))
      .where(and(isNotNull(d.dueOn), lte(d.dueOn, addDays(now, q.days)), q.kind ? eq(d.kind, q.kind) : undefined, q.unitId ? eq(a.unitId, q.unitId) : undefined, isNull(a.deletedAt), inArray(a.status, TRACKED), within(me.access['asset.view'], a.unitId, { col: a.holderId, id: me.id }))).orderBy(asc(d.dueOn), asc(a.code)).limit(1000);
    const has = await assetCells(db, me, l.map((r) => r.x.id)); return l.map((r) => ({ asset: has.get(r.x.id) ?? null, assetId: r.x.id, code: r.x.code, name: r.name, bookId: r.x.bookId, unitId: r.x.unitId, unit: r.unit ?? '', place: r.place ?? '', kind: r.d.kind, dueOn: r.d.dueOn!, lastOn: r.d.lastOn, everyMonths: r.d.everyMonths, daysLeft: r.d.dueOn! >= now ? daysBetween(now, r.d.dueOn!).length - 1 : 1 - daysBetween(r.d.dueOn!, now).length }));
  });

  app.get('/api/assets/:id', view, async (req): Promise<AssetDetail> => {
    const id = idOf(req), { me } = sessionOf(req), [r] = await assetRows(db, sql<string>`assets.specs`).where(and(eq(a.id, id), isNull(a.deletedAt))); if (!r) throw new AppError(404, 'Không tìm thấy tài sản này'); const x = r.x; mustIn(me, 'asset.view', x); const money = seesMoney(me);
    const [[book], [fund], [supplier], dues, vs, wear, kin, takes, w] = await Promise.all([db.select().from(b).where(eq(b.id, x.bookId)), db.select({ n: c.name }).from(c).where(eq(c.id, x.fundId ?? 0)), db.select({ n: s.name }).from(s).where(eq(s.id, x.supplierId ?? 0)), db.select().from(d).where(eq(d.assetId, id)),
      db.select({ v, l: vl }).from(vl).innerJoin(v, eq(v.id, vl.voucherId)).where(eq(vl.assetId, id)).orderBy(desc(v.day), desc(v.id)).limit(60), db.select({ year: wr.year, amount: wl.amount, catchUp: wl.catchUp, after: wl.after }).from(wl).innerJoin(wr, and(eq(wr.id, wl.runId), eq(wr.state, 'DONE'))).where(eq(wl.assetId, id)).orderBy(desc(wr.year)),
      x.hostname ? db.select({ id: a.id, code: a.code, name: FULL_NAME }).from(a).where(and(isNull(a.deletedAt), ne(a.id, id), sql`lower(${a.hostname}) = lower(${x.hostname})`, x.unitId ? eq(a.unitId, x.unitId) : isNull(a.unitId))).orderBy(asc(a.code)).limit(12) : [],
      db.select({ name: st.name }).from(sl).innerJoin(st, and(eq(st.id, sl.stocktakeId), eq(st.state, 'COUNTING'))).where(and(eq(sl.assetId, id), sql`${sl.sync} not in ('OUT', 'DELETED')`)).limit(1), money ? loadWear(db) : null]);
    const start = wearDate(x), thisYear = Number(today().slice(0, 4)), tracked = TRACKED.includes(x.status), use = w && start && x.cost > 0 && tracked && w.nature.get(x.groupId) !== 'TOOL' ? wearAsset(x, start, w) : null, rule = use ? w!.book.terms(use, thisYear) : null, small = use ? w!.book.belowThreshold(use, thisYear) : false, mine = canIn(me, 'asset.edit', x.unitId);
    return {
      id, code: x.code, bookId: x.bookId, groupId: x.groupId, modelId: x.modelId, name: x.name, hostname: x.hostname, modelName: x.modelName, serial: x.serial, maker: x.maker, madeIn: x.madeIn, madeYear: x.madeYear, specs: x.specs, extra: x.extra, unitName: x.unitName, quantity: x.quantity, condition: x.condition, grade: x.grade, gotOn: x.gotOn, usedOn: x.usedOn, fundId: x.fundId, supplierId: x.supplierId, papers: x.papers,
      cost: money ? x.cost : 0, wearFrom: x.wearFrom, lifeMonths: x.lifeMonths, rate: x.rate, openWorn: money ? x.openWorn : 0, openYear: x.openYear, note: x.note, dues: dues.map((y) => ({ kind: y.kind, everyMonths: y.everyMonths, lastOn: y.lastOn, dueOn: y.dueOn })), status: x.status, unitId: x.unitId, placeId: x.placeId, holderId: x.holderId, unit: r.unit ?? '', place: r.place ?? '', holder: r.holder ?? '',
      book: r.book, group: r.group, model: r.model ?? '', fund: fund?.n ?? '', supplier: supplier?.n ?? '', fields: book!.fields, worn: money ? x.worn : 0, wornYear: x.wornYear, left: money ? x.cost - x.worn : 0, money, countedAt: x.countedAt?.toISOString() ?? null, createdAt: x.createdAt.toISOString(), updatedAt: x.updatedAt.toISOString(), siblings: kin,
      vouchers: vs.map((y) => ({ id: y.v.id, code: y.v.code, kind: y.v.kind, state: y.v.state, day: y.v.day, amount: money ? y.l.amount : 0, note: y.l.note })), wear: money ? wear.map((y) => ({ year: y.year, amount: y.amount + y.catchUp, after: y.after })) : [], next: use ? w!.book.wear(use, thisYear + 60).map((y) => ({ year: y.year, amount: y.amount, left: y.left })) : [],
      wearRule: rule ? small ? `Dưới ${rule.policy!.threshold.toLocaleString('vi-VN')} đồng, không tính hao mòn` : rule.ruleName : '', counting: takes[0]?.name ?? '', can: { edit: mine, voucher: mine && x.status !== 'RETIRED', remove: mine, lockCost: wear.length > 0 },
    };
  });

  app.get('/api/assets/:id/history', view, async (req): Promise<AssetEvent[]> => {
    const id = idOf(req), { me } = sessionOf(req), [x] = await db.select({ code: a.code, unitId: a.unitId, holderId: a.holderId }).from(a).where(eq(a.id, id)); if (!x) throw new AppError(404, 'Không tìm thấy tài sản này'); mustIn(me, 'asset.view', x);
    const rows = await readable(db, await db.select().from(t.activities).where(and(eq(t.activities.entity, 'asset'), eq(t.activities.entityId, String(id)))).orderBy(desc(t.activities.at), desc(t.activities.id)).limit(100)), hide = seesMoney(me) ? [] : ['cost', 'worn', 'openWorn', 'amount'];
    return rows.map((r) => ({ id: r.id, at: r.at.toISOString(), who: r.actorName, summary: r.summary, changes: r.action === 'CREATE' ? [] : changes(r.before, r.after).filter((y) => !hide.includes(y.field)) }));
  });

  app.post('/api/assets', edit, async (req, reply) => {
    const x = parse(NewAssetInput, req.body), made = await db.transaction((tx) => createAssets(tx, req, x));
    return reply.status(201).send({ message: made.length === 1 ? `Đã thêm ${made[0]!.code}` : `Đã thêm ${made.length} tài sản, từ ${made[0]!.code} đến ${made.at(-1)!.code}`, id: made[0]!.id, ids: made.map((r) => r.id) });
  });
  app.put('/api/assets/:id', edit, async (req) => {
    const id = idOf(req), x = parse(AssetInput, req.body), { code } = await db.transaction((tx) => updateAsset(tx, req, id, x));
    return { message: `Đã lưu ${code}` };
  });
  app.delete('/api/assets/:id', edit, async (req) => {
    const id = idOf(req), { me } = sessionOf(req), anyway = (req.query as { anyway?: string }).anyway === '1';
    const code = await db.transaction(async (tx) => {
      const [x] = await tx.select().from(a).where(and(eq(a.id, id), isNull(a.deletedAt))).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy tài sản này'); mustIn(me, 'asset.edit', x);
      const vs = await tx.select({ code: v.code, state: v.state, kind: v.kind }).from(vl).innerJoin(v, eq(v.id, vl.voucherId)).where(and(eq(vl.assetId, id), ne(v.state, 'CANCELLED'))), done = vs.filter((y) => y.state === 'DONE' && y.kind !== 'RECEIVE'), open = vs.filter((y) => y.state !== 'DONE');
      if (done.length) throw new AppError(409, `${x.code} đã có chứng từ ${done.map((y) => y.code).join(', ')}. Nếu nhập nhầm, hãy huỷ chứng từ trước. Nếu không còn dùng, hãy lập chứng từ Thanh lý hoặc Báo mất.`); if (open.length) throw new AppError(409, `${x.code} đang nằm trong chứng từ ${open[0]!.code}. Hãy bỏ khỏi chứng từ trước.`);
      const [run] = await tx.select({ year: wr.year }).from(wl).innerJoin(wr, and(eq(wr.id, wl.runId), eq(wr.state, 'DONE'))).where(eq(wl.assetId, id)).limit(1); if (run) throw new AppError(409, `${x.code} đã chốt hao mòn năm ${run.year}. Hãy lập chứng từ Thanh lý hoặc Báo mất.`);
      const [take] = await tx.select({ code: st.code }).from(sl).innerJoin(st, and(eq(st.id, sl.stocktakeId), eq(st.state, 'COUNTING'))).where(and(eq(sl.assetId, id), sql`${sl.sync} not in ('OUT', 'DELETED')`)).limit(1); if (take && !anyway) throw new AppError(409, `${x.code} đang nằm trong đợt kiểm kê ${take.code}. Xoá hồ sơ thì tài sản ra khỏi danh sách cần kiểm.`, { anyway: 'Vẫn xoá' });
      await tx.update(a).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(a.id, id)); await record(tx, req, { area: 'asset', action: 'DELETE', entity: 'asset', entityId: id, unitId: x.unitId, summary: `Xoá tài sản ${x.code} ${x.name}`, before: { code: x.code, name: x.name, serial: x.serial, status: STATUSES[x.status], cost: x.cost } }); await syncCounts(tx, { assetIds: [id] }); return x.code;
    });
    return { message: `Đã xoá ${code}` };
  });
}
