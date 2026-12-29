/** Chứng từ tài sản: lập, gửi, duyệt, huỷ. Hồ sơ tài sản chỉ đổi nơi dùng và trạng thái qua đây. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { alias } from 'drizzle-orm/pg-core';
import { and, asc, count, desc, eq, exists, gt, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { DecideInput, ReasonInput, ValuesQuery, VoucherInput, VoucherQuery, type GridValues, type Me, type VoucherDetail, type VoucherPage } from '@qlbs/contracts';
import { STATUSES, VOUCHERS, VOUCHER_COLUMNS, effect, plusMonths, type Movable } from '@qlbs/rules';
import { record, type Entry } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { at, gridCols, gridOrder, gridValues, gridWhere, nameIn } from '../lib/grid.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import { can, canIn, within } from '../lib/reach.ts';
import { has } from '../lib/text.ts';
import type { Settings } from '../settings/service.ts';
import { FULL_NAME } from './columns.ts';
import { checkPlace, checkUnit, nextNo, notFuture, seesMoney, syncCounts, type AssetRow, type Reader } from './store.ts';

const { assets: a, assetBooks: b, assetDues: d, places: pl, units, people: p, suppliers: s, vouchers: v, voucherLines: vl, wearLines: wl, wearRuns: wr } = t;
type Voucher = typeof v.$inferSelect;
type Lines = VoucherInput['lines'];
/** Khoa đang giữ lúc lập. Chứng từ đã duyệt có đổi khoa thì lấy theo bản chụp trước khi đổi; loại không đổi khoa (báo hỏng, sửa chữa) thì lấy khoa trước lần chuyển kế tiếp, chưa chuyển lần nào thì là khoa hiện tại. */
export const fromUnit = sql<number | null>`case when ${vl.before} ? 'unitId' then (${vl.before}->>'unitId')::int else (coalesce((select jsonb_build_array(n.before->'unitId') from voucher_lines n join vouchers w on w.id = n.voucher_id
  where n.asset_id = ${vl.assetId} and w.state = 'DONE' and n.before ? 'unitId' and w.decided_at > (select o.decided_at from vouchers o where o.id = ${vl.voucherId}) order by w.decided_at limit 1), jsonb_build_array(${a.unitId})) ->> 0)::int end`;
const link = (id: number) => `/tai-san/chung-tu?mo=${id}`;

