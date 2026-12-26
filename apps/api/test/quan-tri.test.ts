import { and, desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema.ts';
import { today } from '../src/lib/text.ts';
import { PASSWORD, setup } from './helpers.ts';

let s: Awaited<ReturnType<typeof setup>>;
type Jar = Record<string, string>;
let sieu: Jar, quanly: Jar, truongkhoa: Jar;
const P: Record<string, number> = {}, R: Record<string, number> = {};
const call = async (cookies: Jar, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => { const r = await s.app.inject({ method, url: `/api${url}`, cookies, ...(payload ? { payload } : {}) }); return { code: r.statusCode, body: r.json(), text: r.body }; };
const detail = async (id: number) => (await call(sieu, 'GET', `/users/${id}`)).body;
const input = (o: object = {}) => ({ manv: '2001', username: 'nhanvien1', fullName: 'Vũ Minh Châu', title: '', phone: '', email: '', note: '', employeeTypeId: null, departmentId: 1, positionIds: [], roleIds: [], scopeDepartmentIds: [], ...o });
const edit = async (jar: Jar, id: number, o: object) => { const d = await detail(id); const { manv, username, fullName, title, phone, email, note, employeeTypeId, departmentId, positionIds, roleIds, scopeDepartmentIds, updatedAt } = d; return call(jar, 'PUT', `/users/${id}`, { manv: manv || '1', username, fullName, title, phone, email, note, employeeTypeId, departmentId, positionIds, roleIds, scopeDepartmentIds, updatedAt, ...o }); };

beforeAll(async () => {
  s = await setup();
  // Dữ liệu chèn kèm mã số nên phải đưa bộ đếm lên theo.
  for (const b of ['departments', 'users', 'roles', 'permissions']) await s.db.execute(`select setval(pg_get_serial_sequence('${b}','id'), (select max(id) from ${b}))`);
  const codes = ['user.create', 'user.update', 'user.delete', 'user.reset-password', 'user.assign-role', 'role.create', 'role.update', 'role.delete', 'department.create', 'department.update', 'department.delete', 'job_title.create', 'job_title.update', 'job_title.delete', 'job_title.view', 'setting.view', 'setting.update', 'audit.log.view', 'backup.view', 'asset.view', 'asset.delete'];
  for (const p of await s.db.insert(t.permissions).values(codes.map((code) => ({ code, name: `Quyền ${code}`, module: code.split('.')[0]!, action: 'x' }))).returning()) P[p.code] = p.id;
  P['user.view'] = 1; P['role.view'] = 2;
  for (const r of await s.db.insert(t.roles).values([
    { code: 'QUAN_LY', name: 'Quản lý nhân sự', dataScope: 'ALL' }, { code: 'TAI_SAN', name: 'Quản lý tài sản', dataScope: 'ALL' }, { code: 'NHAN_VIEN_TRUC', name: 'Trực khám', dataScope: 'OWN', isSystem: true }, { code: 'NS_KHOA', name: 'Nhân sự khoa', dataScope: 'DEPT' },
  ]).returning()) R[r.code] = r.id;
  const give = (role: string, list: string[]) => s.db.insert(t.rolePermissions).values(list.map((c) => ({ roleId: R[role]!, permissionId: P[c]! })));
  await give('QUAN_LY', ['user.view', 'role.view', ...codes.filter((c) => !c.startsWith('asset') && !c.startsWith('backup'))]); await give('TAI_SAN', ['asset.view', 'asset.delete']); await give('NS_KHOA', ['user.view', 'user.create', 'user.update', 'user.assign-role']);
  await s.db.insert(t.jobTitles).values([{ code: 'BS', name: 'Bác sĩ' }, { code: 'DD', name: 'Điều dưỡng' }, { code: 'CU', name: 'Y tá', active: false }]);
  await s.db.insert(t.managementPositions).values([{ code: 'TK', name: 'Trưởng khoa', sortOrder: 1 }, { code: 'BT', name: 'Bí thư', sortOrder: 2 }]);
  await s.db.insert(t.userRoles).values([{ userId: 3, roleId: R.QUAN_LY! }]);
  await s.db.delete(t.userRoles).where(eq(t.userRoles.userId, 2)); await s.db.insert(t.userRoles).values([{ userId: 2, roleId: R.NS_KHOA! }]);
  sieu = (await s.login('quantri')).cookie; quanly = (await s.login('duocsi')).cookie; truongkhoa = (await s.login('truongkhoa')).cookie;
});
afterAll(() => s.close());

describe('thêm, sửa người dùng', () => {
  let id = 0, tam = '';
  it('thêm được, mật khẩu tạm chỉ trả một lần và phải đổi ngay', async () => {
    const r = await call(quanly, 'POST', '/users', input());
    expect(r.code).toBe(201); ({ id, temporaryPassword: tam } = r.body); expect(tam).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){2}$/);
    const a = await s.login('nhanvien1', tam); expect(a.r.json().mustChangePassword).toBe(true);
    expect((await call(a.cookie, 'GET', '/departments')).body.message).toMatch(/đổi mật khẩu/);
    expect((await call(a.cookie, 'POST', '/auth/password', { currentPassword: tam, newPassword: 'MatKhauRieng#1' })).code).toBe(200);
    expect((await s.login('nhanvien1', 'MatKhauRieng#1')).r.json().mustChangePassword).toBe(false);
    expect(await s.db.select({ d: t.departmentHistory.departmentId, f: t.departmentHistory.effectiveFrom }).from(t.departmentHistory).where(eq(t.departmentHistory.userId, id))).toEqual([{ d: 1, f: today() }]);
    expect(JSON.stringify(await s.db.select().from(t.auditLogs))).not.toContain(tam);
  });
  it('trùng tên đăng nhập kể cả khác hoa thường, sai định dạng thì báo đúng ô', async () => {
    const r = await call(quanly, 'POST', '/users', input({ username: ' NhanVien1 ' })); expect(r.code).toBe(409); expect(r.body.fields.username).toBeTruthy();
    expect(Object.keys((await call(quanly, 'POST', '/users', input({ username: 'a b', manv: 'x y', fullName: ' ', email: 'sai' }))).body.fields).sort()).toEqual(['email', 'fullName', 'manv', 'username']);
  });
  it('hai người cùng sửa thì người sau được báo, không ghi đè', async () => {
    const cu = (await detail(id)).updatedAt;
    expect((await edit(quanly, id, { phone: '0900' })).code).toBe(200);
    expect((await edit(quanly, id, { phone: '0911', updatedAt: cu })).code).toBe(409); expect((await detail(id)).phone).toBe('0900');
  });
  it('chọn Bác sĩ thì tự có vai trò trực khám; chức danh lạ hoặc đã ngừng bị từ chối', async () => {
    expect((await edit(quanly, id, { title: 'Bác sĩ', positionIds: [2, 1] })).code).toBe(200);
    expect((await detail(id)).roleIds).toEqual([R.NHAN_VIEN_TRUC]);
    expect((await s.db.select({ m: t.users.managementPosition }).from(t.users).where(eq(t.users.id, id)))[0]!.m).toBe('Trưởng khoa; Bí thư');
    expect((await edit(quanly, id, { title: 'Phi công' })).body.fields.title).toBeTruthy(); expect((await edit(quanly, id, { title: 'Y tá' })).code).toBe(400);
  });
  it('chuyển khoa ghi thêm mốc, không sửa mốc cũ, không cho lùi trước mốc gần nhất', async () => {
    const mai = today(Date.now() + 86_400_000), kia = today(Date.now() + 2 * 86_400_000);
    expect((await edit(quanly, id, { departmentId: 2, departmentFrom: '2020-01-01' })).body.fields.departmentFrom).toBeTruthy(); expect((await detail(id)).departmentId).toBe(1);
    expect((await edit(quanly, id, { departmentId: 2, departmentFrom: mai })).code).toBe(200);
    expect((await edit(quanly, id, { departmentId: 1, departmentFrom: mai })).code).toBe(400);
    expect((await edit(quanly, id, { departmentId: 1, departmentFrom: kia })).code).toBe(200);
    expect((await detail(id)).history.map((h: { from: string }) => h.from)).toEqual([kia, mai, today()]);
    // Người cũ chưa có mốc nào: tạo mốc nền cho khoa cũ trước.
    expect((await edit(sieu, 5, { departmentId: 1, departmentFrom: mai })).code).toBe(200);
    expect((await detail(5)).history).toEqual([{ departmentName: 'Khoa Nội', from: mai }, { departmentName: 'Khoa Dược', from: '1900-01-01' }]);
  });
  it('lưu mà không đổi gì thì không sinh nhật ký; lưu có đổi thì nhật ký chỉ nêu ô đổi', async () => {
    const dem = async () => (await s.db.select().from(t.auditLogs)).length, n = await dem();
    await edit(quanly, id, {}); expect(await dem()).toBe(n);
    await edit(quanly, id, { note: 'ghi chú' });
    const [l] = await s.db.select().from(t.auditLogs).orderBy(desc(t.auditLogs.id)).limit(1); expect(l!.afterData).toEqual({ note: 'ghi chú' }); expect(l!.username).toBe('duocsi');
  });
  it('cấp lại mật khẩu thì phiên cũ dừng; khoá, xoá, phục hồi đúng trạng thái', async () => {
    const jar = (await s.login('nhanvien1', 'MatKhauRieng#1')).cookie;
    const r = await call(quanly, 'POST', `/users/${id}/action`, { action: 'reset-password' }); expect(r.body.temporaryPassword).toBeTruthy();
    expect((await call(jar, 'GET', '/auth/me')).code).toBe(401); expect((await s.login('nhanvien1', 'MatKhauRieng#1')).r.statusCode).toBe(401);
    await call(quanly, 'POST', `/users/${id}/action`, { action: 'lock' }); expect((await s.login('nhanvien1', r.body.temporaryPassword)).r.statusCode).toBe(403);
    expect((await call(quanly, 'POST', `/users/${id}/action`, { action: 'delete' })).code).toBe(200);
    expect((await call(quanly, 'GET', '/users?status=all&q=Vu Minh')).body.total).toBe(0); expect((await call(quanly, 'GET', '/users?status=deleted')).body.total).toBe(1);
    // Tên đăng nhập đã có người khác dùng thì chưa phục hồi được.
    const moi = await call(quanly, 'POST', '/users', input({ fullName: 'Người Mới' })); expect(moi.code).toBe(201);
    expect((await call(quanly, 'POST', `/users/${id}/action`, { action: 'restore' })).code).toBe(409);
    await call(quanly, 'POST', `/users/${moi.body.id}/action`, { action: 'delete' });
    expect((await call(quanly, 'POST', `/users/${id}/action`, { action: 'restore' })).code).toBe(200); expect((await detail(id)).active).toBe(true);
  });
});

