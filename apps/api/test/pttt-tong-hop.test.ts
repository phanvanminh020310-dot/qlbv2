import ExcelJS from 'exceljs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { PtttBlock, PtttRuleItem, PtttSheetImport } from '@qlbs/contracts';
import * as t from '../src/db/schema/index.ts';
import { nameKey } from '../src/pttt/summary.ts';
import { PASSWORD_HASH as passwordHash, setup, type Jar } from './helpers.ts';

let x: Awaited<ReturnType<typeof setup>>, noi: Jar, duoc: Jar, khth: Jar;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', HEADS = ['Khoa', 'Tháng', 'Nhóm kỹ thuật', 'Mã BN', 'Người bệnh', 'Dịch vụ', 'Tiền chia', 'Khoa chính', 'Khoa phối hợp', 'Cách chia', 'Tư vấn', 'Phẫu thuật, thủ thuật chính', 'Phụ phẫu thuật, thủ thuật', 'Gây mê chính, chính phối hợp', 'Phụ gây mê, phụ 1', 'KTV dụng cụ, phụ 2'];
const file = async (rows: (string | number | null)[][], heads = HEADS) => { const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('SoLieu'); ws.addRow(heads); for (const r of rows) ws.addRow(r); return Buffer.from(await wb.xlsx.writeBuffer()); };
const send = async (who: Jar, data: Buffer, save: 0 | 1) => { const r = await x.app.inject({ method: 'POST', url: `/api/pttt/sheets/import?save=${save}`, cookies: who, headers: { 'content-type': XLSX }, payload: data }); return { code: r.statusCode, body: r.json() as PtttSheetImport }; };
const sums = async (who: Jar, q: string) => (await x.call(who, 'GET', `/pttt/summary?${q}`)).body.blocks as PtttBlock[];
const MOT = ['Khoa Nội', '9/2026', 'Siêu âm', 'BN1', 'Người bệnh A', 'Siêu âm thử', 1_000_000, null, null, null, null, 'Nguyễn Thị Hoa', 'lê  VĂN tuý'], HAI = ['Khoa Nội', '2026-09', 'Mổ yêu cầu', 'BN2', 'Người bệnh B', 'Mổ thử', '2.000.000', null, 'Khoa Dược', 'Từng vị trí', null, 'Nguyễn Thị Hoa', 'Trần Trùng', 'Phạm Dược', null, 'Người Lạ'], QUY = ['Khoa Nội', '09/2026', 'Xông gội', 'BN3', 'Người bệnh C', 'Xông thử', 100_000, null, null, 'Chuyển quỹ khoa'];

beforeAll(async () => {
  x = await setup(); const l = [[61, 'noi1', 1, 'Nguyễn Thị Hoa'], [62, 'noi2', 1, 'Lê Văn Túy'], [63, 'noi3', 1, 'Trần Trùng'], [64, 'duoc1', 2, 'Phạm Dược'], [65, 'duoc2', 2, 'Trần Trùng'], [68, 'khth1', 2, 'Kế Hoạch']] as const;
  await x.db.insert(t.people).values(l.map(([id, , unitId, fullName]) => ({ id, fullName, unitId, staffCode: `M${id}` }))); await x.db.insert(t.accounts).values(l.map(([personId, username]) => ({ personId, username, passwordHash })));
  for (const n of [61, 64]) await x.give(n, 'PTTT_KHOA', 'HOME'); await x.give(68, 'PTTT_KHTH'); const g = async (u: string) => (await x.login(u)).cookie; noi = await g('noi1'); duoc = await g('duoc1'); khth = await g('khth1');
});
afterAll(() => x.close());

