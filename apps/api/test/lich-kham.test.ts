import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { addDays, monday, today } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { applyEdit, limitsOf } from '../src/duty/store.ts';
import { Settings } from '../src/settings/service.ts';
import { PASSWORD_HASH, setup, type Jar } from './helpers.ts';

let s: Awaited<ReturnType<typeof setup>>, sa: Jar, noi: Jar, ds: Jar, dieuHanh: Jar;
const start = addDays(monday(today()), 14), d2 = addDays(start, 1), d3 = addDays(start, 2);
type P = { id: number; day: string; roomId: number; shiftId: number; need: number; who: { id: number; source: string }[] };
const board = async (c: Jar, day = start) => (await s.call(c, 'GET', `/duty/board?day=${day}`)).body as { week: { id: number; state: string; locked: boolean; missing: number; posts: number; updatedAt: string } | null; posts: P[]; people: { id: number; mine: boolean; aways: unknown[] }[]; canArrange: boolean; canRun: boolean };
const post = async (day: string, roomId: number, shiftId: number, c = sa) => (await board(c, day)).posts.find((p) => p.day === day && p.roomId === roomId && p.shiftId === shiftId)!;
const mark = (personId: number, day: string, codeId = 1) => s.db.insert(t.timeMarks).values({ personId, day, codeId, unitId: 1 });
const put = (c: Jar, week: number, add: [number, number][], remove: [number, number][] = [], more = {}) => { const f = (l: [number, number][]) => l.map(([postId, personId]) => ({ postId, personId })); return s.call(c, 'POST', `/duty/weeks/${week}/people`, { add: f(add), remove: f(remove), ...more }); };

const ask = (postId: number, outId: number, inId: number | null, reason = 'Bận') => ({ postId, outId, inId, urgent: false, reason });
const changes = async (c: Jar) => (await s.call(c, 'GET', '/duty/changes')).body.items as { id: number; state: string; can: string[]; turn: boolean; inId: number | null; in: string; picker: string }[];
const answer = (c: Jar, id: number, action: string, more = {}) => s.call(c, 'POST', `/duty/changes/${id}`, { action, ...more });

beforeAll(async () => {
  s = await setup();
  await s.db.insert(t.people).values([{ id: 10, fullName: 'Vũ Minh Khoa', unitId: 1, professionId: 1 }, { id: 11, fullName: 'Ngô Thu Hà', unitId: 1, professionId: 1 }, { id: 12, fullName: 'Lê Gia Huy', unitId: 2, professionId: 1 }, { id: 13, fullName: 'Phạm Điều Hành', unitId: 1 }]);
  const passwordHash = PASSWORD_HASH;
  await s.db.insert(t.accounts).values([{ personId: 10, username: 'khoa', passwordHash }, { personId: 11, username: 'ha', passwordHash }, { personId: 13, username: 'dieuhanh', passwordHash }]);
  await s.give(13, 'KE_HOACH');
  await s.db.insert(t.clinicRooms).values([{ code: 'P1', name: 'Phòng 1' }, { code: 'P2', name: 'Phòng 2' }]);
  await s.db.insert(t.dutyShifts).values([{ code: 'S', name: 'Sáng', startTime: '06:30', endTime: '11:30', sortOrder: 1 }, { code: 'C', name: 'Chiều', startTime: '13:30', endTime: '16:30', sortOrder: 2 }, { code: 'HC', name: 'Hành chính', startTime: '06:30', endTime: '16:30', span: 'WHOLE', sortOrder: 3 }]);
  await s.db.insert(t.timeCodes).values([{ code: 'P', name: 'Phép', away: 'LEAVE' }, { code: 'T', name: 'Trực cả ngày', role: 'DUTY' }]);
  await s.db.execute(`select setval(pg_get_serial_sequence('people','id'), 100)`);
  sa = (await s.login('quantri')).cookie; noi = (await s.login('truongkhoa')).cookie; ds = (await s.login('khoa')).cookie; dieuHanh = (await s.login('dieuhanh')).cookie;
}, 60_000);
afterAll(() => s.close());