describe('chặn tự nâng quyền', () => {
  it('không cấp được vai trò, quyền, phạm vi mà mình không có', async () => {
    expect((await edit(quanly, 5, { roleIds: [R.TAI_SAN] })).code).toBe(403); expect((await edit(quanly, 5, { roleIds: [1] })).code).toBe(403);
    expect((await call(quanly, 'POST', '/users', input({ username: 'x1', roleIds: [R.TAI_SAN] }))).code).toBe(403);
    expect((await call(quanly, 'POST', '/users/5/exceptions', { permissionId: P['asset.view'], effect: 'GRANT', reason: 'thử cấp vượt' })).code).toBe(403);
    const vai = { code: 'moi', name: 'Mới', description: '', dataScope: 'ALL', active: true };
    expect((await call(quanly, 'POST', '/roles', { ...vai, permissionIds: [P['asset.view']] })).code).toBe(403);
    const ql = (await call(sieu, 'GET', '/roles')).body.find((r: { code: string }) => r.code === 'QUAN_LY');
    expect((await call(quanly, 'PUT', `/roles/${ql.id}`, { ...ql, permissionIds: [...ql.permissionIds, P['asset.view']] })).code).toBe(403);
    expect((await call(quanly, 'PUT', `/roles/${ql.id}`, { ...ql, permissionIds: [...ql.permissionIds], description: 'mô tả' })).code).toBe(200);
  });
  it('không tự thêm vai trò, không tự đổi khoa, không tự khoá, không tự cấp quyền riêng', async () => {
    expect((await edit(quanly, 3, { roleIds: [R.QUAN_LY, R.NS_KHOA] })).code).toBe(403); expect((await edit(quanly, 3, { departmentId: 1 })).code).toBe(403);
    expect((await edit(quanly, 3, { scopeDepartmentIds: [1] })).code).toBe(403); expect((await edit(quanly, 3, { phone: '1' })).code).toBe(200);
    for (const action of ['lock', 'delete', 'reset-password']) expect((await call(quanly, 'POST', '/users/3/action', { action })).code).toBe(400);
    expect((await call(quanly, 'POST', '/users/3/exceptions', { permissionId: P['user.view'], effect: 'GRANT', reason: 'tự cấp cho mình' })).code).toBe(403);
  });
  it('không đụng được tài khoản tối cao; không cấp lại mật khẩu của người nhiều quyền hơn', async () => {
    expect((await edit(quanly, 1, { phone: '1' })).code).toBe(403);
    for (const action of ['lock', 'reset-password', 'delete', 'logout']) expect((await call(quanly, 'POST', '/users/1/action', { action })).code).toBe(403);
    await s.db.insert(t.userRoles).values({ userId: 5, roleId: R.TAI_SAN! });
    expect((await call(quanly, 'POST', '/users/5/action', { action: 'reset-password' })).code).toBe(403); expect((await call(sieu, 'POST', '/users/5/action', { action: 'reset-password' })).code).toBe(200);
    await s.db.delete(t.userRoles).where(and(eq(t.userRoles.userId, 5), eq(t.userRoles.roleId, R.TAI_SAN!)));
  });
  it('luôn còn một Quản trị tối cao', async () => {
    expect((await edit(sieu, 1, { roleIds: [] })).code).toBe(400);
    expect((await edit(sieu, 4, { roleIds: [1] })).code).toBe(200); // tài khoản 4 đang khoá nên không tính
    expect((await edit(sieu, 1, { roleIds: [] })).code).toBe(400);
    await edit(sieu, 4, { roleIds: [] });
  });
  it('người phạm vi khoa chỉ thao tác trong khoa mình', async () => {
    expect((await call(truongkhoa, 'GET', '/users/3')).code).toBe(404); expect((await edit(truongkhoa, 3, { phone: '9' })).code).toBe(404);
    expect((await call(truongkhoa, 'POST', '/users', input({ username: 'k2', departmentId: 2 }))).code).toBe(403); expect((await call(truongkhoa, 'POST', '/users', input({ username: 'k0', departmentId: null }))).code).toBe(400);
    expect((await call(truongkhoa, 'POST', '/users', input({ username: 'k1' }))).code).toBe(201);
    expect((await call(truongkhoa, 'POST', '/users', input({ username: 'k3', roleIds: [R.QUAN_LY] }))).code).toBe(403);
  });
  it('thu hồi riêng có hiệu lực ngay, có hạn, bỏ lệnh thu hồi cũng phải đủ quyền', async () => {
    const jar = (await s.login('duocsi')).cookie;
    expect((await call(sieu, 'POST', '/users/3/exceptions', { permissionId: P['role.view'], effect: 'DENY', reason: 'tạm thu hồi', expiresAt: '2020-01-01' })).code).toBe(400);
    expect((await call(sieu, 'POST', '/users/3/exceptions', { permissionId: P['role.view'], effect: 'DENY', reason: 'ngắn'.slice(0, 3) })).code).toBe(400);
    expect((await call(sieu, 'POST', '/users/3/exceptions', { permissionId: P['role.view'], effect: 'DENY', reason: 'tạm thu hồi', expiresAt: today() })).code).toBe(200);
    expect((await call(jar, 'GET', '/permissions')).code).toBe(200); // vẫn vào được nhờ quyền gán vai trò
    expect((await call(jar, 'GET', '/auth/me')).body.permissions).not.toContain('role.view');
    expect((await call(sieu, 'DELETE', `/users/3/exceptions/${P['role.view']}`)).code).toBe(200); expect((await call(jar, 'GET', '/auth/me')).body.permissions).toContain('role.view');
  });
});

