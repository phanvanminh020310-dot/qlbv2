/** In lịch khám một tuần: PDF, Word, Excel. */
import type { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { WEEKDAYS, addDays, awayOn, daysBetween, dm, dmyy, weekday } from '@qlbs/rules';
import { sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import { idOf } from '../lib/db.ts';
import { AppError, parse } from '../lib/errors.ts';
import { sendFile, toDocx, toPdf } from '../print/pdf.ts';
import type { Settings } from '../settings/service.ts';
import { buildSchedulePrintDoc, scheduleCellText, type SchedulePrintInput } from './print-layout.ts';
import { byRoom, postsOf } from './store.ts';

const { dutyWeeks, dutyAssignments: a, people, units, absences: s, calendarDays, clinicRooms } = t;
/** Mẫu in này giữ y nguyên bản cũ, kể cả thứ tự hai bác sĩ trong cùng ô (theo mã chữ, không theo bảng chữ cái tiếng Việt). */
export async function printInput(db: Db, conf: Settings, week: typeof dutyWeeks.$inferSelect): Promise<SchedulePrintInput> {
  const start = week.startDay, end = addDays(start, 6), days = daysBetween(start, end), v = Object.fromEntries((await conf.all()).map((x) => [x.key, String(x.value).trim()]));
  const [posts, rooms, closed, study, depts] = await Promise.all([postsOf(db, week.id), db.select().from(clinicRooms).then((l) => l.sort(byRoom)), db.select().from(calendarDays).where(and(eq(calendarDays.kind, 'CLINIC_CLOSED'), gte(calendarDays.day, start), lte(calendarDays.day, end))),
    db.select({ s, name: people.fullName }).from(s).innerJoin(people, eq(people.id, s.personId)).where(and(eq(s.kind, 'STUDY'), eq(s.state, 'OK'), lte(s.fromDay, end), gte(s.toDay, start))).orderBy(asc(people.fullName), asc(s.id)), db.select().from(units).orderBy(asc(units.sortOrder), asc(units.name))]);
  const who = posts.length ? await db.select({ postId: a.postId, id: people.id, name: people.fullName }).from(a).innerJoin(people, eq(people.id, a.personId)).where(inArray(a.postId, posts.map((p) => p.id))).orderBy(sql`${people.fullName} collate "C"`, asc(a.id)) : [];
  const entries: Record<string, { userId: number; fullName: string; note: string }[]> = {}, close = new Map(closed.map((c) => [c.day, c.name]));
  const PART = { DAY: '', MORNING: 'Học buổi sáng', AFTERNOON: 'Học buổi chiều', EVENING: 'Học buổi tối' };
  for (const x of study) for (const day of days) if (awayOn({ from: x.s.fromDay, to: x.s.toDay, part: x.s.part, study: true, weekdays: x.s.weekdays }, day)) (entries[`${x.s.unitId ?? 0}:${day}`] ??= []).push({ userId: x.s.personId, fullName: x.name, note: x.s.note || PART[x.s.part] });
  for (const l of Object.values(entries)) l.sort((x, y) => x.fullName.localeCompare(y.fullName, 'vi') || x.userId - y.userId);
  return { period: { startDate: start, endDate: end }, rooms, days: days.map((date) => ({ date, closed: close.has(date), closedName: close.get(date) ?? '' })), learning: { departments: depts, entries },
    slots: posts.map((p) => ({ roomId: p.roomId, dutyDate: p.day, shiftId: p.shiftId, shiftCode: p.shiftCode, start: p.start, assignments: who.filter((x) => x.postId === p.id).map((x) => ({ userId: x.id, fullName: x.name })) })),
    header: { parentName: v['hospital.parentName']!, hospitalName: v['hospital.name']!, place: v['hospital.place']!, docNo: v['print.dutyScheduleDocNo']!, title: v['print.dutyScheduleTitle']!, signerTitle: v['print.dutyScheduleSignerTitle']!, signerName: v['print.dutyScheduleSignerName']! } };
}
async function toXlsx(x: SchedulePrintInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Lịch khám', { views: [{ state: 'frozen', xSplit: 1, ySplit: 3 }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:3' } }), line = { style: 'thin' as const, color: { argb: 'FFBFC7D1' } }, font = { name: 'Times New Roman', size: 11 };
  ws.columns = [{ width: 10 }, ...x.days.map(() => ({ width: 26 }))]; ws.mergeCells(1, 1, 1, x.days.length + 1); ws.getCell(1, 1).value = x.header.title; ws.getCell(1, 1).font = { ...font, size: 14, bold: true }; ws.mergeCells(2, 1, 2, x.days.length + 1); ws.getCell(2, 1).value = `Từ ngày ${dmyy(x.period.startDate)} đến ngày ${dmyy(x.period.endDate)}`; ws.getCell(2, 1).font = font;
  ws.addRow(['Phòng', ...x.days.map((d) => `${WEEKDAYS[weekday(d.date)]}\n${dm(d.date)}`)]);
  for (const r of x.rooms) { const cells = x.days.map((d) => x.slots.filter((s) => s.roomId === r.id && s.dutyDate === d.date)); if (cells.some((c) => c.length)) ws.addRow([r.code, ...cells.map(scheduleCellText)]); }
  ws.eachRow((row, i) => { if (i < 3) return; row.eachCell({ includeEmpty: true }, (c) => { c.font = { ...font, bold: i === 3 }; c.border = { top: line, left: line, bottom: line, right: line }; c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; if (i === 3) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF3F7' } }; }); });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export function registerDutyPrint(app: FastifyInstance, db: Db, conf: Settings) {
  app.get('/api/duty/weeks/:id/print', async (req, reply) => {
    const { as } = parse(z.object({ as: z.enum(['pdf', 'docx', 'xlsx']).default('pdf') }), req.query), { access } = sessionOf(req).me, [week] = await db.select().from(dutyWeeks).where(eq(dutyWeeks.id, idOf(req)));
    if (!week || (week.state === 'DRAFT' && access['duty.arrange'] === undefined && access['duty.run'] === undefined)) throw new AppError(404, 'Không tìm thấy lịch tuần này');
    const x = await printInput(db, conf, week), doc = buildSchedulePrintDoc(x), file = as === 'pdf' ? await toPdf(doc) : as === 'docx' ? await toDocx(doc, x.header.hospitalName) : await toXlsx(x);
    return sendFile(reply, as, `Lịch khám ${dm(week.startDay).replace('/', '-')} đến ${dmyy(addDays(week.startDay, 6)).replaceAll('/', '-')}`, file);
  });
}
