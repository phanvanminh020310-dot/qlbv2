/** Phiếu PT/TT: lập, tính tiền, hoàn tất, mở lại, ảnh minh chứng. Mọi số tiền chia đều do máy chủ tính. */
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, asc, count, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { PtttDrop, PtttInput, PtttMove, PtttQuery, PtttReopen, ValuesQuery, type GridValues, type Me, type PtttDetail, type PtttDropped, type PtttItem, type PtttPage } from '@qlbs/contracts';
import { EXTRA_AT, PAY_AT, byPay, payRole, PTTT_CLASSES, PTTT_COLUMNS, PTTT_METHODS, PTTT_MODES, PTTT_PAID, PTTT_ROLES, PTTT_TODO, calculate, extraBase, extraItems, extraLines, foldKey, fromVnMinute, outerShares, proofFits, ptttProblem, ptttWarnings, requestMoney, sectionName, vnMinute, type Problem, type PtttConfig, type PtttDraft, type PtttFrom, type PtttSibling } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { fileData, files, people as p, ptttCases as c, ptttFunds as f, ptttMembers as m, ptttRules as r, units as u } from '../db/schema/index.ts';
import { assertFresh, idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { at, gridCols, gridOrder, gridValues, gridWhere, nameIn } from '../lib/grid.ts';
import { canIn, reachOf, within } from '../lib/reach.ts';
import { fileType, readBody, type TalkOf } from '../lib/talk.ts';
import { dayStart, has } from '../lib/text.ts';
import { assertOpen, closedText, lockMonths, monthOf } from './review.ts';
import { lockRules, ruleFor } from './rules.ts';
import { serviceOn } from './services.ts';

type Row = typeof c.$inferSelect; type Member = Omit<typeof m.$inferSelect, 'id' | 'caseId'>;
/** Phiếu nháp nhập từ sổ còn thiếu dịch vụ, hoặc có tên chưa gắn với ai. */
const TODO = sql<string[]>`(case when pttt_cases.state <> 'NHAP' then array[]::text[] else array_remove(array[case when pttt_cases.service_id is null then ${sql.raw(`'${PTTT_TODO.service}'`)} end, case when pttt_cases.mode = 'CHUA_CHON' then ${sql.raw(`'${PTTT_TODO.mode}'`)} end, case when exists (select 1 from pttt_members x where x.case_id = pttt_cases.id and x.person_id is null and x.name <> '') then ${sql.raw(`'${PTTT_TODO.people}'`)} end]::text[], null) end)`;
/** Mọi lần người dùng lưu, mở lại hay bị trả lại đều đổi `updated_at`, nên khác `book_at` là đã có người động vào. */
export const FROM = sql<PtttFrom>`(case when pttt_cases.book_key is null then 'TAY' when pttt_cases.book_at = pttt_cases.updated_at then 'SO' else 'SO_SUA' end)`;
const has1 = at('pttt_cases'), COLS = gridCols(PTTT_COLUMNS, { ...Object.fromEntries(['kcb', 'patient', 'mode', 'base', 'state', 'ref', 'klass', 'paid', 'note'].map((k) => [k, has1(k)])), startAt: has1('start_at'), serviceCode: has1('service_code'), serviceName: has1('service_name'), peopleTotal: has1('people_total'), fundTotal: has1('fund_total'), allowanceTotal: has1('allowance_total'), doneAt: has1('done_at'), todo: TODO, origin: FROM, unit: nameIn('units', 'pttt_cases.unit_id'), partner: nameIn('units', 'pttt_cases.partner_unit_id') });
const NO_CLASS = 'Danh mục chưa ghi loại PT/TT của dịch vụ này nên không chọn hình thức phụ cấp được. Báo người quản lý danh mục.', vn = (n: number) => n.toLocaleString('vi-VN'), GONE = 'Không tìm thấy phiếu này', STALE = 'Giá hoặc tỷ lệ vừa thay đổi sau khi lưu nháp. Hãy sửa phiếu, lưu lại để tính lại tiền rồi hoàn tất.';
/** Khoa chính và khoa phối hợp cùng xem được; ngoài ra ai cũng xem được phiếu mình lập. */
const seen = (me: Me): SQL => { const own = { col: c.createdBy, id: me.id }, l = (['pttt.view', 'pttt.entry', 'pttt.review'] as const).map((x) => reachOf(me, x)); return and(isNull(c.deletedAt), l.includes('ALL') ? undefined : or(...l.flatMap((x) => [within(x, c.unitId, own), within(x, c.partnerUnitId)])))!; };
/** Chỉ khoa chính lập và sửa. */
const edits = (me: Me, unitId: number) => canIn(me, 'pttt.entry', unitId);
const fail = (x: Problem | null) => { if (x) throw new AppError(400, x.text, { [x.field]: x.text }); };

const load = async (tx: Tx, me: Me, id: number, updatedAt: string | undefined, state?: Row['state']): Promise<Row> => {
  await lockMonths(tx); const [x] = await tx.select().from(c).where(and(eq(c.id, id), seen(me))).for('update'); if (!x) throw new AppError(404, GONE); if (!edits(me, x.unitId)) throw new AppError(403, 'Chỉ khoa chính của phiếu được sửa');
  assertFresh(x, updatedAt); if (state && x.state !== state) throw new AppError(409, x.state === 'DA_CHOT' ? closedText(monthOf(x.startAt)) : x.state === 'DA_DUYET' ? 'Phiếu đã duyệt. Cần sửa thì nhờ người duyệt trả lại phiếu.' : state === 'NHAP' ? 'Phiếu đã hoàn tất. Hãy mở lại phiếu trước.' : 'Phiếu đang là nháp'); return x;
};
/** Khoá theo mã KCB để hai khoa lưu cùng lúc không lọt phiếu trùng. */
const siblings = async (tx: Tx, key: string): Promise<PtttSibling[]> => {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`pttt:kcb:${key}`}))`);
  return (await tx.select({ id: c.id, mode: c.mode, ref: c.ref, startAt: c.startAt, timed: c.timed, serviceHh: c.serviceHh, patient: c.patient, birth: c.birth, gender: c.gender }).from(c).where(and(eq(c.kcbKey, key), isNull(c.deletedAt)))).map((x) => ({ ...x, startAt: startText(x) }));
};
const startText = (x: { startAt: Date; timed: boolean }) => vnMinute(x.startAt).slice(0, x.timed ? 16 : 10);
/** Tên vị trí: ê-kíp theo thứ tự cố định, người nhận theo mục thì theo bộ tỷ lệ. */
const roleAt = (config: PtttConfig, x: Pick<Row, 'section' | 'item'>) => (i: number) => (i >= PAY_AT ? payRole(i) : PTTT_ROLES[i]) ?? extraLines(config, x.section, x.item).filter((y) => y.into === 'NGUOI')[i - EXTRA_AT]?.to ?? '';
const draftOf = (x: Omit<Row, 'id' | 'state' | 'createdAt' | 'createdBy' | 'deletedAt' | 'search' | 'doneAt' | 'doneBy' | 'updatedAt' | 'proof' | 'proofId' | 'bookKey' | 'bookAt' | 'approvedAt' | 'approvedBy' | 'returned'>, id: number, people: Member[], catalogPrice: number, config: PtttConfig): PtttDraft => ({ id, kcb: x.kcb, patient: x.patient, birth: x.birth, gender: x.gender, ref: x.ref, unitId: x.unitId, partnerUnitId: x.partnerUnitId, deptCount: x.deptCount, startAt: startText(x), endAt: x.endAt && vnMinute(x.endAt), mode: x.mode, method: x.method, serviceHh: x.serviceHh, serviceCode: x.serviceCode, serviceGroup: x.serviceGroup, section: x.section, item: x.item, klass: x.klass, lines: x.mode === 'KHOAN' ? extraLines(config, x.section, x.item) : [], catalogPrice, qty: x.qty, price: x.price, cost: x.cost, paid: x.paid, base: x.base, note: x.note, people: people.map((y) => ({ ...y, role: roleAt(config, x)(y.position) })), peopleTotal: x.peopleTotal, allowanceTotal: x.allowanceTotal });
const team = (tx: Pick<Db, 'select'>, id: number) => tx.select({ position: m.position, personId: m.personId, staffCode: m.staffCode, name: m.name, percent: m.percent, amount: m.amount, allowance: m.allowance }).from(m).where(eq(m.caseId, id)).orderBy(asc(m.position));
/** Nội dung phiếu viết bằng chữ, để nhật ký đọc được ngay. */
const facts = (x: Omit<Row, 'id' | 'state' | 'createdAt' | 'createdBy' | 'deletedAt' | 'search' | 'doneAt' | 'doneBy' | 'updatedAt' | 'proof' | 'proofId' | 'bookKey' | 'bookAt' | 'approvedAt' | 'approvedBy' | 'returned'>, l: Member[], units: Map<number, string>) => ({
  'Mã KCB': x.kcb, 'Người bệnh': x.patient, 'Ngày sinh': x.birth, 'Giới tính': x.gender, 'Số phiếu': x.ref, 'Phòng': x.room, 'Khoa chính': units.get(x.unitId) ?? x.unitId, 'Khoa phối hợp': x.partnerUnitId ? units.get(x.partnerUnitId) ?? x.partnerUnitId : '', 'Số khoa': x.deptCount,
  'Ngày thực hiện': vnMinute(x.startAt).replace('T', ' ').slice(0, x.timed ? 16 : 10), 'Kết thúc': x.endAt ? vnMinute(x.endAt).replace('T', ' ') : '', 'Hình thức': PTTT_MODES[x.mode], 'Cách chia': x.mode === 'KHOAN' ? `${sectionName(x.section)}, ${x.item || 'chưa chọn nội dung'}` : PTTT_METHODS[x.method], 'Dịch vụ': `${x.serviceCode} ${x.serviceName}`, 'Loại PT/TT': PTTT_CLASSES[x.klass] ?? '', 'Số lượng': x.qty, 'Đơn giá': vn(x.unitPrice), 'Giá thu': vn(x.price), 'Chi phí': x.cost === null ? 'Chưa biết' : vn(x.cost), 'Người bệnh trả': PTTT_PAID[x.paid],
  'Tiền đem chia': vn(x.base), 'Cho người': vn(x.peopleTotal), 'Vào quỹ khoa': vn(x.fundTotal), 'Phụ cấp PT/TT': vn(x.allowanceTotal), 'Ê-kíp': l.map((y) => `${y.name || 'chưa chọn'} ${vn(y.amount)}${y.allowance ? `, phụ cấp ${vn(y.allowance)}` : ''}`).join('; '), 'Ghi chú': x.note,
});

/** Khoản theo mục lấy giá yêu cầu; dịch vụ chỉ có viện phí (phần lớn mã giường) thì lấy viện phí. */
const priceOf = (s: { request: number; hospital: number }) => s.request || s.hospital;

export const ptttTalk: TalkOf = async (db, me, id) => { const [x] = await db.select().from(c).where(and(eq(c.id, id), seen(me))); if (!x) throw new AppError(404, GONE); return { area: 'pttt', title: `phiếu PT/TT ${x.kcb}`, link: `/pttt?mo=${id}`, write: true, people: [x.createdBy, x.doneBy] }; };

export function registerPttt(app: FastifyInstance, db: Db) {
  const see = { preHandler: need('pttt.view', 'pttt.entry', 'pttt.review') }, edit = { preHandler: need('pttt.entry') };
  const where = (me: Me, q: PtttQuery, skip = '') => { const [y, n] = (q.month ?? '').split('-').map(Number), next = n === 12 ? `${y! + 1}-01` : `${y}-${String((n ?? 0) + 1).padStart(2, '0')}`; return and(seen(me), has(c.search, q.q), q.state ? eq(c.state, q.state) : undefined, q.unitId ? or(eq(c.unitId, q.unitId), eq(c.partnerUnitId, q.unitId)) : undefined, q.month ? sql`${c.startAt} >= ${dayStart(`${q.month}-01`).toISOString()}::timestamptz and ${c.startAt} < ${dayStart(`${next}-01`).toISOString()}::timestamptz` : undefined, gridWhere(COLS, q.filter, skip)); };
  const item = (x: Row, unit: string, partner: string | null, todo: string[], origin: PtttFrom): PtttItem => ({ todo, origin, id: x.id, state: x.state, kcb: x.kcb, patient: x.patient, startAt: x.startAt.toISOString(), serviceCode: x.serviceCode, serviceName: x.serviceName, mode: x.mode, unit, partner: partner ?? '', base: x.base, peopleTotal: x.peopleTotal, fundTotal: x.fundTotal, allowanceTotal: x.allowanceTotal, timed: x.timed, ref: x.ref, klass: x.klass, paid: x.paid, note: x.note, doneAt: x.doneAt?.toISOString() ?? null, returned: x.state === 'NHAP' ? x.returned : '' });
  const names = { unit: sql<string>`${nameIn('units', 'pttt_cases.unit_id')}`, partner: sql<string | null>`${nameIn('units', 'pttt_cases.partner_unit_id')}`, todo: TODO, origin: FROM };

  app.get('/api/pttt/cases', see, async (req): Promise<PtttPage> => {
    const q = parse(PtttQuery, req.query), w = where(sessionOf(req).me, q), total = (x: typeof c.peopleTotal | typeof c.fundTotal | typeof c.allowanceTotal) => sql<number>`coalesce(sum(${x}), 0)`.mapWith(Number);
    const [rows, [n]] = await Promise.all([db.select({ c, ...names }).from(c).where(w).orderBy(...gridOrder(COLS, q.order, [desc(c.startAt), desc(c.id)])).limit(q.pageSize).offset((q.page - 1) * q.pageSize), db.select({ n: count(), peopleTotal: total(c.peopleTotal), fundTotal: total(c.fundTotal), allowanceTotal: total(c.allowanceTotal) }).from(c).where(w)]);
    return { items: rows.map((x) => item(x.c, x.unit, x.partner, x.todo, x.origin)), total: n!.n, page: q.page, pageSize: q.pageSize, sums: { peopleTotal: n!.peopleTotal, fundTotal: n!.fundTotal, allowanceTotal: n!.allowanceTotal } };
  });
  app.get('/api/pttt/cases/values', see, async (req): Promise<GridValues> => { const v = parse(ValuesQuery, req.query); return gridValues(COLS, v.col, v.find, (sel) => db.select(sel).from(c), where(sessionOf(req).me, parse(PtttQuery, req.query), v.col)); });
  app.get('/api/pttt/cases/:id', see, async (req): Promise<PtttDetail> => {
    const id = idOf(req), { me } = sessionOf(req), [y] = await db.select({ c, ...names, rule: { name: r.name, basis: r.basis, official: r.official }, config: r.config, creator: p.fullName }).from(c).innerJoin(r, eq(r.id, c.ruleId)).leftJoin(p, eq(p.id, c.createdBy)).where(and(eq(c.id, id), seen(me))); if (!y) throw new AppError(404, GONE);
    const x = y.c, [members, funds] = await Promise.all([team(db, id), db.select({ side: f.side, unit: u.name, percent: f.percent, amount: f.amount }).from(f).leftJoin(u, eq(u.id, f.unitId)).where(eq(f.caseId, id)).orderBy(asc(f.side))]), mine = edits(me, x.unitId), checks = canIn(me, 'pttt.review', x.unitId);
    return { ...item(x, y.unit, y.partner, y.todo, y.origin), birth: x.birth, gender: x.gender, room: x.room, unitId: x.unitId, partnerUnitId: x.partnerUnitId, deptCount: x.deptCount, endAt: x.endAt?.toISOString() ?? null, method: x.method, serviceId: x.serviceId, serviceHh: x.serviceHh, serviceGroup: x.serviceGroup, section: x.section, item: x.item, qty: x.qty, unitPrice: x.unitPrice, price: x.price, cost: x.cost, updatedAt: x.updatedAt.toISOString(), creator: y.creator ?? '',
      members: members.map((z) => ({ ...z, role: roleAt(y.config, x)(z.position) })), outer: outerShares(y.config, x.mode, x.base, x), funds: funds.map((z) => ({ ...z, unit: z.unit ?? '' })), rule: y.rule, warnings: x.serviceId ? ptttWarnings(draftOf(x, id, members, x.unitPrice, y.config)) : [`Chưa chọn dịch vụ. Sổ phẫu thuật ghi: ${x.serviceName}`], proof: x.proof && { amount: x.proof.amount, fits: proofFits(x, x.proof) }, approvedAt: x.approvedAt?.toISOString() ?? null, can: { edit: mine && x.state === 'NHAP', reopen: mine && x.state === 'HOAN_TAT', approve: checks && x.state === 'HOAN_TAT', giveBack: checks && (x.state === 'HOAN_TAT' || x.state === 'DA_DUYET') } };
  });

  const save = async (tx: Tx, me: Me, old: Row | null, y: PtttInput) => {
    if (!edits(me, y.unitId)) throw new AppError(403, 'Bạn không được lập phiếu cho khoa này', { unitId: 'Chọn khoa của bạn' }); await assertOpen(tx, y.startAt.slice(0, 7), 'startAt');
    const deptCount = y.mode === 'PHU_CAP' ? 1 : y.deptCount, partnerUnitId = deptCount === 2 || y.mode === 'KHOAN' ? y.partnerUnitId : null, want = [y.unitId, ...(partnerUnitId ? [partnerUnitId] : [])], units = new Map((await tx.select({ id: u.id, name: u.name }).from(u).where(and(inArray(u.id, [...want, ...(old ? [old.unitId, old.partnerUnitId ?? old.unitId] : [])]), isNull(u.deletedAt)))).map((x) => [x.id, x.name]));
    if (want.some((x) => !units.has(x))) throw new AppError(400, 'Khoa không còn trong danh mục', { [units.has(y.unitId) ? 'partnerUnitId' : 'unitId']: 'Chọn lại khoa' });
    await lockRules(tx); const day = y.startAt.slice(0, 10), rule = await ruleFor(tx, day), s = await serviceOn(tx, y.serviceId, day); if (!s.active && old?.serviceId !== s.id) throw new AppError(400, 'Dịch vụ đã ngừng dùng', { serviceId: 'Chọn dịch vụ khác' });
    // Ô không thuộc hình thức đang chọn thì bỏ, không để số cũ nằm lại trên phiếu.
    const asked = y.mode === 'YEU_CAU', part = y.mode === 'KHOAN', items = part ? extraItems(rule.config, s.section) : [], item = items.length === 1 ? items[0]! : items.includes(y.item) ? y.item : '', lines = extraLines(rule.config, s.section, item); if (part && !items.length) throw new AppError(400, 'Dịch vụ này không thuộc mục nào có tỷ lệ riêng', { serviceId: 'Chọn hình thức khác, hoặc báo người quản lý danh mục' });
    const method = asked ? y.method : 'CHI_TIET' as const, qty = asked || part ? y.qty : 1, paid = asked ? y.paid : 'CHO' as const, cost = y.mode === 'PHU_CAP' || y.mode === 'CHUA_CHON' ? null : y.cost, unitPrice = asked ? s.request : part ? priceOf(s) : 0, known = s.pending ? '' : s.klass, klass = y.mode === 'PHU_CAP' ? known : y.klass || known; if (y.mode === 'PHU_CAP' && !known) throw new AppError(400, NO_CLASS, { mode: NO_CLASS });
    const money = asked ? requestMoney(qty, s.request, cost, paid === 'TU_TRA') : part ? extraBase(lines, qty, unitPrice, cost) : { price: y.mode === 'GOI' ? y.packagePrice : 0, base: y.mode === 'GOI' ? y.base : 0 };
    const shape = { mode: y.mode, method, deptCount, section: part ? s.section : '', item }, at = (i: number) => y.members.find((x) => x.position === i), sum = calculate(rule.config, { ...shape, base: money.base, qty, klass, day, filled: (i) => !!at(i)?.personId });
    const ids = [...new Set(sum.people.flatMap((x) => at(x.position)?.personId ?? []))], who = new Map((ids.length ? await tx.select({ id: p.id, code: p.staffCode, name: p.fullName }).from(p).where(and(inArray(p.id, ids), isNull(p.deletedAt))) : []).map((x) => [x.id, x])); if (who.size !== ids.length) throw new AppError(400, 'Có người trong ê-kíp không còn trong danh sách nhân sự', { members: 'Chọn lại người' });
    // Tên ghi trong sổ mà chưa chọn được người thì giữ lại, tới khi chọn hoặc bỏ.
    const was = old ? await team(tx, old.id) : [], written = (i: number) => { const z = at(i); return z && !z.personId && z.name && was.some((x) => !x.personId && x.name === z.name) ? z.name : ''; };
    const members: Member[] = sum.people.map((x) => { const z = who.get(at(x.position)?.personId ?? 0); return { position: x.position, personId: z?.id ?? null, staffCode: z?.code ?? '', name: z?.name ?? written(x.position), percent: x.percent, amount: x.amount, allowance: x.allowance }; });
    if (byPay(y.mode)) members.push(...y.members.filter((x) => x.position >= PAY_AT && !x.personId && written(x.position)).map((x) => ({ position: x.position, personId: null, staffCode: '', name: written(x.position), percent: null, amount: 0, allowance: 0 }))); if (new Set(members.map((x) => x.position)).size !== members.length) throw new AppError(400, 'Có hai người ở cùng một vị trí', { members: 'Chọn lại người' });
    // Năm sinh, giới tính, phòng không còn nhập ở phiếu; phiếu cũ đã có thì giữ.
    const v = { kcb: y.kcb, kcbKey: foldKey(y.kcb), patient: y.patient, birth: y.birth || (old?.birth ?? ''), gender: y.gender || (old?.gender ?? ''), ref: old?.ref ?? '', room: y.room || (old?.room ?? ''), timed: y.startAt.length > 10, section: shape.section, item, unitId: y.unitId, partnerUnitId, deptCount, startAt: fromVnMinute(y.startAt.length > 10 ? y.startAt : `${y.startAt}T00:00`), endAt: y.endAt ? fromVnMinute(y.endAt) : null, mode: y.mode, method, serviceId: s.id, serviceHh: s.hh, serviceCode: s.code, serviceName: s.name, serviceGroup: s.groupName, klass, qty, unitPrice, price: money.price, cost, paid, base: money.base, peopleTotal: sum.peopleTotal, fundTotal: sum.fundTotal, allowanceTotal: sum.allowanceTotal, ruleId: rule.id, note: y.note };
    fail(ptttProblem(draftOf(v, old?.id ?? 0, members, part ? unitPrice : s.request, rule.config), await siblings(tx, v.kcbKey), false, null));
    const [first] = old ? await tx.update(c).set({ ...v, updatedAt: new Date() }).where(eq(c.id, old.id)).returning() : await tx.insert(c).values({ ...v, createdBy: me.id }).returning();
    // Số phiếu do hệ thống đánh theo thứ tự lập, không trùng; phiếu cũ đã có số thì giữ số cũ.
    const [x] = first!.ref ? [first] : await tx.update(c).set({ ref: `PT${String(first!.id).padStart(6, '0')}` }).where(eq(c.id, first!.id)).returning();
    await tx.delete(m).where(eq(m.caseId, x!.id)); if (members.length) await tx.insert(m).values(members.map((z) => ({ ...z, caseId: x!.id }))); await tx.delete(f).where(eq(f.caseId, x!.id)); if (sum.funds.length) await tx.insert(f).values(sum.funds.map(({ name: _, ...z }) => ({ ...z, caseId: x!.id, unitId: z.side ? partnerUnitId ?? (part ? y.unitId : null) : y.unitId })));
    return { x: x!, before: old ? facts(old, was, units) : {}, after: facts({ ...v, ref: x!.ref }, members, units) };
  };
  app.post('/api/pttt/cases', edit, async (req, reply) => {
    const y = parse(PtttInput, req.body), { me } = sessionOf(req);
    const id = await db.transaction(async (tx) => { await lockMonths(tx); const { x, after } = await save(tx, me, null, y); await record(tx, req, { area: 'pttt', action: 'CREATE', entity: 'pttt', entityId: x.id, unitId: x.unitId, summary: `Lập phiếu PT/TT ${x.kcb}`, after }); return x.id; });
    return reply.status(201).send({ id, message: 'Đã lưu nháp' });
  });
  app.put('/api/pttt/cases/:id', edit, async (req) => {
    const id = idOf(req), y = parse(PtttInput, req.body), { me } = sessionOf(req); if (!y.updatedAt) throw new AppError(400, 'Thiếu mốc sửa của phiếu. Hãy đóng lại rồi mở lại phiếu.');
    await db.transaction(async (tx) => { const old = await load(tx, me, id, y.updatedAt, 'NHAP'), { x, before, after } = await save(tx, me, old, y), df = diff(before, after); await record(tx, req, { area: 'pttt', action: 'UPDATE', entity: 'pttt', entityId: id, unitId: x.unitId, summary: `Sửa phiếu PT/TT ${x.kcb}`, before: df.before, after: df.after }); });
    return { message: 'Đã lưu nháp' };
  });
  app.post('/api/pttt/cases/:id/done', edit, async (req) => {
    const id = idOf(req), { updatedAt } = parse(PtttMove, req.body), { me } = sessionOf(req);
    await db.transaction(async (tx) => {
      const x = await load(tx, me, id, updatedAt, 'NHAP'), near = (await lockRules(tx), await siblings(tx, x.kcbKey)), day = vnMinute(x.startAt).slice(0, 10), rule = await ruleFor(tx, day); if (!x.serviceId) throw new AppError(400, 'Phiếu nhập từ sổ chưa có dịch vụ. Bấm Sửa rồi chọn dịch vụ trong danh mục.', { serviceId: 'Chọn dịch vụ' }); const s = await serviceOn(tx, x.serviceId, day), l = await team(tx, id);
      await assertOpen(tx, day.slice(0, 7)); if (x.mode === 'PHU_CAP' && (s.pending ? '' : s.klass) !== x.klass) throw new AppError(409, s.klass && !s.pending ? 'Loại PT/TT trong danh mục vừa đổi. Hãy sửa phiếu, lưu lại để tính lại phụ cấp rồi hoàn tất.' : NO_CLASS);
      // Bộ tỷ lệ sửa được tại chỗ khi chưa có phiếu hoàn tất, nên phải so lại từng số tiền đã lưu.
      const again = calculate(rule.config, { mode: x.mode, method: x.method, deptCount: x.deptCount, base: x.base, qty: x.qty, klass: x.klass, day, section: x.section, item: x.item, filled: (i) => !!l.find((z) => z.position === i)?.personId }), part = x.mode === 'KHOAN', price = part ? priceOf(s) : s.request;
      if (rule.id !== x.ruleId || ((x.mode === 'YEU_CAU' || part) && price !== x.unitPrice) || (part && (s.section !== x.section || extraBase(extraLines(rule.config, x.section, x.item), x.qty, x.unitPrice, x.cost).base !== x.base)) || again.fundTotal !== x.fundTotal || again.people.length !== l.filter((z) => !byPay(x.mode) || z.personId).length || again.people.some((z) => { const w = l.find((q) => q.position === z.position); return !w || w.amount !== z.amount || w.allowance !== z.allowance || w.percent !== z.percent; })) throw new AppError(409, STALE);
      fail(ptttProblem(draftOf(x, id, l, price, rule.config), near, true, x.proofId ? x.proof : null)); await tx.update(c).set({ state: 'HOAN_TAT', returned: '', doneAt: new Date(), doneBy: me.id, updatedAt: new Date() }).where(eq(c.id, id));
      await record(tx, req, { area: 'pttt', action: 'COMPLETE', entity: 'pttt', entityId: id, unitId: x.unitId, summary: `Hoàn tất phiếu PT/TT ${x.kcb}, cho người ${vn(x.peopleTotal)} đ, vào quỹ khoa ${vn(x.fundTotal)} đ${x.allowanceTotal ? `, phụ cấp ${vn(x.allowanceTotal)} đ` : ''}` });
    }); return { message: 'Đã hoàn tất phiếu' };
  });
  app.post('/api/pttt/cases/:id/reopen', edit, async (req) => {
    const id = idOf(req), y = parse(PtttReopen, req.body), { me } = sessionOf(req);
    await db.transaction(async (tx) => { const x = await load(tx, me, id, y.updatedAt, 'HOAN_TAT'); await tx.update(c).set({ state: 'NHAP', doneAt: null, doneBy: null, updatedAt: new Date() }).where(eq(c.id, id)); await record(tx, req, { area: 'pttt', action: 'REOPEN', entity: 'pttt', entityId: id, unitId: x.unitId, summary: `Mở lại phiếu PT/TT ${x.kcb}: ${y.reason}` }); });
    return { message: 'Đã mở lại phiếu' };
  });
  app.delete('/api/pttt/cases/:id', edit, async (req) => {
    const id = idOf(req), { updatedAt } = parse(PtttMove, req.query), { me } = sessionOf(req);
    await db.transaction(async (tx) => { const x = await load(tx, me, id, updatedAt, 'NHAP'); await tx.update(c).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(c.id, id)); await record(tx, req, { area: 'pttt', action: 'DELETE', entity: 'pttt', entityId: id, unitId: x.unitId, summary: `Xoá phiếu nháp PT/TT ${x.kcb}` }); });
    return { message: 'Đã xoá phiếu nháp' };
  });

  /** Đếm trước, người dùng đồng ý đúng số đó rồi mới xoá; giữa chừng có người sửa làm số khác đi thì dừng. */
  app.post('/api/pttt/cases/delete', edit, async (req): Promise<PtttDropped> => {
    const y = parse(PtttDrop, req.body), { me } = sessionOf(req);
    return db.transaction(async (tx) => {
      await lockMonths(tx); const w = y.all ? where(me, { ...y.all, page: 1, pageSize: 1 }) : and(seen(me), inArray(c.id, y.ids)), mine = and(w, eq(c.state, 'NHAP'), within(reachOf(me, 'pttt.entry'), c.unitId));
      const [n] = await tx.select({ n: count() }).from(c).where(w), l = await tx.select({ id: c.id, kcb: c.kcb, ref: c.ref, unitId: c.unitId, origin: FROM }).from(c).where(mine).orderBy(asc(c.id)).for('update'), fresh = l.filter((x) => x.origin === 'SO').length, gone = y.keep ? l.filter((x) => x.origin === 'SO') : l, sum = { fresh, touched: l.length - fresh, locked: n!.n - l.length };
      if (y.count === undefined) return { message: '', ...sum }; if (y.count !== gone.length) throw new AppError(409, `Danh sách vừa thay đổi, giờ có ${vn(gone.length)} phiếu xoá được. Hãy xem lại rồi xoá.`);
      for (let i = 0; i < gone.length; i += 1000) await tx.update(c).set({ deletedAt: new Date(), updatedAt: new Date() }).where(inArray(c.id, gone.slice(i, i + 1000).map((x) => x.id)));
      await record(tx, req, ...gone.map((x) => ({ area: 'pttt' as const, action: 'DELETE' as const, entity: 'pttt', entityId: x.id, unitId: x.unitId, summary: `Xoá phiếu nháp PT/TT ${x.kcb}, số ${x.ref}, trong lần xoá ${vn(gone.length)} phiếu` }))); return { message: `Đã xoá ${vn(gone.length)} phiếu nháp`, ...sum };
    });
  });

  /** Ảnh gắn với đúng mã KCB, họ tên và số chênh lệch lúc tải lên; đổi một trong ba thì phải gắn lại. */
  const canProof = (x: Row) => { if (x.mode !== 'GOI') throw new AppError(400, 'Chỉ phiếu trọn gói cần ảnh minh chứng'); };
  app.post('/api/pttt/cases/:id/proof', edit, async (req, reply) => {
    const id = idOf(req), { me } = sessionOf(req), [look] = await db.select().from(c).where(and(eq(c.id, id), seen(me))); if (!look) throw new AppError(404, GONE); if (!edits(me, look.unitId)) throw new AppError(403, 'Chỉ khoa chính của phiếu được sửa'); canProof(look);
    const data = await readBody(req.body), type = ['png', 'jpg', 'webp'].map((x) => fileType(`a.${x}`, data)).find((x) => x) ?? ''; if (!type || (type === 'image/webp' && data.toString('latin1', 8, 12) !== 'WEBP')) throw new AppError(400, 'Chỉ nhận ảnh PNG, JPG hoặc WebP');
    await db.transaction(async (tx) => {
      const x = await load(tx, me, id, undefined, 'NHAP'); canProof(x); if (x.proofId) await tx.update(files).set({ deletedAt: new Date() }).where(eq(files.id, x.proofId));
      const [y] = await tx.insert(files).values({ entity: 'pttt-proof', entityId: id, name: `minh-chung.${type.slice(6)}`, type, size: data.length, sha256: createHash('sha256').update(data).digest('hex'), uploadedBy: me.id }).returning({ id: files.id }); await tx.insert(fileData).values({ fileId: y!.id, data });
      await tx.update(c).set({ proofId: y!.id, proof: { amount: x.base, kcb: x.kcb, patient: x.patient }, updatedAt: new Date() }).where(eq(c.id, id)); await record(tx, req, { area: 'pttt', action: 'FILE', entity: 'pttt', entityId: id, unitId: x.unitId, summary: `Gắn ảnh minh chứng ${vn(x.base)} đ cho phiếu PT/TT ${x.kcb}` });
    }); return reply.status(201).send({ message: 'Đã gắn ảnh minh chứng' });
  });
  app.get('/api/pttt/cases/:id/proof', see, async (req, reply) => {
    const [x] = await db.select({ type: files.type, data: fileData.data }).from(c).innerJoin(files, eq(files.id, c.proofId)).innerJoin(fileData, eq(fileData.fileId, files.id)).where(and(eq(c.id, idOf(req)), seen(sessionOf(req).me))); if (!x) throw new AppError(404, 'Phiếu chưa có ảnh minh chứng');
    return reply.type(x.type).header('cache-control', 'private, no-store').header('x-content-type-options', 'nosniff').send(x.data);
  });
}
