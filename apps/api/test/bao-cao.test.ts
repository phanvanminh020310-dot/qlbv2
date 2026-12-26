import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { DEFAULT_REPORT, addDays, fillForm, formProblems, keyFrom, monday, periodOf, presentOf, shiftPeriod, today } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { PASSWORD_HASH as passwordHash, setup, type Jar } from './helpers.ts';

let x: Awaited<ReturnType<typeof setup>>, root: Jar, clerk: Jar, plain: Jar, formId = 0, typeId = 0;
const now = today(), ago = (n: number) => addDays(now, -n), form = { name: 'Chuyên môn', title: 'Báo cáo chuyên môn', unitIds: [1, 2], body: DEFAULT_REPORT };
const day = async (who: Jar, unitId: number, d: string) => (await x.call(who, 'GET', `/reports/day?formId=${formId}&unitId=${unitId}&day=${d}`)).body;
const put = async (who: Jar, unitId: number, d: string, cells: [string, string, number | null][], at?: string | null) => x.call(who, 'PUT', '/reports/day', { formId, unitId, day: d, at: at === undefined ? (await day(root, unitId, d)).at : at, cells: cells.map(([row, col, value]) => ({ row, col, value })) });
const view = async (who: Jar, q: string) => (await x.call(who, 'GET', `/reports/view?formId=${formId}&${q}`)).body;

beforeAll(async () => {
  x = await setup(); await x.db.insert(t.people).values([{ id: 61, fullName: 'Thư ký Nội', unitId: 1 }, { id: 62, fullName: 'Người thường', unitId: 1 }, { id: 63, fullName: 'Người Ngoại', unitId: 2 }]);
  await x.db.insert(t.accounts).values([[61, 'thuky'], [62, 'thuong']].map(([personId, username]) => ({ personId: personId as number, username: username as string, passwordHash }))); await x.db.insert(t.grants).values([{ personId: 61, permission: 'report.enter', scope: 'HOME' }, { personId: 61, permission: 'headcount.enter', scope: 'HOME' }]);
  const [ty] = await x.db.insert(t.catalogItems).values([{ kind: 'EMPLOYEE_TYPE', code: 'SQ', name: 'Sĩ quan' }]).returning(); typeId = ty!.id; const g = async (u: string) => (await x.login(u)).cookie; root = await g('quantri'); clerk = await g('thuky'); plain = await g('thuong');
});
afterAll(() => x.close());

describe('quy tắc báo cáo', () => {
  it('kỳ báo cáo', () => { expect(periodOf('WEEK', '2026-12-26')).toMatchObject({ from: '2026-12-21', to: '2026-12-27' }); expect(periodOf('QUARTER', '2026-11-02')).toMatchObject({ from: '2026-10-01', to: '2026-12-31', label: 'Quý 4 năm 2026' }); expect(periodOf('MONTH', '2028-02-10').to).toBe('2028-02-29'); expect(shiftPeriod('MONTH', '2026-01-15', -1)).toBe('2025-12-01'); expect(shiftPeriod('YEAR', '2026-01-15', 1)).toBe('2027-01-01'); });
  it('cột công thức; dòng công thức; chia cho 0 để trống', () => {
    expect(fillForm(DEFAULT_REPORT, { KHAM: { HS: 2, TE: 3 } }).KHAM).toEqual({ HS: 2, TE: 3, TONG: 5 }); expect(fillForm(DEFAULT_REPORT, {}).KHAM).toEqual({});
    const b = { rows: [...DEFAULT_REPORT.rows, { ...DEFAULT_REPORT.rows[0]!, key: 'TILE', formula: '[RA]/[VAO]*100' }], cols: DEFAULT_REPORT.cols }; expect(fillForm(b, { VAO: { HS: 4 }, RA: { HS: 3, TQ: 1 } }).TILE).toEqual({ HS: 75, TONG: 75 });
  });
  it('báo lỗi mẫu đúng ô', () => { const c = DEFAULT_REPORT.cols; expect(formProblems(DEFAULT_REPORT)).toEqual({}); expect(formProblems({ ...DEFAULT_REPORT, cols: [...c, { ...c[0]!, key: 'A', formula: '[LA]+1' }, { ...c[0]! }] })).toEqual({ 'cols.6.formula': 'Không có mã [LA] để nhập số', 'cols.7.key': 'Mã trùng' }); expect(keyFrom('Đẻ thường', ['DE_THUONG'])).toBe('DE_THUONG_2'); });
  it('nghỉ bù nửa buổi tính nửa người', () => expect(presentOf(10, [{ reason: 'REST_AM' }, { reason: 'LEAVE' }])).toBe(8.5));
});

