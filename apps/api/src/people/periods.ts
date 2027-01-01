/** Ai còn làm ở đâu, từ ngày nào đến ngày nào. Mọi bảng chấm theo ngày đọc ở đây, không tự suy từ hồ sơ. */
import { and, asc, eq, inArray, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import { addDays, dm, monthOf, type Leave } from '@qlbs/rules';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { today } from '../lib/text.ts';

const { personLeaves: lv, personRequests: rq, people: p, personUnits: pu, grants: g, sessions, timeMarks: m, timeNotes: n, timeMonths: mo } = t;

export async function leavesOf(db: Pick<Db, 'select'>, ids: number[]): Promise<Map<number, Leave[]>> {
  const by = new Map<number, Leave[]>(); if (!ids.length) return by;
  for (const x of await db.select().from(lv).where(inArray(lv.personId, ids)).orderBy(asc(lv.personId), asc(lv.lastDay))) { const l = by.get(x.personId); if (l) l.push(x); else by.set(x.personId, [x]); }
  return by;
}
/** Bảng từ tháng đó trở đi đã nộp hoặc khoá thì số không được tự đổi. Chuỗi rỗng là được. */
export async function shutMonth(db: Pick<Db, 'select'>, unitId: number | null, fromDay: string): Promise<string> {
  if (!unitId) return '';
  const [x] = await db.select({ month: mo.month, state: mo.state }).from(mo).where(and(eq(mo.unitId, unitId), sql`${mo.month} >= ${monthOf(fromDay)}`, ne(mo.state, 'OPEN'))).orderBy(asc(mo.month)).limit(1);
  return x ? `Bảng chấm công tháng ${x.month.slice(5)}/${x.month.slice(0, 4)} đã ${x.state === 'LOCKED' ? 'khoá' : 'nộp'}. Hãy trả lại hoặc mở khoá bảng trước, hoặc chọn ngày muộn hơn.` : '';
}
/** Vì sao chưa ghi được ngày nghỉ: đã chấm sau ngày đó, hoặc bảng tháng liên quan đã nộp, đã khoá. Chuỗi rỗng là ghi được. */
export async function leaveBlocked(db: Pick<Db, 'select'>, personId: number, unitId: number | null, lastDay: string): Promise<string> {
  const after = await db.select({ day: m.day }).from(m).where(and(eq(m.personId, personId), sql`${m.day} > ${lastDay}`)).orderBy(asc(m.day));
  const noted = await db.select({ day: n.day }).from(n).where(and(eq(n.personId, personId), sql`${n.day} > ${lastDay}`));
  const days = [...new Set([...after, ...noted].map((x) => x.day))].sort();
  if (days.length) return `Đã có dấu chấm công hoặc ghi chú sau ngày làm việc cuối: ${days.slice(0, 10).map(dm).join(', ')}${days.length > 10 ? ` và ${days.length - 10} ngày nữa` : ''}. Hãy bỏ các dấu đó trên bảng chấm công trước, hoặc chọn ngày muộn hơn.`;
  return shutMonth(db, unitId, addDays(lastDay, 1));
}
/** Đổi khoa trong hồ sơ. Quyền "khoa mình" không tự đi theo sang khoa mới: gỡ và trả lại danh sách để hoàn tác được. */
export async function settleMove(tx: Tx, personId: number, unitId: number) {
  await tx.update(p).set({ unitId, updatedAt: new Date() }).where(eq(p.id, personId));
  return tx.delete(g).where(and(eq(g.personId, personId), eq(g.scope, 'HOME'))).returning();
}
export async function stopWorking(tx: Tx, personId: number) {
  await tx.update(p).set({ active: false, updatedAt: new Date() }).where(eq(p.id, personId));
  await tx.delete(sessions).where(eq(sessions.personId, personId));
}
/** Đến ngày thì áp dụng những gì đã báo trước. Chỉ đụng tới người có phiếu hoặc có dòng nghỉ, dữ liệu cũ không bị động đến. */
export async function applyDue(db: Db, day = today()) {
  await db.transaction(async (tx) => {
    const due = await tx.select().from(rq).where(and(eq(rq.kind, 'MOVE'), eq(rq.state, 'DONE'), isNull(rq.appliedAt), lte(rq.day, day))).orderBy(asc(rq.day), asc(rq.id)).for('update');
    for (const r of due) {
      const [last] = await tx.select().from(pu).where(and(eq(pu.personId, r.personId!), lte(pu.fromDay, day))).orderBy(sql`${pu.fromDay} desc`).limit(1);
      const grants = last?.unitId === r.toUnitId ? await settleMove(tx, r.personId!, r.toUnitId!) : [];
      await tx.update(rq).set({ appliedAt: new Date(), data: { ...r.data, grants } }).where(eq(rq.id, r.id));
    }
    const gone = await tx.select({ id: p.id }).from(p).innerJoin(lv, eq(lv.personId, p.id)).where(and(eq(p.active, true), isNull(lv.backDay), lt(lv.lastDay, day)));
    for (const x of gone) await stopWorking(tx, x.id);
  });
}
