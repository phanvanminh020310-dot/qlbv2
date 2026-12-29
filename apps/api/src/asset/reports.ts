/** Báo cáo, xuất và nhập Excel, nhắc hạn hằng ngày của phần tài sản. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, eq, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { AssetInput, AssetQuery, NewAssetInput, ReportQuery, gridQuery, type AssetReport, type ImportResult, type Me } from '@qlbs/contracts';
import { CONDITIONS, STATUSES, TRACKED, addDays, applyGrid, attachedColumns, cellOf, dayOfTime, filterText, isDay, isNumber, today, type AssetStatus, type Condition, type GridFilter } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import { within } from '../lib/reach.ts';
import { cellText } from '../lib/sheet.ts';
import { plain } from '../lib/text.ts';
import { drawAside } from '../print/aside.ts';
import { sendFile } from '../print/pdf.ts';
import { headOf, tableXlsx, type Cell, type Column, gridReport } from '../print/table.ts';
import type { Settings } from '../settings/service.ts';
import { GONE, assetCells, assetOrder, assetRows, assetWhere, createAssets, toItem, updateAsset } from './assets.ts';
import { FULL_NAME, assetColumns } from './columns.ts';
import { bookById, seesMoney, syncCounts } from './store.ts';

const { assets: a, assetBooks: b, assetGroups: g, assetModels: m, places: pl, units, people: p, catalogItems: c, suppliers: s, assetDues: d, wearLines: wl, wearRuns: wr } = t;
const DUES = { CARE: 'Bảo dưỡng', CALIBRATE: 'Kiểm định', WARRANTY: 'Hết bảo hành', LICENSE: 'Hết bản quyền' } as const;
const col = (key: string, label: string, width: number, type: Column['type'] = 'text'): Column => ({ key, label, width, type, keep: key === 'code' });
const add = (rows: Record<string, Cell>[], keys: string[]) => Object.fromEntries(keys.map((k) => [k, rows.reduce((n, r) => n + Number(r[k] ?? 0), 0)]));
const viDay = (day: string) => day.split('-').reverse().join('/');
/** Ngày rời sổ: ngày chứng từ thanh lý hoặc báo mất đã duyệt. */
const gone = sql<string | null>`(select min(v.day)::text from voucher_lines l join vouchers v on v.id = l.voucher_id and v.state = 'DONE' and v.kind in ('RETIRE', 'LOSE') where l.asset_id = assets.id)`, came = sql<string>`coalesce(${a.gotOn}, ${a.usedOn}, ${a.createdAt}::date)`;

/** Gắn mọi ô của hồ sơ vào báo cáo từng thiết bị thành các cột ẩn sẵn. `ids` là tài sản của từng dòng, cùng thứ tự. */
async function withAssets(db: Db, me: Me, r: AssetReport, ids: number[], skip: string[]): Promise<AssetReport> {
  const { defs, specs } = await assetColumns(db, me), more = attachedColumns(r.columns as never, defs, skip), has = await assetCells(db, me, ids, specs);
  const cell = (asset: object, c: (typeof more)[number]): string | number | null => { const v = cellOf({ asset }, c.key); return v === null || v === undefined ? null : c.labels ? c.labels[String(v)] ?? String(v) : c.type === 'time' ? dayOfTime(String(v)) : c.type === 'year' ? String(v) : Array.isArray(v) ? v.join(', ') : v; };
  return { ...r, rows: r.rows.map((x, i) => { const y = has.get(ids[i]!); return y ? { ...x, ...Object.fromEntries(more.flatMap((c) => { const v = cell(y, c); return v === null || v === '' ? [] : [[c.key, v]]; })) } : x; }),
    columns: [...r.columns, ...more.map((c) => ({ key: c.key, label: c.label, type: isDay(c.type) ? 'date' as const : c.type !== 'year' && isNumber(c.type) ? c.type as 'number' | 'money' : 'text' as const, width: Math.max(9, Math.round(c.width / 7.6)), off: true, group: c.group }))] };
}
export interface ReportView { filter?: GridFilter; order?: string; /** Các cột đang hiện, cách nhau dấu phẩy. Trống là các cột sẵn có. */ cols?: string }
/** Cắt báo cáo theo đúng phần đang xem: lọc, xếp, bỏ cột ẩn, cộng lại. Quy tắc lọc là quy tắc của bảng trên màn hình. */
export function viewReport(r: AssetReport, v: ReportView): AssetReport {
  if (Object.keys(v.filter ?? {}).some((k) => !r.columns.some((c) => c.key === k))) throw new AppError(400, 'Có cột lọc không còn dùng. Hãy bỏ lọc rồi thử lại.');
  const said = filterText(r.columns, v.filter), rows = said || v.order ? applyGrid(r.rows, r.columns, v.filter, v.order, (x, k) => x[k]).map((x, i) => ('stt' in x ? { ...x, stt: i + 1 } : x)) : r.rows;
  const seen = (v.cols ?? '').split(',').flatMap((k) => r.columns.find((c) => c.key === k) ?? []), columns = seen.length ? seen : r.columns.filter((c) => !c.off), keys = Object.keys(r.total).filter((k) => columns.some((c) => c.key === k));
  return { title: r.title, note: said ? `${r.note}. Lọc: ${said}` : r.note, columns, rows: rows.map((x) => Object.fromEntries(columns.map((c) => [c.key, x[c.key] ?? null]))), total: said ? add(rows, keys) : Object.fromEntries(keys.map((k) => [k, r.total[k]!])) };
}

