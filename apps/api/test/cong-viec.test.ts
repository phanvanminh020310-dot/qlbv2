import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { nextDue, taskActs, taskLate, taskScore } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { remindTasks } from '../src/task/tasks.ts';
import { PASSWORD_HASH as passwordHash, setup, type Jar } from './helpers.ts';

let x: Awaited<ReturnType<typeof setup>>, root: Jar, head: Jar, an: Jar, binh: Jar, far: Jar;
const due = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const make = async (who: Jar, p: object = {}) => { const r = await x.call(who, 'POST', '/tasks', { title: 'Soát hồ sơ', assigneeIds: [41], dueAt: due(48), ...p }); expect(r.code, JSON.stringify(r.body)).toBe(201); return r.body.id as number; };
const get = async (who: Jar, id: number) => (await x.call(who, 'GET', `/tasks/${id}`)).body;
const act = (who: Jar, id: number, a: string, p: object = {}) => x.call(who, 'POST', `/tasks/${id}/act`, { act: a, ...p });
const mail = async (who: Jar) => (await x.call(who, 'GET', '/notices')).body.items.map((n: { title: string }) => n.title) as string[];

beforeAll(async () => {
  x = await setup(); await x.db.insert(t.people).values([{ id: 41, fullName: 'Người An', unitId: 1 }, { id: 42, fullName: 'Người Bình', unitId: 1 }, { id: 43, fullName: 'Người Xa', unitId: 2 }]);
  await x.db.insert(t.accounts).values([[41, 'an'], [42, 'binh'], [43, 'xa']].map(([personId, username]) => ({ personId: personId as number, username: username as string, passwordHash })));
  const g = async (u: string) => (await x.login(u)).cookie; root = await g('quantri'); head = await g('truongkhoa'); an = await g('an'); binh = await g('binh'); far = await g('xa');
});
afterAll(() => x.close());

describe('quy tắc', () => {
  const at = (s: string) => new Date(`${s}:00+07:00`), day = (d: Date | null) => d && new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 16);
  it('việc hằng tháng ngày 31 không trôi, tính theo giờ Việt Nam', () => {
    const m = { every: 'MONTH' as const, step: 1, until: null, dom: 31 }; expect(day(nextDue(at('2027-01-31T06:00'), m, at('2027-01-31T06:00').getTime()))).toBe('2027-02-28T06:00'); expect(day(nextDue(at('2027-02-28T06:00'), m, at('2027-02-28T06:00').getTime()))).toBe('2027-03-31T06:00');
  });
  it('xong trễ nhiều kỳ thì nhảy tới kỳ còn ở phía trước, quá ngày kết thúc thì thôi', () => { const d = { every: 'DAY' as const, step: 1, until: '2026-12-20' }; expect(day(nextDue(at('2026-12-01T16:30'), d, at('2026-12-10T17:00').getTime()))).toBe('2026-12-11T16:30'); expect(nextDue(at('2026-12-01T16:30'), d, at('2026-12-20T17:00').getTime())).toBeNull(); });
  it('gửi đúng hạn mà duyệt lâu thì không tính trễ', () => { expect(taskLate({ state: 'SENT', dueAt: '2026-12-10T00:00:00Z', sentAt: '2026-12-09T00:00:00Z' })).toBe(false); expect(taskLate({ state: 'DOING', dueAt: '2026-01-10T00:00:00Z' })).toBe(true); expect(taskLate({ state: 'DONE', dueAt: '2026-01-10T00:00:00Z' })).toBe(false); });
  it('không ai tự duyệt việc người khác giao cho mình, kể cả khi có quyền quản lý', () => { const w = { assigneeId: 1, assignerId: 2, reviewerId: null }; expect(taskActs({ ...w, state: 'SENT' }, 1, true)).not.toContain('approve'); expect(taskActs({ ...w, state: 'SENT' }, 2, false)).toEqual(['approve', 'back', 'cancel']); expect(taskActs({ assigneeId: 1, assignerId: 1, reviewerId: null, state: 'DOING' }, 1, false)).toEqual(['finish', 'pause', 'cancel']); });
  it('điểm theo công thức của phần mềm cũ', () => expect(taskScore({ given: 10, cancelled: 2, done: 6, onTime: 3, dueDone: 4, sent: 6, returned: 3 }).score).toBe(70));
});

