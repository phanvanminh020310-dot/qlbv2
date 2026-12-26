/** Báo cáo số liệu: nhập theo ngày, xem theo kỳ, chốt và mở lại, thiết kế mẫu. */
import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, inArray, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { ReportClose, ReportDayInput, ReportDayQuery, ReportFormInput, ReportOpen, ReportViewQuery, type Me, type ReportDay, type ReportForm, type ReportView } from '@qlbs/contracts';
import { dmyy, fillForm, formProblems, periodOf, today, type Cells, type FormBody } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { people as p, reportClosings as c, reportDays as d, reportForms as f, reportValues as v, units as u } from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import { can, canIn } from '../lib/reach.ts';
import { sendFile, toDocx, toPdf } from '../print/pdf.ts';
import { headOf, pdfTable, type TableReport } from '../print/table.ts';
import type { Settings } from '../settings/service.ts';
import { gridDoc, gridXlsx } from './grid.ts';

const area = 'report' as const, ENTER_OR_VIEW = need('report.enter', 'report.view', 'report.close');
/** Bỏ dòng, cột đã ngừng, trừ khi kỳ đang xem còn số của chúng. */
const trim = (b: FormBody, cells: Cells = {}): FormBody => ({ rows: b.rows.filter((r) => !r.off || cells[r.key]), cols: b.cols.filter((x) => !x.off || Object.values(cells).some((r) => x.key in r)) });
const nest = (l: { row: string; col: string; n: number }[]) => { const out: Cells = {}; for (const x of l) (out[x.row] ??= {})[x.col] = x.n; return out; };

