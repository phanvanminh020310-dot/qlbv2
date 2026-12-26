/** Kiểm kê: lập đợt, chốt sổ, quét mã, đối chiếu, xử lý chênh lệch, duyệt. */
import type { FastifyInstance } from 'fastify';
import { alias } from 'drizzle-orm/pg-core';
import { and, asc, count, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { CountScope, FinishInput, LineQuery, LinesInput, ReasonInput, ScanInput, SettleInput, StocktakeInput, ValuesQuery, type CountLine, type GridValues, type LinePage, type Me, type ScanResult, type StocktakeDetail, type StocktakeItem, type Tally, type VoucherInput } from '@qlbs/contracts';
import { LINE_COLUMNS, codeInTag, countResult, today, VOUCHERS, type Condition } from '@qlbs/rules';
import { record, type Entry } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { at, gridCols, gridOrder, gridValues, gridWhere, nameIn } from '../lib/grid.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import { can, canIn } from '../lib/reach.ts';
import { has } from '../lib/text.ts';
import type { Settings } from '../settings/service.ts';
import { bookOf, counted, nextNo, scopeWhere, seesMoney, syncCounts, type LineRow, type Reader } from './store.ts';
import { insertVoucher } from './vouchers.ts';

const { assets: a, assetBooks: b, assetGroups: g, places: pl, units, people: p, stocktakes: st, stocktakeLines: sl, stocktakeScans: ss, vouchers: v } = t;
type Take = typeof st.$inferSelect;
const n = (w: SQL) => sql<number>`count(*) filter (where ${w})`.mapWith(Number);
const tally = { expected: n(sql`${sl.expected}`), checked: n(sql`${sl.expected} and ${sl.state} <> 'WAIT'`), seen: n(sql`${sl.state} = 'SEEN'`), match: n(sql`${sl.result} = 'MATCH'`), moved: n(sql`${sl.result} = 'MOVED'`), worn: n(sql`${sl.result} = 'WORN'`), missing: n(sql`${sl.result} = 'MISSING'`), extra: n(sql`${sl.result} = 'EXTRA'`), unknown: n(sql`${sl.result} = 'UNKNOWN'`) };
const ZERO: Tally = { expected: 0, checked: 0, seen: 0, match: 0, moved: 0, worn: 0, missing: 0, extra: 0, unknown: 0 };
const link = (id: number) => `/tai-san/kiem-ke/${id}`;
/** Dòng thuộc khoa nào: theo sổ, hoặc nơi quét thấy nếu là tài sản thừa. */
const has1 = at('stocktake_lines'), asset = (col: string) => sql.raw(`(select x.${col} from assets x where x.id = stocktake_lines.asset_id)`);
const LINE_COLS = gridCols(LINE_COLUMNS, { code: sql`coalesce(${asset('code')}, stocktake_lines.code)`, name: sql`coalesce(${asset('name')}, 'Chưa có hồ sơ')`, specs: asset('specs'), serial: asset('serial'), hostname: asset('hostname'), bookUnit: sql`coalesce(${nameIn('units', 'stocktake_lines.book_unit_id')}, case when stocktake_lines.expected then 'Trong kho' end)`, bookPlace: nameIn('places', 'stocktake_lines.book_place_id'), bookCondition: has1('book_condition'),
  unit: sql`case when stocktake_lines.state = 'SEEN' then coalesce(${nameIn('units', 'stocktake_lines.unit_id')}, 'Trong kho') end`, place: nameIn('places', 'stocktake_lines.place_id'), condition: has1('condition'), result: has1('result'), by: nameIn('people', 'stocktake_lines."by"', 'full_name'), at: has1('at'), note: has1('note'), settle: has1('settle'), voucher: nameIn('vouchers', 'stocktake_lines.voucher_id', 'code') });
/** Người đi quét không thấy số theo sổ thì cũng không lọc được theo sổ. */
const OPEN_COLS = Object.fromEntries(Object.entries(LINE_COLS).filter(([k]) => !LINE_COLUMNS.find((c) => c.key === k)!.book));
export const lineUnit = sql<number | null>`case when ${sl.expected} then ${sl.bookUnitId} else ${sl.unitId} end`;

export async function scopeText(db: Reader, s: CountScope): Promise<string> {
  const names = async (x: typeof units | typeof b | typeof g | typeof pl, ids: number[]) => ids.length ? (await db.select({ n: x.name }).from(x).where(inArray(x.id, ids)).orderBy(asc(x.name))).map((y) => y.n) : [], short = (l: string[]) => l.length > 4 ? `${l.slice(0, 3).join(', ')} và ${l.length - 3} mục khác` : l.join(', ');
  const [bn, un, gn, pn] = await Promise.all([names(b, s.bookIds), names(units, s.unitIds), names(g, s.groupIds), names(pl, s.placeIds)]); return [short(bn), un.length ? short(un) : 'Toàn viện', short(gn), short(pn), s.store ? un.length ? 'Gồm cả kho' : '' : 'Không gồm kho'].filter(Boolean).join(' · ');
}

export function registerStocktakes(app: FastifyInstance, db: Db, conf: Settings) {
  // Người trong tổ kiểm kê có thể không có quyền tài sản nào; từng đợt tự kiểm tra ai được vào.
  const see = {}, edit = { preHandler: need('asset.edit') }, approve = { preHandler: need('asset.approve') };
  const bu = alias(units, 'bu'), au = alias(units, 'au'), bp = alias(pl, 'bp'), ap = alias(pl, 'ap'), who = alias(p, 'who');
  /** Điều hành đợt kiểm kê cần quyền ghi sổ toàn viện, hoặc phủ hết các khoa trong phạm vi. */
  const runs = (me: Me, s: CountScope) => can(me, 'asset.edit') && (canIn(me, 'asset.edit', null) || (s.unitIds.length > 0 && !s.store && s.unitIds.every((u) => canIn(me, 'asset.edit', u))));
  const member = (me: Me, x: Take) => x.memberIds.includes(me.id) || x.committee.some((m) => m.personId === me.id), counts = (me: Me, x: Take) => runs(me, x.scope) || member(me, x) || can(me, 'asset.count');
  /** Người không thuộc tổ kiểm kê và không điều hành thì chỉ quét trong khoa mình được giao. */
  const reach = (me: Me, x: Take): number[] | 'ALL' => runs(me, x.scope) || member(me, x) || me.access['asset.count'] === 'ALL' || me.access['asset.approve'] === 'ALL' ? 'ALL' : [...new Set([...(me.access['asset.count'] as number[] | undefined ?? []), ...(Array.isArray(me.access['asset.view']) ? me.access['asset.view'] : [])])];
  const mine = (me: Me, x: Take): SQL | undefined => { const r = reach(me, x); return r === 'ALL' ? undefined : r.length ? or(inArray(sl.bookUnitId, r), inArray(sl.unitId, r)) : sql`false`; };
  const visible = (me: Me, x: Take) => can(me, 'asset.view') || member(me, x) || can(me, 'asset.count');
  const load = async (r: Reader, id: number, me: Me) => { const [x] = await r.select().from(st).where(eq(st.id, id)); if (!x || !visible(me, x)) throw new AppError(404, 'Không tìm thấy đợt kiểm kê này'); return x; };
  const lock = async (tx: Tx, id: number, me: Me, states: Take['state'][], what: string, ruler = true) => {
    const [x] = await tx.select().from(st).where(eq(st.id, id)).for('update'); if (!x || !visible(me, x)) throw new AppError(404, 'Không tìm thấy đợt kiểm kê này'); if (ruler && !runs(me, x.scope)) throw new AppError(403, 'Bạn không điều hành đợt kiểm kê này'); if (!states.includes(x.state)) throw new AppError(409, `Đợt ${x.code} không còn ở bước này nên không ${what} được. Hãy tải lại.`); return x;
  };
  const item = (x: Take, y: Tally | undefined, text: string): StocktakeItem => ({ ...ZERO, ...y, id: x.id, code: x.code, name: x.name, state: x.state, scopeText: text, plannedOn: x.plannedOn, startedAt: x.startedAt?.toISOString() ?? null, completedAt: x.completedAt?.toISOString() ?? null });
  const seesBook = (me: Me, x: Take) => !x.blind || runs(me, x.scope) || can(me, 'asset.approve'), log = (x: Take, action: string, summary: string): Entry => ({ area: 'asset', action, entity: 'stocktake', entityId: x.id, summary });

  app.get('/api/stocktakes', see, async (req): Promise<StocktakeItem[]> => {
    const { me } = sessionOf(req), l = (await db.select().from(st).orderBy(desc(st.id)).limit(200)).filter((x) => visible(me, x)), by = new Map(l.length ? (await db.select({ id: sl.stocktakeId, ...tally }).from(sl).where(and(inArray(sl.stocktakeId, l.map((x) => x.id)), counted)).groupBy(sl.stocktakeId)).map(({ id, ...y }) => [id, y]) : []);
    return Promise.all(l.map(async (x) => item(x, seesBook(me, x) ? by.get(x.id) : { ...ZERO, seen: by.get(x.id)?.seen ?? 0 }, await scopeText(db, x.scope))));
  });
  /** Đếm trước số tài sản trong phạm vi. */
  app.post('/api/stocktakes/preview', edit, async (req) => { const s = parse(CountScope, req.body), [x] = await db.select({ n: count() }).from(a).where(await scopeWhere(db, s)); return { count: x!.n, text: await scopeText(db, s) }; });
  app.get('/api/stocktakes/:id', see, async (req): Promise<StocktakeDetail> => {
    const id = idOf(req), { me } = sessionOf(req), self = await conf.get<boolean>('asset.selfApprove'); let x = await load(db, id, me); if (x.state === 'COUNTING') { await db.transaction((tx) => syncCounts(tx, { stocktakeId: id })); x = await load(db, id, me); }
    const open = seesBook(me, x), run = runs(me, x.scope), judge = canIn(me, 'asset.approve', null), own = x.createdBy === me.id && !me.isSuperAdmin && !self;
    const [[sum], byUnit, people, [ch], [un], members, names, text] = await Promise.all([db.select(tally).from(sl).where(and(eq(sl.stocktakeId, id), counted)), db.select({ unitId: lineUnit, name: bu.name, ...tally }).from(sl).leftJoin(bu, sql`${bu.id} = ${lineUnit}`).where(and(eq(sl.stocktakeId, id), counted, mine(me, x))).groupBy(sql`1`, bu.name, bu.sortOrder).orderBy(sql`${bu.sortOrder} nulls first`, asc(bu.name)),
      db.select({ name: p.fullName, count: count(), last: sql<string>`max(${sl.at})`.mapWith(sl.at) }).from(sl).innerJoin(p, eq(p.id, sl.by)).where(and(eq(sl.stocktakeId, id), eq(sl.state, 'SEEN'), counted)).groupBy(p.fullName).orderBy(desc(count())), db.select({ added: n(sql`${sl.sync} = 'ADDED'`), deleted: n(sql`${sl.sync} = 'DELETED'`), out: n(sql`${sl.sync} = 'OUT'`) }).from(sl).where(eq(sl.stocktakeId, id)),
      db.select({ n: n(sql`${sl.settle} = '' and ${sl.result} not in ('', 'MATCH')`) }).from(sl).where(and(eq(sl.stocktakeId, id), counted)), x.memberIds.length ? db.select({ id: p.id, name: p.fullName }).from(p).where(inArray(p.id, x.memberIds)).orderBy(asc(p.fullName)) : [], db.select({ id: p.id, name: p.fullName }).from(p).where(inArray(p.id, [x.createdBy ?? 0, x.approvedBy ?? 0])), scopeText(db, x.scope)]);
    const name = (i: number | null) => names.find((y) => y.id === i)?.name ?? '';
    return { ...item(x, open ? sum : { ...ZERO, seen: sum?.seen ?? 0 }, text), scope: x.scope, blind: x.blind, committee: x.committee.map((m) => ({ rank: '', position: '', role: '', signTitle: '', slot: '', ...m })), memberIds: x.memberIds, members, decisionNo: x.decisionNo, conclusion: x.conclusion, note: x.note, finishedAt: x.finishedAt?.toISOString() ?? null, createdBy: name(x.createdBy), approvedBy: name(x.approvedBy), updatedAt: x.updatedAt.toISOString(),
      units: byUnit.map((u) => ({ ...(open ? u : { ...u, ...ZERO, seen: u.seen }), name: u.name ?? 'Trong kho' })), people: people.map((y) => ({ ...y, last: (y.last as unknown as Date).toISOString() })), changed: ch!, unsettled: un!.n,
      can: { edit: run && ['DRAFT', 'COUNTING', 'REVIEW'].includes(x.state), start: run && x.state === 'DRAFT', count: x.state === 'COUNTING' && counts(me, x), finish: run && x.state === 'COUNTING', reopen: run && x.state === 'REVIEW', settle: run && (x.state === 'REVIEW' || x.state === 'DONE'), complete: judge && x.state === 'REVIEW' && !own, cancel: run && ['COUNTING', 'REVIEW'].includes(x.state), remove: run && x.state === 'DRAFT', seeBook: open, print: open && x.state !== 'DRAFT' && seesMoney(me) }, blocked: judge && x.state === 'REVIEW' && own ? 'Bạn là người lập nên cần người khác duyệt kết quả' : '' };
  });

  async function clean(tx: Tx, me: Me, x: StocktakeInput) {
    if (!runs(me, x.scope)) throw new AppError(403, 'Bạn chỉ lập được đợt kiểm kê cho khoa trong phạm vi của mình, không gồm kho', { scope: 'Ngoài phạm vi' }); const ids = [...new Set([...x.memberIds, ...x.committee.map((m) => m.personId).filter((y): y is number => !!y)])];
    if (ids.length && (await tx.select({ id: p.id }).from(p).where(and(inArray(p.id, ids), isNull(p.deletedAt)))).length !== ids.length) throw new AppError(400, 'Có người trong danh sách không còn hồ sơ', { memberIds: 'Chọn lại' });
    return { name: x.name, scope: x.scope, plannedOn: x.plannedOn, blind: x.blind, committee: x.committee, memberIds: [...new Set(x.memberIds)], decisionNo: x.decisionNo, conclusion: x.conclusion, note: x.note };
  }
  app.post('/api/stocktakes', edit, async (req, reply) => {
    const x = parse(StocktakeInput, req.body), { me } = sessionOf(req); const one = await db.transaction(async (tx) => { const vals = await clean(tx, me, x), code = await nextNo(tx, st, `KK-${(x.plannedOn ?? today()).slice(0, 4)}-`), [y] = await tx.insert(st).values({ ...vals, code, createdBy: me.id }).returning(); await record(tx, req, log(y!, 'CREATE', `Lập đợt kiểm kê ${code} ${x.name}`)); return y!; });
    return reply.status(201).send({ message: `Đã lập đợt kiểm kê ${one.code}`, id: one.id });
  });
  app.put('/api/stocktakes/:id', edit, async (req) => {
    const id = idOf(req), x = parse(StocktakeInput, req.body), { me } = sessionOf(req);
    await db.transaction(async (tx) => { const old = await lock(tx, id, me, ['DRAFT', 'COUNTING', 'REVIEW'], 'sửa'); assertFresh(old, x.updatedAt); const vals = await clean(tx, me, x), flat = (s: CountScope) => JSON.stringify([s.bookIds, s.groupIds, s.unitIds, s.placeIds].map((l) => [...l].sort((q, r) => q - r)).concat([[Number(s.store)]])); if (old.state !== 'DRAFT' && flat(vals.scope) !== flat(old.scope)) throw new AppError(409, 'Đã chốt sổ nên không đổi phạm vi được. Hãy huỷ đợt này rồi lập đợt mới.', { scope: 'Đã chốt sổ' });
      await tx.update(st).set({ ...vals, scope: old.state === 'DRAFT' ? vals.scope : old.scope, updatedAt: new Date() }).where(eq(st.id, id)); await record(tx, req, log(old, 'UPDATE', `Sửa đợt kiểm kê ${old.code}`)); });
    return { message: 'Đã lưu đợt kiểm kê' };
  });
  app.delete('/api/stocktakes/:id', edit, async (req) => { const id = idOf(req), { me } = sessionOf(req), code = await db.transaction(async (tx) => { const x = await lock(tx, id, me, ['DRAFT'], 'xoá'); await tx.delete(st).where(eq(st.id, id)); await record(tx, req, log(x, 'DELETE', `Xoá đợt kiểm kê ${x.code}`)); return x.code; }); return { message: `Đã xoá ${code}` }; });
  app.post('/api/stocktakes/:id/start', edit, async (req) => {
    const id = idOf(req), { me } = sessionOf(req);
    const total = await db.transaction(async (tx) => {
      const x = await lock(tx, id, me, ['DRAFT'], 'bắt đầu'), rows = await tx.select().from(a).where(await scopeWhere(tx, x.scope)); if (!rows.length) throw new AppError(400, 'Phạm vi này chưa có tài sản nào');
      for (let i = 0; i < rows.length; i += 1000) await tx.insert(sl).values(rows.slice(i, i + 1000).map((y) => ({ stocktakeId: id, assetId: y.id, ...bookOf(y) }))); await tx.update(st).set({ state: 'COUNTING', startedAt: new Date(), updatedAt: new Date() }).where(eq(st.id, id));
      await record(tx, req, log(x, 'START', `Chốt sổ, bắt đầu kiểm kê ${x.code}: ${rows.length} tài sản`)); await notify(tx, [...x.memberIds, ...x.committee.map((m) => m.personId)], { area: 'asset', title: `Bắt đầu kiểm kê ${x.name}`, body: `${rows.length} tài sản cần kiểm`, link: link(id) }, me.id); return rows.length;
    });
    return { message: `Đã chốt sổ ${total.toLocaleString('vi-VN')} tài sản. Có thể bắt đầu quét.` };
  });

  const lineList = (r: Reader) => r.select({ l: sl, x: { code: a.code, name: a.name, serial: a.serial, hostname: a.hostname, specs: a.specs }, bu: bu.name, bp: bp.name, au: au.name, ap: ap.name, by: who.fullName, voucher: v.code }).from(sl).leftJoin(a, eq(a.id, sl.assetId)).leftJoin(bu, eq(bu.id, sl.bookUnitId)).leftJoin(bp, eq(bp.id, sl.bookPlaceId)).leftJoin(au, eq(au.id, sl.unitId)).leftJoin(ap, eq(ap.id, sl.placeId)).leftJoin(who, eq(who.id, sl.by)).leftJoin(v, eq(v.id, sl.voucherId));
  const lineItem = ({ l, x, ...r }: Awaited<ReturnType<typeof lineList>>[number], open: boolean): CountLine => ({ id: l.id, assetId: l.assetId, code: l.assetId ? x?.code ?? l.code : l.code, name: x?.name ?? 'Chưa có hồ sơ', serial: x?.serial ?? '', hostname: x?.hostname ?? '', specs: x?.specs ?? '', expected: l.expected, bookUnitId: open ? l.bookUnitId : null, bookUnit: open ? r.bu ?? (l.expected ? 'Trong kho' : '') : '', bookPlaceId: open ? l.bookPlaceId : null, bookPlace: open ? r.bp ?? '' : '', bookCondition: open ? l.bookCondition : '',
    state: l.state, unitId: l.unitId, unit: l.state === 'SEEN' ? r.au ?? 'Trong kho' : '', placeId: l.placeId, place: r.ap ?? '', condition: l.condition, result: open || l.state === 'SEEN' ? l.result : '', by: r.by ?? '', at: l.at?.toISOString() ?? null, note: l.note, settle: l.settle, voucherId: l.voucherId, voucher: r.voucher ?? '', sync: l.sync });
  function lineWhere(me: Me, x: Take, q: LineQuery, open: boolean, skip = ''): SQL | undefined {
    const show: Record<typeof q.show, SQL | undefined> = { ALL: undefined, WAIT: eq(sl.state, 'WAIT'), SEEN: eq(sl.state, 'SEEN'), DIFF: sql`${sl.result} not in ('', 'MATCH')`, MATCH: eq(sl.result, 'MATCH'), MOVED: eq(sl.result, 'MOVED'), WORN: eq(sl.result, 'WORN'), MISSING: eq(sl.result, 'MISSING'), EXTRA: eq(sl.result, 'EXTRA'), UNKNOWN: eq(sl.result, 'UNKNOWN'), CHANGED: sql`${sl.sync} <> ''` };
    const code = codeInTag(q.q); return and(eq(sl.stocktakeId, x.id), mine(me, x), open ? undefined : eq(sl.state, 'SEEN'), q.show === 'CHANGED' ? undefined : counted, show[q.show], q.unitId === undefined ? undefined : q.unitId ? sql`${lineUnit} = ${q.unitId}` : sql`${lineUnit} is null`, q.placeId ? sql`case when ${sl.expected} then ${sl.bookPlaceId} else ${sl.placeId} end = ${q.placeId}` : undefined, code ? or(has(a.search, code), sql`fold_vi(${sl.code}) like ${`%${code.toLowerCase()}%`}`) : undefined, gridWhere(open ? LINE_COLS : OPEN_COLS, q.filter, skip));
  }
  app.get('/api/stocktakes/:id/lines', see, async (req): Promise<LinePage> => {
    const id = idOf(req), q = parse(LineQuery, req.query), { me } = sessionOf(req), x = await load(db, id, me), open = seesBook(me, x), where = lineWhere(me, x, q, open);
    const [[c], rows] = await Promise.all([db.select({ n: count() }).from(sl).leftJoin(a, eq(a.id, sl.assetId)).where(where), lineList(db).where(where).orderBy(...gridOrder(open ? LINE_COLS : OPEN_COLS, q.order, [q.show === 'SEEN' ? sql`${sl.at} desc nulls last` : sql`${bu.sortOrder} nulls first`, asc(bu.name), asc(bp.name), asc(a.code), asc(sl.id)])).limit(q.pageSize).offset((q.page - 1) * q.pageSize)]); return { items: rows.map((r) => lineItem(r, open)), total: c!.n, page: q.page, pageSize: q.pageSize };
  });
  app.get('/api/stocktakes/:id/lines/values', see, async (req): Promise<GridValues> => {
    const id = idOf(req), y = parse(ValuesQuery, req.query), q = parse(LineQuery, req.query), { me } = sessionOf(req), x = await load(db, id, me), open = seesBook(me, x);
    return gridValues(open ? LINE_COLS : OPEN_COLS, y.col, y.find, (sel) => db.select(sel).from(sl).leftJoin(a, eq(a.id, sl.assetId)), lineWhere(me, x, q, open, y.col));
  });
  /** Danh sách mã để quét được khi mất mạng. */
  app.get('/api/stocktakes/:id/pack', see, async (req) => { const id = idOf(req), { me } = sessionOf(req), x = await load(db, id, me); if (x.state !== 'COUNTING' || !counts(me, x)) throw new AppError(409, 'Đợt này không đang quét'); return seesBook(me, x) ? (await lineList(db).where(and(eq(sl.stocktakeId, id), counted, mine(me, x)))).map((r) => lineItem(r, true)) : []; });

  const tallyOf = async (r: Reader, id: number) => (await r.select(tally).from(sl).where(and(eq(sl.stocktakeId, id), counted)))[0]!;
  /** Nhận cả lô: quét trực tiếp gửi một mã, có mạng lại thì gửi dồn. Gửi lại không ghi hai lần. */
  app.post('/api/stocktakes/:id/scan', see, async (req): Promise<ScanResult> => {
    const id = idOf(req), { scans } = parse(ScanInput, req.body), { me } = sessionOf(req);
    const r = await db.transaction(async (tx) => {
      const x = await lock(tx, id, me, ['COUNTING'], 'quét', false); if (!counts(me, x)) throw new AppError(403, 'Bạn không thuộc tổ kiểm kê này'); const allowed = reach(me, x), places = [...new Set(scans.map((y) => y.placeId).filter((y): y is number => !!y))], us = [...new Set(scans.map((y) => y.unitId).filter((y): y is number => !!y))];
      if (allowed !== 'ALL' && us.some((u) => !allowed.includes(u))) throw new AppError(403, 'Khoa này ngoài phạm vi kiểm kê của bạn'); const home = new Map(places.length ? (await tx.select({ id: pl.id, unitId: pl.unitId }).from(pl).where(inArray(pl.id, places))).map((y) => [y.id, y.unitId]) : []); if (home.size !== places.length) throw new AppError(400, 'Có vị trí không còn');
      const done = new Map((await tx.select().from(ss).where(and(eq(ss.stocktakeId, id), inArray(ss.clientId, scans.map((y) => y.clientId))))).map((y) => [y.clientId, y])), out: { clientId: string; outcome: ScanResult['results'][number]['outcome']; lineId: number | null }[] = [], late = Date.now() + 60_000;
      for (const y of scans) {
        const old = done.get(y.clientId); if (old) { out.push({ clientId: y.clientId, outcome: old.outcome, lineId: old.lineId }); continue; }
        const code = codeInTag(y.code), at = new Date(Math.min(Date.parse(y.at), late)), roomOf = y.placeId ? home.get(y.placeId) : null, here: { unitId?: number | null; placeId?: number | null; condition?: Condition } = { ...(y.unitId !== undefined ? { unitId: y.unitId } : roomOf ? { unitId: roomOf } : {}), ...(y.placeId !== undefined ? { placeId: y.placeId } : {}), ...(y.condition ? { condition: y.condition } : {}) }, mark = { by: me.id, at, ...(y.note ? { note: y.note } : {}) };
        const [asset] = await tx.select().from(a).where(and(isNull(a.deletedAt), or(sql`lower(${a.code}) = lower(${code})`, sql`(${a.serial} <> '' and lower(${a.serial}) = lower(${code}))`))).orderBy(sql`(lower(${a.code}) = lower(${code})) desc`).limit(1); let outcome: 'FOUND' | 'AGAIN' | 'EXTRA' | 'UNKNOWN' = 'FOUND', l: LineRow | undefined;
        if (asset && allowed !== 'ALL' && !(asset.unitId && allowed.includes(asset.unitId)) && !(y.unitId && allowed.includes(y.unitId))) throw new AppError(403, `${asset.code} thuộc khoa ngoài phạm vi của bạn. Chọn khoa đang đứng rồi quét lại.`);
        [l] = await tx.select().from(sl).where(and(eq(sl.stocktakeId, id), asset ? eq(sl.assetId, asset.id) : and(isNull(sl.assetId), sql`lower(${sl.code}) = lower(${code})`)));
        // Tài sản đã ra khỏi phạm vi mà vẫn quét thấy: tính là thừa, không bỏ qua.
        if (l?.sync === 'OUT') l = { ...l, sync: '', expected: false, state: 'WAIT' };
        const seen = l?.state === 'SEEN'; if (!l || (!l.expected && !seen)) outcome = asset ? 'EXTRA' : 'UNKNOWN'; else if (seen) outcome = 'AGAIN';
        const base = l ?? { assetId: asset?.id ?? null, expected: false, ...(asset ? bookOf(asset) : { bookUnitId: null, bookPlaceId: null, bookStatus: '' as const, bookCondition: '' as const, bookCost: 0, bookLeft: 0 }), unitId: null, placeId: null, condition: '' as const, scans: 0, sync: '' as const };
        // Quét lại sớm hơn lần đã ghi (gửi bù khi mất mạng) thì chỉ đếm thêm, không đè nơi thấy.
        const stale = seen && l!.at !== null && at < l!.at!, place = seen ? { unitId: base.unitId, placeId: base.placeId, condition: base.condition } : { unitId: base.bookUnitId, placeId: here.unitId !== undefined && here.unitId !== base.bookUnitId ? null : base.bookPlaceId, condition: base.bookCondition };
        const next = { ...place, ...(stale ? {} : here), ...(stale || (seen && !Object.keys(here).length) ? {} : mark), state: 'SEEN' as const, scans: base.scans + 1, auto: false, expected: base.expected, sync: base.sync }, result = countResult({ ...base, ...next, unitId: next.unitId, placeId: next.placeId });
        if (l) [l] = await tx.update(sl).set({ ...next, result }).where(eq(sl.id, l.id)).returning(); else [l] = await tx.insert(sl).values({ stocktakeId: id, ...base, code: asset ? '' : code, ...next, result }).returning();
        await tx.insert(ss).values({ stocktakeId: id, clientId: y.clientId, code, lineId: l!.id, outcome, by: me.id, at }); out.push({ clientId: y.clientId, outcome, lineId: l!.id }); done.set(y.clientId, { outcome, lineId: l!.id } as never);
      }
      return { x, out };
    });
    const ids = [...new Set(r.out.map((y) => y.lineId).filter((y): y is number => !!y))], open = seesBook(me, r.x), [rows, sum] = await Promise.all([ids.length ? lineList(db).where(inArray(sl.id, ids)) : [], tallyOf(db, id)]), by = new Map(rows.map((y) => [y.l.id, lineItem(y, open)]));
    return { results: r.out.map((y) => ({ clientId: y.clientId, outcome: y.outcome, line: y.lineId ? by.get(y.lineId) ?? null : null })), tally: open ? sum : { ...ZERO, seen: sum.seen } };
  });
  /** Ghi tay một hay nhiều dòng: có, không thấy, chưa kiểm, đổi nơi thấy hoặc tình trạng. */
  app.post('/api/stocktakes/:id/lines', see, async (req) => {
    const id = idOf(req), y = parse(LinesInput, req.body), { me } = sessionOf(req);
    const changed = await db.transaction(async (tx) => {
      const x = await lock(tx, id, me, ['COUNTING', 'REVIEW'], 'sửa', false); if (x.state === 'REVIEW' ? !runs(me, x.scope) : !counts(me, x)) throw new AppError(403, 'Bạn không sửa được kết quả của đợt này'); const allowed = reach(me, x), rows = await tx.select().from(sl).where(and(eq(sl.stocktakeId, id), inArray(sl.id, y.ids), counted, mine(me, x))).orderBy(asc(sl.id)).for('update'); if (rows.length !== y.ids.length) throw new AppError(409, 'Có dòng đã thay đổi hoặc ngoài phạm vi của bạn. Hãy tải lại.');
      if (y.unitId && allowed !== 'ALL' && !allowed.includes(y.unitId)) throw new AppError(403, 'Khoa này ngoài phạm vi kiểm kê của bạn'); if (rows.some((l) => l.voucherId)) throw new AppError(409, 'Có dòng đã lập chứng từ xử lý nên không sửa được'); if (y.state && y.state !== 'SEEN' && rows.some((l) => !l.expected)) throw new AppError(400, 'Tài sản thừa thì chỉ xoá dòng nếu quét nhầm'); const now = new Date();
      for (const l of rows) {
        const state = y.state ?? (y.unitId !== undefined || y.placeId !== undefined || y.condition ? 'SEEN' : l.state), fresh = state === 'SEEN' && l.state !== 'SEEN', where = state !== 'SEEN' ? { unitId: null, placeId: null, condition: '' as const } : { unitId: fresh ? l.bookUnitId : l.unitId, placeId: fresh ? l.bookPlaceId : l.placeId, condition: fresh ? l.bookCondition : l.condition, ...(y.unitId !== undefined ? { unitId: y.unitId, placeId: null } : {}), ...(y.placeId !== undefined ? { placeId: y.placeId } : {}), ...(y.condition ? { condition: y.condition } : {}) };
        const next = { state, ...where, auto: false, settle: '' as const, ...(y.note !== undefined ? { note: y.note } : {}), ...(state === 'WAIT' ? { by: null, at: null } : state !== l.state || y.unitId !== undefined || y.placeId !== undefined || y.condition ? { by: me.id, at: now } : {}) }; await tx.update(sl).set({ ...next, result: countResult({ ...l, ...next }) }).where(eq(sl.id, l.id));
      }
      if (rows.length > 1) await record(tx, req, log(x, 'COUNT', `Ghi tay ${rows.length} dòng kiểm kê ${x.code}`)); return rows.length;
    });
    return { message: `Đã ghi ${changed} tài sản` };
  });
  app.delete('/api/stocktakes/:id/lines/:line', see, async (req) => {
    const id = idOf(req), line = Number((req.params as { line: string }).line), { me } = sessionOf(req); await db.transaction(async (tx) => { const x = await lock(tx, id, me, ['COUNTING', 'REVIEW'], 'sửa', false); if (!counts(me, x)) throw new AppError(403, 'Bạn không sửa được kết quả của đợt này'); const [l] = await tx.select().from(sl).where(and(eq(sl.id, Number.isInteger(line) ? line : 0), eq(sl.stocktakeId, id), mine(me, x))); if (!l) throw new AppError(404, 'Không tìm thấy dòng này'); if (l.expected || l.voucherId) throw new AppError(400, 'Chỉ xoá được dòng thừa quét nhầm'); await tx.delete(sl).where(eq(sl.id, l.id)); await record(tx, req, log(x, 'COUNT', `Bỏ dòng thừa quét nhầm ở ${x.code}`)); });
    return { message: 'Đã bỏ dòng này' };
  });

  app.post('/api/stocktakes/:id/finish', edit, async (req) => {
    const id = idOf(req), y = parse(FinishInput, req.body ?? {}), { me } = sessionOf(req);
    const left = await db.transaction(async (tx) => {
      const x = await lock(tx, id, me, ['COUNTING'], 'khoá sổ'); await syncCounts(tx, { stocktakeId: id }); const gone = await tx.update(sl).set({ state: 'ABSENT', result: 'MISSING', auto: true }).where(and(eq(sl.stocktakeId, id), sql`${sl.expected}`, eq(sl.state, 'WAIT'), counted)).returning({ id: sl.id });
      await tx.update(st).set({ state: 'REVIEW', finishedAt: new Date(), updatedAt: new Date(), ...(y.conclusion !== undefined ? { conclusion: y.conclusion } : {}) }).where(eq(st.id, id)); await record(tx, req, log(x, 'FINISH', `Kết thúc quét ${x.code}, ${gone.length} tài sản chưa kiểm tính là thiếu`)); await notify(tx, await holdersOf(tx as unknown as Db, 'asset.approve'), { area: 'asset', title: `Kết quả kiểm kê ${x.code} chờ duyệt`, body: x.name, link: link(id) }, me.id); return gone.length;
    });
    return { message: left ? `Đã kết thúc quét. ${left.toLocaleString('vi-VN')} tài sản chưa kiểm được tính là thiếu.` : 'Đã kết thúc quét' };
  });
  app.post('/api/stocktakes/:id/reopen', edit, async (req) => { const id = idOf(req), { me } = sessionOf(req); await db.transaction(async (tx) => { const x = await lock(tx, id, me, ['REVIEW'], 'mở lại'); await tx.update(sl).set({ state: 'WAIT', result: '', auto: false, settle: '' }).where(and(eq(sl.stocktakeId, id), eq(sl.auto, true), isNull(sl.voucherId))); await tx.update(st).set({ state: 'COUNTING', finishedAt: null, updatedAt: new Date() }).where(eq(st.id, id)); await syncCounts(tx, { stocktakeId: id }); await record(tx, req, log(x, 'REOPEN', `Mở lại để quét tiếp ${x.code}`)); }); return { message: 'Đã mở lại, có thể quét tiếp' }; });
  app.post('/api/stocktakes/:id/cancel', edit, async (req) => { const id = idOf(req), { reason } = parse(ReasonInput, req.body), { me } = sessionOf(req); await db.transaction(async (tx) => { const x = await lock(tx, id, me, ['COUNTING', 'REVIEW'], 'huỷ'); await tx.update(st).set({ state: 'CANCELLED', note: [x.note, `Huỷ: ${reason}`].filter(Boolean).join('. '), updatedAt: new Date() }).where(eq(st.id, id)); await record(tx, req, log(x, 'CANCEL', `Huỷ đợt kiểm kê ${x.code}: ${reason}`)); }); return { message: 'Đã huỷ đợt kiểm kê' }; });

  /** Xử lý chênh lệch: lập chứng từ nháp gộp theo nơi nhận, hoặc chỉ ghi nhận. */
  app.post('/api/stocktakes/:id/settle', edit, async (req) => {
    const id = idOf(req), y = parse(SettleInput, req.body), { me } = sessionOf(req);
    const made = await db.transaction(async (tx) => {
      const x = await lock(tx, id, me, ['REVIEW', 'DONE'], 'xử lý'), rows = await tx.select({ l: sl, x: a }).from(sl).leftJoin(a, eq(a.id, sl.assetId)).where(and(eq(sl.stocktakeId, id), inArray(sl.id, y.ids), counted)).orderBy(asc(sl.id)), FIT: Record<typeof y.how, string[]> = { MOVE: ['MOVED', 'EXTRA'], LOST: ['MISSING'], BROKEN: ['WORN', 'MATCH', 'MOVED', 'EXTRA'], ACCEPT: ['MOVED', 'WORN', 'MISSING', 'EXTRA', 'UNKNOWN'] };
      const fit = rows.filter((r) => FIT[y.how].includes(r.l.result) && !r.l.voucherId && (y.how !== 'BROKEN' || r.l.condition === 'BROKEN') && (y.how === 'ACCEPT' || (r.x && !r.x.deletedAt))); if (!fit.length) throw new AppError(400, 'Các dòng đã chọn không xử lý theo cách này được, hoặc đã xử lý rồi');
      if (y.how === 'ACCEPT') { await tx.update(sl).set({ settle: 'ACCEPT' }).where(inArray(sl.id, fit.map((r) => r.l.id))); return { codes: [] as string[], n: fit.length, busy: 0 }; }
      let busy = 0; const groups = new Map<string, { kind: VoucherInput['kind']; unitId: number | null; placeId: number | null; rows: typeof fit }>();
      for (const r of fit) {
        const unitId = y.how === 'MOVE' ? r.l.unitId : null, placeId = y.how === 'MOVE' ? r.l.placeId : null, kind: VoucherInput['kind'] = y.how === 'LOST' ? 'LOSE' : y.how === 'BROKEN' ? 'BREAK' : r.x!.status === 'STORED' ? 'ISSUE' : unitId ? 'TRANSFER' : 'RETURN'; if (y.how === 'MOVE' && unitId === r.x!.unitId && (!placeId || placeId === r.x!.placeId)) continue; if (!VOUCHERS[kind].from.includes(r.x!.status)) { busy++; continue; }
        const k = `${kind}|${unitId}|${placeId}|${r.x!.bookId}`, s = groups.get(k) ?? { kind, unitId, placeId, rows: [] as typeof fit }; s.rows.push(r); groups.set(k, s);
      }
      if (!groups.size) throw new AppError(400, busy ? 'Các tài sản này đang sửa hoặc chờ thanh lý nên không lập chứng từ này được. Hãy chọn Chỉ ghi nhận.' : 'Nơi thấy khi kiểm kê đã trùng với hồ sơ, không cần lập chứng từ'); const codes: string[] = []; let total = 0;
      for (const s of groups.values()) { const one = await insertVoucher(tx, req, { kind: s.kind, day: today(), toUnitId: s.unitId, toPlaceId: s.placeId, toHolderId: null, supplierId: null, decisionNo: x.decisionNo, reason: `Theo kết quả kiểm kê ${x.code}`, note: '', send: false, lines: s.rows.map((r) => ({ assetId: r.x!.id, amount: 0, condition: r.l.condition || null, note: r.l.note })) }, id); await tx.update(sl).set({ settle: y.how, voucherId: one.id }).where(inArray(sl.id, s.rows.map((r) => r.l.id))); codes.push(one.code); total += s.rows.length; }
      await record(tx, req, log(x, 'SETTLE', `Xử lý ${total} chênh lệch của ${x.code}: ${codes.join(', ')}`)); return { codes, n: total, busy };
    });
    return { message: made.codes.length ? `Đã lập nháp ${made.codes.join(', ')} cho ${made.n} tài sản. Hãy mở ra xem rồi gửi duyệt.${made.busy ? ` Bỏ qua ${made.busy} tài sản đang sửa hoặc chờ thanh lý; các dòng đó chọn Chỉ ghi nhận.` : ''}` : `Đã ghi nhận ${made.n} dòng` };
  });
  app.post('/api/stocktakes/:id/complete', approve, async (req) => {
    const id = idOf(req), y = parse(FinishInput, req.body ?? {}), { me } = sessionOf(req), self = await conf.get<boolean>('asset.selfApprove');
    const changed = await db.transaction(async (tx) => {
      const x = await lock(tx, id, me, ['REVIEW'], 'duyệt', false); if (!canIn(me, 'asset.approve', null)) throw new AppError(403, 'Cần quyền duyệt toàn viện'); if (x.createdBy === me.id && !me.isSuperAdmin && !self) throw new AppError(403, 'Bạn là người lập nên cần người khác duyệt kết quả');
      const rows = await tx.select({ l: sl, x: a }).from(sl).innerJoin(a, eq(a.id, sl.assetId)).where(and(eq(sl.stocktakeId, id), counted, isNull(a.deletedAt))), seen = rows.filter((r) => r.l.state === 'SEEN'), when = x.startedAt ?? new Date(), swap = y.updateCondition ? seen.filter((r) => r.l.condition && r.l.condition !== r.x.condition) : [];
      for (let i = 0; i < seen.length; i += 1000) await tx.update(a).set({ countedAt: when }).where(inArray(a.id, seen.slice(i, i + 1000).map((r) => r.x.id))); for (const c of new Set(swap.map((r) => r.l.condition))) await tx.update(a).set({ condition: c as Condition, updatedAt: new Date() }).where(inArray(a.id, swap.filter((r) => r.l.condition === c).map((r) => r.x.id)));
      const LABEL = { MATCH: 'khớp', MOVED: 'sai vị trí', WORN: 'khác tình trạng', MISSING: 'thiếu', EXTRA: 'thừa', UNKNOWN: '', '': '' }, turned = new Set(swap.map((r) => r.x.id));
      await record(tx, req, ...rows.filter((r) => LABEL[r.l.result]).map((r): Entry => ({ area: 'asset', action: 'COUNTED', entity: 'asset', entityId: r.x.id, unitId: r.x.unitId, summary: `Kiểm kê ${x.code}: ${LABEL[r.l.result]}${r.l.note ? `. ${r.l.note}` : ''}`, ...(turned.has(r.x.id) ? { before: { condition: r.x.condition }, after: { condition: r.l.condition } } : {}) })), log(x, 'COMPLETE', `Duyệt kết quả kiểm kê ${x.code}`));
      await tx.update(st).set({ state: 'DONE', completedAt: new Date(), approvedBy: me.id, updatedAt: new Date(), ...(y.conclusion !== undefined ? { conclusion: y.conclusion } : {}) }).where(eq(st.id, id)); await notify(tx, [x.createdBy], { area: 'asset', title: `Đã duyệt kết quả kiểm kê ${x.code}`, body: me.fullName, link: link(id) }, me.id); if (swap.length) await syncCounts(tx, { assetIds: swap.map((r) => r.x.id) }); return swap.length;
    });
    return { message: changed ? `Đã duyệt kiểm kê, cập nhật tình trạng ${changed} tài sản` : 'Đã duyệt kiểm kê' };
  });
}
