import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MovePreview, TimeRow, TimeSheet } from '@qlbs/contracts';
import { addMonths, dmyy, monthDays, monthOf, today, weekday } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { PASSWORD_HASH, setup, type Jar } from './helpers.ts';

let s: Awaited<ReturnType<typeof setup>>, sa: Jar, noi: Jar, duoc: Jar, next = 100;
const M = monthOf(today()), PREV = addMonths(M, -1), work = monthDays(M).filter((d) => weekday(d) < 6), [a, b, c, d, e, f] = work.slice(4) as [string, string, string, string, string, string];
const code = (k: string, role: string, value = 1, more = {}) => ({ code: k, name: `Ký hiệu ${k}`, groupName: '', color: '', value, role, cutsWorkday: false, away: null, note: '', sortOrder: 1, active: true, ...more });
const row = async (id: number, unit: number, month = M) => ((await s.call(sa, 'GET', `/time/sheet?unitId=${unit}&month=${month}`)).body as TimeSheet).rows.find((r) => r.id === id) as TimeRow;
const put = (jar: Jar, unitId: number, cells: object[]) => s.call(jar, 'PUT', '/time/marks', { unitId, cells });
const preview = async (id: number, unitId: number, from?: string) => (await s.call(sa, 'GET', `/people/${id}/move?unitId=${unitId}${from ? `&from=${from}` : ''}`)).body as MovePreview;
const move = async (id: number, unitId: number, unitFrom?: string) => { const { staffCode, fullName, professionId, employeeTypeId, positionIds, phone, email, note, active, updatedAt } = (await s.call(sa, 'GET', `/people/${id}`)).body; return s.call(sa, 'PUT', `/people/${id}`, { staffCode, fullName, professionId, employeeTypeId, positionIds, phone, email, note, active, updatedAt, unitId, unitFrom }); };
/** Người mới ở Khoa Nội với các dấu cho sẵn, chấm bằng đúng đường chấm công. */
const person = async (name: string, marks: Record<string, string[]> = {}) => { const id = next++; await s.db.insert(t.people).values({ id, fullName: name, unitId: 1, professionId: 2 }); if (Object.keys(marks).length) expect((await put(noi, 1, Object.entries(marks).map(([day, codes]) => ({ personId: id, day, codes })))).code).toBe(200); return id; };
const state = (unitId: number, month: string, action: string) => s.call(sa, 'POST', '/time/months', { month, unitIds: [unitId], action, reason: 'thử' });

beforeAll(async () => {
  s = await setup();
  await s.db.insert(t.people).values([{ id: 10, fullName: 'Thư ký Nội', unitId: 1 }, { id: 11, fullName: 'Thư ký Dược', unitId: 2 }, { id: 12, fullName: 'Người toàn viện', unitId: 2 }]);
  await s.db.insert(t.accounts).values([10, 11, 12].map((personId) => ({ personId, username: `tk${personId}`, passwordHash: PASSWORD_HASH }))); await s.give(10, 'THU_KY_KHOA', 'HOME'); await s.give(11, 'THU_KY_KHOA', 'HOME'); await s.give(12, 'THU_KY_KHOA');
  await s.db.execute(`select setval(pg_get_serial_sequence('people','id'), 1000)`);
  [sa, noi, duoc] = (await Promise.all(['quantri', 'tk10', 'tk11'].map((u) => s.login(u)))).map((x) => x.cookie) as unknown as [Jar, Jar, Jar];
  for (const x of [code('T', 'DUTY'), code('NB2', 'REST', 0.5), code('P', 'NONE', 1, { cutsWorkday: true })]) expect((await s.call(sa, 'POST', '/time/codes', x)).code).toBe(201);
  expect((await s.call(sa, 'POST', '/time/columns', { parentId: null, active: true, kind: 'FORMULA', key: 'CONG', name: 'Ngày công', formula: '[SYS_NGAY_CONG]' })).code).toBe(201);
}, 60_000);
afterAll(() => s.close());