/** Kiểm tra từng tài sản có dùng được cho loại chứng từ này không. Trả về hồ sơ theo mã số. */
export async function checkLines(tx: Tx, me: Me, kind: VoucherInput['kind'], lines: Lines, own = 0, p: 'asset.edit' | 'asset.approve' = 'asset.edit') {
  const rule = VOUCHERS[kind], ids = lines.map((l) => l.assetId), rows = new Map((await tx.select().from(a).where(and(inArray(a.id, ids), isNull(a.deletedAt))).orderBy(asc(a.id)).for('update')).map((x) => [x.id, x])), bad: string[] = [];
  const busy = new Map((await tx.select({ id: vl.assetId, code: v.code }).from(vl).innerJoin(v, eq(v.id, vl.voucherId)).where(and(inArray(vl.assetId, ids), eq(v.state, 'SENT'), ne(v.id, own)))).map((x) => [x.id, x.code]));
  for (const l of lines) {
    const x = rows.get(l.assetId); if (!x) { bad.push('Có tài sản đã bị xoá'); continue; }
    if (!canIn(me, p, x.unitId)) bad.push(`${x.code} ngoài phạm vi của bạn`); else if (!rule.from.includes(x.status)) bad.push(`${x.code} đang ở trạng thái ${STATUSES[x.status].toLowerCase()}, không dùng chứng từ ${rule.label} được`); else if (busy.has(x.id)) bad.push(`${x.code} đang chờ duyệt ở chứng từ ${busy.get(x.id)}`);
    if (kind === 'REVALUE' && l.amount <= 0) bad.push(`${x.code} chưa nhập nguyên giá mới`); else if (kind === 'REVALUE' && l.amount < x.worn) bad.push(`${x.code}: nguyên giá mới thấp hơn hao mòn đã tính`);
  }
  const books = [...new Set([...rows.values()].map((x) => x.bookId))]; if (books.length > 1) bad.push('Các tài sản thuộc nhiều sổ khác nhau. Hãy lập riêng cho từng sổ.');
  if (books.length === 1) { const [book] = await tx.select().from(b).where(eq(b.id, books[0]!)); if (book!.vouchers.length && !book!.vouchers.includes(kind)) bad.push(`Sổ ${book!.name} không dùng chứng từ ${rule.label}`); }
  if (bad.length) throw new AppError(400, `${bad.slice(0, 5).join('. ')}${bad.length > 5 ? `. Còn ${bad.length - 5} lỗi khác` : ''}`, { lines: bad[0]! }); return { rows, bookId: books[0]! };
}
export async function insertVoucher(tx: Tx, req: FastifyRequest, x: VoucherInput, stocktakeId: number | null = null) {
  const { me } = sessionOf(req), rule = VOUCHERS[x.kind]; notFuture(x.day); if (rule.to === 'MUST' && !x.toUnitId) throw new AppError(400, 'Chọn khoa nhận', { toUnitId: 'Chọn khoa nhận' });
  const { bookId } = await checkLines(tx, me, x.kind, x.lines), head = await header(tx, x), code = await nextNo(tx, v, `${rule.prefix}-${x.day.slice(0, 7).replace('-', '')}-`);
  const [one] = await tx.insert(v).values({ ...head, code, bookId, stocktakeId, createdBy: me.id, state: x.send ? 'SENT' : 'DRAFT', sentAt: x.send ? new Date() : null }).returning(); await setLines(tx, one!.id, x);
  await record(tx, req, { area: 'asset', action: 'CREATE', entity: 'voucher', entityId: one!.id, unitId: x.toUnitId, summary: `Lập ${rule.label} ${code}, ${x.lines.length} tài sản` }); if (x.send) await tellApprovers(tx, me, one!); return one!;
}
/** Nơi nhận chỉ giữ khi loại chứng từ cần. */
async function header(tx: Tx, x: VoucherInput) {
  const to = VOUCHERS[x.kind].to, unitId = to === 'MUST' || to === 'MAY' ? x.toUnitId : null, placeId = to ? x.toPlaceId : null, holderId = unitId ? x.toHolderId : null;
  await checkUnit(tx, unitId, 'toUnitId'); await checkPlace(tx, placeId, unitId); if (holderId && !(await tx.select({ id: p.id }).from(p).where(and(eq(p.id, holderId), eq(p.active, true), isNull(p.deletedAt)))).length) throw new AppError(400, 'Người nhận không còn làm việc', { toHolderId: 'Chọn lại người nhận' });
  return { kind: x.kind, day: x.day, toUnitId: unitId, toPlaceId: placeId, toHolderId: holderId, supplierId: VOUCHERS[x.kind].supplier ? x.supplierId : null, decisionNo: x.decisionNo, reason: x.reason, note: x.note };
}
async function setLines(tx: Tx, id: number, x: VoucherInput) {
  const rule = VOUCHERS[x.kind]; await tx.delete(vl).where(eq(vl.voucherId, id));
  for (let i = 0; i < x.lines.length; i += 500) await tx.insert(vl).values(x.lines.slice(i, i + 500).map((l, n) => ({ voucherId: id, assetId: l.assetId, position: i + n, amount: rule.amount ? l.amount : 0, condition: rule.condition ? l.condition : null, note: l.note })));
}
async function tellApprovers(tx: Tx, me: Me, x: Voucher) {
  const from = await tx.selectDistinct({ unitId: a.unitId }).from(vl).innerJoin(a, eq(a.id, vl.assetId)).where(eq(vl.voucherId, x.id)), ids = (await Promise.all(from.slice(0, 20).map((y) => holdersOf(tx as unknown as Db, 'asset.approve', y.unitId)))).flat();
  await notify(tx, ids, { area: 'asset', title: `${VOUCHERS[x.kind].label} ${x.code} chờ duyệt`, body: `${me.fullName} lập. ${x.reason}`, link: link(x.id) }, me.id);
}

