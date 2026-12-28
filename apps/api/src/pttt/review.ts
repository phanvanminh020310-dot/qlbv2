/** Duyệt hoặc trả lại phiếu và số liệu khoa gửi. Tháng đã chốt thì không ghi được gì nữa. */
import type { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { PtttApprove, PtttReturn, PtttReviewQuery, type PtttReview } from '@qlbs/contracts';
import { vnMinute } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { ptttCases as c, ptttMonths as k, ptttSheetRows as l, ptttSheets as s, units as u } from '../db/schema/index.ts';
import { assertFresh, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { canIn, reachOf, within } from '../lib/reach.ts';
import { notify } from '../lib/notices.ts';
import { dayStart } from '../lib/text.ts';

export const mmyy = (v: string) => `${v.slice(5)}/${v.slice(0, 4)}`, monthOf = (at: Date) => vnMinute(at).slice(0, 7);
export const nextMonth = (v: string) => { const [y, n] = v.split('-').map(Number) as [number, number]; return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`; };
export const inMonth = (month: string) => and(gte(c.startAt, dayStart(`${month}-01`)), lt(c.startAt, dayStart(`${nextMonth(month)}-01`)));
/** Việc ghi nào cũng giữ khoá chung, chốt và mở lại tháng giữ khoá riêng. Phải gọi trước khi khoá dòng nào để không chờ vòng nhau. */
export const lockMonths = (tx: Tx, change = false) => tx.execute(change ? sql`select pg_advisory_xact_lock(hashtext('pttt:months'))` : sql`select pg_advisory_xact_lock_shared(hashtext('pttt:months'))`);
export const closedMonths = async (db: Pick<Db, 'select'>) => new Set((await db.select({ month: k.month }).from(k).where(isNull(k.openedAt))).map((x) => x.month));
export const closedText = (month: string) => `Tháng ${mmyy(month)} đã chốt nên không thêm, sửa được nữa`;
export async function assertOpen(tx: Tx, month: string, field?: string) { if ((await closedMonths(tx)).has(month)) throw new AppError(409, closedText(month), field ? { [field]: closedText(month) } : undefined); }
const vn = (n: number) => n.toLocaleString('vi-VN'), MOST = 500, OUT = 'Khoa này ngoài phạm vi duyệt của bạn';

export function registerPtttReview(app: FastifyInstance, db: Db) {
  const check = { preHandler: need('pttt.review') };
  app.get('/api/pttt/review', check, async (req): Promise<PtttReview> => {
    const { month, unitId } = parse(PtttReviewQuery, req.query), reach = reachOf(sessionOf(req).me, 'pttt.review'), wait = and(within(reach, c.unitId), eq(c.state, 'HOAN_TAT'), isNull(c.deletedAt), month ? inMonth(month) : undefined, unitId ? eq(c.unitId, unitId) : undefined);
    const [sheets, cases, [n]] = await Promise.all([
      db.select({ id: s.id, unit: u.name, month: s.month, state: s.state, returned: s.returned, createdAt: s.createdAt, rows: sql<number>`(select count(*)::int from pttt_sheet_rows r where r.sheet_id = pttt_sheets.id)`, base: sql<number>`(select coalesce(sum(r.base), 0) from pttt_sheet_rows r where r.sheet_id = pttt_sheets.id)`.mapWith(Number) }).from(s).innerJoin(u, eq(u.id, s.unitId)).where(and(within(reach, s.unitId), ne(s.state, 'DA_CHOT'), month ? eq(s.month, month) : undefined, unitId ? eq(s.unitId, unitId) : undefined)).orderBy(asc(s.month), asc(u.sortOrder), asc(u.name)),
      db.select({ id: c.id, kcb: c.kcb, patient: c.patient, startAt: c.startAt, serviceName: c.serviceName, mode: c.mode, unit: u.name, base: c.base, peopleTotal: c.peopleTotal, fundTotal: c.fundTotal, allowanceTotal: c.allowanceTotal, timed: c.timed, updatedAt: c.updatedAt }).from(c).innerJoin(u, eq(u.id, c.unitId)).where(wait).orderBy(asc(c.startAt), asc(c.id)).limit(MOST),
      db.select({ n: sql<number>`count(*)::int` }).from(c).where(wait)]);
    return { sheets: sheets.map((x) => ({ ...x, createdAt: x.createdAt.toISOString() })), cases: cases.map((x) => ({ ...x, startAt: x.startAt.toISOString(), updatedAt: x.updatedAt.toISOString() })), casesTotal: n!.n };
  });
  /** Duyệt nhiều mục một lần: có mục nào vừa đổi thì không duyệt mục nào, để người duyệt xem lại đúng thứ mình thấy. */
  app.post('/api/pttt/review/approve', check, async (req) => {
    const y = parse(PtttApprove, req.body), { me } = sessionOf(req), at = new Date(), ids = y.cases.map((x) => x.id);
    await db.transaction(async (tx) => {
      await lockMonths(tx); const seen = new Map(y.cases.map((x) => [x.id, x.updatedAt]));
      const cases = ids.length ? await tx.select().from(c).where(and(inArray(c.id, ids), isNull(c.deletedAt))).orderBy(asc(c.id)).for('update') : []; if (cases.length !== seen.size) throw new AppError(404, 'Có phiếu không còn trong danh sách. Hãy tải lại trang.');
      for (const x of cases) { if (x.state !== 'HOAN_TAT') throw new AppError(409, `Phiếu ${x.kcb} không còn chờ duyệt. Hãy tải lại trang.`); assertFresh(x, seen.get(x.id)); }
      const sheets = y.sheets.length ? await tx.select({ s, unit: u.name }).from(s).innerJoin(u, eq(u.id, s.unitId)).where(inArray(s.id, y.sheets)).orderBy(asc(s.id)).for('update', { of: s }) : []; if (sheets.length !== new Set(y.sheets).size) throw new AppError(409, 'Khoa vừa nhập lại số liệu. Hãy tải lại trang để xem bản mới.');
      for (const x of sheets) if (x.s.state !== 'HOAN_TAT') throw new AppError(409, `Số liệu tháng ${mmyy(x.s.month)} của ${x.unit} không còn chờ duyệt. Hãy tải lại trang.`);
      if ([...cases, ...sheets.map((x) => x.s)].some((x) => !canIn(me, 'pttt.review', x.unitId))) throw new AppError(403, OUT);
      const v = { state: 'DA_DUYET' as const, approvedAt: at, approvedBy: me.id }; if (cases.length) await tx.update(c).set({ ...v, updatedAt: at }).where(inArray(c.id, ids)); if (sheets.length) await tx.update(s).set(v).where(inArray(s.id, y.sheets));
      await record(tx, req, ...cases.map((x) => ({ area: 'pttt' as const, action: 'APPROVE', entity: 'pttt', entityId: x.id, unitId: x.unitId, summary: `Duyệt phiếu PT/TT ${x.kcb}, cho người ${vn(x.peopleTotal)} đ, vào quỹ khoa ${vn(x.fundTotal)} đ` })), ...sheets.map((x) => ({ area: 'pttt' as const, action: 'APPROVE', entity: 'pttt-sheet', entityId: x.s.id, unitId: x.s.unitId, summary: `Duyệt số liệu PT/TT tháng ${mmyy(x.s.month)} của ${x.unit}` })));
    });
    return { message: `Đã duyệt ${[ids.length && `${vn(ids.length)} phiếu`, y.sheets.length && `${vn(y.sheets.length)} bảng số liệu khoa`].filter(Boolean).join(' và ')}` };
  });
  /** Trả lại được cả khi đã duyệt, miễn là tháng chưa chốt. Phiếu về nháp; số liệu khoa giữ nguyên để khoa xem, nhập lại là thay. */
  app.post('/api/pttt/review/return', check, async (req) => {
    const y = parse(PtttReturn, req.body), { me } = sessionOf(req), clear = { state: 'NHAP' as const, returned: y.reason, approvedAt: null, approvedBy: null };
    const done = await db.transaction(async (tx) => {
      await lockMonths(tx);
      if (y.kind === 'case') {
        const [x] = await tx.select().from(c).where(and(eq(c.id, y.id), isNull(c.deletedAt))).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy phiếu này'); if (!canIn(me, 'pttt.review', x.unitId)) throw new AppError(403, OUT); assertFresh(x, y.updatedAt); if (x.state === 'DA_CHOT') throw new AppError(409, closedText(monthOf(x.startAt))); if (x.state === 'NHAP') throw new AppError(409, 'Phiếu đang là nháp của khoa');
        await tx.update(c).set({ ...clear, doneAt: null, doneBy: null, updatedAt: new Date() }).where(eq(c.id, x.id)); await record(tx, req, { area: 'pttt', action: 'RETURN', entity: 'pttt', entityId: x.id, unitId: x.unitId, summary: `Trả lại phiếu PT/TT ${x.kcb}: ${y.reason}` });
        await notify(tx, [x.createdBy, x.doneBy], { area: 'pttt', title: `Trả lại phiếu PT/TT ${x.kcb}`, body: y.reason, link: `/pttt?mo=${x.id}` }, me.id); return `phiếu ${x.kcb}`;
      }
      const [x] = await tx.select({ s, unit: u.name }).from(s).innerJoin(u, eq(u.id, s.unitId)).where(eq(s.id, y.id)).for('update', { of: s }); if (!x) throw new AppError(409, 'Khoa vừa nhập lại số liệu. Hãy tải lại trang để xem bản mới.'); if (!canIn(me, 'pttt.review', x.s.unitId)) throw new AppError(403, OUT); if (x.s.state === 'DA_CHOT') throw new AppError(409, closedText(x.s.month)); if (x.s.state === 'NHAP') throw new AppError(409, 'Số liệu này đã trả lại rồi');
      const name = `số liệu tháng ${mmyy(x.s.month)} của ${x.unit}`; await tx.update(s).set(clear).where(eq(s.id, x.s.id)); await record(tx, req, { area: 'pttt', action: 'RETURN', entity: 'pttt-sheet', entityId: x.s.id, unitId: x.s.unitId, summary: `Trả lại ${name}: ${y.reason}` });
      await notify(tx, [x.s.createdBy], { area: 'pttt', title: `Trả lại ${name}`, body: y.reason, link: `/pttt/tong-hop?from=${x.s.month}&to=${x.s.month}&unitId=${x.s.unitId}` }, me.id); return name;
    });
    return { message: `Đã trả lại ${done}` };
  });
}