describe('vai trò, danh mục, khoa phòng', () => {
  it('vai trò có sẵn giữ nguyên mã, không xoá; vai trò đang có người dùng không xoá được', async () => {
    const list = (await call(sieu, 'GET', '/roles')).body, truc = list.find((r: { code: string }) => r.code === 'NHAN_VIEN_TRUC');
    expect((await call(sieu, 'PUT', `/roles/${truc.id}`, { ...truc, code: 'KHAC' })).code).toBe(400); expect((await call(sieu, 'DELETE', `/roles/${truc.id}`)).code).toBe(400);
    expect((await call(sieu, 'PUT', '/roles/1', { ...list.find((r: { id: number }) => r.id === 1), name: 'X' })).code).toBe(400); expect((await call(sieu, 'DELETE', `/roles/${R.QUAN_LY}`)).code).toBe(400);
    expect((await call(sieu, 'DELETE', `/roles/${R.TAI_SAN}`)).code).toBe(200);
    expect((await call(sieu, 'POST', '/roles', { code: 'quan_ly', name: 'Trùng', description: '', dataScope: 'OWN', active: true, permissionIds: [] })).code).toBe(409);
  });
  it('đổi tên chức danh thì hồ sơ đổi theo; đang dùng thì không xoá được', async () => {
    const list = (await call(quanly, 'GET', '/catalogs/chuc-danh')).body, bs = list.find((c: { code: string }) => c.code === 'BS'); expect(bs.userCount).toBe(1);
    expect((await call(quanly, 'PUT', `/catalogs/chuc-danh/${bs.id}`, { ...bs, name: 'Điều dưỡng' })).body.fields.name).toBeTruthy();
    expect((await call(quanly, 'PUT', `/catalogs/chuc-danh/${bs.id}`, { ...bs, name: 'Bác sỹ' })).code).toBe(200);
    expect((await call(quanly, 'GET', '/users?q=bac sy')).body.total).toBe(1); expect((await call(quanly, 'DELETE', `/catalogs/chuc-danh/${bs.id}`)).code).toBe(409);
    expect((await call(quanly, 'DELETE', `/catalogs/chuc-danh/${list.find((c: { code: string }) => c.code === 'CU').id}`)).code).toBe(200);
    expect((await call(quanly, 'GET', '/catalogs/la')).code).toBe(404); expect((await call(quanly, 'POST', '/catalogs/chuc-vu', { code: 'a', name: 'a', note: '', sortOrder: 0, active: true })).code).toBe(403);
    const tk = (await call(sieu, 'GET', '/catalogs/chuc-vu')).body[0];
    expect((await call(sieu, 'PUT', `/catalogs/chuc-vu/${tk.id}`, { ...tk, name: 'Chủ nhiệm khoa', sortOrder: 9 })).code).toBe(200);
    expect((await s.db.select({ m: t.users.managementPosition }).from(t.users).where(eq(t.users.title, 'Bác sỹ')))[0]!.m).toBe('Bí thư; Chủ nhiệm khoa');
  });
  it('cây khoa phòng: chuyển nhánh thì cả nhánh con đổi theo, không tạo vòng, còn người thì không xoá', async () => {
    const dv = (code: string, parentId: number | null) => ({ code, name: `Đơn vị ${code}`, shortName: '', kind: 'KHOA', parentId, headName: '', phone: '', email: '', note: '', reportEnabled: true, sortOrder: 0, active: true });
    const tim = async (code: string) => (await call(sieu, 'GET', '/departments')).body.find((d: { code: string }) => d.code === code);
    await call(sieu, 'POST', '/departments', dv('A', null)); const a = await tim('A'); await call(sieu, 'POST', '/departments', dv('B', a.id)); const b = await tim('B'); await call(sieu, 'POST', '/departments', dv('C', b.id)); await call(sieu, 'POST', '/departments', dv('Z', null)); const z = await tim('Z');
    expect((await tim('C')).path).toBe(`/${a.id}/${b.id}/${(await tim('C')).id}/`);
    expect((await call(sieu, 'PUT', `/departments/${a.id}`, { ...a, parentId: (await tim('C')).id })).body.fields.parentId).toBeTruthy(); expect((await call(sieu, 'PUT', `/departments/${a.id}`, { ...a, parentId: a.id })).code).toBe(400);
    expect((await call(sieu, 'PUT', `/departments/${a.id}`, { ...a, parentId: z.id })).code).toBe(200);
    expect(await tim('C')).toMatchObject({ level: 4, path: `/${z.id}/${a.id}/${b.id}/${(await tim('C')).id}/` });
    expect((await call(sieu, 'DELETE', `/departments/${a.id}`)).code).toBe(400); expect((await call(sieu, 'DELETE', '/departments/1')).body.message).toMatch(/người thuộc/);
    expect((await call(sieu, 'DELETE', `/departments/${(await tim('C')).id}`)).code).toBe(200); expect((await call(sieu, 'POST', '/departments', dv('C', null))).code).toBe(201); expect((await call(sieu, 'POST', '/departments', dv('C', null))).code).toBe(409);
  });
});

