/** Phiếu đề nghị sửa hồ sơ bệnh án: lập, ký, trả lại, in. */
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, count, desc, eq, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { NewRecord, Reason, RecordInput, RecordQuery, RecordSign, RecordSignMany, ValuesQuery, type GridValues, type Me, type RecordDetail, type RecordItem, type RecordPage, type SameRecord } from '@qlbs/contracts';
import { RECORD_COLUMNS, RECORD_STATES, canEditRecord, canRecall, isOpen, today } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { people as p, recordRequests as q, recordSigns as s, units as u } from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { at, gridCols, gridOrder, gridValues, gridWhere } from '../lib/grid.ts';
import { notify } from '../lib/notices.ts';
import { can, reachOf, within } from '../lib/reach.ts';
import type { TalkOf } from '../lib/talk.ts';
import { dayStart, dmy, has } from '../lib/text.ts';
import { makeDoc } from '../print/doc.ts';
import { sendFile, toDocx, toPdf } from '../print/pdf.ts';
import { headOf, pdfTable, tableXlsx } from '../print/table.ts';
import { listTemplates, templateFor } from '../print/templates.ts';
import type { Settings } from '../settings/service.ts';
import { flowFor, signerOf, signersOf, type Flow, type Signer } from './flows.ts';

type Row = typeof q.$inferSelect;
type Read = Pick<Db, 'select' | 'selectDistinct'>;
const has1 = at('record_requests'), COLS = gridCols(RECORD_COLUMNS, { ...Object.fromEntries(['code', 'patient', 'birth', 'gender', 'content', 'reason', 'since', 'state', 'urgent', 'returns'].map((k) => [k, has1(k)])), visitCode: has1('visit_code'), cardNo: has1('card_no'), inOn: has1('in_on'), outOn: has1('out_on'), requester: has1('requester_name'), unit: has1('unit_name'), createdAt: has1('created_at'), doneAt: has1('done_at'),
  stepName: sql`case when record_requests.state in ('WAIT', 'RETURNED') then (select f.steps -> record_requests.step ->> 'name' from record_flows f where f.id = record_requests.flow_id) end` });
const vn = (n: number) => n.toLocaleString('vi-VN'), own = (me: Me): SQL => or(eq(q.requesterId, me.id), eq(q.createdBy, me.id))!, signed = (me: Me): SQL => sql`exists (select 1 from record_signs g where g.request_id = record_requests.id and g.person_id = ${me.id})`, minutes = (d: Date) => d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
/** Thấy phiếu của mình, phiếu đang chờ mình ký, phiếu mình đã ký và phiếu trong phạm vi được xem. */
const seen = (me: Me, sign: Signer): SQL | undefined => { const w = within(reachOf(me, 'record.view'), q.unitId); return w === undefined ? undefined : or(w, own(me), signed(me), sign.where); };
const isOwner = (me: Me, x: Row) => x.requesterId === me.id || x.createdBy === me.id, runs = (me: Me) => can(me, 'record.setup');
/** Dấu vân tay của nội dung lúc ký; công thức giữ như phần mềm cũ để chữ ký cũ vẫn đối chiếu được. */
export const contentHash = (x: Pick<Row, 'code' | 'patient' | 'visitCode' | 'cardNo' | 'reason' | 'content' | 'amount'>, stepKey: string) => createHash('sha256').update(JSON.stringify({ code: x.code, patientName: x.patient, maKcb: x.visitCode, maTheBhyt: x.cardNo, reason: x.reason, content: x.content, amount: x.amount, stepKey }), 'utf8').digest('hex').slice(0, 32);
const sameVisit = (y: { visitCode?: string; cardNo?: string }, not = 0): SQL | undefined => { const l = [y.visitCode?.trim() ? sql`upper(${q.visitCode}) = ${y.visitCode.trim().toUpperCase()}` : undefined, y.cardNo?.trim() ? sql`upper(${q.cardNo}) = ${y.cardNo.trim().toUpperCase()}` : undefined].filter((x) => !!x); return l.length ? and(or(...l), inArray(q.state, ['WAIT', 'RETURNED']), ne(q.id, not)) : undefined; };

