import { readFileSync } from 'node:fs';
import { like, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { PtttRuleItem } from '@qlbs/contracts';
import { parseGroup } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { PASSWORD_HASH as passwordHash, setup, type Jar } from './helpers.ts';

let x: Awaited<ReturnType<typeof setup>>, boss: Jar, noi: Jar, duoc: Jar, la: Jar, khth: Jar, sv = 0, pack = 0, no = 0;
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40)]), XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const team = (...ids: (number | null)[]) => ids.map((personId, position) => ({ position, personId }));
const form = (p: object = {}) => ({ kcb: `KCB${++no}`, patient: 'Nguyễn Văn Thử', birth: '1980', gender: 'Nam', unitId: 1, deptCount: 1, startAt: '2026-08-10T08:00', mode: 'YEU_CAU', serviceId: sv, cost: 200_000, paid: 'TU_TRA', members: team(61, 62, 63), ...p });
const make = async (who: Jar, p: object = {}) => { const r = await x.call(who, 'POST', '/pttt/cases', form(p)); expect(r.code, r.text).toBe(201); return r.body.id as number; };
const get = async (who: Jar, id: number) => (await x.call(who, 'GET', `/pttt/cases/${id}`)).body;
const move = async (who: Jar, id: number, what: 'done' | 'reopen', more: object = {}) => x.call(who, 'POST', `/pttt/cases/${id}/${what}`, { updatedAt: (await get(who, id)).updatedAt, ...more });
const send = (url: string, who: Jar, data: Buffer, type = 'application/octet-stream') => x.app.inject({ method: 'POST', url: `/api${url}`, cookies: who, headers: { 'content-type': type }, payload: data });
const service = async (p: object = {}) => { const r = await x.call(khth, 'POST', '/pttt/services', { hh: `H${++no}`, code: `PT${no}`, name: 'Phẫu thuật thử', groupName: 'DVKT 1 khoa', klass: 'P1', request: 1_200_000, hospital: 500_000, fromDay: '2026-01-01', ...p }); expect(r.code, r.text).toBe(201); return r.body.id as number; };

beforeAll(async () => {
  x = await setup(); await x.db.insert(t.units).values({ id: 3, code: 'LA', name: 'Khoa Lạ' });
  const l = [[61, 'noi1', 1], [62, 'noi2', 1], [63, 'noi3', 1], [64, 'duoc1', 2], [65, 'duoc2', 2], [66, 'duoc3', 2], [67, 'la1', 3], [68, 'khth1', 3]] as const;
  await x.db.insert(t.people).values(l.map(([id, u, unitId]) => ({ id, fullName: `Người ${u}`, unitId, staffCode: `M${id}` }))); await x.db.insert(t.accounts).values(l.map(([personId, username]) => ({ personId, username, passwordHash })));
  for (const n of [61, 64, 67]) await x.give(n, 'PTTT_KHOA', 'HOME'); await x.give(68, 'PTTT_KHTH'); const g = async (u: string) => (await x.login(u)).cookie;
  boss = await g('quantri'); noi = await g('noi1'); duoc = await g('duoc1'); la = await g('la1'); khth = await g('khth1'); sv = await service(); pack = await service({ groupName: 'Gói' });
});
afterAll(() => x.close());

