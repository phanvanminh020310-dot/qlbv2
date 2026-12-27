import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { DEFAULT_FLOW, DOC_KINDS, parseDoc } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { contentHash } from '../src/record/requests.ts';
import { PASSWORD_HASH as passwordHash, setup, type Jar } from './helpers.ts';

let x: Awaited<ReturnType<typeof setup>>, boss: Jar, doc: Jar, nurse: Jar, plan: Jar, bh: Jar, tc: Jar, other: Jar, flowId = 0;
const form = (p: object = {}) => ({ requesterId: 41, unitId: 1, patient: 'Nguyễn Thị Hoa', birth: '1980', visitCode: 'KCB01', cardNo: 'TN479', reason: 'Chọn nhầm mã', content: 'Sửa I10 thành I11', inOn: '2026-12-01', outOn: '2026-12-05', ...p });
const make = async (who: Jar, p: object = {}) => { const r = await x.call(who, 'POST', '/records', form(p)); expect(r.code, JSON.stringify(r.body)).toBe(201); return r.body.id as number; };
const get = async (who: Jar, id: number) => (await x.call(who, 'GET', `/records/${id}`)).body;
const sign = (who: Jar, id: number, note = '') => x.call(who, 'POST', `/records/${id}/sign`, { note });
const put = (path: string, who: Jar, data: Buffer) => x.app.inject({ method: 'POST', url: `/api${path}`, cookies: who, headers: { 'content-type': 'application/octet-stream' }, payload: data });

beforeAll(async () => {
  x = await setup(); const l = [[41, 'bshoa', 1], [42, 'ddlan', 1], [43, 'kehoach', 2], [44, 'baohiem', 2], [45, 'taichinh', 2], [46, 'nguoila', 2]] as const;
  await x.db.insert(t.people).values(l.map(([id, u, unitId]) => ({ id, fullName: `Người ${u}`, unitId }))); await x.db.insert(t.accounts).values(l.map(([personId, username]) => ({ personId, username, passwordHash })));
  await x.give(43, 'KE_HOACH'); await x.give(44, 'BAO_HIEM'); await x.give(45, 'TAI_CHINH'); const g = async (u: string) => (await x.login(u)).cookie;
  boss = await g('quantri'); doc = await g('bshoa'); nurse = await g('ddlan'); plan = await g('kehoach'); bh = await g('baohiem'); tc = await g('taichinh'); other = await g('nguoila');
});
afterAll(() => x.close());

describe('lập và ký', () => {
  let id = 0;
  it('điều dưỡng lập hộ, chỉ người đề nghị ký được bước đầu', async () => {
    id = await make(nurse); expect((await sign(nurse, id)).code).toBe(403); expect((await sign(boss, id)).code).toBe(403); expect((await x.call(doc, 'GET', '/notices')).body.items[0].title).toBe(`Phiếu SDS-000${id} chờ bạn ký`);
    const l = (await x.call(doc, 'GET', '/records')).body; expect([l.show, l.counts.TURN, l.items[0].myTurn]).toEqual(['TURN', 1, true]); expect((await x.call(doc, 'GET', '/records/turn')).body.count).toBe(1);
  });
  it('người không liên quan không thấy phiếu', async () => { expect((await x.call(other, 'GET', `/records/${id}`)).code).toBe(404); expect((await x.call(other, 'GET', '/records')).body.counts.ALL).toBe(0); expect((await x.call(other, 'GET', `/talk/record/${id}`)).code).toBe(404); expect((await x.call(other, 'GET', `/records/${id}/print`)).code).toBe(404); });
  it('ký lần lượt đúng người, đúng thứ tự, xong thì báo người lập', async () => {
    expect((await sign(plan, id)).code).toBe(403); expect((await sign(doc, id)).body.message).toContain('Kế hoạch tổng hợp duyệt'); expect((await sign(bh, id)).code).toBe(403); expect((await sign(plan, id, 'Đồng ý')).code).toBe(200); expect((await sign(plan, id)).code).toBe(403);
    expect((await sign(bh, id)).code).toBe(200); expect((await sign(tc, id)).body.message).toMatch(/ký xong$/); const d = await get(doc, id); expect([d.state, d.steps.map((s: { state: string; intact: boolean }) => [s.state, s.intact])]).toEqual(['DONE', Array(4).fill(['DONE', true])]); expect((await x.call(nurse, 'GET', '/notices')).body.items[0].title).toMatch(/ký xong$/); expect((await sign(tc, id)).code).toBe(409);
  });
  it('sửa thẳng nội dung trong cơ sở dữ liệu thì chữ ký báo không còn khớp', async () => { await x.db.update(t.recordRequests).set({ content: 'Nội dung khác' }).where(eq(t.recordRequests.id, id)); expect((await get(doc, id)).steps[0].intact).toBe(false); });
  it('dấu vân tay tính đúng như phần mềm cũ', () => { expect(contentHash({ code: 'SDS-0001', patient: 'A', visitCode: '1', cardNo: '2', reason: 'r', content: 'c', amount: '' }, 'DE_NGHI')).toBe('afaa06cf0cbbf3786556f6579cd15dc6'); });
  it('người đề nghị tự lập thì ký luôn khi gửi', async () => { const r = await x.call(doc, 'POST', '/records', form({ visitCode: 'KCB02', cardNo: '', sign: true })); expect(r.body.message).toMatch(/^Đã lập và ký/); expect((await get(doc, r.body.id)).step).toBe(1); });
  it('hồ sơ còn phiếu chưa xong thì hỏi lại', async () => { const r = await x.call(nurse, 'POST', '/records', form({ visitCode: 'kcb02', cardNo: '' })); expect([r.code, r.body.fields.visitCode]).toEqual([409, 'Đã có phiếu chưa xong']); expect((await x.call(nurse, 'GET', '/records/same?visitCode=kcb02')).body).toHaveLength(1); expect(await make(nurse, { visitCode: 'kcb02', cardNo: '', anyway: true })).toBeGreaterThan(0); });
  it('kiểm tra ngày và người đề nghị', async () => { expect((await x.call(doc, 'POST', '/records', form({ visitCode: 'K9', outOn: '2026-11-01' }))).body.fields.outOn).toBeTruthy(); expect((await x.call(doc, 'POST', '/records', form({ visitCode: 'K9', cardNo: '', requesterId: 9999 }))).body.fields.requesterId).toBeTruthy(); });
});