describe('cấu hình và nhật ký', () => {
  it('chỉ nhận giá trị đúng khoảng; giá trị cũ quá yếu được nâng lên mức an toàn', async () => {
    await s.db.insert(t.settings).values({ key: 'system.passwordMinLength', value: 1 });
    const get = async (k: string) => (await call(sieu, 'GET', '/settings')).body.find((x: { key: string }) => x.key === k).value;
    await call(sieu, 'PUT', '/settings', { values: { 'hospital.phone': '02383 000 000' } }); // làm mới bộ nhớ đệm
    expect(await get('system.passwordMinLength')).toBe(8);
    const sai = await call(sieu, 'PUT', '/settings', { values: { 'system.passwordMinLength': 4, 'backup.time': '25:00', 'hospital.logo': 'data:image/png;base64,PHN2Zz4=' } }); expect(Object.keys(sai.body.fields)).toHaveLength(3);
    expect((await call(sieu, 'PUT', '/settings', { values: { 'la.khong.co': 1 } })).code).toBe(400);
    expect((await call(sieu, 'PUT', '/settings', { values: { 'system.passwordMinLength': 12 } })).code).toBe(200);
    expect((await call(sieu, 'POST', '/auth/password', { currentPassword: PASSWORD, newPassword: 'NganHon12' })).body.fields.newPassword).toMatch(/12 ký tự/);
    expect((await s.app.inject('/api/branding')).json().phone).toBe('02383 000 000');
  });
  it('nhật ký tìm không dấu, lọc ngày, che ô bí mật, người phạm vi khoa không thấy nhật ký khoa khác', async () => {
    await s.db.insert(t.auditLogs).values({ userId: 1, action: 'UPDATE', module: 'KIOSK', description: 'Đổi khoá thiết bị', beforeData: { apiToken: 'abc', ten: 'A' }, afterData: { apiToken: 'xyz', ten: 'B', o: { password: 'lo-ra' } } });
    const r = await call(sieu, 'GET', '/audit?q=doi khoa thiet bi'); expect(r.body.total).toBe(1); expect(r.text).not.toMatch(/abc|xyz|lo-ra/); expect(r.body.items[0].changes).toContainEqual({ field: 'ten', before: 'A', after: 'B' });
    expect((await call(sieu, 'GET', '/audit?to=2020-01-01')).body.total).toBe(0); expect((await call(sieu, 'GET', `/audit?from=${today()}&to=${today()}&module=KIOSK`)).body.total).toBe(1);
    expect((await call(sieu, 'GET', '/audit?kind=dang-nhap&q=nhanvien1')).body.total).toBeGreaterThan(3); expect((await call(truongkhoa, 'GET', '/audit')).code).toBe(403);
    await call(sieu, 'POST', '/users/2/exceptions', { permissionId: P['audit.log.view'], effect: 'GRANT', reason: 'thử phạm vi khoa' });
    expect((await call(truongkhoa, 'GET', '/audit?q=doi khoa thiet bi')).body.total).toBe(1); // tài khoản 1 cùng khoa
    expect((await call(truongkhoa, 'GET', '/audit?module=ADMIN')).body.items.every((i: { username: string }) => i.username !== 'duocsi')).toBe(true);
  });
  it('mọi đường dẫn quản trị đòi đăng nhập và đúng quyền; bản dùng thử báo rõ không có sao lưu', async () => {
    const urls: ['GET' | 'POST' | 'PUT' | 'DELETE', string][] = [['GET', '/users/1'], ['POST', '/users'], ['PUT', '/users/1'], ['POST', '/users/1/action'], ['POST', '/users/1/exceptions'], ['DELETE', '/users/1/exceptions/1'], ['GET', '/permissions'], ['GET', '/roles'], ['POST', '/roles'], ['PUT', '/roles/1'], ['DELETE', '/roles/1'], ['POST', '/departments'], ['PUT', '/departments/1'], ['DELETE', '/departments/1'], ['GET', '/catalogs/chuc-danh'], ['POST', '/catalogs/chuc-danh'], ['PUT', '/catalogs/chuc-danh/1'], ['DELETE', '/catalogs/chuc-danh/1'], ['GET', '/settings'], ['PUT', '/settings'], ['GET', '/audit'], ['GET', '/backups/status'], ['POST', '/backups'], ['POST', '/backups/a/test'], ['POST', '/backups/a/restore'], ['GET', '/backups/a/download'], ['POST', '/backups/upload'], ['DELETE', '/backups/a']];
    const thuong = await call(sieu, 'POST', '/users', input({ username: 'thuong' })); await s.db.update(t.users).set({ tempPassword: false }).where(eq(t.users.id, thuong.body.id));
    const jar = (await s.login('thuong', thuong.body.temporaryPassword)).cookie;
    for (const [m, u] of urls) { expect((await call({}, m, u)).code, `${m} ${u}`).toBe(401); expect((await call(jar, m, u, m === 'GET' || m === 'DELETE' ? undefined : u.endsWith('/action') ? { action: 'lock' } : {})).code, `${m} ${u}`).toBe(403); }
    expect((await call(sieu, 'GET', '/backups/status')).body.available).toBe(false); expect((await call(sieu, 'POST', '/backups', {})).code).toBe(400);
  });
});
