import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StaffBoard, TimeRow, TimeSheet } from '@qlbs/contracts';
import { addDays, addMonths, monthDays, monthOf, today, weekday } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { applyDue } from '../src/people/periods.ts';
import { PASSWORD_HASH, setup, type Jar } from './helpers.ts';

let s: Awaited<ReturnType<typeof setup>>, sa: Jar, noi: Jar, duoc: Jar;
const M = addMonths(monthOf(today()), -1), days = monthDays(M), work = days.filter((d) => weekday(d) < 6), cut = work[3]!, later = work[5]!, future = addDays(today(), 40);
const row = async (id: number, unit: number) => ((await s.call(sa, 'GET', `/time/sheet?unitId=${unit}&month=${M}`)).body as TimeSheet).rows.find((r) => r.id === id) as TimeRow | undefined;
const person = async (id: number) => (await s.db.select().from(t.people).where(eq(t.people.id, id)))[0]!;
const send = (jar: Jar, body: object) => s.call(jar, 'POST', '/staff', { day: today(), ...body });
const decide = (jar: Jar, id: number, action: string, answer = '') => s.call(jar, 'POST', `/staff/${id}/decision`, { action, answer });
const mark = (unitId: number, personId: number, day: string, codes: string[] = ['X']) => s.call(sa, 'PUT', '/time/marks', { unitId, cells: [{ personId, day, codes }] });

beforeAll(async () => {
  s = await setup();
  await s.db.insert(t.timeCodes).values({ code: 'X', name: 'Đi làm', value: 1 });
  await s.db.insert(t.timeColumns).values({ kind: 'FORMULA', key: 'SYS_CONG', name: 'Ngày công', formula: '[SYS_NGAY_CONG]' });
  await s.db.insert(t.people).values([10, 11, 20, 21, 22, 23, 24].map((id) => ({ id, fullName: `Người ${id}`, unitId: id === 11 ? 2 : 1 })));
  await s.db.insert(t.accounts).values([10, 11].map((personId) => ({ personId, username: `tk${personId}`, passwordHash: PASSWORD_HASH })));
  await s.give(10, 'THU_KY_KHOA', 'HOME'); await s.give(11, 'THU_KY_KHOA', 'HOME');
  await s.db.execute(`select setval(pg_get_serial_sequence('people','id'), 30)`);
  sa = (await s.login('quantri')).cookie; noi = (await s.login('tk10')).cookie; duoc = (await s.login('tk11')).cookie;
});
afterAll(() => s.close());

