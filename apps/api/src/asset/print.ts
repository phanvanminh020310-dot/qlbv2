/** Bản in của phần tài sản: các bản in kiểm kê theo khung bảng tổng hợp, Excel kiểm kê, biên bản bàn giao, tem. */
import type { FastifyInstance } from 'fastify';
import { alias } from 'drizzle-orm/pg-core';
import { and, asc, between, eq, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { LabelInput, LineShow, gridQuery, type CountScope } from '@qlbs/contracts';
import { CONDITIONS, VOUCHERS, codeInTag, moneyWords, signatures, summarize, today, type CountedItem } from '@qlbs/rules';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { idOf } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { gridWhere } from '../lib/grid.ts';
import { can, canIn } from '../lib/reach.ts';
import { has } from '../lib/text.ts';
import { Canvas } from '../print/canvas.ts';
import { drawAside } from '../print/aside.ts';
import { sendFile, toDocx, toPdf } from '../print/pdf.ts';
import { dayText, docHead, headOf, pdfTable, signRow, type TableReport } from '../print/table.ts';
import type { Settings } from '../settings/service.ts';
import type { StocktakePrint } from './print-stocktake.ts';
import { FULL_NAME } from './columns.ts';
import { mustIn, seesMoney, treeOf, under } from './store.ts';
import { lineFilter, lineGrid, lineSaid } from './lines.ts';
import { fromUnit } from './vouchers.ts';

const { assets: a, assetBooks: b, assetGroups: g, assetModels: m, places: pl, units, people: p, suppliers: s, stocktakes: st, stocktakeLines: sl, vouchers: v, voucherLines: vl } = t;
export const RESULTS = { MATCH: 'Khớp', MOVED: 'Sai vị trí', WORN: 'Khác tình trạng', MISSING: 'Thiếu', EXTRA: 'Thừa', UNKNOWN: 'Chưa có hồ sơ', '': '' } as const;
const SETTLES = { MOVE: 'Điều chuyển', LOST: 'Báo mất', BROKEN: 'Báo hỏng', ACCEPT: 'Ghi nhận', '': '' } as const;
const vnDay = (d: Date | null) => today(d?.getTime() ?? Date.now());
const moment = (d: Date | null) => (d ? d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
/** Câu phạm vi viết đúng như trên bản in cũ. */
async function printScope(db: Db, x: CountScope) {
  const names = async (y: typeof units | typeof b | typeof g | typeof pl, ids: number[]) => { if (!ids.length) return ''; const l = new Map((await db.select({ id: y.id, n: y.name }).from(y).where(inArray(y.id, ids))).map((r) => [r.id, r.n])); return ids.map((i) => l.get(i) ?? `#${i}`).join(', '); };
  const [bn, un, pn, gn] = await Promise.all([names(b, x.bookIds), names(units, x.unitIds), names(pl, x.placeIds), names(g, x.groupIds)]);
  return [bn, un ? un + (x.store ? ' + kho' : '') : x.store ? 'Toàn viện' : 'Toàn viện (không gồm kho)', pn && `Vị trí: ${pn}`, gn && `Loại: ${gn}`].filter(Boolean).join(' · ');
}
/** Ba bản in cùng một khung: `summary` gộp theo mẫu máy, `minutes` mỗi tài sản một dòng, thêm `diff=1` thì chỉ dòng chênh lệch. `as=xlsx` ra Excel, có trang cả đợt rồi từng khoa. */
const PrintQuery = z.object({ what: z.enum(['summary', 'minutes', 'xlsx']), as: z.enum(['pdf', 'xlsx']).default('pdf'), diff: z.enum(['0', '1']).default('0'), /** Khoa cần in, cách nhau dấu phẩy; 0 là trong kho. Mỗi khoa một bảng. Trống là cả đợt. */ units: z.string().regex(/^(\d+(,\d+)*)?$/).default(''),
  /** Phần đang lọc trên bảng dòng kiểm kê; có thì bản in và Excel chỉ gồm đúng phần đó. */ q: z.string().trim().max(100).default(''), show: LineShow.default('ALL'), unitId: z.coerce.number().int().min(0).optional(), ...gridQuery });
const VoucherPrint = z.object({ as: z.enum(['pdf', 'docx']).default('pdf') });

export function registerAssetPrint(app: FastifyInstance, db: Db, conf: Settings) {
  const see = { preHandler: need('asset.view', 'asset.count') }, bu = alias(units, 'bu'), au = alias(units, 'au'), bp = alias(pl, 'bp'), ap = alias(pl, 'ap'), who = alias(p, 'who');
  app.get('/api/stocktakes/:id/print', see, async (req, reply) => {
    const id = idOf(req), q = parse(PrintQuery, req.query), { me } = sessionOf(req), [x] = await db.select().from(st).where(eq(st.id, id)); if (!x || !(can(me, 'asset.view') || can(me, 'asset.count'))) throw new AppError(404, 'Không tìm thấy đợt kiểm kê này');
    if (!seesMoney(me)) throw new AppError(403, 'Cần quyền ghi sổ, duyệt hoặc kế toán để in kết quả kiểm kê'); if (x.state === 'DRAFT') throw new AppError(409, 'Đợt này chưa chốt sổ nên chưa có gì để in');
    const xlsx = q.as === 'xlsx' || q.what === 'xlsx', pick = q.units ? [...new Set(q.units.split(',').map(Number))] : q.unitId !== undefined ? [q.unitId] : [], reach = me.access['asset.view']; const lim = reach === 'ALL' ? null : reach ?? [];
    if (lim && !(canIn(me, 'asset.edit', null) || canIn(me, 'asset.approve', null) || canIn(me, 'asset.finance', null)) && (!pick.length || pick.some((u) => !u || !lim.includes(u)))) throw new AppError(403, 'Bạn chỉ in được cho khoa trong phạm vi của mình. Hãy chọn khoa.');
    // Dòng trên sổ lọc theo khoa trên sổ; tài sản thừa lọc theo nơi quét thấy.
    const home = sql`case when ${sl.expected} then ${sl.bookUnitId} else ${sl.unitId} end`, ofUnits = (col: typeof home | typeof a.unitId) => (pick.length ? or(pick.some(Boolean) ? sql`${col} in (${sql.join(pick.filter(Boolean).map((u) => sql`${u}`), sql`, `)})` : undefined, pick.includes(0) ? sql`${col} is null` : undefined) : undefined);
    const grid = await lineGrid(db, me, true, true), said = lineSaid(q, grid.defs), ask = { q: q.q, show: q.show, filter: q.filter }, fits = said ? lineFilter(ask, grid.cols) : undefined;
    const rows = await db.select({ l: sl, x: a, full: FULL_NAME, m, g: { code: g.code, name: g.name }, bu: bu.name, au: au.name, bp: bp.name, ap: ap.name, by: who.fullName }).from(sl).leftJoin(a, eq(a.id, sl.assetId)).leftJoin(m, eq(m.id, a.modelId)).leftJoin(g, eq(g.id, a.groupId)).leftJoin(bu, eq(bu.id, sl.bookUnitId)).leftJoin(au, eq(au.id, sl.unitId)).leftJoin(bp, eq(bp.id, sl.bookPlaceId)).leftJoin(ap, eq(ap.id, sl.placeId)).leftJoin(who, eq(who.id, sl.by))
      .where(and(eq(sl.stocktakeId, id), ofUnits(home), fits)).orderBy(sql`case ${sl.result} when 'MISSING' then 0 when 'UNKNOWN' then 1 when 'EXTRA' then 2 when 'MOVED' then 3 when 'WORN' then 4 when '' then 5 else 6 end`, sql`${bu.name} collate "C"`, sql`coalesce(${a.code}, ${sl.code}) collate "C"`);
    const live = rows.filter((r) => r.l.sync !== 'DELETED' && r.l.sync !== 'OUT'), cut = { deleted: rows.filter((r) => r.l.sync === 'DELETED').length, out: rows.filter((r) => r.l.sync === 'OUT').length }, full = headOf(await conf.all()), head = (await conf.get<boolean>('print.stocktakeHead')) ? full : { ...full, parent: '', place: '' }, day = vnDay(x.startedAt), year = `${day.slice(0, 4)}-01-01`, scope = await printScope(db, x.scope), people = new Map((await db.select({ id: p.id, n: p.fullName }).from(p).where(inArray(p.id, [x.createdBy ?? 0, x.approvedBy ?? 0]))).map((r) => [r.id, r.n])), maker = people.get(x.createdBy ?? 0) ?? '', boss = people.get(x.approvedBy ?? 0) || head.director;
    const codeOf = (r: (typeof rows)[number]) => (r.l.sync === 'DELETED' && r.l.code ? r.l.code : r.x?.code ?? r.l.code), nameOf = (r: (typeof rows)[number]) => (r.x ? r.full : ''), placeText = `${head.place ? `${head.place}, ngày` : 'Ngày'} ${day.slice(8)} tháng ${day.slice(5, 7)} năm ${day.slice(0, 4)}`;

    const each = q.what === 'minutes', diff = each && q.diff === '1', at = (u: string | null, y: string | null, store = 'Kho') => [u ?? store, y].filter(Boolean).join(', ');
    const what = (y: typeof a.$inferSelect | null, md: typeof m.$inferSelect | null, gr: { code: string; name: string } | null) => ({ modelId: md?.id ?? null, modelCode: md?.code ?? '', modelName: md?.name ?? '', modelGroup: md?.section ?? '', modelPrice: md?.price ?? 0, groupCode: gr?.code ?? '', groupName: gr?.name ?? '', name: y?.name ?? '', unit: y?.unitName ?? '', qty: y?.quantity ?? 1 });
    const own = (code: string, serial: string | undefined, spot: string, note: (string | false | null | undefined)[], cost: number, qty = 1) => (each ? { own: { code, detail: [serial && `SN ${serial}`, spot].filter(Boolean).join('. '), note: note.filter(Boolean).join('; '), price: Math.round(cost / Math.max(1, qty)) } } : {});
    const gs = x.scope.groupIds.length ? under(x.scope.groupIds, await treeOf(db, g)) : [], /* Tài sản đã rời sổ không có kết quả kiểm, nên đang lọc theo kết quả thì không có chúng. */ away = q.show === 'ALL' && Object.keys(q.filter ?? {}).every((k) => k in grid.gone), word = codeInTag(q.q), gone = diff || !away ? [] : await db.selectDistinctOn([a.id], { x: a, full: FULL_NAME, m, g: { code: g.code, name: g.name }, kind: v.kind, voucher: v.code, u: units.name, pl: pl.name }).from(vl).innerJoin(v, eq(v.id, vl.voucherId)).innerJoin(a, eq(a.id, vl.assetId)).leftJoin(m, eq(m.id, a.modelId)).leftJoin(g, eq(g.id, a.groupId)).leftJoin(units, eq(units.id, a.unitId)).leftJoin(pl, eq(pl.id, a.placeId))
      .where(and(eq(v.state, 'DONE'), inArray(v.kind, ['RETIRE', 'LOSE']), between(v.day, year, day), sql`not exists (select 1 from stocktake_lines z where z.stocktake_id = ${id} and z.asset_id = ${a.id})`, x.scope.bookIds.length ? inArray(a.bookId, x.scope.bookIds) : undefined, x.scope.unitIds.length ? inArray(a.unitId, x.scope.unitIds) : undefined, gs.length ? inArray(a.groupId, gs) : undefined, ofUnits(a.unitId), word ? has(a.search, word) : undefined, gridWhere(grid.gone, q.filter))).orderBy(asc(a.id));
    const books = x.scope.bookIds.length === 1 ? await db.select().from(b).where(eq(b.id, x.scope.bookIds[0]!)) : [], label = books[0] ? (books[0].shortName || books[0].name).trim() : '', named = label ? `${/^(tài sản|trang bị|thiết bị)/i.test(label) ? '' : 'TRANG BỊ '}${label.toUpperCase()}` : 'TÀI SẢN';
    const homeOf = (r: (typeof rows)[number]) => (r.l.expected ? r.l.bookUnitId : r.l.unitId), split = pick.length || !xlsx ? pick : [...new Set([...rows.map(homeOf), ...gone.map((r) => r.x.unitId)].map((u) => u ?? 0))];
    const picked = split.some(Boolean) ? (await db.select({ id: units.id, n: units.name }).from(units).where(inArray(units.id, split)).orderBy(asc(units.sortOrder), asc(units.name))).map((r) => ({ id: r.id as number | null, n: r.n })) : []; if (split.includes(0)) picked.push({ id: null, n: 'Kho / chưa cấp phát' });
    /** Bảng tổng hợp gọi tên dòng theo tài sản vào đợt trước nhất. */
    const byId = [...rows].sort((y, z) => y.l.id - z.l.id), signs = signatures(x.committee, maker, boss);
    const inTake = (r: (typeof rows)[number]) => r.l.sync !== 'DELETED' && r.l.sync !== 'OUT', [begun] = await db.select({ id: sl.id }).from(sl).where(and(eq(sl.stocktakeId, id), ne(sl.state, 'WAIT'), notInArray(sl.sync, ['DELETED', 'OUT']))).limit(1);
    const table = (only: { id: number | null; n: string } | null): StocktakePrint => {
      const mine = only ? byId.filter((r) => homeOf(r) === only.id) : byId, on = mine.filter(inTake), /* Tính theo cả đợt để cộng bảng các khoa luôn bằng bảng toàn viện. */ byBook = !diff && !begun && on.length > 0, extra = (r: (typeof rows)[number]) => r.l.result === 'EXTRA' || r.l.result === 'UNKNOWN';
      const sum = summarize(on.filter((r) => !diff || !['', 'MATCH'].includes(r.l.result)).map((r): CountedItem => ({ ...what(r.x, r.m, r.g), ...(each && r.x ? { name: r.full } : {}), cost: r.l.bookCost || (r.x?.cost ?? 0), expected: r.l.expected, found: r.l.state === 'SEEN', result: r.l.result, added: !!r.x?.gotOn && r.x.gotOn >= year && r.x.gotOn <= day, condition: r.l.condition, bookCondition: r.l.bookCondition, grade: r.x?.grade ?? null, bookStatus: r.l.bookStatus, settle: r.l.settle,
        ...own(codeOf(r), r.x?.serial, r.l.expected ? at(only ? '' : r.bu, r.bp) : '', [r.l.result === '' ? 'Chưa kiểm' : r.l.result === 'MOVED' ? `Sai vị trí, thấy ở ${at(r.au, r.ap)}` : extra(r) ? `${RESULTS[r.l.result as 'EXTRA']}, thấy ở ${at(r.au, r.ap)}` : r.l.result !== 'MATCH' && r.l.result !== 'WORN' && RESULTS[r.l.result], r.l.condition && (r.l.result === 'WORN' || r.l.condition !== r.l.bookCondition) && `${r.l.result === 'WORN' ? 'Khác tình trạng' : 'Tình trạng'}: ${CONDITIONS[r.l.condition].toLowerCase()}`, r.l.sync === 'ADDED' && 'Bổ sung trong đợt', r.l.note], r.l.bookCost || (r.x?.cost ?? 0), r.x?.quantity) })),
      gone.filter((r) => !only || r.x.unitId === only.id).map((r) => ({ ...what(r.x, r.m, r.g), ...(each ? { name: r.full } : {}), ...own(r.x.code, r.x.serial, at(only ? '' : r.u, r.pl), [`${r.kind === 'LOSE' ? 'Báo mất' : 'Thanh lý'}, ${r.voucher}`], r.x.cost, r.x.quantity) })), byBook);
      return {
        parentOrgName: head.parent, hospitalName: head.hospital, title: `${diff ? 'BIÊN BẢN KIỂM KÊ CHÊNH LỆCH' : each ? 'BIÊN BẢN KIỂM KÊ CHI TIẾT' : 'BẢNG TỔNG HỢP KIỂM KÊ'} ${named}`, subtitle: `${x.name} (${x.code})${only ? ` — ${only.n}` : ''}`, scopeText: [scope, only && `Khoa in: ${only.n}`, said && `Lọc: ${said}`, each && x.decisionNo && `Căn cứ: ${x.decisionNo}`].filter(Boolean).join(' · '), snapshotDate: day, placeDateText: placeText, draft: x.state !== 'DONE', valueByBook: byBook, ...sum, signatures: signs,
        ...(each ? { detail: true, conclusion: x.conclusion } : {}), ...(said ? { emptyText: 'Không có tài sản nào khớp phần đang lọc' } : diff ? { emptyText: 'Không có tài sản chênh lệch' } : {}),
      };
    };
    /** Hai trang số liệu kèm bản Excel chi tiết, để lọc và tra ai kiểm, lúc nào. */
    const lists = (): { name: string; report: TableReport }[] => {
      const note = `${x.code} ${x.name}. Phạm vi: ${scope}. Chốt sổ: ${moment(x.startedAt)}${said ? `. Lọc: ${said}` : ''}${cut.deleted || cut.out ? `. Không tính vào tổng: hồ sơ đã xoá trong đợt ${cut.deleted}, ngoài phạm vi trong đợt ${cut.out}` : ''}`, by = new Map<string, Record<string, number>>(), COLS = ['book', 'checked', 'seen', 'missing', 'moved', 'worn', 'extra', 'cost'] as const;
      for (const r of live) { const k = (r.l.expected ? r.bu : r.au) ?? 'Trong kho', y = by.get(k) ?? Object.fromEntries(COLS.map((c) => [c, 0])); by.set(k, y); const add = (c: (typeof COLS)[number], n: number) => { y[c]! += n; }; if (r.l.expected) { add('book', 1); add('cost', r.l.bookCost); if (r.l.state !== 'WAIT') add('checked', 1); } if (r.l.state === 'SEEN') add('seen', 1); if (r.l.result === 'MISSING') add('missing', 1); if (r.l.result === 'MOVED') add('moved', 1); if (r.l.result === 'WORN') add('worn', 1); if (r.l.result === 'EXTRA' || r.l.result === 'UNKNOWN') add('extra', 1); }
      const list = [...by].sort((y, z) => y[0].localeCompare(z[0], 'vi')).map(([unit, y]) => ({ unit, ...y })), total = Object.fromEntries(COLS.map((c) => [c, list.reduce((n, y) => n + ((y as unknown as Record<string, number>)[c] ?? 0), 0)]));
      const byUnit: TableReport = { title: 'Kết quả kiểm kê theo khoa', note, rows: list, total, columns: [{ key: 'unit', label: 'Khoa, phòng', type: 'text', width: 34 }, ...([['book', 'Theo sổ'], ['checked', 'Đã kiểm'], ['seen', 'Có mặt'], ['missing', 'Thiếu'], ['moved', 'Sai vị trí'], ['worn', 'Khác tình trạng'], ['extra', 'Thừa']] as const).map(([key, label]) => ({ key, label, type: 'number' as const, width: 11 })), { key: 'cost', label: 'Nguyên giá theo sổ', type: 'money', width: 18 }] };
      const all: TableReport = { title: 'Chi tiết kiểm kê', note, total: {}, columns: [['stt', 'STT', 6, 'number'], ['code', 'Mã tài sản', 18], ['name', 'Tên tài sản', 34], ['serial', 'Số máy', 20], ['bookUnit', 'Khoa theo sổ', 24], ['bookPlace', 'Vị trí theo sổ', 20], ['bookCond', 'Tình trạng theo sổ', 13], ['cost', 'Nguyên giá', 15, 'money'], ['left', 'Giá trị còn lại', 15, 'money'], ['state', 'Kiểm', 11], ['unit', 'Khoa thực tế', 24], ['place', 'Vị trí thực tế', 20], ['cond', 'Tình trạng thực tế', 13], ['result', 'Kết quả', 15], ['by', 'Người kiểm', 20], ['at', 'Lúc', 17], ['settle', 'Xử lý', 13], ['note', 'Ghi chú', 28]].map(([key, label, width, type]) => ({ key: String(key), label: String(label), width: Number(width), type: (type ?? 'text') as 'text' })),
        rows: live.map((r, i) => ({ stt: i + 1, code: codeOf(r), name: nameOf(r), serial: r.x?.serial, bookUnit: r.l.expected ? r.bu ?? 'Trong kho' : '', bookPlace: r.bp, bookCond: r.l.bookCondition && CONDITIONS[r.l.bookCondition], cost: r.l.bookCost, left: r.l.bookLeft, state: { WAIT: 'Chưa kiểm', SEEN: 'Có', ABSENT: 'Không thấy' }[r.l.state], unit: r.l.state === 'SEEN' ? r.au ?? 'Trong kho' : '', place: r.ap, cond: r.l.condition && CONDITIONS[r.l.condition], result: RESULTS[r.l.result], by: r.by, at: moment(r.l.at), settle: SETTLES[r.l.settle], note: r.l.note })) };
      return [{ name: 'Số liệu theo khoa', report: byUnit }, { name: 'Danh sách để lọc', report: all }];
    };
    const file = `${diff ? 'Kiểm kê chênh lệch' : each ? 'Kiểm kê chi tiết' : 'Tổng hợp kiểm kê'} ${x.code}${pick.length ? ' theo khoa' : ''}${said ? ' phần đang lọc' : ''}`, size = (l: StocktakePrint[]) => l.reduce((n, y) => n + y.sections.reduce((k, c) => k + c.rows.length + 1, 0), 0);
    if (xlsx) {
      const parts = picked.map((u) => ({ name: u.n, page: table(u) })), pages = pick.length ? parts : [{ name: x.scope.unitIds.length ? 'Cả đợt' : 'Toàn viện', page: table(null) }, ...parts.filter((y) => y.page.sections.length)];
      return sendFile(reply, 'xlsx', file, await drawAside('stocktakeXlsx', size(pages.map((y) => y.page)), pages, each && !diff ? lists() : [], head));
    }
    const [one, ...more] = picked.length ? picked.map(table) : [table(null)]; return sendFile(reply, 'pdf', file, await drawAside('stocktake', size([one!, ...more]), one!, ...more));
  });

  /** Biên bản theo chứng từ. Có nơi nhận thì là biên bản bàn giao, có hai bên ký. */
  app.get('/api/vouchers/:id/print', { preHandler: need('asset.view') }, async (req, reply) => {
    const id = idOf(req), { as } = parse(VoucherPrint, req.query), { me } = sessionOf(req), money = seesMoney(me), maker = alias(p, 'maker'), boss = alias(p, 'boss');
    const [x] = await db.select({ v, unit: units.name, place: pl.name, holder: p.fullName, supplier: s.name, maker: maker.fullName, boss: boss.fullName }).from(v).leftJoin(units, eq(units.id, v.toUnitId)).leftJoin(pl, eq(pl.id, v.toPlaceId)).leftJoin(p, eq(p.id, v.toHolderId)).leftJoin(s, eq(s.id, v.supplierId)).leftJoin(maker, eq(maker.id, v.createdBy)).leftJoin(boss, eq(boss.id, v.decidedBy)).where(eq(v.id, id)); if (!x) throw new AppError(404, 'Không tìm thấy chứng từ này');
    const lines = await db.select({ l: vl, x: a, full: FULL_NAME, unit: units.name, from: fromUnit }).from(vl).innerJoin(a, eq(a.id, vl.assetId)).leftJoin(units, sql`${units.id} = ${fromUnit}`).where(eq(vl.voucherId, id)).orderBy(asc(vl.position));
    if (!lines.some((l) => canIn(me, 'asset.view', l.x.unitId) || canIn(me, 'asset.view', l.from)) && !(x.v.toUnitId && canIn(me, 'asset.view', x.v.toUnitId)) && x.v.createdBy !== me.id) throw new AppError(403, 'Chứng từ này ngoài phạm vi của bạn');
    const rule = VOUCHERS[x.v.kind], h = headOf(await conf.all()), give = x.v.kind === 'ISSUE' || x.v.kind === 'TRANSFER' || x.v.kind === 'RETURN' || x.v.kind === 'RECEIVE', from = [...new Set(lines.map((l) => l.unit ?? 'Kho'))], to = x.unit ?? (x.v.kind === 'RETURN' ? 'Kho' : ''), showMoney = money && (rule.amount ? true : give), of = (l: (typeof lines)[number]) => (rule.amount ? l.l.amount : l.x.cost), total = lines.reduce((n, l) => n + of(l), 0);
    const table: Pick<TableReport, 'columns' | 'rows' | 'total'> = { columns: [{ key: 'n', label: 'TT', type: 'number', width: 4 }, { key: 'code', label: 'Mã tài sản', type: 'text', width: 15, keep: true }, { key: 'name', label: 'Tên, quy cách', type: 'text', width: 25 }, { key: 'serial', label: 'Số máy', type: 'text', width: 13 }, { key: 'unit', label: 'ĐVT', type: 'text', width: 6 }, { key: 'qty', label: 'SL', type: 'number', width: 5 }, { key: 'cond', label: 'Tình trạng', type: 'text', width: 12 }, ...(showMoney ? [{ key: 'cost', label: rule.amount ?? 'Nguyên giá', type: 'money' as const, width: 13 }] : []), { key: 'note', label: 'Ghi chú', type: 'text', width: 14 }],
      rows: lines.map((l, i) => ({ n: i + 1, code: l.x.code, name: l.full, serial: l.x.serial, unit: l.x.unitName, qty: l.x.quantity, cond: CONDITIONS[l.l.condition ?? l.x.condition], cost: of(l) || null, note: l.l.note })), total: { qty: lines.reduce((n, l) => n + l.x.quantity, 0), ...(showMoney ? { cost: total } : {}) } };
    const facts = [give && ['Bên giao', from.join(', ')], give && to && ['Bên nhận', [to, x.place, x.holder].filter(Boolean).join(', ')], !give && ['Đơn vị sử dụng', from.join(', ')], x.supplier && [rule.supplier ?? 'Nhà cung cấp', x.supplier], x.v.decisionNo && ['Căn cứ', x.v.decisionNo], x.v.reason && ['Lý do', x.v.reason]].filter((y): y is string[] => !!y);
    const doc = { pageSize: 'A4', pageMargins: [42, 34, 34, 40], defaultStyle: { font: 'TimesNewRoman', fontSize: 12.5 }, info: { title: `${rule.label} ${x.v.code}` }, footer: (n: number, all: number) => ({ text: `${x.v.code}, trang ${n}/${all}`, alignment: 'center', fontSize: 9, margin: [0, 10, 0, 0] }), content: [
      docHead(h), { text: dayText(h, x.v.day), italics: true, alignment: 'right', margin: [0, 8, 0, 0] }, { text: give ? 'BIÊN BẢN BÀN GIAO TÀI SẢN' : `PHIẾU ${rule.label.toUpperCase()} TÀI SẢN`, bold: true, fontSize: 16, alignment: 'center', margin: [0, 10, 0, 0] }, { text: `Số: ${x.v.code}${x.v.state === 'DONE' ? '' : ' (chưa duyệt)'}`, alignment: 'center', margin: [0, 0, 0, 10] },
      ...facts.map(([k, y]) => ({ text: [{ text: `${k}: `, bold: true }, y], margin: [0, 0, 0, 3] })), { ...pdfTable(table, 519, 10.5), margin: [0, 6, 0, 6] }, ...(showMoney && total ? [{ text: [{ text: 'Bằng chữ: ', bold: true }, `${moneyWords(Math.round(total))}${Number.isInteger(total) ? '' : ' (đã làm tròn)'}.`], margin: [0, 0, 0, 3] }] : []), ...(x.v.note ? [{ text: [{ text: 'Ghi chú: ', bold: true }, x.v.note] }] : []),
      ...(give ? [{ text: 'Hai bên đã kiểm tra, giao nhận đủ số lượng và đúng tình trạng ghi trên. Biên bản lập thành hai bản, mỗi bên giữ một bản.', margin: [0, 6, 0, 0] }] : []), signRow(give ? [{ title: 'Người lập', name: x.maker ?? '' }, { title: 'Bên giao' }, { title: 'Bên nhận', name: x.holder ?? '' }, { title: 'Người duyệt', name: x.boss ?? '' }] : [{ title: 'Người lập', name: x.maker ?? '' }, { title: 'Đơn vị sử dụng' }, { title: 'Người duyệt', name: x.boss ?? '' }])] };
    return sendFile(reply, as, `${rule.label} ${x.v.code}`, as === 'pdf' ? await toPdf(doc) : await toDocx(doc, h.hospital));
  });

  /** Tem QR. Mã trong QR là mã tài sản nên tem dùng được mãi dù đổi địa chỉ phần mềm. */
  app.post('/api/assets/labels', { preHandler: need('asset.edit') }, async (req, reply) => {
    const q = parse(LabelInput, req.body), { me } = sessionOf(req), found = new Map((await db.select({ x: a, full: FULL_NAME, unit: units.name }).from(a).leftJoin(units, eq(units.id, a.unitId)).where(and(inArray(a.id, q.ids), isNull(a.deletedAt)))).map((r) => [r.x.id, r])), list = [...new Set(q.ids)].map((i) => found.get(i)).filter((r) => !!r); if (!list.length) throw new AppError(404, 'Các tài sản đã chọn không còn'); for (const r of list) mustIn(me, 'asset.view', r.x);
    const owner = headOf(await conf.all()).hospital, w = q.width, h = q.height, tags = list.flatMap((r) => Array.from({ length: q.copies }, () => r)), sheet = q.layout === 'A4', cols = sheet ? Math.max(1, Math.floor(200 / w)) : 1, lines = sheet ? Math.max(1, Math.floor(285 / h)) : 1, per = cols * lines, skip = sheet ? q.skip % per : 0, left = sheet ? (210 - cols * w) / 2 : 0, top = sheet ? (297 - lines * h) / 2 : 0;
    const pdf = await Canvas.open(sheet ? 210 : w, sheet ? 297 : h, `Tem ${tags.length} tài sản`), pad = Math.max(1, h * 0.05), band = h * 0.14, side = Math.min(h - band - pad * 2.4, w * 0.42), k = h / 30;
    tags.forEach((r, i) => {
      const at = i + skip, cell = at % per; if (i && !cell) pdf.page(); const x = left + (cell % cols) * w, y = top + Math.floor(cell / cols) * h, tx = x + pad * 2.2 + side, tw = w - side - pad * 3.2, y0 = y + pad + band, room = h - band - pad * 2;
      if (sheet) for (const [a1, b1, c1, d1] of [[x, y, x + w, y], [x, y + h, x + w, y + h], [x, y, x, y + h], [x + w, y, x + w, y + h]] as const) pdf.line(a1, b1, c1, d1, 0.05, '#cbd5e1');
      pdf.put(x + pad, y + pad * 0.6, w - pad * 2, band, owner, { size: 6.4 * k, bold: true, align: 'center', upper: true, middle: true, line: 1.1 }); pdf.line(x + pad, y0 - pad * 0.1, x + w - pad, y0 - pad * 0.1, 0.15); pdf.qr(x + pad, y0 + pad * 0.4, side, r.x.code);
      pdf.put(tx, y0 + pad * 0.3, tw, room * 0.23, r.x.code, { size: 9 * k, bold: true, line: 1.1 }); pdf.put(tx, y0 + pad * 0.3 + room * 0.23, tw, room * 0.38, r.full, { size: 7.4 * k, line: 1.12 }); pdf.put(tx, y0 + pad * 0.3 + room * 0.61, tw, room * 0.18, r.unit ?? '', { size: 6 * k, italic: true, line: 1.12 }); pdf.put(tx, y0 + pad * 0.3 + room * 0.79, tw, room * 0.18, [r.x.hostname, r.x.serial && `SN ${r.x.serial}`].filter(Boolean).join('  '), { size: 5.8 * k, line: 1.12 });
    });
    return sendFile(reply, 'pdf', `Tem ${tags.length} tài sản`, await pdf.done());
  });
}
