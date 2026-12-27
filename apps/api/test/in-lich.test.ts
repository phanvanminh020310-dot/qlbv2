import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { sessionRows, type SessionShift } from '@qlbs/rules';
import { buildSchedulePrintDoc, scheduleRows, type SchedulePrintInput, type SchedulePrintSlot } from '../src/duty/print-layout.ts';
import { schedulePdf, toXlsx } from '../src/duty/print.ts';

const shift = (id: number, code: string, span: SessionShift['span'], startTime: string, more: Partial<SessionShift> = {}): SessionShift => ({ id, code, name: code, span, startTime, night: false, active: true, sortOrder: id, ...more });
const S = shift(1, 'S', 'HALF', '06:30'), C = shift(2, 'C', 'HALF', '13:30'), HC = shift(3, 'HC', 'WHOLE', '06:30'), D = shift(4, 'D', 'HALF', '17:00', { night: true }), CU = shift(5, 'CD', 'HALF', '07:00', { active: false }), all = [HC, D, C, CU, S];
const codes = (posts: { roomId: number; shiftId: number }[], room: number) => sessionRows(all, posts)(room).map((r) => r.shift.code).join(' ');

describe('chia dòng theo buổi', () => {
  it('có phòng nào mở theo buổi thì mọi phòng đều có dòng sáng, chiều; phòng mở cả ngày nằm chung hai dòng đó', () => { const p = [{ roomId: 1, shiftId: 1 }, { roomId: 1, shiftId: 2 }, { roomId: 2, shiftId: 3 }]; for (const r of [1, 2, 9]) expect(codes(p, r)).toBe('S C'); });
  it('cả tuần chỉ mở cả ngày thì mỗi phòng một dòng', () => expect(codes([{ roomId: 1, shiftId: 3 }], 1)).toBe('HC'));
  it('ca đêm và ca đã ngừng dùng chỉ thêm dòng ở phòng có mở', () => { const p = [{ roomId: 1, shiftId: 1 }, { roomId: 1, shiftId: 2 }, { roomId: 1, shiftId: 4 }, { roomId: 2, shiftId: 5 }, { roomId: 2, shiftId: 1 }]; expect(codes(p, 1)).toBe('S C D'); expect(codes(p, 2)).toBe('S C CD'); expect(codes(p, 3)).toBe('S C'); });
  it('chỉ có ca đêm vẫn hiện được, tuần trống theo các buổi đang dùng', () => { expect(codes([{ roomId: 1, shiftId: 4 }], 1)).toBe('D'); expect(codes([], 1)).toBe('S C'); });
});

const days = ['2026-12-28', '2026-12-29', '2026-12-30'], slot = (roomId: number, dutyDate: string, s: SessionShift, ...names: string[]): SchedulePrintSlot => ({ roomId, dutyDate, shiftId: s.id, shiftCode: s.code, start: Number(s.startTime.slice(0, 2)), assignments: names.map((fullName, i) => ({ userId: i + 1, fullName })) });
const input: SchedulePrintInput = {
  period: { startDate: days[0]!, endDate: days[2]! }, days: days.map((date) => ({ date })), shifts: all, learning: null, rooms: [{ id: 1, code: 'P1', name: '' }, { id: 2, code: 'P2', name: '' }, { id: 3, code: 'P3', name: 'Không mở' }],
  slots: [slot(1, days[0]!, C, 'Lê Hà'), slot(1, days[0]!, S, 'Trần Bảo', 'Vũ Lan'), slot(1, days[1]!, S), slot(1, days[1]!, C), slot(2, days[0]!, HC, 'Đỗ Mai'), slot(2, days[1]!, S, 'Ngô Nam'), slot(2, days[1]!, C)],
  header: { parentName: '', hospitalName: 'Bệnh viện thử', docNo: '', place: 'Dĩ An', title: 'Lịch khám' },
};
describe('bản in lịch khám', () => {
  it('mỗi buổi một dòng, ca cả ngày ghi tên ở cả hai buổi, chưa có bác sĩ hoặc không mở thì ghi x', () => {
    const rows = scheduleRows(input, days);
    expect(rows(1)).toEqual([{ session: 'S', cells: ['Trần Bảo, Vũ Lan', 'x', 'x'] }, { session: 'C', cells: ['Lê Hà', 'x', 'x'] }]);
    expect(rows(2)).toEqual([{ session: 'S', cells: ['Đỗ Mai', 'Ngô Nam', 'x'] }, { session: 'C', cells: ['Đỗ Mai', 'x', 'x'] }]);
  });
  it('cột Buổi đứng ngay sau cột Phòng, tên phòng gộp hai dòng, phòng không mở không in', () => {
    type C = { text?: string; rowSpan?: number }; const doc = buildSchedulePrintDoc(input), { table } = doc.content.find((x) => !!(x as { table?: unknown }).table) as { table: { widths: unknown[]; body: C[][] } };
    expect(table.body[0]!.map((c) => c.text!.split('\n')[0])).toEqual(['Phòng', 'Buổi', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư']); expect(new Set(table.body.map((r) => r.length))).toEqual(new Set([table.widths.length]));
    expect(table.body.slice(1).map((r) => [r[0]!.text, r[0]!.rowSpan, r[1]!.text])).toEqual([['P1', 2, 'S'], [undefined, undefined, 'C'], ['P2', 2, 'S'], [undefined, undefined, 'C']]);
  });
  it('phòng phải sang trang mới thì mở bảng mới có đủ tiêu đề; bản PDF nhiều phòng vẫn dựng xong', async () => {
    const tables = buildSchedulePrintDoc(input, new Set(['0|2'])).content.filter((x) => !!(x as { table?: unknown }).table) as { pageBreak?: string; table: { body: { text?: string }[][] } }[];
    expect(tables.map((t) => [t.pageBreak, t.table.body[0]![1]!.text, t.table.body[1]![0]!.text, t.table.body.length])).toEqual([[undefined, 'Buổi', 'P1', 3], ['before', 'Buổi', 'P2', 3]]);
    // Trang đầu vừa 9 phòng, mỗi trang sau 13 phòng. Thừa trang nghĩa là có phòng bị pdfmake tự đẩy và mất dòng.
    const count = async (n: number) => { const rooms = Array.from({ length: n }, (_, i) => ({ id: i + 1, code: `P${i + 1}`, name: '' })), pdf = await schedulePdf({ ...input, rooms, slots: rooms.flatMap((r) => [slot(r.id, days[0]!, S, 'Trần Bảo'), slot(r.id, days[0]!, C)]) }); return pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length; };
    expect([await count(5), await count(24), await count(40)]).toEqual([1, 3, 4]);
  });
  it('bản Excel chia dòng như bản in', async () => {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await toXlsx(input)) as never); const ws = wb.worksheets[0]!, row = (n: number) => (ws.getRow(n).values as string[]).slice(1);
    expect(row(4)).toEqual(['P1', 'S', 'Trần Bảo, Vũ Lan', 'x', 'x']); expect(row(5).slice(1)).toEqual(['C', 'Lê Hà', 'x', 'x']); expect(ws.getCell('A5').master.address).toBe('A4'); expect(ws.getCell('A7').master.address).toBe('A6'); expect(ws.rowCount).toBe(7);
  });
});