export async function buildReport(db: Db, me: Me, q: ReportQuery): Promise<AssetReport> {
  const span = `Từ ${viDay(q.from)} đến ${viDay(q.to)}`, now = `Số liệu lúc lập, ngày ${viDay(today())}`, [bookName] = q.bookId ? await db.select({ n: b.name }).from(b).where(eq(b.id, q.bookId)) : [], [unitName] = q.unitId ? await db.select({ n: units.name }).from(units).where(eq(units.id, q.unitId)) : [], where = [bookName?.n, unitName?.n ?? (q.unitId === 0 ? 'Trong kho' : '')].filter(Boolean).join(', '), note = (x: string) => [x, where].filter(Boolean).join('. ');
  const base = and(isNull(a.deletedAt), within(me.access['asset.view'], a.unitId), q.bookId ? eq(a.bookId, q.bookId) : undefined, q.unitId === undefined ? undefined : q.unitId ? eq(a.unitId, q.unitId) : isNull(a.unitId)), live = and(base, inArray(a.status, TRACKED)), n = sql<number>`count(*)`.mapWith(Number), sum = (x: typeof a.cost | typeof a.worn) => sql<number>`coalesce(sum(${x}), 0)`.mapWith(Number), of = (l: AssetStatus[]) => sql<number>`count(*) filter (where ${inArray(a.status, l)})`.mapWith(Number);
  const totals = [col('count', 'Số tài sản', 10, 'number'), col('used', 'Đang dùng', 10, 'number'), col('repair', 'Hỏng, sửa', 10, 'number'), col('idle', 'Kho, niêm cất, chờ thanh lý', 13, 'number'), col('cost', 'Nguyên giá', 17, 'money'), col('worn', 'Hao mòn luỹ kế', 17, 'money'), col('left', 'Giá trị còn lại', 17, 'money')], counts = { count: n, used: of(['USED']), repair: of(['BROKEN', 'REPAIR']), idle: of(['STORED', 'SEALED', 'RETIRING']), cost: sum(a.cost), worn: sum(a.worn) }, KEYS = totals.map((x) => x.key);
  const full = <T extends { cost: number; worn: number }>(l: T[]) => l.map((r) => ({ ...r, left: r.cost - r.worn }));
  /** Mốc vào sổ và ra sổ, hai báo cáo tăng giảm dùng chung nên luôn khớp nhau. */
  const left = sql<string>`coalesce(${gone}::date, ${a.updatedAt}::date)`, out = sql`(${inArray(a.status, [...GONE])} and ${left} `, up = sql`${came} between ${q.from} and ${q.to}`, down = sql`${out} between ${q.from} and ${q.to})`;
  switch (q.kind) {
    case 'LEDGER': {
      const l = await db.select({ x: a, name: FULL_NAME, g: g.name, u: units.name, pl: pl.name, f: c.name }).from(a).innerJoin(g, eq(g.id, a.groupId)).leftJoin(units, eq(units.id, a.unitId)).leftJoin(pl, eq(pl.id, a.placeId)).leftJoin(c, eq(c.id, a.fundId)).where(live).orderBy(...await assetOrder(db, me)).limit(20_000);
      const rows = l.map((r, i) => ({ stt: i + 1, code: r.x.code, name: r.name, serial: r.x.serial, group: r.g, unit: r.u ?? 'Trong kho', place: r.pl, day: r.x.usedOn ?? r.x.gotOn, fund: r.f, status: STATUSES[r.x.status], cost: r.x.cost, worn: r.x.worn, left: r.x.cost - r.x.worn }));
      return withAssets(db, me, { title: 'Sổ tài sản', note: note(now), columns: [col('stt', 'STT', 6, 'number'), col('code', 'Mã tài sản', 17), col('name', 'Tên tài sản', 30), col('serial', 'Số máy', 16), col('group', 'Nhóm', 18), col('unit', 'Khoa, phòng', 22), col('place', 'Vị trí', 16), col('day', 'Ngày sử dụng', 12, 'date'), col('fund', 'Nguồn vốn', 14), col('status', 'Trạng thái', 13), col('cost', 'Nguyên giá', 15, 'money'), col('worn', 'Hao mòn', 15, 'money'), col('left', 'Còn lại', 15, 'money')], rows, total: add(rows, ['cost', 'worn', 'left']) }, l.map((r) => r.x.id), ['code', 'name', 'serial', 'group', 'unit', 'place', 'fund', 'status', 'cost', 'worn', 'left']);
    }
    case 'UNITS': { const rows = full(await db.select({ name: sql<string>`coalesce(${units.name}, 'Trong kho')`, ...counts }).from(a).leftJoin(units, eq(units.id, a.unitId)).where(live).groupBy(units.id, units.name, units.sortOrder).orderBy(sql`${units.sortOrder} nulls first`, asc(units.name))); return { title: 'Tài sản theo khoa, phòng', note: note(now), columns: [col('name', 'Khoa, phòng', 34), ...totals], rows, total: add(rows, KEYS) }; }
    case 'GROUPS': { const rows = full(await db.select({ name: g.name, book: b.name, ...counts }).from(a).innerJoin(g, eq(g.id, a.groupId)).innerJoin(b, eq(b.id, a.bookId)).where(live).groupBy(g.id, g.name, g.sortOrder, b.name, b.sortOrder).orderBy(asc(b.sortOrder), asc(b.name), asc(g.sortOrder), asc(g.name))); return { title: 'Tài sản theo nhóm', note: note(now), columns: [col('name', 'Nhóm', 30), col('book', 'Sổ', 22), ...totals], rows, total: add(rows, KEYS) }; }
    case 'CHANGES': {
      const before = sql`${came} < ${q.from} and not ${out} < ${q.from})`, end = sql`${came} <= ${q.to} and not ${out} <= ${q.to})`, cnt = (w: typeof up) => sql<number>`count(*) filter (where ${w})`.mapWith(Number), val = (w: typeof up) => sql<number>`coalesce(sum(${a.cost}) filter (where ${w}), 0)`.mapWith(Number);
      const rows = (await db.select({ name: g.name, n0: cnt(before), v0: val(before), n1: cnt(up), v1: val(up), n2: cnt(down), v2: val(down), n3: cnt(end), v3: val(end) }).from(a).innerJoin(g, eq(g.id, a.groupId)).where(base).groupBy(g.id, g.name, g.sortOrder).orderBy(asc(g.sortOrder), asc(g.name))).filter((r) => r.n0 || r.n1 || r.n2 || r.n3), P = [['0', 'Đầu kỳ'], ['1', 'Tăng'], ['2', 'Giảm'], ['3', 'Cuối kỳ']] as const;
      return { title: 'Tình hình tăng giảm tài sản theo nhóm', note: note(`${span}. Giá trị theo nguyên giá hiện tại`), columns: [col('name', 'Nhóm', 30), ...P.flatMap(([k, x]) => [col(`n${k}`, `${x}: số lượng`, 9, 'number'), col(`v${k}`, `${x}: nguyên giá`, 16, 'money')])], rows, total: add(rows, P.flatMap(([k]) => [`n${k}`, `v${k}`])) };
    }
    case 'CHANGE_ITEMS': {
      const paper = (kinds: string) => sql<string | null>`(select string_agg(distinct v.code, ', ') from voucher_lines l join vouchers v on v.id = l.voucher_id and v.state = 'DONE' and v.kind in (${sql.raw(kinds)}) where l.asset_id = assets.id)`;
      const l = await db.select({ id: a.id, code: a.code, name: FULL_NAME, hostname: a.hostname, serial: a.serial, group: g.name, unit: units.name, status: a.status, cost: a.cost, up: sql<boolean>`${up}`, down: sql<boolean>`${down}`, came: sql<string>`${came}::text`, left: sql<string>`${left}::text`, inBy: paper("'RECEIVE'"), outBy: paper("'RETIRE', 'LOSE'") }).from(a).innerJoin(g, eq(g.id, a.groupId)).leftJoin(units, eq(units.id, a.unitId)).where(and(base, sql`(${up} or ${down})`)).orderBy(asc(a.code)).limit(20_000);
      const line = (r: (typeof l)[number], isUp: boolean) => ({ id: r.id, code: r.code, name: r.name, move: isUp ? 'Tăng' : r.status === 'LOST' ? 'Giảm, mất' : 'Giảm', day: isUp ? r.came : r.left, hostname: r.hostname, serial: r.serial, group: r.group, unit: r.unit ?? 'Trong kho', voucher: isUp ? r.inBy : r.outBy, n1: isUp ? 1 : null, v1: isUp ? r.cost : null, n2: isUp ? null : 1, v2: isUp ? null : r.cost });
      const all = l.flatMap((r) => [...(r.up ? [line(r, true)] : []), ...(r.down ? [line(r, false)] : [])]).sort((x, y) => x.day.localeCompare(y.day)), rows = all.map(({ id: _, ...r }) => r);
      return withAssets(db, me, { title: 'Tăng giảm từng thiết bị', note: note(`${span}. Giá trị theo nguyên giá hiện tại`), columns: [col('code', 'Mã tài sản', 17), col('name', 'Tên tài sản', 30), col('move', 'Biến động', 10), { ...col('day', 'Ngày', 12, 'date'), keep: true }, col('hostname', 'Tên máy', 14), col('serial', 'Số máy', 16), col('group', 'Nhóm', 18), col('unit', 'Khoa, phòng', 22), col('voucher', 'Chứng từ', 14), col('n1', 'Số lượng tăng', 8, 'number'), { ...col('v1', 'Nguyên giá tăng', 15, 'money'), keep: true }, col('n2', 'Số lượng giảm', 8, 'number'), { ...col('v2', 'Nguyên giá giảm', 15, 'money'), keep: true }], rows, total: add(rows, ['n1', 'v1', 'n2', 'v2']) }, all.map((r) => r.id), ['code', 'name', 'hostname', 'serial', 'group', 'unit']);
    }
    case 'WEAR': {
      const l = await db.select({ year: wr.year, code: a.code, name: FULL_NAME, unit: units.name, l: wl }).from(wl).innerJoin(wr, and(eq(wr.id, wl.runId), eq(wr.state, 'DONE'))).innerJoin(a, eq(a.id, wl.assetId)).leftJoin(units, eq(units.id, wl.unitId)).where(and(sql`${wr.year} between ${Number(q.from.slice(0, 4))} and ${Number(q.to.slice(0, 4))}`, within(me.access['asset.view'], wl.unitId), q.bookId ? eq(a.bookId, q.bookId) : undefined, q.unitId === undefined ? undefined : q.unitId ? eq(wl.unitId, q.unitId) : isNull(wl.unitId))).orderBy(asc(wr.year), asc(a.code)).limit(50_000);
      const rows = l.map((r) => ({ year: String(r.year), code: r.code, name: r.name, unit: r.unit ?? 'Trong kho', rule: r.l.rule, rate: `${r.l.rate.toLocaleString('vi-VN')}%`, cost: r.l.cost, before: r.l.before, amount: r.l.amount + r.l.catchUp, after: r.l.after, left: r.l.cost - r.l.after })), one = q.from.slice(0, 4) === q.to.slice(0, 4);
      return withAssets(db, me, { title: 'Bảng tính hao mòn tài sản', note: note(one ? `Năm ${q.from.slice(0, 4)}` : `Từ năm ${q.from.slice(0, 4)} đến năm ${q.to.slice(0, 4)}`), columns: [col('year', 'Năm', 6), col('code', 'Mã tài sản', 17), col('name', 'Tên tài sản', 30), col('unit', 'Khoa, phòng', 22), col('rule', 'Nhóm tính hao mòn', 22), col('rate', 'Tỉ lệ', 8), col('cost', 'Nguyên giá', 15, 'money'), col('before', 'Luỹ kế trước', 15, 'money'), col('amount', 'Hao mòn trong năm', 15, 'money'), col('after', 'Luỹ kế sau', 15, 'money'), col('left', 'Còn lại', 15, 'money')], rows, total: one ? add(rows, ['cost', 'before', 'amount', 'after', 'left']) : add(rows, ['amount']) }, l.map((r) => r.l.assetId), ['code', 'name']);
    }
    case 'RETIRED': {
      const { vouchers: v, voucherLines: vl } = t, l = await db.select({ id: a.id, day: v.day, voucher: v.code, kind: v.kind, decision: v.decisionNo, code: a.code, name: FULL_NAME, unit: units.name, cost: a.cost, worn: a.worn, amount: vl.amount }).from(vl).innerJoin(v, and(eq(v.id, vl.voucherId), eq(v.state, 'DONE'), inArray(v.kind, ['RETIRE', 'LOSE']))).innerJoin(a, eq(a.id, vl.assetId)).leftJoin(units, eq(units.id, a.unitId)).where(and(base, sql`${v.day} between ${q.from} and ${q.to}`)).orderBy(asc(v.day), asc(a.code)).limit(20_000);
      const rows = l.map(({ id: _, ...r }) => ({ ...r, kind: r.kind === 'LOSE' ? 'Báo mất' : 'Thanh lý', unit: r.unit ?? 'Kho', left: r.cost - r.worn, amount: r.kind === 'RETIRE' ? r.amount : 0 }));
      return withAssets(db, me, { title: 'Tài sản thanh lý, mất', note: note(span), columns: [col('day', 'Ngày', 11, 'date'), col('voucher', 'Chứng từ', 16), col('kind', 'Hình thức', 11), col('decision', 'Căn cứ', 18), col('code', 'Mã tài sản', 17), col('name', 'Tên tài sản', 30), col('unit', 'Khoa, phòng', 22), col('cost', 'Nguyên giá', 15, 'money'), col('left', 'Còn lại', 15, 'money'), col('amount', 'Tiền thu về', 15, 'money')], rows, total: add(rows, ['cost', 'left', 'amount']) }, l.map((r) => r.id), ['code', 'name', 'unit', 'cost', 'left']);
    }
  }
}

