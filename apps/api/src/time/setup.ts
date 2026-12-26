/** Thiết lập bảng chấm công: ký hiệu, cột tổng hợp, quy tắc nhắc và ngày lễ. */
import type { FastifyInstance } from 'fastify';
import { and, asc, count, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { CalendarInput, CalendarYearInput, TimeCheckInput, TimeCodeInput, TimeColumnInput, TimeColumnOrder, type CalendarItem, type TimeSetup } from '@qlbs/contracts';
import { FormulaError, MAX_DEPTH, METRIC_KEYS, dmyy, evaluate, pathOf, refs } from '@qlbs/rules';
import { z } from 'zod';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, pgCode, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { codeItem, columnItem, setupOf, type Setup } from './store.ts';

const { timeCodes: c, timeColumns: k, timeChecks: q, timeMarks: m, timeValues: val, calendarDays: cal } = t;
/** Mọi chỗ chưa đúng của cả bộ thiết lập. Mỗi lần sửa chỉ chặn lỗi do chính lần sửa đó gây ra. */
function faults(s: Setup): string[] {
  const out: string[] = [], by = new Map(s.columns.map((x) => [x.id, x])), codes = new Set(s.codes.map((x) => x.code)), off = new Set(s.columns.filter((x) => !x.active || pathOf(x, by).some((g) => !g.active)).map((x) => x.id)), on = new Map(s.columns.filter((x) => x.kind !== 'GROUP' && !off.has(x.id)).map((x) => [x.key, x])), known = (r: string) => codes.has(r) || METRIC_KEYS.has(r) || on.has(r);
  const zero = Object.fromEntries([...codes, ...METRIC_KEYS, ...on.keys()].map((r) => [r, 1])), look = (what: string, expr: string, bool: boolean) => {
    try { for (const r of refs(expr)) if (!known(r)) return out.push(`${what}: không có mã ${r} hoặc cột này đang ẩn`); const v = evaluate(expr, zero); if ((typeof v === 'boolean') !== bool) out.push(`${what}: ${bool ? 'phải là một phép so sánh, ví dụ [CONG_A] <= [NGAY_CONG]' : 'phải ra một số'}`); }
    // Thử với số 1 nên phép chia cho hiệu hai mã có thể ra 0; chỉ báo lỗi viết sai, không báo lỗi chia.
    catch (e) { if (!(e instanceof FormulaError)) throw e; if (!e.message.includes('chia được cho 0')) out.push(`${what}: ${e.message.charAt(0).toLowerCase()}${e.message.slice(1)}`); }
    return 0;
  };
  for (const x of s.columns) {
    const parent = x.parentId ? by.get(x.parentId) : null, path = pathOf(x, by); if (x.parentId && parent?.kind !== 'GROUP') out.push(`${x.name}: chỉ đặt được vào một nhóm`);
    if (path.includes(x)) out.push(`${x.name}: không đặt nhóm vào trong chính nó`); if (path.length > MAX_DEPTH) out.push(`${x.name}: tiêu đề tối đa ${MAX_DEPTH} tầng nhóm`);
    if (x.key && (codes.has(x.key) || METRIC_KEYS.has(x.key))) out.push(`Mã ${x.key} trùng với ký hiệu hoặc số liệu có sẵn`);
    if (x.kind === 'FORMULA' && !off.has(x.id)) look(`Cột ${x.name}`, x.formula, false);
  }
  const state = new Map<string, number>(), loop = (key: string): boolean => { if (state.get(key) === 1) return true; if (state.get(key) === 2) return false; state.set(key, 1); const x = on.get(key); let bad = false; if (x?.kind === 'FORMULA') try { bad = refs(x.formula).some(loop); } catch { /* đã báo ở trên */ } state.set(key, 2); return bad; };
  for (const key of on.keys()) if (loop(key)) out.push(`Công thức của ${on.get(key)!.name} quay vòng về chính nó`);
  for (const x of s.checks) if (x.active) look(`Quy tắc ${x.name}`, x.expression, true);
  return out;
}
export function registerTimeSetup(app: FastifyInstance, db: Db) {
  const run = { preHandler: need('time.setup') }, codeVals = (v: Omit<TimeCodeInput, 'updatedAt' | 'anyway'>) => ({ code: v.code, name: v.name, groupName: v.groupName, color: v.color.toLowerCase(), value: v.value, role: v.role, cutsWorkday: v.cutsWorkday, away: v.away, note: v.note, sortOrder: v.sortOrder, active: v.active });
  const columnVals = (v: Omit<TimeColumnInput, 'updatedAt'>) => ({ kind: v.kind, parentId: v.parentId, key: v.kind === 'GROUP' ? '' : v.key, name: v.name, formula: v.kind === 'FORMULA' ? v.formula : '', color: v.color.toLowerCase(), active: v.active }), checkVals = (v: Omit<TimeCheckInput, 'updatedAt'>) => ({ name: v.name, expression: v.expression, message: v.message, active: v.active });
  const dup = (text: string, field: string) => (e: unknown): never => { if (pgCode(e) === '23505') throw new AppError(409, text, { [field]: text }); throw e; };
  /** Sửa thiết lập lần lượt từng người, xong thì soát cả bộ. */
  const edit = <T,>(work: (tx: Tx) => Promise<T>) => db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(710, 1)`); const old = new Set(faults(await setupOf(tx))), r = await work(tx), bad = faults(await setupOf(tx)).find((x) => !old.has(x)); if (bad) throw new AppError(400, bad); return r;
  });
  /** Đổi mã thì sửa theo ở mọi công thức đang nhắc tới. */
  async function rename(tx: Tx, from: string, to: string) {
    if (from === to) return; const re = new RegExp(`\\[\\s*${from.replace(/[.]/g, '\\.')}\\s*\\]`, 'gi'), s = await setupOf(tx);
    for (const x of s.columns) if (re.test(x.formula)) await tx.update(k).set({ formula: x.formula.replace(re, `[${to}]`), updatedAt: new Date() }).where(eq(k.id, x.id)); for (const x of s.checks) if (x.expression.search(re) >= 0) await tx.update(q).set({ expression: x.expression.replace(re, `[${to}]`), updatedAt: new Date() }).where(eq(q.id, x.id));
  }
  const log = (tx: Tx, req: Parameters<typeof record>[1], action: string, entity: string, id: number, summary: string, d?: { before?: Record<string, unknown>; after?: Record<string, unknown> }) => record(tx, req, { area: 'time', action, entity, entityId: id, summary, ...d });

  app.get('/api/time/setup', { preHandler: need('time.view', 'time.edit', 'time.setup') }, async (): Promise<TimeSetup> => {
    const s = await setupOf(db), used = new Map((await db.select({ id: m.codeId, n: count() }).from(m).groupBy(m.codeId)).map((x) => [x.id, x.n]));
    return { codes: s.codes.map((x) => ({ ...codeItem(x), used: used.get(x.id) ?? 0 })), columns: s.columns.map(columnItem), checks: s.checks.map((x) => ({ id: x.id, ...checkVals(x), updatedAt: x.updatedAt.toISOString() })) };
  });

  app.post('/api/time/codes', run, async (req, reply) => {
    const v = parse(TimeCodeInput, req.body); await edit(async (tx) => { const [x] = await tx.insert(c).values(codeVals(v)).returning({ id: c.id }); await log(tx, req, 'CREATE', 'time_code', x!.id, `Thêm ký hiệu ${v.code} (${v.name})`, { after: codeVals(v) }); }).catch(dup('Ký hiệu này đã có', 'code'));
    return reply.status(201).send({ message: `Đã thêm ký hiệu ${v.code}` });
  });
  app.put('/api/time/codes/:id', run, async (req) => {
    const id = idOf(req), v = parse(TimeCodeInput, req.body);
    await edit(async (tx) => {
      const [x] = await tx.select().from(c).where(eq(c.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy ký hiệu'); assertFresh(x, v.updatedAt); const d = diff(codeVals(x), codeVals(v)); if (!d.changed) return;
      if ((x.value !== v.value || x.role !== v.role || x.cutsWorkday !== v.cutsWorkday) && !v.anyway) { const [n] = await tx.select({ n: count() }).from(m).where(eq(m.codeId, id)); if (n!.n) throw new AppError(409, `Ký hiệu ${x.code} đã chấm ${n!.n.toLocaleString('vi-VN')} lần. Đổi cách tính sẽ tính lại mọi tháng chưa khoá; tháng đã khoá giữ nguyên số.`, { anyway: '1' }); }
      await tx.update(c).set({ ...codeVals(v), updatedAt: new Date() }).where(eq(c.id, id)); await rename(tx, x.code, v.code); await log(tx, req, 'UPDATE', 'time_code', id, `Sửa ký hiệu ${v.code}`, d);
    }).catch(dup('Ký hiệu này đã có', 'code'));
    return { message: `Đã lưu ký hiệu ${v.code}` };
  });
  app.delete('/api/time/codes/:id', run, async (req) => {
    const id = idOf(req), code = await edit(async (tx) => { const [x] = await tx.select().from(c).where(eq(c.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy ký hiệu'); const [n] = await tx.select({ n: count() }).from(m).where(eq(m.codeId, id)); if (n!.n) throw new AppError(400, `Ký hiệu ${x.code} đã chấm ${n!.n.toLocaleString('vi-VN')} lần nên phải giữ lại. Hãy chọn ngừng dùng.`); await tx.delete(c).where(eq(c.id, id)); await log(tx, req, 'DELETE', 'time_code', id, `Xoá ký hiệu ${x.code}`, { before: codeVals(x) }); return x.code; });
    return { message: `Đã xoá ký hiệu ${code}` };
  });

  app.post('/api/time/columns', run, async (req, reply) => {
    const v = parse(TimeColumnInput, req.body); await edit(async (tx) => { const [top] = await tx.select({ n: sql<number>`coalesce(max(${k.sortOrder}), 0)::int` }).from(k), [x] = await tx.insert(k).values({ ...columnVals(v), sortOrder: top!.n + 10 }).returning({ id: k.id }); await log(tx, req, 'CREATE', 'time_column', x!.id, `Thêm ${v.kind === 'GROUP' ? 'nhóm' : 'cột'} ${v.name}`, { after: columnVals(v) }); }).catch(dup('Mã cột này đã có', 'key'));
    return reply.status(201).send({ message: `Đã thêm ${v.name}` });
  });
  app.put('/api/time/columns/order', run, async (req) => {
    const v = parse(TimeColumnOrder, req.body); await edit(async (tx) => { for (const x of v.items) { const r = await tx.update(k).set({ parentId: x.parentId, sortOrder: x.sortOrder }).where(eq(k.id, x.id)).returning({ id: k.id }); if (!r.length) throw new AppError(404, 'Có cột vừa bị xoá. Hãy tải lại trang.'); } await log(tx, req, 'UPDATE', 'time_column', 0, 'Sắp lại thứ tự cột của bảng chấm công'); });
    return { message: 'Đã sắp lại' };
  });
  app.put('/api/time/columns/:id', run, async (req) => {
    const id = idOf(req), v = parse(TimeColumnInput, req.body);
    await edit(async (tx) => {
      const [x] = await tx.select().from(k).where(eq(k.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy cột'); assertFresh(x, v.updatedAt); const d = diff(columnVals(x), columnVals(v)); if (!d.changed) return;
      if (x.kind !== v.kind) { const [n] = await tx.select({ n: count() }).from(val).where(eq(val.columnId, id)), [kids] = await tx.select({ n: count() }).from(k).where(eq(k.parentId, id)); if (n!.n || kids!.n) throw new AppError(400, n!.n ? 'Cột đã có số liệu tự nhập nên không đổi loại được' : 'Nhóm còn cột bên trong nên không đổi loại được', { kind: 'Không đổi được' }); }
      await tx.update(k).set({ ...columnVals(v), updatedAt: new Date() }).where(eq(k.id, id)); if (x.key && v.key) await rename(tx, x.key, v.key); await log(tx, req, 'UPDATE', 'time_column', id, `Sửa ${v.kind === 'GROUP' ? 'nhóm' : 'cột'} ${v.name}`, d);
    }).catch(dup('Mã cột này đã có', 'key'));
    return { message: `Đã lưu ${v.name}` };
  });
  app.delete('/api/time/columns/:id', run, async (req) => {
    const id = idOf(req), name = await edit(async (tx) => {
      const [x] = await tx.select().from(k).where(eq(k.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy cột'); const [n] = await tx.select({ n: count() }).from(val).where(eq(val.columnId, id)); if (n!.n) throw new AppError(400, `Cột ${x.name} đã có ${n!.n} ô số liệu nên phải giữ lại. Hãy ẩn cột này.`);
      // Xoá nhóm thì các cột bên trong chuyển ra ngoài một tầng, không mất cột nào.
      await tx.update(k).set({ parentId: x.parentId }).where(eq(k.parentId, id)); await tx.delete(k).where(eq(k.id, id)); await log(tx, req, 'DELETE', 'time_column', id, `Xoá ${x.kind === 'GROUP' ? 'nhóm' : 'cột'} ${x.name}`, { before: columnVals(x) }); return x.name;
    });
    return { message: `Đã xoá ${name}` };
  });

  app.post('/api/time/checks', run, async (req, reply) => { const v = parse(TimeCheckInput, req.body); await edit(async (tx) => { const [x] = await tx.insert(q).values(checkVals(v)).returning({ id: q.id }); await log(tx, req, 'CREATE', 'time_check', x!.id, `Thêm quy tắc ${v.name}`, { after: checkVals(v) }); }); return reply.status(201).send({ message: `Đã thêm quy tắc ${v.name}` }); });
  app.put('/api/time/checks/:id', run, async (req) => { const id = idOf(req), v = parse(TimeCheckInput, req.body); await edit(async (tx) => { const [x] = await tx.select().from(q).where(eq(q.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy quy tắc'); assertFresh(x, v.updatedAt); const d = diff(checkVals(x), checkVals(v)); if (!d.changed) return; await tx.update(q).set({ ...checkVals(v), updatedAt: new Date() }).where(eq(q.id, id)); await log(tx, req, 'UPDATE', 'time_check', id, `Sửa quy tắc ${v.name}`, d); }); return { message: `Đã lưu quy tắc ${v.name}` }; });
  app.delete('/api/time/checks/:id', run, async (req) => { const id = idOf(req); await edit(async (tx) => { const [x] = await tx.delete(q).where(eq(q.id, id)).returning(); if (!x) throw new AppError(404, 'Không tìm thấy quy tắc'); await log(tx, req, 'DELETE', 'time_check', id, `Xoá quy tắc ${x.name}`, { before: checkVals(x) }); }); return { message: 'Đã xoá quy tắc' }; });

  const KINDS = ['HOLIDAY', 'WORKDAY'] as const, KIND = { HOLIDAY: 'ngày nghỉ, lễ', WORKDAY: 'ngày làm bù' };
  app.get('/api/time/calendar', async (req): Promise<CalendarItem[]> => {
    const { year } = parse(z.object({ year: z.coerce.number().int().min(2000).max(2100) }), req.query);
    return (await db.select().from(cal).where(and(inArray(cal.kind, [...KINDS]), gte(cal.day, `${year}-01-01`), lte(cal.day, `${year}-12-31`))).orderBy(asc(cal.day))).map((x) => ({ id: x.id, day: x.day, kind: x.kind as CalendarItem['kind'], name: x.name, note: x.note, auto: x.ruleKey !== '' }));
  });
  app.post('/api/time/calendar', run, async (req, reply) => {
    const v = parse(CalendarInput, req.body);
    await db.transaction(async (tx) => {
      const [other] = await tx.select().from(cal).where(and(eq(cal.day, v.day), inArray(cal.kind, [...KINDS]), ne(cal.kind, v.kind))); if (other) throw new AppError(409, `Ngày ${dmyy(v.day)} đang là ${KIND[other.kind as keyof typeof KIND]}. Hãy bỏ mục đó trước.`, { day: 'Ngày này đã khai' });
      const [x] = await tx.insert(cal).values({ ...v, createdBy: sessionOf(req).me.id }).onConflictDoUpdate({ target: [cal.day, cal.kind], set: { name: v.name, note: v.note, ruleKey: '' } }).returning({ id: cal.id }); await log(tx, req, 'CREATE', 'calendar_day', x!.id, `Đặt ngày ${dmyy(v.day)} là ${KIND[v.kind]}: ${v.name}`);
    });
    return reply.status(201).send({ message: `Đã lưu ngày ${dmyy(v.day)}` });
  });
  app.put('/api/time/calendar/year', run, async (req) => {
    const v = parse(CalendarYearInput, req.body), days = [...new Map(v.days.map((d) => [d.day, d])).values()]; if (days.some((d) => !d.day.startsWith(String(v.year)))) throw new AppError(400, `Có ngày không thuộc năm ${v.year}`);
    const added = await db.transaction(async (tx) => {
      const inYear = and(gte(cal.day, `${v.year}-01-01`), lte(cal.day, `${v.year}-12-31`)); await tx.delete(cal).where(and(eq(cal.kind, 'HOLIDAY'), ne(cal.ruleKey, ''), inYear));
      const kept = new Set((await tx.select({ d: cal.day }).from(cal).where(and(inArray(cal.kind, [...KINDS]), inYear))).map((x) => x.d)), put = days.filter((d) => !kept.has(d.day)); if (put.length) await tx.insert(cal).values(put.map((d) => ({ ...d, kind: 'HOLIDAY' as const, createdBy: sessionOf(req).me.id })));
      await log(tx, req, 'UPDATE', 'calendar_day', v.year, `Lưu lịch nghỉ lễ năm ${v.year}: ${put.length} ngày`, { after: Object.fromEntries(put.map((d) => [dmyy(d.day), d.name])) }); return put.length;
    });
    return { message: `Đã lưu ${added} ngày nghỉ lễ năm ${v.year}` };
  });
  app.delete('/api/time/calendar/:id', run, async (req) => {
    const id = idOf(req), day = await db.transaction(async (tx) => { const [x] = await tx.delete(cal).where(and(eq(cal.id, id), inArray(cal.kind, [...KINDS]))).returning(); if (!x) throw new AppError(404, 'Không tìm thấy ngày này'); await log(tx, req, 'DELETE', 'calendar_day', id, `Bỏ ${KIND[x.kind as keyof typeof KIND]} ${dmyy(x.day)}: ${x.name}`); return x.day; });
    return { message: `Đã bỏ ngày ${dmyy(day)}` };
  });
}
