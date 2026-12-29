import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { addDays, today } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { remindDues } from '../src/asset/reports.ts';
import { setup, type Jar } from './helpers.ts';

let x: Awaited<ReturnType<typeof setup>>, boss: Jar, keeper: Jar, judge: Jar, head: Jar, plainUser: Jar;
const year = Number(today().slice(0, 4)), day = `${year}-01-05`;
const base = { bookId: 1, groupId: 1, name: 'Máy tính để bàn', unitName: 'Cái', quantity: 1, condition: 'GOOD', gotOn: `${year - 3}-03-10`, usedOn: `${year - 3}-03-10`, cost: 20_000_000, lifeMonths: 60, rate: 20 };
const make = async (more: object = {}, who = keeper) => { const r = await x.call(who, 'POST', '/assets', { ...base, unitId: 1, ...more }); expect(r.body.message, JSON.stringify(r.body)).toMatch(/^Đã thêm/); return r.body.ids as number[]; };
const row = async (id: number) => (await x.db.select().from(t.assets).where(eq(t.assets.id, id)))[0]!;
const voucher = (kind: string, ids: number[], more: object = {}) => ({ kind, day: today(), reason: 'Thử', lines: ids.map((assetId) => ({ assetId })), ...more });
const edit = async (id: number, more: object, who = keeper) => { const { body } = await x.call(who, 'GET', `/assets/${id}`); return x.call(who, 'PUT', `/assets/${id}`, { ...body, ...more }); };
/** Lập, gửi, duyệt luôn. */
const done = async (kind: string, ids: number[], more: object = {}) => { const r = await x.call(keeper, 'POST', '/vouchers', voucher(kind, ids, { send: true, ...more })); expect(r.code, JSON.stringify(r.body)).toBe(201); const y = await x.call(judge, 'POST', `/vouchers/${r.body.id}/decide`, { ok: true }); expect(y.code, JSON.stringify(y.body)).toBe(200); return r.body.id as number; };
const take = async (more: object = {}) => { const r = await x.call(keeper, 'POST', '/stocktakes', { name: 'Kiểm kê cuối năm', scope: { bookIds: [], groupIds: [], unitIds: [], placeIds: [], store: true }, plannedOn: null, blind: false, committee: [], memberIds: [], ...more }); expect(r.code, JSON.stringify(r.body)).toBe(201); const s = await x.call(keeper, 'POST', `/stocktakes/${r.body.id}/start`); expect(s.code, JSON.stringify(s.body)).toBe(200); return r.body.id as number; };
const book = async (url: string, who: Jar) => { const r = await x.app.inject({ method: 'GET', url, cookies: who }), wb = new ExcelJS.Workbook(); expect(r.statusCode).toBe(200); await wb.xlsx.load(r.rawPayload as never); return wb; };
const end = (id: number) => x.call(keeper, 'POST', `/stocktakes/${id}/cancel`, { reason: 'Thử xong' });
let seq = 0; const scan = (id: number, code: string, more: object = {}, who = keeper) => x.call(who, 'POST', `/stocktakes/${id}/scan`, { scans: [{ clientId: `may-${++seq}-aaaaaaaa`, code, at: new Date().toISOString(), ...more }] });
const lineOf = async (take: number, asset: number) => (await x.db.select().from(t.stocktakeLines).where(sql`stocktake_id = ${take} and asset_id = ${asset}`))[0]!;

beforeAll(async () => {
  x = await setup(); await x.db.insert(t.people).values([{ id: 20, fullName: 'Phạm Thu Kho', unitId: 2 }, { id: 21, fullName: 'Vũ Kế Toán', unitId: 2 }]);
  const { PASSWORD_HASH: passwordHash } = await import('./helpers.ts'); await x.db.insert(t.accounts).values([{ personId: 20, username: 'thukho', passwordHash }, { personId: 21, username: 'ketoan', passwordHash }]);
  const roles = await x.db.select().from(t.roles), can = (...p: string[]) => roles.find((r) => p.every((q) => (r.permissions as string[]).includes(q)) && r.code !== 'SUPER_ADMIN')!.code; await x.give(20, can('asset.edit', 'asset.count')); await x.give(21, can('asset.finance'));
  await x.db.insert(t.grants).values({ personId: 21, permission: 'asset.approve', scope: 'ALL' }); await x.db.insert(t.grants).values({ personId: 20, permission: 'asset.setup', scope: 'ALL' });
  await x.db.insert(t.assetBooks).values({ id: 1, code: 'CNTT', name: 'Công nghệ thông tin', shortName: 'CNTT', prefix: 'CNTT', fields: [{ key: 'ram', label: 'RAM', type: 'text', options: [], section: '', inList: true, aliases: ['Bộ nhớ'] }] });
  await x.db.insert(t.assetGroups).values([{ id: 1, bookId: 1, code: 'MT', name: 'Máy tính', prefix: 'MT', rate: 20 }, { id: 2, bookId: 1, parentId: 1, code: 'XT', name: 'Máy xách tay', prefix: 'XT', rate: 20 }, { id: 3, bookId: 1, code: 'CC', name: 'Công cụ', prefix: 'CC', nature: 'TOOL' }]);
  await x.db.insert(t.places).values([{ id: 1, unitId: 1, code: 'P1', name: 'Phòng hành chính' }, { id: 2, unitId: 2, code: 'P2', name: 'Phòng cấp phát' }, { id: 3, code: 'K1', name: 'Kho chung', kind: 'STORE' }]);
  await x.db.insert(t.wearPolicies).values({ id: 1, name: 'Theo hồ sơ', fromYear: 1900, useAssetRate: true, spread: true, firstYear: 'FULL' });
  for (const b of ['asset_books', 'asset_groups', 'places', 'wear_policies', 'people']) await x.db.execute(`select setval(pg_get_serial_sequence('${b}','id'), (select max(id) from ${b}))`);
  boss = (await x.login('quantri')).cookie; keeper = (await x.login('thukho')).cookie; judge = (await x.login('ketoan')).cookie; head = (await x.login('truongkhoa')).cookie; plainUser = (await x.login('duocsi')).cookie;
});
afterAll(() => x.close());

