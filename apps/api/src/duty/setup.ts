/** Phòng khám, ca khám và ngày đóng cửa. */
import type { FastifyInstance } from 'fastify';
import { and, asc, count, eq, gte } from 'drizzle-orm';
import { ClosedDayInput, RoomInput, ShiftInput, type ClosedDay, type RoomItem, type ShiftItem } from '@qlbs/contracts';
import { addDays, dmyy, isNight, today } from '@qlbs/rules';
import { diff, record } from '../activity/log.ts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { assertFresh, idOf, pgCode } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { byRoom, unitShort } from './store.ts';

const { clinicRooms: r, dutyShifts: s, dutyPosts: p, calendarDays: c, units } = t;
export function registerDutySetup(app: FastifyInstance, db: Db) {
  const dup = (label: string) => (e: unknown): never => { if (pgCode(e) === '23505') throw new AppError(409, `${label} đã có`, { code: `${label} đã có` }); throw e; };
  const roomVals = (v: Omit<RoomInput, 'updatedAt'>) => ({ code: v.code, name: v.name, unitId: v.unitId, location: v.location, note: v.note, sortOrder: v.sortOrder, active: v.active });
  const shiftVals = (v: Omit<ShiftInput, 'updatedAt'>) => ({ code: v.code, name: v.name, startTime: v.startTime, endTime: v.endTime, span: v.span, note: v.note, sortOrder: v.sortOrder, active: v.active });
  const run = { preHandler: need('duty.run') };

  app.get('/api/duty/rooms', async (): Promise<RoomItem[]> => (await db.select({ r, unit: unitShort }).from(r).leftJoin(units, eq(units.id, r.unitId))).sort((x, y) => byRoom(x.r, y.r)).map(({ r: x, unit }) => ({ id: x.id, ...roomVals(x), unitName: unit, updatedAt: x.updatedAt.toISOString() })));
  app.get('/api/duty/shifts', async (): Promise<ShiftItem[]> => (await db.select().from(s).orderBy(asc(s.sortOrder), asc(s.id))).map((x) => ({ id: x.id, ...shiftVals(x), night: x.night, updatedAt: x.updatedAt.toISOString() })));

  app.post('/api/duty/rooms', run, async (req, reply) => {
    const v = parse(RoomInput, req.body);
    await db.transaction(async (tx) => { const [x] = await tx.insert(r).values(roomVals(v)).returning({ id: r.id }); await record(tx, req, { area: 'duty', action: 'CREATE', entity: 'clinic_room', entityId: x!.id, summary: `Thêm phòng khám ${v.code}`, after: roomVals(v), unitId: v.unitId }); }).catch(dup('Mã phòng'));
    return reply.status(201).send({ message: `Đã thêm phòng ${v.code}` });
  });
  app.put('/api/duty/rooms/:id', run, async (req) => {
    const id = idOf(req), v = parse(RoomInput, req.body);
    await db.transaction(async (tx) => {
      const [x] = await tx.select().from(r).where(eq(r.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy phòng khám');
      assertFresh(x, v.updatedAt); const d = diff(roomVals(x), roomVals(v)); if (!d.changed) return;
      await tx.update(r).set({ ...roomVals(v), updatedAt: new Date() }).where(eq(r.id, id));
      await record(tx, req, { area: 'duty', action: 'UPDATE', entity: 'clinic_room', entityId: id, summary: `Sửa phòng khám ${v.code}`, before: d.before, after: d.after, unitId: v.unitId });
    }).catch(dup('Mã phòng'));
    return { message: `Đã lưu phòng ${v.code}` };
  });
  app.delete('/api/duty/rooms/:id', run, async (req) => {
    const id = idOf(req);
    const code = await db.transaction(async (tx) => {
      const [x] = await tx.select().from(r).where(eq(r.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy phòng khám');
      const [n] = await tx.select({ n: count() }).from(p).where(eq(p.roomId, id));
      if (n!.n) throw new AppError(400, `Phòng ${x.code} đã có trong ${n!.n} ô lịch nên phải giữ lại để tra cứu. Hãy chọn ngừng dùng.`);
      await tx.delete(r).where(eq(r.id, id)); await record(tx, req, { area: 'duty', action: 'DELETE', entity: 'clinic_room', entityId: id, summary: `Xoá phòng khám ${x.code}`, before: roomVals(x) }); return x.code;
    });
    return { message: `Đã xoá phòng ${code}` };
  });

  app.post('/api/duty/shifts', run, async (req, reply) => {
    const v = parse(ShiftInput, req.body);
    await db.transaction(async (tx) => { const [x] = await tx.insert(s).values({ ...shiftVals(v), night: isNight(v.startTime, v.endTime) }).returning({ id: s.id }); await record(tx, req, { area: 'duty', action: 'CREATE', entity: 'duty_shift', entityId: x!.id, summary: `Thêm ca ${v.name}`, after: shiftVals(v) }); }).catch(dup('Mã ca'));
    return reply.status(201).send({ message: `Đã thêm ca ${v.name}` });
  });
  app.put('/api/duty/shifts/:id', run, async (req) => {
    const id = idOf(req), v = parse(ShiftInput, req.body);
    await db.transaction(async (tx) => {
      const [x] = await tx.select().from(s).where(eq(s.id, id)).for('update'); if (!x) throw new AppError(404, 'Không tìm thấy ca khám');
      assertFresh(x, v.updatedAt); const d = diff(shiftVals(x), shiftVals(v)); if (!d.changed) return;
      if (x.startTime !== v.startTime || x.endTime !== v.endTime || x.span !== v.span) {
        const [n] = await tx.select({ n: count() }).from(p).where(eq(p.shiftId, id));
        if (n!.n) throw new AppError(400, 'Ca này đã dùng trong lịch nên không đổi được giờ và loại ca, vì sẽ làm sai lịch cũ. Hãy ngừng dùng ca này rồi thêm ca mới.', { startTime: 'Ca đã dùng trong lịch' });
      }
      await tx.update(s).set({ ...shiftVals(v), night: isNight(v.startTime, v.endTime), updatedAt: new Date() }).where(eq(s.id, id));
      await record(tx, req, { area: 'duty', action: 'UPDATE', entity: 'duty_shift', entityId: id, summary: `Sửa ca ${v.name}`, before: d.before, after: d.after });
    }).catch(dup('Mã ca'));
    return { message: `Đã lưu ca ${v.name}` };
  });

  app.get('/api/duty/closed-days', async (): Promise<ClosedDay[]> => (await db.select().from(c).where(and(eq(c.kind, 'CLINIC_CLOSED'), gte(c.day, addDays(today(), -60)))).orderBy(asc(c.day))).map((x) => ({ day: x.day, name: x.name })));
  app.post('/api/duty/closed-days', run, async (req, reply) => {
    const v = parse(ClosedDayInput, req.body);
    await db.transaction(async (tx) => {
      const [x] = await tx.insert(c).values({ day: v.day, kind: 'CLINIC_CLOSED', name: v.name, createdBy: sessionOf(req).me.id }).onConflictDoUpdate({ target: [c.day, c.kind], set: { name: v.name } }).returning({ id: c.id });
      await record(tx, req, { area: 'duty', action: 'CREATE', entity: 'closed_day', entityId: x!.id, summary: `Phòng khám đóng cửa ngày ${dmyy(v.day)}: ${v.name}` });
    });
    return reply.status(201).send({ message: `Đã đánh dấu đóng cửa ngày ${dmyy(v.day)}` });
  });
  app.delete('/api/duty/closed-days/:day', run, async (req) => {
    const { day } = parse(ClosedDayInput.pick({ day: true }), req.params);
    await db.transaction(async (tx) => {
      const [x] = await tx.delete(c).where(and(eq(c.day, day), eq(c.kind, 'CLINIC_CLOSED'))).returning(); if (!x) throw new AppError(404, 'Ngày này không có trong danh sách đóng cửa');
      await record(tx, req, { area: 'duty', action: 'DELETE', entity: 'closed_day', entityId: x.id, summary: `Mở cửa lại ngày ${dmyy(day)}` });
    });
    return { message: `Đã bỏ đánh dấu ngày ${dmyy(day)}` };
  });
}
