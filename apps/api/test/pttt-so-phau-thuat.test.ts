import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { afterAll, beforeAll, expect, it } from 'vitest';
import * as t from '../src/db/schema/index.ts';
import { PASSWORD_HASH as passwordHash, setup, type Jar } from './helpers.ts';

let x: Awaited<ReturnType<typeof setup>>, noi: Jar, all: Jar, one = 0, two = 0;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Dựng tệp giống sổ của phần mềm bệnh viện: tên cột ở dòng 5, 6 và đường dẫn trong tệp dùng dấu \\. */
const book = async (rows: { kcb?: string; name?: string; service?: string; at?: Date | string; klass?: string; team?: string[] }[]) => {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Sheet 1'); ws.getCell('A1').value = 'BỆNH VIỆN THỬ'; ws.getCell('A3').value = 'SỔ PHẪU THUẬT'; ws.getCell('A4').value = 'Từ ngày 01/08/2026 đến ngày 02/08/2026';
  ws.getRow(5).values = ['STT', 'Mã KCB', 'Họ tên người bệnh', 'Tuổi', '', 'Địa chỉ', 'Có thẻ ', 'Chẩn đoán', '', 'Phương pháp\nthủ thuật', 'Phương pháp\nvô cảm', 'Ngày/giờ TT', 'Loại TT', 'Hình\nthức', 'PT Chính', ' PT Phụ', 'Gây mê/tê\nchính', 'Gây mê/tê\nphụ', 'Dụng cụ\nviên', 'Gíúp\nviệc', 'Ghi chú']; ws.getRow(6).values = ['', '', '', 'Nam', 'Nữ', '', 'BHYT']; ws.mergeCells('A5:A6'); ws.mergeCells('B5:B6'); ws.mergeCells('D5:E5');
  rows.forEach((y, i) => { const [a, b, c, d, e, g] = y.team ?? ['Người noi1']; ws.addRow([i + 1, y.kcb ?? 'BN1', y.name ?? 'Người Bệnh Thử', '30 tuổi', '', 'Địa chỉ thử', 'x', 'Chẩn đoán thử', '', y.service ?? 'Thủ thuật một', 'Khác', y.at ?? new Date('2026-08-01T14:10:00Z'), y.klass ?? 'T2', 'Khác', a, b, c, d, e, g]); });
  ws.addRow([]); ws.addRow(['', 'GIÁM ĐỐC BỆNH VIỆN']);
  const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer()), out = new JSZip(); for (const k of Object.keys(zip.files)) if (!zip.files[k]!.dir) out.file(k.replaceAll('/', '\\'), await zip.files[k]!.async('nodebuffer')); return out.generateAsync({ type: 'nodebuffer' });
};
const send = async (who: Jar, data: Buffer, q = 'save=1') => { const r = await x.app.inject({ method: 'POST', url: `/api/pttt/cases/import?${q}`, cookies: who, headers: { 'content-type': XLSX }, payload: data }); return { code: r.statusCode, body: r.json() }; };
const list = async (who: Jar, q: string) => (await x.call(who, 'GET', `/pttt/cases?${q}`)).body, get = async (who: Jar, id: number) => (await x.call(who, 'GET', `/pttt/cases/${id}`)).body;
const input = (y: Record<string, unknown> & { members: { position: number; personId: number | null; name?: string }[] }, p: object = {}) => ({ kcb: y.kcb, patient: y.patient, unitId: y.unitId, partnerUnitId: y.partnerUnitId, deptCount: y.deptCount, startAt: '2026-08-01T14:10', mode: y.mode, serviceId: y.serviceId, klass: y.klass, members: y.members.map(({ position, personId, name }) => ({ position, personId, name })), updatedAt: y.updatedAt, ...p });