describe('báo cáo số liệu', () => {
  it('chỉ người được giao mới thiết kế mẫu', async () => { expect((await x.call(clerk, 'POST', '/reports/forms', form)).code).toBe(403); const r = await x.call(root, 'POST', '/reports/forms', form); expect(r.code, JSON.stringify(r.body)).toBe(201); formId = r.body.id; expect((await x.call(root, 'POST', '/reports/forms', { ...form, body: { ...DEFAULT_REPORT, cols: [{ key: 'A', label: 'A', formula: '[B]' }] } })).body.fields).toMatchObject({ 'body.cols.0.formula': 'Không có mã [B] để nhập số' }); });
  it('thư ký nhập khoa mình, không nhập khoa khác, không nhập ngày sau', async () => {
    expect((await x.call(plain, 'GET', '/reports/day')).code).toBe(403); const d = await day(clerk, 2, now); expect([d.unit.name, d.forms[0].units.length, d.at]).toEqual(['Khoa Nội', 1, null]); expect((await put(clerk, 2, now, [['KHAM', 'HS', 1]])).code).toBe(403); expect((await put(clerk, 1, addDays(now, 1), [['KHAM', 'HS', 1]])).code).toBe(400); expect((await put(clerk, 1, now, [['KHAM', 'TONG', 1]])).code).toBe(409); expect((await put(clerk, 1, now, [['KHAM', 'HS', -1]])).code).toBe(400);
    expect((await put(clerk, 1, ago(1), [['KHAM', 'HS', 10], ['HIEN_CON', 'HS', 30]])).code).toBe(200); expect((await put(clerk, 1, now, [['KHAM', 'HS', 5], ['KHAM', 'TE', 0], ['HIEN_CON', 'HS', 28]])).code).toBe(200); const e = await day(clerk, 1, now); expect(e.cells).toEqual({ KHAM: { HS: 5, TE: 0 }, HIEN_CON: { HS: 28 } }); expect(e.before).toMatchObject({ day: ago(1), cells: { HIEN_CON: { HS: 30 } } }); expect(e.by).toBe('Thư ký Nội');
  });
  it('hai người cùng sửa thì người sau được báo; xoá hết ô thì ngày về chưa nhập', async () => { expect((await put(root, 1, now, [['KHAM', 'TQ', 1]], null)).code).toBe(409); await put(root, 1, ago(2), [['KHAM', 'HS', 7]]); expect((await day(root, 1, ago(2))).at).not.toBeNull(); await put(root, 1, ago(2), [['KHAM', 'HS', null]]); expect((await day(root, 1, ago(2))).at).toBeNull(); });
  it('gộp kỳ: khám cộng dồn, hiện còn lấy ngày cuối; toàn viện cộng số của từng khoa', async () => {
    await put(root, 2, ago(1), [['KHAM', 'HS', 100], ['HIEN_CON', 'HS', 9]]); const q = `mode=RANGE&day=${ago(3)}&to=${now}`, all = await view(root, q), one = await view(root, `${q}&unitId=1`);
    expect(one.cells.KHAM).toEqual({ HS: 15, TE: 0, TONG: 15 }); expect(one.cells.HIEN_CON.TONG).toBe(28); expect(all.cells.KHAM.TONG).toBe(115); expect(all.cells.HIEN_CON.TONG).toBe(37); expect(all.units.map((u: { filled: number; top: object }) => [u.filled, u.top])).toEqual([[1, { KHAM: 100, HIEN_CON: 9 }], [2, { KHAM: 15, HIEN_CON: 28 }]]); expect(all.days).toBe(4); expect((await view(clerk, q)).units).toHaveLength(1);
    for (const as of ['pdf', 'xlsx', 'docx']) for (const u of ['', '&unitId=1']) expect((await x.call(root, 'GET', `/reports/view?formId=${formId}&${q}${u}&as=${as}`)).raw.length).toBeGreaterThan(2000);
  });
  it('chốt rồi thì không sửa được, mở lại phải ghi lý do', async () => {
    const body = { formId, from: ago(5), to: ago(1), unitIds: [1] }; expect((await x.call(clerk, 'POST', '/reports/close', body)).code).toBe(403); expect((await x.call(root, 'POST', '/reports/close', { ...body, to: addDays(now, 3) })).code).toBe(400); expect((await x.call(root, 'POST', '/reports/close', body)).code).toBe(200); expect((await x.call(root, 'POST', '/reports/close', body)).code).toBe(409); expect((await put(clerk, 1, ago(1), [['KHAM', 'HS', 11]])).body.message).toMatch(/đã chốt/); expect((await put(clerk, 1, now, [['KHAM', 'HS', 6]])).code).toBe(200);
    const id = (await view(root, `mode=DAY&day=${ago(1)}`)).units.find((u: { id: number }) => u.id === 1).closing.id; expect((await x.call(root, 'POST', '/reports/open', { ids: [id], reason: '' })).code).toBe(400); expect((await x.call(root, 'POST', '/reports/open', { ids: [id], reason: 'Khoa báo sai' })).code).toBe(200); expect((await put(clerk, 1, ago(1), [['KHAM', 'HS', 11]])).code).toBe(200);
  });
  it('bỏ dòng đã có số thì chuyển sang ngừng dùng, kỳ cũ vẫn đủ số', async () => {
    const f = (await x.call(root, 'GET', '/reports/forms')).body[0]; expect(f.used).toBe(true); expect((await x.call(root, 'PUT', `/reports/forms/${formId}`, { ...f, body: { ...f.body, rows: f.body.rows.map((r: { key: string }) => (r.key === 'KHAM' ? { ...r, formula: '[VAO]' } : r)) } })).body.message).toMatch(/đã có số nhập tay/);
    expect((await x.call(root, 'PUT', `/reports/forms/${formId}`, { ...f, body: { ...f.body, rows: f.body.rows.filter((r: { key: string }) => !['KHAM', 'CDHA'].includes(r.key)) } })).code).toBe(200); const g = (await x.call(root, 'GET', '/reports/forms')).body[0]; expect(g.body.rows.filter((r: { off: boolean }) => r.off).map((r: { key: string }) => r.key)).toEqual(['KHAM']);
    expect((await view(root, `mode=DAY&day=${ago(1)}`)).form.body.rows.some((r: { key: string }) => r.key === 'KHAM')).toBe(true); expect((await view(root, `mode=DAY&day=${ago(9)}`)).form.body.rows.some((r: { key: string }) => r.key === 'KHAM')).toBe(false); expect((await x.call(root, 'DELETE', `/reports/forms/${formId}`)).code).toBe(409);
  });
});