describe('lịch khám', () => {
  let week = 0;
  it('lập tuần, chỉ người điều hành lịch làm được, không lập trùng', async () => {
    expect((await s.call(noi, 'POST', '/duty/weeks', { startDay: start, copyFrom: null, withPeople: false })).code).toBe(403);
    expect((await s.call(dieuHanh, 'POST', '/duty/weeks', { startDay: d3, copyFrom: null, withPeople: false })).code).toBe(201);
    expect((await s.call(sa, 'POST', '/duty/weeks', { startDay: start, copyFrom: null, withPeople: false })).code).toBe(409);
    const b = await board(sa); week = b.week!.id; expect(b.posts).toHaveLength(28); expect(b.week!.missing).toBe(28);
    expect((await board(ds)).week).toBeNull(); // bản nháp chưa ai khác thấy
  });
  it('khoa chỉ xếp người của mình; cùng ca nhiều phòng được, trùng giờ thì không', async () => {
    const p1 = await post(start, 1, 1), p2 = await post(start, 2, 1);
    expect((await put(noi, week, [[p1.id, 12]])).code).toBe(403);
    expect((await put(noi, week, [[p1.id, 10], [p2.id, 10]])).code).toBe(200);
    const again = await put(noi, week, [[p1.id, 10]]); expect(again.code).toBe(409);
    expect((await put(noi, week, [[p1.id, 3]])).code).toBe(403);
    expect((await put(dieuHanh, week, [[p1.id, 3]])).body.message).toContain('không phải bác sĩ');
    expect((await s.call(dieuHanh, 'PUT', `/duty/weeks/${week}/cells`, { cells: [{ day: start, roomId: 2 }], mode: 'WHOLE', anyway: true })).code).toBe(200);
    const hc = await post(start, 2, 3); expect(hc.who).toHaveLength(0); // sáng không đủ cả ngày nên không mang sang
  });
  it('đổi cách mở phòng: không âm thầm bỏ người, đủ mọi buổi thì mang theo', async () => {
    const a = await post(d2, 1, 1), b = await post(d2, 1, 2); await put(sa, week, [[a.id, 10], [b.id, 10], [a.id, 11]]);
    const cells = { cells: [{ day: d2, roomId: 1 }], mode: 'WHOLE' };
    const ask = await s.call(sa, 'PUT', `/duty/weeks/${week}/cells`, cells); expect(ask.code).toBe(409); expect(ask.body.fields.anyway).toBe('1');
    expect((await s.call(sa, 'PUT', `/duty/weeks/${week}/cells`, { ...cells, anyway: true })).code).toBe(200);
    expect((await post(d2, 1, 3)).who.map((w) => w.id)).toEqual([10]);
    await s.call(sa, 'PUT', `/duty/weeks/${week}/cells`, { cells: cells.cells, mode: 'HALF' });
    expect((await post(d2, 1, 1)).who.map((w) => w.id)).toEqual([10]); expect((await post(d2, 1, 2)).who.map((w) => w.id)).toEqual([10]);
  });
  it('kéo đổi chỗ hai người là một lần sửa trọn vẹn', async () => {
    const a = await post(d3, 1, 1), b = await post(d3, 2, 2); await put(sa, week, [[a.id, 10], [b.id, 11]]);
    expect((await put(sa, week, [[a.id, 11], [b.id, 10]], [[a.id, 10], [b.id, 11]])).code).toBe(200);
    expect((await post(d3, 1, 1)).who[0]!.id).toBe(11);
    const bad = await put(sa, week, [[a.id, 3]], [[a.id, 11]]); expect(bad.code).toBe(409); expect((await post(d3, 1, 1)).who[0]!.id).toBe(11); // hỏng thì không gì đổi
  });
  it('công bố có hỏi khi còn trống, báo cho từng bác sĩ', async () => {
    const go = (x = {}) => s.call(dieuHanh, 'POST', `/duty/weeks/${week}/state`, { action: 'open', ...x });
    expect((await go()).body.fields.anyway).toBeTruthy(); expect((await go({ anyway: true })).code).toBe(200);
    const n = (await s.call(ds, 'GET', '/notices')).body; expect(n.unread).toBe(1); expect(n.items[0].title).toContain('Đã có lịch khám');
    expect((await s.call(ds, 'GET', `/duty/mine?from=${start}&to=${addDays(start, 6)}`)).body.length).toBe(4); // thứ hai sáng, thứ ba sáng và chiều, thứ tư chiều
  });
  it('người xem thường không thấy chuyện vắng mặt của người khác', async () => { expect((await board(ds)).people.every((p) => p.aways.length === 0)).toBe(true); });
  it('bác sĩ không tự đăng ký, không tự sửa lịch được; chỉ người xếp lịch của khoa', async () => {
    const p = await post(addDays(start, 4), 1, 1), q = await post(d2, 1, 1); expect(await board(ds)).toMatchObject({ canArrange: false, canRun: false });
    expect((await s.call(ds, 'POST', `/duty/posts/${p.id}/self`, { on: true })).code).toBe(404); expect((await put(ds, week, [[p.id, 10]])).code).toBe(403); expect((await put(ds, week, [], [[q.id, 10]])).code).toBe(403); expect((await post(addDays(start, 4), 1, 1)).who).toHaveLength(0);
    expect((await s.call(ds, 'GET', `/duty/posts/${q.id}/stand-ins?out=10`)).code).toBe(403); expect((await s.call(ds, 'POST', '/duty/changes', ask(q.id, 11, 10))).code).toBe(403); // ca của người khác
  });
  it('bác sĩ nhờ đổi ca của mình: khoa chọn người thay, lịch chưa chốt thì đổi luôn', async () => {
    const p = await post(d2, 1, 1); expect((await s.call(ds, 'POST', '/duty/changes', ask(p.id, 10, 11, 'Bận họp'))).body.message).toContain('Chờ người xếp lịch của khoa');
    const mine = (await changes(ds))[0]!; expect(mine).toMatchObject({ state: 'UNIT', inId: null, can: ['cancel'], turn: false }); // tự ghi người thay cũng không được tính
    expect((await s.call(ds, 'POST', '/duty/changes', ask(p.id, 10, null))).code).toBe(409); expect((await answer(ds, mine.id, 'assign', { inId: 11 })).code).toBe(403); expect((await changes((await s.login('ha')).cookie))).toHaveLength(0);
    const c = (await changes(noi))[0]!; expect(c).toMatchObject({ can: ['assign', 'reject'], turn: true }); expect((await changes(dieuHanh))[0]).toMatchObject({ can: ['assign', 'reject'], turn: false });
    expect((await answer(noi, c.id, 'assign')).body.fields.inId).toBeTruthy(); expect((await answer(noi, c.id, 'approve', { inId: 11 })).code).toBe(409);
    expect((await answer(noi, c.id, 'assign', { inId: 11 })).body.message).toContain('sửa lịch'); expect((await post(d2, 1, 1)).who[0]).toMatchObject({ id: 11, source: 'REPLACED' }); expect((await answer(noi, c.id, 'assign', { inId: 11 })).code).toBe(409);
    expect((await s.call(noi, 'POST', '/duty/changes', ask(p.id, 11, 10))).body.message).toContain('sửa thẳng'); expect((await put(noi, week, [[p.id, 10]], [[p.id, 11]])).code).toBe(200);
  });
  it('bảng công đã chấm phép thì lịch khám nhắc, không chặn; ký hiệu khác không tính', async () => {
    const p = await post(d2, 2, 1); await mark(10, d2); await mark(10, start, 2);
    expect((await board(noi)).people.find((x) => x.id === 10)!.aways).toEqual([{ from: d2, to: d2, part: 'DAY', mark: 'Phép' }]);
    const r = await put(noi, week, [[p.id, 10]]); expect(r.code).toBe(200); expect(r.body.warnings[0]).toContain('bảng công đang chấm Phép');
    expect((await put(noi, week, [], [[p.id, 10]])).code).toBe(200);
  });
  it('đi học chỉ nhắc, không chặn; tự khai thì chờ duyệt', async () => {
    const day = addDays(start, 5), r = await s.call(ds, 'POST', '/study', { personIds: [10], fromDay: day, toDay: day, part: 'MORNING', weekdays: [], note: 'Học buổi sáng' }); expect(r.body.message).toContain('Chờ');
    const w = (await s.call(noi, 'GET', `/study?from=${start}&to=${addDays(start, 6)}`)).body.waiting; expect(w).toHaveLength(1); expect((await s.call(ds, 'POST', `/study/${w[0].id}/decision`, { action: 'approve' })).code).toBe(403);
    expect((await s.call(noi, 'POST', `/study/${w[0].id}/decision`, { action: 'approve' })).code).toBe(200);
    const x = await put(noi, week, [[(await post(day, 1, 1)).id, 10]]); expect(x.code).toBe(200); expect(x.body.warnings[0]).toContain('có lịch học');
    expect((await s.call(noi, 'POST', '/study', { personIds: [10], fromDay: day, toDay: day, part: 'MORNING', weekdays: [], note: '' })).code).toBe(409); // trùng
    const [old] = await s.db.insert(t.absences).values({ personId: 10, unitId: 1, kind: 'LEAVE', fromDay: day, toDay: day }).returning(); expect((await s.call(noi, 'GET', `/study?from=${start}&to=${addDays(start, 6)}`)).body.items).toHaveLength(1); expect((await s.call(noi, 'POST', `/study/${old!.id}/decision`, { action: 'cancel' })).code).toBe(404); // lượt phép cũ còn giữ, không hiện, không sửa nhầm
    expect((await s.call((await s.login('duocsi')).cookie, 'GET', `/study?from=${start}&to=${addDays(start, 6)}`)).body.items).toHaveLength(0);
  });
  it('sau khi chốt: khoa phải gửi yêu cầu, điều hành sửa được khi có lý do', async () => {
    expect((await s.call(dieuHanh, 'POST', `/duty/weeks/${week}/state`, { action: 'lock' })).code).toBe(200);
    const p = await post(d3, 1, 1); expect((await put(noi, week, [], [[p.id, 11]])).body.fields.locked).toBe('LOCKED');
    expect((await put(dieuHanh, week, [], [[p.id, 11]])).code).toBe(400);
    const near = (await s.call(noi, 'GET', `/duty/posts/${p.id}/stand-ins?out=11`)).body as { id: number; near: boolean; state: string; note: string }[]; expect(near.map((x) => x.near)).toEqual([...near.map((x) => x.near)].sort((x, y) => Number(y) - Number(x))); expect(near.some((x) => x.id === 11)).toBe(false); expect(near.find((x) => x.id === 10)).toMatchObject({ near: true });
    expect((await s.call(noi, 'POST', '/duty/changes', ask(p.id, 11, null, 'Ốm'))).body.fields.inId).toBeTruthy(); expect((await s.call(noi, 'POST', '/duty/changes', ask(p.id, 11, 3, 'Ốm'))).code).toBe(400); // phải có người thay, và là bác sĩ
    expect((await s.call(noi, 'POST', '/duty/changes', ask(p.id, 11, 10, 'Ốm'))).body.message).toContain('Chờ người điều hành lịch duyệt'); expect((await post(d3, 1, 1)).who[0]!.id).toBe(11);
    expect((await changes(noi))[0]).toMatchObject({ state: 'REVIEW', in: 'Vũ Minh Khoa', can: ['cancel'], turn: false }); const c = (await changes(dieuHanh))[0]!; expect(c).toMatchObject({ can: ['approve', 'reject'], turn: true }); expect((await answer(noi, c.id, 'approve')).code).toBe(403);
    expect((await answer(dieuHanh, c.id, 'approve')).code).toBe(200); expect((await post(d3, 1, 1)).who[0]).toMatchObject({ id: 10, source: 'REPLACED' });
    const told = async (x: Jar) => ((await s.call(x, 'GET', '/notices')).body.items as { title: string }[]).map((n) => n.title); expect(await told(noi)).toContain('Yêu cầu đổi bác sĩ đã được duyệt'); expect(await told(ds)).toContain('Bạn có ca khám mới'); expect(await told((await s.login('ha')).cookie)).toContain('Bạn được bỏ khỏi ca khám');
    const q = await post(addDays(start, 4), 1, 2); expect((await put(dieuHanh, week, [[q.id, 11]], [], { reason: 'Bổ sung' })).code).toBe(200); expect((await post(addDays(start, 4), 1, 2)).who[0]!.source).toBe('ADJUSTED');
    expect((await s.call(dieuHanh, 'GET', `/duty/weeks/${week}/log`)).body.length).toBeGreaterThan(8);
  });
  it('lịch đã chốt, bác sĩ nhờ đổi: qua khoa rồi mới tới điều hành; từ chối phải có lý do; người vướng giờ thì khoa không chọn được', async () => {
    const p = await post(d2, 1, 1), ha = (await s.login('ha')).cookie; await s.call(ds, 'POST', '/duty/changes', ask(p.id, 10, null, 'Đi công tác')); const c = (await changes(noi))[0]!;
    const [clash] = await s.db.insert(t.dutyShifts).values({ code: 'X', name: 'Ca thử', startTime: '07:00', endTime: '09:00', sortOrder: 9 }).returning(), [busy] = await s.db.insert(t.dutyPosts).values({ weekId: week, day: d2, roomId: 2, shiftId: clash!.id }).returning(); await s.db.insert(t.dutyAssignments).values({ postId: busy!.id, personId: 12 });
    expect(((await s.call(noi, 'GET', `/duty/posts/${p.id}/stand-ins?out=10`)).body as { id: number }[]).find((x) => x.id === 12)).toMatchObject({ near: false, state: 'stop' }); expect((await answer(noi, c.id, 'assign', { inId: 12 })).body.message).toContain('Trùng giờ');
    expect((await answer(noi, c.id, 'assign', { inId: 11 })).body.message).toContain('Chờ người điều hành'); expect((await post(d2, 1, 1)).who[0]!.id).toBe(10); expect((await changes(ds))[0]).toMatchObject({ state: 'REVIEW', picker: 'Đỗ Lan Anh', in: 'Ngô Thu Hà', can: ['cancel'] });
    expect((await answer(dieuHanh, c.id, 'reject')).body.fields.answer).toBeTruthy(); expect((await answer(ha, c.id, 'reject', { answer: 'Không' })).code).toBe(403); expect((await answer(dieuHanh, c.id, 'reject', { answer: 'Đủ người rồi' })).code).toBe(200); expect((await post(d2, 1, 1)).who[0]!.id).toBe(10); expect(await changes(dieuHanh)).toHaveLength(0);
    await s.db.delete(t.dutyPosts).where(eq(t.dutyPosts.id, busy!.id)); await s.db.delete(t.dutyShifts).where(eq(t.dutyShifts.id, clash!.id));
  });
  it('chép tuần: mang người theo; ai đang chấm phép vẫn giữ và được nêu tên', async () => {
    const next = addDays(start, 7); await mark(11, addDays(d2, 7)); await mark(10, addDays(d2, 7));
    const r = await s.call(sa, 'POST', '/duty/weeks', { startDay: next, copyFrom: week, withPeople: true }); expect(r.code).toBe(201); expect(r.body.warnings.some((w: string) => w.includes('bảng công đang chấm Phép, vẫn giữ trong lịch'))).toBe(true); expect((await board(sa, next)).posts.filter((x) => x.day === addDays(d2, 7)).some((x) => x.who.length)).toBe(true);
    expect((await post(addDays(d3, 7), 1, 1)).who[0]!.id).toBe(10);
  });
  it('in được PDF, Word, Excel; người thường không in được bản nháp', async () => {
    const pdf = await s.call(ds, 'GET', `/duty/weeks/${week}/print`); expect(pdf.raw.subarray(0, 5).toString()).toBe('%PDF-');
    for (const as of ['docx', 'xlsx']) expect((await s.call(ds, 'GET', `/duty/weeks/${week}/print?as=${as}`)).raw.subarray(0, 2).toString()).toBe('PK');
    const draft = (await board(sa, addDays(start, 7))).week!.id; expect((await s.call(ds, 'GET', `/duty/weeks/${draft}/print`)).code).toBe(404);
  });
  it('không xoá phòng, không đổi giờ ca đã dùng trong lịch', async () => {
    expect((await s.call(sa, 'DELETE', '/duty/rooms/1')).code).toBe(400);
    const c = (await s.call(sa, 'GET', '/duty/shifts')).body[0]; expect((await s.call(sa, 'PUT', `/duty/shifts/${c.id}`, { ...c, startTime: '07:00' })).code).toBe(400); expect((await s.call(sa, 'PUT', `/duty/shifts/${c.id}`, { ...c, name: 'Buổi sáng' })).code).toBe(200);
  });
  it('giới hạn số ca trong ngày', async () => {
    const day = addDays(start, 8), a = await post(day, 1, 1), b = await post(day, 1, 2), limits = { ...await limitsOf(new Settings(s.db)), perDay: 1 };
    const go = (postId: number) => s.db.transaction((tx) => applyEdit(tx, limits, { remove: [], add: [{ postId, personId: 12 }], source: 'ARRANGED', by: 1 }));
    await go(a.id); await expect(go(b.id)).rejects.toThrow('quá 1 ca trong ngày');
  });
});