beforeAll(async () => {
  x = await setup(); const l = [[61, 'noi1', 1, 'Người noi1'], [62, 'noi2', 1, 'Người noi2'], [63, 'noi3', 1, 'Trần Thị Trùng'], [64, 'duoc1', 2, 'Trần Thị Trùng'], [65, 'duoc2', 2, 'Người duoc2'], [66, 'khth1', 2, 'Người khth1']] as const;
  await x.db.insert(t.people).values(l.map(([id, u, unitId, fullName]) => ({ id, fullName, unitId, staffCode: `M${id}` }))); await x.db.insert(t.accounts).values(l.map(([personId, username]) => ({ personId, username, passwordHash }))); await x.give(61, 'PTTT_KHOA', 'HOME'); await x.give(66, 'PTTT_KHTH'); await x.give(66, 'PTTT_KHOA', 'ALL');
  noi = (await x.login('noi1')).cookie; all = (await x.login('khth1')).cookie;
  const add = async (hh: string, name: string, groupName: string, klass: string) => { const r = await x.call(all, 'POST', '/pttt/services', { hh, code: `DV${hh}`, name, groupName, klass, request: 1_000_000, hospital: 300_000, fromDay: '2026-01-01' }); expect(r.code, r.text).toBe(201); return r.body.id as number; };
  one = await add('1', 'Thủ thuật một', 'DVKT 1 khoa', 'T2'); two = await add('2', 'Phẫu thuật hai', 'DVKT 2 khoa', 'P1');
});
afterAll(() => x.close());

