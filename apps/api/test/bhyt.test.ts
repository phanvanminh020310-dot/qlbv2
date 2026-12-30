import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import * as t from '../src/db/schema/index.ts';
import { PASSWORD_HASH as passwordHash, setup, type Jar } from './helpers.ts';

let x: Awaited<ReturnType<typeof setup>>, boss: Jar, desk: Jar, doc1: Jar, doc2: Jar, other: Jar;
const HEAD = ['STT', 'MA_LK', 'MA_THUOC', 'TEN_HOAT_CHAT', 'TEN_THUOC', 'MÃ BỆNH HIS', 'MÃ BỆNH YÊU CẦU', 'MÃ LỖI', 'MO_TA'];
const line = (code: string, drug: string, need = 'I10;E11.9', error = 'Thiếu mã bệnh chỉ định') => [1, code, `T${drug}`, `Hoạt chất ${drug}`, `Thuốc ${drug}`, 'J00;K29.7', need, error, ''];
async function book(sheets: Record<string, unknown[][]>) { const wb = new ExcelJS.Workbook(); for (const [n, rows] of Object.entries(sheets)) wb.addWorksheet(n).addRows(rows); return Buffer.from(await wb.xlsx.writeBuffer()); }
const send = async (file: Buffer, q: Record<string, string>, who = desk) => { const r = await x.app.inject({ method: 'POST', url: `/api/claims/import?${new URLSearchParams(q)}`, cookies: who, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, payload: file }); return { code: r.statusCode, body: r.json() }; };
const list = async (who: Jar, q = '') => (await x.call(who, 'GET', `/claims?${q}`)).body;
const move = (who: Jar, m: string, ids: number[], note = '') => x.call(who, 'POST', '/claims/move', { move: m, ids, note });

beforeAll(async () => {
  x = await setup(); await x.db.insert(t.people).values([{ id: 30, fullName: 'Lê Giám Định', unitId: 1 }, { id: 31, fullName: 'Nguyễn Văn An', unitId: 1 }, { id: 32, fullName: 'Trần Bình', unitId: 2 }]);
  await x.db.insert(t.accounts).values([[30, 'giamdinh'], [31, 'bsan'], [32, 'bsbinh']].map(([personId, username]) => ({ personId: personId as number, username: username as string, passwordHash })));
  await x.give(30, 'BAO_HIEM'); await x.db.insert(t.grants).values([31, 32].map((personId) => ({ personId, permission: 'claim.fix', scope: 'SELF' as const })));
  await x.db.insert(t.icdCodes).values([{ code: 'I10', key: 'I10', name: 'Tăng huyết áp vô căn', chapter: 'IX', block: 'I10' }, { code: 'E11', key: 'E11', name: 'Đái tháo đường típ 2', chapter: 'IV', block: 'E11', leaf: true }]);
  boss = (await x.login('quantri')).cookie; desk = (await x.login('giamdinh')).cookie; doc1 = (await x.login('bsan')).cookie; doc2 = (await x.login('bsbinh')).cookie; other = (await x.login('duocsi')).cookie;
});
afterAll(() => x.close());