describe('hồ sơ', () => {
  it('cấp mã nối tiếp và không cấp lại mã đã xoá', async () => {
    const [a1, a2] = await make({ serials: ['SN-1', 'SN-2'], copies: 2 }); expect([(await row(a1!)).code, (await row(a2!)).code]).toEqual(['CNTT-MT-000001', 'CNTT-MT-000002']);
    expect((await x.call(keeper, 'DELETE', `/assets/${a2}`)).code).toBe(200); const [a3] = await make(); expect((await row(a3!)).code).toBe('CNTT-MT-000003');
    const dup = await x.call(keeper, 'POST', '/assets', { ...base, unitId: 1, serial: 'sn-1' }); expect([dup.code, dup.body.fields.serial]).toEqual([409, 'Đã có ở tài sản CNTT-MT-000001']);
  });
  it('chỉ thấy khoa mình, không thấy nguyên giá khi không có quyền', async () => {
    const [far] = await make({ unitId: 2 }), l = await x.call(head, 'GET', '/assets'); expect(l.body.items.length).toBeGreaterThan(0); expect(l.body.items.every((r: { unitId: number }) => r.unitId === 1)).toBe(true);
    expect((await x.call(head, 'GET', `/assets/${far}`)).code).toBe(403); expect((await x.call(plainUser, 'POST', '/assets', { ...base, unitId: 2 })).code).toBe(403);
  });
  it('sửa hồ sơ: phòng khoa khác bị chặn, người khác vừa sửa thì báo', async () => {
    const [id] = await make(), old = (await x.call(keeper, 'GET', `/assets/${id}`)).body; expect((await edit(id!, { placeId: 2 })).body.message).toBe('Vị trí Phòng cấp phát thuộc khoa khác'); expect((await edit(id!, { placeId: 1, extra: { ram: '16GB' } })).code).toBe(200);
    expect((await x.call(keeper, 'PUT', `/assets/${id}`, { ...old, name: 'Khác' })).code).toBe(409); expect((await x.call(keeper, 'GET', '/assets?q=16gb')).body.total).toBe(1);
  });
  it('quét tem cũ in đường dẫn và tem mới in mã đều ra đúng tài sản', async () => { const [id] = await make({ serial: 'TEM-9' }), code = (await row(id!)).code; for (const q of [code, `http://qlbs.vn/ts/${code}`, 'tem-9']) expect((await x.call(keeper, 'GET', `/assets/find?code=${encodeURIComponent(q)}`)).body.id).toBe(id); });
});

describe('chứng từ', () => {
  it('điều chuyển đổi khoa, bỏ phòng và người giữ cũ; huỷ thì trả về đúng như trước', async () => {
    const [id] = await make({ placeId: 1, holderId: 2 }), v = await done('TRANSFER', [id!], { toUnitId: 2 }); expect(await row(id!)).toMatchObject({ unitId: 2, placeId: null, holderId: null, status: 'USED' });
    expect((await x.call(judge, 'POST', `/vouchers/${v}/undo`, { reason: 'Nhầm' })).code).toBe(200); expect(await row(id!)).toMatchObject({ unitId: 1, placeId: 1, holderId: 2 });
  });
  it('người lập không tự duyệt; trả lại rồi sửa gửi lại được', async () => {
    const [id] = await make(), r = await x.call(keeper, 'POST', '/vouchers', voucher('BREAK', [id!], { send: true })); await x.db.insert(t.grants).values({ personId: 20, permission: 'asset.approve', scope: 'ALL' }); keeper = (await x.login('thukho')).cookie;
    expect((await x.call(keeper, 'POST', `/vouchers/${r.body.id}/decide`, { ok: true })).body.message).toBe('Bạn là người lập nên cần người khác duyệt'); await x.db.delete(t.grants).where(sql`person_id = 20 and permission = 'asset.approve'`); keeper = (await x.login('thukho')).cookie;
    expect((await x.call(keeper, 'POST', '/vouchers', voucher('TRANSFER', [id!], { toUnitId: 2 }))).body.message).toMatch(/đang chờ duyệt ở chứng từ BH-/); expect((await x.call(judge, 'POST', `/vouchers/${r.body.id}/decide`, { ok: false })).code).toBe(400); expect((await x.call(judge, 'POST', `/vouchers/${r.body.id}/decide`, { ok: false, note: 'Thiếu ảnh' })).code).toBe(200);
    expect((await x.call(keeper, 'POST', `/vouchers/${r.body.id}/send`)).code).toBe(200); expect((await x.call(judge, 'POST', `/vouchers/${r.body.id}/decide`, { ok: true })).code).toBe(200); expect((await row(id!)).status).toBe('BROKEN');
  });
  it('sai trạng thái thì không lập được, phải huỷ chứng từ sau trước', async () => {
    const [id] = await make(), first = await done('BREAK', [id!]), second = await done('REPAIR', [id!]); expect((await x.call(keeper, 'POST', '/vouchers', voucher('TRANSFER', [id!], { toUnitId: 2 }))).body.message).toMatch(/đang ở trạng thái/);
    expect((await x.call(judge, 'POST', `/vouchers/${first}/undo`, { reason: 'Nhầm' })).body.message).toMatch(/duyệt sau đó/); for (const v of [second, first]) expect((await x.call(judge, 'POST', `/vouchers/${v}/undo`, { reason: 'Nhầm' })).code).toBe(200); expect((await row(id!)).status).toBe('USED');
  });
  it('kiểm định dời hạn 12 tháng, huỷ thì hạn cũ trở lại', async () => {
    const [id] = await make({ dues: [{ kind: 'CALIBRATE', everyMonths: 6, lastOn: null, dueOn: `${year}-02-01` }] }), v = await done('CALIBRATE', [id!], { day }), due = async () => (await x.db.select().from(t.assetDues).where(eq(t.assetDues.assetId, id!)))[0]!; expect(await due()).toMatchObject({ lastOn: day, dueOn: `${year}-07-05` });
    await x.call(judge, 'POST', `/vouchers/${v}/undo`, { reason: 'Nhầm' }); expect(await due()).toMatchObject({ lastOn: null, dueOn: `${year}-02-01`, everyMonths: 6 });
  });
  it('đánh giá lại không thấp hơn hao mòn đã tính; đã có chứng từ thì không xoá hồ sơ', async () => {
    const [id] = await make({ openWorn: 5_000_000, openYear: year - 1 }), bad = await x.call(keeper, 'POST', '/vouchers', { ...voucher('REVALUE', []), lines: [{ assetId: id, amount: 4_000_000 }] }); expect(bad.body.message).toMatch(/thấp hơn hao mòn/);
    await done('REVALUE', [], { lines: [{ assetId: id, amount: 9_000_000 }] }); expect((await row(id!)).cost).toBe(9_000_000); expect((await x.call(keeper, 'DELETE', `/assets/${id}`)).body.message).toMatch(/đã có chứng từ/);
  });
  it('trưởng khoa thấy chứng từ chuyển tới khoa mình, không thấy của khoa khác', async () => {
    const [a1] = await make({ unitId: 2 }), [a2] = await make({ unitId: 2 }), to = await done('TRANSFER', [a1!], { toUnitId: 1 }), no = await done('BREAK', [a2!]); expect((await x.call(head, 'GET', `/vouchers/${to}`)).code).toBe(200); expect((await x.call(head, 'GET', `/vouchers/${no}`)).code).toBe(404);
  });
});