it('một người bệnh ba loại PT/TT ra ba phiếu nháp, nhập lại không trùng', async () => {
  const file = await book([{ service: 'Thủ thuật một (Chưa bao gồm thuốc.)' }, { service: 'Phẫu thuật hai', klass: 'P1', team: ['Người noi1', 'Người noi2', 'Người duoc2', '', 'Người khth1'] }, { service: 'Kỹ thuật lạ', klass: 'T3', at: '01/08/2026 09:05' }]);
  const look = await send(noi, file, 'save=0'); expect(look.code).toBe(200); expect([look.body.add, look.body.same, look.body.units, look.body.services]).toEqual([3, 0, [{ unit: 'Khoa Nội', rows: 3 }], [{ name: 'Kỹ thuật lạ', count: 1 }]]); expect((await list(noi, 'q=BN1')).total).toBe(0);
  expect((await send(noi, file)).body.message).toBe('Đã lập 3 phiếu nháp'); const l = (await list(noi, 'q=nguoi+benh+thu')).items as { id: number; serviceName: string; state: string; todo: string; startAt: string; ref: string }[]; expect(l).toHaveLength(3); expect(l.every((y) => y.state === 'NHAP' && /^PT\d{6}$/.test(y.ref))).toBe(true); expect(new Set(l.map((y) => y.ref)).size).toBe(3);
  const a = await get(noi, l.find((y) => y.serviceName === 'Thủ thuật một')!.id); expect([a.serviceId, a.klass, a.unitId, a.deptCount, a.startAt, a.base, a.allowanceTotal, a.todo, a.mode]).toEqual([one, 'T2', 1, 1, '2026-08-01T07:10:00.000Z', 0, 0, ['Hình thức'], 'CHUA_CHON']); expect(a.members.map((m: { name: string }) => m.name)).toEqual(['Người noi1']);
  const b = await get(noi, l.find((y) => y.serviceName === 'Phẫu thuật hai')!.id); expect([b.serviceId, b.deptCount, b.partnerUnitId]).toEqual([two, 2, 2]); expect(b.members.map((m: { position: number; personId: number | null }) => [m.position, m.personId])).toEqual([[20, 61], [21, 65], [30, 62], [40, 66]]);
  const c = await get(noi, l.find((y) => y.serviceName === 'Kỹ thuật lạ')!.id); expect([c.serviceId, c.todo, c.startAt]).toEqual([null, ['Dịch vụ', 'Hình thức'], '2026-08-01T02:05:00.000Z']); expect((await x.call(noi, 'POST', `/pttt/cases/${c.id}/done`, { updatedAt: c.updatedAt })).body.fields).toHaveProperty('serviceId');
  const again = await send(noi, file, 'save=0'); expect([again.body.add, again.body.same]).toEqual([0, 3]); expect((await send(noi, file)).code).toBe(400);
  expect((await x.call(noi, 'POST', `/pttt/cases/${a.id}/done`, { updatedAt: a.updatedAt })).body.fields).toHaveProperty('mode');
  // Đổi dịch vụ và giờ của phiếu rồi thì nhập lại sổ vẫn nhận ra dòng cũ.
  expect((await x.call(noi, 'PUT', `/pttt/cases/${c.id}`, input(c, { serviceId: one, startAt: '2026-08-01T10:00' }))).code).toBe(200); const back = (await send(noi, file, 'save=0')).body; expect([back.same, back.kept, back.add, back.update]).toEqual([2, 1, 0, 0]); expect((await list(noi, `filter=${encodeURIComponent(JSON.stringify({ todo: { in: ['Dịch vụ'] } }))}`)).total).toBe(0);
});
it('tên trùng để riêng, chưa chọn thì chưa hoàn tất được', async () => {
  const r = await send(noi, await book([{ kcb: 'BN2', team: ['Người noi1', 'Trần Thị Trùng'] }])); expect(r.body.names).toEqual([{ name: 'Trần Thị Trùng', count: 1, why: expect.stringContaining('Có 2 người cùng tên') }]);
  const [y] = (await list(noi, `filter=${encodeURIComponent(JSON.stringify({ todo: { in: ['Người trong ê-kíp'] } }))}`)).items, d = await get(noi, y.id); expect([d.members[1].position, d.members[1].name, d.members[1].personId, d.members[1].amount]).toEqual([30, 'Trần Thị Trùng', null, 0]);
  // Chỉ tính phụ cấp thì tên chưa rõ không có tiền, nhưng vẫn phải chặn để khỏi sót người.
  expect((await x.call(noi, 'PUT', `/pttt/cases/${y.id}`, input(d, { mode: 'PHU_CAP' }))).code).toBe(200); let e = await get(noi, y.id); expect(e.members[1].name).toBe('Trần Thị Trùng'); expect((await x.call(noi, 'POST', `/pttt/cases/${y.id}/done`, { updatedAt: e.updatedAt })).body.fields.members).toContain('Trần Thị Trùng');
  // Tên không có trong sổ thì máy chủ không nhận.
  expect((await x.call(noi, 'PUT', `/pttt/cases/${y.id}`, input(e, { members: [{ position: 20, personId: 61 }, { position: 30, personId: null, name: 'Tên Tự Gõ' }] }))).code).toBe(200); e = await get(noi, y.id); expect(e.members).toHaveLength(1);
  const gone = [{ position: 20, personId: 61 }]; expect((await x.call(noi, 'PUT', `/pttt/cases/${y.id}`, input(e, { members: gone }))).code).toBe(200); e = await get(noi, y.id); expect([e.members.length, e.todo]).toEqual([1, []]); expect((await x.call(noi, 'POST', `/pttt/cases/${y.id}/done`, { updatedAt: e.updatedAt })).code).toBe(200);
});
it('phạm vi khoa, ca chưa rõ khoa và dòng hỏng', async () => {
  const file = await book([{ kcb: 'BN3', team: ['Người duoc2'] }, { kcb: 'BN4', team: ['Trần Thị Trùng'] }, { kcb: '', service: 'Thủ thuật một' }, { kcb: 'BN5', at: 'không rõ' }, { kcb: 'BN1', name: 'Người Khác', at: '03/08/2026 08:00' }]);
  const a = (await send(noi, file, 'save=0')).body; expect([a.add, a.other, a.homeless, a.skippedTotal]).toEqual([0, 1, 1, 3]); expect((await send(noi, file)).code).toBe(400); expect((await send(noi, file, 'save=0&unitId=2')).code).toBe(403);
  const b = (await send(all, file, 'save=1&unitId=1')).body; expect([b.add, b.homeless, b.units.length]).toEqual([2, 0, 2]); const [y] = await x.db.select().from(t.ptttCases).where(eq(t.ptttCases.kcb, 'BN4')); expect(y!.unitId).toBe(1);
  expect((await send((await x.login('duoc2')).cookie, file)).code).toBe(403); expect((await send(noi, Buffer.from('không phải excel'))).code).toBe(400); const wb = new ExcelJS.Workbook(); wb.addWorksheet('A').addRow(['Khác']); expect((await send(noi, Buffer.from(await wb.xlsx.writeBuffer()))).code).toBe(400);
});
it('phiếu trọn gói không có phụ cấp dù dịch vụ có loại PT/TT', async () => {
  const r = await x.call(noi, 'POST', '/pttt/cases', { kcb: 'GOI1', patient: 'Người Bệnh Gói', unitId: 1, deptCount: 1, startAt: '2026-08-05', mode: 'GOI', serviceId: one, base: 1_000_000, members: [61, 62, 63].map((personId, position) => ({ position, personId })) }); expect(r.code, r.text).toBe(201);
  const y = await get(noi, r.body.id); expect([y.klass, y.allowanceTotal, y.peopleTotal]).toEqual(['T2', 0, 190_000]); expect(y.members.every((m: { allowance: number }) => m.allowance === 0)).toBe(true);
});
it('từ 01/01/2027 phiếu theo yêu cầu không cộng phụ cấp, phiếu phụ cấp chỉ có phụ cấp', async () => {
  const make = async (kcb: string, startAt: string, p: object) => { const r = await x.call(noi, 'POST', '/pttt/cases', { kcb, patient: 'Người Bệnh Mới', unitId: 1, deptCount: 1, startAt, serviceId: one, members: [61, 62, 63].map((personId, position) => ({ position, personId })), ...p }); expect(r.code, r.text).toBe(201); return get(noi, r.body.id); }, asked = { mode: 'YEU_CAU', cost: 0, paid: 'TU_TRA' };
  const before = await make('M1', '2026-12-31', asked), after = await make('M2', '2027-01-01', asked), pay = await make('M3', '2027-01-01', { mode: 'PHU_CAP', members: [[61, 20], [62, 30]].map(([personId, position]) => ({ personId, position })) }); expect([before.peopleTotal, before.allowanceTotal]).toEqual([250_000, 34_500]); expect([after.peopleTotal, after.allowanceTotal, after.warnings]).toEqual([250_000, 0, []]); expect([pay.base, pay.peopleTotal, pay.fundTotal, pay.outer]).toEqual([0, 34_500, 0, []]);
  // Cùng dịch vụ trong ngày không lập thêm phiếu phụ cấp để hưởng lần hai, ghi lệch giờ cũng không được; dịch vụ khác của cùng mã KCB thì được.
  const more = async (p: object) => x.call(noi, 'POST', '/pttt/cases', { kcb: 'M2', patient: 'Người Bệnh Mới', unitId: 1, deptCount: 1, startAt: '2027-01-01', mode: 'PHU_CAP', serviceId: one, members: [{ position: 20, personId: 61 }], ...p });
  expect((await more({})).body.fields).toHaveProperty('mode'); expect((await more({ startAt: '2027-01-01T21:30' })).body.fields).toHaveProperty('mode'); const other = await more({ serviceId: two }); expect(other.code, other.text).toBe(201);
  // Ngày khác thì lưu nháp được, nhưng phải ghi lý do mới hoàn tất được.
  const next = await more({ startAt: '2027-01-02' }); expect(next.code, next.text).toBe(201); const n = await get(noi, next.body.id); expect((await x.call(noi, 'POST', `/pttt/cases/${n.id}/done`, { updatedAt: n.updatedAt })).body.fields).toHaveProperty('note'); expect((await x.call(noi, 'DELETE', `/pttt/cases/${n.id}?updatedAt=${encodeURIComponent(n.updatedAt)}`)).code).toBe(200); expect((await x.call(noi, 'POST', `/pttt/cases/${after.id}/done`, { updatedAt: after.updatedAt })).code).toBe(200);
});