describe('nhập tệp HIS', () => {
  const rows = { WARN_DM07: [HEAD, line('A1', '1'), line('A1', '2'), line('A1', '1'), line('a1 ', '1', 'i10;e11.9'), line('B2', '1'), line('', '9')], WARN_DM08: [HEAD, line('A1', '3', 'O80', 'Thuốc chống chỉ định')], 'Ghi chú': [['Người xuất'], ['Ai đó']] };
  it('xem thử không ghi gì, gom dòng theo lượt, bỏ dòng trùng và dòng thiếu mã', async () => {
    const r = await send(await book(rows), { name: 'Tuần 1.xlsx' }); expect(r.code, JSON.stringify(r.body)).toBe(200); expect([r.body.claims, r.body.issues]).toEqual([2, 4]);
    expect(r.body.sheets.map((s: { name: string; on: boolean; add: number; same: number; bad: number }) => [s.name, s.on, s.add, s.same, s.bad])).toEqual([['WARN_DM07', true, 3, 2, 1], ['WARN_DM08', true, 1, 0, 0], ['Ghi chú', false, 0, 0, 0]]);
    expect((await x.db.select().from(t.claims)).length).toBe(0);
  });
  it('lưu thành đợt mới, nhập lại đúng tệp đó thì không thêm gì', async () => {
    const f = await book(rows), r = await send(f, { name: 'Tuần 1.xlsx', save: '1' }); expect(r.body.message).toBe('Đã thêm 2 lượt khám, 4 dòng lỗi'); const again = await send(f, { name: 'Tuần 1.xlsx', batch: String(r.body.batchId) }); expect(again.body.message).toBe('Mọi dòng trong tệp đã có ở đợt này');
    expect((await send(f, { batch: String(r.body.batchId), save: '1' })).code).toBe(400); const l = await list(desk); expect(l.items.map((i: { code: string; issues: number }) => [i.code, i.issues])).toEqual([['A1', 3], ['B2', 1]]); expect(l.free).toBe(2);
    const more = await send(await book({ WARN_DM07: [HEAD, line('B2', '7'), line('C3', '1')] }), { batch: String(r.body.batchId), save: '1' }); expect([more.body.claims, more.body.issues]).toEqual([2, 2]); expect((await list(desk)).total).toBe(3);
  });
  it('đọc được tệp HIS có tiền tố trong thẻ', async () => {
    const zip = await JSZip.loadAsync(await book({ WARN_DM07: [HEAD, line('Z9', '1')] })); for (const n of ['xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml']) { const s = await zip.file(n)!.async('string'); zip.file(n, s.replace(/<(\/?)([a-zA-Z]+)(?=[\s>/])/g, '<$1x:$2').replace('xmlns=', 'xmlns:x=')); }
    const r = await send(await zip.generateAsync({ type: 'nodebuffer' }), { name: 'HIS.xlsx' }); expect(r.code, JSON.stringify(r.body)).toBe(200); expect(r.body.issues).toBe(1);
  });
  it('tệp có tên bác sĩ thì giao luôn, tên lạ thì để trống', async () => {
    const r = await send(await book({ L: [['MA_LK', 'MÃ LỖI', 'Bác sĩ'], ['D1', 'Sai mã', 'BS. Nguyễn Văn An'], ['D2', 'Sai mã', 'Người Lạ']] }), { name: 'Có bác sĩ.xlsx', save: '1' }); expect(r.body.auto).toBe(1);
    const got = (await list(desk, `batch=${r.body.batchId}`)).items; expect(got.map((i: { assignee: string }) => i.assignee)).toEqual(['Nguyễn Văn An', '']); expect((await x.call(doc1, 'GET', '/notices')).body.items[0].title).toBe('Bạn được giao 1 lượt BHYT cần sửa');
  });
  it('từ chối tệp hỏng và người không có quyền', async () => { expect((await send(Buffer.from('không phải excel'), {})).code).toBe(400); expect((await send(await book(rows), {}, doc1)).code).toBe(403); });
});