/** Các trang của tệp Excel, theo đúng phần đang lọc. Hai báo cáo tăng giảm có trang toàn viện rồi từng khoa; đang xem một khoa thì chỉ một trang. */
export async function reportSheets(db: Db, me: Me, q: ReportQuery, v: ReportView = {}): Promise<{ name: string; report: AssetReport }[]> {
  const raw = await buildReport(db, me, q), all = viewReport(raw, v); if (!q.kind.startsWith('CHANGE') || q.unitId !== undefined) return [{ name: all.title, report: all }];
  const l = await db.selectDistinct({ id: a.unitId, name: units.name, order: units.sortOrder }).from(a).leftJoin(units, eq(units.id, a.unitId)).where(and(isNull(a.deletedAt), within(me.access['asset.view'], a.unitId), q.bookId ? eq(a.bookId, q.bookId) : undefined)).orderBy(sql`${units.sortOrder} nulls last`, asc(units.name)), pages = [{ name: me.access['asset.view'] === 'ALL' ? 'Toàn viện' : 'Tổng hợp', report: all }];
  const cols = all.columns.filter((c) => c.key !== 'unit').map((c) => c.key).join(), groups = new Set(viewReport(raw, { ...v, cols: 'name' }).rows.map((r) => r.name)), said = filterText(raw.columns, v.filter);
  for (const u of l) {
    const name = u.name ?? 'Trong kho', items = q.kind === 'CHANGE_ITEMS';
    // Báo cáo theo nhóm thì lọc theo số liệu toàn viện, rồi từng khoa giữ đúng các nhóm đó để cộng lại vẫn khớp.
    const one = items ? { ...raw, note: `${raw.note}${q.bookId ? ',' : '.'} ${name}`, rows: raw.rows.filter((r) => r.unit === name) } : await buildReport(db, me, { ...q, unitId: u.id ?? 0 }), part = items ? one : { ...one, rows: one.rows.filter((r) => groups.has(r.name)) };
    const r = viewReport({ ...part, total: add(part.rows, Object.keys(one.total)) }, { ...v, cols, ...(items ? {} : { filter: undefined }) }); if (r.rows.length) pages.push({ name, report: items || !said ? r : { ...r, note: `${r.note}. Lọc: ${said}` } });
  }
  return pages;
}

