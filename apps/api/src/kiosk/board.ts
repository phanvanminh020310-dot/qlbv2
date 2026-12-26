/** Theo dõi máy phòng khám, mở khẩn cấp, đặt mã mở máy, xem lại lượt nhận phòng. */
import type { FastifyInstance } from 'fastify';
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { KioskPinInput, KioskReleaseInput, KioskStopInput, KioskTerminalInput, ValuesQuery, VisitQuery, type GridValues, type KioskBoard, type VisitItem, type VisitPage } from '@qlbs/contracts';
import { VISIT_COLUMNS, addDays, daysBetween, today } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { byRoom, unitShort } from '../duty/store.ts';
import { assertFresh, idOf } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { at, gridCols, gridOrder, gridValues, gridWhere, nameIn } from '../lib/grid.ts';
import { can } from '../lib/reach.ts';
import { dayStart, dmy, has } from '../lib/text.ts';
import { sendFile } from '../print/pdf.ts';
import { headOf, tableXlsx } from '../print/table.ts';
import type { Settings } from '../settings/service.ts';
import type { FaceEngine } from './engine.ts';
import { PIN_KEY } from './gate.ts';
import type { Scans, Wire } from './live.ts';
import { freeDay, onDuty, openFor, signOf, unlocksOf } from './roster.ts';

const { clinicRooms: r, kioskTerminals: k, kioskUnlocks: u, roomVisits: v, faces, people, units, settings, dutyPosts: p, dutyShifts: s } = t, area = 'kiosk' as const;
const gate = need('duty.run', 'settings.edit'), has1 = at('room_visits'), post = (what: string) => sql.raw(`(select ${what} from duty_posts y join duty_shifts x on x.id = y.shift_id where y.id = room_visits.post_id)`);
const COLS = gridCols(VISIT_COLUMNS, { at: has1('arrived_at'), name: nameIn('people', 'room_visits.person_id', 'full_name'), unit: sql`(select coalesce(nullif(x.short_name, ''), x.name) from people y join units x on x.id = y.unit_id where y.id = room_visits.person_id)`, room: sql`coalesce(${nameIn('clinic_rooms', 'room_visits.room_id', 'code')}, room_visits.room_code)`, roomName: nameIn('clinic_rooms', 'room_visits.room_id'), day: post('y.day'), shift: sql`coalesce(${post('x.name')}, room_visits.shift_code)`, start: post('x.start_time'), method: has1('method') });
/** Mặc định xem bảy ngày gần nhất. */
function span(q: VisitQuery) { const to = q.to ?? today(), from = q.from ?? addDays(to, -6); if (from > to) throw new AppError(400, 'Ngày đầu phải trước ngày cuối'); if (daysBetween(from, to).length > 367) throw new AppError(400, 'Chọn nhiều nhất một năm'); return { from, to }; }
const visitWhere = (q: VisitQuery, { from, to }: { from: string; to: string }, col = '') => and(gte(v.arrivedAt, dayStart(from)), lt(v.arrivedAt, dayStart(to, 1)), q.roomId ? eq(v.roomId, q.roomId) : undefined, q.q ? has(people.search, q.q) : undefined, gridWhere(COLS, q.filter, col));