describe('kiểm kê', () => {
  it('quét: khớp, quét lại, sai chỗ, mã lạ; gửi lại cùng một lần quét không ghi hai lần', async () => {
    const [a1] = await make({ placeId: 1 }), [a2] = await make({ placeId: 1 }), id = await take(), code = (await row(a1!)).code, one = { clientId: 'gui-lai-aaaaaaaa', code, at: new Date().toISOString() };
    for (let i = 0; i < 2; i++) expect((await x.call(keeper, 'POST', `/stocktakes/${id}/scan`, { scans: [one] })).body.results[0].outcome).toBe('FOUND'); expect(await lineOf(id, a1!)).toMatchObject({ scans: 1, result: 'MATCH' });
    expect((await scan(id, code)).body.results[0].outcome).toBe('AGAIN'); expect((await scan(id, (await row(a2!)).code, { unitId: 2, placeId: 2 })).body.results[0].line.result).toBe('MOVED'); expect((await scan(id, 'LA-HOAC')).body.results[0].outcome).toBe('UNKNOWN');
    expect((await scan(id, code, { condition: 'POOR' })).body.results[0].line.result).toBe('WORN'); expect((await scan(id, code, { at: new Date(Date.now() - 3_600_000).toISOString(), condition: 'GOOD' })).body.results[0].line.result).toBe('WORN'); await end(id);
  });
  it('đang kiểm mà thêm, chuyển, xoá tài sản thì đợt tự khớp theo', async () => {
    const [a1] = await make(), [a2] = await make(), id = await take({ scope: { bookIds: [1], groupIds: [], unitIds: [1], placeIds: [], store: false } }), before = (await x.call(keeper, 'GET', `/stocktakes/${id}`)).body.expected; await scan(id, (await row(a1!)).code);
    const [a3] = await make(); expect(await lineOf(id, a3!)).toMatchObject({ sync: 'ADDED', expected: true }); await done('TRANSFER', [a2!], { toUnitId: 2 }); expect((await lineOf(id, a2!)).sync).toBe('OUT');
    await done('TRANSFER', [a1!], { toUnitId: 1, toPlaceId: 1 }); expect(await lineOf(id, a1!)).toMatchObject({ result: 'MATCH', sync: '', bookPlaceId: 1, placeId: 1 }); // đổi chỗ trong phạm vi: đã đếm thì vẫn khớp
    await done('TRANSFER', [a1!], { toUnitId: 2 }); expect(await lineOf(id, a1!)).toMatchObject({ sync: 'OUT', result: '' }); // ra khỏi phạm vi thì thôi tính, dù đã đếm
    const no = await x.call(keeper, 'DELETE', `/assets/${a3}`); expect([no.code, no.body.fields.anyway]).toEqual([409, 'Vẫn xoá']); expect((await x.call(keeper, 'DELETE', `/assets/${a3}?anyway=1`)).code).toBe(200); expect((await lineOf(id, a3!)).sync).toBe('DELETED'); expect((await x.call(keeper, 'GET', `/stocktakes/${id}`)).body.expected).toBe(before - 2);
    const wb = await book(`/api/stocktakes/${id}/print?what=minutes&as=xlsx`, keeper); expect(JSON.stringify(wb.getWorksheet('Số liệu theo khoa')!.getSheetValues())).toContain('Không tính vào tổng: hồ sơ đã xoá trong đợt 1, ngoài phạm vi trong đợt 2');
    await done('TRANSFER', [a1!], { toUnitId: 1 }); expect(await lineOf(id, a1!)).toMatchObject({ sync: '', result: 'MATCH', state: 'SEEN' }); await end(id); // trở lại phạm vi thì kết quả cũ trở lại
  });
  it('đã lập chứng từ xử lý thì mở lại đợt vẫn giữ kết quả lúc đếm', async () => {
    const [a1] = await make(), id = await take(); await scan(id, (await row(a1!)).code, { condition: 'BROKEN' }); expect((await x.call(keeper, 'POST', `/stocktakes/${id}/finish`, {})).code).toBe(200); const l = await lineOf(id, a1!); expect(l.result).toBe('WORN');
    expect((await x.call(keeper, 'POST', `/stocktakes/${id}/settle`, { ids: [l.id], how: 'BROKEN' })).code).toBe(200); const v = (await lineOf(id, a1!)).voucherId!; expect((await x.call(keeper, 'POST', `/vouchers/${v}/send`)).code).toBe(200); expect((await x.call(judge, 'POST', `/vouchers/${v}/decide`, { ok: true })).code).toBe(200);
    expect((await x.call(keeper, 'POST', `/stocktakes/${id}/reopen`, {})).code).toBe(200); await done('RETURN', [a1!]); await x.call(keeper, 'GET', `/stocktakes/${id}`); expect(await lineOf(id, a1!)).toMatchObject({ result: 'WORN', bookCondition: l.bookCondition, bookUnitId: 1, condition: 'BROKEN', sync: '' }); await end(id);
  });
  it('khoá sổ, xử lý chênh lệch thành chứng từ nháp, duyệt xong ghi tình trạng vào hồ sơ', async () => {
    const [a1] = await make(), [a2] = await make(), [a3] = await make(), id = await take(); await scan(id, (await row(a1!)).code, { unitId: 2 }); await scan(id, (await row(a2!)).code, { condition: 'POOR' });
    expect((await x.call(keeper, 'POST', `/stocktakes/${id}/finish`, {})).code).toBe(200); expect(await lineOf(id, a3!)).toMatchObject({ result: 'MISSING', auto: true }); const l1 = await lineOf(id, a1!), l3 = await lineOf(id, a3!);
    expect((await x.call(keeper, 'POST', `/stocktakes/${id}/settle`, { ids: [l1.id], how: 'MOVE' })).body.message).toMatch(/^Đã lập nháp DC-/); expect((await x.call(keeper, 'POST', `/stocktakes/${id}/settle`, { ids: [l3.id], how: 'LOST' })).body.message).toMatch(/BM-/); expect((await x.call(keeper, 'POST', `/stocktakes/${id}/settle`, { ids: [l1.id], how: 'MOVE' })).code).toBe(400);
    for (const q of ['what=summary', 'what=minutes', 'what=minutes&diff=1', 'what=xlsx', 'what=summary&units=1,0', 'what=minutes&units=1,2,0']) { const r = await x.app.inject({ method: 'GET', url: `/api/stocktakes/${id}/print?${q}`, cookies: keeper }); expect([q, r.statusCode, r.rawPayload.length > 2000]).toEqual([q, 200, true]); }
    expect((await x.call(judge, 'POST', `/stocktakes/${id}/complete`, {})).code).toBe(200); expect((await row(a2!)).condition).toBe('POOR'); expect((await row(a1!)).countedAt).not.toBeNull(); expect((await row(a3!)).countedAt).toBeNull();
  });
  it('Excel kiểm kê cùng khung bảng tổng hợp: trang toàn viện, từng khoa, cộng các khoa bằng toàn viện', async () => {
    await make({ unitId: 1 }); await make({ unitId: 2, cost: 9_000_000 }); await make({ unitId: null, placeId: null }); const id = await take(); await scan(id, (await row((await make({ unitId: 2 }))[0]!)).code);
    for (const what of ['summary', 'minutes']) {
      const wb = await book(`/api/stocktakes/${id}/print?what=${what}&as=xlsx`, keeper), l = wb.worksheets.filter((w) => !['Số liệu theo khoa', 'Danh sách để lọc'].includes(w.name)), names = l.map((w) => w.name); expect(names[0]).toBe('Toàn viện'); expect(names.at(-1)).toBe('Kho - chưa cấp phát'); expect(names.length).toBeGreaterThan(3); expect(wb.worksheets.length - l.length).toBe(what === 'minutes' ? 2 : 0);
      const totals = l.map((w) => { let y: number[] = []; w.eachRow((r) => { if (r.getCell(1).value === 'TỔNG CỘNG') y = Array.from({ length: 18 }, (_, i) => Number(r.getCell(6 + i).result)); }); return y; }), [all, ...each] = totals; expect(all![3]).toBeGreaterThan(3); expect(all).toEqual(all!.map((_, i) => each.reduce((n, y) => n + y[i]!, 0)));
      for (const w of l) { expect(w.pageSetup).toMatchObject({ paperSize: 9, orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 }); expect(w.pageSetup.printTitlesRow).toMatch(/^\d+:\d+$/); const text = JSON.stringify(w.getSheetValues()); for (const s of ['Danh mục', 'Phân cấp\\nchất lượng', 'Bằng chữ:', what === 'summary' ? 'BẢNG TỔNG HỢP KIỂM KÊ' : 'BIÊN BẢN KIỂM KÊ CHI TIẾT']) expect(text).toContain(s); }
    }
    const two = await book(`/api/stocktakes/${id}/print?what=summary&as=xlsx&units=2,0`, keeper); expect(two.worksheets.map((w) => w.name)).toEqual([(await x.db.select().from(t.units).where(eq(t.units.id, 2)))[0]!.name, 'Kho - chưa cấp phát']); await end(id);
  });
  it('cột tên tự ghép thông số kỹ thuật ở mọi nơi, hồ sơ và Bảng tổng hợp giữ tên gốc', async () => {
    const [bk] = await x.db.select().from(t.assetBooks).where(eq(t.assetBooks.id, 1)); await x.db.update(t.assetBooks).set({ fields: [...bk!.fields, { key: 'drive', label: 'Ổ cứng', type: 'text', options: [], section: 'Cấu hình', inList: false, aliases: [] }] }).where(eq(t.assetBooks.id, 1));
    const [m1] = await make({ name: 'Máy Ghép', specs: 'Core i3-13100,\n RAM 8GB', extra: { drive: 'SSD 256GB' } }), [m2] = await make({ name: 'Máy Ghép', specs: 'Core i5' }), [m3] = await make({ name: 'Laptop', specs: 'Laptop Dell 15' }), [m4] = await make({ name: 'Màn_hình 100%' }), [m5] = await make({ name: 'Máy in HP M402', specs: 'hp m402' }), full = 'Máy Ghép Core i3-13100, RAM 8GB, SSD 256GB';
    const all = (await x.call(keeper, 'GET', '/assets?pageSize=200')).body.items as { id: number; name: string; specs: string }[], of = (i?: number) => all.find((r) => r.id === i)!; expect([m1, m2, m3, m4, m5].map((i) => of(i).name)).toEqual([full, 'Máy Ghép Core i5', 'Laptop Dell 15', 'Màn_hình 100%', 'Máy in HP M402']); expect(of(m1).specs).toContain('Core i3-13100');
    expect((await row(m1!)).name).toBe('Máy Ghép'); expect((await x.call(keeper, 'GET', `/assets/${m1}`)).body).toMatchObject({ name: 'Máy Ghép', specs: 'Core i3-13100,\n RAM 8GB' }); expect((await x.call(keeper, 'GET', `/assets?q=${encodeURIComponent('Máy Ghép Core i5')}`)).body.items.map((r: { id: number }) => r.id)).toEqual([m2]);
    expect((await x.call(keeper, 'GET', `/assets?filter=${encodeURIComponent(JSON.stringify({ name: { in: [full] } }))}`)).body.items.map((r: { id: number }) => r.id)).toEqual([m1]);
    const v = await x.call(keeper, 'POST', '/vouchers', voucher('MAINTAIN', [m1!])); if (v.code === 201) expect((await x.call(keeper, 'GET', `/vouchers/${v.body.id}`)).body.lines[0].name).toBe(full);
    const id = await take(), lines = (await x.call(keeper, 'GET', `/stocktakes/${id}/lines?pageSize=200`)).body.items as { assetId: number; name: string }[]; expect(lines.find((l) => l.assetId === m1)!.name).toBe(full);
    const print = async (what: string) => JSON.stringify((await book(`/api/stocktakes/${id}/print?what=${what}&as=xlsx`, keeper)).worksheets.map((w) => w.getSheetValues())), sum = await print('summary'); expect(sum).toContain('Máy Ghép'); expect(sum).not.toContain(full); expect(await print('minutes')).toContain(full); await end(id);
    const tag = await x.app.inject({ method: 'POST', url: '/api/assets/labels', cookies: keeper, payload: { ids: [m1], width: 50, height: 30, layout: 'ROLL' } }); expect(tag.statusCode, tag.statusCode === 200 ? '' : tag.body).toBe(200); await x.db.update(t.assetBooks).set({ fields: bk!.fields }).where(eq(t.assetBooks.id, 1));
  });
  it('in và Excel kiểm kê theo đúng phần đang lọc; không lọc thì ra cả đợt', async () => {
    const [p] = await make({ unitId: 1, name: 'Máy in Lọc Thử', maker: 'Hãng Riêng', cost: 3_000_000 }); await make({ unitId: 2, name: 'Máy in Lọc Thử', maker: 'Hãng Riêng', cost: 4_000_000 }); await make({ unitId: 2, name: 'Máy quét Lọc Thử', maker: 'Hãng Khác' }); const id = await take(), code = (await row(p!)).code;
    const q = (v: object) => new URLSearchParams(Object.entries(v).map(([k, y]) => [k, typeof y === 'object' ? JSON.stringify(y) : String(y)])).toString(), maker = { 'a.maker': { in: ['Hãng Riêng'] } }, seen = (await x.call(keeper, 'GET', `/stocktakes/${id}/lines?${q({ filter: maker })}`)).body;
    expect(seen.total).toBe(2); expect(seen.items[0].asset).toMatchObject({ maker: 'Hãng Riêng', status: 'USED' }); expect((await x.call(keeper, 'GET', `/stocktakes/${id}`)).body.can.full).toBe(true);
    const count = async (v: object) => { const wb = await book(`/api/stocktakes/${id}/print?what=minutes&as=xlsx&${q(v)}`, keeper), all = wb.getWorksheet('Danh sách để lọc')!, codes: string[] = []; all.eachRow((r) => { const c = String(r.getCell(2).value ?? ''); if (/-\d{4,}$/.test(c)) codes.push(c); }); return { codes, first: JSON.stringify(wb.worksheets[0]!.getSheetValues()), names: wb.worksheets.map((w) => w.name) }; };
    const every = await count({}), some = await count({ filter: maker }), mine = await count({ filter: maker, unitId: 1 }), none = await count({ filter: { 'a.maker': { in: ['Không có'] } } }), result = await count({ show: 'WAIT', q: 'Máy quét Lọc' });
    expect(every.codes.length).toBeGreaterThan(3); expect(every.first).not.toContain('Lọc: '); expect(some.codes.length).toBe(2); expect(some.first).toContain('Lọc: Hãng: Hãng Riêng'); expect(some.first).not.toContain('Máy quét Lọc Thử'); expect(some.names.length).toBe(5); expect(mine.codes).toEqual([code]); expect(none.codes).toEqual([]); expect(none.first).toContain('Không có tài sản nào khớp phần đang lọc'); expect(result.codes.length).toBe(1); expect(result.first).toContain('Chỉ chưa kiểm');
    for (const what of ['summary', 'minutes']) { const r = await x.app.inject({ method: 'GET', url: `/api/stocktakes/${id}/print?what=${what}&${q({ filter: maker })}`, cookies: keeper }); expect(r.statusCode, r.statusCode === 200 ? '' : r.body).toBe(200); expect(r.rawPayload.subarray(0, 4).toString()).toBe('%PDF'); }
    const list = (await book(`/api/stocktakes/${id}/lines/export?${q({ filter: maker, cols: 'code,a.maker,a.cost' })}`, keeper)).worksheets[0]!, text = JSON.stringify(list.getSheetValues()); expect(list.columnCount).toBe(3); expect(text).toContain('Hãng Riêng'); expect(text).not.toContain('Hãng Khác'); expect(text).toContain('2 dòng'); await end(id);
  });
  it('mở lại thì dòng máy tự ghi thiếu trở về chưa kiểm', async () => { const [a1] = await make(), id = await take(); await x.call(keeper, 'POST', `/stocktakes/${id}/finish`, {}); expect((await x.call(keeper, 'POST', `/stocktakes/${id}/reopen`)).code).toBe(200); expect(await lineOf(id, a1!)).toMatchObject({ state: 'WAIT', result: '' }); await end(id); });
  it('người trong tổ kiểm kê không có quyền tài sản vẫn vào quét được, hết đợt thì thôi', async () => {
    const me = async () => (await x.call(plainUser, 'GET', '/auth/me')).body, who = await me(), [a1] = await make({ unitId: 2 }); expect(who.counting).toBe(false);
    const id = await take({ memberIds: [who.id] }), code = (await row(a1!)).code; expect((await me()).counting).toBe(true);
    for (const u of ['/assets/options', '/stocktakes', `/stocktakes/${id}`, `/stocktakes/${id}/pack`]) expect([u, (await x.call(plainUser, 'GET', u)).code]).toEqual([u, 200]);
    expect((await scan(id, code, {}, plainUser)).body.results[0].outcome).toBe('FOUND'); await end(id); expect([(await me()).counting, (await x.call(plainUser, 'GET', '/assets/options')).code]).toEqual([false, 403]);
  });
  it('nhật ký hồ sơ đọc được bằng chữ, không hiện mã số nội bộ', async () => {
    const [id] = await make(); await done('TRANSFER', [id!], { toUnitId: 2, toPlaceId: 2 }); const h = await x.call(keeper, 'GET', `/assets/${id}/history`); expect(h.code).toBe(200);
    expect(JSON.stringify(h.body)).toContain('Phòng cấp phát'); expect((await x.call(head, 'GET', `/assets/${id}/history`)).code).toBe(403);
    const names = await x.call(plainUser, 'GET', '/people/names'); expect(names.body.some((n: { name: string }) => n.name === 'Phạm Thu Kho')).toBe(true); expect((await x.call(undefined as never, 'GET', '/people/names')).code).toBe(401);
  });
  it('kiểm mù: người quét không thấy số theo sổ', async () => {
    const id = await take({ blind: true, memberIds: [3] }), d = (await x.call(plainUser, 'GET', `/stocktakes/${id}`)).body; expect([d.expected, d.can.seeBook, d.can.count]).toEqual([0, false, true]); expect((await x.call(plainUser, 'GET', `/stocktakes/${id}/lines?show=WAIT`)).body.total).toBe(0); expect((await x.call(keeper, 'GET', `/stocktakes/${id}`)).body.expected).toBeGreaterThan(0); await end(id);
  });
});

