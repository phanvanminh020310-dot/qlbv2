import ExcelJS from 'exceljs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, addMonths, monthDays, monthOf, today, weekday } from '@qlbs/rules';
import type { TimeSheet, TimeUnit } from '@qlbs/contracts';
import * as t from '../src/db/schema/index.ts';
import { PASSWORD_HASH, setup, type Jar } from './helpers.ts';

let s: Awaited<ReturnType<typeof setup>>, sa: Jar, noi: Jar, tk: Jar, nv: Jar;
const M = monthOf(today()), PREV = addMonths(M, -1), work = monthDays(M).filter((d) => weekday(d) < 6), off = monthDays(M).find((d) => weekday(d) === 7)!, [d1, d2, d3, d4, d5] = work as [string, string, string, string, string];
const code = (c: string, role: 'NONE' | 'DUTY' | 'REST' | 'EXTRA', value = 1, more = {}) => ({ code: c, name: `Ký hiệu ${c}`, groupName: '', color: '', value, role, cutsWorkday: false, away: null, note: '', sortOrder: 1, active: true, ...more });
const sheet = async (c = sa, unit = 1, month = M) => (await s.call(c, 'GET', `/time/sheet?unitId=${unit}&month=${month}`)).body as TimeSheet;
const row = async (id: number, c = sa, unit = 1, month = M) => (await sheet(c, unit, month)).rows.find((r) => r.id === id)!;
type C = { personId: number; day: string; codes?: string[]; was?: string[]; note?: string };
const put = (c: Jar, cells: C[], unitId = 1) => s.call(c, 'PUT', '/time/marks', { unitId, cells }), mark = (personId: number, day: string, codes: string[], was?: string[]): C => ({ personId, day, codes, ...(was ? { was } : {}) });
const act = (c: Jar, action: string, more = {}) => s.call(c, 'POST', '/time/months', { month: M, unitIds: [1], action, ...more });

beforeAll(async () => {
  s = await setup();
  await s.db.insert(t.people).values([{ id: 10, fullName: 'Vũ Minh Khoa', unitId: 1, professionId: 1 }, { id: 11, fullName: 'Ngô Thu Hà', unitId: 2, professionId: 2 }, { id: 12, fullName: 'Lê Gia Huy', unitId: 1, professionId: 2 }]);
  await s.db.insert(t.personUnits).values([{ personId: 11, fromDay: '2020-01-01', unitId: 1 }, { personId: 11, fromDay: d3, unitId: 2 }]);
  await s.db.insert(t.accounts).values([{ personId: 10, username: 'thuky', passwordHash: PASSWORD_HASH }, { personId: 12, username: 'huy', passwordHash: PASSWORD_HASH }]); await s.give(10, 'THU_KY_KHOA', 'HOME');
  await s.db.execute(`select setval(pg_get_serial_sequence('people','id'), 100)`);
  sa = (await s.login('quantri')).cookie; noi = (await s.login('thuky')).cookie; tk = (await s.login('truongkhoa')).cookie; nv = (await s.login('huy')).cookie;
}, 60_000);
afterAll(() => s.close());