describe('giao và làm', () => {
  it('nhân viên tự đặt việc cho mình được, giao người khác thì không', async () => {
    const id = await make(an); expect(await get(an, id)).toMatchObject({ state: 'DOING', self: true, acts: ['finish', 'pause', 'cancel'] }); expect((await x.call(an, 'POST', '/tasks', { title: 'Nhờ', assigneeIds: [42] })).code).toBe(403); expect((await act(an, id, 'finish')).code).toBe(200); expect((await get(an, id)).state).toBe('DONE');
  });
  it('trưởng khoa giao trong khoa, không giao sang khoa khác; người ngoài không thấy', async () => {
    const r = await x.call(head, 'POST', '/tasks', { title: 'Kiểm tủ thuốc', assigneeIds: [41, 43] }); expect([r.code, r.body.message]).toEqual([403, 'Bạn không được giao việc cho Người Xa']); const id = await make(head); expect((await x.call(far, 'GET', `/tasks/${id}`)).code).toBe(404); expect((await x.call(far, 'GET', `/talk/task/${id}`)).code).toBe(404); expect((await x.call(binh, 'GET', `/tasks/${id}`)).code).toBe(404); expect((await mail(an))[0]).toMatch(/^Việc mới CV-/);
    expect((await x.call(head, 'GET', '/tasks/mates')).body.map((p: { id: number }) => p.id).sort()).toEqual([1, 2, 41, 42]); expect((await x.call(an, 'GET', '/tasks/mates')).body.map((p: { id: number }) => p.id)).toEqual([41]);
  });
  it('giao nhiều người ra mỗi người một việc riêng', async () => { const r = await x.call(head, 'POST', '/tasks', { title: 'Nộp báo cáo', assigneeIds: [41, 42], steps: ['Đọc', 'Ghi'] }); expect([r.body.ids.length, r.body.message]).toEqual([2, 'Đã giao việc cho 2 người, mỗi người một việc riêng']); expect((await get(binh, r.body.ids[1])).steps.map((s: { text: string }) => s.text)).toEqual(['Đọc', 'Ghi']); });
  it('gửi kết quả, làm lại, duyệt; người làm không tự duyệt', async () => {
    const id = await make(head, { helpers: [42] }); expect((await act(an, id, 'send')).body.fields).toEqual({ result: 'Ghi kết quả' }); expect((await act(an, id, 'send', { result: 'Xong 20 hồ sơ' })).body.message).toMatch(/chờ duyệt$/); expect((await act(an, id, 'approve')).code).toBe(403); expect((await mail(head))[0]).toMatch(/chờ bạn duyệt$/); expect((await act(head, id, 'back')).body.fields).toEqual({ reason: 'Ghi lý do' });
    await act(head, id, 'back', { reason: 'Thiếu khoa Dược' }); expect(await get(an, id)).toMatchObject({ state: 'DOING', returned: true, returns: 1, returnNote: 'Thiếu khoa Dược' }); await act(an, id, 'send', { result: 'Đã bổ sung' }); expect((await act(head, id, 'approve')).code).toBe(200); expect(await get(binh, id)).toMatchObject({ state: 'DONE', result: 'Đã bổ sung', progress: 100 }); expect((await act(head, id, 'approve')).code).toBe(409);
  });
  it('từ chối thì về người giao, đổi người làm là giao lại', async () => {
    const id = await make(head); await act(an, id, 'decline', { reason: 'Đang trực' }); const l = (await x.call(head, 'GET', '/tasks?show=REVIEW')).body; expect(l.items.map((i: { id: number }) => i.id)).toContain(id); const d = await get(head, id); expect(d.reason).toBe('Đang trực');
    const body = { title: d.title, body: d.body, reviewerId: null, helpers: [], followers: [], startOn: null, dueAt: d.dueAt, level: 'HIGH', labels: [], repeat: null }; expect((await x.call(head, 'PUT', `/tasks/${id}`, { ...body, assigneeId: 42, updatedAt: d.updatedAt })).code).toBe(200); expect(await get(binh, id)).toMatchObject({ state: 'NEW', assigneeId: 42, reason: '' }); expect((await x.call(head, 'PUT', `/tasks/${id}`, { ...body, assigneeId: 41, updatedAt: d.updatedAt })).code).toBe(409); const log = (await x.call(root, 'GET', '/activities?area=task')).body.items.find((i: { summary: string }) => i.summary.startsWith('Sửa việc')); expect(log.changes).toEqual(expect.arrayContaining([{ field: 'assigneeId', before: 'Người An', after: 'Người Bình' }, { field: 'level', before: 'Bình thường', after: 'Quan trọng' }])); expect((await x.call(an, 'GET', `/tasks/${id}`)).code).toBe(404);
  });
  it('bản nháp chỉ người soạn thấy, chưa có người làm thì chưa giao được', async () => { const id = await make(head, { assigneeIds: [], draft: true }); expect((await x.call(root, 'GET', `/tasks/${id}`)).code).toBe(404); expect((await act(head, id, 'give')).code).toBe(403); expect((await x.call(head, 'DELETE', `/tasks/${id}`)).code).toBe(200); expect((await x.call(head, 'GET', `/tasks/${id}`)).code).toBe(404); });
});