it('phiếu mới lập nhất luôn lên đầu ở mọi mục; lập cùng lúc thì phiếu gấp đứng trước', async () => {
  const mk = async (visitCode: string, at: string, urgent: boolean) => { const id = await make(doc, { visitCode, cardNo: '', urgent }); await x.db.update(t.recordRequests).set({ createdAt: new Date(at), since: new Date(at) }).where(eq(t.recordRequests.id, id)); return id; };
  const old = await mk('T1', '2030-01-01T08:00:00Z', true), usual = await mk('T3', '2030-01-02T09:00:00Z', false), hurry = await mk('T4', '2030-01-02T09:00:00Z', true), last = await mk('T2', '2030-01-03T08:00:00Z', false);
  for (const [who, show] of [[doc, 'TURN'], [doc, 'MINE'], [boss, 'OPEN'], [boss, 'ALL']] as const) expect((await x.call(who, 'GET', `/records?show=${show}`)).body.items.slice(0, 4).map((r: { id: number }) => r.id), show).toEqual([last, hurry, usual, old]);
  for (const id of [old, usual, hurry, last]) await x.call(doc, 'POST', `/records/${id}/cancel`, { reason: 'Thử xong' });
});
describe('trả lại, rút về, huỷ', () => {
  it('trả lại phải có lý do; sửa rồi ký lại từ đầu', async () => {
    const id = await make(doc, { visitCode: 'R1', cardNo: '', sign: true }); expect((await x.call(plan, 'POST', `/records/${id}/return`, { reason: '' })).code).toBe(400); expect((await x.call(doc, 'PUT', `/records/${id}`, form({ visitCode: 'R1', cardNo: '' }))).code).toBe(409);
    expect((await x.call(plan, 'POST', `/records/${id}/return`, { reason: 'Ghi rõ mã' })).code).toBe(200); let d = await get(doc, id); expect([d.state, d.step, d.returns, d.returnNote, d.steps[0].state]).toEqual(['RETURNED', 0, 1, 'Ghi rõ mã', 'NOW']);
    expect((await x.call(doc, 'PUT', `/records/${id}`, { ...form({ visitCode: 'R1', cardNo: '', content: 'Sửa I10 thành I11.0' }), updatedAt: d.updatedAt })).code).toBe(200); expect((await x.call(doc, 'PUT', `/records/${id}`, { ...form({ visitCode: 'R1' }), updatedAt: d.updatedAt })).code).toBe(409);
    await sign(doc, id); d = await get(doc, id); expect([d.state, d.step, d.returnNote, d.steps[0].intact]).toEqual(['WAIT', 1, '', true]); const h = (await x.call(doc, 'GET', `/talk/record/${id}/history`)).body.map((e: { action: string }) => e.action); expect(h).toEqual(['SIGN', 'UPDATE', 'RETURN', 'SIGN', 'CREATE']);
  });
  it('rút về được khi bước sau chưa ký', async () => { const id = await make(doc, { visitCode: 'R2', cardNo: '', sign: true }); expect((await x.call(nurse, 'POST', `/records/${id}/recall`, {})).code).toBe(404); expect((await x.call(doc, 'POST', `/records/${id}/recall`, {})).code).toBe(200); await sign(doc, id); await sign(plan, id); expect((await x.call(doc, 'POST', `/records/${id}/recall`, {})).code).toBe(409); });
  it('huỷ thì không ký, không ghi thêm được', async () => { const id = await make(doc, { visitCode: 'R3', cardNo: '' }); expect((await x.call(doc, 'POST', `/records/${id}/cancel`, { reason: 'Lập nhầm' })).code).toBe(200); expect((await sign(doc, id)).code).toBe(409); expect((await x.call(doc, 'POST', `/talk/record/${id}/comments`, { body: 'a' })).code).toBe(409); });
  it('ký nhiều phiếu một lượt, bỏ qua phiếu không chờ mình', async () => { const a = await make(doc, { visitCode: 'M1', cardNo: '', sign: true }), b = await make(doc, { visitCode: 'M2', cardNo: '', sign: true }), c = await make(doc, { visitCode: 'M3', cardNo: '' }); const r = await x.call(plan, 'POST', '/records/sign', { ids: [a, b, c] }); expect(r.body.message).toMatch(/^Đã ký 2 phiếu\. 1 phiếu giữ nguyên/); });
});

