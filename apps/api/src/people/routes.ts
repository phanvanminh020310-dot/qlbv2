import type { FastifyInstance } from 'fastify';
import { and, asc, count, desc, eq, exists, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { MoveQuery, NewPersonInput, PeopleQuery, PersonInput, ValuesQuery, type AccountState, type GridValues, type Me, type MovePreview, type PeoplePage, type PersonDetail, type PersonName } from '@qlbs/contracts';
import { PEOPLE_COLUMNS, PERMISSIONS, monthOf, outranks, type Permission } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import { hashPassword, temporaryPassword, usernameIs, type AuthService } from '../auth/service.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, pgCode, type Tx } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { at, gridCols, gridOrder, gridValues, gridWhere, nameIn } from '../lib/grid.ts';
import { can, canIn, within } from '../lib/reach.ts';
import { dmy, has, plain, today } from '../lib/text.ts';
import { carryMarks, previewMove } from '../time/move.ts';
import { leaveBlocked, stopWorking } from './periods.ts';
import { keepOneSuper, lockPerson, moveUnit, unitNames, uniq } from './service.ts';

const { people: p, accounts: a, units, catalogItems: c, personPositions: pp, grants: g, roles, faces, sessions } = t;
const TAKEN = 'Tên đăng nhập này đã có người dùng';
export const usernameTaken = (e: unknown): never => { if (pgCode(e) === '23505') throw new AppError(409, TAKEN, { username: TAKEN }); throw e; };
export const stateOf = (x: { active: boolean; lockedUntil: Date | null } | null): AccountState => !x ? 'NONE' : !x.active ? 'LOCKED' : x.lockedUntil && x.lockedUntil > new Date() ? 'PAUSED' : 'OPEN';

const has1 = at('people'), acc = (what: string) => sql.raw(`(select ${what} from accounts x where x.person_id = people.id)`);
const COLS = gridCols(PEOPLE_COLUMNS, { staffCode: has1('staff_code'), fullName: has1('full_name'), profession: nameIn('catalog_items', 'people.profession_id'), positions: sql`array(select x.name from person_positions y join catalog_items x on x.id = y.position_id where y.person_id = people.id order by x.sort_order, x.name)`, unitName: nameIn('units', 'people.unit_id'), employeeType: nameIn('catalog_items', 'people.employee_type_id'), phone: has1('phone'), email: has1('email'), note: has1('note'), username: acc('x.username'),
  account: sql`coalesce(${acc("case when not x.active then 'LOCKED' when x.locked_until > now() then 'PAUSED' else 'OPEN' end")}, 'NONE')`, roles: sql`array(select x.name from grants y join roles x on x.id = y.role_id where y.person_id = people.id and (y.expires_at is null or y.expires_at > now()) order by x.sort_order)`, lastSignInAt: acc('x.last_sign_in_at'), hasFace: sql`exists (select 1 from faces f where f.person_id = people.id)` });

export function registerPeople(app: FastifyInstance, db: Db, auth: AuthService) {
  /** Kiểm tra mục chọn từ danh mục; mục đang dùng từ trước thì được giữ dù danh mục đã ngừng. */
  async function check(tx: Tx, me: Me, v: PersonInput, old: { unitId: number | null; professionId: number | null; employeeTypeId: number | null; positionIds: number[] }) {
    const bad = (field: string, m: string) => new AppError(400, m, { [field]: m });
    if (v.unitId !== old.unitId || v.unitId === null) {
      if (!canIn(me, 'people.edit', v.unitId)) { const m = v.unitId ? 'Đơn vị này ngoài phạm vi của bạn' : 'Chọn đơn vị'; throw new AppError(v.unitId ? 403 : 400, m, { unitId: m }); }
      if (v.unitId && !(await tx.select({ id: units.id }).from(units).where(and(eq(units.id, v.unitId), eq(units.active, true), isNull(units.deletedAt))).limit(1)).length) throw bad('unitId', 'Đơn vị không còn dùng');
    }
    const picks: [string, t.CatalogKind, (number | null)[], (number | null)[], string][] = [
      ['professionId', 'PROFESSION', [v.professionId], [old.professionId], 'Chức danh không còn dùng'], ['employeeTypeId', 'EMPLOYEE_TYPE', [v.employeeTypeId], [old.employeeTypeId], 'Loại nhân viên không còn dùng'], ['positionIds', 'POSITION', v.positionIds, old.positionIds, 'Chức vụ không còn dùng']];
    for (const [field, kind, now, before, m] of picks) {
      const fresh = uniq(now.filter((x): x is number => x !== null && !before.includes(x)));
      if (fresh.length && (await tx.select({ id: c.id }).from(c).where(and(inArray(c.id, fresh), eq(c.kind, kind), eq(c.active, true)))).length !== fresh.length) throw bad(field, m);
    }
  }
  const row = (v: PersonInput) => ({ staffCode: v.staffCode, fullName: v.fullName, professionId: v.professionId, employeeTypeId: v.employeeTypeId, unitId: v.unitId, phone: v.phone, email: v.email, note: v.note, active: v.active });
  /** Bản ghi nhật ký dùng tên thay cho mã số để người đọc hiểu được. */
  async function readable(tx: Tx, v: Omit<ReturnType<typeof row>, never> & { positionIds: number[] }) {
    const ids = [v.professionId, v.employeeTypeId, ...v.positionIds].filter((x): x is number => x !== null);
    const names = new Map(ids.length ? (await tx.select({ id: c.id, n: c.name }).from(c).where(inArray(c.id, ids))).map((x) => [x.id, x.n]) : []), un = v.unitId ? (await unitNames(tx, [v.unitId])).get(v.unitId) : '';
    return { staffCode: v.staffCode, fullName: v.fullName, profession: names.get(v.professionId ?? 0) ?? '', employeeType: names.get(v.employeeTypeId ?? 0) ?? '', unit: un ?? '', positions: uniq(v.positionIds).map((x) => names.get(x) ?? '').join(', '), phone: v.phone, email: v.email, note: v.note, working: v.active };
  }
  const setPositions = async (tx: Tx, id: number, ids: number[]) => { await tx.delete(pp).where(eq(pp.personId, id)); if (ids.length) await tx.insert(pp).values(uniq(ids).map((positionId) => ({ personId: id, positionId }))); };

  function peopleWhere(me: Me, q: PeopleQuery, col = ''): SQL | undefined {
    if (q.show === 'deleted' && !can(me, 'people.edit')) throw new AppError(403, `Bạn chưa được giao quyền "${PERMISSIONS['people.edit'].label}"`);
    const show: Record<typeof q.show, SQL | undefined> = {
      working: eq(p.active, true), 'no-account': and(eq(p.active, true), isNull(a.personId)), locked: or(eq(a.active, false), gt(a.lockedUntil, new Date())), left: eq(p.active, false), deleted: undefined };
    return and(q.show === 'deleted' ? isNotNull(p.deletedAt) : isNull(p.deletedAt), within(me.access['people.view'], p.unitId, { col: p.id, id: me.id }), show[q.show], q.unitId ? eq(p.unitId, q.unitId) : undefined,
      q.roleId ? exists(db.select({ x: sql`1` }).from(g).where(and(eq(g.personId, p.id), eq(g.roleId, q.roleId)))) : undefined,
      q.q ? or(has(p.search, q.q), sql`position(${plain(q.q)} in lower(${a.username})) > 0`, sql`fold_vi(${c.name}) like ${`%${plain(q.q).replace(/[\\%_]/g, '\\$&')}%`}`) : undefined, gridWhere(COLS, q.filter, col));
  }
  app.get('/api/people/values', { preHandler: need('people.view') }, async (req): Promise<GridValues> => { const v = parse(ValuesQuery, req.query), q = parse(PeopleQuery, req.query); return gridValues(COLS, v.col, v.find, (sel) => db.select(sel).from(p).leftJoin(a, eq(a.personId, p.id)).leftJoin(c, eq(c.id, p.professionId)), peopleWhere(sessionOf(req).me, q, v.col)); });
  app.get('/api/people', { preHandler: need('people.view') }, async (req): Promise<PeoplePage> => {
    const q = parse(PeopleQuery, req.query), where = peopleWhere(sessionOf(req).me, q);
    const [[total], rows] = await Promise.all([
      db.select({ n: count() }).from(p).leftJoin(a, eq(a.personId, p.id)).leftJoin(c, eq(c.id, p.professionId)).where(where),
      db.select({ id: p.id, staffCode: p.staffCode, fullName: p.fullName, phone: p.phone, email: p.email, note: p.note, employeeType: sql<string | null>`${nameIn('catalog_items', 'people.employee_type_id')}`, unitId: p.unitId, active: p.active, unitName: units.name, profession: c.name, username: a.username, accActive: a.active, lockedUntil: a.lockedUntil, last: a.lastSignInAt, hasFace: sql<boolean>`exists(select 1 from faces f where f.person_id = ${p.id})` })
        .from(p).leftJoin(a, eq(a.personId, p.id)).leftJoin(units, eq(units.id, p.unitId)).leftJoin(c, eq(c.id, p.professionId)).where(where)
        .orderBy(...gridOrder(COLS, q.order, [asc(units.sortOrder), asc(units.name), asc(p.fullName), asc(p.id)])).limit(q.pageSize).offset((q.page - 1) * q.pageSize)]);
    const ids = rows.map((r) => r.id);
    const [own, pos] = ids.length ? await Promise.all([
      db.select({ id: g.personId, n: roles.name }).from(g).innerJoin(roles, eq(roles.id, g.roleId)).where(and(inArray(g.personId, ids), or(isNull(g.expiresAt), gt(g.expiresAt, new Date())))).orderBy(asc(roles.sortOrder)),
      db.select({ id: pp.personId, n: c.name }).from(pp).innerJoin(c, eq(c.id, pp.positionId)).where(inArray(pp.personId, ids)).orderBy(asc(c.sortOrder), asc(c.name))]) : [[], []];
    return { total: total?.n ?? 0, page: q.page, pageSize: q.pageSize, items: rows.map((r) => ({
      id: r.id, staffCode: r.staffCode, fullName: r.fullName, phone: r.phone, unitId: r.unitId, unitName: r.unitName ?? '', profession: r.profession ?? '', username: r.username ?? '', account: stateOf(r.username ? { active: !!r.accActive, lockedUntil: r.lockedUntil } : null),
      hasFace: r.hasFace, active: r.active, employeeType: r.employeeType ?? '', email: r.email, note: r.note, lastSignInAt: r.last?.toISOString() ?? null, roles: own.filter((o) => o.id === r.id).map((o) => o.n), positions: pos.filter((o) => o.id === r.id).map((o) => o.n) })) };
  });

  /** Tên, chức danh, đơn vị của người đang làm việc, để chọn trong biểu mẫu. */
  app.get('/api/people/names', async (): Promise<PersonName[]> => (await db.select({ id: t.people.id, name: t.people.fullName, unitId: t.people.unitId, unit: t.units.name, profession: t.catalogItems.name }).from(t.people).leftJoin(t.units, eq(t.units.id, t.people.unitId)).leftJoin(t.catalogItems, eq(t.catalogItems.id, t.people.professionId)).where(and(eq(t.people.active, true), isNull(t.people.deletedAt))).orderBy(asc(t.people.fullName))).map((r) => ({ ...r, unit: r.unit ?? '', profession: r.profession ?? '' })));
  app.get('/api/people/:id', { preHandler: need('people.view') }, async (req): Promise<PersonDetail> => {
    const { me } = sessionOf(req), id = idOf(req);
    const [r] = await db.select({ p, a, unitName: units.name, face: { enrolledAt: faces.enrolledAt, updatedAt: faces.updatedAt } }).from(p).leftJoin(a, eq(a.personId, p.id)).leftJoin(units, eq(units.id, p.unitId)).leftJoin(faces, eq(faces.personId, p.id)).where(and(eq(p.id, id), within(me.access['people.view'], p.unitId, { col: p.id, id: me.id }))).limit(1);
    if (!r || (r.p.deletedAt && !can(me, 'people.edit'))) throw new AppError(404, 'Không tìm thấy người này trong phạm vi của bạn');
    const by = db.$with('by').as(db.select({ bid: sql<number>`${p.id}`.as('bid'), bname: sql<string>`${p.fullName}`.as('bname') }).from(p));
    const [pos, gr, [ses], history, holder] = await Promise.all([
      db.select({ id: pp.positionId }).from(pp).where(eq(pp.personId, id)),
      db.with(by).select({ g, role: roles.name, by: by.bname }).from(g).leftJoin(roles, eq(roles.id, g.roleId)).leftJoin(by, eq(by.bid, g.grantedBy)).where(eq(g.personId, id)).orderBy(asc(roles.sortOrder), asc(g.id)),
      db.select({ n: count() }).from(sessions).where(and(eq(sessions.personId, id), gt(sessions.expiresAt, new Date()))),
      db.select({ name: units.name, from: t.personUnits.fromDay }).from(t.personUnits).innerJoin(units, eq(units.id, t.personUnits.unitId)).where(eq(t.personUnits.personId, id)).orderBy(desc(t.personUnits.fromDay)),
      auth.holder(id)]);
    const names = await unitNames(db, gr.flatMap((x) => x.g.unitIds)), x = r.p, reachable = (k: Permission) => canIn(me, k, x.unitId) && (id === me.id || !outranks(holder, me));
    return {
      id, staffCode: x.staffCode, fullName: x.fullName, professionId: x.professionId, employeeTypeId: x.employeeTypeId, unitId: x.unitId, unitName: r.unitName ?? '', positionIds: uniq(pos.map((y) => y.id)), phone: x.phone, email: x.email, note: x.note,
      active: x.active, deleted: !!x.deletedAt, createdAt: x.createdAt.toISOString(), updatedAt: x.updatedAt.toISOString(),
      startedOn: history.length && history.at(-1)!.from > '1900-01-01' ? history.at(-1)!.from : null,
      account: r.a && { username: r.a.username, state: stateOf(r.a), lockedUntil: stateOf(r.a) === 'PAUSED' ? r.a.lockedUntil!.toISOString() : null, lastSignInAt: r.a.lastSignInAt?.toISOString() ?? null, sessions: ses?.n ?? 0, passwordChange: r.a.passwordChange },
      isSuperAdmin: holder.isSuperAdmin, access: holder.access, face: r.face?.enrolledAt ? { enrolledAt: r.face.enrolledAt.toISOString(), updatedAt: r.face.updatedAt.toISOString() } : null, units: history,
      grants: gr.map(({ g: y, role, by: who }) => ({ id: y.id, roleId: y.roleId, permission: y.permission, name: role ?? PERMISSIONS[y.permission as Permission]?.label ?? y.permission!, scope: y.scope, unitIds: y.unitIds, units: y.unitIds.map((u) => names.get(u) ?? `#${u}`), expiresAt: y.expiresAt?.toISOString() ?? null, expired: !!y.expiresAt && y.expiresAt <= new Date(), reason: y.reason, grantedBy: who ?? '', createdAt: y.createdAt.toISOString() })),
      canEdit: reachable('people.edit'), canAccount: reachable('people.account'), canGrant: reachable('people.grant') && (me.isSuperAdmin || id !== me.id), canFace: canIn(me, 'face.manage', x.unitId),
    };
  });

  app.get('/api/people/:id/move', { preHandler: need('people.edit') }, async (req): Promise<MovePreview> => {
    const { me } = sessionOf(req), id = idOf(req), v = parse(MoveQuery, req.query), [x] = await db.select({ unitId: p.unitId }).from(p).where(and(eq(p.id, id), isNull(p.deletedAt)));
    if (!x || !canIn(me, 'people.edit', x.unitId) || !canIn(me, 'people.edit', v.unitId)) throw new AppError(404, 'Không tìm thấy người này trong phạm vi của bạn');
    return previewMove(db, { personId: id, from: x.unitId, to: v.unitId, day: v.from ?? today() });
  });

  app.post('/api/people', { preHandler: need('people.edit') }, async (req, reply) => {
    const { me } = sessionOf(req), v = parse(NewPersonInput, req.body), password = v.username ? temporaryPassword() : undefined, passwordHash = password && await hashPassword(password);
    const id = await db.transaction(async (tx) => {
      if (v.unitFrom && !v.unitId) throw new AppError(400, 'Chọn đơn vị để ghi ngày bắt đầu làm việc', { unitId: 'Chọn đơn vị để ghi ngày bắt đầu làm việc' });
      await check(tx, me, v, { unitId: null, professionId: null, employeeTypeId: null, positionIds: [] });
      if (v.username && !canIn(me, 'people.account', v.unitId)) throw new AppError(403, 'Bạn chưa được giao quyền mở tài khoản', { username: 'Bạn chưa được giao quyền mở tài khoản' });
      if (v.username && (await tx.select({ id: a.personId }).from(a).where(usernameIs(v.username)).limit(1)).length) throw new AppError(409, TAKEN, { username: TAKEN });
      const [n] = await tx.insert(p).values(row(v)).returning({ id: p.id });
      await setPositions(tx, n!.id, v.positionIds);
      if (v.unitId) await tx.insert(t.personUnits).values({ personId: n!.id, unitId: v.unitId, fromDay: v.unitFrom ?? today(), createdBy: me.id });
      if (passwordHash) await tx.insert(a).values({ personId: n!.id, username: v.username!, passwordHash, passwordChange: 'REQUIRED' });
      await record(tx, req, { area: 'people', action: 'CREATE', entity: 'person', entityId: n!.id, summary: `Thêm ${v.fullName}${v.username ? `, mở tài khoản ${v.username}` : ''}`, after: await readable(tx, { ...row(v), positionIds: v.positionIds }), unitId: v.unitId });
      return n!.id;
    }).catch(usernameTaken);
    return reply.status(201).send({ id, message: `Đã thêm ${v.fullName}`, temporaryPassword: password });
  });

  app.put('/api/people/:id', { preHandler: need('people.edit') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req), v = parse(PersonInput, req.body); let carried = '';
    await db.transaction(async (tx) => {
      const { p: old, holder } = await lockPerson(tx, auth, me, id, 'people.edit');
      assertFresh(old, v.updatedAt);
      const positionIds = uniq((await tx.select({ id: pp.positionId }).from(pp).where(eq(pp.personId, id))).map((x) => x.id));
      if (v.unitId !== old.unitId || v.professionId !== old.professionId || positionIds.join() !== uniq(v.positionIds).join() || v.employeeTypeId !== old.employeeTypeId) await check(tx, me, v, { ...old, positionIds });
      // Vai trò "khoa mình" đi theo khoa, nên tự chuyển khoa cũng là tự mở rộng quyền.
      if (id === me.id && !me.isSuperAdmin && v.unitId !== old.unitId) throw new AppError(403, 'Bạn không thể tự đổi đơn vị của mình. Hãy nhờ người quản trị khác.');
      if (id === me.id && !v.active) throw new AppError(400, 'Bạn không thể tự đánh dấu mình đã nghỉ việc');
      // Sửa lại ngày bắt đầu làm việc: mốc đơn vị đầu tiên là mốc vào làm, trước mốc đó không tính công và không chấm được.
      // Chỉ sửa mốc đầu, không đụng các mốc chuyển khoa sau; đã có dấu chấm trước ngày mới hoặc bảng tháng đã nộp/khoá thì chặn.
      const history = await tx.select().from(t.personUnits).where(eq(t.personUnits.personId, id)).orderBy(asc(t.personUnits.fromDay)), first = history[0];
      const oldStarted = first && first.fromDay > '1900-01-01' ? first.fromDay : null;
      let startFix: string | null = null;
      if (v.unitId === old.unitId && v.unitFrom && v.unitFrom !== oldStarted) {
        const stop = (m: string) => new AppError(400, m, { unitFrom: m });
        if (!old.unitId) throw new AppError(400, 'Chọn đơn vị để ghi ngày bắt đầu làm việc', { unitId: 'Chọn đơn vị để ghi ngày bắt đầu làm việc' });
        // Người cũ mốc nền 1900 (chưa ghi ngày bắt đầu thật) cũng nhập được ở đây; các chặn dưới giữ dữ liệu đã chấm không bị đổi ngược.
        if (history[1] && v.unitFrom >= history[1].fromDay) throw stop(`Ngày bắt đầu phải trước lần chuyển đơn vị đầu tiên (${dmy(history[1].fromDay)})`);
        const [marked] = await tx.select({ day: t.timeMarks.day }).from(t.timeMarks).where(and(eq(t.timeMarks.personId, id), lt(t.timeMarks.day, v.unitFrom))).limit(1);
        const [noted] = marked ? [] : await tx.select({ day: t.timeNotes.day }).from(t.timeNotes).where(and(eq(t.timeNotes.personId, id), lt(t.timeNotes.day, v.unitFrom))).limit(1);
        if (marked || noted) throw stop(`Đã có dấu chấm công hoặc ghi chú ngày ${dmy((marked ?? noted)!.day)}, trước ngày bắt đầu mới. Hãy bỏ dấu đó trước, hoặc chọn ngày bắt đầu sớm hơn.`);
        const lo = monthOf(oldStarted && oldStarted < v.unitFrom ? oldStarted : v.unitFrom), hi = monthOf(oldStarted && oldStarted > v.unitFrom ? oldStarted : v.unitFrom);
        const shut = await tx.select({ month: t.timeMonths.month, state: t.timeMonths.state }).from(t.timeMonths).where(and(eq(t.timeMonths.unitId, first?.unitId ?? old.unitId), gte(t.timeMonths.month, lo), lte(t.timeMonths.month, hi), ne(t.timeMonths.state, 'OPEN'))).limit(1);
        if (shut.length) throw stop(`Bảng chấm công tháng ${shut[0]!.month.slice(5)}/${shut[0]!.month.slice(0, 4)} đã ${shut[0]!.state === 'LOCKED' ? 'khoá' : 'nộp'}. Hãy mở khoá hoặc trả lại bảng trước khi sửa ngày bắt đầu.`);
        startFix = v.unitFrom;
      }
      // Nghỉ việc có ngày: bảng công chỉ tính đến ngày đó. Ngày chưa tới thì vẫn đang làm việc cho đến hết ngày.
      const leaving = old.active && !v.active && v.leftOn ? v.leftOn : null;
      if (leaving) { const m = await leaveBlocked(tx, id, old.unitId, leaving); if (m) throw new AppError(409, m, { leftOn: m }); }
      const d = diff({ ...await readable(tx, { ...old, positionIds }), startedOn: oldStarted ? dmy(oldStarted) : '' }, { ...await readable(tx, { ...row(v), positionIds: v.positionIds }), startedOn: startFix ? dmy(startFix) : oldStarted ? dmy(oldStarted) : '' }); if (!d.changed) return;
      if (holder.isSuperAdmin && old.active && !v.active) await keepOneSuper(tx, id);
      if (v.unitId && v.unitId !== old.unitId) { const day = v.unitFrom ?? today(); await moveUnit(tx, id, me.id, old.unitId, v.unitId, day); carried = await carryMarks(tx, req, v.fullName, { personId: id, from: old.unitId, to: v.unitId, day }); }
      if (startFix) { if (first) await tx.update(t.personUnits).set({ fromDay: startFix }).where(and(eq(t.personUnits.personId, id), eq(t.personUnits.fromDay, first.fromDay))); else await tx.insert(t.personUnits).values({ personId: id, unitId: old.unitId!, fromDay: startFix, createdBy: me.id }); }
      await tx.update(p).set({ ...row(v), updatedAt: new Date() }).where(eq(p.id, id));
      if (leaving) {
        await tx.insert(t.personLeaves).values({ personId: id, lastDay: leaving, createdBy: me.id }).onConflictDoUpdate({ target: [t.personLeaves.personId, t.personLeaves.lastDay], set: { backDay: null } });
        if (leaving >= today()) await tx.update(p).set({ active: true }).where(eq(p.id, id)); else await stopWorking(tx, id);
      }
      // Bật lại Đang làm việc: đóng khoảng nghỉ đang mở ở ngày hôm nay.
      if (!old.active && v.active) await tx.update(t.personLeaves).set({ backDay: today() }).where(and(eq(t.personLeaves.personId, id), isNull(t.personLeaves.backDay), lt(t.personLeaves.lastDay, today())));
      await setPositions(tx, id, v.positionIds);
      if (old.active && !v.active && !(leaving && leaving >= today())) await tx.delete(sessions).where(eq(sessions.personId, id));
      await record(tx, req, { area: 'people', action: 'UPDATE', entity: 'person', entityId: id, summary: `Sửa hồ sơ ${v.fullName}`, before: d.before, after: d.after, unitId: v.unitId });
    });
    return { id, message: `Đã lưu ${v.fullName}${carried && `.${carried}`}` };
  });

  // Xoá là ẩn hồ sơ và gỡ tài khoản; lịch, công, chứng từ cũ vẫn giữ tên người đó.
  app.delete('/api/people/:id', { preHandler: need('people.edit') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req);
    if (id === me.id) throw new AppError(400, 'Bạn không thể tự xoá hồ sơ của mình');
    const name = await db.transaction(async (tx) => {
      const { p: old, holder } = await lockPerson(tx, auth, me, id, 'people.edit');
      if (holder.isSuperAdmin) await keepOneSuper(tx, id);
      const [acc] = await tx.delete(a).where(eq(a.personId, id)).returning({ u: a.username });
      await tx.delete(g).where(eq(g.personId, id));
      await tx.update(p).set({ active: false, deletedAt: new Date(), updatedAt: new Date() }).where(eq(p.id, id));
      await record(tx, req, { area: 'people', action: 'DELETE', entity: 'person', entityId: id, summary: `Xoá hồ sơ ${old.fullName}${acc ? `, gỡ tài khoản ${acc.u}` : ''}`, before: { roles: holder.roles }, unitId: old.unitId });
      return old.fullName;
    });
    return { id, message: `Đã xoá ${name}` };
  });
  app.post('/api/people/:id/restore', { preHandler: need('people.edit') }, async (req) => {
    const { me } = sessionOf(req), id = idOf(req);
    const name = await db.transaction(async (tx) => {
      const { p: old } = await lockPerson(tx, auth, me, id, 'people.edit', { deleted: true });
      if (!old.deletedAt) throw new AppError(400, 'Hồ sơ này chưa bị xoá');
      await tx.update(p).set({ active: true, deletedAt: null, updatedAt: new Date() }).where(eq(p.id, id));
      await tx.update(t.personLeaves).set({ backDay: today() }).where(and(eq(t.personLeaves.personId, id), isNull(t.personLeaves.backDay)));
      await record(tx, req, { area: 'people', action: 'RESTORE', entity: 'person', entityId: id, summary: `Phục hồi hồ sơ ${old.fullName}`, unitId: old.unitId });
      return old.fullName;
    });
    return { id, message: `Đã phục hồi ${name}. Hãy mở tài khoản mới nếu cần.` };
  });
}
