/** Khoa tự ghi biến động nhân sự của mình: chuyển khoa, nghỉ việc, nhân viên mới, đi làm lại. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { StaffDecision, StaffInput, type Me, type StaffBoard, type StaffCheck, type StaffItem } from '@qlbs/contracts';
import { addDays, addMonths, dmyy, monthOf, outranks } from '@qlbs/rules';
import { record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { AuthService } from '../auth/service.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { idOf, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { holdersOf, notify } from '../lib/notices.ts';
import { can, canIn } from '../lib/reach.ts';
import { plain, today } from '../lib/text.ts';
import { carryMarks, previewMove } from '../time/move.ts';
import { leaveBlocked, settleMove, shutMonth, stopWorking } from './periods.ts';
import { moveUnit, unitNames } from './service.ts';

const { people: p, personRequests: rq, personLeaves: lv, personUnits: pu, units, catalogItems: c, grants: g, timeMarks: m } = t;
type Request = typeof rq.$inferSelect;
export const KIND = { MOVE: 'Chuyển khoa', LEAVE: 'Nghỉ việc', NEW: 'Nhân viên mới', RETURN: 'Đi làm lại' } as const;

export function registerStaff(app: FastifyInstance, db: Db, auth: AuthService) {
  const any = { preHandler: async (req: FastifyRequest) => { const { me } = sessionOf(req); if (!can(me, 'staff.report') && !can(me, 'staff.approve')) await (need('staff.report') as (r: FastifyRequest) => Promise<void>)(req); } };
  const approver = (me: Me) => can(me, 'staff.approve');
  const mine = (me: Me, unitId: number | null) => approver(me) || (!!unitId && canIn(me, 'staff.report', unitId));
  const usable = and(eq(units.active, true), isNull(units.deletedAt));

  /** Người bị ghi phải khác mình và không có quyền quản trị cao hơn mình. */
  async function target(tx: Tx, me: Me, id: number) {
    const [x] = await tx.select().from(p).where(and(eq(p.id, id), isNull(p.deletedAt))).for('update');
    if (!x) throw new AppError(404, 'Không tìm thấy người này');
    if (id === me.id) throw new AppError(403, 'Bạn không thể tự ghi biến động của chính mình. Hãy nhờ người khác trong khoa hoặc phòng Điều hành.');
    if (outranks(await auth.holder(id, tx), me)) throw new AppError(403, 'Người này có quyền quản trị cao hơn bạn. Hãy nhờ người quản trị.');
    return x;
  }
  const stop = (m: string, field = 'day') => new AppError(409, m, { [field]: m });

  /** Xem trước: có gì cản, và cần biết gì. Không ghi gì. */
  async function inspect(tx: Pick<Db, 'select' | 'selectDistinct'>, v: StaffInput, unitId: number | null): Promise<StaffCheck> {
    const notes: string[] = []; let blocked = v.kind === 'NEW' || v.kind === 'RETURN' ? await shutMonth(tx, v.unitId, v.day) : '';
    if (!v.personId) return { blocked, notes };
    if (v.kind === 'MOVE' && v.unitId) { const x = await previewMove(tx as Db, { personId: v.personId, from: unitId, to: v.unitId, day: v.day }); blocked = x.blocked; if (x.days.length) notes.push(`${x.days.length} ngày đã chấm sẽ theo sang khoa mới`); }
    if (v.kind === 'LEAVE') blocked = await leaveBlocked(tx, v.personId, unitId, v.day);
    if (v.kind === 'MOVE' || v.kind === 'LEAVE') {
      const from = v.kind === 'LEAVE' ? addDays(v.day, 1) : v.day;
      const posts = await tx.select({ day: t.dutyPosts.day }).from(t.dutyAssignments).innerJoin(t.dutyPosts, eq(t.dutyPosts.id, t.dutyAssignments.postId)).where(and(eq(t.dutyAssignments.personId, v.personId), sql`${t.dutyPosts.day} >= ${from}`)).orderBy(asc(t.dutyPosts.day));
      if (posts.length) notes.push(`Còn ${posts.length} ca trong lịch khám từ ${dmyy(posts[0]!.day)}, cần xếp người thay`);
      const held = await tx.select({ id: t.assets.id }).from(t.assets).where(and(eq(t.assets.holderId, v.personId), eq(t.assets.status, 'USED'), isNull(t.assets.deletedAt)));
      if (held.length) notes.push(`Đang giữ ${held.length} tài sản, cần bàn giao`);
      const own = await tx.select({ id: g.id }).from(g).where(and(eq(g.personId, v.personId), eq(g.scope, 'HOME')));
      if (v.kind === 'MOVE' && own.length) notes.push('Các quyền "khoa mình" đang giữ sẽ được gỡ, khoa mới giao lại nếu cần');
    }
    return { blocked, notes };
  }

  /** Làm thật một phiếu đã đủ xác nhận. Trả về dữ liệu cần nhớ thêm để hoàn tác. */
  async function apply(tx: Tx, req: FastifyRequest, r: Request): Promise<Partial<Request>> {
    const { me } = sessionOf(req), day = r.day;
    if (r.kind === 'NEW' || r.kind === 'RETURN') { const m = await shutMonth(tx, r.toUnitId, day); if (m) throw stop(m); }
    if (r.kind === 'NEW') {
      const [x] = await tx.insert(p).values({ fullName: r.data.fullName!, professionId: r.data.professionId ?? null, unitId: r.toUnitId }).returning({ id: p.id });
      await tx.insert(pu).values({ personId: x!.id, unitId: r.toUnitId!, fromDay: day, createdBy: me.id });
      return { personId: x!.id, appliedAt: new Date() };
    }
    const who = await target(tx, me, r.personId!);
    if (r.kind === 'LEAVE') {
      if (!who.active) throw stop('Người này đã nghỉ việc');
      if (who.unitId !== r.fromUnitId) throw stop('Người này vừa được chuyển sang khoa khác');
      const blocked = await leaveBlocked(tx, who.id, who.unitId, day); if (blocked) throw stop(blocked);
      await tx.insert(lv).values({ personId: who.id, lastDay: day, createdBy: me.id }).onConflictDoUpdate({ target: [lv.personId, lv.lastDay], set: { backDay: null, createdBy: me.id } });
      if (day < today()) await stopWorking(tx, who.id);
      return { appliedAt: new Date() };
    }
    if (r.kind === 'RETURN') {
      if (who.active) throw stop('Người này đang làm việc');
      const [left] = await tx.select().from(lv).where(and(eq(lv.personId, who.id), isNull(lv.backDay))).orderBy(desc(lv.lastDay)).limit(1);
      if (left && day <= left.lastDay) throw stop(`Ngày đi làm lại phải sau ngày nghỉ (${dmyy(left.lastDay)})`);
      let gap: { lastDay: string; made?: boolean } | null = left ? { lastDay: left.lastDay } : null;
      if (left) await tx.update(lv).set({ backDay: day }).where(and(eq(lv.personId, who.id), eq(lv.lastDay, left.lastDay)));
      else {
        // Nghỉ từ trước khi phần mềm ghi ngày nghỉ: các tháng đã có dấu giữ nguyên số, sau đó đến ngày đi làm lại thì không tính.
        const [seen] = await tx.select({ day: sql<string | null>`max(${m.day})` }).from(m).where(and(eq(m.personId, who.id), sql`${m.day} < ${day}`));
        const lastDay = seen?.day ? addDays(`${addMonths(monthOf(seen.day), 1)}-01`, -1) : '1900-01-01';
        if (lastDay < addDays(day, -1)) { await tx.insert(lv).values({ personId: who.id, lastDay, backDay: day, createdBy: me.id }).onConflictDoUpdate({ target: [lv.personId, lv.lastDay], set: { backDay: day } }); gap = { lastDay, made: true }; }
      }
      if (r.toUnitId !== who.unitId) { await moveUnit(tx, who.id, me.id, who.unitId, r.toUnitId!, day); await carryMarks(tx, req, who.fullName, { personId: who.id, from: who.unitId, to: r.toUnitId!, day }); }
      await tx.update(p).set({ active: true, unitId: r.toUnitId, updatedAt: new Date() }).where(eq(p.id, who.id));
      return { appliedAt: new Date(), data: { ...r.data, grants: gap ? [gap] : [] } };
    }
    if (!who.active) throw stop('Người này đã nghỉ việc');
    if (who.unitId !== r.fromUnitId) throw stop('Người này vừa được chuyển sang khoa khác');
    await moveUnit(tx, who.id, me.id, who.unitId, r.toUnitId!, day);
    await carryMarks(tx, req, who.fullName, { personId: who.id, from: who.unitId, to: r.toUnitId!, day });
    if (day > today()) return {};
    return { appliedAt: new Date(), data: { ...r.data, grants: await settleMove(tx, who.id, r.toUnitId!) } };
  }

  async function undo(tx: Tx, req: FastifyRequest, r: Request) {
    const { me } = sessionOf(req);
    if (r.kind === 'NEW') throw new AppError(400, 'Thêm nhầm người thì nhờ quản trị xoá hồ sơ ở mục Nhân sự');
    const who = await target(tx, me, r.personId!);
    if (r.kind === 'LEAVE') {
      const shut = await shutMonth(tx, who.unitId, addDays(r.day, 1)); if (shut) throw stop(shut);
      await tx.delete(lv).where(and(eq(lv.personId, who.id), eq(lv.lastDay, r.day)));
      await tx.update(p).set({ active: true, updatedAt: new Date() }).where(eq(p.id, who.id)); return;
    }
    if (r.kind === 'RETURN') {
      const was = r.data.grants?.[0] as { lastDay: string; made?: boolean } | undefined;
      const blocked = await leaveBlocked(tx, who.id, who.unitId, addDays(r.day, -1)); if (blocked) throw stop(blocked);
      if (was?.made) await tx.delete(lv).where(and(eq(lv.personId, who.id), eq(lv.lastDay, was.lastDay)));
      else if (was) await tx.update(lv).set({ backDay: null }).where(and(eq(lv.personId, who.id), eq(lv.lastDay, was.lastDay)));
      await stopWorking(tx, who.id); if (r.fromUnitId === r.toUnitId) return;
    }
    const [last] = await tx.select().from(pu).where(eq(pu.personId, who.id)).orderBy(desc(pu.fromDay)).limit(1);
    if (!last || last.fromDay !== r.day || last.unitId !== r.toUnitId) throw stop('Sau lần này người đó còn chuyển khoa nữa nên không hoàn tác được');
    await tx.delete(pu).where(and(eq(pu.personId, who.id), eq(pu.fromDay, r.day)));
    await carryMarks(tx, req, who.fullName, { personId: who.id, from: r.toUnitId!, to: r.fromUnitId!, day: r.day });
    if (r.appliedAt) {
      await tx.update(p).set({ unitId: r.fromUnitId, updatedAt: new Date() }).where(eq(p.id, who.id));
      const back = (r.kind === 'MOVE' ? r.data.grants ?? [] : []) as (typeof g.$inferSelect)[];
      if (back.length) await tx.insert(g).values(back.map(({ id: _, createdAt, expiresAt, ...x }) => ({ ...x, createdAt: new Date(createdAt), expiresAt: expiresAt ? new Date(expiresAt) : null }))).onConflictDoNothing();
    }
  }

  async function items(me: Me, where: SQL | undefined, limit: number): Promise<StaffItem[]> {
    const rows = await db.select({ r: rq, name: p.fullName }).from(rq).leftJoin(p, eq(p.id, rq.personId)).where(where).orderBy(desc(rq.createdAt), desc(rq.id)).limit(limit);
    const names = await unitNames(db, rows.flatMap(({ r }) => [r.fromUnitId, r.toUnitId, r.waitUnitId]).filter((x): x is number => !!x));
    const ids = [...new Set(rows.flatMap(({ r }) => [r.createdBy, r.decidedBy]).filter((x): x is number => !!x))];
    const who = new Map(ids.length ? (await db.select({ id: p.id, n: p.fullName }).from(p).where(inArray(p.id, ids))).map((x) => [x.id, x.n]) : []);
    return rows.map(({ r, name }) => ({
      id: r.id, kind: r.kind, personId: r.personId, name: name ?? r.data.fullName ?? '', fromUnit: names.get(r.fromUnitId ?? 0) ?? '', toUnit: names.get(r.toUnitId ?? 0) ?? '', day: r.day, note: r.note, answer: r.answer, state: r.state,
      by: who.get(r.createdBy ?? 0) ?? '', at: r.createdAt.toISOString(), decidedBy: who.get(r.decidedBy ?? 0) ?? '', waitUnit: names.get(r.waitUnitId ?? 0) ?? '',
      canConfirm: r.state === 'WAIT' && mine(me, r.waitUnitId) && r.personId !== me.id, canCancel: r.state === 'WAIT' && (r.createdBy === me.id || approver(me)), canUndo: r.state === 'DONE' && r.kind !== 'NEW' && approver(me),
    }));
  }

  app.get('/api/staff', any, async (req): Promise<StaffBoard> => {
    const { me } = sessionOf(req), all = (await db.select({ id: units.id, name: units.name }).from(units).where(usable).orderBy(asc(units.sortOrder), asc(units.name)));
    const list = all.filter((u) => mine(me, u.id)), asked = Number((req.query as { unitId?: string }).unitId) || 0;
    const unitId = list.find((u) => u.id === asked)?.id ?? list.find((u) => u.id === me.unitId)?.id ?? list[0]?.id ?? null;
    const scope = approver(me) ? undefined : or(inArray(rq.fromUnitId, [...list.map((u) => u.id), 0]), inArray(rq.toUnitId, [...list.map((u) => u.id), 0]), eq(rq.createdBy, me.id));
    const [members, soon, everyone, professions, waiting, recent] = await Promise.all([
      unitId ? db.select({ id: p.id, name: p.fullName, staffCode: p.staffCode, profession: c.name }).from(p).leftJoin(c, eq(c.id, p.professionId)).where(and(eq(p.unitId, unitId), eq(p.active, true), isNull(p.deletedAt))).orderBy(asc(c.sortOrder), asc(p.fullName)) : [],
      db.select().from(rq).where(or(eq(rq.state, 'WAIT'), and(eq(rq.state, 'DONE'), or(and(eq(rq.kind, 'MOVE'), isNull(rq.appliedAt)), and(eq(rq.kind, 'LEAVE'), sql`${rq.day} >= ${today()}`))))),
      db.select({ id: p.id, name: p.fullName, unitId: p.unitId, unit: units.name, active: p.active }).from(p).leftJoin(units, eq(units.id, p.unitId)).where(isNull(p.deletedAt)).orderBy(asc(p.fullName)),
      db.select({ id: c.id, name: c.name }).from(c).where(and(eq(c.kind, 'PROFESSION'), eq(c.active, true))).orderBy(asc(c.sortOrder), asc(c.name)),
      items(me, and(eq(rq.state, 'WAIT'), scope), 200), items(me, and(sql`${rq.state} <> 'WAIT'`, scope), 30)]);
    const names = await unitNames(db, soon.map((r) => r.toUnitId).filter((x): x is number => !!x));
    const hint = (id: number) => soon.filter((r) => r.personId === id).map((r) => r.state === 'WAIT' ? `${KIND[r.kind]} đang chờ xác nhận` : r.kind === 'LEAVE' ? `Nghỉ sau ngày ${dmyy(r.day)}` : `Chuyển ${names.get(r.toUnitId ?? 0) ?? ''} từ ${dmyy(r.day)}`).join('. ');
    return {
      units: list, allUnits: all, unitId, approver: approver(me), professions, waiting, recent,
      members: members.map((x) => ({ ...x, profession: x.profession ?? '', soon: hint(x.id), locked: x.id === me.id ? 'Bạn' : '' })),
      others: everyone.filter((x) => x.id !== me.id && (!x.active || x.unitId !== unitId)).map((x) => ({ id: x.id, name: x.name, unit: x.unit ?? '', left: !x.active })),
    };
  });

  /** Dựng phiếu từ lời khai, kiểm tra quyền và dữ liệu. */
  async function draft(tx: Tx, me: Me, v: StaffInput) {
    const toOk = async () => { if (!(await tx.select({ id: units.id }).from(units).where(and(eq(units.id, v.unitId!), usable)).limit(1)).length) throw stop('Khoa này không còn dùng', 'unitId'); };
    if (v.kind !== 'LEAVE') await toOk();
    if (v.kind === 'NEW') {
      if (!mine(me, v.unitId)) throw new AppError(403, 'Bạn chỉ thêm được người cho khoa mình');
      return { who: null, fromUnitId: null, toUnitId: v.unitId, waitUnitId: null, direct: approver(me) };
    }
    const who = await target(tx, me, v.personId!);
    if ((await tx.select({ id: rq.id }).from(rq).where(and(eq(rq.personId, who.id), or(eq(rq.state, 'WAIT'), and(eq(rq.state, 'DONE'), eq(rq.kind, 'MOVE'), isNull(rq.appliedAt))))).limit(1)).length) throw stop('Người này đang có một phiếu chưa xong. Hãy xử lý phiếu đó trước.', 'personId');
    if (v.kind === 'RETURN') {
      if (who.active) throw stop('Người này đang làm việc', 'personId');
      if (!mine(me, v.unitId)) throw new AppError(403, 'Bạn chỉ nhận người về khoa mình');
      return { who, fromUnitId: who.unitId, toUnitId: v.unitId, waitUnitId: null, direct: approver(me) };
    }
    if (!who.active) throw stop('Người này đã nghỉ việc', 'personId');
    if (v.kind === 'LEAVE') {
      if (!mine(me, who.unitId)) throw new AppError(403, 'Người này không thuộc khoa của bạn');
      if ((await tx.select().from(lv).where(and(eq(lv.personId, who.id), isNull(lv.backDay))).limit(1)).length) throw stop('Người này đã có ngày nghỉ việc', 'personId');
      return { who, fromUnitId: who.unitId, toUnitId: null, waitUnitId: null, direct: true };
    }
    if (who.unitId === v.unitId) throw stop('Người này đang ở khoa đó', 'unitId');
    const out = mine(me, who.unitId), into = mine(me, v.unitId);
    if (!out && !into) throw new AppError(403, 'Bạn chỉ ghi được người chuyển đi hoặc chuyển đến khoa mình');
    return { who, fromUnitId: who.unitId, toUnitId: v.unitId, waitUnitId: out ? v.unitId : who.unitId, direct: out && into };
  }

  app.post('/api/staff/check', any, async (req): Promise<StaffCheck> => {
    const { me } = sessionOf(req), v = parse(StaffInput, req.body);
    return db.transaction(async (tx) => {
      if (v.kind === 'NEW') {
        const same = await tx.select({ name: p.fullName, unit: units.name, active: p.active }).from(p).leftJoin(units, eq(units.id, p.unitId)).where(and(isNull(p.deletedAt), sql`fold_vi(${p.fullName}) = ${plain(v.fullName)}`)).limit(3);
        return { blocked: await shutMonth(tx, v.unitId, v.day), notes: same.map((x) => `Đã có ${x.name}${x.unit ? ` ở ${x.unit}` : ''}${x.active ? '' : ', đã nghỉ việc'}. Nếu là một người thì dùng Chuyển khoa hoặc Đi làm lại`) };
      }
      const d = await draft(tx, me, v); return inspect(tx, v, d.fromUnitId);
    });
  });

  app.post('/api/staff', any, async (req, reply) => {
    const { me } = sessionOf(req), v = parse(StaffInput, req.body);
    const out = await db.transaction(async (tx) => {
      const d = await draft(tx, me, v);
      const seen = await inspect(tx, v, d.fromUnitId); if (seen.blocked) throw stop(seen.blocked);
      const [r] = await tx.insert(rq).values({ kind: v.kind, personId: d.who?.id ?? null, fromUnitId: d.fromUnitId, toUnitId: d.toUnitId, waitUnitId: d.direct ? null : d.waitUnitId, day: v.day, note: v.note,
        data: v.kind === 'NEW' ? { fullName: v.fullName.trim(), professionId: v.professionId } : {}, state: d.direct ? 'DONE' : 'WAIT', createdBy: me.id, decidedBy: d.direct ? me.id : null, decidedAt: d.direct ? new Date() : null }).returning();
      const extra = d.direct ? await apply(tx, req, r!) : {}; if (Object.keys(extra).length) await tx.update(rq).set(extra).where(eq(rq.id, r!.id));
      const name = d.who?.fullName ?? v.fullName.trim(), names = await unitNames(tx, [d.fromUnitId, d.toUnitId].filter((x): x is number => !!x));
      const title = `${KIND[v.kind]}: ${name}, ${[names.get(d.fromUnitId ?? 0), names.get(d.toUnitId ?? 0)].filter(Boolean).join(' sang ')}, ${v.kind === 'LEAVE' ? 'ngày làm việc cuối' : 'từ'} ${dmyy(v.day)}`;
      await record(tx, req, { area: 'people', action: 'CREATE', entity: 'staff_request', entityId: r!.id, summary: d.direct ? title : `${title} (chờ xác nhận)`, unitId: d.fromUnitId ?? d.toUnitId });
      const ids = [...await holdersOf(tx, 'staff.approve'), ...(!d.direct && d.waitUnitId ? await holdersOf(tx, 'staff.report', d.waitUnitId) : [])];
      await notify(tx, ids, { area: 'people', title: d.direct ? title : `Chờ xác nhận. ${title}`, body: seen.notes.join('. '), link: '/cham-cong/nhan-vien' }, me.id);
      return { id: r!.id, message: d.direct ? `Đã ghi ${KIND[v.kind].toLowerCase()} của ${name}` : `Đã gửi, chờ ${d.waitUnitId ? `${(await unitNames(tx, [d.waitUnitId])).get(d.waitUnitId)} hoặc phòng Điều hành` : 'phòng Điều hành'} xác nhận` };
    });
    return reply.status(201).send(out);
  });

  app.post('/api/staff/:id/decision', any, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), v = parse(StaffDecision, req.body);
    return db.transaction(async (tx) => {
      const [r] = await tx.select().from(rq).where(eq(rq.id, id)).for('update'); if (!r) throw new AppError(404, 'Không tìm thấy phiếu này');
      const done = (set: Partial<Request>) => tx.update(rq).set({ decidedBy: me.id, decidedAt: new Date(), answer: v.answer, ...set }).where(eq(rq.id, id));
      if (v.action === 'undo') {
        if (!approver(me) || r.state !== 'DONE') throw new AppError(403, 'Không hoàn tác được phiếu này');
        await undo(tx, req, r); await done({ state: 'UNDONE' });
      } else {
        if (r.state !== 'WAIT') throw new AppError(409, 'Phiếu này đã được xử lý');
        if (v.action === 'cancel') { if (r.createdBy !== me.id && !approver(me)) throw new AppError(403, 'Chỉ người ghi mới rút được'); await done({ state: 'CANCELLED' }); }
        else {
          if (!mine(me, r.waitUnitId)) throw new AppError(403, 'Phiếu này không phải khoa bạn xác nhận');
          if (v.action === 'reject') { if (!v.answer) throw new AppError(400, 'Ghi lý do không đồng ý', { answer: 'Ghi lý do không đồng ý' }); await done({ state: 'REJECTED' }); }
          else await done({ state: 'DONE', ...await apply(tx, req, r) });
        }
      }
      const said = { confirm: 'Đã xác nhận', reject: 'Không đồng ý', cancel: 'Đã rút', undo: 'Đã hoàn tác' }[v.action];
      const name = r.personId ? (await tx.select({ n: p.fullName }).from(p).where(eq(p.id, r.personId)))[0]?.n ?? '' : r.data.fullName ?? '';
      await record(tx, req, { area: 'people', action: 'UPDATE', entity: 'staff_request', entityId: id, summary: `${said}: ${KIND[r.kind].toLowerCase()} của ${name}`, unitId: r.fromUnitId ?? r.toUnitId });
      await notify(tx, [r.createdBy], { area: 'people', title: `${said}: ${KIND[r.kind].toLowerCase()} của ${name}`, body: v.answer, link: '/cham-cong/nhan-vien' }, me.id);
      return { id, message: said };
    });
  });
}