const load = async (tx: Tx, me: Me, sign: Signer, id: number): Promise<Row> => { const [x] = await tx.select().from(q).where(and(eq(q.id, id), seen(me, sign))).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy phiếu này'); return x; };
export const recordTalk: TalkOf = async (db, me, id) => {
  const sign = await signerOf(db, me), [x] = await db.select().from(q).where(and(eq(q.id, id), seen(me, sign))); if (!x) throw new AppError(404, 'Không tìm thấy phiếu này');
  const done = await db.select({ id: s.personId }).from(s).where(eq(s.requestId, id)), next = isOpen(x.state) ? await signersOf(db, sign.flows.get(x.flowId)?.steps[x.step], x) : [];
  // Bước có nhiều người cùng ký thì không báo cho cả nhóm mỗi lần có trao đổi.
  return { area: 'record', title: `phiếu ${x.code}`, link: `/benh-an?mo=${id}`, write: x.state !== 'CANCELLED', people: [x.requesterId, x.createdBy, ...done.map((y) => y.id), ...(next.length <= 3 ? next.map((y) => y.id) : [])] };
};
/** Báo cho người ký bước đang chờ. */
async function tell(tx: Tx, x: Row, flow: Flow, me: Me) {
  const to = await signersOf(tx, flow.steps[x.step], x); await notify(tx, to.map((y) => y.id), { area: 'record', title: `Phiếu ${x.code} chờ bạn ký`, body: `${x.patient}. ${x.content}`, link: `/benh-an?mo=${x.id}`, urgent: x.urgent }, me.id);
}
async function signOne(tx: Tx, req: FastifyRequest, me: Me, x: Row, flow: Flow, note: string): Promise<Row> {
  const step = flow.steps[x.step]!, at = new Date(), next = flow.steps[x.step + 1];
  await tx.insert(s).values({ requestId: x.id, stepKey: step.key, stepName: step.name, title: step.title, personId: me.id, name: me.fullName, note, hash: contentHash(x, step.key), ip: req.ip.slice(0, 64), device: (req.headers['user-agent'] ?? '').slice(0, 400), at });
  const [y] = await tx.update(q).set({ step: x.step + 1, stepKey: next?.key ?? '', state: next ? 'WAIT' : 'DONE', since: at, doneAt: next ? null : at, returnNote: '', updatedAt: at }).where(eq(q.id, x.id)).returning();
  await record(tx, req, { area: 'record', action: 'SIGN', entity: 'record', entityId: x.id, unitId: x.unitId, summary: `Ký "${step.name}" ở phiếu ${x.code}${note ? `: ${note}` : ''}` });
  if (next) await tell(tx, y!, flow, me); else await notify(tx, [x.requesterId, x.createdBy], { area: 'record', title: `Phiếu ${x.code} đã ký xong`, body: x.patient, link: `/benh-an?mo=${x.id}` }, me.id);
  return y!;
}

export function registerRecords(app: FastifyInstance, db: Db, conf: Settings) {
  const where = (me: Me, sign: Signer, y: RecordQuery, show: RecordPage['show'], skipStep = false, col = '') => and(seen(me, sign), gridWhere(COLS, y.filter, col), y.q ? has(q.search, y.q) : undefined, y.unitId ? eq(q.unitId, y.unitId) : undefined, y.from ? sql`${q.createdAt} >= ${dayStart(y.from)}` : undefined, y.to ? sql`${q.createdAt} < ${dayStart(y.to, 1)}` : undefined, !skipStep && y.step ? and(eq(q.stepKey, y.step), inArray(q.state, ['WAIT', 'RETURNED'])) : undefined,
    show === 'TURN' ? sign.where : show === 'MINE' ? own(me) : show === 'OPEN' ? inArray(q.state, ['WAIT', 'RETURNED']) : show === 'DONE' ? eq(q.state, 'DONE') : undefined);
  const item = (me: Me, sign: Signer, x: Row): RecordItem => { const f = sign.flows.get(x.flowId); return { id: x.id, code: x.code, state: x.state, step: x.step, steps: f?.steps.length ?? 0, stepName: isOpen(x.state) ? f?.steps[x.step]?.name ?? '' : '', since: x.since.toISOString(), urgent: x.urgent, returns: x.returns, patient: x.patient, birth: x.birth, visitCode: x.visitCode, content: x.content, requester: x.requesterName, unit: x.unitName, createdAt: x.createdAt.toISOString(), myTurn: sign.can(f, x), gender: x.gender, cardNo: x.cardNo, inOn: x.inOn, outOn: x.outOn, reason: x.reason, doneAt: x.doneAt?.toISOString() ?? null }; };
  const SHOW = ['TURN', 'MINE', 'OPEN', 'DONE', 'ALL'] as const, NONE = { page: 1, pageSize: 50, q: '' };
  app.get('/api/records', async (req): Promise<RecordPage> => {
    const y = parse(RecordQuery, req.query), { me } = sessionOf(req), sign = await signerOf(db, me), one = (k: RecordPage['show']) => sql<number>`count(*) filter (where ${where(me, sign, NONE, k) ?? sql`true`})::int`;
    const [n] = await db.select({ TURN: one('TURN'), MINE: one('MINE'), OPEN: one('OPEN'), DONE: one('DONE'), ALL: one('ALL') }).from(q).where(where(me, sign, { ...y, step: undefined }, 'ALL')), whole = can(me, 'record.view'), show = y.show ?? (n!.TURN ? 'TURN' : whole ? 'OPEN' : 'MINE'), w = where(me, sign, y, show);
    const [rows, [t], steps] = await Promise.all([db.select().from(q).where(w).orderBy(...gridOrder(COLS, y.order, show === 'TURN' || show === 'OPEN' ? [desc(q.urgent), sql`${q.since}`, sql`${q.id}`] : [desc(q.createdAt), desc(q.id)])).limit(y.pageSize).offset((y.page - 1) * y.pageSize), db.select({ n: count() }).from(q).where(w), db.select({ flowId: q.flowId, key: q.stepKey, n: count() }).from(q).where(where(me, sign, y, 'OPEN', true)).groupBy(q.flowId, q.stepKey)]);
    const waiting = new Map<string, { key: string; name: string; count: number; at: number }>(); for (const x of steps) { const l = sign.flows.get(x.flowId)?.steps ?? [], at = l.findIndex((z) => z.key === x.key), v = waiting.get(x.key); waiting.set(x.key, { key: x.key, name: v?.name ?? l[at]?.name ?? x.key, at: v?.at ?? at, count: (v?.count ?? 0) + x.n }); }
    return { items: rows.map((x) => item(me, sign, x)), total: t!.n, page: y.page, pageSize: y.pageSize, show, canSeeAll: whole, counts: n!, waiting: [...waiting.values()].sort((a, b) => a.at - b.at).map(({ at: _, ...x }) => x) };
  });
  app.get('/api/records/values', async (req): Promise<GridValues> => { const v = parse(ValuesQuery, req.query), y = parse(RecordQuery, req.query), { me } = sessionOf(req), sign = await signerOf(db, me); return gridValues(COLS, v.col, v.find, (sel) => db.select(sel).from(q), where(me, sign, y, y.show ?? 'ALL', false, v.col)); });
  app.get('/api/records/turn', async (req) => { const sign = await signerOf(db, sessionOf(req).me), [n] = await db.select({ n: count(), urgent: sql<number>`count(*) filter (where record_requests.urgent)::int` }).from(q).where(sign.where); return { count: n!.n, urgent: n!.urgent }; });
  app.get('/api/records/export', async (req, reply) => {
    const y = parse(RecordQuery, req.query), { me } = sessionOf(req), sign = await signerOf(db, me), rows = await db.select().from(q).where(where(me, sign, y, y.show && SHOW.includes(y.show) ? y.show : 'ALL')).orderBy(...gridOrder(COLS, y.order, [desc(q.createdAt), desc(q.id)])).limit(20_001); if (rows.length > 20_000) throw new AppError(400, 'Danh sách quá dài. Hãy lọc bớt.');
    const text = (key: string, label: string, width: number) => ({ key, label, width, type: 'text' as const }), date = (key: string, label: string) => ({ key, label, width: 12, type: 'date' as const }), vnDay = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
    return sendFile(reply, 'xlsx', `Phiếu sửa hồ sơ ${dmy(today()).replaceAll('/', '-')}`, await tableXlsx({ title: 'Phiếu đề nghị sửa hồ sơ bệnh án', note: `${vn(rows.length)} phiếu`, total: {}, columns: [text('code', 'Số phiếu', 12), date('made', 'Ngày lập'), text('state', 'Trạng thái', 14), text('step', 'Đang chờ', 24), text('patient', 'Người bệnh', 24), text('birth', 'Năm sinh', 10), text('visit', 'Mã KCB', 18), text('card', 'Số thẻ BHYT', 18), date('in', 'Vào viện'), date('out', 'Ra viện'), text('who', 'Người đề nghị', 24), text('unit', 'Khoa, phòng', 22), text('reason', 'Lý do sai', 32), text('content', 'Nội dung sửa', 40), text('amount', 'Số tiền huỷ', 14), date('done', 'Ngày xong')],
      rows: rows.map((x) => ({ code: x.code, made: vnDay(x.createdAt), state: RECORD_STATES[x.state], step: item(me, sign, x).stepName, patient: x.patient, birth: x.birth, visit: x.visitCode, card: x.cardNo, in: x.inOn, out: x.outOn, who: x.requesterName, unit: x.unitName, reason: x.reason, content: x.content, amount: x.amount, done: x.doneAt ? vnDay(x.doneAt) : null })) }, headOf(await conf.all())));
  });
  const same = async (tx: Read, y: { visitCode?: string; cardNo?: string }, not = 0): Promise<SameRecord[]> => { const w = sameVisit(y, not); return w ? (await tx.select().from(q).where(w).orderBy(desc(q.createdAt)).limit(5)).map((x) => ({ id: x.id, code: x.code, patient: x.patient, requester: x.requesterName, at: x.createdAt.toISOString() })) : []; };
  app.get('/api/records/same', async (req) => { const y = req.query as Record<string, unknown>, str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 60) : ''); return same(db, { visitCode: str(y.visitCode), cardNo: str(y.cardNo) }, Number(y.not) || 0); });

  async function one(me: Me, id: number): Promise<RecordDetail> {
    const sign = await signerOf(db, me), a = alias(p, 'm1'), b = alias(p, 'm2'), [r] = await db.select({ q, creator: a.fullName, back: b.fullName }).from(q).leftJoin(a, eq(a.id, q.createdBy)).leftJoin(b, eq(b.id, q.returnedBy)).where(and(eq(q.id, id), seen(me, sign))); if (!r) throw new AppError(404, 'Không tìm thấy phiếu này');
    const x = r.q, flow = sign.flows.get(x.flowId)!, [done, now, templates] = await Promise.all([db.select().from(s).where(eq(s.requestId, id)).orderBy(s.id), isOpen(x.state) ? signersOf(db, flow.steps[x.step], x) : [], listTemplates(db, 'record')]), mine = sign.can(flow, x), step = flow.steps[x.step];
    return { ...item(me, sign, x), requesterId: x.requesterId, requesterTitle: x.requesterTitle, creator: r.creator ?? '', unitId: x.unitId, flowId: x.flowId, flow: flow.name, payer: x.payer, amount: x.amount, returnNote: x.returnNote, returnedBy: r.back ?? '', closeNote: x.closeNote, updatedAt: x.updatedAt.toISOString(), templates, canTemplate: can(me, 'print.setup'),
      steps: flow.steps.map((t, i) => { const g = done.find((z) => z.stepKey === t.key), here = !g && i === x.step && isOpen(x.state); return { key: t.key, name: t.name, title: t.title, ask: t.ask, needNote: t.needNote, state: g ? 'DONE' as const : here ? 'NOW' as const : 'NEXT' as const, by: g?.name ?? '', at: g?.at.toISOString() ?? '', note: g?.note ?? '', intact: g?.hash ? g.hash === contentHash(x, t.key) : null, signers: here ? now.map((z) => z.name) : [] }; }),
      can: { sign: mine, back: mine && x.step > 0 && !!step?.canReturn, edit: canEditRecord(x) && (isOwner(me, x) || runs(me)), recall: canRecall(x, flow.steps) && x.requesterId === me.id, cancel: isOpen(x.state) && (isOwner(me, x) || runs(me)) } };
  }
  app.get('/api/records/:id', async (req) => one(sessionOf(req).me, idOf(req)));

  /** Người đề nghị và khoa ghi trên phiếu lấy theo hồ sơ nhân sự tại lúc lập. */
  async function who(tx: Tx, y: RecordInput) {
    const [x] = await tx.select({ name: p.fullName, unitId: p.unitId }).from(p).where(and(eq(p.id, y.requesterId), eq(p.active, true), sql`${p.deletedAt} is null`)); if (!x) throw new AppError(400, 'Người đề nghị không còn làm việc', { requesterId: 'Chọn người khác' }); const unitId = y.unitId ?? x.unitId, [k] = unitId ? await tx.select({ name: u.name }).from(u).where(eq(u.id, unitId)) : []; if (y.unitId && !k) throw new AppError(400, 'Không tìm thấy khoa này', { unitId: 'Chọn lại khoa' });
    return { requesterId: y.requesterId, requesterName: x.name, requesterTitle: y.requesterTitle, unitId, unitName: k?.name ?? '' };
  }
  const body = (y: RecordInput) => ({ patient: y.patient, birth: y.birth, gender: y.gender, visitCode: y.visitCode, cardNo: y.cardNo, inOn: y.inOn, outOn: y.outOn, payer: y.payer, reason: y.reason, content: y.content, amount: y.amount, urgent: y.urgent });
  app.post('/api/records', async (req, reply) => {
    const y = parse(NewRecord, req.body), { me } = sessionOf(req);
    const r = await db.transaction(async (tx) => {
      if (!y.anyway) { const l = await same(tx, y); if (l.length) throw new AppError(409, `Hồ sơ này đang có phiếu ${l.map((x) => x.code).join(', ')} chưa xong. Đánh dấu "Vẫn lập phiếu mới" nếu cần thêm phiếu.`, { visitCode: 'Đã có phiếu chưa xong' }); }
      const w = await who(tx, y), flow = await flowFor(tx, w.unitId, y.flowId), got = await tx.execute(sql`select nextval(pg_get_serial_sequence('record_requests', 'id')) as n`), no = Number((got as unknown as { rows: { n: string }[] }).rows[0]!.n), code = `SDS-${String(no).padStart(4, '0')}`;
      const [x] = await tx.insert(q).values({ id: no, code, flowId: flow.id, step: 0, stepKey: flow.steps[0]!.key, createdBy: me.id, ...w, ...body(y) }).returning();
      await record(tx, req, { area: 'record', action: 'CREATE', entity: 'record', entityId: x!.id, unitId: x!.unitId, summary: `Lập phiếu ${code}, người bệnh ${y.patient}` });
      if (y.sign && (await signerOf(tx, me)).can(flow, x!) && !flow.steps[0]!.needNote) { await signOne(tx, req, me, x!, flow, ''); return { id: x!.id, message: `Đã lập và ký phiếu ${code}` }; }
      await tell(tx, x!, flow, me); return { id: x!.id, message: `Đã lập phiếu ${code}, chờ ${w.requesterId === me.id ? 'bạn' : w.requesterName} ký` };
    });
    return reply.status(201).send(r);
  });
  app.put('/api/records/:id', async (req) => {
    const id = idOf(req), y = parse(RecordInput, req.body), { me } = sessionOf(req);
    return db.transaction(async (tx) => {
      const x = await load(tx, me, await signerOf(tx, me), id); if (!isOwner(me, x) && !runs(me)) throw new AppError(403, 'Chỉ người lập hoặc người đề nghị sửa được phiếu này'); if (!canEditRecord(x)) throw new AppError(409, isOpen(x.state) ? 'Phiếu đã có người ký. Hãy rút về hoặc nhờ người đang ký trả lại rồi mới sửa.' : 'Phiếu đã kết thúc nên không sửa được'); assertFresh(x, y.updatedAt);
      const w = await who(tx, y), flow = y.flowId && y.flowId !== x.flowId ? await flowFor(tx, w.unitId, y.flowId) : null, to = { ...w, ...body(y), ...(flow ? { flowId: flow.id, stepKey: flow.steps[0]!.key } : {}) }, d = diff(Object.fromEntries(Object.keys(to).map((k) => [k, x[k as keyof Row]])), to); if (!d.changed) return { message: 'Không có gì thay đổi', id };
      await tx.update(q).set({ ...to, updatedAt: new Date() }).where(eq(q.id, id)); await record(tx, req, { area: 'record', action: 'UPDATE', entity: 'record', entityId: id, unitId: w.unitId, summary: `Sửa phiếu ${x.code}`, before: d.before, after: d.after }); return { message: `Đã lưu phiếu ${x.code}`, id };
    });
  });
  app.post('/api/records/:id/sign', async (req) => {
    const id = idOf(req), y = parse(RecordSign, req.body), { me } = sessionOf(req);
    return db.transaction(async (tx) => { const sign = await signerOf(tx, me), x = await load(tx, me, sign, id), flow = sign.flows.get(x.flowId)!; if (!isOpen(x.state)) throw new AppError(409, 'Phiếu đã kết thúc'); if (!sign.can(flow, x)) throw new AppError(403, `Bước "${flow.steps[x.step]?.name}" không phải do bạn ký`); if (flow.steps[x.step]!.needNote && !y.note) throw new AppError(400, 'Bước này phải ghi ý kiến', { note: 'Ghi ý kiến' });
      const z = await signOne(tx, req, me, x, flow, y.note); return { message: z.state === 'DONE' ? `Phiếu ${x.code} đã ký xong` : `Đã ký phiếu ${x.code}. Tiếp theo: ${flow.steps[z.step]!.name}.` }; });
  });
  /** Ký nhiều phiếu một lượt: phiếu nào không ký được thì giữ nguyên và báo số lượng. */
  app.post('/api/records/sign', async (req) => {
    const y = parse(RecordSignMany, req.body), { me } = sessionOf(req);
    return db.transaction(async (tx) => { const sign = await signerOf(tx, me), rows = await tx.select().from(q).where(and(inArray(q.id, y.ids), seen(me, sign))).orderBy(q.id).for('update'), ok = rows.filter((x) => { const f = sign.flows.get(x.flowId); return sign.can(f, x) && (y.note || !f!.steps[x.step]!.needNote); }); if (!ok.length) throw new AppError(409, 'Không phiếu nào trong lựa chọn đang chờ bạn ký'); for (const x of ok) await signOne(tx, req, me, x, sign.flows.get(x.flowId)!, y.note); const left = y.ids.length - ok.length; return { message: `Đã ký ${vn(ok.length)} phiếu${left ? `. ${vn(left)} phiếu giữ nguyên vì không chờ bạn ký hoặc phải ghi ý kiến riêng.` : ''}` }; });
  });
  /** Về bước đầu: nội dung sẽ sửa nên chữ ký cũ hết giá trị; ai đã ký còn trong dòng thời gian. */
  async function reopen(tx: Tx, req: FastifyRequest, x: Row, flow: Flow, set: Partial<typeof q.$inferInsert>, action: string, summary: string) {
    const gone = await tx.delete(s).where(eq(s.requestId, x.id)).returning({ name: s.name, step: s.stepName }), at = new Date(); await tx.update(q).set({ step: 0, stepKey: flow.steps[0]!.key, since: at, updatedAt: at, ...set }).where(eq(q.id, x.id));
    await record(tx, req, { area: 'record', action, entity: 'record', entityId: x.id, unitId: x.unitId, summary, before: { signs: gone.map((g) => `${g.step}: ${g.name}`) }, after: { signs: [] } });
  }
  app.post('/api/records/:id/return', async (req) => {
    const id = idOf(req), y = parse(Reason, req.body), { me } = sessionOf(req);
    return db.transaction(async (tx) => { const sign = await signerOf(tx, me), x = await load(tx, me, sign, id), flow = sign.flows.get(x.flowId)!; if (!isOpen(x.state)) throw new AppError(409, 'Phiếu đã kết thúc'); if (x.step === 0) throw new AppError(409, 'Phiếu đang ở người đề nghị nên không cần trả lại'); if (!sign.can(flow, x)) throw new AppError(403, 'Chỉ người đang ký bước này mới trả lại được'); if (!flow.steps[x.step]!.canReturn) throw new AppError(403, 'Bước này không được trả lại');
      await reopen(tx, req, x, flow, { state: 'RETURNED', returns: x.returns + 1, returnNote: y.reason, returnedBy: me.id, returnedAt: new Date() }, 'RETURN', `Trả lại phiếu ${x.code}: ${y.reason}`); await notify(tx, [x.requesterId, x.createdBy], { area: 'record', title: `Phiếu ${x.code} bị trả lại`, body: y.reason, link: `/benh-an?mo=${id}`, urgent: true }, me.id); return { message: `Đã trả lại phiếu ${x.code}` }; });
  });
  app.post('/api/records/:id/recall', async (req) => {
    const id = idOf(req), { me } = sessionOf(req);
    return db.transaction(async (tx) => { const sign = await signerOf(tx, me), x = await load(tx, me, sign, id), flow = sign.flows.get(x.flowId)!; if (x.requesterId !== me.id) throw new AppError(403, 'Chỉ người đề nghị mới rút được phiếu'); if (!canRecall(x, flow.steps)) throw new AppError(409, 'Bước sau đã ký nên không rút về được. Hãy nhờ người đang ký trả lại.'); await reopen(tx, req, x, flow, { state: 'WAIT' }, 'RECALL', `Rút phiếu ${x.code} về để sửa`); return { message: `Đã rút phiếu ${x.code} về. Sửa xong thì ký lại.` }; });
  });
  app.post('/api/records/:id/cancel', async (req) => {
    const id = idOf(req), y = parse(Reason, req.body), { me } = sessionOf(req);
    return db.transaction(async (tx) => { const sign = await signerOf(tx, me), x = await load(tx, me, sign, id); if (!isOwner(me, x) && !runs(me)) throw new AppError(403, 'Chỉ người lập hoặc người đề nghị huỷ được phiếu này'); if (!isOpen(x.state)) throw new AppError(409, x.state === 'DONE' ? 'Phiếu đã ký xong nên không huỷ được' : 'Phiếu đã huỷ rồi'); const at = new Date();
      await tx.update(q).set({ state: 'CANCELLED', closeNote: y.reason, since: at, updatedAt: at }).where(eq(q.id, id)); await record(tx, req, { area: 'record', action: 'CANCEL', entity: 'record', entityId: id, unitId: x.unitId, summary: `Huỷ phiếu ${x.code}: ${y.reason}` }); await notify(tx, [x.requesterId, x.createdBy], { area: 'record', title: `Phiếu ${x.code} đã bị huỷ`, body: y.reason, link: `/benh-an?mo=${id}` }, me.id); return { message: `Đã huỷ phiếu ${x.code}` }; });
  });
  app.get('/api/records/:id/print', async (req, reply) => {
    const { me } = sessionOf(req), id = idOf(req), y = req.query as { as?: string; template?: string }, d = await one(me, id), pick = y.template !== undefined && /^\d+$/.test(y.template) ? Number(y.template) : undefined, [t, all, hashes] = await Promise.all([templateFor(db, 'record', pick), conf.all(), db.select({ key: s.stepKey, hash: s.hash }).from(s).where(eq(s.requestId, id))]), head = headOf(all), day = (v: string | null) => (v ? dmy(v) : '');
    const data = { soPhieu: d.code, nguoiDeNghi: d.requester, chucDanh: d.requesterTitle, khoa: d.unit, nguoiBenh: d.patient, namSinh: d.birth, gioiTinh: d.gender, maKcb: d.visitCode, theBhyt: d.cardNo, ngayVao: day(d.inOn), ngayRa: day(d.outOn), doiTuong: d.payer, lyDo: d.reason, noiDung: d.content, soTien: d.amount, ngayLap: minutes(new Date(d.createdAt)).split(' ').pop()!, trangThai: RECORD_STATES[d.state] };
    const done = d.steps.filter((z) => z.state === 'DONE'), text = (key: string, label: string, width: number) => ({ key, label, width, type: 'text' as const });
    const doc = makeDoc({ title: `Phiếu ${d.code}`, body: t.body, data, head, landscape: t.landscape, fontSize: t.fontSize, signs: d.steps.map((z) => ({ title: z.title, name: z.by, at: z.at ? minutes(new Date(z.at)) : undefined })), blocks: { ky_so: pdfTable({ columns: [text('step', 'Bước', 26), text('by', 'Người ký', 24), text('at', 'Lúc ký', 18), text('note', 'Ý kiến', 24), text('hash', 'Mã đối chiếu', 32)], rows: done.map((z) => ({ step: z.name, by: z.by, at: minutes(new Date(z.at)), note: z.note, hash: hashes.find((h) => h.key === z.key)?.hash ?? '' })), total: {} }, 497) } });
    return y.as === 'docx' ? sendFile(reply, 'docx', `Phiếu ${d.code}`, await toDocx(doc, head.hospital)) : sendFile(reply, 'pdf', `Phiếu ${d.code}`, await toPdf(doc));
  });
}