describe('các bước, việc con, lặp lại, nhắc hạn', () => {
  it('đánh dấu bước là bắt đầu làm; người theo dõi chỉ xem', async () => {
    const id = await make(head, { steps: ['Một', 'Hai'], followers: [42] }), s = (await get(an, id)).steps; expect((await x.call(binh, 'PUT', `/tasks/${id}/steps/${s[0].id}`, { done: true })).code).toBe(403); await x.call(an, 'PUT', `/tasks/${id}/steps/${s[0].id}`, { done: true }); const d = await get(an, id); expect([d.state, d.steps[0].done, d.steps[0].by]).toEqual(['DOING', true, 'Người An']);
    const i = (await x.call(an, 'GET', '/tasks?show=MINE')).body.items.find((z: { id: number }) => z.id === id); expect([i.steps, i.stepsDone]).toEqual([2, 1]); await x.call(binh, 'POST', `/tasks/${id}/follow`, { on: false }); expect((await x.call(binh, 'GET', `/tasks/${id}`)).code).toBe(404);
  });
  it('còn việc con thì chưa xong được; việc con không chia tiếp', async () => {
    const id = await make(head), sub = await make(an, { title: 'Phần 1', parentId: id }); expect((await act(an, id, 'send', { result: 'Xong' })).body.message).toMatch(/^Còn việc con chưa xong/); expect((await x.call(an, 'POST', '/tasks', { title: 'Cấp ba', assigneeIds: [41], parentId: sub })).code).toBe(400); expect((await get(head, id)).subs).toHaveLength(1); await act(an, sub, 'finish'); expect((await act(an, id, 'send', { result: 'Xong' })).code).toBe(200);
  });
  it('xong việc lặp lại thì mở kỳ sau, kỳ cũ không sinh thêm', async () => {
    expect((await x.call(an, 'POST', '/tasks', { title: 'Sổ giao ban', assigneeIds: [41], repeat: { every: 'DAY', step: 1 } })).body.fields).toEqual({ dueAt: 'Việc lặp lại cần có hạn' }); const id = await make(an, { title: 'Sổ giao ban', steps: ['Ghi sổ'], dueAt: due(2), repeat: { every: 'DAY', step: 1, until: null } }), first = await get(an, id); expect((await act(an, id, 'finish')).body.message).toContain('Đã mở kỳ sau');
    const l = await x.db.select().from(t.tasks).where(eq(t.tasks.repeatOf, id)); expect(l).toHaveLength(1); expect(l[0]!.dueAt!.getTime() - Date.parse(first.dueAt)).toBe(86_400_000); expect((await get(an, l[0]!.id)).steps[0].done).toBe(false); await act(an, id, 'reopen', { reason: 'Thiếu' }); await act(an, id, 'finish'); expect(await x.db.select().from(t.tasks).where(eq(t.tasks.repeatOf, id))).toHaveLength(1);
  });
  it('việc lặp lại từ bản cũ không có hạn: xong thì kỳ sau tính từ lúc xong', async () => { const id = await make(an, { title: 'Không hạn', dueAt: null }); await x.db.update(t.tasks).set({ repeat: { every: 'DAY', step: 1, until: null } }).where(eq(t.tasks.id, id)); await act(an, id, 'finish'); const [n] = await x.db.select().from(t.tasks).where(eq(t.tasks.repeatOf, id)); expect(Math.round((n!.dueAt!.getTime() - Date.now()) / 3_600_000)).toBe(24); });
  it('nhắc trước hạn và báo quá hạn mỗi loại một lần, đổi hạn thì nhắc lại', async () => {
    const id = await make(head, { title: 'Việc cần nhắc', dueAt: due(3) }); await remindTasks(x.db, 24, true); expect((await mail(an))[0]).toMatch(/việc sắp đến hạn/); expect(await remindTasks(x.db, 24, true)).toBe(0); await remindTasks(x.db, 24, true, new Date(Date.now() + 4 * 3_600_000)); expect((await mail(head))[0]).toMatch(/quá hạn/);
    const d = await get(head, id); await x.call(head, 'PUT', `/tasks/${id}`, { title: d.title, body: '', assigneeId: 41, dueAt: due(5), level: 'NORMAL', updatedAt: d.updatedAt }); expect(await remindTasks(x.db, 24, true)).toBe(1);
  });
});

