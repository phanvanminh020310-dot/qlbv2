import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_ROLES } from '@qlbs/rules';
import * as t from '../src/db/schema/index.ts';
import { seedRoles } from '../src/org/roles.ts';
import { today } from '../src/lib/text.ts';
import { PASSWORD, setup, type Jar } from './helpers.ts';

let s: Awaited<ReturnType<typeof setup>>, sieu: Jar, quanly: Jar, truongkhoa: Jar;
beforeAll(async () => { s = await setup(); await s.give(3, 'QUAN_TRI'); [sieu, quanly, truongkhoa] = (await Promise.all(['quantri', 'duocsi', 'truongkhoa'].map((u) => s.login(u)))).map((x) => x.cookie) as unknown as [Jar, Jar, Jar]; });
afterAll(() => s.close());

describe('vai trò', () => {
  const vai = { name: 'Xem kho', description: '', scope: 'HOME', permissions: ['asset.view'], active: true };
  const list = async () => (await s.call(sieu, 'GET', '/roles')).body as { id: number; code: string; name: string; permissions: string[]; people: number }[], tim = async (code: string) => (await list()).find((r) => r.code === code)!;
  it('có sẵn đủ vai trò; bật lại phần mềm không ghi đè chỉnh sửa của bệnh viện', async () => {
    expect((await list()).map((r) => r.code)).toEqual(DEFAULT_ROLES.map((r) => r.code));
    const x = await tim('XEP_LICH'); expect((await s.call(quanly, 'PUT', `/roles/${x.id}`, { ...x, name: 'Xếp phòng khám', permissions: ['duty.arrange'] })).code).toBe(200);
    await seedRoles(s.db); expect(await tim('XEP_LICH')).toMatchObject({ name: 'Xếp phòng khám', permissions: ['duty.arrange'] });
  });
  it('vai trò có sẵn không xoá, vai trò tối cao không sửa; vai trò còn người giữ không xoá được', async () => {
    const tk = await tim('TRUONG_KHOA'), tc = await tim('SUPER_ADMIN'); expect(tk.people).toBe(2);
    expect((await s.call(sieu, 'DELETE', `/roles/${tk.id}`)).code).toBe(400); expect((await s.call(sieu, 'PUT', `/roles/${tc.id}`, { ...tc, name: 'X' })).code).toBe(400);
    const { body } = await s.call(quanly, 'POST', '/roles', vai); await s.call(sieu, 'POST', '/people/4/grants', { roleId: body.id, scope: 'HOME' });
    expect((await s.call(sieu, 'DELETE', `/roles/${body.id}`)).body.message).toMatch(/Còn 1 người/); await s.db.delete(t.grants).where(eq(t.grants.roleId, body.id)); expect((await s.call(sieu, 'DELETE', `/roles/${body.id}`)).code).toBe(200);
  });
  it('không thêm được quyền quản trị mình không có, không tự thêm quyền cho vai trò mình đang giữ', async () => {
    expect((await s.call(quanly, 'POST', '/roles', { ...vai, scope: 'ALL', permissions: ['backup.restore'] })).code).toBe(403); expect((await s.call(quanly, 'POST', '/roles', { ...vai, permissions: ['duty.run'] })).body.fields.permissions).toMatch(/toàn viện/);
    const q = await tim('QUAN_TRI'); expect((await s.call(quanly, 'PUT', `/roles/${q.id}`, { ...q, permissions: [...q.permissions, 'asset.view'] })).code).toBe(403); expect((await s.call(quanly, 'PUT', `/roles/${q.id}`, { ...q, permissions: q.permissions.filter((x) => x !== 'icd.edit') })).code).toBe(200);
  });
});
describe('danh mục và đơn vị', () => {
  it('danh mục: trùng tên báo đúng ô, đang dùng không xoá được, tên lạ trả 404', async () => {
    await s.db.update(t.people).set({ professionId: 1 }).where(eq(t.people.id, 4));
    const [bs, , cu] = (await s.call(quanly, 'GET', '/catalogs/chuc-danh')).body.sort((a: { id: number }, b: { id: number }) => a.id - b.id); expect(bs).toMatchObject({ used: 1, doctor: true });
    expect((await s.call(quanly, 'PUT', `/catalogs/chuc-danh/${bs.id}`, { ...bs, name: 'điều dưỡng' })).body.fields.name).toBeTruthy(); expect((await s.call(quanly, 'PUT', `/catalogs/chuc-danh/${bs.id}`, { ...bs, name: 'Bác sỹ' })).code).toBe(200);
    expect((await s.call(quanly, 'GET', '/people?q=bac sy')).body.total).toBe(1); expect((await s.call(quanly, 'DELETE', `/catalogs/chuc-danh/${bs.id}`)).code).toBe(409); expect((await s.call(quanly, 'DELETE', `/catalogs/chuc-danh/${cu.id}`)).code).toBe(200);
    expect((await s.call(quanly, 'GET', '/catalogs/la')).code).toBe(404); expect((await s.call(quanly, 'PUT', `/catalogs/chuc-vu/${bs.id}`, bs)).code).toBe(404); // đúng mã số nhưng sai loại
  });
  it('cây đơn vị: xếp cấp trên trước cấp dưới, không tạo vòng, còn người thì không xoá, mã dùng lại được sau khi xoá', async () => {
    const dv = (code: string, parentId: number | null) => ({ code, name: `Đơn vị ${code}`, shortName: '', kind: 'KHOA', parentId, headName: '', phone: '', email: '', note: '', sortOrder: 0, active: true });
    const all = async () => (await s.call(sieu, 'GET', '/units')).body as { id: number; code: string; depth: number }[], tim = async (c: string) => (await all()).find((d) => d.code === c)!;
    await s.call(sieu, 'POST', '/units', dv('A', null)); const a = await tim('A'); await s.call(sieu, 'POST', '/units', dv('B', a.id)); const b = await tim('B'); await s.call(sieu, 'POST', '/units', dv('C', b.id)); const c = await tim('C');
    expect((await all()).filter((d) => ['A', 'B', 'C'].includes(d.code)).map((d) => [d.code, d.depth])).toEqual([['A', 0], ['B', 1], ['C', 2]]);
    for (const parentId of [c.id, a.id]) expect((await s.call(sieu, 'PUT', `/units/${a.id}`, { ...a, parentId })).body.fields.parentId).toBeTruthy();
    expect((await s.call(sieu, 'DELETE', `/units/${a.id}`)).code).toBe(400); expect((await s.call(sieu, 'DELETE', '/units/1')).body.message).toMatch(/người thuộc/);
    expect((await s.call(sieu, 'DELETE', `/units/${c.id}`)).code).toBe(200); expect((await s.call(sieu, 'POST', '/units', dv('C', null))).code).toBe(201); expect((await s.call(sieu, 'POST', '/units', dv('c', null))).code).toBe(409);
  });
});
describe('cấu hình và nhật ký', () => {
  it('chỉ nhận giá trị đúng khoảng; giá trị cũ quá yếu được nâng lên mức an toàn', async () => {
    await s.db.insert(t.settings).values({ key: 'system.passwordMinLength', value: 1 });
    const get = async (k: string) => (await s.call(sieu, 'GET', '/settings')).body.find((x: { key: string }) => x.key === k).value;
    await s.call(sieu, 'PUT', '/settings', { values: { 'hospital.phone': '02383 000 000' } }); // làm mới bộ nhớ đệm
    expect(await get('system.passwordMinLength')).toBe(8);
    const sai = await s.call(sieu, 'PUT', '/settings', { values: { 'system.passwordMinLength': 4, 'backup.time': '25:00', 'hospital.logo': 'data:image/png;base64,PHN2Zz4=' } }); expect(Object.keys(sai.body.fields)).toHaveLength(3);
    expect((await s.call(sieu, 'PUT', '/settings', { values: { 'la.khong.co': 1 } })).code).toBe(400);
    expect((await s.call(sieu, 'PUT', '/settings', { values: { 'system.passwordMinLength': 12 } })).code).toBe(200);
    expect((await s.call(sieu, 'POST', '/auth/password', { currentPassword: PASSWORD, newPassword: 'NganHon12' })).body.fields.newPassword).toMatch(/12 ký tự/);
    expect((await s.app.inject('/api/branding')).json().phone).toBe('02383 000 000');
  });
  it('nhật ký tìm không dấu, lọc ngày, che ô bí mật, người phạm vi khoa không thấy việc của khoa khác', async () => {
    await s.db.insert(t.activities).values({ actorId: 1, actorName: 'Trần Quốc Bảo', action: 'UPDATE', area: 'kiosk', summary: 'Đổi khoá thiết bị', before: { apiToken: 'abc', ten: 'A' }, after: { apiToken: 'xyz', ten: 'B', o: { password: 'lo-ra' } } });
    const r = await s.call(sieu, 'GET', '/activities?q=bao khoa thiet bi'); expect(r.body.total).toBe(1); expect(r.text).not.toMatch(/abc|xyz|lo-ra/); expect(r.body.items[0].changes).toContainEqual({ field: 'ten', before: 'A', after: 'B' });
    expect((await s.call(sieu, 'GET', '/activities?to=2020-01-01')).body.total).toBe(0); expect((await s.call(sieu, 'GET', `/activities?from=${today()}&to=${today()}&area=kiosk`)).body.total).toBe(1);
    await s.login('duocsi', 'sai'); expect((await s.call(sieu, 'GET', '/activities?kind=dang-nhap&q=huu nam')).body.items[0]).toMatchObject({ ok: false, who: 'Bùi Hữu Nam', summary: 'Sai mật khẩu' });
    expect((await s.call(truongkhoa, 'GET', '/activities')).code).toBe(403); await s.call(sieu, 'POST', '/people/2/grants', { permission: 'audit.view', scope: 'HOME', reason: 'thử phạm vi khoa' });
    const cua = (await s.call(truongkhoa, 'GET', '/activities')).body; expect(cua.total).toBeGreaterThan(0); expect(cua.items.every((i: { who: string }) => i.who === 'Trần Quốc Bảo')).toBe(true);
  });
  it('mọi đường dẫn quản trị đòi đăng nhập và đúng quyền; bản dùng thử báo rõ không có sao lưu', async () => {
    const M: ['GET' | 'POST' | 'PUT' | 'DELETE', string, object?][] = [['GET', '/people'], ['POST', '/people'], ['PUT', '/people/1'], ['DELETE', '/people/1'], ['POST', '/people/1/restore'], ['PUT', '/people/1/account'], ['POST', '/people/1/account', { action: 'lock' }], ['POST', '/people/1/grants'], ['DELETE', '/people/1/grants/1'], ['DELETE', '/people/1/face'], ['GET', '/roles'], ['POST', '/roles'], ['PUT', '/roles/1'], ['DELETE', '/roles/1'], ['POST', '/units'], ['PUT', '/units/1'], ['DELETE', '/units/1'], ['POST', '/catalogs/chuc-danh'], ['PUT', '/catalogs/chuc-danh/1'], ['DELETE', '/catalogs/chuc-danh/1'], ['GET', '/settings'], ['PUT', '/settings'], ['GET', '/activities'], ['GET', '/backups/status'], ['POST', '/backups'], ['POST', '/backups/a/test'], ['POST', '/backups/a/restore'], ['GET', '/backups/a/download'], ['POST', '/backups/upload'], ['DELETE', '/backups/a']];
    await s.db.delete(t.grants).where(eq(t.grants.personId, 5)); const jar = (await s.login('moi')).cookie;
    for (const [m, u, b] of M) { expect((await s.call({}, m, u)).code, `${m} ${u}`).toBe(401); expect((await s.call(jar, m, u, b ?? (m === 'GET' || m === 'DELETE' ? undefined : {}))).code, `${m} ${u}`).toBe(403); }
    expect((await s.call(sieu, 'GET', '/backups/status')).body.available).toBe(false); expect((await s.call(sieu, 'POST', '/backups', {})).code).toBe(400);
  });
});