export function registerKioskBoard(app: FastifyInstance, db: Db, conf: Settings, engine: FaceEngine, scans: Scans, wire: Wire) {
  app.get('/api/kiosk/board', { preHandler: gate }, async (req): Promise<KioskBoard> => {
    const now = Date.now(), duty = await onDuty(db, now), ids = [...new Set(duty.map((d) => d.personId))], rule = await conf.get<string>('kiosk.freeDays');
    const [rooms, terminals, { open }, pin, ready] = await Promise.all([db.select().from(r).where(eq(r.active, true)), db.select().from(k).orderBy(asc(k.label), asc(k.id)), unlocksOf(db, duty, now), db.select({ k: settings.key }).from(settings).where(eq(settings.key, PIN_KEY)), engine.ready()]);
    const face = new Set(ids.length ? (await db.select({ id: faces.personId }).from(faces).where(inArray(faces.personId, ids))).map((x) => x.id) : []), posts = [...new Set(duty.map((d) => d.postId))];
    const visits = posts.length ? await db.select().from(v).where(inArray(v.postId, posts)).orderBy(asc(v.arrivedAt)) : [], iso = (d: Date) => d.toISOString();
    return { now: new Date(now).toISOString(), engine: ready, pinSet: pin.length > 0, canPin: can(sessionOf(req).me, 'settings.edit'), rooms: rooms.sort(byRoom).map((x) => {
      const here = duty.filter((d) => d.roomId === x.id), free = freeDay(rule, here), rel = open.findLast((o) => o.roomId === x.id && o.method === 'RELEASE');
      return { id: x.id, code: x.code, name: x.name, exempt: free, shift: here[0] ? { name: here[0].shift, start: here[0].startTime, end: here[0].endTime } : null, release: rel ? { name: rel.openedName, at: iso(rel.openedAt), until: iso(rel.until), reason: rel.reason } : null,
        people: here.map((d) => { const y = visits.find((z) => z.postId === d.postId && z.personId === d.personId && z.method === 'FACE') ?? visits.find((z) => z.postId === d.postId && z.personId === d.personId); return { id: d.personId, name: d.name, hasFace: face.has(d.personId), arrivedAt: y ? iso(y.arrivedAt) : null, byPin: y?.method === 'PIN' }; }),
        terminals: terminals.filter((y) => y.roomId === x.id).map((y) => { const o = openFor(open, x.id, y.id); return { id: y.id, label: y.label, code: y.code, ip: y.ip, agent: y.agent, firstSeenAt: iso(y.firstSeenAt), lastSeenAt: iso(y.lastSeenAt), online: now - y.lastSeenAt.getTime() < 150_000, free: y.free, updatedAt: iso(y.updatedAt), open: o ? { method: o.method, name: o.openedName, at: iso(o.openedAt), until: iso(o.until) } : null }; }) };
    }) };
  });

  /** Mọi máy của phòng mở ngay tới hết ca, kể cả máy bật lên sau đó. Lần mở bằng khuôn mặt vẫn giữ để khi dừng khẩn cấp bác sĩ không phải quét lại. Lịch và lượt nhận phòng không đổi. */
  app.post('/api/kiosk/release', { preHandler: gate }, async (req) => {
    const { me } = sessionOf(req), q = parse(KioskReleaseInput, req.body), now = Date.now(), rule = await conf.get<string>('kiosk.freeDays'), duty = await onDuty(db, now), by = Map.groupBy(duty, (d) => d.roomId);
    const list = [...by].filter(([id, l]) => (!q.roomIds.length || q.roomIds.includes(id)) && !freeDay(rule, l)); if (!list.length) throw new AppError(409, 'Không có phòng nào đang trong ca phải quét mặt');
    const codes = (await db.select({ code: r.code }).from(r).where(inArray(r.id, list.map(([id]) => id))).orderBy(asc(r.sortOrder), asc(r.code))).map((x) => x.code);
    await db.transaction(async (tx) => {
      await tx.update(u).set({ endedAt: new Date(now), endReason: 'Có lần mở mới' }).where(and(eq(u.method, 'RELEASE'), inArray(u.roomId, list.map(([id]) => id)), isNull(u.endedAt)));
      await tx.insert(u).values(list.map(([roomId, l]) => ({ roomId, method: 'RELEASE' as const, roster: signOf(l), openedBy: me.id, openedName: me.fullName, reason: q.reason, until: new Date(Math.min(...l.map((d) => d.end))) })));
      await record(tx, req, { area, action: 'RELEASE', entity: 'clinic_room', entityId: list.length === 1 ? list[0]![0] : '', summary: `Mở khẩn cấp máy của ${list.length} phòng: ${codes.join(', ')}. Lý do: ${q.reason}` });
    });
    for (const [id, l] of list) { scans.drop(id); wire.sendRoom(id, 'UNLOCK_EVENT', { type: 'UNLOCK_SUCCESS', shiftEndMs: Math.min(...l.map((d) => d.end)) }); }
    return { message: `Đã mở máy của ${list.length} phòng tới hết ca` };
  });
  app.post('/api/kiosk/release/stop', { preHandler: gate }, async (req) => {
    const q = parse(KioskStopInput, req.body), rooms = await db.transaction(async (tx) => {
      const l = await tx.update(u).set({ endedAt: new Date(), endReason: `${sessionOf(req).me.fullName} dừng mở khẩn cấp` }).where(and(eq(u.method, 'RELEASE'), isNull(u.endedAt), q.roomIds.length ? inArray(u.roomId, q.roomIds) : undefined)).returning({ roomId: u.roomId }), ids = [...new Set(l.map((x) => x.roomId))];
      if (ids.length) await record(tx, req, { area, action: 'RELEASE_STOP', entity: 'clinic_room', entityId: ids.length === 1 ? ids[0]! : '', summary: `Dừng mở khẩn cấp ở ${ids.length} phòng` }); return ids;
    });
    for (const id of rooms) wire.sendRoom(id, 'LOCK_EVENT', { type: 'RELEASE_STOPPED' });
    return { message: rooms.length ? `Đã dừng mở khẩn cấp ở ${rooms.length} phòng` : 'Không có phòng nào đang mở khẩn cấp' };
  });

  const nameOf = (x: { label: string; code: string }) => x.label || x.code;
  app.put('/api/kiosk/terminals/:id', { preHandler: gate }, async (req) => {
    const id = idOf(req), q = parse(KioskTerminalInput, req.body);
    return db.transaction(async (tx) => {
      const [x] = await tx.select({ k, room: r.code, unitId: r.unitId }).from(k).innerJoin(r, eq(r.id, k.roomId)).where(eq(k.id, id)).for('update', { of: k }).limit(1); if (!x) throw new AppError(404, 'Không tìm thấy máy này'); assertFresh(x.k, q.updatedAt);
      const d = diff({ 'Tên máy': x.k.label, 'Miễn quét mặt': x.k.free }, { 'Tên máy': q.label, 'Miễn quét mặt': q.free }); if (!d.changed) return { message: 'Không có gì thay đổi' };
      await tx.update(k).set({ label: q.label, free: q.free, updatedAt: new Date() }).where(eq(k.id, id)); await record(tx, req, { area, action: 'UPDATE', entity: 'kiosk_terminal', entityId: id, unitId: x.unitId, summary: `Sửa máy ${q.label || nameOf(x.k)} ở phòng ${x.room}`, before: d.before, after: d.after }); return { message: 'Đã lưu' };
    });
  });
  app.delete('/api/kiosk/terminals/:id', { preHandler: gate }, async (req) => {
    const id = idOf(req);
    return db.transaction(async (tx) => { const [x] = await tx.delete(k).where(eq(k.id, id)).returning(); if (!x) throw new AppError(404, 'Không tìm thấy máy này'); await record(tx, req, { area, action: 'DELETE', entity: 'kiosk_terminal', entityId: id, summary: `Xoá máy ${nameOf(x)} khỏi danh sách máy phòng khám` }); return { message: 'Đã xoá khỏi danh sách' }; });
  });
  app.put('/api/kiosk/pin', { preHandler: need('settings.edit') }, async (req) => {
    const { me } = sessionOf(req), value = await bcrypt.hash(parse(KioskPinInput, req.body).pin, 12);
    await db.transaction(async (tx) => { await tx.insert(settings).values({ key: PIN_KEY, value, updatedBy: me.id }).onConflictDoUpdate({ target: settings.key, set: { value, updatedBy: me.id, updatedAt: new Date() } }); await record(tx, req, { area, action: 'PIN_SET', entity: 'setting', summary: 'Đặt mã mở máy phòng khám' }); });
    return { message: 'Đã đặt mã mới. Mã cũ hết hiệu lực.' };
  });

  app.get('/api/kiosk/visits/values', { preHandler: gate }, async (req): Promise<GridValues> => { const y = parse(ValuesQuery, req.query), q = parse(VisitQuery, req.query); return gridValues(COLS, y.col, y.find, (sel) => db.select(sel).from(v).innerJoin(people, eq(people.id, v.personId)), visitWhere(q, span(q), y.col)); });
  app.get('/api/kiosk/visits', { preHandler: gate }, async (req, reply): Promise<VisitPage | undefined> => {
    const q = parse(VisitQuery, req.query), { from, to } = span(q), page = q.page ?? 1, size = q.pageSize, where = visitWhere(q, { from, to });
    const base = () => db.select({ x: v, name: people.fullName, unit: unitShort, roomName: r.name, code: r.code, day: p.day, shift: s.name, start: s.startTime }).from(v).innerJoin(people, eq(people.id, v.personId)).leftJoin(units, eq(units.id, people.unitId)).leftJoin(r, eq(r.id, v.roomId)).leftJoin(p, eq(p.id, v.postId)).leftJoin(s, eq(s.id, p.shiftId)).where(where).orderBy(...gridOrder(COLS, q.order, [desc(v.arrivedAt), desc(v.id)]));
    type Row = Awaited<ReturnType<typeof base>>[number]; const item = (y: Row): VisitItem => ({ id: y.x.id, at: y.x.arrivedAt.toISOString(), name: y.name, unit: y.unit, room: y.code ?? y.x.roomCode, roomName: y.roomName ?? '', day: y.day, shift: y.shift ?? y.x.shiftCode, start: y.start ?? '', method: y.x.method });
    if (q.as === 'xlsx') {
      const rows = (await base()).map(item), clock = (x: string) => new Date(Date.parse(x) + 7 * 3_600_000).toISOString(), col = (key: string, label: string, width: number, type: 'text' | 'date' = 'text') => ({ key, label, width, type });
      await record(db, req, { area, action: 'EXPORT', entity: 'room_visit', summary: `Tải lượt nhận phòng từ ${dmy(from)} đến ${dmy(to)}` });
      return sendFile(reply, 'xlsx', `Lượt nhận phòng ${from} ${to}`, await tableXlsx({ title: 'Lượt nhận phòng khám', note: `Từ ${dmy(from)} đến ${dmy(to)}, ${rows.length} lượt`, total: {}, columns: [col('day', 'Ngày', 12, 'date'), col('time', 'Giờ nhận', 10), col('name', 'Bác sĩ', 28), col('unit', 'Khoa', 18), col('room', 'Phòng', 10), col('shift', 'Ca', 14), col('start', 'Giờ vào ca', 11), col('how', 'Cách mở máy', 22)], rows: (q.order ? rows : rows.reverse()).map((x) => ({ day: clock(x.at).slice(0, 10), time: clock(x.at).slice(11, 16), name: x.name, unit: x.unit, room: x.room, shift: x.shift, start: x.start, how: x.method === 'FACE' ? 'Khuôn mặt' : 'Mã mở máy' })) }, headOf(await conf.all()))) as never;
    }
    const [[n], rows, rooms] = await Promise.all([db.select({ all: count(), face: sql<number>`count(*) filter (where ${v.method} = 'FACE')::int`, people: sql<number>`count(distinct ${v.personId})::int` }).from(v).innerJoin(people, eq(people.id, v.personId)).where(where), base().limit(size).offset((page - 1) * size), db.select({ id: r.id, code: r.code, name: r.name, sortOrder: r.sortOrder }).from(r).where(eq(r.active, true))]);
    return { from, to, total: n!.all, byFace: n!.face, people: n!.people, page, pageSize: size, rows: rows.map(item), rooms: rooms.sort(byRoom).map(({ id, code, name }) => ({ id, code, name })) };
  });
}