describe('giao và xử lý', () => {
  let a = 0, b2 = 0, c3 = 0; beforeAll(async () => { const m = new Map((await x.db.select().from(t.claims)).map((c) => [c.code, c.id])); a = m.get('A1')!; b2 = m.get('B2')!; c3 = m.get('C3')!; });
  it('giao nhiều lượt một lần, bác sĩ chỉ thấy lượt của mình', async () => {
    expect((await x.call(doc1, 'POST', '/claims/assign', { ids: [a], personId: 31 })).code).toBe(403); expect((await x.call(desk, 'POST', '/claims/assign', { ids: [a], personId: 1 })).code).not.toBe(500);
    const r = await x.call(desk, 'POST', '/claims/assign', { ids: [a, b2], personId: 31 }); expect(r.body.message).toMatch(/^Đã giao 2 lượt/); await x.call(desk, 'POST', '/claims/assign', { ids: [c3], personId: 32 });
    expect((await list(doc2)).items.map((i: { code: string }) => i.code)).toEqual(['C3']); expect((await x.call(doc2, 'GET', `/claims/${a}`)).code).toBe(404); expect((await x.call(other, 'GET', '/claims')).code).toBe(403);
  });
  it('lượt chưa giao thì không chuyển sang đang sửa', async () => { const [d2] = await x.db.select().from(t.claims).where(eq(t.claims.code, 'D2')); expect((await move(desk, 'CONFIRM', [d2!.id])).code).toBe(409); });
  it('không giao cho người đã nghỉ việc', async () => { const [p] = await x.db.insert(t.people).values({ fullName: 'Đã Nghỉ', active: false }).returning(); const r = await x.call(desk, 'POST', '/claims/assign', { ids: [a], personId: p!.id }); expect([r.code, r.body.fields.personId]).toEqual([400, 'Chọn người khác']); });
  it('bác sĩ sửa xong ngay được, không tự đối chiếu hay trả lại', async () => {
    expect((await move(doc2, 'FIX', [a])).code).toBe(404); expect((await move(doc1, 'FIX', [a])).code).toBe(200); expect((await move(doc1, 'CLOSE', [a])).code).toBe(409); expect((await move(doc1, 'BACK', [a], 'nhầm')).code).toBe(409);
    const d = (await x.call(desk, 'GET', `/claims/${a}`)).body; expect([d.state, d.steps.map((s: { label: string }) => s.label)]).toEqual(['FIXED', ['Giao', 'Nhận sửa', 'Sửa xong']]); expect(d.names.I10).toBe('Tăng huyết áp vô căn'); expect((await x.call(desk, 'GET', '/notices')).body.items[0].title).toBe('Nguyễn Văn An đã sửa xong 1 lượt BHYT');
  });
  it('trả lại phải có lý do và xoá dấu bước vừa lùi', async () => {
    expect((await move(desk, 'BACK', [a])).code).toBe(400); expect((await move(desk, 'BACK', [a], 'Còn thiếu mã')).code).toBe(200); const [r] = await x.db.select().from(t.claims).where(eq(t.claims.id, a)); expect([r!.state, r!.fixedAt, r!.confirmedBy]).toEqual(['CONFIRMED', null, 31]); expect((await x.call(doc1, 'GET', '/notices')).body.items[0].body).toBe('Còn thiếu mã');
  });
  it('làm theo bộ lọc chỉ đụng lượt đang khớp', async () => { await move(doc1, 'FIX', [a, b2]); const r = await x.call(desk, 'POST', '/claims/move', { move: 'CLOSE', all: { state: 'FIXED' } }); expect(r.body.message).toBe('Đối chiếu đạt: 2 lượt'); expect((await list(desk, 'state=CLOSED')).total).toBe(2); expect((await list(desk)).states).toMatchObject({ CLOSED: 2 }); });
  it('ghi ý kiến từng dòng, xong rồi thì khoá', async () => {
    const [i] = await x.db.select().from(t.claimIssues).where(eq(t.claimIssues.claimId, c3)); expect((await x.call(doc2, 'PUT', `/claims/issues/${i!.id}`, { keep: true })).code).toBe(400); expect((await x.call(doc2, 'PUT', `/claims/issues/${i!.id}`, { keep: true, reason: 'Đã hội chẩn' })).code).toBe(200); expect((await x.call(doc1, 'PUT', `/claims/issues/${i!.id}`, { keep: false })).code).toBe(404);
    expect((await x.call(desk, 'PUT', `/claims/${a}/note`, { note: 'x' })).code).toBe(409); expect((await x.call(doc2, 'PUT', `/claims/${c3}/note`, { note: 'Chờ bệnh nhân' })).code).toBe(200);
  });
  it('xoá đợt chỉ xoá lượt chưa xử lý, lượt đã xử lý giữ nguyên; hết lượt thì xoá luôn đợt', async () => {
    const find = async (name: string) => (await x.call(desk, 'GET', '/claim-batches')).body.find((y: { name: string }) => y.name === name), one = await find('Tuần 1'); expect([one.claims, one.issues, one.given, one.canRemove]).toEqual([3, 6, 1, true]); expect((await x.call(doc1, 'DELETE', `/claim-batches/${one.id}`)).code).toBe(403);
    const kept = await x.db.select().from(t.claims).where(eq(t.claims.state, 'CLOSED')), r = await x.call(desk, 'DELETE', `/claim-batches/${one.id}`); expect([r.code, r.body.message]).toEqual([200, 'Đã xoá 1 lượt chưa xử lý, giữ lại 2 lượt']); expect(await x.db.select().from(t.claims).where(eq(t.claims.batchId, one.id))).toEqual(kept); expect(await x.db.select().from(t.claimIssues).where(eq(t.claimIssues.claimId, c3))).toEqual([]);
    expect(await find('Tuần 1')).toMatchObject({ claims: 2, issues: 5, given: 0, canRemove: false }); expect((await x.call(desk, 'DELETE', `/claim-batches/${one.id}`)).body.message).toBe('Đợt này không còn lượt nào chưa xử lý để xoá');
    const two = await find('Có bác sĩ'); expect((await x.call(desk, 'DELETE', `/claim-batches/${two.id}`)).body.message).toBe('Đã xoá đợt Có bác sĩ'); expect(await find('Có bác sĩ')).toBeUndefined(); expect((await x.call(boss, 'GET', '/activities?area=claim')).body.items[0].summary).toBe('Xoá đợt BHYT Có bác sĩ, 2 lượt chưa xử lý. Trong số bị xoá có 1 lượt đã giao');
  });
  it('tìm theo hoạt chất không dấu; tải Excel', async () => {
    expect((await list(desk, 'state=ALL&q=t7')).items.map((i: { code: string }) => i.code)).toEqual(['B2']); const r = await x.app.inject({ url: '/api/claims/export?state=ALL', cookies: desk }); expect(r.statusCode).toBe(200); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.rawPayload as unknown as ArrayBuffer); expect(wb.worksheets[0]!.rowCount).toBeGreaterThan(8);
  });
  it('nhật ký đọc được', async () => { const r = (await x.call(boss, 'GET', '/activities?area=claim')).body; expect(r.items.length).toBeGreaterThan(5); });
});

