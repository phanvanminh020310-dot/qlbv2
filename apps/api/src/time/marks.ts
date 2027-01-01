/** Ghi ký hiệu, ghi chú và số tự nhập vào bảng tháng. */
import type { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { MarksInput, ValuesInput, type Me, type TimeRows } from '@qlbs/contracts';
import { EXPIRY_TEXT, addMonths, dm, dmyy, dayLocked, monthOf, restLedger, restProblem, today, unitOn, worksOn, type Mark, type TimeCode, type WorkCalendar } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { can, canIn } from '../lib/reach.ts';
import { leavesOf } from '../people/periods.ts';
import { unitNames } from '../people/service.ts';
import type { Settings } from '../settings/service.ts';
import { calendarOf, contextOf, historyOf, marksOf, rowsOf, rulesOf, setupOf, spanOf, stateOf, valuesLocked, type TimeRules } from './store.ts';

const { timeCodes, timeMarks: m, timeNotes: n, timeValues: val, people } = t;
/** Nhiều người chấm cùng lúc được, nhưng không ai chấm lọt vào lúc bảng đang được nộp hay khoá. */
export const monthGate = (tx: Tx, unitId: number, month: string, alone: boolean) => tx.execute(sql`select ${sql.raw(alone ? 'pg_advisory_xact_lock' : 'pg_advisory_xact_lock_shared')}(${unitId}::int, ${Number(month.replace('-', ''))}::int)`);
async function assertOpen(tx: Tx, me: Me, unitId: number, month: string) {
  if (!canIn(me, 'time.edit', unitId)) throw new AppError(403, 'Bạn không được chấm công cho đơn vị này');
  await monthGate(tx, unitId, month, false); const s = await stateOf(tx, unitId, month);
  if (s?.state === 'LOCKED') throw new AppError(409, 'Bảng tháng này đã khoá. Muốn sửa thì phải mở khoá trước.');
  if (s?.state === 'SENT' && !can(me, 'time.setup')) throw new AppError(409, 'Bảng tháng này đã nộp. Hãy rút lại rồi sửa.');
}
/** Khoá dòng người theo thứ tự số để hai lần lưu cùng lúc không giẫm nhau. */
async function staff(tx: Tx, ids: number[]) {
  const l = await tx.select({ id: people.id, name: people.fullName, staffCode: people.staffCode, unitId: people.unitId, active: people.active, deletedAt: people.deletedAt }).from(people).where(inArray(people.id, ids)).orderBy(asc(people.id)).for('update');
  if (l.length !== ids.length) throw new AppError(404, 'Có người không còn trong danh sách'); return new Map(l.map((p) => [p.id, p]));
}
/** Chỉ chặn khi phần sai tăng lên: bảng cũ đã sai sẵn vẫn sửa được ô khác. */
function assertRest(who: string, codes: TimeCode[], before: Mark[], after: Mark[], touched: Set<string>, cal: WorkCalendar & { names: Map<string, string> }, expiry: TimeRules['expiry']) {
  const role = new Map(codes.map((c) => [c.code, c.role])), old = new Map(restLedger(codes, before, cal, expiry).days.map((d) => [d.day, d.excess])), now = restLedger(codes, after, cal, expiry), n = (l: Mark[], day: string, r: string) => l.filter((x) => x.day === day && role.get(x.code) === r).length;
  const bad = now.days.find((d) => d.excess > 0 && d.excess > (old.get(d.day) ?? 0)); if (!bad) return;
  if (!bad.problem || touched.has(bad.day) || bad.problem === 'OFF_DAY' || bad.problem === 'TOO_MUCH') throw new AppError(409, `Chưa lưu được nghỉ bù ngày ${dmyy(bad.day)} của ${who}: ${restProblem(bad, now.limit, cal, expiry)}.`);
  const days = [...touched].sort(), lost = days.filter((d) => n(after, d, 'DUTY') < n(before, d, 'DUTY')), added = days.filter((d) => n(after, d, 'REST') > 0 && n(after, d, 'REST') >= n(before, d, 'REST')), list = (l: string[]) => l.map(dmyy).join(', ');
  if (lost.length) throw new AppError(409, `Chưa bỏ được ca trực ngày ${list(lost)} của ${who}: nghỉ bù ngày ${dmyy(bad.day)} đang trừ vào ca này. Hãy bỏ nghỉ bù ngày ${dmyy(bad.day)} trước.`);
  if (added.length) throw new AppError(409, `Chưa lưu được nghỉ bù ngày ${list(added)} của ${who}: ca trực còn lại đã dùng cho nghỉ bù ngày ${dmyy(bad.day)} (${EXPIRY_TEXT[expiry]}).`);
  throw new AppError(409, `Chưa đổi được ngày ${list(days)} của ${who}: nghỉ bù ngày ${dmyy(bad.day)} sẽ không còn ca trực để trừ.`);
}
const cellsJson = (l: object[]) => sql`${JSON.stringify(l)}::jsonb`;

export function registerTimeMarks(app: FastifyInstance, db: Db, conf: Settings) {
  app.put('/api/time/marks', async (req): Promise<TimeRows> => {
    const v = parse(MarksInput, req.body), { me } = sessionOf(req), rules = await rulesOf(conf), now = today(), days = [...new Set(v.cells.map((x) => x.day))].sort(), month = monthOf(days[0]!), ids = [...new Set(v.cells.map((x) => x.personId))].sort((a, b) => a - b), key = (p: number, d: string) => `${p}|${d}`;
    if (days.some((d) => monthOf(d) !== month)) throw new AppError(400, 'Mỗi lần chỉ lưu trong một tháng'); if (new Set(v.cells.map((x) => key(x.personId, x.day))).size !== v.cells.length) throw new AppError(400, 'Có ô bị gửi hai lần');
    const shut = days.find((d) => dayLocked(d, now, rules.lock)); if (shut && !can(me, 'time.setup')) throw new AppError(409, `Ngày ${dmyy(shut)} đã khoá theo quy định của bệnh viện`);
    const changed = await db.transaction(async (tx) => {
      await assertOpen(tx, me, v.unitId, month); const who = await staff(tx, ids), [{ codes }, cal, history, leaves] = await Promise.all([setupOf(tx), calendarOf(tx), historyOf(tx, ids), leavesOf(tx, ids)]), byCode = new Map(codes.map((c) => [c.code, c]));
      const all = await marksOf(tx, ids, spanOf(month, month, rules.expiry)), notes = new Map((await tx.select().from(n).where(and(inArray(n.personId, ids), inArray(n.day, days)))).map((x) => [key(x.personId, x.day), x])), cells = new Map<string, (typeof all)[number][]>(); for (const x of all) { const k = key(x.personId, x.day), l = cells.get(k); if (l) l.push(x); else cells.set(k, [x]); }
      const add: { p: number; d: string; c: number }[] = [], del: typeof add = [], noteSet: { personId: number; day: string; unitId: number; note: string; by: number }[] = [], noteDel: { p: number; d: string }[] = [], before: Record<string, unknown> = {}, after: Record<string, unknown> = {}, lines: string[] = [], pair = new Map<number, Set<string>>();
      const twins = new Set([...who.values()].map((p) => p.name).filter((x, i, l) => l.indexOf(x) !== i));
      for (const x of v.cells) {
        const p = who.get(x.personId)!, k = key(x.personId, x.day), cur = cells.get(k) ?? [], old = cur.map((c) => c.code), note = notes.get(k), label = `${p.name}${twins.has(p.name) ? ` (${p.staffCode || p.id})` : ''} ${dm(x.day)}`;
        // Xét trước: đơn vị đang xem thấy ô này trống, nên báo "người khác vừa sửa" thì tải lại bao nhiêu lần cũng không hiểu vì sao.
        const other = cur.find((c) => c.unitId !== v.unitId)?.unitId ?? (note && note.unitId !== v.unitId ? note.unitId : null);
        if (other) throw new AppError(409, `${(await unitNames(tx, [other])).get(other)} đã ${old.length ? `chấm ${old.join(', ')}` : 'ghi chú'} ngày ${dm(x.day)} cho ${p.name}. Muốn đổi thì sửa ở bảng của đơn vị đó.`);
        if (x.was && [...x.was].sort().join() !== [...old].sort().join()) throw new AppError(409, `Ô ngày ${dm(x.day)} của ${p.name} vừa được người khác sửa. Bảng đã tải lại, hãy xem rồi sửa tiếp.`, { stale: '1' });
        for (const c of x.codes ?? []) { const def = byCode.get(c); if (!def) throw new AppError(400, `Không có ký hiệu ${c}`); if (!def.active && !old.includes(c)) throw new AppError(400, `Ký hiệu ${c} đã ngừng dùng`); }
        if ((x.codes?.length && !old.length) || (x.note && !note)) {
          // Người đã ghi ngày nghỉ thì vẫn chấm bù được các ngày còn làm việc.
          const left = leaves.get(p.id);
          if (p.deletedAt || (!p.active && !left)) throw new AppError(409, `${p.name} không còn làm việc nên không chấm mới được`);
          if (!worksOn(left, x.day)) throw new AppError(409, `${p.name} đã nghỉ việc, không chấm ngày ${dmyy(x.day)} được`);
          if (unitOn(history.get(p.id) ?? [], p.unitId, x.day) !== v.unitId) throw new AppError(409, `${p.name} không thuộc đơn vị này vào ngày ${dmyy(x.day)}`);
        }
        if (x.codes && [...x.codes].sort().join() !== [...old].sort().join()) {
          for (const c of x.codes) if (!old.includes(c)) add.push({ p: p.id, d: x.day, c: byCode.get(c)!.id }); for (const c of old) if (!x.codes.includes(c)) del.push({ p: p.id, d: x.day, c: byCode.get(c)!.id });
          if ([...old, ...x.codes].some((c) => ['DUTY', 'REST'].includes(byCode.get(c)!.role))) { const s = pair.get(p.id); if (s) s.add(x.day); else pair.set(p.id, new Set([x.day])); }
          before[label] = old.join(', '); after[label] = x.codes.join(', '); lines.push(`${label}: ${old.join('+') || 'trống'} thành ${x.codes.join('+') || 'trống'}`);
        }
        if (x.note !== undefined && x.note !== (note?.note ?? '')) {
          if (x.note) noteSet.push({ personId: p.id, day: x.day, unitId: v.unitId, note: x.note, by: me.id }); else noteDel.push({ p: p.id, d: x.day });
          before[`Ghi chú ${label}`] = note?.note ?? ''; after[`Ghi chú ${label}`] = x.note; lines.push(`${label}: ghi chú ${x.note ? `"${x.note}"` : 'đã bỏ'}`);
        }
      }
      if (!lines.length) return 0;
      const wanted = new Map(v.cells.filter((x) => x.codes).map((x) => [key(x.personId, x.day), x.codes!]));
      for (const [id, touched] of pair) {
        const mine = all.filter((x) => x.personId === id).map((x) => ({ day: x.day, code: x.code, here: x.unitId === v.unitId })), next = [...mine.filter((x) => !wanted.has(key(id, x.day))), ...v.cells.filter((x) => x.personId === id && x.codes).flatMap((x) => x.codes!.map((code) => ({ day: x.day, code, here: true })))];
        assertRest(who.get(id)!.name, codes, mine, next, touched, cal, rules.expiry);
      }
      if (del.length) await tx.execute(sql`delete from ${m} x using jsonb_to_recordset(${cellsJson(del)}) as r(p int, d date, c int) where x.person_id = r.p and x.day = r.d and x.code_id = r.c`);
      if (add.length) await tx.execute(sql`insert into ${m} (person_id, day, code_id, unit_id, by) select r.p, r.d, r.c, ${v.unitId}::int, ${me.id}::int from jsonb_to_recordset(${cellsJson(add)}) as r(p int, d date, c int)`);
      if (noteDel.length) await tx.execute(sql`delete from ${n} x using jsonb_to_recordset(${cellsJson(noteDel)}) as r(p int, d date) where x.person_id = r.p and x.day = r.d`);
      if (noteSet.length) await tx.insert(n).values(noteSet).onConflictDoUpdate({ target: [n.personId, n.day], set: { note: sql`excluded.note`, by: me.id, at: new Date() } });
      await record(tx, req, { area: 'time', action: 'MARK', entity: 'time_month', entityId: `${v.unitId}:${month}`, unitId: v.unitId, summary: `Chấm công tháng ${month.slice(5)}/${month.slice(0, 4)}, ${lines.length} ô: ${lines.slice(0, 6).join('; ')}${lines.length > 6 ? '…' : ''}`, before, after });
      return lines.length;
    });
    return { message: changed ? `Đã lưu ${changed} ô` : 'Không có gì thay đổi', rows: await rowsOf(db, await contextOf(db, rules), v.unitId, month, ids) };
  });

  app.put('/api/time/values', async (req): Promise<TimeRows> => {
    const v = parse(ValuesInput, req.body), { me } = sessionOf(req), rules = await rulesOf(conf), ids = [...new Set(v.cells.map((x) => x.personId))].sort((a, b) => a - b), key = (p: number, c: number) => `${p}|${c}`;
    if (valuesLocked(v.month, rules) && !can(me, 'time.setup')) throw new AppError(409, 'Tháng này đã khoá theo quy định của bệnh viện');
    const changed = await db.transaction(async (tx) => {
      await assertOpen(tx, me, v.unitId, v.month); const who = await staff(tx, ids), { columns } = await setupOf(tx), history = await historyOf(tx, ids), leaves = await leavesOf(tx, ids), by = new Map(columns.filter((c) => c.active && (c.kind === 'NUMBER' || c.kind === 'TEXT')).map((c) => [c.id, c]));
      const cur = new Map((await tx.select().from(val).where(and(eq(val.unitId, v.unitId), eq(val.month, v.month), inArray(val.personId, ids)))).map((x) => [key(x.personId, x.columnId), x.value])), had = new Set([...cur.keys()].map((k) => Number(k.split('|')[0]))), end = `${addMonths(v.month, 1)}-01`;
      const [marked] = await Promise.all([tx.selectDistinct({ id: m.personId }).from(m).where(and(eq(m.unitId, v.unitId), inArray(m.personId, ids), gte(m.day, `${v.month}-01`), lt(m.day, end)))]); for (const x of marked) had.add(x.id);
      const set: (typeof val.$inferInsert)[] = [], lines: string[] = [], before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
      for (const x of v.cells) {
        const c = by.get(x.columnId), p = who.get(x.personId)!, old = cur.get(key(x.personId, x.columnId)) ?? ''; if (!c) throw new AppError(400, 'Chỉ cột tự nhập đang dùng mới ghi được');
        const value = c.kind === 'NUMBER' ? x.value.replace(',', '.') : x.value; if (value === old) continue;
        if (c.kind === 'NUMBER' && value && !/^\d{1,6}(\.\d{1,4})?$/.test(value)) throw new AppError(400, `${c.name} của ${p.name}: chỉ nhập số từ 0 trở lên`);
        if (value && !had.has(p.id)) { const h = history.get(p.id) ?? [], inMonth = h.length ? h.some((y, i) => y.unitId === v.unitId && y.fromDay < end && (h[i + 1]?.fromDay ?? '9999') > `${v.month}-01`) : p.unitId === v.unitId; if (p.deletedAt || (!p.active && !leaves.get(p.id)?.some((l) => l.lastDay >= `${v.month}-01`)) || !inMonth) throw new AppError(409, `${p.name} không thuộc đơn vị này trong tháng ${v.month.slice(5)}/${v.month.slice(0, 4)}`); }
        if (value) set.push({ unitId: v.unitId, month: v.month, personId: p.id, columnId: c.id, value, by: me.id }); else await tx.delete(val).where(and(eq(val.unitId, v.unitId), eq(val.month, v.month), eq(val.personId, p.id), eq(val.columnId, c.id)));
        const k = `${c.name}, ${p.name}`; before[k] = old; after[k] = value; lines.push(`${k}: ${old || 'trống'} thành ${value || 'trống'}`);
      }
      if (!lines.length) return 0;
      if (set.length) await tx.insert(val).values(set).onConflictDoUpdate({ target: [val.unitId, val.month, val.personId, val.columnId], set: { value: sql`excluded.value`, by: me.id, at: new Date() } });
      await record(tx, req, { area: 'time', action: 'VALUE', entity: 'time_month', entityId: `${v.unitId}:${v.month}`, unitId: v.unitId, summary: `Nhập số liệu tháng ${v.month.slice(5)}/${v.month.slice(0, 4)}, ${lines.length} ô: ${lines.slice(0, 6).join('; ')}${lines.length > 6 ? '…' : ''}`, before, after });
      return lines.length;
    });
    return { message: changed ? `Đã lưu ${changed} ô` : 'Không có gì thay đổi', rows: await rowsOf(db, await contextOf(db, rules), v.unitId, v.month, ids) };
  });
}