describe('quân số ngày', () => {
  const entry = (who: Jar, p: object) => x.call(who, 'PUT', '/headcount/entry', { day: now, unitId: 1, types: [{ id: typeId, n: 10 }], aways: [], ...p }), one = async (who: Jar, d = now) => (await x.call(who, 'GET', `/headcount?day=${d}`)).body;
  it('chọn đơn vị phải báo, đúng thứ tự', async () => { expect((await x.call(clerk, 'PUT', '/headcount/units', { units: [] })).code).toBe(403); expect((await x.call(root, 'PUT', '/headcount/units', { units: [{ unitId: 2, label: 'B1' }, { unitId: 1, label: 'A1' }] })).code).toBe(200); expect((await one(root)).units.map((u: { label: string }) => u.label)).toEqual(['B1', 'A1']); expect((await one(clerk)).units.map((u: { label: string }) => u.label)).toEqual(['A1']); });
  it('gợi ý người vắng cả ngày theo lịch học và bảng công; lý do cần chi tiết thì phải ghi', async () => {
    await x.db.insert(t.absences).values([{ personId: 62, unitId: 1, kind: 'STUDY', fromDay: ago(5), toDay: addDays(now, 5), note: 'Học viện Quân y' }, { personId: 61, unitId: 1, kind: 'STUDY', fromDay: now, toDay: now, part: 'MORNING' }]); const e = (await x.call(clerk, 'GET', `/headcount/entry?day=${now}&unitId=1`)).body; expect(e.suggest).toEqual([{ personId: 62, name: 'Người thường', title: '', reason: 'STUDY', detail: 'Học viện Quân y' }]);
    const [ct, half] = await x.db.insert(t.timeCodes).values([{ code: 'CT', name: 'Công tác', away: 'TRIP' }, { code: 'P2', name: 'Phép nửa ngày', value: 0.5, away: 'LEAVE' }]).returning(); await x.db.insert(t.timeMarks).values([{ personId: 62, day: now, codeId: ct!.id, unitId: 1 }, { personId: 61, day: now, codeId: half!.id, unitId: 1 }]);
    expect((await x.call(clerk, 'GET', `/headcount/entry?day=${now}&unitId=1`)).body.suggest).toEqual([{ personId: 62, name: 'Người thường', title: '', reason: 'TRIP', detail: 'Bảng công chấm Công tác' }]); await x.db.delete(t.timeMarks);
    expect((await entry(clerk, { aways: [{ personId: 62, reason: 'TRIP' }] })).body.fields).toEqual({ 'aways.0.detail': 'Ghi nơi đi hoặc lý do' }); expect((await entry(clerk, { aways: [{ personId: 63, reason: 'LEAVE' }] })).body.message).toMatch(/không thuộc đơn vị/); expect((await entry(clerk, { unitId: 2 })).code).toBe(403); expect((await entry(clerk, { types: [] })).code).toBe(400);
  });
  it('lưu, ký; sửa sau khi ký thì chữ ký hết hiệu lực', async () => {
    const aways = [{ personId: 62, reason: 'STUDY', detail: 'Học viện' }, { personId: 61, reason: 'REST_AM' }]; expect((await entry(clerk, { aways, sign: true })).code).toBe(200); let u = (await one(clerk)).units[0]; expect([u.state, u.total, u.signedBy, u.aways.length]).toEqual(['SIGNED', 10, 'Thư ký Nội', 2]); expect((await entry(clerk, { aways })).code).toBe(409); expect((await entry(clerk, { aways, updatedAt: u.updatedAt })).body.message).toBe('Không có gì thay đổi');
    await entry(clerk, { aways, types: [{ id: typeId, n: 11 }], updatedAt: u.updatedAt }); u = (await one(clerk)).units[0]; expect([u.state, u.changed]).toEqual(['SAVED', true]); await entry(clerk, { aways, types: [{ id: typeId, n: 11 }], updatedAt: u.updatedAt, sign: true }); expect((await one(clerk)).units[0]).toMatchObject({ state: 'SIGNED', changed: false }); for (const as of ['pdf', 'xlsx', 'docx']) expect((await x.call(root, 'GET', `/headcount?day=${now}&as=${as}`)).raw.length).toBeGreaterThan(2000);
  });
  it('ngày đã qua thì khoá; mở tạm cho đúng đơn vị; toàn viện sửa thì ghi lý do', async () => {
    const d = ago(1); expect((await entry(clerk, { day: d })).code).toBe(409); expect((await entry(root, { day: d })).body.fields).toEqual({ reason: 'Ghi lý do' }); expect((await x.call(root, 'POST', '/headcount/open', { day: d, hours: 2, unitIds: [2], reason: 'Khai bù' })).code).toBe(200); expect((await entry(clerk, { day: d })).code).toBe(409); await x.call(root, 'POST', '/headcount/open', { day: d, hours: 2, unitIds: [1], reason: 'Khai bù' }); expect((await one(clerk, d)).units[0].canEdit).toBe(true); expect((await entry(clerk, { day: d, sign: true })).code).toBe(200);
    expect((await x.call(root, 'POST', '/headcount/confirm', { day: d })).code).toBe(200); expect((await entry(clerk, { day: d, updatedAt: (await one(clerk, d)).units[0].updatedAt, types: [{ id: typeId, n: 9 }] })).body.message).toMatch(/đã được xác nhận/);
  });
  it('lịch sử theo ngày, người vắng; nhắc đơn vị còn thiếu; dòng ở trang chủ', async () => {
    const h = (await x.call(root, 'GET', `/headcount/history?from=${ago(3)}&to=${now}`)).body; expect(h.units[1].cells[now]).toEqual({ total: 11, present: 9.5, signed: true }); expect(h.people.find((p: { id: number }) => p.id === 62)).toMatchObject({ days: 1, reasons: { STUDY: 1 } }); expect(h.confirmed).toEqual([ago(1)]); expect((await x.call(root, 'GET', `/headcount/history?as=xlsx`)).raw.subarray(0, 2).toString()).toBe('PK');
    expect((await x.call(root, 'POST', '/headcount/remind', { day: now })).body.message).toBe('Đã nhắc 1 đơn vị'); expect((await x.call(clerk, 'GET', '/reports/turn')).body.headcount).toEqual([]); await x.db.delete(t.headcounts).where(eq(t.headcounts.day, now)); expect((await x.call(clerk, 'GET', '/reports/turn')).body.headcount).toEqual(['A1']); expect((await x.call(root, 'POST', '/headcount/remind', { day: now })).body.message).toBe('Đã nhắc 2 đơn vị'); expect(monday(now) <= now).toBe(true);
  });
});