describe('nhân viên khoa', () => {
  it('chỉ thấy khoa mình, không ghi được cho chính mình hay người khoa khác', async () => {
    const b = (await s.call(noi, 'GET', '/staff')).body as StaffBoard;
    expect(b.units.map((u) => u.id)).toEqual([1]); expect(b.approver).toBe(false);
    expect((await send(noi, { kind: 'LEAVE', personId: 10 })).code).toBe(403);
    expect((await send(noi, { kind: 'LEAVE', personId: 3 })).code).toBe(403);
    expect((await send(noi, { kind: 'LEAVE', personId: 1 })).code).toBe(403);
  });
  it('nghỉ việc: bảng công chỉ tính đến ngày làm việc cuối, trước đó vẫn chấm bù được, hoàn tác được', async () => {
    const whole = (await row(20, 1))!.values.SYS_CONG!;
    expect((await mark(1, 20, later)).code).toBe(200);
    const no = await send(noi, { kind: 'LEAVE', personId: 20, day: cut }); expect(no.code).toBe(409); expect(no.body.message).toContain('Đã có dấu');
    expect((await mark(1, 20, later, [])).code).toBe(200);
    const ok = await send(noi, { kind: 'LEAVE', personId: 20, day: cut }); expect(ok.code).toBe(201);
    await applyDue(s.db, addDays(cut, 1));
    expect((await person(20)).active).toBe(false);
    const r = (await row(20, 1))!; expect(r.values.SYS_CONG).toBe(work.filter((d) => d <= cut).length); expect(r.values.SYS_CONG).toBeLessThan(Number(whole));
    expect((await mark(1, 20, cut)).code).toBe(200); expect((await mark(1, 20, later)).code).toBe(409);
    await mark(1, 20, cut, []);
    expect((await decide(noi, ok.body.id, 'undo')).code).toBe(403);
    expect((await decide(sa, ok.body.id, 'undo')).code).toBe(200);
    expect((await person(20)).active).toBe(true); expect((await row(20, 1))!.values.SYS_CONG).toBe(whole);
  });
  it('chuyển khoa: bên kia xác nhận mới đổi, quyền khoa mình được gỡ, hoàn tác thì trả lại', async () => {
    await s.give(21, 'THU_KY_KHOA', 'HOME'); await mark(1, 21, later);
    const sent = await send(noi, { kind: 'MOVE', personId: 21, unitId: 2, day: cut }); expect(sent.code).toBe(201);
    expect((await person(21)).unitId).toBe(1);
    expect((await decide(noi, sent.body.id, 'confirm')).code).toBe(403);
    expect((await decide(duoc, sent.body.id, 'confirm')).code).toBe(200);
    expect((await person(21)).unitId).toBe(2); expect((await row(21, 2))!.marks[later]).toEqual(['X']);
    const grants = async () => (await s.db.select().from(t.grants).where(eq(t.grants.personId, 21))).length;
    expect(await grants()).toBe(0);
    expect((await decide(sa, sent.body.id, 'undo')).code).toBe(200);
    expect((await person(21)).unitId).toBe(1); expect(await grants()).toBe(1); expect((await row(21, 1))!.marks[later]).toEqual(['X']);
  });
  it('chuyển khoa báo trước: đến ngày mới đổi hồ sơ', async () => {
    const sent = await send(sa, { kind: 'MOVE', personId: 22, unitId: 2, day: future }); expect(sent.code, JSON.stringify(sent.body)).toBe(201);
    expect((await person(22)).unitId).toBe(1);
    await applyDue(s.db); expect((await person(22)).unitId).toBe(1);
    await applyDue(s.db, future); expect((await person(22)).unitId).toBe(2);
  });
  it('người mới và đi làm lại chờ duyệt', async () => {
    const add = await send(noi, { kind: 'NEW', unitId: 1, fullName: 'Lê Mới Vào', day: later }); expect(add.code).toBe(201);
    expect((await s.db.select().from(t.people).where(eq(t.people.fullName, 'Lê Mới Vào'))).length).toBe(0);
    expect((await decide(noi, add.body.id, 'confirm')).code).toBe(403); expect((await decide(sa, add.body.id, 'confirm')).code).toBe(200);
    const [n] = await s.db.select().from(t.people).where(eq(t.people.fullName, 'Lê Mới Vào'));
    expect((await row(n!.id, 1))!.values.SYS_CONG).toBe(work.filter((d) => d >= later).length);
    expect((await send(noi, { kind: 'LEAVE', personId: 23, day: cut })).code).toBe(201); await applyDue(s.db, addDays(cut, 1));
    const back = await send(duoc, { kind: 'RETURN', personId: 23, unitId: 2, day: later }); expect(back.code).toBe(201);
    expect((await decide(sa, back.body.id, 'confirm')).code).toBe(200);
    expect(await person(23)).toMatchObject({ active: true, unitId: 2 });
    expect((await row(23, 1))!.values.SYS_CONG).toBe(work.filter((d) => d <= cut).length);
    expect((await row(23, 2))!.values.SYS_CONG).toBe(work.filter((d) => d >= later).length);
  });
  it('người nghỉ từ trước khi có ngày nghỉ đi làm lại: tháng đã chấm giữ nguyên số', async () => {
    const OLD = addMonths(M, -2), first = monthDays(OLD).find((d) => weekday(d) < 6)!, sheet = async (month: string) => ((await s.call(sa, 'GET', `/time/sheet?unitId=1&month=${month}`)).body as TimeSheet).rows.find((r) => r.id === 24);
    expect((await mark(1, 24, first)).code).toBe(200); await s.db.update(t.people).set({ active: false }).where(eq(t.people.id, 24));
    const before = (await sheet(OLD))!.values.SYS_CONG;
    const back = await send(sa, { kind: 'RETURN', personId: 24, unitId: 1, day: later }); expect(back.code, JSON.stringify(back.body)).toBe(201);
    expect((await sheet(OLD))!.values.SYS_CONG).toBe(before); expect(await sheet(addMonths(M, -1))).toBeUndefined(); expect((await sheet(M))!.values.SYS_CONG).toBe(work.filter((d) => d >= later).length);
    expect((await decide(sa, back.body.id, 'undo')).code).toBe(200); expect(await person(24)).toMatchObject({ active: false }); expect((await sheet(OLD))!.values.SYS_CONG).toBe(before);
    expect((await s.db.select().from(t.personLeaves).where(eq(t.personLeaves.personId, 24))).length).toBe(0);
  });
  it('bảng đã nộp thì phải trả lại trước', async () => {
    const gone = await send(noi, { kind: 'LEAVE', personId: 20, day: cut }); expect(gone.code).toBe(201);
    await s.db.insert(t.timeMonths).values({ unitId: 1, month: M, state: 'SENT' });
    const r = await send(noi, { kind: 'LEAVE', personId: 2, day: cut }); expect([403, 409]).toContain(r.code);
    for (const body of [{ kind: 'LEAVE', personId: 2, day: cut }, { kind: 'NEW', unitId: 1, fullName: 'Ai Đó', day: later }]) { const no = await send(sa, body); expect(no.code, JSON.stringify(no.body)).toBe(409); expect(no.body.message).toContain('đã nộp'); }
    const undo = await decide(sa, gone.body.id, 'undo'); expect(undo.code).toBe(409); expect(undo.body.message).toContain('đã nộp');
  });
});