it('so tên: bỏ qua hoa thường, khoảng trắng, chỗ đặt dấu nhưng không bỏ dấu', () => {
  expect(nameKey(' Đỗ  HOÀ ')).toBe(nameKey('đỗ hòa')); expect(nameKey('Nguyễn Thuỷ')).toBe(nameKey('Nguyễn Thủy')); expect(nameKey('Hoa')).not.toBe(nameKey('Hoà')); expect(nameKey('Trần Thị Mơ')).not.toBe(nameKey('Trần Thị Mở')); expect(nameKey('Đan')).not.toBe(nameKey('Dan'));
});
it('đọc thử rồi lưu: tính theo tỷ lệ mới, gắn đúng người, tên trùng thì theo khoa của vị trí', async () => {
  const data = await file([MOT, HAI, QUY]), a = await send(noi, data, 0); expect(a.code, JSON.stringify(a.body)).toBe(200); expect(a.body.blocks).toEqual([{ unit: 'Khoa Nội', month: '2026-09', rows: 3, base: 3_100_000, replace: false, stop: '' }]);
  expect(a.body.matched).toEqual([{ name: 'Trần Trùng', unit: 'Khoa Nội', count: 1 }]); expect(a.body.unknown).toEqual([{ name: 'Người Lạ', count: 1, why: 'Không có trong danh sách nhân sự' }]); expect(await sums(noi, 'from=2026-09')).toEqual([]);
  expect((await send(noi, data, 1)).body.message).toBe('Đã lưu 3 ca của 1 bảng khoa, tháng'); const [y] = await sums(noi, 'from=2026-09'); expect(y).toMatchObject({ unit: 'Khoa Nội', rows: 3, cases: 0, base: 3_100_000, official: false, groups: ['Siêu âm', 'Mổ yêu cầu', 'Xông gội'] });
  expect(y!.people).toEqual([
    { name: 'Nguyễn Thị Hoa', staffCode: 'M61', unit: 'Khoa Nội', known: true, total: 410_000, by: [150_000, 260_000, 0] }, { name: 'Phạm Dược', staffCode: 'M64', unit: 'Khoa Dược', known: true, total: 100_000, by: [0, 100_000, 0] },
    { name: 'Trần Trùng', staffCode: 'M63', unit: 'Khoa Nội', known: true, total: 60_000, by: [0, 60_000, 0] }, { name: 'Lê Văn Túy', staffCode: 'M62', unit: 'Khoa Nội', known: true, total: 50_000, by: [50_000, 0, 0] }, { name: 'Người Lạ', staffCode: '', unit: '', known: false, total: 20_000, by: [0, 20_000, 0] }]);
  expect([y!.unnamedBy, y!.fundBy, y!.funds]).toEqual([[50_000, 60_000, 0], [50_000, 100_000, 30_000], [{ name: 'Khoa Nội', amount: 140_000 }, { name: 'Khoa Dược', amount: 40_000 }]]);
  // Chia hết 100%: người có tên, chưa ghi tên, quỹ khoa và phần ngoài khối điều trị.
  expect(y!.named + y!.unnamed + [...y!.funds, ...y!.outer].reduce((n, z) => n + z.amount, 0)).toBe(y!.base);
});
it('nhập lại thì thay, còn dòng lỗi thì không ghi gì', async () => {
  const r = await send(noi, await file([MOT, ['Khoa Không Có', '9/2026', 'A', '', '', '', 1], ['Khoa Nội', '13/2026', 'A', '', '', '', 1], ['Khoa Nội', '9/2026', 'A', '', '', '', 0], [...HAI.slice(0, 8), null, ...HAI.slice(9)]]), 0); expect(r.body.errors.map((e) => e.row)).toEqual([3, 4, 5, 6]); expect(r.body.blocks[0]!.replace).toBe(true);
  expect((await send(noi, await file([MOT, ['Khoa Nội', 'x', 'A', '', '', '', 1]]), 1)).code).toBe(400); expect((await sums(noi, 'from=2026-09'))[0]!.rows).toBe(3); expect((await send(noi, await file([MOT]), 1)).code).toBe(200); expect((await sums(noi, 'from=2026-09'))[0]).toMatchObject({ rows: 1, base: 1_000_000, groups: ['Siêu âm'] });
  expect((await send(noi, await file([MOT], HEADS.slice(1)), 0)).code).toBe(400); expect((await send(noi, Buffer.from('không phải excel'), 0)).code).toBe(400);
});
it('phạm vi: chỉ nhập và xem khoa mình, quản lý xem hết nhưng không nhập', async () => {
  expect((await send(duoc, await file([MOT]), 1)).code).toBe(403); expect((await send(khth, await file([MOT]), 1)).code).toBe(403); expect((await send(duoc, await file([['Khoa Dược', '10/2026', 'Tư vấn thuốc', '', '', '', 500_000, null, null, null, null, 'Phạm Dược']]), 1)).code).toBe(200);
  expect((await sums(duoc, 'from=2026-09&to=2026-10')).map((y) => y.unit)).toEqual(['Khoa Dược']); expect((await sums(khth, 'from=2026-10&to=2026-09')).map((y) => [y.month, y.unit, y.canEdit])).toEqual([['2026-09', 'Khoa Nội', false], ['2026-10', 'Khoa Dược', false]]); expect(await sums(khth, 'from=2026-09&to=2026-10&unitId=2')).toHaveLength(1);
});
it('Excel: trang tổng hợp và mỗi khoa mỗi tháng một trang, chỉ có cột kỹ thuật khoa liệt kê', async () => {
  const r = await x.app.inject({ method: 'GET', url: '/api/pttt/summary/xlsx?from=2026-09&to=2026-10', cookies: khth }); expect(r.statusCode).toBe(200); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.rawPayload as unknown as ArrayBuffer); expect(wb.worksheets).toHaveLength(3); expect(wb.worksheets[0]!.name).toBe('Tổng hợp');
  const all = (i: number) => { const l: unknown[][] = []; wb.worksheets[i]!.eachRow((w) => { l.push((w.values as unknown[]).slice(1)); }); return l; }, noiSheet = all(1); expect(noiSheet).toContainEqual(['TT', 'Họ tên', 'Tổng', 'Siêu âm']); expect(noiSheet).toContainEqual([1, 'Nguyễn Thị Hoa', 150_000, 150_000]); expect(noiSheet.at(-1)).toEqual(['Cộng', , 300_000, 300_000].map((v) => v)); expect(JSON.stringify(noiSheet)).toContain('tạm tính'); expect(JSON.stringify(noiSheet)).not.toContain('Trước');
});
it('sửa tỷ lệ thì bảng tính lại; phiếu hoàn tất vào cùng bảng; xoá được số liệu đã nhập', async () => {
  const rule = ((await x.call(khth, 'GET', '/pttt/rules')).body as PtttRuleItem[])[0]!, config = structuredClone(rule.config); config.yeuCau.one.people = [5, 16, 4]; expect((await x.call(khth, 'PUT', `/pttt/rules/${rule.id}`, { name: rule.name, fromDay: rule.fromDay, basis: rule.basis, official: false, config, updatedAt: rule.updatedAt })).code).toBe(200); expect((await sums(noi, 'from=2026-09'))[0]!.people[0]!.total).toBe(160_000);
  const s = (await x.call(khth, 'POST', '/pttt/services', { hh: 'H1', code: 'K1', name: 'Kỹ thuật lập phiếu', groupName: 'DVKT 1 khoa', klass: '', request: 1_000_000, hospital: 0, fromDay: '2026-01-01' })).body.id, id = (await x.call(noi, 'POST', '/pttt/cases', { kcb: 'K1', patient: 'Người bệnh D', unitId: 1, deptCount: 1, startAt: '2026-09-30T23:00', mode: 'YEU_CAU', serviceId: s, cost: 0, paid: 'TU_TRA', members: [61, 62, 63].map((personId, position) => ({ position, personId })) })).body.id;
  expect((await sums(noi, 'from=2026-09'))[0]!.cases).toBe(0); const { updatedAt } = (await x.call(noi, 'GET', `/pttt/cases/${id}`)).body; expect((await x.call(noi, 'POST', `/pttt/cases/${id}/done`, { updatedAt })).code).toBe(200);
  const [y] = await sums(noi, 'from=2026-09'); expect(y).toMatchObject({ rows: 1, cases: 1, base: 2_000_000, groups: ['Siêu âm', 'Kỹ thuật lập phiếu'] }); expect(y!.people.find((p) => p.staffCode === 'M61')!.by).toEqual([160_000, 50_000]);
  expect((await x.call(duoc, 'DELETE', `/pttt/sheets/${y!.sheetId}`)).code).toBe(403); expect((await x.call(noi, 'DELETE', `/pttt/sheets/${y!.sheetId}`)).code).toBe(200); expect((await sums(noi, 'from=2026-09'))[0]).toMatchObject({ rows: 0, cases: 1, sheetId: null });
});
it('tên trùng: theo khoa của vị trí, theo mã ghi trong ngoặc, không đủ căn cứ thì để theo tên', async () => {
  await x.db.insert(t.people).values([[71, 1, 'Đỗ Cùng'], [72, 1, 'Đỗ Cùng'], [73, 2, 'Đỗ Cùng']].map(([id, unitId, fullName]) => ({ id: id as number, unitId: unitId as number, fullName: fullName as string, staffCode: `M${id}` })));
  const row = (a: string, b: string, c: string | null = null) => ['Khoa Nội', '12/2026', 'Mổ yêu cầu', '', '', '', 1_000_000, null, 'Khoa Dược', null, null, a, b, c], data = await file([row('Trần Trùng', 'Đỗ Cùng', 'Trần Trùng'), row('Trần Trùng (m65)', 'Đỗ Cùng (M72)', 'Đỗ Cùng'), row('Đỗ Cùng (M71)', 'Trần Trùng (M61)')]);
  const { body } = await send(noi, data, 1); expect(body.matched).toEqual([{ name: 'Đỗ Cùng', unit: 'Khoa Dược', count: 1 }, { name: 'Trần Trùng', unit: 'Khoa Nội', count: 1 }, { name: 'Trần Trùng', unit: 'Khoa Dược', count: 1 }]);
  expect(body.unknown).toEqual([{ name: 'Đỗ Cùng', count: 1, why: 'Có 3 người cùng tên' }, { name: 'Trần Trùng (M61)', count: 1, why: 'Không có người tên này mang mã "M61"' }]);
  const [y] = await sums(noi, 'from=2026-12'); expect(y!.people.map((p) => p.name).sort()).toEqual(['Trần Trùng (Khoa Nội)', 'Trần Trùng (Khoa Dược)', 'Đỗ Cùng (Khoa Nội, M71)', 'Đỗ Cùng (Khoa Nội, M72)', 'Đỗ Cùng (Khoa Dược)', 'Đỗ Cùng (chưa khớp nhân sự)', 'Trần Trùng (M61)'].sort());
});
it('tệp mẫu tải về nhập lại được', async () => {
  const r = await x.app.inject({ method: 'GET', url: '/api/pttt/sheets/template', cookies: noi }), wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.rawPayload as unknown as ArrayBuffer); expect((wb.worksheets[0]!.getRow(1).values as string[]).slice(1)).toEqual(HEADS); wb.worksheets[0]!.addRow(MOT); expect((await send(noi, Buffer.from(await wb.xlsx.writeBuffer()), 0)).body.errors).toEqual([]);
});