describe('quy trình', () => {
  const steps = () => structuredClone(DEFAULT_FLOW);
  it('chỉ người được giao mới sửa quy trình', async () => { expect((await x.call(doc, 'GET', '/record-flows')).code).toBe(403); const l = (await x.call(boss, 'GET', '/record-flows')).body; flowId = l[0].id; expect([l.length, l[0].isDefault, l[0].empty]).toEqual([1, true, []]); });
  it('đổi người ký thì phiếu đang ký dùng ngay người mới', async () => {
    const id = await make(doc, { visitCode: 'Q1', cardNo: '', sign: true }), l = steps(); l[1]!.people = [46]; expect((await sign(other, id)).code).toBe(404); expect((await x.call(boss, 'PUT', `/record-flows/${flowId}`, { name: 'Quy trình chung', isDefault: true, steps: l })).code).toBe(200); expect((await sign(other, id)).code).toBe(200); expect((await get(other, id)).step).toBe(2);
  });
  it('đổi các bước thì phiếu cũ vẫn theo bước cũ, phiếu mới theo bước mới', async () => {
    const old = await make(doc, { visitCode: 'Q2', cardNo: '', sign: true }), l = steps().slice(0, 2), r = await x.call(boss, 'PUT', `/record-flows/${flowId}`, { name: 'Quy trình gọn', isDefault: true, steps: l }); expect(r.body.id).not.toBe(flowId); expect((await get(doc, old)).steps).toHaveLength(4);
    const now = await make(doc, { visitCode: 'Q3', cardNo: '', sign: true }); expect((await sign(plan, now)).body.message).toMatch(/ký xong$/); expect((await sign(plan, old)).body.message).toContain('Bảo hiểm'); expect((await x.call(boss, 'GET', '/record-flows')).body).toHaveLength(1); flowId = r.body.id;
  });
  it('quy trình riêng của khoa được dùng trước; không trùng khoa', async () => {
    const l = steps().slice(0, 1), r = await x.call(boss, 'POST', '/record-flows', { name: 'Riêng khoa 2', unitIds: [2], steps: l }); expect(r.code).toBe(201); expect((await x.call(boss, 'POST', '/record-flows', { name: 'Trùng', unitIds: [2], steps: l })).code).toBe(409); const id = await make(other, { visitCode: 'Q4', cardNo: '', requesterId: 46, unitId: 2, sign: true }); expect((await get(other, id)).state).toBe('DONE');
    expect((await x.call(boss, 'DELETE', `/record-flows/${r.body.id}`)).code).toBe(409); expect((await x.call(boss, 'DELETE', `/record-flows/${flowId}`)).code).toBe(409);
  });
  it('từ chối quy trình thiếu người ký', async () => { const l = steps(); l[2]!.roles = []; expect((await x.call(boss, 'POST', '/record-flows', { name: 'Lỗi', steps: l })).code).toBe(400); });
});