/** Các cột của tệp Excel. Xuất ra sửa rồi nhập lại được, vì hai chiều dùng chung danh sách này. */
type Look = { groups: Map<string, number>; models: Map<string, number>; units: Map<string, number>; places: Map<string, number>; funds: Map<string, number>; suppliers: Map<string, number>; people: Map<string, number> };
interface Field { label: string; also?: string[]; width: number; type?: Column['type']; look?: keyof Look }
const FIELDS = {
  code: { label: 'Mã tài sản', also: ['ma ts', 'ma'], width: 18 }, name: { label: 'Tên tài sản', also: ['ten', 'ten thiet bi'], width: 34 }, groupId: { label: 'Nhóm', also: ['loai', 'nhom tai san', 'loai tai san'], width: 22, look: 'groups' }, modelId: { label: 'Mẫu máy', width: 24, look: 'models' }, hostname: { label: 'Tên máy', also: ['ten may bv', 'hostname'], width: 16 }, modelName: { label: 'Kiểu máy', also: ['model'], width: 20 }, serial: { label: 'Số máy', also: ['serial', 'so serial', 's/n'], width: 20 },
  unitId: { label: 'Khoa, phòng', also: ['khoa', 'khoa/phong', 'don vi', 'don vi su dung'], width: 26, look: 'units' }, placeId: { label: 'Vị trí', also: ['phong'], width: 22, look: 'places' }, holderId: { label: 'Người giữ', also: ['nguoi su dung'], width: 22, look: 'people' }, condition: { label: 'Tình trạng', width: 13 }, grade: { label: 'Cấp chất lượng', width: 10, type: 'number' }, unitName: { label: 'Đơn vị tính', also: ['dvt'], width: 10 }, quantity: { label: 'Số lượng', also: ['sl'], width: 9, type: 'number' },
  gotOn: { label: 'Ngày nhận', also: ['ngay mua'], width: 12, type: 'date' }, usedOn: { label: 'Ngày sử dụng', width: 12, type: 'date' }, cost: { label: 'Nguyên giá', also: ['gia tri'], width: 16, type: 'money' }, lifeMonths: { label: 'Số tháng sử dụng', width: 11, type: 'number' }, rate: { label: 'Tỉ lệ hao mòn (%)', width: 11, type: 'number' }, fundId: { label: 'Nguồn vốn', width: 18, look: 'funds' }, supplierId: { label: 'Nhà cung cấp', width: 24, look: 'suppliers' }, maker: { label: 'Hãng', also: ['hang san xuat'], width: 16 }, madeIn: { label: 'Nước sản xuất', width: 14 }, madeYear: { label: 'Năm sản xuất', width: 10, type: 'number' }, specs: { label: 'Cấu hình', also: ['thong so'], width: 36 }, papers: { label: 'Hồ sơ gốc', also: ['hoa don'], width: 20 }, note: { label: 'Ghi chú', width: 30 },
} satisfies Record<string, Field>;
type Key = keyof typeof FIELDS;
const KEYS = Object.keys(FIELDS) as Key[], F = FIELDS as Record<Key, Field>, tidy = (x: string) => plain(x).replace(/\s+/g, ' ').trim();
const asDay = (x: string) => { const l = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(x), day = l ? `${l[3]}-${l[2]!.padStart(2, '0')}-${l[1]!.padStart(2, '0')}` : /^\d{4}$/.test(x) ? `${x}-01-01` : x.slice(0, 10); if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(Date.parse(day))) throw new AppError(400, `"${x}" không phải ngày`); return day; };
const asNumber = (x: string, whole: boolean) => { const y = x.replace(/[\s₫đ%]/gi, ''), n = Number((whole ? y.replace(/[.,](?=\d{3}(\D|$))/g, '') : y).replace(',', '.')); if (!Number.isFinite(n)) throw new AppError(400, `"${x}" không phải số`); return whole ? Math.round(n * 100) / 100 : n; };
class Undo extends Error {}