describe('chấm công', () => {
  it('khai ký hiệu và cột; công thức sai, quay vòng, trùng mã bị chặn', async () => {
    expect((await s.call(noi, 'POST', '/time/codes', code('T', 'DUTY'))).code).toBe(403);
    for (const c of [code('T', 'DUTY'), code('NB', 'REST'), code('NB2', 'REST', 0.5), code('P', 'NONE', 1, { cutsWorkday: true }), code('CU', 'NONE', 1, { active: false })]) expect((await s.call(sa, 'POST', '/time/codes', c)).code).toBe(201);
    expect((await s.call(sa, 'POST', '/time/codes', code('t', 'DUTY'))).code).toBe(409);
    const col = (v: object) => s.call(sa, 'POST', '/time/columns', { parentId: null, active: true, ...v });
    expect((await col({ kind: 'GROUP', name: 'Trực' })).code).toBe(201); const g = (await sheet()).columns[0]!.id;
    expect((await col({ kind: 'FORMULA', key: 'NGAY_CONG', name: 'Ngày công', formula: '[SYS_NGAY_CONG]' })).code).toBe(201); expect((await col({ kind: 'FORMULA', parentId: g, key: 'CONG_DOI', name: 'Gấp đôi', formula: '[NGAY_CONG] * 2' })).code).toBe(201);
    expect((await col({ kind: 'NUMBER', key: 'CONG_A', name: 'Công A' })).code).toBe(201); expect((await col({ kind: 'TEXT', key: 'NHAN_XET', name: 'Nhận xét' })).code).toBe(201);
    expect((await col({ kind: 'FORMULA', key: 'SAI', name: 'Sai', formula: '[KHONG_CO] + 1' })).body.message).toContain('KHONG_CO'); expect((await col({ kind: 'NUMBER', key: 'NB', name: 'x' })).code).toBe(400); expect((await col({ kind: 'NUMBER', key: 'SYS_NGAY_CONG', name: 'x' })).code).toBe(400);
    const nc = (await sheet()).columns.find((c) => c.key === 'NGAY_CONG')!; const { id, sortOrder, ...rest } = nc; void sortOrder;
    expect((await s.call(sa, 'PUT', `/time/columns/${id}`, { ...rest, formula: '[CONG_DOI]' })).body.message).toContain('quay vòng'); expect((await s.call(sa, 'PUT', `/time/columns/${id}`, { ...rest, active: false })).code).toBe(400);
    expect((await s.call(sa, 'PUT', `/time/columns/${id}`, { ...rest, key: 'CONG' })).code).toBe(200); expect((await sheet()).columns.find((c) => c.key === 'CONG_DOI')!.formula).toBe('[CONG] * 2'); // đổi mã thì công thức theo
  });
  it('chấm, sửa, bỏ; nhật ký có đủ; người khác sửa trước thì không ghi đè', async () => {
    const r = await put(noi, [mark(10, d1, ['T']), mark(12, d1, ['P']), { personId: 12, day: d2, note: 'đi muộn' }]); expect(r.code).toBe(200); expect(r.body.message).toBe('Đã lưu 3 ô');
    const x = await row(12); expect(x.marks[d1]).toEqual(['P']); expect(x.notes[d2]).toBe('đi muộn'); expect(x.values.CONG).toBe(work.length - 1); expect(x.values.CONG_DOI).toBe((work.length - 1) * 2); expect(x.values.P).toBe(1);
    expect((await put(noi, [mark(12, d1, ['NB'], [])])).body.fields.stale).toBe('1'); expect((await put(noi, [mark(12, d1, [], ['P'])])).code).toBe(200); expect((await row(12)).marks[d1]).toBeUndefined();
    expect((await put(noi, [mark(12, d1, ['LA'])])).code).toBe(400); expect((await put(noi, [mark(12, d1, ['CU'])])).body.message).toContain('ngừng dùng');
    const log = (await s.call(tk, 'GET', `/time/log?unitId=1&month=${M}`)).body; expect(log).toHaveLength(2); expect(log[1].summary).toContain('Vũ Minh Khoa');
  });
  it('cột nhận xét tự điền theo ký hiệu, giữ phần khoa gõ thêm, không đụng số khác', async () => {
    const before = await row(12), key = (await sheet()).columns.find((c) => c.key === 'NHAN_XET')!, say = `${d1.slice(8)}/${d1.slice(5, 7)}`; expect(before.auto).toBeUndefined();
    expect((await s.call(sa, 'PUT', '/settings', { values: { 'time.remarkColumn': 'NHAN_XET' } })).code).toBe(200);
    const r = await put(noi, [mark(12, d1, ['P'])]); expect(r.code).toBe(200);
    const x = r.body.rows.find((y: { id: number }) => y.id === 12); expect(x.auto.NHAN_XET).toBe(`Đi phép ngày ${say}`); expect(x.values.NHAN_XET).toBe('');
    const typed = (value: string) => s.call(noi, 'PUT', '/time/values', { unitId: 1, month: M, cells: [{ personId: 12, columnId: key.id, value }] }); expect((await typed('Hợp đồng mới')).body.rows[0]).toMatchObject({ auto: x.auto, values: { NHAN_XET: 'Hợp đồng mới' } });
    const book = await s.app.inject({ method: 'GET', url: `/api/time/export?month=${M}&unitIds=1&as=xlsx`, cookies: noi }); expect(book.statusCode).toBe(200); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(book.rawPayload as never); expect(JSON.stringify(wb.worksheets.map((w) => w.getSheetValues()))).toContain(`${x.auto.NHAN_XET}\\nHợp đồng mới`);
    expect((await typed('')).code).toBe(200); expect((await put(noi, [mark(12, d1, [])])).body.rows[0].auto).toBeUndefined(); expect((await row(12)).values).toEqual(before.values);
  });
  it('quy tắc nghỉ bù chặn ngay lúc lưu và nói rõ vì sao', async () => {
    expect((await row(10)).rest[d2]).toBe(d1); expect((await put(noi, [mark(10, d2, ['NB'])])).code).toBe(200);
    expect((await put(noi, [mark(10, d3, ['NB'])])).body.message).toContain('hết 1 ca trực'); expect((await put(noi, [mark(10, off, ['NB'])])).body.message).toContain('ngày làm việc');
    expect((await put(noi, [mark(10, d1, [])])).body.message).toContain('Chưa bỏ được ca trực'); expect((await put(noi, [mark(10, d2, ['NB', 'NB2'])])).body.message).toContain('nhiều nhất');
    expect((await put(noi, [mark(10, d1, []), mark(10, d2, [])])).code).toBe(200); expect((await put(noi, [mark(10, d4, ['T']), mark(10, d5, ['NB'])])).code).toBe(200); // cả hai cùng lúc
    expect((await put(noi, [mark(12, d1, ['P']), mark(10, d3, ['NB'])])).code).toBe(409); expect((await row(12)).marks[d1]).toBeUndefined(); // hỏng một ô thì không ô nào lưu
  });
  it('đúng phạm vi: chỉ khoa mình, đúng người, đúng khoảng thời gian thuộc khoa', async () => {
    expect((await put(noi, [mark(3, d1, ['P'])], 2)).code).toBe(403); expect((await put(tk, [mark(12, d1, ['P'])])).code).toBe(403); expect((await s.call(noi, 'GET', `/time/sheet?unitId=2&month=${M}`)).code).toBe(404); expect((await s.call(nv, 'GET', `/time/sheet?unitId=1&month=${M}`)).code).toBe(403);
    expect((await put(noi, [mark(3, d1, ['P'])])).code).toBe(409); expect((await put(noi, [mark(11, d2, ['P'])])).code).toBe(200); expect((await put(noi, [mark(11, d3, ['P'])])).body.message).toContain('không thuộc đơn vị này');
    const h = await row(11); expect(h.member).toEqual(monthDays(M).filter((d) => d < d3)); expect(h.values.CONG).toBe(1); expect((await row(11, sa, 2)).values.CONG).toBe(work.length - 2);
    expect((await put(sa, [mark(11, d2, ['T'])], 2)).body.message).toContain('sửa ở bảng của đơn vị đó');
    const u = (await s.call(noi, 'GET', `/time/units?month=${M}`)).body as TimeUnit[]; expect(u).toHaveLength(1); expect(u[0]).toMatchObject({ id: 1, people: 5, marked: 2, state: 'OPEN', canEdit: true });
  });
  it('số tự nhập và quy tắc nhắc', async () => {
    const cols = (await sheet()).columns, A = cols.find((c) => c.key === 'CONG_A')!.id, X = cols.find((c) => c.key === 'NHAN_XET')!.id, vals = (c: Jar, cells: object[]) => s.call(c, 'PUT', '/time/values', { unitId: 1, month: M, cells });
    expect((await s.call(sa, 'POST', '/time/checks', { name: 'Đủ công', expression: '[CONG_A] == [CONG]', message: 'Công A chưa bằng ngày công', active: true })).code).toBe(201); expect((await s.call(sa, 'POST', '/time/checks', { name: 'Sai', expression: '[CONG_A] + 1', active: true })).code).toBe(400);
    expect((await vals(noi, [{ personId: 12, columnId: A, value: '3,5' }, { personId: 12, columnId: X, value: 'Tốt' }])).code).toBe(200); expect((await vals(noi, [{ personId: 12, columnId: A, value: 'ba' }])).code).toBe(400); expect((await vals(noi, [{ personId: 3, columnId: A, value: '1' }])).code).toBe(409);
    const r = await row(12); expect(r.values).toMatchObject({ CONG_A: 3.5, NHAN_XET: 'Tốt' }); expect(r.problems.CONG_A).toBe('Công A chưa bằng ngày công'); expect((await row(10)).problems).toEqual({}); // chưa nhập thì chưa nhắc
    await vals(noi, [{ personId: 12, columnId: A, value: String(work.length) }]); expect((await row(12)).problems).toEqual({});
  });
  it('tháng cũ tự khoá, người sửa được ký hiệu vẫn chấm được; chọn không khoá thì thư ký chấm được nhưng nộp/khoá bảng vẫn chặn', async () => {
    const day = monthDays(PREV)[1]!, actPrev = (c: Jar, action: string, more = {}) => s.call(c, 'POST', '/time/months', { month: PREV, unitIds: [1], action, ...more });
    expect((await put(noi, [mark(12, day, ['P'])])).body.message).toContain('đã khoá'); expect((await sheet(noi, 1, PREV)).days[0]!.locked).toBe(true); expect((await put(sa, [mark(12, day, ['P'])])).code).toBe(200);
    expect((await s.call(sa, 'PUT', '/settings', { values: { 'time.lock': 'NONE' } })).code).toBe(200);
    expect(await sheet(noi, 1, PREV)).toMatchObject({ canEdit: true, valuesLocked: false }); expect((await sheet(noi, 1, PREV)).days.every((d) => !d.locked)).toBe(true);
    expect((await put(noi, [mark(10, day, ['P'])])).code).toBe(200);
    expect((await actPrev(noi, 'send')).code).toBe(200); expect((await put(noi, [mark(10, day, [], ['P'])])).body.message).toContain('đã nộp');
    expect((await actPrev(sa, 'return', { reason: 'Kiểm tra khoá bảng' })).code).toBe(200); expect((await actPrev(sa, 'lock')).code).toBe(200);
    expect((await put(noi, [mark(10, day, [], ['P'])])).body.message).toContain('đã khoá'); expect((await actPrev(sa, 'unlock', { reason: 'Kiểm tra xong' })).code).toBe(200);
    expect((await put(noi, [mark(10, day, [], ['P'])])).code).toBe(200);
    expect((await s.call(sa, 'PUT', '/settings', { values: { 'time.lock': 'MONTHLY' } })).code).toBe(200);
  });
  it('nộp, trả lại, khoá; tháng đã khoá giữ nguyên số dù đổi cách tính', async () => {
    expect((await act(noi, 'lock')).code).toBe(403); expect((await act(noi, 'send')).code).toBe(200); expect((await put(noi, [mark(12, d1, ['P'])])).body.message).toContain('đã nộp'); expect((await sheet(noi)).canEdit).toBe(false);
    expect((await act(sa, 'return')).code).toBe(400); expect((await act(sa, 'return', { reason: 'Thiếu nhận xét' })).code).toBe(200); expect((await s.call(noi, 'GET', '/notices')).body.items[0].body).toBe('Thiếu nhận xét'); expect((await put(noi, [mark(12, d1, ['P'])])).code).toBe(200);
    expect((await act(sa, 'lock')).code).toBe(200); expect((await act(sa, 'lock')).code).toBe(409); expect((await put(sa, [mark(12, d2, ['P'])])).body.message).toContain('đã khoá'); expect((await row(12)).values.CONG).toBe(work.length - 1);
    const p = (await s.call(sa, 'GET', '/time/setup')).body.codes.find((c: { code: string }) => c.code === 'P'); const { id, used, ...v } = p; expect(used).toBe(3);
    expect((await s.call(sa, 'PUT', `/time/codes/${id}`, { ...v, cutsWorkday: false })).body.fields.anyway).toBe('1'); expect((await s.call(sa, 'PUT', `/time/codes/${id}`, { ...v, cutsWorkday: false, anyway: true })).code).toBe(200); expect((await row(12)).values.CONG).toBe(work.length - 1);
    expect((await act(sa, 'unlock', { reason: 'Sửa sót' })).code).toBe(200); expect((await row(12)).values.CONG).toBe(work.length); expect((await s.call(sa, 'DELETE', `/time/codes/${id}`)).code).toBe(400);
  });
  it('người chỉ có quyền khoá, trả bảng: khoá, trả, mở được; không sửa được ký hiệu hay ngày lễ', async () => {
    const all = Object.keys(PERMISSIONS), keep = (off: string[]) => all.filter((x) => !off.includes(x)); // vai trò tối cao lưu từ trước khi có quyền này
    await s.db.update(t.roles).set({ permissions: keep(['time.close']) }).where(eq(t.roles.code, 'SUPER_ADMIN')); await s.db.update(t.roles).set({ permissions: ['time.view', 'time.edit', 'time.close'] }).where(eq(t.roles.code, 'DIEU_HANH')); await s.give(12, 'DIEU_HANH');
    const dh = (await s.login('huy')).cookie, news = async (c: Jar) => ((await s.call(c, 'GET', '/notices')).body.items as { title: string }[]).filter((x) => x.title.includes('đã nộp')).length, before = await news(sa);
    expect((await sheet(dh)).canClose).toBe(true); expect((await sheet(noi)).canClose).toBe(false); expect((await act(noi, 'send')).code).toBe(200); expect(await news(sa)).toBe(before + 1); expect(await news(dh)).toBe(1);
    expect((await put(dh, [mark(12, d1, ['P'])])).code).toBe(409); expect((await act(noi, 'return', { reason: 'x' })).code).toBe(403); expect((await act(dh, 'return', { reason: 'Thiếu ngày 5' })).code).toBe(200); expect((await sheet(noi)).canEdit).toBe(true);
    expect((await act(dh, 'lock')).code).toBe(200); expect((await sheet(noi)).state).toBe('LOCKED'); expect((await act(noi, 'unlock', { reason: 'x' })).code).toBe(403); expect((await act(dh, 'unlock', { reason: 'Sửa sót' })).code).toBe(200);
    expect((await s.call(dh, 'POST', '/time/codes', code('ZZ', 'NONE'))).code).toBe(403); expect((await s.call(dh, 'POST', '/time/calendar', { day: d4, kind: 'HOLIDAY', name: 'x' })).code).toBe(403); expect((await put(dh, [mark(12, monthDays(PREV)[2]!, ['P'])])).code).toBe(409);
    await s.db.delete(t.grants).where(eq(t.grants.personId, 12));
  });
  it('ngày lễ, ngày làm bù đổi loại ngày; lưu cả năm giữ ngày bệnh viện tự khai', async () => {
    const y = Number(M.slice(0, 4)); expect((await s.call(sa, 'POST', '/time/calendar', { day: d1, kind: 'HOLIDAY', name: 'Ngày truyền thống' })).code).toBe(201); expect((await s.call(sa, 'POST', '/time/calendar', { day: d1, kind: 'WORKDAY', name: 'x' })).code).toBe(409); expect((await s.call(sa, 'POST', '/time/calendar', { day: off, kind: 'WORKDAY', name: 'Làm bù' })).code).toBe(201);
    const x = await sheet(); expect(x.days.find((d) => d.day === d1)).toMatchObject({ type: 'HOLIDAY', name: 'Ngày truyền thống' }); expect(x.days.find((d) => d.day === off)!.type).toBe('WORK');
    const save = (days: object[]) => s.call(sa, 'PUT', '/time/calendar/year', { year: y, days }); expect((await save([{ day: d1, name: 'Trùng', ruleKey: 'A' }, { day: d2, name: 'Lễ', ruleKey: 'B' }])).body.message).toContain('1 ngày'); await save([]);
    expect(((await s.call(nv, 'GET', `/time/calendar?year=${y}`)).body as { name: string }[]).map((d) => d.name).sort()).toEqual(['Làm bù', 'Ngày truyền thống']); expect((await save([{ day: `${y + 1}-01-01`, name: 'x', ruleKey: 'A' }])).code).toBe(400);
  });
  it('ai cũng xem được công của mình, và chỉ của mình', async () => { const r = (await s.call(nv, 'GET', `/time/me?month=${M}`)).body; expect(r.parts).toHaveLength(1); expect(r.parts[0].row.id).toBe(12); expect(r.parts[0].row.marks[d1]).toEqual(['P']); });
  it('xuất PDF, Word, Excel một và nhiều đơn vị', async () => {
    for (const [as, sign] of [['pdf', '%PDF'], ['docx', 'PK'], ['xlsx', 'PK']] as const) for (const more of ['&unitIds=1&notes=1', '&unitIds=1,2&paper=A3&from=1&to=15']) { const r = await s.call(sa, 'GET', `/time/export?month=${M}&as=${as}${more}`); expect(r.code).toBe(200); expect(r.raw.subarray(0, sign.length).toString()).toBe(sign); }
    expect((await s.call(noi, 'GET', `/time/export?month=${M}&unitIds=1,2`)).code).toBe(404);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await s.call(sa, 'GET', `/time/export?month=${M}&as=xlsx&unitIds=1,2`)).raw as never); expect(wb.worksheets.map((w) => w.name)).toEqual(['Tổng hợp', 'Khoa Nội', 'Khoa Dược']); const w = wb.worksheets[1]!, r = w.getRows(6, 5)!.find((x) => x.getCell(3).value === 'Lê Gia Huy')!; expect((r.values as unknown[]).includes(work.length)).toBe(true);
  });
});
