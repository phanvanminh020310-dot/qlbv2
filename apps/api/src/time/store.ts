/** Dựng bảng chấm công của một đơn vị trong một tháng. */
import { and, asc, eq, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { TimeCodeItem, TimeColumnItem, TimeRow, TimeSheet } from '@qlbs/contracts';
import { LIFETIME_METRICS, addMonths, autoRemark, computeColumns, dayClass, dayLocked, evaluate, leaves, monthDays, monthLocked, refs, remarkWords, restCredits, round, timeMetrics, toNumber, today, unitOn, worksOn, type LockPolicy, type Mark, type RestExpiry, type WorkCalendar } from '@qlbs/rules';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { leavesOf } from '../people/periods.ts';
import type { Settings } from '../settings/service.ts';

export type Reader = Pick<Db, 'select' | 'selectDistinct'>;
const { timeCodes, timeMarks: m, timeNotes: n, timeColumns, timeValues: val, timeChecks, timeMonths, people: p, personUnits: pu, personLeaves, personPositions: pp, catalogItems: c, calendarDays } = t;
export interface TimeRules { lock: LockPolicy; expiry: RestExpiry; order: 'POSITION' | 'PROFESSION'; showType: boolean; countTitle: string; /** Cột chữ được tự điền và lời ghi cho từng ký hiệu. */ remark: { column: string; words: ReadonlyMap<string, string> } }
/** Đọc trước khi mở giao dịch. */
export const rulesOf = async (conf: Settings): Promise<TimeRules> => ({ lock: await conf.get<LockPolicy>('time.lock'), expiry: await conf.get<RestExpiry>('time.restExpiry'), order: await conf.get<'POSITION' | 'PROFESSION'>('time.order'), showType: await conf.get<boolean>('time.showType'), countTitle: await conf.get<string>('time.countTitle'), remark: { column: (await conf.get<string>('time.remarkColumn')).toUpperCase(), words: remarkWords(await conf.get<string>('time.remarkWords')) } });
export const codeItem = (x: typeof timeCodes.$inferSelect): TimeCodeItem => ({ id: x.id, code: x.code, name: x.name, groupName: x.groupName, color: x.color, value: x.value, role: x.role, cutsWorkday: x.cutsWorkday, away: x.away, note: x.note, sortOrder: x.sortOrder, active: x.active, updatedAt: x.updatedAt.toISOString() });
export const columnItem = (x: typeof timeColumns.$inferSelect): TimeColumnItem => ({ id: x.id, kind: x.kind, parentId: x.parentId, key: x.key, name: x.name, formula: x.formula, color: x.color, sortOrder: x.sortOrder, active: x.active, updatedAt: x.updatedAt.toISOString() });

export async function setupOf(db: Reader) {
  const [codes, columns, checks] = await Promise.all([db.select().from(timeCodes).orderBy(asc(timeCodes.sortOrder), asc(timeCodes.code)), db.select().from(timeColumns).orderBy(asc(timeColumns.sortOrder), asc(timeColumns.id)), db.select().from(timeChecks).orderBy(asc(timeChecks.id))]);
  return { codes, columns, checks };
}
export type Setup = Awaited<ReturnType<typeof setupOf>>;
export async function calendarOf(db: Reader): Promise<WorkCalendar & { names: Map<string, string> }> {
  const l = await db.select().from(calendarDays).where(inArray(calendarDays.kind, ['HOLIDAY', 'OFF', 'WORKDAY'])), holidays = new Set(l.filter((x) => x.kind !== 'WORKDAY').map((x) => x.day)), workdays = new Set(l.filter((x) => x.kind === 'WORKDAY').map((x) => x.day));
  return { holidays, workdays, names: new Map([...l].sort((a, b) => Number(a.kind !== 'WORKDAY') - Number(b.kind !== 'WORKDAY')).map((x) => [x.day, x.name])) };
}
/** Khoảng ngày đủ để tính một tháng: nghỉ bù chỉ nối sang tháng liền kề, trừ khi không giới hạn. */
export const spanOf = (from: string, to: string, expiry: RestExpiry, lifetime = false) => expiry === 'NONE' || lifetime ? undefined : and(gte(m.day, `${addMonths(from, -1)}-01`), lt(m.day, `${addMonths(to, 2)}-01`));
export async function marksOf(db: Reader, ids: number[], span: ReturnType<typeof spanOf>) {
  return ids.length ? db.select({ personId: m.personId, day: m.day, unitId: m.unitId, code: timeCodes.code }).from(m).innerJoin(timeCodes, eq(timeCodes.id, m.codeId)).where(and(inArray(m.personId, ids), span)).orderBy(asc(m.day), asc(timeCodes.sortOrder), asc(timeCodes.code)) : [];
}
export async function historyOf(db: Reader, ids: number[]) {
  const by = new Map<number, { fromDay: string; unitId: number }[]>(); if (!ids.length) return by;
  for (const h of await db.select().from(pu).where(inArray(pu.personId, ids)).orderBy(asc(pu.personId), asc(pu.fromDay))) { const l = by.get(h.personId); if (l) l.push(h); else by.set(h.personId, [h]); }
  return by;
}
export const usesLifetime = (s: Setup) => [...s.columns.filter((x) => x.active).map((x) => x.formula), ...s.checks.filter((x) => x.active).map((x) => x.expression)].some((f) => LIFETIME_METRICS.some((k) => f.includes(k)));

/** Người có mặt trên bảng: thuộc đơn vị trong tháng, hoặc đã có dữ liệu tại đơn vị trong tháng dù nay đã chuyển hay nghỉ. */
async function staffOf(db: Reader, unitId: number, month: string, only?: number[]) {
  const from = `${month}-01`, to = `${addMonths(month, 1)}-01`, here = [
    db.select({ x: m.personId }).from(m).where(and(eq(m.unitId, unitId), gte(m.day, from), lt(m.day, to))), db.select({ x: n.personId }).from(n).where(and(eq(n.unitId, unitId), gte(n.day, from), lt(n.day, to))), db.select({ x: val.personId }).from(val).where(and(eq(val.unitId, unitId), eq(val.month, month)))];
  const kept = or(...here.map((q) => inArray(p.id, q)))!, near = or(eq(p.unitId, unitId), inArray(p.id, db.select({ x: pu.personId }).from(pu).where(and(eq(pu.unitId, unitId), lt(pu.fromDay, to)))));
  return db.select({ id: p.id, name: p.fullName, staffCode: p.staffCode, unitId: p.unitId, active: sql<boolean>`${p.active} and ${p.deletedAt} is null`, kept: sql<boolean>`${kept}`, professionId: p.professionId, typeId: p.employeeTypeId }).from(p).where(and(only ? inArray(p.id, only) : undefined, or(kept, and(near, isNull(p.deletedAt), or(eq(p.active, true), inArray(p.id, db.select({ x: personLeaves.personId }).from(personLeaves).where(gte(personLeaves.lastDay, from))))))));
}
export interface Context { setup: Setup; rules: TimeRules; cal: Awaited<ReturnType<typeof calendarOf>> }
export const contextOf = async (db: Reader, rules: TimeRules): Promise<Context> => { const [setup, cal] = await Promise.all([setupOf(db), calendarOf(db)]); return { setup, cal, rules }; };

export async function rowsOf(db: Reader, x: Context, unitId: number, month: string, only?: number[]): Promise<TimeRow[]> {
  const { setup, rules, cal } = x, days = monthDays(month), from = days[0]!, to = days.at(-1)!, all = await staffOf(db, unitId, month, only), history = await historyOf(db, all.map((s) => s.id)), leaves_ = await leavesOf(db, all.map((s) => s.id));
  const home = (s: (typeof all)[number], d: string) => unitOn(history.get(s.id) ?? [], s.unitId, d) === unitId && worksOn(leaves_.get(s.id), d), staff = all.filter((s) => s.kept || days.some((d) => home(s, d))), ids = staff.map((s) => s.id); if (!ids.length) return [];
  const [marks, notes, typed, cats, posts] = await Promise.all([
    marksOf(db, ids, spanOf(month, month, rules.expiry, usesLifetime(setup))), db.select().from(n).where(and(eq(n.unitId, unitId), inArray(n.personId, ids), gte(n.day, from), lte(n.day, to))), db.select().from(val).where(and(eq(val.unitId, unitId), eq(val.month, month), inArray(val.personId, ids))),
    db.select({ id: c.id, name: c.name, sort: c.sortOrder }).from(c), db.select({ personId: pp.personId, name: c.name, sort: c.sortOrder }).from(pp).innerJoin(c, eq(c.id, pp.positionId)).where(inArray(pp.personId, ids)).orderBy(asc(c.sortOrder), asc(c.name))]);
  const group = <T extends { personId: number }>(l: T[]) => { const g = new Map<number, T[]>(); for (const v of l) { const a = g.get(v.personId); if (a) a.push(v); else g.set(v.personId, [v]); } return g; }, M = group(marks), N = group(notes), V = group(typed), P = group(posts), cat = new Map(cats.map((v) => [v.id, v]));
  const columns = leaves(setup.columns), formulas = columns.filter((v) => v.kind === 'FORMULA'), manual = columns.filter((v) => v.kind !== 'FORMULA'), active = setup.codes.filter((v) => v.active), noted = columns.find((v) => v.kind === 'TEXT' && v.key === rules.remark.column), checks = setup.checks.filter((v) => v.active).map((v) => ({ ...v, cols: manual.filter((k) => refs(v.expression).includes(k.key)) })).filter((v) => v.cols.length), INF = 1e9;
  const rank = (s: (typeof staff)[number]) => [rules.order === 'POSITION' ? P.get(s.id)?.[0]?.sort ?? INF : 0, cat.get(s.professionId ?? 0)?.sort ?? INF, s.id], ranks = new Map(staff.map((s) => [s.id, rank(s)]));
  staff.sort((a, b) => { const q = ranks.get(a.id)!, r = ranks.get(b.id)!; return q[0]! - r[0]! || q[1]! - r[1]! || q[2]! - r[2]!; });
  return staff.map((s): TimeRow => {
    const mine = M.get(s.id) ?? [], list: Mark[] = mine.map((v) => ({ day: v.day, code: v.code, here: v.unitId === unitId })), member = history.has(s.id) || leaves_.has(s.id) ? new Set(days.filter((d) => home(s, d))) : null, shown: Record<string, string[]> = {}, counts: Record<string, number> = Object.fromEntries(active.map((v) => [v.code, 0])), worth = new Map(active.map((v) => [v.code, v.value]));
    for (const v of mine) { if (v.unitId !== unitId || v.day < from || v.day > to) continue; (shown[v.day] ??= []).push(v.code); if (worth.has(v.code) && (!member || member.has(v.day))) counts[v.code] = round(counts[v.code]! + worth.get(v.code)!); }
    const r = timeMetrics({ days, member, codes: setup.codes, marks: list, cal, expiry: rules.expiry }), text = new Map((V.get(s.id) ?? []).map((v) => [v.columnId, v.value])), typedVals = Object.fromEntries(manual.map((k) => [k.key, text.get(k.id) ?? ''])), vars = { ...counts, ...r.values, ...typedVals }, done = computeColumns(formulas, vars), full = { ...vars, ...done.values }, problems: Record<string, string> = { ...done.errors };
    for (const k of checks) { if (!k.cols.some((v) => typedVals[v.key]!.trim())) continue; let ok = false; try { ok = !!evaluate(k.expression, full); } catch { /* điều kiện hỏng coi như chưa thoả */ } if (!ok) for (const v of k.cols) problems[v.key] ??= k.message || k.name; }
    const auto = noted ? autoRemark(days, list, cal, rules.remark.words, typedVals[noted.key]) : '';
    return { id: s.id, name: s.name, staffCode: s.staffCode, title: P.get(s.id)?.map((v) => v.name).join('; ') || cat.get(s.professionId ?? 0)?.name || '', employeeType: cat.get(s.typeId ?? 0)?.name ?? '', member: member && member.size < days.length ? [...member] : null, marks: shown, notes: Object.fromEntries((N.get(s.id) ?? []).map((v) => [v.day, v.note])),
      values: { ...counts, ...Object.fromEntries(manual.map((k) => [k.key, k.kind === 'NUMBER' && typedVals[k.key] ? toNumber(typedVals[k.key]) : typedVals[k.key]!])), ...done.values }, warnings: r.warnings, problems, ...(auto ? { auto: { [noted!.key]: auto } } : {}), rest: restCredits(setup.codes, list, cal, rules.expiry, days) };
  });
}
export const daysOf = (month: string, x: Context, now = today()): TimeSheet['days'] => monthDays(month).map((day) => ({ day, type: dayClass(day, x.cal), name: x.cal.names.get(day) ?? '', locked: dayLocked(day, now, x.rules.lock) }));
export const stateOf = async (db: Reader, unitId: number, month: string) => (await db.select().from(timeMonths).where(and(eq(timeMonths.unitId, unitId), eq(timeMonths.month, month))))[0];
export const valuesLocked = (month: string, r: TimeRules) => monthLocked(month, today(), r.lock);