describe('giao cho mọi nhân viên đang làm việc', () => {
  it('danh sách gồm cả người chưa có quyền, trừ người nghỉ việc và hồ sơ đã xoá', async () => {
    await x.db.insert(t.people).values([{ fullName: 'Vũ Chưa Quyền', unitId: 2 }, { fullName: 'Đã Xoá', deletedAt: new Date() }]);
    const names = (await x.call(desk, 'GET', '/claims/people')).body.map((p: { name: string }) => p.name);
    expect(names).toContain('Vũ Chưa Quyền'); expect(names).toContain('Bùi Hữu Nam'); expect(names).not.toContain('Đã Nghỉ'); expect(names).not.toContain('Đã Xoá');
  });
  it('giao cho người chưa có quyền thì tự cấp duy nhất sửa việc của mình, ghi nhật ký, không thấy việc người khác', async () => {
    const [p] = await x.db.insert(t.people).values({ fullName: 'Phạm Mới Nhận', unitId: 2 }).returning(), [q] = await x.db.insert(t.people).values({ fullName: 'Chưa Được Giao', unitId: 2 }).returning();
    await x.db.insert(t.accounts).values({ personId: p!.id, username: 'moinhan', passwordHash });
    const [batch] = await x.db.insert(t.claimBatches).values({ name: 'Đợt giao mới' }).returning();
    const rows = await x.db.insert(t.claims).values([{ batchId: batch!.id, code: 'M1' }, { batchId: batch!.id, code: 'M2' }, { batchId: batch!.id, code: 'M3', assigneeId: 31 }]).returning();
    const me = (await x.login('moinhan')).cookie;
    expect((await x.call(me, 'GET', '/claims')).code).toBe(403);
    const r = await x.call(desk, 'POST', '/claims/assign', { ids: [rows[0]!.id], personId: p!.id }); expect(r.code, JSON.stringify(r.body)).toBe(200);
    const grants = await x.db.select().from(t.grants).where(eq(t.grants.personId, p!.id));
    expect(grants.map((g) => [g.permission, g.scope, g.unitIds, g.expiresAt, g.grantedBy])).toEqual([['claim.fix', 'SELF', [], null, 30]]);
    expect(await x.db.select().from(t.grants).where(eq(t.grants.personId, q!.id))).toEqual([]);
    const access = (await x.call(me, 'GET', '/auth/me')).body.access; expect(Object.keys(access)).toEqual(['claim.fix']); expect(access['claim.fix']).toEqual([]);
    expect((await list(me, 'state=ALL')).items.map((i: { code: string }) => i.code)).toEqual(['M1']);
    expect((await x.call(me, 'GET', `/claims/${rows[2]!.id}`)).code).toBe(404);
    expect((await x.call(me, 'POST', '/claims/assign', { ids: [rows[1]!.id], personId: p!.id })).code).toBe(403);
    const log = (await x.call(boss, 'GET', '/activities?area=account')).body.items;
    expect(log.some((i: { summary: string }) => i.summary.includes('Tự cấp') && i.summary.includes('Phạm Mới Nhận'))).toBe(true);
    // Giao lần nữa không cấp trùng, không ghi nhật ký cấp quyền lần hai.
    expect((await x.call(desk, 'POST', '/claims/assign', { ids: [rows[1]!.id], personId: p!.id })).code).toBe(200);
    expect((await x.db.select().from(t.grants).where(eq(t.grants.personId, p!.id))).length).toBe(1);
    expect((await x.call(boss, 'GET', '/activities?area=account')).body.items.filter((i: { summary: string }) => i.summary.includes('Tự cấp') && i.summary.includes('Phạm Mới Nhận')).length).toBe(1);
  });
  it('quyền sửa lỗi đã hết hạn thì giao việc cấp lại phạm vi việc của mình', async () => {
    const [p] = await x.db.insert(t.people).values({ fullName: 'Hết Hạn Quyền', unitId: 1 }).returning();
    await x.db.insert(t.grants).values({ personId: p!.id, permission: 'claim.fix', scope: 'ALL', expiresAt: new Date(Date.now() - 86_400_000) });
    const [batch] = await x.db.insert(t.claimBatches).values({ name: 'Đợt hết hạn' }).returning(), [row] = await x.db.insert(t.claims).values({ batchId: batch!.id, code: 'H1' }).returning();
    expect((await x.call(desk, 'POST', '/claims/assign', { ids: [row!.id], personId: p!.id })).code).toBe(200);
    const grants = await x.db.select().from(t.grants).where(eq(t.grants.personId, p!.id));
    expect(grants.map((g) => [g.permission, g.scope, g.expiresAt])).toEqual([['claim.fix', 'SELF', null]]);
  });
});