describe('trao đổi, tệp, bản in', () => {
  let id = 0; const png = Buffer.from('89504e470d0a1a0a0000', 'hex'); beforeAll(async () => { id = await make(doc, { visitCode: 'T1', cardNo: '', sign: true }); });
  it('trao đổi báo cho người liên quan, chỉ người viết xoá được', async () => { expect((await x.call(plan, 'POST', `/talk/record/${id}/comments`, { body: 'Thiếu ngày' })).code).toBe(201); expect((await x.call(doc, 'GET', '/notices')).body.items[0].body).toBe('Thiếu ngày'); const c = (await x.call(doc, 'GET', `/talk/record/${id}`)).body.comments[0]; expect(c.can).toBe(false); expect((await x.call(doc, 'DELETE', `/talk/record/${id}/comments/${c.id}`)).code).toBe(403); expect((await x.call(plan, 'DELETE', `/talk/record/${id}/comments/${c.id}`)).code).toBe(200); });
  it('đính kèm xét theo nội dung tệp, đọc lại đúng từng byte', async () => {
    expect((await put(`/talk/record/${id}/files?name=a.png`, doc, Buffer.from('<script>'))).statusCode).toBe(400); expect((await put(`/talk/record/${id}/files?name=a.exe`, doc, png)).statusCode).toBe(400); expect((await put(`/talk/record/${id}/files?name=${encodeURIComponent('Ảnh chụp.png')}`, doc, png)).statusCode).toBe(201); const f = (await x.call(plan, 'GET', `/talk/record/${id}`)).body.files[0]; expect([f.name, f.can]).toEqual(['Ảnh chụp.png', false]);
    const r = await x.app.inject({ url: `/api/talk/record/${id}/files/${f.id}`, cookies: plan }); expect([r.rawPayload.equals(png), r.headers['content-type']]).toEqual([true, 'image/png']); expect((await x.app.inject({ url: `/api/talk/record/${id}/files/${f.id}`, cookies: other })).statusCode).toBe(404); expect((await x.call(plan, 'DELETE', `/talk/record/${id}/files/${f.id}`)).code).toBe(403); expect((await put(`/talk/record/${id}/files?name=to.png`, doc, Buffer.concat([png, Buffer.alloc(13 * 1_048_576)]))).statusCode).toBe(413);
  });
  it('in ra PDF và Word, dùng được mẫu tự sửa', async () => {
    const p = await x.app.inject({ url: `/api/records/${id}/print`, cookies: doc }); expect(p.rawPayload.subarray(0, 4).toString()).toBe('%PDF'); expect((await x.app.inject({ url: `/api/records/${id}/print?as=docx`, cookies: doc })).rawPayload.subarray(0, 2).toString()).toBe('PK');
    const y = { kind: 'record', name: 'Mẫu ngắn', body: '# {soPhieu}\n@khoi ky_so' }; expect((await x.call(doc, 'POST', '/doc-templates', y)).code).toBe(403); expect((await x.call(boss, 'POST', '/doc-templates', { ...y, body: '{khongCo}' })).code).toBe(400); expect((await x.call(boss, 'POST', '/doc-templates', y)).code).toBe(201); expect((await x.app.inject({ url: `/api/records/${id}/print`, cookies: doc })).statusCode).toBe(200); expect((await get(doc, id)).templates).toHaveLength(1);
    expect((await x.app.inject({ method: 'POST', url: '/api/doc-templates/preview', cookies: boss, payload: { kind: 'record', body: DOC_KINDS.record.body } })).statusCode).toBe(200);
  });
  it('dữ liệu có dấu định dạng không làm đổi kiểu văn bản', () => { expect(parseDoc('{a}\n?{b}\n- {a} x', { a: '# **x** | y', b: '' })).toEqual([{ kind: 'text', spans: [{ text: '# **x** | y' }] }, { kind: 'bullet', spans: [{ text: '# **x** | y x' }] }]); });
  it('tải Excel và tìm không dấu', async () => { expect((await x.app.inject({ url: '/api/records/export', cookies: plan })).rawPayload.subarray(0, 2).toString()).toBe('PK'); expect((await x.call(plan, 'GET', '/records?show=ALL&q=nguyen%20hoa')).body.total).toBeGreaterThan(3); });
});