describe('hao mòn', () => {
  it('chốt năm có truy tính, chốt lại không cộng trùng, huỷ trả về như cũ', async () => {
    const [id] = await make({ name: 'Máy tính tiền hao mòn' }), p = (await x.call(judge, 'GET', `/wear?year=${year}`)).body, l = p.lines.find((r: { assetId: number }) => r.assetId === id); expect([l.amount, l.catchUp, l.after]).toEqual([4_000_000, 12_000_000, 16_000_000]);
    expect((await x.call(judge, 'POST', '/wear/runs', { year, total: 1 })).code).toBe(409); const r = await x.call(judge, 'POST', '/wear/runs', { year, total: p.total + p.catchUp }); expect(r.code).toBe(201); expect(await row(id!)).toMatchObject({ worn: 16_000_000, wornYear: year }); expect((await x.call(judge, 'POST', '/wear/runs', { year, total: 0 })).body.message).toMatch(/Không còn tài sản/);
    expect((await edit(id!, { cost: 30_000_000 })).body.message).toMatch(/Đã chốt hao mòn/); expect((await x.call(judge, 'POST', `/wear/runs/${r.body.id}/cancel`, { reason: 'Sai' })).code).toBe(403); expect((await x.call(boss, 'POST', `/wear/runs/${r.body.id}/cancel`, { reason: 'Sai' })).code).toBe(200); expect(await row(id!)).toMatchObject({ worn: 0, wornYear: 0 });
  });
  it('quy định đã dùng để chốt thì không sửa cách tính', async () => {
    const p = (await x.call(judge, 'GET', `/wear?year=${year}`)).body; await x.call(judge, 'POST', '/wear/runs', { year, total: p.total + p.catchUp }); const [q] = (await x.call(judge, 'GET', '/wear/policies')).body; expect((await x.call(judge, 'PUT', `/wear/policies/${q.id}`, { ...q, threshold: 5 })).code).toBe(409); expect((await x.call(judge, 'PUT', `/wear/policies/${q.id}`, { ...q, name: 'Tên mới' })).code).toBe(200);
  });
});