it('lập, hoàn tất, mở lại, xoá; tiền do máy chủ tính', async () => {
  const id = await make(noi, { base: 99_000_000 }); let y = await get(noi, id);
  expect([y.state, y.price, y.base, y.peopleTotal, y.fundTotal, y.klass]).toEqual(['NHAP', 1_200_000, 1_000_000, 250_000, 50_000, 'P1']); expect(y.members.map((m: { amount: number }) => m.amount)).toEqual([50_000, 150_000, 50_000]); expect(y.funds).toEqual([{ side: 0, unit: 'Khoa Nội', percent: 5, amount: 50_000 }]); expect(y.rule.name).toContain('trước 11/12/2026');
  expect((await move(noi, id, 'done')).code).toBe(200); y = await get(noi, id); expect([y.state, y.can.edit, y.can.reopen]).toEqual(['HOAN_TAT', false, true]);
  expect((await x.call(noi, 'PUT', `/pttt/cases/${id}`, { ...form(), updatedAt: y.updatedAt })).code).toBe(409); expect((await x.call(noi, 'DELETE', `/pttt/cases/${id}?updatedAt=${y.updatedAt}`)).code).toBe(409);
  expect((await move(noi, id, 'reopen')).body.fields).toHaveProperty('reason'); expect((await move(noi, id, 'reopen', { reason: 'Nhập nhầm giờ' })).code).toBe(200);
  const h = (await x.call(noi, 'GET', `/talk/pttt/${id}/history`)).body as { action: string; text: string }[]; expect(h.map((z) => z.action)).toEqual(['REOPEN', 'COMPLETE', 'CREATE']); expect(h[0]!.text).toContain('Nhập nhầm giờ');
  expect((await x.call(noi, 'DELETE', `/pttt/cases/${id}?updatedAt=${(await get(noi, id)).updatedAt}`)).code).toBe(200); expect((await x.call(noi, 'GET', `/pttt/cases/${id}`)).code).toBe(404);
});
it('danh sách: lọc tháng, tìm không dấu, cộng tiền, giá trị cột', async () => {
  const a = await make(noi, { startAt: '2025-12-31T23:30', patient: 'Lê Thị Ánh' }), b = await make(noi, { startAt: '2026-01-01T00:10', patient: 'Lê Thị Ánh' }), list = async (q: string) => (await x.call(noi, 'GET', `/pttt/cases?${q}`)).body;
  expect((await list('month=2025-12&q=le+anh')).items.map((z: { id: number }) => z.id)).toEqual([a]); const l = await list('month=2026-01'); expect(l.items.map((z: { id: number }) => z.id)).toEqual([b]); expect(l.sums).toEqual({ peopleTotal: 250_000, fundTotal: 50_000, allowanceTotal: 215_000 });
  expect((await x.call(noi, 'GET', '/pttt/cases/values?col=unit&month=2026-01')).body.items).toEqual([{ value: 'Khoa Nội', count: 1 }]); expect((await list(`month=2026-01&filter=${encodeURIComponent(JSON.stringify({ mode: { in: ['GOI'] } }))}`)).total).toBe(0);
});
it('hai người sửa cùng lúc: người sau bị chặn', async () => {
  const id = await make(noi), y = form(), { updatedAt } = await get(noi, id); await new Promise((ok) => setTimeout(ok, 5)); expect((await x.call(noi, 'PUT', `/pttt/cases/${id}`, { ...y, updatedAt })).code).toBe(200);
  expect((await x.call(noi, 'PUT', `/pttt/cases/${id}`, { ...y, updatedAt })).code).toBe(409); expect((await x.call(noi, 'PUT', `/pttt/cases/${id}`, y)).code).toBe(400); expect((await x.call(noi, 'POST', `/pttt/cases/${id}/done`, { updatedAt })).code).toBe(409);
});
it('phạm vi khoa: phối hợp chỉ xem, khoa khác không thấy, KHTH thấy hết nhưng không lập', async () => {
  const two = await service({ groupName: 'DVKT 2 khoa' }), id = await make(noi, { serviceId: two, deptCount: 2, partnerUnitId: 2, members: team(61, 62, 63, 64, 65, 66) }), y = await get(duoc, id);
  expect(y.can).toEqual({ edit: false, reopen: false, approve: false, giveBack: false }); expect(y.members).toHaveLength(6); expect(y.funds.map((f: { unit: string; amount: number }) => [f.unit, f.amount])).toEqual([['Khoa Nội', 30_000], ['Khoa Dược', 20_000]]); expect((await move(duoc, id, 'done')).code).toBe(403);
  for (const path of [`/pttt/cases/${id}`, `/talk/pttt/${id}`, `/pttt/cases/${id}/proof`]) expect((await x.call(la, 'GET', path)).code, path).toBe(404); expect((await x.call(la, 'GET', '/pttt/cases')).body.total).toBe(0); expect((await get(khth, id)).id).toBe(id);
  expect((await x.call(khth, 'POST', '/pttt/cases', form())).code).toBe(403); expect((await x.call(noi, 'POST', '/pttt/cases', form({ unitId: 2 }))).body.fields).toHaveProperty('unitId'); expect((await x.call(noi, 'POST', '/pttt/services', {})).code).toBe(403); expect((await x.call(noi, 'DELETE', '/pttt/rules/1')).code).toBe(403);
  const plain = (await x.login('duocsi')).cookie; expect((await x.call(plain, 'GET', '/pttt/cases')).code).toBe(403); expect((await x.call({}, 'GET', '/pttt/cases')).code).toBe(401); expect((await move(noi, id, 'done')).code).toBe(200);
});
it('chống trùng toàn viện, kể cả khoa khác', async () => {
  const kcb = 'TRUNG 01'; await make(noi, { kcb, mode: 'GOI', serviceId: pack, base: 500_000 }); const again = await x.call(la, 'POST', '/pttt/cases', form({ kcb: ' trùng  01', mode: 'GOI', serviceId: pack, unitId: 3, base: 1 })); expect(again.code).toBe(400); expect(again.body.fields.kcb).toContain('trọn gói');
  expect((await x.call(la, 'POST', '/pttt/cases', form({ kcb, unitId: 3, patient: 'Người Khác', startAt: '2026-08-11T08:00' }))).body.fields).toHaveProperty('patient');
  const race = await Promise.all([1, 2].map(() => x.call(noi, 'POST', '/pttt/cases', form({ kcb: 'DUA', mode: 'GOI', serviceId: pack, base: 1000 })))); expect(race.map((r) => r.code).sort()).toEqual([201, 400]);
});
it('trọn gói cần đúng ảnh; đổi số tiền thì phải gắn lại', async () => {
  const y = form({ mode: 'GOI', serviceId: pack, base: 500_000, cost: null }), id = (await x.call(noi, 'POST', '/pttt/cases', y)).body.id as number; expect((await move(noi, id, 'done')).body.fields).toHaveProperty('proof');
  expect((await send(`/pttt/cases/${id}/proof`, noi, Buffer.from('<svg onload=1>'))).statusCode).toBe(400); expect((await send(`/pttt/cases/${id}/proof`, la, PNG)).statusCode).toBe(404); expect((await send(`/pttt/cases/${id}/proof`, noi, PNG)).statusCode).toBe(201);
  const img = await x.app.inject({ method: 'GET', url: `/api/pttt/cases/${id}/proof`, cookies: noi }); expect(img.headers['content-type']).toBe('image/png'); expect(img.rawPayload.equals(PNG)).toBe(true); expect((await x.call(noi, 'GET', `/talk/pttt/${id}`)).body.files).toEqual([]);
  expect((await x.call(noi, 'PUT', `/pttt/cases/${id}`, { ...y, base: 600_000, updatedAt: (await get(noi, id)).updatedAt })).code).toBe(200); expect((await get(noi, id)).proof).toEqual({ amount: 500_000, fits: false }); expect((await move(noi, id, 'done')).body.fields).toHaveProperty('proof');
  expect((await send(`/pttt/cases/${id}/proof`, noi, PNG)).statusCode).toBe(201); expect((await move(noi, id, 'done')).code).toBe(200); expect((await get(noi, id)).peopleTotal).toBe(114_000); expect((await send(`/pttt/cases/${id}/proof`, noi, PNG)).statusCode).toBe(409);
});
it('phụ cấp: máy chủ tính theo loại, bỏ qua số tiền gửi lên; ca chia tiền tự có phụ cấp', async () => {
  const id = await make(noi, { mode: 'PHU_CAP', members: [{ position: 20, personId: 62, amount: 9_000_000 }] }), y = await get(noi, id); expect([y.base, y.peopleTotal, y.fundTotal, y.cost, y.allowanceTotal]).toEqual([0, 125_000, 0, null, 0]); expect((await move(noi, id, 'done')).code).toBe(200);
  const a = await get(noi, await make(noi, { method: 'QUY', members: [{ position: 1, personId: 62 }] })); expect([a.peopleTotal, a.fundTotal, a.allowanceTotal]).toEqual([0, 300_000, 125_000]); expect((await move(noi, a.id, 'done')).code).toBe(200);
  // Danh mục chưa có loại PT/TT thì không lập được phiếu phụ cấp, dù phiếu tự ghi loại; phiếu luôn lấy loại của danh mục.
  const ask = async (p: object) => x.call(noi, 'POST', '/pttt/cases', { kcb: 'PC1', patient: 'Người Bệnh Loại', unitId: 1, deptCount: 1, startAt: '2026-12-05', mode: 'PHU_CAP', members: [{ position: 20, personId: 62 }], ...p });
  expect((await ask({ serviceId: await service({ klass: '' }), klass: 'PDB' })).body.fields).toHaveProperty('mode'); const own = await ask({ serviceId: await service({ klass: 'T3' }), klass: 'PDB' }); expect(own.code, own.text).toBe(201); expect((await get(noi, own.body.id)).klass).toBe('T3');
});
it('phiếu tiền giường: tự có số phiếu, chỉ cần ngày, vào quỹ khoa và quỹ bệnh viện; đổi mục thì phải tính lại', async () => {
  const bed = await service({ groupName: 'Mục I', klass: '', request: 0, hospital: 300_000 }), body = { mode: 'KHOAN', serviceId: bed, startAt: '2026-08-10', qty: 5, cost: 500_000, item: 'Tiền giường khối nội', members: [] }, id = await make(noi, body), y = await get(noi, id);
  expect([y.section, y.item, y.timed, y.unitPrice, y.price, y.base, y.fundTotal, y.peopleTotal]).toEqual(['I', 'Tiền giường khối nội', false, 300_000, 1_500_000, 1_000_000, 200_000, 0]); expect(y.ref).toMatch(/^PT\d{6}$/); expect(y.outer).toEqual([{ name: 'Quỹ bệnh viện', percent: 0, amount: 0, hospital: true }]);
  const over = await make(noi, { ...body, item: 'lạ' }); expect((await get(noi, over)).base).toBe(0); expect((await move(noi, over, 'done')).body.fields).toHaveProperty('item'); expect((await x.call(noi, 'POST', '/pttt/cases', form({ mode: 'KHOAN' }))).body.fields).toHaveProperty('serviceId');
  const s = (await x.call(khth, 'GET', `/pttt/services/${bed}`)).body, { id: _i, prices: _p, ...rest } = s; expect([s.section, s.depts, s.groupName]).toEqual(['I', null, 'Mục I']); expect((await x.call(khth, 'PUT', `/pttt/services/${bed}`, { ...rest, section: '3.5', depts: 1, fromDay: '2026-01-01' })).code).toBe(200); expect((await x.call(khth, 'GET', `/pttt/services/${bed}`)).body.groupName).toBe('Mục 3.5, DVKT 1 khoa');
  expect((await move(noi, id, 'done')).code).toBe(409); const again = await x.call(noi, 'PUT', `/pttt/cases/${id}`, { ...form(body), updatedAt: y.updatedAt }); expect(again.code).toBe(200); const z = await get(noi, id); expect([z.ref, z.base, z.fundTotal, z.outer[0].amount]).toEqual([y.ref, 1_500_000, 525_000, 975_000]); expect((await move(noi, id, 'done')).code).toBe(200);
});
it('bản cập nhật tách cột Nhóm cũ giống hàm parseGroup', async () => {
  const l = ['Mục I', 'Mục 3.5', 'Mục 3.10', 'DVKT 1 khoa', 'DVKT 2 khoa TH', 'Mục 3.5, DVKT 1 khoa', 'DVKT 2 khoa - Mục I', 'Ko chia kích cầu', 'Không chia', 'Xe chuyển bệnh', 'Gói', 'Mục in ấn', '']; await x.db.insert(t.ptttServices).values(l.map((groupName, i) => ({ hh: `CU${i}`, code: `CU${i}`, name: 'Cũ', groupName })));
  await x.db.execute(sql.raw(readFileSync(new URL('../drizzle/0017_muc_va_phu_cap.sql', import.meta.url), 'utf8').split('--> statement-breakpoint').at(-1)!)); const rows = await x.db.select().from(t.ptttServices).where(like(t.ptttServices.hh, 'CU%'));
  for (const r of rows) expect({ section: r.section, depts: r.depts }, r.groupName).toEqual(parseGroup(r.groupName)); expect(rows).toHaveLength(l.length);
});
it('giá theo ngày: phiếu cũ giữ giá cũ, nháp phải tính lại', async () => {
  const s = await service(), a = await make(noi, { serviceId: s }), b = await make(noi, { serviceId: s }), old = form({ serviceId: s, startAt: '2026-07-31T08:00' }), one = (await x.call(khth, 'GET', `/pttt/services/${s}`)).body; expect((await move(noi, a, 'done')).code).toBe(200);
  const { id: _i, prices: _p, ...rest } = one; expect((await x.call(khth, 'PUT', `/pttt/services/${s}`, { ...rest, request: 2_200_000, fromDay: '2026-08-01' })).code).toBe(200); expect((await x.call(khth, 'GET', `/pttt/services/${s}`)).body.prices).toHaveLength(2);
  expect((await get(noi, a)).base).toBe(1_000_000); expect((await move(noi, b, 'done')).body.message).toContain('vừa thay đổi'); expect((await x.call(noi, 'PUT', `/pttt/cases/${b}`, { ...form({ serviceId: s }), updatedAt: (await get(noi, b)).updatedAt })).code).toBe(200); expect((await get(noi, b)).base).toBe(2_000_000); expect((await move(noi, b, 'done')).code).toBe(200);
  const c = (await x.call(noi, 'POST', '/pttt/cases', old)).body.id; expect((await get(noi, c)).base).toBe(1_000_000); const n = (await x.call(noi, 'GET', `/pttt/services/names?id=${s}&day=2026-07-31`)).body; expect(n[0].request).toBe(1_200_000); expect((await x.call(khth, 'PUT', `/pttt/services/${s}`, { ...rest, fromDay: '2026-08-01' })).code).toBe(409);
});
it('nhập danh mục từ Excel: thử trước, còn lỗi thì không ghi gì', async () => {
  const book = async (rows: unknown[][], kinds?: unknown[][]) => { const wb = new ExcelJS.Workbook(); wb.addWorksheet('DanhMuc').addRows([['Mã HH', 'Mã DV', 'Tên dịch vụ', 'Giá yêu cầu', 'Viện phí', 'Nhóm'], ...rows]); if (kinds) wb.addWorksheet('LoaiPTTT').addRows([['Mã HH', 'Loại PT/TT', 'Chờ KHTH xác nhận'], ...kinds]); return Buffer.from(await wb.xlsx.writeBuffer()); };
  const go = async (data: Buffer, save: number, who = khth) => { const r = await send(`/pttt/services/import?save=${save}&day=2026-02-01`, who, data, XLSX); return { code: r.statusCode, body: r.json() }; }, bad = await book([['N1', 'A', 'Kỹ thuật A', '1.5', 0, ''], ['N2', 'B', 'Kỹ thuật B', 100, 0, ''], ['N2', 'B', 'Lặp', 100, 0, '']]), n = await x.count('pttt_services');
  expect((await go(bad, 0)).body.errors.map((e: { row: number }) => e.row)).toEqual([2, 4]); expect((await go(bad, 1)).code).toBe(400); const ok = await book([['N1', 'A', 'Kỹ thuật A', '1.500.000', 0, 'DVKT 1 khoa'], ['N2', 'B', 'Kỹ thuật B', 100, 0, '']], [['N1', 'Thủ thuật loại 2', '']]);
  expect((await go(ok, 0)).body).toMatchObject({ add: 2, price: 0, info: 0 }); expect(await x.count('pttt_services')).toBe(n); expect((await go(ok, 1, noi)).code).toBe(403); expect((await go(ok, 1)).code).toBe(200); expect((await go(ok, 0)).body).toMatchObject({ add: 0, same: 2 });
  const l = (await x.call(khth, 'GET', '/pttt/services?q=ky+thuat+a')).body; expect(l.items[0]).toMatchObject({ hh: 'N1', klass: 'T2', request: 1_500_000 }); expect((await x.call(khth, 'GET', '/pttt/services?q=ky+thuat+a&day=2026-01-31')).body.items[0].request).toBe(0);
});
it('bộ tỷ lệ: đã dùng thì không sửa, không chèn ngược; xoá bộ nhầm thì nháp phải tính lại', async () => {
  const all = async () => (await x.call(khth, 'GET', '/pttt/rules')).body as PtttRuleItem[], [now, first] = await all(), body = (p: object = {}) => ({ name: 'Bộ thử', fromDay: '2027-01-01', config: now!.config, ...p }); expect(first!.used).toBeGreaterThan(0);
  expect((await x.call(khth, 'PUT', `/pttt/rules/${first!.id}`, body({ fromDay: first!.fromDay }))).code).toBe(409); expect((await x.call(khth, 'POST', '/pttt/rules', body({ fromDay: '2026-08-01' }))).body.fields).toHaveProperty('fromDay'); expect((await x.call(khth, 'DELETE', `/pttt/rules/${first!.id}`)).code).toBe(409);
  const wrong = structuredClone(now!.config); wrong.goi.one.people[0] = 4; expect((await x.call(khth, 'POST', '/pttt/rules', body({ config: wrong }))).body.fields.config).toContain('101%');
  const config = structuredClone(now!.config); config.yeuCau.one.people = [6, 14, 5]; const r = await x.call(khth, 'POST', '/pttt/rules', body({ config })); expect(r.code).toBe(201); expect((await x.call(khth, 'POST', '/pttt/rules', body())).code).toBe(409);
  const id = await make(noi, { startAt: '2027-01-02T08:00' }); expect((await get(noi, id)).members[0].amount).toBe(60_000); config.yeuCau.one.people = [7, 13, 5]; expect((await x.call(khth, 'PUT', `/pttt/rules/${r.body.id}`, body({ config }))).code).toBe(200); expect((await move(noi, id, 'done')).body.message).toContain('vừa thay đổi');
  expect((await x.call(khth, 'DELETE', `/pttt/rules/${r.body.id}`)).code).toBe(200); expect((await get(noi, id)).rule.name).toBe(now!.name); expect((await move(noi, id, 'done')).code).toBe(409); expect((await all()).map((z) => z.id)).toEqual([now!.id, first!.id]);
});
it('vai trò cũ không tự có quyền PT/TT, quản trị cao nhất có đủ', async () => { const head = (await x.login('truongkhoa')).cookie; expect((await x.call(head, 'GET', '/pttt/cases')).code).toBe(403); expect((await x.call(boss, 'GET', '/pttt/cases')).code).toBe(200); });