export function registerAssetReports(app: FastifyInstance, db: Db, conf: Settings) {
  const run = { preHandler: need('asset.edit', 'asset.approve', 'asset.finance') };
  app.get('/api/assets/report', run, async (req, reply) => {
    const { as, cols, filter, order, ...q } = parse(z.intersection(ReportQuery, z.object({ as: z.enum(['json', 'xlsx', 'pdf']).default('json'), cols: z.string().max(4000).optional(), ...gridQuery })), req.query), { me } = sessionOf(req);
    if (as === 'xlsx') { const l = await reportSheets(db, me, q, { cols, filter, order }); return sendFile(reply, as, l[0]!.report.title, await drawAside('tableXlsx', l.reduce((n, x) => n + x.report.rows.length, 0), l, headOf(await conf.all()), today())); }
    const all = await buildReport(db, me, q); if (as === 'json') return all; const r = viewReport(all, { cols, filter, order }); if (r.rows.length > 5000) throw new AppError(400, 'Báo cáo quá dài để in. Hãy lọc bớt, chọn một khoa hoặc một sổ, hoặc tải Excel.');
    return sendFile(reply, as, r.title, await drawAside('table', r.rows.length, r, headOf(await conf.all()), today()));
  });
  /** Có `cols` thì ra đúng các cột đang xem trên bảng; không có thì ra tệp đầy đủ, sửa xong nhập lại được. */
  app.get('/api/assets/export', { preHandler: need('asset.view') }, async (req, reply) => {
    const q = parse(AssetQuery, { ...(req.query as object), page: 1, pageSize: 10 }), { me } = sessionOf(req), money = seesMoney(me), seen = String((req.query as { cols?: unknown }).cols ?? '').split(',').filter(Boolean);
    if (seen.length) {
      const { defs, specs } = await assetColumns(db, me), cols = seen.flatMap((k) => defs.find((x) => x.key === k) ?? []), rows = (await assetRows(db, specs).where(await assetWhere(db, me, q)).orderBy(...await assetOrder(db, me, q.order)).limit(20_000)).map((r) => toItem(r, money));
      return sendFile(reply, 'xlsx', `Tài sản ${viDay(today()).replaceAll('/', '-')}`, await tableXlsx(gridReport('Danh sách tài sản', `${rows.length.toLocaleString('vi-VN')} tài sản, ngày ${viDay(today())}`, cols, rows), headOf(await conf.all())));
    }
    const l = await db.select({ x: a, g: g.name, m: m.code, mn: m.name, u: units.name, pl: pl.name, h: p.fullName, hc: p.staffCode, f: c.name, s: s.name }).from(a).innerJoin(g, eq(g.id, a.groupId)).leftJoin(m, eq(m.id, a.modelId)).leftJoin(units, eq(units.id, a.unitId)).leftJoin(pl, eq(pl.id, a.placeId)).leftJoin(p, eq(p.id, a.holderId)).leftJoin(c, eq(c.id, a.fundId)).leftJoin(s, eq(s.id, a.supplierId)).where(await assetWhere(db, me, q)).orderBy(...await assetOrder(db, me, q.order)).limit(20_000);
    const fields = q.bookId ? (await bookById(db, q.bookId)).fields : [], keys = KEYS.filter((k) => money || k !== 'cost'), named = (r: (typeof l)[number]): Partial<Record<Key, Cell>> => ({ groupId: r.g, modelId: r.m, unitId: r.u, placeId: r.pl, holderId: r.hc || r.h, fundId: r.f, supplierId: r.s, condition: CONDITIONS[r.x.condition] });
    const rows = l.map((r) => { const over = named(r); return { ...Object.fromEntries(keys.map((k) => [k, k in over ? over[k] : (r.x[k] as Cell)])), status: STATUSES[r.x.status], ...(money ? { worn: r.x.worn, left: r.x.cost - r.x.worn } : {}), ...Object.fromEntries(fields.map((f) => [`x.${f.key}`, r.x.extra[f.key] ?? ''])) }; });
    return sendFile(reply, 'xlsx', `Tài sản ${viDay(today()).replaceAll('/', '-')}`, await tableXlsx({ title: 'Danh sách tài sản', note: `${rows.length.toLocaleString('vi-VN')} tài sản, ngày ${viDay(today())}`, rows, total: {}, columns: [...keys.map((k) => col(k, F[k].label, F[k].width, F[k].type)), col('status', 'Trạng thái', 14), ...(money ? [col('worn', 'Hao mòn luỹ kế', 16, 'money'), col('left', 'Giá trị còn lại', 16, 'money')] : []), ...fields.map((f) => col(`x.${f.key}`, f.label, 18))] }, headOf(await conf.all())));
  });

  const ImportQuery = z.object({ bookId: z.coerce.number().int().positive(), save: z.enum(['0', '1']).default('0') });
  /** Nhập từ Excel. Xem thử chạy đúng các bước thật rồi huỷ, nên thấy gì là được vậy. */
  app.post('/api/assets/import', { preHandler: need('asset.edit'), bodyLimit: 12 * 1_048_576 }, async (req): Promise<ImportResult> => {
    const { bookId, save } = parse(ImportQuery, req.query), wb = new ExcelJS.Workbook(); if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Chọn tệp Excel .xlsx'); await wb.xlsx.load(req.body as unknown as ArrayBuffer).catch(() => { throw new AppError(400, 'Không đọc được tệp. Hãy lưu lại dạng .xlsx rồi thử lại.'); });
    const book = await bookById(db, bookId), heads = new Map<string, string>(); for (const k of KEYS) for (const x of [F[k].label, ...(F[k].also ?? [])]) heads.set(tidy(x), k); for (const f of book.fields) for (const x of [f.label, f.key, ...f.aliases]) if (!heads.has(tidy(x))) heads.set(tidy(x), `x.${f.key}`);
    // Dòng tiêu đề: dòng có nhiều cột nhận ra nhất trong 15 dòng đầu của mọi trang tính.
    let best: { ws: ExcelJS.Worksheet; row: number; cols: Map<number, string>; other: string[] } | null = null;
    for (const ws of wb.worksheets) for (let i = 1; i <= Math.min(15, ws.rowCount); i++) { const cols = new Map<number, string>(), other: string[] = [], seen = new Set<string>(); ws.getRow(i).eachCell((x, n) => { const v = cellText(x.value), k = heads.get(tidy(v)); if (k && !seen.has(k)) { cols.set(n, k); seen.add(k); } else if (v) other.push(v); }); if (cols.size > (best?.cols.size ?? 1)) best = { ws, row: i, cols, other }; }
    if (!best || ![...best.cols.values()].some((k) => k === 'code' || k === 'name')) throw new AppError(400, 'Không thấy cột Mã tài sản hoặc Tên tài sản trong tệp'); const { ws, cols } = best; if (ws.rowCount - best.row > 3000) throw new AppError(400, 'Mỗi lần nhập tối đa 3.000 dòng');
    const out: ImportResult = { message: '', add: 0, change: 0, same: 0, errors: [], sample: [], unknown: best.other.filter((x) => !['stt', 'tt', 'trang thai', 'hao mon luy ke', 'gia tri con lai'].includes(tidy(x))).slice(0, 30) }, ids: number[] = [];
    await db.transaction(async (tx) => {
      const map = (l: { id: number; keys: (string | null)[] }[]) => { const r = new Map<string, number>(); for (const x of l) for (const k of x.keys) if (k && !r.has(tidy(k))) r.set(tidy(k), x.id); return r; };
      const [gs, ms, us, ps, fs, ss, hs] = await Promise.all([tx.select().from(g).where(and(eq(g.bookId, bookId), eq(g.active, true))), tx.select().from(m).where(and(eq(m.bookId, bookId), eq(m.active, true))), tx.select().from(units).where(and(eq(units.active, true), isNull(units.deletedAt))), tx.select().from(pl).where(eq(pl.active, true)), tx.select().from(c).where(and(eq(c.kind, 'FUND'), eq(c.active, true))), tx.select().from(s).where(eq(s.active, true)), tx.select({ id: p.id, code: p.staffCode, name: p.fullName }).from(p).where(and(eq(p.active, true), isNull(p.deletedAt)))]);
      const twice = new Set(hs.map((x) => tidy(x.name)).filter((x, i, l) => l.indexOf(x) !== i)), look: Look = { groups: map(gs.map((x) => ({ id: x.id, keys: [x.name, x.code] }))), models: map(ms.map((x) => ({ id: x.id, keys: [x.code, x.name] }))), units: map(us.map((x) => ({ id: x.id, keys: [x.name, x.code, x.shortName] }))), places: map(ps.map((x) => ({ id: x.id, keys: [x.name, x.code] }))), funds: map(fs.map((x) => ({ id: x.id, keys: [x.name, x.code] }))), suppliers: map(ss.map((x) => ({ id: x.id, keys: [x.name] }))), people: map(hs.map((x) => ({ id: x.id, keys: [x.code, twice.has(tidy(x.name)) ? null : x.name] }))) };
      for (let i = best!.row + 1; i <= ws.rowCount; i++) {
        const cells = new Map<string, string>(); for (const [n, k] of cols) { const v = cellText(ws.getRow(i).getCell(n).value); if (v) cells.set(k, v); } if (!cells.has('code') && !cells.has('name')) continue;
        try { await tx.transaction((sp) => one(sp, req, i, cells, look, bookId, gs, ps, out, ids)); } catch (e) { if (!(e instanceof AppError)) throw e; const f = Object.values(e.fields ?? {})[0]; out.errors.push({ row: i, text: f && f !== e.message ? `${e.message}: ${f}` : e.message }); if (out.errors.length >= 200) break; }
      }
      if (save === '1' && out.errors.length) throw new AppError(400, `Còn ${out.errors.length} dòng lỗi nên chưa lưu gì. Hãy sửa tệp rồi thử lại.`); if (save !== '1') throw new Undo(); await syncCounts(tx, { assetIds: ids }); await record(tx, req, { area: 'asset', action: 'IMPORT', entity: 'asset_book', entityId: bookId, summary: `Nhập Excel vào ${book.name}: thêm ${out.add}, sửa ${out.change}` });
    }).catch((e: unknown) => { if (!(e instanceof Undo)) throw e; });
    out.message = save === '1' ? `Đã thêm ${out.add}, sửa ${out.change} tài sản` : out.errors.length ? `${out.errors.length} dòng cần sửa` : `Sẽ thêm ${out.add}, sửa ${out.change} tài sản`; return out;
  });
  async function one(tx: Tx, req: FastifyRequest, row: number, cells: Map<string, string>, look: Look, bookId: number, gs: (typeof g.$inferSelect)[], ps: (typeof pl.$inferSelect)[], out: ImportResult, ids: number[]) {
    const v: Record<string, unknown> = {}, extra: Record<string, string> = {}, code = cells.get('code') ?? '';
    for (const [k, x] of cells) {
      if (k === 'code') continue; if (k.startsWith('x.')) { extra[k.slice(2)] = x; continue; } const f = F[k as Key];
      if (f.look) { let id = look[f.look].get(tidy(x)); if (k === 'unitId' && ['kho', 'trong kho'].includes(tidy(x))) { v.unitId = null; continue; }
        // Tên phòng hay trùng giữa các khoa: ưu tiên phòng của đúng khoa ở cùng dòng.
        if (k === 'placeId') { const u = look.units.get(tidy(cells.get('unitId') ?? '')); id = ps.find((y) => (tidy(y.name) === tidy(x) || tidy(y.code) === tidy(x)) && y.unitId === (u ?? null))?.id ?? id; } if (!id) throw new AppError(400, `${f.label} "${x}" chưa có trong danh mục`); v[k] = id; }
      else if (k === 'condition') { const y = (Object.entries(CONDITIONS) as [Condition, string][]).find(([key, label]) => tidy(label) === tidy(x) || key === x); if (!y) throw new AppError(400, `Tình trạng "${x}" chưa đúng`); v.condition = y[0]; } else if (f.type === 'date') v[k] = asDay(x); else if (f.type === 'number' || f.type === 'money') v[k] = asNumber(x, k !== 'rate'); else v[k] = x;
    }
    const say = (what: string, c2: string) => { if (out.sample.length < 30) out.sample.push({ row, code: c2, name: String(v.name ?? ''), what }); };
    if (code) {
      const [old] = await tx.select().from(a).where(and(sql`lower(${a.code}) = lower(${code})`, isNull(a.deletedAt))); if (!old) throw new AppError(400, `Mã ${code} chưa có trong sổ. Thêm mới thì để trống ô mã, phần mềm tự cấp.`); if (old.bookId !== bookId) throw new AppError(400, `${old.code} thuộc sổ khác`);
      if (v.unitId !== undefined && v.unitId !== old.unitId) throw new AppError(400, `${old.code} đang ở khoa khác với tệp. Chuyển khoa thì lập chứng từ Điều chuyển.`); const { unitId: _u, ...rest } = v, dues = await tx.select().from(d).where(eq(d.assetId, old.id));
      const r = await updateAsset(tx, req, old.id, parse(AssetInput, { ...old, ...rest, extra: { ...old.extra, ...extra }, dues: dues.map((y) => ({ kind: y.kind, everyMonths: y.everyMonths, lastOn: y.lastOn, dueOn: y.dueOn })), updatedAt: old.updatedAt.toISOString() }), false); if (r.changed) { out.change++; ids.push(old.id); v.name ??= old.name; say('Sửa', old.code); } else out.same++; return;
    }
    const grp = gs.find((x) => x.id === v.groupId); if (!grp) throw new AppError(400, 'Tài sản mới phải có Nhóm'); const made = await createAssets(tx, req, parse(NewAssetInput, { unitName: 'Cái', quantity: 1, condition: 'GOOD', gotOn: null, usedOn: null, cost: 0, lifeMonths: grp.lifeMonths, rate: grp.rate, ...v, extra, bookId }), false); out.add++; ids.push(made[0]!.id); say('Thêm', made[0]!.code);
  }
}