const has1 = at('vouchers'), FIRST = sql<string>`coalesce((select assets.code || ' ' || ${FULL_NAME} from voucher_lines x join assets on assets.id = x.asset_id where x.voucher_id = vouchers.id order by x.position limit 1), '')`, COUNT = sql<number>`(select count(*) from voucher_lines x where x.voucher_id = vouchers.id)`, AMOUNT = sql<number>`(select coalesce(sum(x.amount), 0) from voucher_lines x where x.voucher_id = vouchers.id)`;
const COLS = gridCols(VOUCHER_COLUMNS, { code: has1('code'), day: has1('day'), kind: has1('kind'), first: FIRST, count: COUNT, toUnit: nameIn('units', 'vouchers.to_unit_id'), toPlace: nameIn('places', 'vouchers.to_place_id'), toHolder: nameIn('people', 'vouchers.to_holder_id', 'full_name'), reason: has1('reason'), supplier: nameIn('suppliers', 'vouchers.supplier_id'), decisionNo: has1('decision_no'), amount: sql`nullif(${AMOUNT}, 0)`, book: nameIn('asset_books', 'vouchers.book_id'), createdBy: nameIn('people', 'vouchers.created_by', 'full_name'), state: has1('state'), decidedBy: nameIn('people', 'vouchers.decided_by', 'full_name'), decidedAt: has1('decided_at') }), { amount: _amount, ...NO_MONEY } = COLS;