describe('xem, báo cáo, in', () => {
  it('đếm ở trang chủ, xuất Excel, bảng theo cột', async () => { const n = (await x.call(an, 'GET', '/tasks/turn')).body; expect(n.fresh).toBeGreaterThan(0); const b = (await x.call(head, 'GET', '/tasks?show=UNIT&board=true')).body; expect(b.items.some((i: { state: string }) => i.state === 'DONE')).toBe(true); expect((await x.call(head, 'GET', '/tasks/export?show=UNIT')).raw.subarray(0, 2).toString()).toBe('PK'); });
  it('báo cáo chỉ dành cho người có quyền giao việc và chỉ trong phạm vi', async () => {
    expect((await x.call(an, 'GET', '/tasks/report')).code).toBe(403); const r = (await x.call(head, 'GET', '/tasks/report')).body; expect(r.people.every((p: { unit: string }) => p.unit === 'Khoa Nội')).toBe(true); expect(r.total.given).toBe(r.people.reduce((s: number, p: { given: number }) => s + p.given, 0)); expect(r.weeks.reduce((s: number, w: { given: number }) => s + w.given, 0)).toBe(r.total.given);
    for (const as of ['pdf', 'xlsx', 'docx']) expect((await x.call(head, 'GET', `/tasks/report?as=${as}`)).raw.length).toBeGreaterThan(2000);
  });
  it('phiếu giao việc PDF và Word', async () => { const id = await make(head, { body: 'Soát 20 hồ sơ', steps: ['Lấy danh sách'] }); expect((await x.call(an, 'GET', `/tasks/${id}/print`)).raw.subarray(0, 4).toString()).toBe('%PDF'); expect((await x.call(an, 'GET', `/tasks/${id}/print?as=docx`)).raw.subarray(0, 2).toString()).toBe('PK'); });
});