/** Nhắc các việc sắp đến hạn. Mỗi hạn nhắc một lần khi vào khoảng nhắc và một lần khi quá hạn. */
export async function remindDues(db: Db, days: number, now = today()): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(723, 1)`); const l = await tx.select({ d, code: a.code, name: FULL_NAME, unitId: a.unitId }).from(d).innerJoin(a, eq(a.id, d.assetId)).where(and(isNull(a.deletedAt), inArray(a.status, TRACKED), isNotNull(d.dueOn), lte(d.dueOn, addDays(now, days)), sql`(${d.toldFor} is distinct from ${d.dueOn} or (${d.dueOn} < ${now} and not ${d.toldLate}))`)).orderBy(asc(d.dueOn)).limit(5000); if (!l.length) return 0;
    const by = new Map<string, typeof l>(); for (const r of l) { const k = `${r.unitId ?? ''}`; by.set(k, [...(by.get(k) ?? []), r]); }
    // Gộp theo người: mỗi người một thông báo, không phải mỗi máy một cái.
    const mail = new Map<number, { late: number; soon: number; first: string }>(); for (const [k, rows] of by) for (const id of await holdersOf(tx as unknown as Db, 'asset.edit', k ? Number(k) : null)) { const x = mail.get(id) ?? { late: 0, soon: 0, first: '' }; for (const r of rows) { if (r.d.dueOn! < now) x.late++; else x.soon++; x.first ||= `${DUES[r.d.kind]} ${r.code} ${r.name}, ngày ${viDay(r.d.dueOn!)}`; } mail.set(id, x); }
    for (const [id, x] of mail) await notify(tx, [id], { area: 'asset', title: [x.late && `${x.late} việc quá hạn`, x.soon && `${x.soon} việc sắp đến hạn`].filter(Boolean).join(', '), body: x.first, link: '/tai-san/bao-duong', urgent: x.late > 0 });
    for (const r of l) await tx.update(d).set({ toldFor: r.d.dueOn, toldLate: r.d.dueOn! < now }).where(and(eq(d.assetId, r.d.assetId), eq(d.kind, r.d.kind))); return l.length;
  });
}