describe('chuyển khoa mang theo dấu đã chấm', () => {
  it('phép chấm trước ở khoa cũ được tính ở khoa mới, không mất và không tính hai lần', async () => {
    const id = await person('Lê Thu Cúc', { [a]: ['T'], [c]: ['P'], [d]: ['P'] }); expect((await put(noi, 1, [{ personId: id, day: d, note: 'về quê' }])).code).toBe(200);
    const [old] = await s.db.select().from(t.timeMarks).where(eq(t.timeMarks.personId, id)).orderBy(t.timeMarks.day), all = (await row(id, 1)).values.CONG as number; expect(all).toBe(work.length - 2);
    expect(await preview(id, 2, b)).toEqual({ to: 'Khoa Dược', days: [{ day: c, codes: ['P'], note: '', unit: 'Khoa Nội' }, { day: d, codes: ['P'], note: 'về quê', unit: 'Khoa Nội' }], duty: false, blocked: '' });
    const r = await move(id, 2, b); expect(r.body.message).toBe('Đã lưu Lê Thu Cúc. 2 ngày đã chấm được mang theo sang Khoa Dược.');
    const x = await row(id, 1), y = await row(id, 2); expect(x.marks).toEqual({ [a]: ['T'] }); expect(x.notes).toEqual({}); expect(y.marks).toEqual({ [c]: ['P'], [d]: ['P'] }); expect(y.notes).toEqual({ [d]: 'về quê' });
    expect([x.values.P, y.values.P]).toEqual([0, 2]); expect((x.values.CONG as number) + (y.values.CONG as number)).toBe(all);
    expect((await s.db.select().from(t.timeMarks).where(eq(t.timeMarks.personId, id)).orderBy(t.timeMarks.day))[0]).toEqual(old); expect((await s.db.select().from(t.timeMarks).where(eq(t.timeMarks.personId, id))).every((m) => m.by === 10)).toBe(true); // vẫn nhớ ai chấm
    expect((await put(duoc, 2, [{ personId: id, day: c, codes: [], was: ['P'] }])).code).toBe(200); expect((await put(noi, 1, [{ personId: id, day: d, codes: [], was: ['P'] }])).body.message).toBe(`Khoa Dược đã chấm P ngày ${d.slice(8)}/${d.slice(5, 7)} cho Lê Thu Cúc. Muốn đổi thì sửa ở bảng của đơn vị đó.`);
    for (const u of [1, 2]) expect((await s.call(sa, 'GET', `/time/log?unitId=${u}&month=${M}`)).body.map((l: { summary: string }) => l.summary)).toContainEqual(expect.stringContaining('Lê Thu Cúc chuyển từ Khoa Nội sang Khoa Dược'));
  });
  it('báo cho người chấm công của khoa mới, không báo người toàn viện và khoa cũ; có ngày trực thì nhắc xem lại', async () => {
    await s.db.delete(t.notices); const id = await person('Mai Văn Đức', { [b]: ['T'], [c]: ['NB2'] }); expect((await preview(id, 2, b)).duty).toBe(true); expect((await move(id, 2, b)).code).toBe(200);
    const l = await s.db.select().from(t.notices); expect(l.map((x) => x.personId)).toEqual([11]); expect(l[0]!.title).toBe(`Mai Văn Đức chuyển về Khoa Dược từ ${dmyy(b)}`); expect(l[0]!.body).toContain('T, '); expect(l[0]!.body).toContain('nhất là ngày trực'); expect(l[0]!.link).toBe(`/cham-cong?thang=${M}&donvi=2`);
    const y = await row(id, 2); expect(y.warnings).toEqual([]); expect(y.values.T).toBe(1); expect(y.values.NB2).toBe(0.5); // nghỉ bù vẫn đi cùng ca trực của nó
  });
  it('không có dấu nào từ ngày chuyển thì không báo thêm gì', async () => {
    await s.db.delete(t.notices); const id = await person('Tô Minh', { [a]: ['P'] }); expect((await preview(id, 2, b)).days).toEqual([]); expect((await move(id, 2, b)).body.message).toBe('Đã lưu Tô Minh'); expect(await s.count('notices')).toBe(0); expect((await row(id, 1)).marks).toEqual({ [a]: ['P'] });
  });
  it('bấm chuyển trễ, lùi sang tháng trước: dấu của cả hai tháng đi theo, mỗi tháng một dòng nhật ký', async () => {
    const p = monthDays(PREV).filter((x) => weekday(x) < 6).at(-3)!, id = await person('Cao Thị Yến', { [a]: ['P'] }); expect((await put(sa, 1, [{ personId: id, day: p, codes: ['P'] }])).code).toBe(200);
    expect((await move(id, 2, p)).body.message).toContain('2 ngày'); expect((await row(id, 2, PREV)).marks).toEqual({ [p]: ['P'] }); expect((await row(id, 2)).marks).toEqual({ [a]: ['P'] }); expect(await row(id, 1)).toBeUndefined();
    for (const k of [PREV, M]) expect((await s.call(sa, 'GET', `/time/log?unitId=2&month=${k}`)).body.filter((l: { summary: string }) => l.summary.startsWith('Cao Thị Yến'))).toHaveLength(1);
  });
  it('chuyển tiếp lần nữa thì dấu theo sang khoa cuối, phần giữa vẫn ở khoa giữa', async () => {
    const id = await person('Võ Hà', { [b]: ['P'], [c]: ['P'], [e]: ['P'] }); await move(id, 2, b); expect((await move(id, 1, d)).body.message).toContain('1 ngày');
    expect((await row(id, 2)).marks).toEqual({ [b]: ['P'], [c]: ['P'] }); expect((await row(id, 1)).marks).toEqual({ [e]: ['P'] });
  });
  it('bảng đã nộp hoặc đã khoá thì không cho chuyển lùi ngày vào tháng đó, và không đổi gì', async () => {
    const id = await person('Đinh Công Phú', { [c]: ['P'] }), moc = await s.count('person_units'), sau = `${addMonths(M, 1)}-01`;
    expect((await state(1, M, 'send')).code).toBe(200); const r = await move(id, 2, b); expect(r.code).toBe(409); expect(r.body.fields.unitFrom).toBeTruthy(); expect(r.body.message).toBe(`Bảng chấm công tháng ${M.slice(5)}/${M.slice(0, 4)} của Khoa Nội đã nộp. Hãy trả lại bảng trước, hoặc chọn ngày chuyển từ ${dmyy(sau)}.`);
    expect((await state(2, M, 'lock')).code).toBe(200); expect((await preview(id, 2, b)).blocked).toContain('của Khoa Dược đã khoá. Hãy mở khoá hoặc trả lại bảng trước'); expect((await move(id, 2, b)).code).toBe(409);
    expect((await s.call(sa, 'GET', `/people/${id}`)).body.unitId).toBe(1); expect(await s.count('person_units')).toBe(moc); expect((await s.db.select().from(t.timeMarks).where(eq(t.timeMarks.personId, id)))[0]!.unitId).toBe(1);
    expect((await move(id, 2, sau)).code).toBe(200); expect((await row(id, 1)).marks).toEqual({ [c]: ['P'] }); // chuyển từ tháng sau thì bảng đã chốt không bị đụng tới
    await state(1, M, 'return'); await state(2, M, 'unlock');
  });
  it('dấu còn sót ở khoa cũ: khoa mới chấm vào thì được nói rõ khoa nào đã chấm gì', async () => {
    const id = await person('Hà Kiều', { [f]: ['P'] }); await s.db.insert(t.personUnits).values([{ personId: id, fromDay: '1900-01-01', unitId: 1 }, { personId: id, fromDay: b, unitId: 2 }]); await s.db.update(t.people).set({ unitId: 2 }).where(eq(t.people.id, id));
    const r = await put(duoc, 2, [{ personId: id, day: f, codes: ['P'], was: [] }]); expect(r.code).toBe(409); expect(r.body.message).toMatch(/^Khoa Nội đã chấm P ngày/);
  });
  it('nhân viên mới bắt đầu giữa tháng: công chỉ tính từ ngày bắt đầu, ngày trước đó không chấm được, sửa lại ngày bắt đầu được', async () => {
    const start = work[10]!, truoc = work[9]!;
    const r = await s.call(sa, 'POST', '/people', { staffCode: '', fullName: 'Người Mới Giữa Tháng', professionId: null, employeeTypeId: null, unitId: 1, positionIds: [], phone: '', email: '', note: '', active: true, unitFrom: start });
    expect(r.code).toBe(201); const id = r.body.id as number;
    expect((await s.call(sa, 'GET', `/people/${id}`)).body.startedOn).toBe(start);
    const x = await row(id, 1); expect(x.values.CONG).toBe(work.filter((d) => d >= start).length); expect(x.member).not.toContain(truoc); expect(x.member).toContain(start);
    expect((await put(noi, 1, [{ personId: id, day: truoc, codes: ['P'] }])).code).toBe(409);
    expect((await put(noi, 1, [{ personId: id, day: start, codes: ['P'] }])).code).toBe(200); expect((await row(id, 1)).values.CONG).toBe(work.filter((d) => d >= start).length - 1);
    // Sửa ngày bắt đầu lùi qua ngày đã chấm thì bị chặn; sửa sớm hơn một ngày làm việc thì công tăng đúng một.
    const editStart = async (unitFrom: string) => { const { staffCode, fullName, professionId, employeeTypeId, unitId, positionIds, phone, email, note, active, updatedAt } = (await s.call(sa, 'GET', `/people/${id}`)).body; return s.call(sa, 'PUT', `/people/${id}`, { staffCode, fullName, professionId, employeeTypeId, unitId, positionIds, phone, email, note, active, updatedAt, unitFrom }); };
    expect((await editStart(work[11]!)).code).toBe(400); expect((await s.call(sa, 'GET', `/people/${id}`)).body.startedOn).toBe(start);
    expect((await editStart(truoc)).code).toBe(200); expect((await row(id, 1)).values.CONG).toBe(work.filter((d) => d >= truoc).length - 1);
  });
  it('nhân viên cũ chưa ghi ngày bắt đầu: nhập được ngày bắt đầu, có dấu chấm trước ngày đó hoặc bảng đã nộp thì chặn và không đổi gì', async () => {
    const start = work[10]!, editStart = async (id: number, unitFrom: string) => { const { staffCode, fullName, professionId, employeeTypeId, unitId, positionIds, phone, email, note, active, updatedAt } = (await s.call(sa, 'GET', `/people/${id}`)).body; return s.call(sa, 'PUT', `/people/${id}`, { staffCode, fullName, professionId, employeeTypeId, unitId, positionIds, phone, email, note, active, updatedAt, unitFrom }); };
    // Mốc nền "từ đầu" như dữ liệu chuyển từ bản cũ: chưa có ngày bắt đầu thật.
    const cu = await person('Người Cũ Chưa Ghi Ngày'); await s.db.insert(t.personUnits).values({ personId: cu, fromDay: '1900-01-01', unitId: 1 });
    expect((await s.call(sa, 'GET', `/people/${cu}`)).body.startedOn).toBeNull(); expect((await row(cu, 1)).values.CONG).toBe(work.length);
    expect((await editStart(cu, start)).code).toBe(200); expect((await s.call(sa, 'GET', `/people/${cu}`)).body.startedOn).toBe(start);
    expect((await row(cu, 1)).values.CONG).toBe(work.filter((d) => d >= start).length);
    // Mở form rồi lưu mà không nhập ngày bắt đầu thì không ghi đè mốc cũ, chấm công giữ nguyên.
    const coDau = await person('Người Cũ Đã Chấm', { [a]: ['P'] }); await s.db.insert(t.personUnits).values({ personId: coDau, fromDay: '1900-01-01', unitId: 1 });
    const congTruoc = (await row(coDau, 1)).values.CONG;
    const { staffCode, fullName, professionId, employeeTypeId, unitId, positionIds, email, note, active, updatedAt } = (await s.call(sa, 'GET', `/people/${coDau}`)).body;
    expect((await s.call(sa, 'PUT', `/people/${coDau}`, { staffCode, fullName, professionId, employeeTypeId, unitId, positionIds, phone: '0900000000', email, note, active, updatedAt })).code).toBe(200);
    expect((await s.call(sa, 'GET', `/people/${coDau}`)).body.startedOn).toBeNull();
    expect((await s.db.select().from(t.personUnits).where(eq(t.personUnits.personId, coDau))).map((x) => x.fromDay)).toEqual(['1900-01-01']);
    expect((await row(coDau, 1)).values.CONG).toBe(congTruoc); expect((await row(coDau, 1)).marks).toEqual({ [a]: ['P'] });
    // Đã có dấu chấm trước ngày bắt đầu mới thì chặn, ngày cũ giữ nguyên.
    const r1 = await editStart(coDau, start); expect(r1.code).toBe(400); expect(r1.body.fields.unitFrom).toContain('trước ngày bắt đầu mới');
    expect((await s.call(sa, 'GET', `/people/${coDau}`)).body.startedOn).toBeNull();
    // Bảng tháng đã nộp thì chặn, trả lại bảng rồi mới nhập được.
    const chuaCham = await person('Người Cũ Bảng Đã Nộp'); await s.db.insert(t.personUnits).values({ personId: chuaCham, fromDay: '1900-01-01', unitId: 1 });
    expect((await state(1, M, 'send')).code).toBe(200); const r2 = await editStart(chuaCham, start); expect(r2.code).toBe(400); expect(r2.body.fields.unitFrom).toContain('đã nộp');
    expect((await s.call(sa, 'GET', `/people/${chuaCham}`)).body.startedOn).toBeNull();
    expect((await state(1, M, 'return')).code).toBe(200); expect((await editStart(chuaCham, start)).code).toBe(200);
    // Ngày bắt đầu không được nằm sau lần chuyển đơn vị đầu tiên.
    const daChuyen = await person('Người Cũ Đã Chuyển'); await s.db.insert(t.personUnits).values([{ personId: daChuyen, fromDay: '1900-01-01', unitId: 1 }, { personId: daChuyen, fromDay: b, unitId: 2 }]); await s.db.update(t.people).set({ unitId: 2 }).where(eq(t.people.id, daChuyen));
    const r3 = await editStart(daChuyen, c); expect(r3.code).toBe(400); expect(r3.body.fields.unitFrom).toContain('trước lần chuyển đơn vị đầu tiên');
    expect((await s.call(sa, 'GET', `/people/${daChuyen}`)).body.startedOn).toBeNull();
  });
  it('xem trước chỉ dành cho người được sửa nhân sự', async () => {
    const id = await person('Lưu Ly'); expect((await s.call(noi, 'GET', `/people/${id}/move?unitId=2`)).code).toBe(403); expect((await s.call(sa, 'GET', `/people/${id}/move`)).code).toBe(400); expect((await s.call(sa, 'GET', '/people/99999/move?unitId=2')).code).toBe(404);
  });
});