export function registerReports(app: FastifyInstance, db: Db, conf: Settings) {
  const sees = (me: Me, unitId: number) => canIn(me, 'report.enter', unitId) || canIn(me, 'report.view', unitId) || canIn(me, 'report.close', unitId);
  /** Mẫu đang dùng kèm những khoa người này được vào. */
  async function mine(me: Me, ok: (unitId: number) => boolean) {
    const [forms, us] = await Promise.all([db.select().from(f).where(and(eq(f.active, true), isNull(f.deletedAt))).orderBy(asc(f.id)), db.select({ id: u.id, name: u.name }).from(u).where(and(eq(u.active, true), isNull(u.deletedAt))).orderBy(asc(u.sortOrder), asc(u.name))]);
    return forms.map((x) => ({ form: x, units: us.filter((y) => x.unitIds.includes(y.id) && ok(y.id)) })).filter((x) => x.units.length);
  }
  const closingOf = async (tx: Pick<Db, 'select'>, formId: number, unitId: number, day: string) => (await tx.select({ id: c.id, from: c.fromDay, to: c.toDay, by: p.fullName, at: c.closedAt }).from(c).leftJoin(p, eq(p.id, c.closedBy)).where(and(eq(c.formId, formId), eq(c.unitId, unitId), isNull(c.openedAt), sql`${c.fromDay} <= ${day} and ${c.toDay} >= ${day}`)).limit(1))[0];
  const dayCells = async (formId: number, unitId: number, day: string) => nest(await db.select({ row: v.rowKey, col: v.colKey, n: v.value }).from(v).where(and(eq(v.formId, formId), eq(v.unitId, unitId), eq(v.day, day))));

  app.get('/api/reports/day', { preHandler: need('report.enter') }, async (req): Promise<ReportDay> => {
    const y = parse(ReportDayQuery, req.query), { me } = sessionOf(req), day = y.day ?? today(), l = await mine(me, (id) => canIn(me, 'report.enter', id)), one = l.find((x) => x.form.id === y.formId) ?? l.find((x) => x.units.some((z) => z.id === me.unitId)) ?? l[0], unit = one?.units.find((x) => x.id === y.unitId) ?? one?.units.find((x) => x.id === me.unitId) ?? one?.units[0];
    const forms = l.map((x) => ({ id: x.form.id, name: x.form.name, units: x.units })), none = { day, forms, form: null, unit: null, cells: {}, before: null, filled: [], closed: null, future: day > today(), by: '', at: null }; if (!one || !unit) return none;
    const formId = one.form.id, at = and(eq(d.formId, formId), eq(d.unitId, unit.id)), month = periodOf('MONTH', day);
    const [cells, [now], [prev], filled, lock] = await Promise.all([dayCells(formId, unit.id, day), db.select({ at: d.updatedAt, by: p.fullName }).from(d).leftJoin(p, eq(p.id, d.updatedBy)).where(and(at, eq(d.day, day))), db.select({ day: d.day }).from(d).where(and(at, lt(d.day, day))).orderBy(desc(d.day)).limit(1), db.select({ day: d.day }).from(d).where(and(at, sql`${d.day} between ${month.from} and ${month.to}`)).orderBy(asc(d.day)), closingOf(db, formId, unit.id, day)]);
    return { ...none, form: { id: formId, name: one.form.name, note: one.form.note, body: trim(one.form.body, cells) }, unit, cells, before: prev ? { day: prev.day, cells: await dayCells(formId, unit.id, prev.day) } : null, filled: filled.map((x) => x.day), closed: lock ? { from: lock.from, to: lock.to, by: lock.by ?? '', at: lock.at.toISOString() } : null, by: now?.by ?? '', at: now?.at.toISOString() ?? null };
  });
  app.put('/api/reports/day', { preHandler: need('report.enter') }, async (req) => {
    const y = parse(ReportDayInput, req.body), { me } = sessionOf(req); if (y.day > today()) throw new AppError(400, 'Chưa tới ngày này nên chưa nhập được');
    return db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(724, ${y.unitId})`); const [form] = await tx.select().from(f).where(and(eq(f.id, y.formId), eq(f.active, true), isNull(f.deletedAt))); if (!form || !form.unitIds.includes(y.unitId)) throw new AppError(404, 'Khoa này không dùng mẫu báo cáo này'); if (!canIn(me, 'report.enter', y.unitId)) throw new AppError(403, 'Bạn không nhập báo cáo cho khoa này');
      const lock = await closingOf(tx, y.formId, y.unitId, y.day); if (lock) throw new AppError(409, `Số liệu từ ${dmyy(lock.from)} đến ${dmyy(lock.to)} đã chốt`); const key = and(eq(d.formId, y.formId), eq(d.unitId, y.unitId), eq(d.day, y.day)), [now] = await tx.select().from(d).where(key); if ((now?.updatedAt.toISOString() ?? null) !== y.at) throw new AppError(409, 'Người khác vừa sửa số liệu ngày này. Tải lại để xem số mới.');
      const rows = new Map(form.body.rows.filter((r) => !r.formula && !r.off).map((r) => [r.key, r.label])), cols = new Map(form.body.cols.filter((x) => !x.formula && !x.off).map((x) => [x.key, x.label])); if (y.cells.some((x) => !rows.has(x.row) || !cols.has(x.col))) throw new AppError(409, 'Mẫu báo cáo vừa thay đổi. Tải lại trang rồi nhập tiếp.');
      const cells = [...new Map(y.cells.map((x) => [`${x.row}.${x.col}`, x])).values()], where = and(eq(v.formId, y.formId), eq(v.unitId, y.unitId), eq(v.day, y.day)), old = new Map((await tx.select().from(v).where(where)).map((x) => [`${x.rowKey}.${x.colKey}`, x.value])), diff = cells.filter((x) => (old.get(`${x.row}.${x.col}`) ?? null) !== x.value), gone = diff.filter((x) => x.value === null), put = diff.filter((x) => x.value !== null), at = new Date();
      if (gone.length) await tx.delete(v).where(and(where, sql`(${v.rowKey}, ${v.colKey}) in (${sql.join(gone.map((x) => sql`(${x.row}, ${x.col})`), sql`, `)})`)); if (put.length) await tx.insert(v).values(put.map((x) => ({ formId: y.formId, unitId: y.unitId, day: y.day, rowKey: x.row, colKey: x.col, value: x.value! }))).onConflictDoUpdate({ target: [v.formId, v.unitId, v.day, v.rowKey, v.colKey], set: { value: sql`excluded.value` } });
      const [left] = await tx.select({ n: sql<number>`count(*)::int` }).from(v).where(where); if (!left!.n) await tx.delete(d).where(key); else if (diff.length || !now) await tx.insert(d).values({ formId: y.formId, unitId: y.unitId, day: y.day, updatedBy: me.id, updatedAt: at }).onConflictDoUpdate({ target: [d.formId, d.unitId, d.day], set: { updatedBy: me.id, updatedAt: at } });
      const name = (x: { row: string; col: string }) => `${rows.get(x.row)}, ${cols.get(x.col)}`; if (diff.length) await record(tx, req, { area, action: now ? 'UPDATE' : 'CREATE', entity: 'report_day', entityId: `${y.formId}-${y.unitId}-${y.day}`, unitId: y.unitId, summary: `${now ? 'Sửa' : 'Nhập'} ${form.name} ngày ${dmyy(y.day)}, ${diff.length} ô`, before: now ? Object.fromEntries(diff.map((x) => [name(x), old.get(`${x.row}.${x.col}`) ?? null])) : undefined, after: Object.fromEntries(diff.map((x) => [name(x), x.value])) });
      return { message: diff.length ? `Đã lưu số liệu ngày ${dmyy(y.day)}` : 'Không có gì thay đổi', at: left!.n ? (diff.length || !now ? at : now.updatedAt).toISOString() : null };
    });
  });

  app.get('/api/reports/view', { preHandler: ENTER_OR_VIEW }, async (req, reply) => {
    const y = parse(ReportViewQuery, req.query), { me } = sessionOf(req), mode = y.mode ?? 'WEEK', { from, to, label } = periodOf(mode, y.day ?? today(), y.to ?? y.day ?? today()), l = await mine(me, (id) => sees(me, id)), one = l.find((x) => x.form.id === y.formId) ?? l[0]; if (Date.parse(to) - Date.parse(from) > 800 * 86_400_000) throw new AppError(400, 'Chọn khoảng tối đa 2 năm', { to: 'Chọn lại' });
    const last = to > today() ? today() : to, days = from > last ? 0 : Math.round((Date.parse(last) - Date.parse(from)) / 86_400_000) + 1, base = { forms: l.map((x) => ({ id: x.form.id, name: x.form.name })), mode, from, to, label, days, canClose: can(me, 'report.close') };
    if (!one) return { ...base, form: null, unitId: null, cells: {}, units: [] } satisfies ReportView;
    const ids = one.units.map((x) => x.id), unitId = y.unitId && ids.includes(y.unitId) ? y.unitId : ids.length === 1 ? ids[0]! : null, inside = (t: typeof d | typeof v): SQL => and(eq(t.formId, one.form.id), inArray(t.unitId, ids), sql`${t.day} between ${from} and ${to}`)!, how = new Map(one.form.body.rows.map((r) => [r.key, r.how]));
    // Gom ngay trong cơ sở dữ liệu: mỗi khoa, mỗi ô chỉ trả về một dòng, dù là báo cáo cả năm.
    const [agg, filled, closed] = await Promise.all([
      db.select({ unit: v.unitId, row: v.rowKey, col: v.colKey, sum: sql<number>`sum(${v.value} order by ${v.day})`, n: sql<number>`count(*)::int`, max: sql<number>`max(${v.value})`, min: sql<number>`min(${v.value})`, first: sql<number>`(array_agg(${v.value} order by ${v.day}))[1]`, last: sql<number>`(array_agg(${v.value} order by ${v.day} desc))[1]` }).from(v).where(inside(v)).groupBy(v.unitId, v.rowKey, v.colKey),
      db.select({ unit: d.unitId, n: sql<number>`count(*)::int` }).from(d).where(inside(d)).groupBy(d.unitId),
      db.select({ id: c.id, unit: c.unitId, from: c.fromDay, to: c.toDay, by: p.fullName, at: c.closedAt }).from(c).leftJoin(p, eq(p.id, c.closedBy)).where(and(eq(c.formId, one.form.id), inArray(c.unitId, ids), isNull(c.openedAt), sql`${c.fromDay} <= ${to} and ${c.toDay} >= ${from}`)).orderBy(asc(c.fromDay))]);
    const pick = (x: (typeof agg)[number]) => { const h = how.get(x.row) ?? 'SUM'; return h === 'LAST' ? x.last : h === 'FIRST' ? x.first : h === 'MAX' ? x.max : h === 'MIN' ? x.min : h === 'AVG' ? Math.round((x.sum / x.n) * 100) / 100 : x.sum; }, all: Cells = {}, byUnit = new Map<number, Cells>();
    for (const x of agg) { const n = pick(x), o = byUnit.get(x.unit) ?? {}; (o[x.row] ??= {})[x.col] = n; byUnit.set(x.unit, o); const s = (all[x.row] ??= {}); s[x.col] = Math.round(((s[x.col] ?? 0) + n) * 1e6) / 1e6; }
    const raw = unitId ? byUnit.get(unitId) ?? {} : all, body = trim(one.form.body, raw), tops = one.form.body.rows.filter((r) => r.top && !r.off), main = one.form.body.cols.find((x) => x.main && !x.off) ?? one.form.body.cols.find((x) => !x.off)!;
    const view: ReportView = { ...base, form: { id: one.form.id, name: one.form.name, title: one.form.title, body }, unitId, cells: fillForm(one.form.body, raw), units: one.units.map((x) => { const cells = fillForm(one.form.body, byUnit.get(x.id) ?? {}), k = closed.find((z) => z.unit === x.id); return { ...x, filled: filled.find((z) => z.unit === x.id)?.n ?? 0, closing: k ? { id: k.id, from: k.from, to: k.to, by: k.by ?? '', at: k.at.toISOString() } : null, top: Object.fromEntries(tops.map((r) => [r.key, cells[r.key]?.[main.key]]).filter(([, n]) => n !== undefined)) as Record<string, number> }; }) };
    const as = y.as ?? 'json'; if (as === 'json') return view;
    const head = headOf(await conf.all()), who = view.units.find((x) => x.id === unitId), grid = { title: one.form.title, unit: who?.name ?? `Toàn viện, ${view.units.length} khoa`, note: label, body, cells: view.cells }, sum = (k: string) => Math.round(view.units.reduce((n, x) => n + (x.top[k] ?? 0), 0) * 1e6) / 1e6;
    const table: TableReport | undefined = unitId || !tops.length ? undefined : { title: `${one.form.title} theo khoa`, note: label, columns: [{ key: 'name', label: 'Khoa, phòng', width: 40, type: 'text' }, ...tops.map((r) => ({ key: r.key, label: r.label, width: 11, type: 'number' as const })), { key: 'days', label: 'Số ngày có số', width: 11, type: 'number' }], rows: view.units.map((x) => ({ name: x.name, ...x.top, days: x.filled })), total: Object.fromEntries(tops.map((r) => [r.key, sum(r.key)])) }, name = `${one.form.name} ${label}`.replace(/\//g, '-');
    if (as === 'xlsx') return sendFile(reply, 'xlsx', name, await gridXlsx(grid, head, table)); const doc = gridDoc(grid, head, today(), table && pdfTable(table, body.cols.length > 8 ? 768 : 521)); return as === 'docx' ? sendFile(reply, 'docx', name, await toDocx(doc, head.hospital)) : sendFile(reply, 'pdf', name, await toPdf(doc));
  });

  app.post('/api/reports/close', { preHandler: need('report.close') }, async (req) => {
    const y = parse(ReportClose, req.body), { me } = sessionOf(req), ids = [...new Set(y.unitIds)]; if (y.to > today()) throw new AppError(400, 'Kỳ này chưa kết thúc nên chưa chốt được');
    return db.transaction(async (tx) => {
      for (const id of [...ids].sort((a, b) => a - b)) await tx.execute(sql`select pg_advisory_xact_lock(724, ${id})`); const [form] = await tx.select().from(f).where(eq(f.id, y.formId)); if (!form || ids.some((i) => !form.unitIds.includes(i))) throw new AppError(404, 'Có khoa không dùng mẫu báo cáo này'); if (ids.some((i) => !canIn(me, 'report.close', i))) throw new AppError(403, 'Có khoa ngoài phạm vi của bạn');
      const had = new Set((await tx.select({ unit: c.unitId }).from(c).where(and(eq(c.formId, y.formId), inArray(c.unitId, ids), isNull(c.openedAt), sql`${c.fromDay} <= ${y.from} and ${c.toDay} >= ${y.to}`))).map((x) => x.unit)), l = ids.filter((i) => !had.has(i)); if (!l.length) throw new AppError(409, 'Các khoa này đã chốt kỳ này');
      await tx.insert(c).values(l.map((unitId) => ({ formId: y.formId, unitId, fromDay: y.from, toDay: y.to, closedBy: me.id }))); for (const unitId of l) await record(tx, req, { area, action: 'CLOSE', entity: 'report', entityId: `${y.formId}-${unitId}`, unitId, summary: `Chốt ${form.name} từ ${dmyy(y.from)} đến ${dmyy(y.to)}` }); return { message: `Đã chốt số liệu của ${l.length} khoa` };
    });
  });
  app.post('/api/reports/open', { preHandler: need('report.close') }, async (req) => {
    const y = parse(ReportOpen, req.body), { me } = sessionOf(req);
    return db.transaction(async (tx) => {
      const l = await tx.select().from(c).where(and(inArray(c.id, y.ids), isNull(c.openedAt))).for('update'); if (!l.length) throw new AppError(409, 'Kỳ này đã được mở lại'); if (l.some((x) => !canIn(me, 'report.close', x.unitId))) throw new AppError(403, 'Có khoa ngoài phạm vi của bạn'); await tx.update(c).set({ openedBy: me.id, openedAt: new Date(), reason: y.reason }).where(inArray(c.id, l.map((x) => x.id)));
      for (const x of l) await record(tx, req, { area, action: 'OPEN', entity: 'report', entityId: `${x.formId}-${x.unitId}`, unitId: x.unitId, summary: `Mở lại số liệu từ ${dmyy(x.fromDay)} đến ${dmyy(x.toDay)}. Lý do: ${y.reason}` }); return { message: `Đã mở lại số liệu của ${new Set(l.map((x) => x.unitId)).size} khoa` };
    });
  });
  /** Nhắc người nhập của những khoa còn thiếu ngày trong kỳ. */
  app.post('/api/reports/remind', { preHandler: need('report.close') }, async (req) => {
    const y = parse(ReportClose, req.body), { me } = sessionOf(req), l = await mine(me, (id) => canIn(me, 'report.close', id)), one = l.find((x) => x.form.id === y.formId), to = y.to > today() ? today() : y.to; if (!one || y.from > to) throw new AppError(404, 'Không có gì để nhắc'); const us = one.units.filter((x) => y.unitIds.includes(x.id)); let n = 0;
    await db.transaction(async (tx) => { for (const x of us) { const who = await holdersOf(tx, 'report.enter', x.id), mineOnly = (await tx.select({ id: p.id }).from(p).where(and(eq(p.unitId, x.id), inArray(p.id, who.length ? who : [0])))).map((z) => z.id); if (!mineOnly.length) continue; n++; await notify(tx, mineOnly, { area, title: `Còn thiếu số liệu ${one.form.name}`, body: `${x.name}, từ ${dmyy(y.from)} đến ${dmyy(to)}`, link: `/bao-cao?formId=${y.formId}&unitId=${x.id}&day=${to}` }, me.id); } }); return { message: n ? `Đã nhắc ${n} khoa` : 'Các khoa này chưa có ai được giao nhập báo cáo' };
  });

  const formOut = (x: typeof f.$inferSelect, used: boolean): ReportForm => ({ id: x.id, name: x.name, title: x.title, note: x.note, unitIds: x.unitIds, body: x.body, active: x.active, used, updatedAt: x.updatedAt.toISOString() });
  app.get('/api/reports/forms', { preHandler: need('report.setup') }, async (): Promise<ReportForm[]> => (await db.select({ f, used: sql<boolean>`exists (select 1 from report_days d where d.form_id = report_forms.id)` }).from(f).where(isNull(f.deletedAt)).orderBy(desc(f.active), asc(f.id))).map((x) => formOut(x.f, x.used)));
  const checked = async (tx: Tx, unitIds: number[]) => { const ids = [...new Set(unitIds)]; if (ids.length && (await tx.select({ id: u.id }).from(u).where(and(inArray(u.id, ids), isNull(u.deletedAt)))).length !== ids.length) throw new AppError(400, 'Có đơn vị không còn dùng', { unitIds: 'Chọn lại đơn vị' }); return ids; };
  const single = (b: FormBody): FormBody => { let main = false; return { ...b, cols: b.cols.map((x) => ({ ...x, main: x.main && !main && (main = true) })) }; };
  app.post('/api/reports/forms', { preHandler: need('report.setup') }, async (req, reply) => { const { updatedAt: _, body, unitIds, ...y } = parse(ReportFormInput, req.body), r = await db.transaction(async (tx) => { const [x] = await tx.insert(f).values({ ...y, body: single(body), unitIds: await checked(tx, unitIds), createdBy: sessionOf(req).me.id }).returning(); await record(tx, req, { area, action: 'CREATE', entity: 'report_form', entityId: x!.id, summary: `Thêm mẫu báo cáo ${x!.name}` }); return { id: x!.id, message: `Đã thêm mẫu ${x!.name}` }; }); return reply.status(201).send(r); });
  app.put('/api/reports/forms/:id', { preHandler: need('report.setup') }, async (req) => {
    const id = idOf(req), { updatedAt, body: next, unitIds, ...y } = parse(ReportFormInput, req.body);
    return db.transaction(async (tx) => {
      const [x] = await tx.select().from(f).where(and(eq(f.id, id), isNull(f.deletedAt))).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy mẫu này'); assertFresh(x, updatedAt ?? '');
      // Dòng, cột đã có số thì không xoá hẳn: chuyển sang ngừng dùng để kỳ cũ vẫn đủ số.
      const has = async (col: typeof v.rowKey | typeof v.colKey) => new Set((await tx.selectDistinct({ k: col }).from(v).where(eq(v.formId, id))).map((z) => z.k)), [rk, ck] = [await has(v.rowKey), await has(v.colKey)], keep = <T extends { key: string; off: boolean; formula: string }>(old: T[], now: T[], used: Set<string>) => [...now, ...old.filter((o) => used.has(o.key) && !now.some((n) => n.key === o.key)).map((o) => ({ ...o, off: true }))];
      const turned = [...next.rows.filter((r) => r.formula && rk.has(r.key)), ...next.cols.filter((r) => r.formula && ck.has(r.key))]; if (turned.length) throw new AppError(400, `${turned.map((r) => r.label).join(', ')}: đã có số nhập tay nên không đổi thành công thức được. Hãy thêm dòng hoặc cột mới.`);
      const body = single({ rows: keep(x.body.rows, next.rows, rk), cols: keep(x.body.cols, next.cols, ck) }), bad = formProblems(body); if (Object.keys(bad).length) throw new AppError(400, 'Mẫu chưa đúng', Object.fromEntries(Object.entries(bad).map(([k, m]) => [`body.${k}`, m])));
      await tx.update(f).set({ ...y, body, unitIds: await checked(tx, unitIds), updatedAt: new Date() }).where(eq(f.id, id)); await record(tx, req, { area, action: 'UPDATE', entity: 'report_form', entityId: id, summary: `Sửa mẫu báo cáo ${y.name}` }); return { id, message: `Đã lưu mẫu ${y.name}` };
    });
  });
  app.delete('/api/reports/forms/:id', { preHandler: need('report.setup') }, async (req) => { const id = idOf(req); return db.transaction(async (tx) => { const [x] = await tx.select().from(f).where(and(eq(f.id, id), isNull(f.deletedAt))).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy mẫu này'); const [used] = await tx.select({ day: d.day }).from(d).where(eq(d.formId, id)).limit(1); if (used) throw new AppError(409, 'Mẫu đã có số liệu nên không xoá được. Hãy chuyển sang ngừng dùng.'); await tx.update(f).set({ deletedAt: new Date(), active: false }).where(eq(f.id, id)); await record(tx, req, { area, action: 'DELETE', entity: 'report_form', entityId: id, summary: `Xoá mẫu báo cáo ${x.name}` }); return { message: `Đã xoá mẫu ${x.name}` }; }); });
}
