/** Lỗi giám định BHYT: danh sách lượt khám, giao, chuyển bước, đợt. */
import type { FastifyInstance } from 'fastify';
import { and, arrayOverlaps, asc, count, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { BatchInput, ClaimAssign, ClaimMoveInput, ClaimNote, ClaimQuery, IssueInput, ValuesQuery, type BatchItem, type GridValues, type ClaimDetail, type ClaimItem, type ClaimPage, type Me } from '@qlbs/contracts';
import { CLAIM_COLUMNS, CLAIM_MOVES, CLAIM_ORDER, CLAIM_STATES, claimAfter, icdKey, icdList, today, type ClaimMove, type ClaimState, type Permission } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { claimBatches as b, claimIssues as ci, claims as c, grants as g, icdCodes, people as p, roles as r } from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { at, gridCols, gridOrder, gridValues, gridWhere, nameIn } from '../lib/grid.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import { can } from '../lib/reach.ts';
import { dmy, has, plain } from '../lib/text.ts';
import { sendFile } from '../print/pdf.ts';
import { headOf, tableXlsx } from '../print/table.ts';
import type { Settings } from '../settings/service.ts';

type Row = typeof c.$inferSelect;
const runs = (me: Me) => can(me, 'claim.run'), vn = (n: number) => n.toLocaleString('vi-VN'), zero = (): Record<ClaimState, number> => ({ OPEN: 0, CONFIRMED: 0, FIXED: 0, CLOSED: 0 });
/** Người đối chiếu thấy mọi lượt; người khác chỉ thấy lượt được giao cho mình. */
const seen = (me: Me) => (runs(me) ? undefined : eq(c.assigneeId, me.id));
/** Lượt chưa giao cho ai thì chưa thể ở bước đang sửa. */
export const movesOf = (me: Me, x: Pick<Row, 'state' | 'assigneeId'>): ClaimMove[] => (['CONFIRM', 'FIX', 'CLOSE', 'BACK'] as const).filter((m) => claimAfter(x.state, m) && (m !== 'CONFIRM' || x.assigneeId) && (runs(me) || ((m === 'CONFIRM' || m === 'FIX') && x.assigneeId === me.id)));
type Filter = Partial<Pick<ClaimQuery, 'q' | 'batch' | 'who' | 'error' | 'state' | 'filter'>>;
const has1 = at('claims'), COLS = gridCols(CLAIM_COLUMNS, { code: has1('code'), errors: sql`array(select distinct i.error from claim_issues i where i.claim_id = claims.id and i.error <> '' order by 1)`, issues: sql`(select count(*) from claim_issues i where i.claim_id = claims.id)`, drugs: sql`(select string_agg(distinct coalesce(nullif(i.substance, ''), i.drug_name), ', ') from claim_issues i where i.claim_id = claims.id)`, doctor: has1('doctor'), unit: has1('unit'), assignee: nameIn('people', 'claims.assignee_id', 'full_name'), state: has1('state'), batch: nameIn('claim_batches', 'claims.batch_id'), note: has1('note'), updatedAt: has1('updated_at') });
function filter(me: Me, q: Filter, skip: 'state' | 'error' | '' = '', col = ''): SQL | undefined {
  const word = plain(q.q ?? '').trim(), hit = has(ci.search, word);
  return and(seen(me), q.batch ? eq(c.batchId, q.batch) : undefined, q.who === 'NONE' ? isNull(c.assigneeId) : q.who === 'ME' ? eq(c.assigneeId, me.id) : q.who ? eq(c.assigneeId, q.who) : undefined,
    skip === 'state' || !q.state || q.state === 'ALL' ? undefined : q.state === 'TODO' ? ne(c.state, 'CLOSED') : eq(c.state, q.state),
    skip === 'error' || !q.error ? undefined : sql`exists (select 1 from claim_issues i where i.claim_id = claims.id and i.error = ${q.error})`,
    word ? sql`(lower(claims.code) like ${`%${word.replace(/[\\%_]/g, '\\$&')}%`} or fold_vi(claims.doctor) like ${`%${word.replace(/[\\%_]/g, '\\$&')}%`} or claims.id in (select claim_id from claim_issues where ${hit}))` : undefined, gridWhere(COLS, q.filter, col));
}

export function registerClaims(app: FastifyInstance, db: Db, conf: Settings) {
  const see = { preHandler: need('claim.fix', 'claim.run') }, run = { preHandler: need('claim.run') };
  const base = () => db.select({ c, batch: b.name, assignee: p.fullName }).from(c).innerJoin(b, eq(b.id, c.batchId)).leftJoin(p, eq(p.id, c.assigneeId));
  async function items(rows: Awaited<ReturnType<typeof base>>): Promise<ClaimItem[]> {
    const list = rows.length ? await db.select({ id: ci.claimId, n: sql<number>`count(*)::int`, errors: sql<string[]>`array_agg(distinct claim_issues.error)`, drugs: sql<string>`string_agg(distinct coalesce(nullif(claim_issues.substance, ''), claim_issues.drug_name), ', ')` }).from(ci).where(inArray(ci.claimId, rows.map((r) => r.c.id))).groupBy(ci.claimId) : [], m = new Map(list.map((x) => [x.id, x]));
    return rows.map(({ c: x, batch, assignee }) => ({ id: x.id, code: x.code, batchId: x.batchId, batch, state: x.state, assigneeId: x.assigneeId, assignee: assignee ?? '', doctor: x.doctor, unit: x.unit, issues: m.get(x.id)?.n ?? 0, errors: (m.get(x.id)?.errors ?? []).filter(Boolean), drugs: m.get(x.id)?.drugs ?? '', note: x.note, updatedAt: x.updatedAt.toISOString() }));
  }
  const ORDER = [sql`case claims.state when 'CLOSED' then 1 else 0 end`, desc(b.importedAt), asc(c.id)];
  app.get('/api/claims', see, async (req): Promise<ClaimPage> => {
    const q = parse(ClaimQuery, req.query), { me } = sessionOf(req), where = filter(me, q);
    const [rows, [n], states, [free], errors] = await Promise.all([
      base().where(where).orderBy(...gridOrder(COLS, q.order, ORDER)).limit(q.pageSize).offset((q.page - 1) * q.pageSize), db.select({ n: count() }).from(c).where(where),
      db.select({ s: c.state, n: count() }).from(c).where(filter(me, q, 'state')).groupBy(c.state), db.select({ n: count() }).from(c).where(and(filter(me, { ...q, who: undefined, state: 'TODO' }), isNull(c.assigneeId))),
      db.select({ error: ci.error, count: sql<number>`count(distinct claim_issues.claim_id)::int` }).from(ci).innerJoin(c, eq(c.id, ci.claimId)).where(filter(me, q, 'error')).groupBy(ci.error).orderBy(desc(sql`count(distinct claim_issues.claim_id)`)).limit(50)]);
    return { items: await items(rows), total: n!.n, page: q.page, pageSize: q.pageSize, states: { ...zero(), ...Object.fromEntries(states.map((x) => [x.s, x.n])) }, free: free!.n, errors: errors.filter((x) => x.error) };
  });
  app.get('/api/claims/values', see, async (req): Promise<GridValues> => { const v = parse(ValuesQuery, req.query), q = parse(ClaimQuery, req.query); return gridValues(COLS, v.col, v.find, (sel) => db.select(sel).from(c), filter(sessionOf(req).me, q, '', v.col)); });
  app.get('/api/claims/export', see, async (req, reply) => {
    const q = parse(ClaimQuery, req.query), { me } = sessionOf(req), rows = await db.select({ c, batch: b.name, assignee: p.fullName, i: ci }).from(c).innerJoin(b, eq(b.id, c.batchId)).innerJoin(ci, eq(ci.claimId, c.id)).leftJoin(p, eq(p.id, c.assigneeId)).where(filter(me, q)).orderBy(...gridOrder(COLS, q.order, ORDER), asc(ci.id)).limit(20_001);
    if (rows.length > 20_000) throw new AppError(400, 'Danh sách quá dài. Hãy chọn một đợt hoặc lọc bớt.');
    const text = (key: string, label: string, width: number) => ({ key, label, width, type: 'text' as const });
    return sendFile(reply, 'xlsx', `Lỗi BHYT ${dmy(today()).replaceAll('/', '-')}`, await tableXlsx({ title: 'Lỗi giám định BHYT', note: `${vn(new Set(rows.map((r) => r.c.id)).size)} lượt khám, ${vn(rows.length)} dòng lỗi`, total: {}, columns: [text('code', 'Mã lượt khám', 18), text('batch', 'Đợt', 24), text('state', 'Trạng thái', 15), text('assignee', 'Người sửa', 22), text('error', 'Loại lỗi', 26), text('drugCode', 'Mã thuốc', 11), text('substance', 'Hoạt chất', 28), text('drugName', 'Tên thuốc', 28), text('dxHave', 'Mã bệnh đang ghi', 20), text('dxRule', 'Mã bệnh theo quy định', 40), text('detail', 'Mô tả', 30), text('keep', 'Ý kiến không phải lỗi', 28), text('note', 'Ghi chú', 28)],
      rows: rows.map(({ c: x, batch, assignee, i }) => ({ code: x.code, batch, state: CLAIM_STATES[x.state], assignee, error: i.error, drugCode: i.drugCode, substance: i.substance, drugName: i.drugName, dxHave: i.dxHave, dxRule: i.dxRule, detail: i.detail, keep: i.reason, note: x.note })) }, headOf(await conf.all())));
  });
  /** Mọi nhân viên đang làm việc để giao, kèm số lượt đang giữ. Chưa có quyền sửa lỗi thì lúc giao mới tự cấp. */
  app.get('/api/claims/people', run, async () => {
    const [rows, busy] = await Promise.all([db.select({ id: p.id, name: p.fullName, unit: sql<string>`coalesce((select u.name from units u where u.id = people.unit_id), '')` }).from(p).where(and(eq(p.active, true), isNull(p.deletedAt))).orderBy(asc(p.fullName), asc(p.id)), db.select({ id: c.assigneeId, n: count() }).from(c).where(inArray(c.state, ['OPEN', 'CONFIRMED'])).groupBy(c.assigneeId)]), held = new Map(busy.map((x) => [x.id, x.n]));
    return rows.map((x) => ({ ...x, held: held.get(x.id) ?? 0 }));
  });

  async function one(me: Me, id: number): Promise<ClaimDetail> {
    const maker = alias(p, 'm1'), done = alias(p, 'm2'), ok = alias(p, 'm3'), given = alias(p, 'm4');
    const [r] = await db.select({ c, batch: b.name, assignee: p.fullName, confirmed: maker.fullName, fixed: done.fullName, closed: ok.fullName, given: given.fullName }).from(c).innerJoin(b, eq(b.id, c.batchId)).leftJoin(p, eq(p.id, c.assigneeId)).leftJoin(maker, eq(maker.id, c.confirmedBy)).leftJoin(done, eq(done.id, c.fixedBy)).leftJoin(ok, eq(ok.id, c.closedBy)).leftJoin(given, eq(given.id, c.assignedBy)).where(and(eq(c.id, id), seen(me)));
    if (!r) throw new AppError(404, 'Không tìm thấy lượt khám này, hoặc lượt này không giao cho bạn');
    const [list, others] = await Promise.all([db.select().from(ci).where(eq(ci.claimId, id)).orderBy(asc(ci.error), asc(ci.id)), db.select({ id: c.id, batch: b.name, state: c.state }).from(c).innerJoin(b, eq(b.id, c.batchId)).where(and(eq(c.code, r.c.code), ne(c.id, id), seen(me))).orderBy(desc(b.importedAt)).limit(10)]);
    const keys = [...new Set(list.flatMap((x) => [...icdList(x.dxHave), ...icdList(x.dxRule)]).map(icdKey))].filter(Boolean), names = keys.length ? await db.select({ key: icdCodes.key, name: icdCodes.name }).from(icdCodes).where(inArray(icdCodes.key, keys)) : [];
    const step = (label: string, by: string | null, at: Date | null) => (at ? [{ label, by: by ?? '', at: at.toISOString() }] : []), { c: x } = r;
    return { id, code: x.code, batchId: x.batchId, batch: r.batch, state: x.state, assigneeId: x.assigneeId, assignee: r.assignee ?? '', doctor: x.doctor, unit: x.unit, note: x.note, updatedAt: x.updatedAt.toISOString(), others,
      issues: list.map((i) => ({ id: i.id, error: i.error, detail: i.detail, drugCode: i.drugCode, substance: i.substance, drugName: i.drugName, dxHave: icdList(i.dxHave), dxRule: icdList(i.dxRule), sheet: i.sheet, verdict: i.verdict, reason: i.reason })), names: Object.fromEntries(names.map((n) => [n.key, n.name])),
      steps: [...step('Giao', r.given, x.assignedAt), ...step('Nhận sửa', r.confirmed, x.confirmedAt), ...step('Sửa xong', r.fixed, x.fixedAt), ...step('Đối chiếu đạt', r.closed, x.closedAt)],
      can: { moves: movesOf(me, x), assign: runs(me) && x.state !== 'CLOSED', edit: x.state !== 'CLOSED' && (runs(me) || x.assigneeId === me.id) } };
  }
  app.get('/api/claims/:id', see, async (req) => one(sessionOf(req).me, idOf(req)));

  /** Các lượt được chọn, đã khoá để hai người không cùng xử lý. */
  async function picked(tx: Tx, me: Me, y: { ids: number[]; all?: Filter }): Promise<Row[]> {
    const rows = await tx.select({ c }).from(c).where(y.all ? filter(me, y.all) : and(inArray(c.id, y.ids), seen(me))).orderBy(asc(c.id)).limit(5001).for('update');
    if (!rows.length) throw new AppError(404, 'Không tìm thấy lượt khám nào trong lựa chọn này'); if (rows.length > 5000) throw new AppError(400, 'Mỗi lần xử lý tối đa 5.000 lượt. Hãy lọc bớt.'); return rows.map((r) => r.c);
  }
  app.post('/api/claims/assign', run, async (req) => {
    const y = parse(ClaimAssign, req.body), { me } = sessionOf(req);
    return db.transaction(async (tx) => {
      // Khoá hồ sơ người nhận để hai lần giao cùng lúc không cấp quyền trùng.
      const [who] = y.personId ? await tx.select().from(p).where(and(eq(p.id, y.personId), eq(p.active, true), isNull(p.deletedAt))).for('update') : []; if (y.personId && !who) throw new AppError(400, 'Người này không còn làm việc', { personId: 'Chọn người khác' });
      const all = await picked(tx, me, y), rows = all.filter((x) => x.state !== 'CLOSED' && x.state !== 'FIXED' && x.assigneeId !== y.personId); if (!rows.length) throw new AppError(400, who ? `Các lượt này đã giao cho ${who.fullName} hoặc đã sửa xong` : 'Các lượt này chưa giao cho ai hoặc đã sửa xong');
      // Giao thật mới cấp, và chỉ quyền sửa lỗi của chính mình; chưa được giao thì không thêm quyền gì.
      let granted = false;
      if (who && !(await fixers(tx, ['claim.fix', 'claim.run'])).has(who.id)) {
        const set = { scope: 'SELF' as const, unitIds: [] as number[], expiresAt: null, reason: 'Tự cấp khi giao lỗi BHYT', grantedBy: me.id };
        const [old] = await tx.select().from(g).where(and(eq(g.personId, who.id), eq(g.permission, 'claim.fix')));
        if (old) await tx.update(g).set(set).where(eq(g.id, old.id)); else await tx.insert(g).values({ personId: who.id, permission: 'claim.fix', ...set });
        granted = true;
      }
      const at = new Date(); await tx.update(c).set({ assigneeId: y.personId, assignedAt: y.personId ? at : null, assignedBy: y.personId ? me.id : null, updatedAt: at }).where(inArray(c.id, rows.map((x) => x.id)));
      await record(tx, req, ...rows.map((x) => ({ area: 'claim' as const, action: who ? 'ASSIGN' : 'UNASSIGN', entity: 'claim', entityId: x.id, summary: who ? `Giao lượt ${x.code} cho ${who.fullName}` : `Bỏ giao lượt ${x.code}`, before: { assigneeId: x.assigneeId }, after: { assigneeId: y.personId } })),
        ...(granted && who ? [{ area: 'account' as const, action: 'GRANT', entity: 'person', entityId: who.id, summary: `Tự cấp "Sửa lỗi được giao cho mình" cho ${who.fullName}: phần của chính mình, khi giao lỗi BHYT`, unitId: who.unitId }] : []));
      if (who) await notify(tx, [who.id], { area: 'claim', title: `Bạn được giao ${vn(rows.length)} lượt BHYT cần sửa`, body: rows.slice(0, 5).map((x) => x.code).join(', ') + (rows.length > 5 ? ` và ${vn(rows.length - 5)} lượt khác` : ''), link: '/bhyt' }, me.id);
      const left = all.length - rows.length; return { message: `${who ? `Đã giao ${vn(rows.length)} lượt cho ${who.fullName}` : `Đã bỏ giao ${vn(rows.length)} lượt`}${left ? `. ${vn(left)} lượt giữ nguyên vì đã giao đúng người hoặc đã sửa xong.` : ''}` };
    });
  });
  app.post('/api/claims/move', see, async (req) => {
    const y = parse(ClaimMoveInput, req.body), { me } = sessionOf(req); if (y.move === 'BACK' && !y.note) throw new AppError(400, 'Ghi lý do trả lại', { note: 'Ghi lý do trả lại' });
    return db.transaction(async (tx) => {
      const all = await picked(tx, me, y), rows = all.filter((x) => movesOf(me, x).includes(y.move)); if (!rows.length) throw new AppError(409, all.length === 1 ? `Lượt này đang ở bước "${CLAIM_STATES[all[0]!.state]}" nên không làm được việc này` : 'Không lượt nào trong lựa chọn làm được việc này');
      const at = new Date();
      for (const from of CLAIM_ORDER) {
        const l = rows.filter((x) => x.state === from), to = claimAfter(from, y.move); if (!l.length || !to) continue;
        const put: Partial<typeof c.$inferInsert> = { state: to, updatedAt: at };
        if (y.move === 'CONFIRM' || (y.move === 'FIX' && from === 'OPEN')) Object.assign(put, { confirmedBy: me.id, confirmedAt: at }); if (y.move === 'FIX') Object.assign(put, { fixedBy: me.id, fixedAt: at }); if (y.move === 'CLOSE') Object.assign(put, { closedBy: me.id, closedAt: at });
        if (y.move === 'BACK') Object.assign(put, from === 'CLOSED' ? { closedBy: null, closedAt: null } : from === 'FIXED' ? { fixedBy: null, fixedAt: null } : { confirmedBy: null, confirmedAt: null });
        await tx.update(c).set(put).where(inArray(c.id, l.map((x) => x.id)));
        await record(tx, req, ...l.map((x) => ({ area: 'claim' as const, action: y.move, entity: 'claim', entityId: x.id, summary: `${CLAIM_MOVES[y.move]} lượt ${x.code}${y.note ? `: ${y.note}` : ''}`, before: { state: from }, after: { state: to } })));
      }
      if (y.move === 'FIX') await notify(tx, await holdersOf(tx, 'claim.run'), { area: 'claim', title: `${me.fullName} đã sửa xong ${vn(rows.length)} lượt BHYT`, body: 'Chờ đối chiếu', link: '/bhyt?state=FIXED' }, me.id);
      if (y.move === 'BACK') for (const who of new Set(rows.map((x) => x.assigneeId))) await notify(tx, [who], { area: 'claim', title: `${vn(rows.filter((x) => x.assigneeId === who).length)} lượt BHYT bị trả lại`, body: y.note, link: '/bhyt' }, me.id);
      const left = all.length - rows.length; return { message: `${CLAIM_MOVES[y.move]}: ${vn(rows.length)} lượt${left ? `. ${vn(left)} lượt khác đang ở bước không làm được việc này nên giữ nguyên.` : ''}` };
    });
  });
  const open = async (tx: Tx, me: Me, id: number) => { const [x] = await tx.select().from(c).where(and(eq(c.id, id), seen(me))).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy lượt khám này'); if (x.state === 'CLOSED') throw new AppError(409, 'Lượt này đã đối chiếu xong nên không sửa được'); return x; };
  app.put('/api/claims/:id/note', see, async (req) => { const id = idOf(req), y = parse(ClaimNote, req.body), { me } = sessionOf(req); await db.transaction(async (tx) => { const x = await open(tx, me, id); assertFresh(x, y.updatedAt); if (x.note === y.note) return; await tx.update(c).set({ note: y.note, updatedAt: new Date() }).where(eq(c.id, id)); await record(tx, req, { area: 'claim', action: 'NOTE', entity: 'claim', entityId: id, summary: `Ghi chú lượt ${x.code}`, before: { note: x.note }, after: { note: y.note } }); }); return { message: 'Đã lưu ghi chú' }; });
  app.put('/api/claims/issues/:id', see, async (req) => {
    const id = idOf(req), y = parse(IssueInput, req.body), { me } = sessionOf(req);
    await db.transaction(async (tx) => { const [i] = await tx.select().from(ci).where(eq(ci.id, id)); if (!i) throw new AppError(404, 'Không tìm thấy dòng lỗi này'); const x = await open(tx, me, i.claimId), to = { verdict: y.keep ? 'KEEP' as const : '' as const, reason: y.keep ? y.reason : '' }; await tx.update(ci).set(to).where(eq(ci.id, id)); await tx.update(c).set({ updatedAt: new Date() }).where(eq(c.id, x.id));
      await record(tx, req, { area: 'claim', action: 'VERDICT', entity: 'claim', entityId: x.id, summary: y.keep ? `Lượt ${x.code}, ${i.drugName || i.error}: không phải lỗi. ${y.reason}` : `Lượt ${x.code}, ${i.drugName || i.error}: tính lại là lỗi`, before: { reason: i.reason }, after: { reason: to.reason } }); });
    return { message: y.keep ? 'Đã ghi ý kiến' : 'Đã bỏ ý kiến' };
  });

  app.get('/api/claim-batches', run, async (): Promise<BatchItem[]> => {
    const [rows, states, lines, free, given] = await Promise.all([db.select({ b, by: p.fullName }).from(b).leftJoin(p, eq(p.id, b.createdBy)).orderBy(desc(b.importedAt), desc(b.id)).limit(500), db.select({ id: c.batchId, s: c.state, n: count() }).from(c).groupBy(c.batchId, c.state), db.select({ id: c.batchId, n: count() }).from(ci).innerJoin(c, eq(c.id, ci.claimId)).groupBy(c.batchId), db.select({ id: c.batchId, n: count() }).from(c).where(isNull(c.assigneeId)).groupBy(c.batchId), db.select({ id: c.batchId, n: count() }).from(c).where(and(eq(c.state, 'OPEN'), isNotNull(c.assigneeId))).groupBy(c.batchId)]);
    const find = (l: { id: number; n: number }[], id: number) => l.find((x) => x.id === id)?.n ?? 0;
    return rows.map(({ b: x, by }) => { const s = { ...zero(), ...Object.fromEntries(states.filter((y) => y.id === x.id).map((y) => [y.s, y.n])) }, n = Object.values(s).reduce((m, y) => m + y, 0); return { id: x.id, name: x.name, note: x.note, fileName: x.fileName, sheets: x.sheets, by: by ?? '', importedAt: x.importedAt.toISOString(), claims: n, issues: find(lines, x.id), free: find(free, x.id), given: find(given, x.id), states: s, updatedAt: x.updatedAt.toISOString(), canRemove: s.OPEN > 0 || !n }; });
  });
  const batch = async (tx: Tx, id: number) => { const [x] = await tx.select().from(b).where(eq(b.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy đợt này'); return x; };
  app.put('/api/claim-batches/:id', run, async (req) => { const id = idOf(req), { updatedAt, ...y } = parse(BatchInput, req.body); await db.transaction(async (tx) => { const x = await batch(tx, id); assertFresh(x, updatedAt); const d = diff({ name: x.name, note: x.note }, y); if (!d.changed) return; await tx.update(b).set({ ...y, updatedAt: new Date() }).where(eq(b.id, id)); await record(tx, req, { area: 'claim', action: 'UPDATE', entity: 'claim_batch', entityId: id, summary: `Sửa đợt BHYT ${y.name}`, before: d.before, after: d.after }); }); return { message: 'Đã lưu' }; });
  /** Xoá mọi lượt chưa xử lý của đợt, kể cả lượt đã giao. Lượt đang sửa, chờ đối chiếu, đã xong thì giữ; không còn lượt nào thì xoá luôn đợt. */
  app.delete('/api/claim-batches/:id', run, async (req) => {
    const id = idOf(req); return db.transaction(async (tx) => {
      const x = await batch(tx, id), gone = await tx.delete(c).where(and(eq(c.batchId, id), eq(c.state, 'OPEN'))).returning({ assigneeId: c.assigneeId }), [rest] = await tx.select({ n: count() }).from(c).where(eq(c.batchId, id)), keep = rest!.n, given = gone.filter((y) => y.assigneeId).length;
      if (!gone.length && keep) throw new AppError(409, 'Đợt này không còn lượt nào chưa xử lý để xoá'); if (!keep) await tx.delete(b).where(eq(b.id, id)); else await tx.update(b).set({ updatedAt: new Date() }).where(eq(b.id, id));
      await record(tx, req, { area: 'claim', action: 'DELETE', entity: 'claim_batch', entityId: id, summary: `${keep ? `Xoá ${vn(gone.length)} lượt chưa xử lý của đợt BHYT ${x.name}, giữ lại ${vn(keep)} lượt` : `Xoá đợt BHYT ${x.name}, ${vn(gone.length)} lượt chưa xử lý`}${given ? `. Trong số bị xoá có ${vn(given)} lượt đã giao` : ''}` });
      return { message: keep ? `Đã xoá ${vn(gone.length)} lượt chưa xử lý, giữ lại ${vn(keep)} lượt` : `Đã xoá đợt ${x.name}` };
    });
  });
}
/** Mọi người có một trong các quyền này, kể cả chỉ với việc của mình. */
export async function fixers(tx: Pick<Db, 'selectDistinct'>, list: Permission[]): Promise<Set<number>> {
  const rows = await tx.selectDistinct({ id: g.personId }).from(g).leftJoin(r, eq(r.id, g.roleId)).where(and(or(isNull(g.expiresAt), gt(g.expiresAt, new Date())), or(inArray(g.permission, list), and(eq(r.active, true), arrayOverlaps(r.permissions, list)))));
  return new Set(rows.map((x) => x.id));
}
