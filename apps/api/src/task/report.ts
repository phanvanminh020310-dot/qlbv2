/** Báo cáo công việc: tính theo những việc được giao trong khoảng ngày đã chọn. */
import type { FastifyInstance } from 'fastify';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { TaskReportQuery, type TaskReport } from '@qlbs/contracts';
import { addDays, dmyy, monday, taskScore, today } from '@qlbs/rules';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { people as p, tasks as t, units as u } from '../db/schema/index.ts';
import { AppError, parse } from '../lib/errors.ts';
import { reachOf, within } from '../lib/reach.ts';
import { dayStart } from '../lib/text.ts';
import { sendFile, toDocx, toPdf } from '../print/pdf.ts';
import { headOf, tableDoc, tableXlsx, type Column } from '../print/table.ts';
import type { Settings } from '../settings/service.ts';
import { lateSql } from './tasks.ts';

const n = (w: ReturnType<typeof sql>) => sql<number>`count(*) filter (where ${w})::int`;
const COLS = { given: sql<number>`count(*)::int`, done: n(sql`tasks.state = 'DONE'`), dueDone: n(sql`tasks.state = 'DONE' and tasks.due_at is not null`), onTime: n(sql`tasks.state = 'DONE' and coalesce(tasks.sent_at, tasks.done_at) <= tasks.due_at`), open: n(sql`tasks.state not in ('DONE', 'CANCELLED')`), late: n(lateSql), sent: n(sql`tasks.sends > 0`), returned: n(sql`tasks.returns > 0`), cancelled: n(sql`tasks.state = 'CANCELLED'`) };
type Raw = { [K in keyof typeof COLS]: number };
const tally = (x: Raw) => { const s = taskScore(x); return { ...x, score: s.score, finish: s.finish, punctual: s.onTime }; }, pct = (v: number | null) => (v === null ? '' : `${Math.round(v * 100)}%`);
export function registerTaskReport(app: FastifyInstance, db: Db, conf: Settings) {
  app.get('/api/tasks/report', { preHandler: need('task.assign') }, async (req, reply) => {
    const y = parse(TaskReportQuery, req.query), to = y.to ?? today(), from = y.from ?? addDays(to, -29); if (from > to) throw new AppError(400, 'Ngày đầu sau ngày cuối', { from: 'Chọn lại' }); if (Date.parse(to) - Date.parse(from) > 800 * 86_400_000) throw new AppError(400, 'Chọn khoảng tối đa 2 năm', { from: 'Chọn lại' });
    const scope = and(isNull(t.deletedAt), ne(t.state, 'DRAFT'), within(reachOf(sessionOf(req).me, 'task.assign'), t.unitId), y.unitId ? eq(t.unitId, y.unitId) : undefined), given = sql`coalesce(tasks.given_at, tasks.created_at)`, w = and(scope, sql`${given} >= ${dayStart(from)} and ${given} < ${dayStart(to, 1)}`), week = (x: ReturnType<typeof sql>) => sql<string>`to_char(date_trunc('week', ${x} at time zone 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD')`;
    const [[all], people, units, g, d] = await Promise.all([db.select(COLS).from(t).where(w), db.select({ id: p.id, name: p.fullName, unit: u.name, ...COLS }).from(t).innerJoin(p, eq(p.id, t.assigneeId)).leftJoin(u, eq(u.id, p.unitId)).where(w).groupBy(p.id, p.fullName, u.name).orderBy(sql`count(*) desc`, p.fullName), db.select({ id: u.id, name: u.name, ...COLS }).from(t).innerJoin(u, eq(u.id, t.unitId)).where(w).groupBy(u.id, u.name).orderBy(sql`count(*) desc`, u.name),
      db.select({ from: week(given), n: sql<number>`count(*)::int` }).from(t).where(w).groupBy(sql`1`), db.select({ from: week(sql`tasks.done_at`), n: sql<number>`count(*)::int` }).from(t).where(and(scope, eq(t.state, 'DONE'), sql`tasks.done_at >= ${dayStart(from)} and tasks.done_at < ${dayStart(to, 1)}`)).groupBy(sql`1`)]);
    const weeks: TaskReport['weeks'] = []; for (let k = monday(from); k <= to; k = addDays(k, 7)) weeks.push({ from: k, given: g.find((x) => x.from === k)?.n ?? 0, done: d.find((x) => x.from === k)?.n ?? 0 });
    const r: TaskReport = { from, to, total: tally(all!), people: people.map(({ id, name, unit, ...x }) => ({ id, name, unit: unit ?? '', ...tally(x) })), units: units.map(({ id, name, ...x }) => ({ id, name, ...tally(x) })), weeks }; if (y.as === 'json') return r;
    const num = (key: string, label: string, width = 9): Column => ({ key, label, width, type: 'number' }), text = (key: string, label: string, width: number): Column => ({ key, label, width, type: 'text' }), head = headOf(await conf.all()), sum = (k: keyof Raw) => r.total[k];
    const report = { title: 'Báo cáo thực hiện công việc', note: `Việc giao từ ${dmyy(from)} đến ${dmyy(to)}`, columns: [text('name', 'Người làm', 26), text('unit', 'Khoa, phòng', 24), num('given', 'Được giao'), num('done', 'Đã xong'), num('onTime', 'Xong đúng hạn'), num('open', 'Đang mở'), num('late', 'Đang trễ'), num('returned', 'Phải làm lại'), { ...text('finish', 'Hoàn thành', 10), align: 'right' as const }, { ...text('punctual', 'Đúng hạn', 10), align: 'right' as const }, num('score', 'Điểm', 8)], rows: r.people.map((x) => ({ ...x, finish: pct(x.finish), punctual: pct(x.punctual) })), total: { given: sum('given'), done: sum('done'), onTime: sum('onTime'), open: sum('open'), late: sum('late'), returned: sum('returned') } }, name = `Báo cáo công việc ${from} đến ${to}`;
    if (y.as === 'xlsx') return sendFile(reply, 'xlsx', name, await tableXlsx(report, head)); const doc = tableDoc(report, head, today(), ['Người lập', 'Thủ trưởng đơn vị']); return y.as === 'docx' ? sendFile(reply, 'docx', name, await toDocx(doc, head.hospital)) : sendFile(reply, 'pdf', name, await toPdf(doc));
  });
}
