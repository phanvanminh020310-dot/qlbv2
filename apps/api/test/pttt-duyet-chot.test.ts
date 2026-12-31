import ExcelJS from 'exceljs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { PtttBlock, PtttPay, PtttReview, PtttRuleItem } from '@qlbs/contracts';
import { DEFAULT_ROLES } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { PASSWORD_HASH as passwordHash, setup, type Jar } from './helpers.ts';

/** Quyền giao lẻ từng việc như quản trị viên làm trên trang Nhân sự: không dựa vào vai trò nào. */
let x: Awaited<ReturnType<typeof setup>>, noi: Jar, duoc: Jar, duyet: Jar, duyetNoi: Jar, chi: Jar, chot: Jar, mo: Jar, sua: Jar, sv = 0, no = 0;
const HEADS = ['Khoa', 'Tháng', 'Nhóm kỹ thuật', 'Tiền chia', 'Tư vấn', 'Phẫu thuật, thủ thuật chính', 'Phụ phẫu thuật, thủ thuật'], M = '2026-09';
const nhap = async (who: Jar, rows: (string | number | null)[][], save = 1) => { const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('SoLieu'); ws.addRow(HEADS); for (const r of rows) ws.addRow(r); const r = await x.app.inject({ method: 'POST', url: `/api/pttt/sheets/import?save=${save}`, cookies: who, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, payload: Buffer.from(await wb.xlsx.writeBuffer()) }); return { code: r.statusCode, body: r.json() }; };
const get = async (who: Jar, id: number) => (await x.call(who, 'GET', `/pttt/cases/${id}`)).body, act = async (who: Jar, id: number, what: string, more: object = {}) => x.call(who, 'POST', `/pttt/cases/${id}/${what}`, { updatedAt: (await get(who, id)).updatedAt, ...more });
const make = async (p: object = {}, done = true) => { const r = await x.call(noi, 'POST', '/pttt/cases', { kcb: `K${++no}`, patient: 'Người bệnh thử', unitId: 1, deptCount: 1, startAt: `${M}-10T08:00`, mode: 'YEU_CAU', serviceId: sv, cost: 0, paid: 'TU_TRA', members: [61, 62, 63].map((personId, position) => ({ position, personId })), ...p }); expect(r.code, r.text).toBe(201); if (done) expect((await act(noi, r.body.id, 'done')).code).toBe(200); return r.body.id as number; };
const review = async (who: Jar, q = '') => (await x.call(who, 'GET', `/pttt/review?${q}`)).body as PtttReview, pay = async (who: Jar, month = M) => (await x.call(who, 'GET', `/pttt/pay?month=${month}`)).body as PtttPay, sums = async () => (await x.call(noi, 'GET', `/pttt/summary?from=${M}`)).body.blocks as PtttBlock[];
const ok = async (who: Jar, cases: number[], sheets: number[] = []) => x.call(who, 'POST', '/pttt/review/approve', { cases: await Promise.all(cases.map(async (id) => ({ id, updatedAt: (await get(noi, id)).updatedAt }))), sheets }), close = async (who: Jar, month = M) => x.call(who, 'POST', '/pttt/pay/close', { month, total: (await pay(chi, month)).totals.all });

beforeAll(async () => {
  x = await setup(); const l = [[61, 'noi1', 1], [62, 'noi2', 1], [63, 'noi3', 1], [64, 'duoc1', 2], [65, 'duyet', 2], [66, 'duyetnoi', 2], [67, 'chi', 2], [68, 'chot', 2], [69, 'mo', 2], [70, 'sua', 2]] as const;
  await x.db.insert(t.people).values(l.map(([id, u, unitId]) => ({ id, fullName: `Người ${u}`, unitId, staffCode: `M${id}` }))); await x.db.insert(t.accounts).values(l.map(([personId, username]) => ({ personId, username, passwordHash })));
  const boss = (await x.login('quantri')).cookie, give = async (id: number, permission: string, scope: string, unitIds: number[] = []) => { const r = await x.call(boss, 'POST', `/people/${id}/grants`, { roleId: null, permission, scope, unitIds, expiresOn: null, reason: 'Thử giao quyền' }); expect(r.code, r.text).toBeLessThan(300); };
  await give(61, 'pttt.entry', 'HOME'); await give(64, 'pttt.entry', 'HOME'); await give(65, 'pttt.review', 'ALL'); await give(66, 'pttt.review', 'UNITS', [1]); await give(67, 'pttt.pay', 'ALL'); await give(68, 'pttt.close', 'ALL'); await give(69, 'pttt.reopen', 'ALL'); await give(70, 'pttt.setup', 'ALL'); await give(70, 'pttt.view', 'ALL');
  expect((await x.call(boss, 'POST', '/people/67/grants', { roleId: null, permission: 'pttt.close', scope: 'HOME', unitIds: [], expiresOn: null, reason: 'Sai phạm vi' })).code).toBe(400);
  const g = async (u: string) => (await x.login(u)).cookie; noi = await g('noi1'); duoc = await g('duoc1'); duyet = await g('duyet'); duyetNoi = await g('duyetnoi'); chi = await g('chi'); chot = await g('chot'); mo = await g('mo'); sua = await g('sua');
  sv = (await x.call(sua, 'POST', '/pttt/services', { hh: 'H1', code: 'K1', name: 'Kỹ thuật thử', groupName: 'DVKT 1 khoa', klass: 'P1', request: 1_000_000, hospital: 0, fromDay: '2026-01-01' })).body.id;
});
afterAll(() => x.close());