describe('mã bệnh', () => {
  it('thêm mã con thì mã cha không còn là mã cuối, không đổi được mã', async () => {
    const r = await x.call(desk, 'POST', '/icd', { code: 'e119', name: 'Đái tháo đường típ 2 không biến chứng' }); expect(r.code, JSON.stringify(r.body)).toBe(201); const [p] = await x.db.select().from(t.icdCodes).where(eq(t.icdCodes.key, 'E11')); expect(p!.leaf).toBe(false);
    const l = (await x.call(doc1, 'GET', '/icd?q=E11.9')).body.items; expect([l[0].code, l[0].chapter]).toEqual(['E11.9', 'IV']); expect((await x.call(doc1, 'GET', '/icd?q=dai thao duong')).body.total).toBe(2); expect((await x.call(desk, 'PUT', `/icd/${r.body.id}`, { code: 'E118', name: 'x' })).code).toBe(400); expect((await x.call(doc1, 'POST', '/icd', { code: 'J00', name: 'x' })).code).toBe(403); expect((await x.call(desk, 'POST', '/icd', { code: '11', name: 'x' })).code).toBe(400);
  });
  it('nhập Excel: xem thử rồi mới lưu', async () => {
    const f = await book({ A: [['MA_BENH', 'TEN_BENH'], ['I10', 'Tăng huyết áp vô căn'], ['J00', 'Viêm mũi họng cấp'], ['J01.0', 'Viêm xoang hàm cấp']] }), go = async (save: string) => (await x.app.inject({ method: 'POST', url: `/api/icd/import?save=${save}`, cookies: desk, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, payload: f })).json();
    expect(await go('0')).toMatchObject({ add: 2, same: 1, change: 0, errors: [] }); expect((await x.db.select().from(t.icdCodes)).length).toBe(3); expect((await go('1')).message).toBe('Đã thêm 2, sửa 0 mã');
  });
});