export function registerVouchers(app: FastifyInstance, db: Db, conf: Settings) {
  const view = { preHandler: need('asset.view') }, edit = { preHandler: need('asset.edit') }, approve = { preHandler: need('asset.approve') }, maker = alias(p, 'maker'), boss = alias(p, 'boss');
  /** Thấy chứng từ khi thấy ít nhất một tài sản trong đó, hoặc khoa mình là nơi nhận. */
  const seen = (me: Me) => me.access['asset.view'] === 'ALL' ? undefined : or(eq(v.createdBy, me.id), within(me.access['asset.view'], v.toUnitId), exists(db.select({ x: sql`1` }).from(vl).innerJoin(a, eq(a.id, vl.assetId)).where(and(eq(vl.voucherId, v.id), or(within(me.access['asset.view'], a.unitId), within(me.access['asset.view'], fromUnit))))));
  const list = (r: Reader) => r.select({ v, book: b.name, toUnit: units.name, place: pl.name, holder: p.fullName, supplier: s.name, by: maker.fullName, boss: boss.fullName, count: COUNT.mapWith(Number), amount: AMOUNT.mapWith(Number), first: FIRST }).from(v).innerJoin(b, eq(b.id, v.bookId)).leftJoin(units, eq(units.id, v.toUnitId)).leftJoin(pl, eq(pl.id, v.toPlaceId)).leftJoin(p, eq(p.id, v.toHolderId)).leftJoin(s, eq(s.id, v.supplierId)).leftJoin(maker, eq(maker.id, v.createdBy)).leftJoin(boss, eq(boss.id, v.decidedBy));
  type Row = Awaited<ReturnType<typeof list>>[number];
  const item = (r: Row, money: boolean) => ({ id: r.v.id, code: r.v.code, kind: r.v.kind, state: r.v.state, day: r.v.day, count: r.count, amount: money ? r.amount : 0, toUnit: r.toUnit ?? '', reason: r.v.reason, createdBy: r.by ?? '', decidedBy: r.boss ?? '', first: r.first, book: r.book, toPlace: r.place ?? '', toHolder: r.holder ?? '', supplier: r.supplier ?? '', decisionNo: r.v.decisionNo, decidedAt: r.v.decidedAt?.toISOString() ?? null });
  const colsOf = (me: Me) => (seesMoney(me) ? COLS : NO_MONEY);
  const listWhere = (me: Me, q: VoucherQuery, skip = ''): SQL | undefined => and(seen(me), q.state ? eq(v.state, q.state) : undefined, q.kind ? eq(v.kind, q.kind) : undefined, q.q ? or(has(v.search, q.q), exists(db.select({ x: sql`1` }).from(vl).innerJoin(a, eq(a.id, vl.assetId)).where(and(eq(vl.voucherId, v.id), has(a.search, q.q))))) : undefined, gridWhere(colsOf(me), q.filter, skip));

  app.get('/api/vouchers', view, async (req): Promise<VoucherPage> => {
    const q = parse(VoucherQuery, req.query), { me } = sessionOf(req), base = seen(me), where = listWhere(me, q);
    const [[n], [w], rows] = await Promise.all([db.select({ n: count() }).from(v).where(where), db.select({ n: count() }).from(v).where(and(base, eq(v.state, 'SENT'))), list(db).where(where).orderBy(...gridOrder(colsOf(me), q.order, [sql`${v.state} = 'SENT' desc`, desc(v.day), desc(v.id)])).limit(q.pageSize).offset((q.page - 1) * q.pageSize)]);
    return { items: rows.map((r) => item(r, seesMoney(me))), total: n!.n, waiting: w!.n, page: q.page, pageSize: q.pageSize };
  });
  app.get('/api/vouchers/values', view, async (req): Promise<GridValues> => { const y = parse(ValuesQuery, req.query), q = parse(VoucherQuery, req.query), { me } = sessionOf(req); return gridValues(colsOf(me), y.col, y.find, (sel) => db.select(sel).from(v), listWhere(me, q, y.col)); });
  app.get('/api/vouchers/:id', view, async (req): Promise<VoucherDetail> => {
    const id = idOf(req), { me } = sessionOf(req), self = await conf.get<boolean>('asset.selfApprove'), [r] = await list(db).where(and(eq(v.id, id), seen(me))); if (!r) throw new AppError(404, 'Không tìm thấy chứng từ này'); const money = seesMoney(me), x = r.v;
    const lines = await db.select({ l: vl, x: a, name: FULL_NAME, unit: units.name, place: pl.name }).from(vl).innerJoin(a, eq(a.id, vl.assetId)).leftJoin(units, sql`${units.id} = ${fromUnit}`).leftJoin(pl, eq(pl.id, sql`coalesce((${vl.before}->>'placeId')::int, case when ${vl.before} ? 'placeId' then null else ${a.placeId} end)`)).where(eq(vl.voucherId, id)).orderBy(asc(vl.position));
    const whole = (perm: 'asset.edit' | 'asset.approve') => can(me, perm) && lines.every((l) => canIn(me, perm, l.x.unitId)), mine = whole('asset.edit'), judge = whole('asset.approve'), own = x.createdBy === me.id && !me.isSuperAdmin && !self, open = x.state === 'DRAFT' || x.state === 'REJECTED';
    return { ...item(r, money), bookId: x.bookId, book: r.book, toUnitId: x.toUnitId, toPlaceId: x.toPlaceId, toHolderId: x.toHolderId, supplierId: x.supplierId, toPlace: r.place ?? '', toHolder: r.holder ?? '', supplier: r.supplier ?? '', decisionNo: x.decisionNo, note: x.note, createdAt: x.createdAt.toISOString(), sentAt: x.sentAt?.toISOString() ?? null, decidedAt: x.decidedAt?.toISOString() ?? null, decision: x.decision, updatedAt: x.updatedAt.toISOString(), stocktakeId: x.stocktakeId,
      lines: lines.map(({ l, x: y, name, unit, place }) => ({ assetId: y.id, code: y.code, name, serial: y.serial, fromUnit: unit ?? 'Trong kho', fromPlace: place ?? '', status: y.status, amount: money ? l.amount : 0, condition: l.condition, note: l.note })),
      can: { edit: mine && open, send: mine && open, decide: judge && x.state === 'SENT' && !own, undo: judge && x.state === 'DONE', remove: mine && open }, blocked: judge && x.state === 'SENT' && own ? 'Bạn là người lập nên cần người khác duyệt' : '' };
  });

  const lock = async (tx: Tx, id: number, states: Voucher['state'][], what: string) => { const [x] = await tx.select().from(v).where(eq(v.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy chứng từ này'); if (!states.includes(x.state)) throw new AppError(409, `Chứng từ ${x.code} vừa đổi trạng thái nên không ${what} được. Hãy tải lại.`); return x; };
  const linesOf = (tx: Tx, id: number) => tx.select().from(vl).where(eq(vl.voucherId, id)).orderBy(asc(vl.position));
  const log = (x: Voucher, action: string, summary: string): Entry => ({ area: 'asset', action, entity: 'voucher', entityId: x.id, unitId: x.toUnitId, summary });

  app.post('/api/vouchers', edit, async (req, reply) => { const x = parse(VoucherInput, req.body), one = await db.transaction((tx) => insertVoucher(tx, req, x)); return reply.status(201).send({ message: x.send ? `Đã gửi duyệt ${one.code}` : `Đã lưu nháp ${one.code}`, id: one.id }); });
  app.put('/api/vouchers/:id', edit, async (req) => {
    const id = idOf(req), x = parse(VoucherInput, req.body), { me } = sessionOf(req);
    const code = await db.transaction(async (tx) => {
      const old = await lock(tx, id, ['DRAFT', 'REJECTED'], 'sửa'); assertFresh(old, x.updatedAt); if (x.kind !== old.kind) throw new AppError(400, 'Không đổi loại chứng từ được. Hãy lập chứng từ mới.'); notFuture(x.day); if (VOUCHERS[x.kind].to === 'MUST' && !x.toUnitId) throw new AppError(400, 'Chọn khoa nhận', { toUnitId: 'Chọn khoa nhận' });
      const { bookId } = await checkLines(tx, me, x.kind, x.lines, id), now = new Date(), [one] = await tx.update(v).set({ ...await header(tx, x), bookId, state: x.send ? 'SENT' : 'DRAFT', sentAt: x.send ? now : null, decision: '', decidedBy: null, decidedAt: null, updatedAt: now }).where(eq(v.id, id)).returning();
      await setLines(tx, id, x); await record(tx, req, log(one!, 'UPDATE', `Sửa ${VOUCHERS[x.kind].label} ${old.code}`)); if (x.send) await tellApprovers(tx, me, one!); return old.code;
    });
    return { message: x.send ? `Đã gửi duyệt ${code}` : `Đã lưu ${code}` };
  });
  app.post('/api/vouchers/:id/send', edit, async (req) => {
    const id = idOf(req), { me } = sessionOf(req);
    const code = await db.transaction(async (tx) => { const x = await lock(tx, id, ['DRAFT', 'REJECTED'], 'gửi'); await checkLines(tx, me, x.kind, await linesOf(tx, id), id); await tx.update(v).set({ state: 'SENT', sentAt: new Date(), decision: '', decidedBy: null, decidedAt: null, updatedAt: new Date() }).where(eq(v.id, id)); await record(tx, req, log(x, 'SEND', `Gửi duyệt ${x.code}`)); await tellApprovers(tx, me, x); return x.code; });
    return { message: `Đã gửi duyệt ${code}` };
  });
  app.post('/api/vouchers/:id/decide', approve, async (req) => {
    const id = idOf(req), { ok, note } = parse(DecideInput, req.body), { me } = sessionOf(req), self = await conf.get<boolean>('asset.selfApprove');
    const code = await db.transaction(async (tx) => {
      const x = await lock(tx, id, ['SENT'], 'duyệt'), lines = await linesOf(tx, id), { rows } = await checkLines(tx, me, x.kind, lines, id, 'asset.approve').catch((e: unknown) => { if (!ok && e instanceof AppError && e.status === 400) return { rows: new Map<number, AssetRow>() }; throw e; });
      if (x.createdBy === me.id && !me.isSuperAdmin && !self) throw new AppError(403, 'Bạn là người lập nên cần người khác duyệt'); const now = new Date(), rule = VOUCHERS[x.kind];
      if (ok) {
        const [to] = x.toUnitId ? await tx.select({ n: units.name }).from(units).where(eq(units.id, x.toUnitId)) : [], logs: Entry[] = [], dueKind = x.kind === 'CALIBRATE' ? 'CALIBRATE' as const : x.kind === 'MAINTAIN' || x.kind === 'REPAIRED' ? 'CARE' as const : null;
        const dues = new Map(dueKind ? (await tx.select().from(d).where(and(inArray(d.assetId, lines.map((l) => l.assetId)), eq(d.kind, dueKind)))).map((y) => [y.assetId, y]) : []);
        for (const l of lines) {
          const y = rows.get(l.assetId)!, change = effect(x, l, y as Movable), before: Record<string, unknown> = Object.fromEntries(Object.keys(change).map((k) => [k, y[k as keyof AssetRow] ?? null])), after: Record<string, unknown> = { ...change };
          await tx.update(a).set({ ...change, updatedAt: now }).where(eq(a.id, y.id));
          if (dueKind) {
            // Sửa xong chỉ dời lịch bảo dưỡng của máy đã có lịch; kiểm định mặc định 12 tháng một lần.
            const old = dues.get(y.id), every = old?.everyMonths || (dueKind === 'CALIBRATE' ? 12 : 0);
            if (old || x.kind !== 'REPAIRED') { const due = { everyMonths: old?.everyMonths ?? 0, lastOn: x.day, dueOn: every ? plusMonths(x.day, every) : old?.dueOn ?? null }; before.due = old ? { kind: dueKind, everyMonths: old.everyMonths, lastOn: old.lastOn, dueOn: old.dueOn } : { kind: dueKind }; after.due = { kind: dueKind, ...due }; await tx.insert(d).values({ assetId: y.id, kind: dueKind, ...due }).onConflictDoUpdate({ target: [d.assetId, d.kind], set: due }); }
          }
          await tx.update(vl).set({ before, after }).where(and(eq(vl.voucherId, id), eq(vl.assetId, y.id))); const { due: _x, ...b0 } = before, { due: _y, ...a0 } = after;
          logs.push({ area: 'asset', action: x.kind, entity: 'asset', entityId: y.id, unitId: x.toUnitId ?? y.unitId, summary: `${rule.label} ${x.code}${to ? `, giao ${to.n}` : ''}${l.note ? `. ${l.note}` : ''}`, before: b0, after: a0 });
        }
        await record(tx, req, ...logs); await syncCounts(tx, { assetIds: lines.map((l) => l.assetId) });
      }
      await tx.update(v).set({ state: ok ? 'DONE' : 'REJECTED', decision: note, decidedBy: me.id, decidedAt: now, updatedAt: now }).where(eq(v.id, id)); await record(tx, req, log(x, ok ? 'APPROVE' : 'REJECT', `${ok ? 'Duyệt' : 'Không duyệt'} ${rule.label} ${x.code}${note ? `. ${note}` : ''}`));
      await notify(tx, [x.createdBy], { area: 'asset', title: ok ? `Đã duyệt ${x.code}` : `${x.code} không được duyệt`, body: `${me.fullName}${note ? `: ${note}` : ''}`, link: link(id), urgent: !ok }, me.id);
      if (ok && x.toUnitId) await notify(tx, [x.toHolderId], { area: 'asset', title: `Bạn được giao ${lines.length} tài sản`, body: `${rule.label} ${x.code}`, link: link(id) }, me.id); return x.code;
    });
    return { message: ok ? `Đã duyệt ${code}` : `Đã trả lại ${code}` };
  });
  /** Huỷ chứng từ đã duyệt: trả hồ sơ về đúng như trước khi duyệt. */
  app.post('/api/vouchers/:id/undo', approve, async (req) => {
    const id = idOf(req), { reason } = parse(ReasonInput, req.body), { me } = sessionOf(req);
    const code = await db.transaction(async (tx) => {
      const x = await lock(tx, id, ['DONE'], 'huỷ'), lines = await linesOf(tx, id), rows = new Map((await tx.select().from(a).where(inArray(a.id, lines.map((l) => l.assetId))).orderBy(asc(a.id)).for('update')).map((y) => [y.id, y])), logs: Entry[] = [];
      for (const l of lines) {
        const y = rows.get(l.assetId)!; if (!canIn(me, 'asset.approve', y.unitId)) throw new AppError(403, `${y.code} ngoài phạm vi của bạn`); if (y.deletedAt) throw new AppError(409, `Hồ sơ ${y.code} đã bị xoá nên không huỷ được chứng từ này`);
        const [later] = await tx.select({ code: v.code }).from(vl).innerJoin(v, eq(v.id, vl.voucherId)).where(and(eq(vl.assetId, y.id), eq(v.state, 'DONE'), ne(v.id, id), or(gt(v.decidedAt, x.decidedAt!), and(eq(v.decidedAt, x.decidedAt!), gt(v.id, id))))).limit(1); if (later) throw new AppError(409, `${y.code} còn chứng từ ${later.code} duyệt sau đó. Hãy huỷ chứng từ ${later.code} trước.`);
        const [run] = await tx.select({ year: wr.year }).from(wl).innerJoin(wr, and(eq(wr.id, wl.runId), eq(wr.state, 'DONE'))).where(and(eq(wl.assetId, y.id), gt(wr.at, x.decidedAt!), sql`${wr.year} >= ${Number(x.day.slice(0, 4))}`)).limit(1); if (run) throw new AppError(409, `${y.code} đã chốt hao mòn năm ${run.year} sau chứng từ này. Hãy huỷ lần chốt đó trước.`);
        const { due: dueWas, ...was } = (l.before ?? {}) as Record<string, unknown> & { due?: { kind: t.DueKind; everyMonths?: number; lastOn: string | null; dueOn: string | null } }, { due: dueNow, ...now } = (l.after ?? {}) as Record<string, unknown> & { due?: { kind: t.DueKind; lastOn: string; dueOn: string | null } };
        for (const [k, val] of Object.entries(now)) if (JSON.stringify(y[k as keyof AssetRow] ?? null) !== JSON.stringify(val ?? null)) throw new AppError(409, `Hồ sơ ${y.code} đã được sửa sau khi duyệt nên không tự trả về được. Hãy lập chứng từ mới để điều chỉnh.`);
        if (Object.keys(was).length) await tx.update(a).set({ ...was, updatedAt: new Date() }).where(eq(a.id, y.id));
        if (dueWas && dueNow) { const only = and(eq(d.assetId, y.id), eq(d.kind, dueWas.kind), dueNow.dueOn ? eq(d.dueOn, dueNow.dueOn) : undefined); if (dueWas.everyMonths === undefined) await tx.delete(d).where(only); else await tx.update(d).set({ lastOn: dueWas.lastOn, dueOn: dueWas.dueOn }).where(only); }
        logs.push({ area: 'asset', action: 'UNDO', entity: 'asset', entityId: y.id, unitId: y.unitId, summary: `Huỷ ${VOUCHERS[x.kind].label} ${x.code}: ${reason}`, before: now, after: was });
      }
      await record(tx, req, ...logs, log(x, 'CANCEL', `Huỷ ${VOUCHERS[x.kind].label} ${x.code}: ${reason}`)); await syncCounts(tx, { assetIds: lines.map((l) => l.assetId) });
      await tx.update(v).set({ state: 'CANCELLED', decision: [x.decision, `Huỷ: ${reason}`].filter(Boolean).join('. '), updatedAt: new Date() }).where(eq(v.id, id)); await notify(tx, [x.createdBy], { area: 'asset', title: `${x.code} đã bị huỷ`, body: `${me.fullName}: ${reason}`, link: link(id), urgent: true }, me.id); return x.code;
    });
    return { message: `Đã huỷ ${code}. Hồ sơ tài sản trở về như trước.` };
  });
  app.delete('/api/vouchers/:id', edit, async (req) => {
    const id = idOf(req), { me } = sessionOf(req);
    const code = await db.transaction(async (tx) => { const x = await lock(tx, id, ['DRAFT', 'REJECTED'], 'xoá'); if (x.createdBy !== me.id && !canIn(me, 'asset.edit', null)) throw new AppError(403, 'Chỉ người lập xoá được chứng từ nháp này'); await tx.delete(v).where(eq(v.id, id)); await record(tx, req, log(x, 'DELETE', `Xoá nháp ${VOUCHERS[x.kind].label} ${x.code}`)); return x.code; });
    return { message: `Đã xoá ${code}` };
  });
}