it('không vai trò có sẵn nào của PT/TT kèm quyền duyệt, chi, chốt', () => {
  expect(DEFAULT_ROLES.filter((r) => r.code.startsWith('PTTT')).map((r) => [r.code, r.permissions])).toEqual([['PTTT_KHOA', ['pttt.view', 'pttt.entry']], ['PTTT_KHTH', ['pttt.view', 'pttt.setup']]]);
});
it('mỗi quyền đúng một việc', async () => {
  const id = await make({ startAt: '2026-08-10T08:00' }), can = async (who: Jar) => [(await x.call(who, 'GET', '/pttt/review')).code, (await x.call(who, 'GET', '/pttt/pay')).code, (await close(who, '2026-08')).code, (await x.call(who, 'POST', '/pttt/pay/open', { month: '2026-08', reason: 'Thử' })).code, (await x.call(who, 'POST', '/pttt/services', {})).code];
  expect(await can(noi)).toEqual([403, 403, 403, 403, 403]); expect(await can(duyet)).toEqual([200, 403, 403, 403, 403]); expect(await can(chi)).toEqual([403, 200, 403, 403, 403]); expect(await can(chot)).toEqual([403, 200, 409, 403, 403]); expect(await can(mo)).toEqual([403, 200, 403, 409, 403]); expect(await can(sua)).toEqual([403, 403, 403, 403, 400]);
  expect((await get(duyet, id)).can).toEqual({ edit: false, reopen: false, approve: true, giveBack: true }); expect((await get(noi, id)).can).toEqual({ edit: false, reopen: true, approve: false, giveBack: false }); expect((await x.call(duyet, 'POST', '/pttt/cases', {})).code).toBe(403);
});
it('duyệt theo phạm vi: chỉ khoa được giao', async () => {
  expect((await nhap(duoc, [['Khoa Dược', '8/2026', 'Tư vấn thuốc', 300_000, null, 'Người duoc1']])).code).toBe(200); const [sheet] = (await review(duyet)).sheets; expect(sheet).toMatchObject({ unit: 'Khoa Dược', state: 'HOAN_TAT', rows: 1, base: 300_000 });
  const l = await review(duyetNoi); expect([l.sheets.length, l.cases.length]).toEqual([0, 1]); expect((await ok(duyetNoi, [], [sheet!.id])).code).toBe(403); expect((await x.call(duyetNoi, 'POST', '/pttt/review/return', { kind: 'sheet', id: sheet!.id, reason: 'Thử' })).code).toBe(403); expect((await ok(duyetNoi, [l.cases[0]!.id])).code).toBe(200);
});
it('duyệt rồi khoa không sửa được; trả lại kèm lý do thì sửa được và có thông báo', async () => {
  const id = await make(); expect((await ok(duyet, [id])).body.message).toBe('Đã duyệt 1 phiếu'); expect((await ok(duyet, [id])).code).toBe(409); const y = await get(noi, id); expect([y.state, y.can.edit, y.can.reopen]).toEqual(['DA_DUYET', false, false]);
  for (const r of [await act(noi, id, 'reopen', { reason: 'Muốn sửa' }), await act(noi, id, 'done'), await x.call(noi, 'DELETE', `/pttt/cases/${id}?updatedAt=${y.updatedAt}`)]) { expect(r.code).toBe(409); expect(r.body.message).toContain('đã duyệt'); }
  const back = (reason: string, updatedAt = y.updatedAt) => x.call(duyet, 'POST', '/pttt/review/return', { kind: 'case', id, updatedAt, reason }); expect((await back(' ')).code).toBe(400); expect((await back('Cũ', '2026-01-01T00:00:00.000Z')).code).toBe(409); expect((await back('Sai người phụ')).code).toBe(200); expect((await back('Lần hai', (await get(noi, id)).updatedAt)).code).toBe(409);
  const z = await get(noi, id); expect([z.state, z.returned, z.can.edit]).toEqual(['NHAP', 'Sai người phụ', true]); expect(JSON.stringify((await x.call(noi, 'GET', '/notices')).body)).toContain('Sai người phụ'); expect((await act(noi, id, 'done')).code).toBe(200); expect((await get(noi, id)).returned).toBe('');
});
it('hai mục, một mục vừa đổi thì không duyệt mục nào', async () => {
  const a = await make(), b = await make(), old = await Promise.all([a, b].map(async (id) => ({ id, updatedAt: (await get(noi, id)).updatedAt }))); expect((await act(noi, b, 'reopen', { reason: 'Sửa giờ' })).code).toBe(200);
  expect((await x.call(duyet, 'POST', '/pttt/review/approve', { cases: old })).code).toBe(409); expect((await get(noi, a)).state).toBe('HOAN_TAT'); expect((await x.call(noi, 'DELETE', `/pttt/cases/${b}?updatedAt=${(await get(noi, b)).updatedAt}`)).code).toBe(200);
});
it('số liệu Excel: duyệt rồi không nhập lại, không xoá; trả lại thì nhập lại được', async () => {
  const rows = [['Khoa Nội', '9/2026', 'Siêu âm', 1_000_000, null, 'Người noi1', 'Người Lạ'], ['Khoa Nội', '9/2026', 'Siêu âm', 200_000, null, 'Người noi1', null]]; const first = await nhap(noi, rows); expect(first.code, JSON.stringify(first.body)).toBe(200); let [s] = (await review(duyet, `month=${M}`)).sheets; expect((await ok(duyet, [], [s!.id])).code).toBe(200);
  expect((await nhap(noi, rows, 0)).body.blocks[0].stop).toContain('đã duyệt'); expect((await nhap(noi, rows)).code).toBe(409); expect((await x.call(noi, 'DELETE', `/pttt/sheets/${s!.id}`)).code).toBe(409); expect((await sums())[0]).toMatchObject({ sheetState: 'DA_DUYET', canEdit: false });
  expect((await x.call(duyet, 'POST', '/pttt/review/return', { kind: 'sheet', id: s!.id, reason: 'Thiếu ca' })).code).toBe(200); expect((await sums())[0]).toMatchObject({ sheetState: 'NHAP', returned: 'Thiếu ca', canEdit: true }); expect((await pay(chi)).sheetsReturned).toEqual(['Khoa Nội']);
  expect((await ok(duyet, [], [s!.id])).code).toBe(409); expect((await nhap(noi, rows)).code).toBe(200); [s] = (await review(duyet, `month=${M}`)).sheets; expect(s).toMatchObject({ state: 'HOAN_TAT', returned: '' });
});
it('bảng chi chỉ gồm phần đã duyệt, gộp mỗi người một dòng, có cả phụ cấp', async () => {
  await make({ mode: 'PHU_CAP', note: 'Theo mức đã duyệt', members: [[62, 20], [63, 30]].map(([personId, position]) => ({ position, personId })) }); expect((await pay(chi)).totals.all).toBe(0); expect((await close(chot)).body.message).toMatch(/3 phiếu chờ duyệt; số liệu chờ duyệt của Khoa Nội/);
  const r = await review(duyet, `month=${M}`); expect(r.casesTotal).toBe(3); expect((await x.call(duyet, 'POST', '/pttt/review/approve', { cases: r.cases.map(({ id, updatedAt }) => ({ id, updatedAt })), sheets: r.sheets.map((s) => s.id) })).body.message).toBe('Đã duyệt 3 phiếu và 1 bảng số liệu khoa');
  // Hai phiếu 1.000.000: tư vấn 5%, chính 15%, phụ 5%, quỹ 5%. Hai dòng Excel 1.000.000 và 200.000, người lạ là phụ của dòng đầu, dòng sau chưa ghi người phụ.
  const d = await pay(chi); expect(d.people.find((p) => p.staffCode === 'M61')).toMatchObject({ request: 2 * 50_000 + 180_000, allowance: 0, total: 280_000 }); expect(d.people.find((p) => p.staffCode === 'M62')).toMatchObject({ request: 300_000, other: 0, allowance: 750_000, total: 1_050_000 }); expect(d.hospital.allowance).toBe(3 * 430_000); expect(d.hospital.left).toBe(d.hospital.income - d.hospital.allowance); expect(d.hospital.income).toBeGreaterThan(0); expect(d.outer.map((o) => o.name)).toEqual(['Ban KHTH', 'Tài chính']); expect(d.people.find((p) => !p.known)).toMatchObject({ name: 'Người Lạ', unit: 'Khoa Nội', total: 50_000 });
  expect([d.funds, d.unnamed]).toEqual([[{ unit: 'Khoa Nội', amount: 160_000 }], [{ unit: 'Khoa Nội', amount: 70_000 }]]); expect(d.totals.all).toBe(d.totals.named + d.totals.funds + d.totals.unnamed); expect([d.can.close, (await pay(chot)).can.close]).toEqual([false, true]);
});
it('chốt rồi: đổi tỷ lệ, đổi giá, nhập thêm đều không làm đổi tiền', async () => {
  const draft = await make({}, false); expect((await x.call(chot, 'POST', '/pttt/pay/close', { month: M, total: 1 })).code).toBe(409); const was = await pay(chi), sum = (await sums()).map(({ sheetState: _, ...b }) => b); expect((await close(chot)).body.message).toBe('Đã chốt tháng 09/2026'); expect((await close(chot)).code).toBe(409);
  const r = ((await x.call(sua, 'GET', '/pttt/rules')).body as PtttRuleItem[])[0]!, config = structuredClone(r.config); config.yeuCau.one.people = [15, 5, 5]; expect((await x.call(sua, 'POST', '/pttt/rules', { name: 'Bộ mới', fromDay: '2026-09-01', basis: '', official: true, config })).code).toBe(409);
  await x.db.update(t.ptttRules).set({ config }); await x.db.update(t.ptttPrices).set({ request: 9_000_000 });
  const now = await pay(chi); expect([now.people, now.funds, now.unnamed, now.totals, now.official]).toEqual([was.people, was.funds, was.unnamed, was.totals, was.official]); expect((await sums()).map(({ sheetState: _, ...b }) => b)).toEqual(sum); expect(now).toMatchObject({ closed: true, drafts: 1, can: { close: false, reopen: false } });
  expect((await nhap(noi, [['Khoa Nội', '9/2026', 'A', 1]])).code).toBe(409); expect((await nhap(duoc, [['Khoa Dược', '9/2026', 'A', 1]])).code).toBe(409); expect((await act(noi, draft, 'done')).code).toBe(409); expect((await x.call(noi, 'POST', '/pttt/cases', { kcb: 'MOI', patient: 'A', unitId: 1, deptCount: 1, startAt: `${M}-30T23:59`, mode: 'YEU_CAU', serviceId: sv, members: [] })).body.fields).toHaveProperty('startAt');
  const c = (await x.call(noi, 'GET', `/pttt/cases?month=${M}&state=DA_CHOT`)).body.items[0], s = (await sums())[0]!.sheetId!; expect((await x.call(duyet, 'POST', '/pttt/review/return', { kind: 'case', id: c.id, updatedAt: (await get(noi, c.id)).updatedAt, reason: 'Sai' })).body.message).toContain('đã chốt'); expect((await x.call(duyet, 'POST', '/pttt/review/return', { kind: 'sheet', id: s, reason: 'Sai' })).code).toBe(409); expect((await x.call(noi, 'DELETE', `/pttt/sheets/${s}`)).code).toBe(409);
});
it('tệp Excel của bảng chi', async () => {
  const r = await x.app.inject({ method: 'GET', url: `/api/pttt/pay/xlsx?month=${M}`, cookies: chi }), wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.rawPayload as unknown as ArrayBuffer); expect(wb.worksheets.map((w) => w.name)).toEqual(['Bảng chi cá nhân', 'Quỹ khoa', 'Quỹ bệnh viện']); const l: unknown[][] = []; wb.worksheets[0]!.eachRow((w) => { l.push((w.values as unknown[]).slice(1)); }); expect(JSON.stringify(l)).toContain('Đã chốt lúc'); expect(l.at(-1)!.at(-1)).toBe((await pay(chi)).totals.named);
});
it('mở lại phải có lý do và để lại vết; chưa hết tháng thì không chốt được', async () => {
  expect((await x.call(mo, 'POST', '/pttt/pay/open', { month: M, reason: '' })).code).toBe(400); expect((await x.call(mo, 'POST', '/pttt/pay/open', { month: M, reason: 'Sót một ca' })).code).toBe(200); const d = await pay(chi); expect(d.log[0]).toMatchObject({ openedBy: 'Người mo', reason: 'Sót một ca', closedBy: 'Người chot' }); expect(d.closed).toBe(false);
  expect((await sums())[0]!.sheetState).toBe('DA_DUYET'); expect(d.people.find((p) => p.staffCode === 'M61')!.request).toBe(2 * 50_000 + 60_000); expect((await close(chot)).code).toBe(200); expect((await pay(chi)).log).toHaveLength(2);
  expect((await x.call(chot, 'POST', '/pttt/pay/close', { month: '2999-01', total: 0 })).code).toBe(400);
});