describe('danh mục, báo cáo, tệp', () => {
  it('nhóm không vào trong chính nó, mục đang dùng không xoá được', async () => {
    const g = (await x.call(keeper, 'GET', '/assets/setup')).body.groups.find((y: { id: number }) => y.id === 1); expect((await x.call(keeper, 'PUT', '/assets/setup/groups/1', { ...g, parentId: 2 })).body.message).toBe('Không đặt mục vào trong chính nó'); expect((await x.call(keeper, 'DELETE', '/assets/setup/groups/1')).code).toBe(409); expect((await x.call(head, 'GET', '/assets/setup')).code).toBe(403);
  });
  it('mọi báo cáo ra được số liệu, Excel, PDF', async () => { for (const kind of ['LEDGER', 'UNITS', 'GROUPS', 'CHANGES', 'CHANGE_ITEMS', 'WEAR', 'RETIRED']) for (const as of ['json', 'xlsx', 'pdf']) { const r = await x.app.inject({ method: 'GET', url: `/api/assets/report?kind=${kind}&from=${year}-01-01&to=${today()}&as=${as}`, cookies: judge }); expect([kind, as, r.statusCode], r.statusCode === 200 ? '' : r.body).toEqual([kind, as, 200]); } }, 30_000);
  it('tăng giảm: đầu kỳ cộng tăng trừ giảm bằng cuối kỳ', async () => { const [id] = await make({ gotOn: day, usedOn: day }); await done('BREAK', [id!]); await done('RETIRE', [id!]); const { total: s } = (await x.call(judge, 'GET', `/assets/report?kind=CHANGES&from=${year}-01-01&to=${today()}`)).body; expect(s.n2).toBeGreaterThan(0); expect(s.n0 + s.n1 - s.n2).toBe(s.n3); expect(s.v0 + s.v1 - s.v2).toBe(s.v3); });
  it('tăng giảm từng thiết bị: đủ từng máy, có chứng từ, cộng lại khớp báo cáo theo nhóm', async () => {
    const [id] = await make({ gotOn: day, usedOn: day, hostname: 'A1_P01', cost: 7_000_000 }); await done('BREAK', [id!]); const out = await done('RETIRE', [id!]), code = (await row(id!)).code, paper = (await x.db.select().from(t.vouchers).where(eq(t.vouchers.id, out)))[0]!.code, ask = async (kind: string, from: string, to: string) => (await x.call(judge, 'GET', `/assets/report?kind=${kind}&from=${from}&to=${to}`)).body;
    const l = await ask('CHANGE_ITEMS', `${year}-01-01`, today()), g = await ask('CHANGES', `${year}-01-01`, today()), mine = l.rows.filter((r: { code: string }) => r.code === code);
    expect(mine).toMatchObject([{ move: 'Tăng', day, hostname: 'A1_P01', n1: 1, v1: 7_000_000, n2: null, v2: null }, { move: 'Giảm', day: today(), voucher: paper, n1: null, v1: null, n2: 1, v2: 7_000_000 }]); expect([l.total.n1, l.total.v1, l.total.n2, l.total.v2]).toEqual([g.total.n1, g.total.v1, g.total.n2, g.total.v2]);
    expect((await ask('CHANGE_ITEMS', day, day)).rows.filter((r: { code: string }) => r.code === code).map((r: { move: string }) => r.move)).toEqual(['Tăng']); // ngày thanh lý nằm ngoài khoảng xem
  });
  it('Excel tăng giảm có trang toàn viện và từng khoa, cộng các khoa bằng toàn viện', async () => {
    await make({ unitId: 1, gotOn: day, usedOn: day }); await make({ unitId: 2, gotOn: day, usedOn: day, cost: 9_000_000 }); await make({ unitId: null, placeId: null, gotOn: day, usedOn: day });
    for (const kind of ['CHANGES', 'CHANGE_ITEMS']) {
      const url = `/api/assets/report?kind=${kind}&from=${year}-01-01&to=${today()}`, sum = (await x.call(judge, 'GET', url.slice(4))).body.total as Record<string, number>, wb = await book(`${url}&as=xlsx`, judge), l = wb.worksheets.map((w) => { let y: number[] = []; w.eachRow((r) => { if (r.getCell(1).value === 'Cộng') y = (r.values as { formula?: string; result?: number }[]).flatMap((c) => (c && typeof c === 'object' && 'formula' in c ? [Number(c.result ?? 0)] : [])); }); return y; });
      expect(wb.worksheets[0]!.name).toBe('Toàn viện'); expect(wb.worksheets.at(-1)!.name).toBe('Trong kho'); expect(l[0]).toEqual(Object.values(sum)); expect(l[0]).toEqual(l[0]!.map((_, i) => l.slice(1).reduce((n, y) => n + y[i]!, 0)));
      const one = await book(`${url}&unitId=2&as=xlsx`, judge); expect(one.worksheets.length).toBe(1); expect(JSON.stringify(one.worksheets[0]!.getSheetValues())).toContain('NGƯỜI LẬP');
    }
  });
  it('báo cáo từng thiết bị có đủ ô hồ sơ, ẩn sẵn; in và Excel theo đúng phần đang lọc', async () => {
    await make({ unitId: 1, gotOn: day, usedOn: day, maker: 'Hãng Lọc', cost: 5_000_000 }); await make({ unitId: 2, gotOn: day, usedOn: day, maker: 'Hãng Lọc', cost: 6_000_000 }); const q = `from=${year}-01-01&to=${today()}`, filter = encodeURIComponent(JSON.stringify({ 'a.maker': { in: ['Hãng Lọc'] } }));
    for (const kind of ['LEDGER', 'CHANGE_ITEMS', 'WEAR', 'RETIRED']) { const { columns } = (await x.call(judge, 'GET', `/assets/report?kind=${kind}&${q}`)).body as { columns: { key: string; label: string; off?: boolean }[] }; expect(columns.length, kind).toBeGreaterThan(35); expect(new Set(columns.map((c) => c.label)).size).toBe(columns.length); expect(columns.every((c) => c.key.startsWith('a.') === !!c.off)).toBe(true); }
    const wb = await book(`/api/assets/report?kind=CHANGE_ITEMS&${q}&filter=${filter}&order=-v1&cols=code,unit,a.maker,v1&as=xlsx`, judge), sum = (i: number) => { let y = 0; wb.worksheets[i]!.eachRow((r) => { if (r.getCell(1).value === 'Cộng') r.eachCell((c) => { if (c.value && typeof c.value === 'object' && 'result' in c.value) y = Number(c.value.result); }); }); return y; };
    expect(wb.worksheets.length).toBe(3); expect(wb.worksheets.map((_, i) => sum(i)).reduce((a, b) => a + b)).toBe(22_000_000); expect(sum(0)).toBe(11_000_000); expect(wb.worksheets[0]!.columnCount).toBe(4); expect(wb.worksheets[1]!.columnCount).toBe(3); expect(JSON.stringify(wb.worksheets[0]!.getSheetValues())).toContain('Lọc: Hãng: Hãng Lọc');
    // Theo nhóm: lọc theo số liệu toàn viện, các khoa cộng lại vẫn bằng toàn viện.
    const g = await book(`/api/assets/report?kind=CHANGES&${q}&filter=${encodeURIComponent(JSON.stringify({ n1: { op: 'ge', a: '2' } }))}&as=xlsx`, judge), row1 = g.worksheets.map((w) => { let y = 0; w.eachRow((r) => { if (r.getCell(1).value === 'Cộng') y = Number((r.getCell(4).value as { result?: number }).result ?? 0); }); return y; }); expect(row1[0]).toBeGreaterThan(1); expect(row1.slice(1).reduce((a, b) => a + b, 0)).toBe(row1[0]);
    const wide = (await x.call(judge, 'GET', `/assets/report?kind=LEDGER&${q}`)).body.columns.map((c: { key: string }) => c.key).join(); for (const u of [`filter=${filter}&cols=${wide}`, `filter=${filter}`]) { const r = await x.app.inject({ method: 'GET', url: `/api/assets/report?kind=LEDGER&${q}&${u}&as=pdf`, cookies: judge }); expect(r.statusCode, r.statusCode === 200 ? '' : r.body).toBe(200); expect(r.rawPayload.subarray(0, 4).toString()).toBe('%PDF'); }
    expect((await x.call(judge, 'GET', `/assets/report?kind=LEDGER&${q}&as=xlsx&filter=${encodeURIComponent('{"khongCo":{"op":"filled"}}')}`)).code).toBe(400);
  }, 30_000);
  it('tem và biên bản bàn giao', async () => {
    const [id] = await make(), v = await done('TRANSFER', [id!], { toUnitId: 2 }); for (const layout of ['ROLL', 'A4']) { const r = await x.app.inject({ method: 'POST', url: '/api/assets/labels', cookies: keeper, payload: { ids: [id], layout, width: 50, height: 30 } }); expect([r.statusCode, r.rawPayload.subarray(0, 4).toString()]).toEqual([200, '%PDF']); }
    for (const as of ['pdf', 'docx']) expect((await x.app.inject({ method: 'GET', url: `/api/vouchers/${v}/print?as=${as}`, cookies: head })).statusCode).toBe(200);
  });
  it('phiếu báo hỏng giữ đúng khoa lúc lập, kể cả khi máy đã thu về kho sau đó', async () => {
    const [id] = await make({ unitId: 2 }), v = await done('BREAK', [id!]), unit = async (n: number) => (await x.call(judge, 'GET', `/vouchers/${n}`)).body.lines[0].fromUnit; expect(await unit(v)).toBe('Khoa Dược');
    const back = await done('RETURN', [id!]); expect((await row(id!)).unitId).toBeNull(); expect([await unit(v), await unit(back)]).toEqual(['Khoa Dược', 'Khoa Dược']);
  });
  it('nhập Excel: xem thử không ghi gì, dòng lỗi thì không lưu cả tệp, xuất ra nhập lại không đổi gì', async () => {
    const book = async (rows: unknown[][]) => { const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('A'); ws.addRow(['DANH SÁCH']); ws.addRow(['TT', 'Mã TS', 'Tên tài sản', 'Nhóm', 'Khoa', 'Phòng', 'Nguyên giá', 'Bộ nhớ', 'Màu sơn']); for (const r of rows) ws.addRow(r); return Buffer.from(await wb.xlsx.writeBuffer()); };
    const send = async (payload: Buffer, save = 0) => { const r = await x.app.inject({ method: 'POST', url: `/api/assets/import?bookId=1&save=${save}`, cookies: keeper, payload, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } }); return { code: r.statusCode, body: r.json() }; }, n = () => x.count('assets'), was = await n(), [id] = await make(), code = (await row(id!)).code;
    const good = await book([[1, '', 'Máy nhập mới', 'máy tính', 'Khoa Nội', 'Phòng hành chính', '12.500.000', '8GB'], [2, code, 'Đổi tên từ Excel']]), r = await send(good); expect(r.body, JSON.stringify(r.body)).toMatchObject({ add: 1, change: 1, errors: [], unknown: ['Màu sơn'] }); expect(await n()).toBe(was + 1); expect((await send(good, 1)).code).toBe(200); expect(await n()).toBe(was + 2); expect((await row(id!)).name).toBe('Đổi tên từ Excel');
    const [neu] = await x.db.select().from(t.assets).where(eq(t.assets.name, 'Máy nhập mới')); expect(neu).toMatchObject({ cost: 12_500_000, unitId: 1, placeId: 1, extra: { ram: '8GB' } });
    const bad = await book([[1, '', 'Tốt', 'Máy tính', 'Khoa Nội'], [2, 'KHONG-CO', 'X'], [3, '', 'Y', 'Nhóm lạ']]); expect((await send(bad)).body.errors.map((e: { row: number }) => e.row)).toEqual([4, 5]); expect((await send(bad, 1)).code).toBe(400); expect(await n()).toBe(was + 2);
    const out = await x.app.inject({ method: 'GET', url: '/api/assets/export?bookId=1', cookies: keeper }), again = await send(out.rawPayload); expect(again.body, JSON.stringify(again.body)).toMatchObject({ add: 0, change: 0, errors: [] }); expect(again.body.same).toBeGreaterThan(10);
  }, 30_000);
  it('nhắc hạn một lần, quá hạn nhắc thêm một lần', async () => {
    await x.db.delete(t.assetDues); await make({ dues: [{ kind: 'WARRANTY', everyMonths: 0, lastOn: null, dueOn: addDays(today(), 10) }] }); expect([await remindDues(x.db, 5), await remindDues(x.db, 30), await remindDues(x.db, 30)]).toEqual([0, 1, 0]); expect([await remindDues(x.db, 30, addDays(today(), 11)), await remindDues(x.db, 30, addDays(today(), 12))]).toEqual([1, 0]);
  });
});