const drop = async (who: Jar, p: object) => x.call(who, 'POST', '/pttt/cases/delete', p), found = async (kcb: string) => (await list(all, `q=${kcb}`)).items as { id: number; ref: string; serviceName: string; startAt: string; origin: string; patient: string; state: string }[];
it('sổ mới ghi đè phiếu chưa ai sửa, giữ phiếu khoa đã sửa', async () => {
  const at = (h: string) => `10/08/2026 ${h}`, row = (kcb: string, p: object = {}) => ({ kcb, name: `Người ${kcb}`, at: at('08:00'), team: ['Người noi1', 'Người noi2'], ...p });
  expect((await send(noi, await book([row('DE1'), row('DE2'), row('DE3'), row('DE4'), row('DE5'), row('DE6')]))).body.add).toBe(6);
  const one1 = (await found('DE1'))[0]!, d2 = await get(noi, (await found('DE2'))[0]!.id); expect(one1.origin).toBe('SO'); expect((await x.call(noi, 'PUT', `/pttt/cases/${d2.id}`, input(d2, { startAt: '2026-08-10T08:00', note: 'Khoa ghi' }))).code).toBe(200); const d6 = await get(noi, (await found('DE6'))[0]!.id); expect((await x.call(noi, 'PUT', `/pttt/cases/${d6.id}`, input(d6, { startAt: '2026-08-10T08:00' }))).code).toBe(200);
  // 1 đổi người phụ, 2 khoa đã sửa, 3 đổi giờ, 4 đổi tên dịch vụ, 5 giữ nguyên, 6 đổi giờ nhưng khoa đã sửa, 7 mới.
  const next = await book([row('DE1', { team: ['Người noi1', 'Người duoc2'] }), row('DE2', { team: ['Người noi1', 'Người duoc2'] }), row('DE3', { at: at('09:30') }), row('DE4', { service: 'Phẫu thuật hai', klass: 'P1' }), row('DE5'), row('DE6', { at: at('10:00') }), row('DE7')]);
  const look = (await send(noi, next, 'save=0')).body; expect([look.add, look.update, look.kept, look.same, look.oddTotal]).toEqual([1, 3, 2, 1, 1]); expect(look.odd[0]).toMatchObject({ ref: d6.ref, text: expect.stringContaining('10:00 10/08/2026') }); expect((await get(noi, one1.id)).members[1].name).toBe('Người noi2');
  expect((await send(noi, next)).body.message).toBe('Đã lập 1 phiếu nháp, ghi đè 3 phiếu chưa ai sửa'); const a = await get(noi, one1.id); expect([a.ref, a.origin, a.members[1].name]).toEqual([one1.ref, 'SO', 'Người duoc2']);
  const b = await get(noi, d2.id); expect([b.note, b.origin, b.members[1].name]).toEqual(['Khoa ghi', 'SO_SUA', 'Người noi2']); const l3 = await found('DE3'), l4 = await found('DE4'); expect([l3.length, l3[0]!.startAt, l4.length, l4[0]!.serviceName]).toEqual([1, '2026-08-10T02:30:00.000Z', 1, 'Phẫu thuật hai']);
  const again = (await send(noi, next, 'save=0')).body; expect([again.add, again.update, again.kept, again.same]).toEqual([0, 0, 2, 5]);
  const logs = await x.db.select().from(t.activities).where(eq(t.activities.entityId, String(one1.id))); expect(logs.some((z) => z.summary.includes('ghi đè') && JSON.stringify(z.after).includes('Người duoc2'))).toBe(true);
});
it('không chắc là cùng một ca thì không đè: lập phiếu mới và báo phiếu cũ', async () => {
  const row = (at: string, main: string) => ({ kcb: 'NG1', name: 'Người NG1', at, team: [main] }); expect((await send(noi, await book([row('11/08/2026 08:00', 'Người noi1')]))).body.add).toBe(1);
  // Khác người làm chính.
  const other = (await send(noi, await book([row('11/08/2026 15:00', 'Người noi2')]), 'save=0')).body; expect([other.add, other.update, other.oddTotal]).toEqual([1, 0, 1]);
  // Hai dòng cùng có thể là ca cũ.
  const two2 = (await send(noi, await book([row('11/08/2026 15:00', 'Người noi1'), row('11/08/2026 17:00', 'Người noi1')]), 'save=0')).body; expect([two2.add, two2.update]).toEqual([2, 0]);
  // Sổ không có ngày của phiếu cũ thì là ca khác, không báo gì.
  const later = (await send(noi, await book([row('12/08/2026 08:00', 'Người noi1')]), 'save=0')).body; expect([later.add, later.update, later.oddTotal]).toEqual([1, 0, 0]);
  // Sổ sửa họ tên của người bệnh có hai phiếu chưa ai sửa.
  const pair = (name: string) => book([{ kcb: 'NG2', name, at: '13/08/2026 08:00' }, { kcb: 'NG2', name, at: '13/08/2026 09:00', service: 'Phẫu thuật hai', klass: 'P1' }]); expect((await send(noi, await pair('Người Sai Tên'))).body.add).toBe(2); expect((await send(noi, await pair('Người Đúng Tên'))).body.update).toBe(2); expect((await found('NG2')).map((z) => z.patient)).toEqual(['Người Đúng Tên', 'Người Đúng Tên']);
});
it('xoá nhiều phiếu: chỉ nháp của khoa mình, mặc định giữ phiếu khoa đã sửa, số phải đúng như đã đồng ý', async () => {
  const l = await Promise.all(['DE1', 'DE2', 'DE3', 'DE5', 'DE7'].map(async (k) => (await found(k))[0]!.id)), done = (await list(all, 'q=M2&state=HOAN_TAT')).items[0].id as number;
  const see = (await drop(noi, { ids: [...l, done] })).body; expect([see.fresh, see.touched, see.locked]).toEqual([4, 1, 1]); expect(await found('DE1')).toHaveLength(1);
  expect((await drop(noi, { ids: l, count: 5 })).code).toBe(409); expect((await drop((await x.login('duoc2')).cookie, { ids: l })).code).toBe(403); expect((await drop(noi, {})).code).toBe(400);
  expect((await drop(noi, { ids: [...l, done], count: 4 })).body.message).toBe('Đã xoá 4 phiếu nháp'); expect([(await found('DE1')).length, (await found('DE2')).length]).toEqual([0, 1]); expect((await get(all, done)).state).toBe('HOAN_TAT');
  // Theo bộ lọc, gồm cả phiếu khoa đã sửa.
  const filter = { q: 'DE', month: '2026-08' }, n = (await drop(all, { all: filter, keep: false })).body, total = (await list(all, 'q=DE&month=2026-08')).total; expect(n.fresh + n.touched + n.locked).toBe(total); expect((await drop(all, { all: filter, keep: false, count: n.fresh + n.touched })).code).toBe(200); expect((await list(all, 'q=DE&month=2026-08')).total).toBe(n.locked);
  // Xoá rồi nhập lại sổ thì lập lại được.
  expect((await send(noi, await book([{ kcb: 'DE1', name: 'Người DE1', at: '10/08/2026 08:00' }]))).body.add).toBe(1);
});
it('cập nhật hệ thống đang chạy: thay bộ mức từ 15/07/2026, tiền phiếu cũ không tự đổi', async () => {
  const [, now] = await x.db.select().from(t.ptttRules).orderBy(t.ptttRules.fromDay), [first] = await x.db.select().from(t.ptttRules).orderBy(t.ptttRules.fromDay), old = structuredClone(now!.config); old.allowance = { main: [560_000, 250_000, 130_000, 100_000], assistant: [400_000, 180_000, 100_000, 60_000], helper: [240_000, 140_000, 60_000, 40_000], procedureFactor: 0.3 }; old.yeuCau.one.people = [6, 14, 5];
  await x.db.update(t.ptttRules).set({ fromDay: '2026-07-15', name: 'Mức từ 15/07/2026', config: old }).where(eq(t.ptttRules.id, now!.id)); await x.db.update(t.ptttRules).set({ name: 'Mức trước 15/07/2026' }).where(eq(t.ptttRules.id, first!.id));
  const r = await x.call(noi, 'POST', '/pttt/cases', { kcb: 'CU1', patient: 'Người Cũ', unitId: 1, deptCount: 1, startAt: '2026-10-05', mode: 'PHU_CAP', serviceId: two, members: [{ position: 20, personId: 61 }] }); expect(r.code, r.text).toBe(201); expect((await get(noi, r.body.id)).peopleTotal).toBe(250_000);
  for (const q of readFileSync(new URL('../drizzle/0020_so_ghi_de.sql', import.meta.url), 'utf8').split('--> statement-breakpoint').slice(1)) await x.db.execute(sql.raw(q));
  const l = await x.db.select().from(t.ptttRules).orderBy(t.ptttRules.fromDay); expect(l.map((z) => [z.fromDay, z.name])).toEqual([['2000-01-01', 'Mức trước 11/12/2026'], ['2026-12-11', 'Mức phụ cấp theo Thông tư 224/2026/TT-BQP']]); expect(l[1]!.config.allowance.main).toEqual([280_000, 125_000, 65_000, 50_000]); expect(l[1]!.config.yeuCau.one.people).toEqual([6, 14, 5]);
  let y = await get(noi, r.body.id); expect([y.peopleTotal, y.rule.name]).toEqual([250_000, 'Mức trước 11/12/2026']); expect((await x.call(noi, 'POST', `/pttt/cases/${y.id}/done`, { updatedAt: y.updatedAt })).code).toBe(409);
  expect((await x.call(noi, 'PUT', `/pttt/cases/${y.id}`, input(y, { startAt: '2026-10-05' }))).code).toBe(200); y = await get(noi, y.id); expect(y.peopleTotal).toBe(125_000); expect((await x.call(noi, 'POST', `/pttt/cases/${y.id}/done`, { updatedAt: y.updatedAt })).code).toBe(200);
});
