import { desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema/index.ts';
import { today } from '../src/lib/text.ts';
import { PASSWORD, setup, type Jar } from './helpers.ts';

let s: Awaited<ReturnType<typeof setup>>, sieu: Jar, quanly: Jar, truongkhoa: Jar;
const detail = async (id: number) => (await s.call(sieu, 'GET', `/people/${id}`)).body;
const input = (o: object = {}) => ({ staffCode: '2001', fullName: 'Vũ Minh Châu', professionId: null, employeeTypeId: null, unitId: 1, positionIds: [], phone: '', email: '', note: '', active: true, ...o });
const edit = async (jar: Jar, id: number, o: object) => { const { staffCode, fullName, professionId, employeeTypeId, unitId, positionIds, phone, email, note, active, updatedAt } = await detail(id); return s.call(jar, 'PUT', `/people/${id}`, { staffCode, fullName, professionId, employeeTypeId, unitId, positionIds, phone, email, note, active, updatedAt, ...o }); };
const act = (jar: Jar, id: number, action: string) => s.call(jar, 'POST', `/people/${id}/account`, { action });
const give = (jar: Jar, id: number, o: object) => s.call(jar, 'POST', `/people/${id}/grants`, o);
const role = (code: string, scope = 'ALL', o: object = {}) => ({ roleId: s.roles[code], scope, ...o });
const drop = async (jar: Jar, id: number, pick: (g: { roleId: number; permission: string }) => boolean) => s.call(jar, 'DELETE', `/people/${id}/grants/${(await detail(id)).grants.find(pick).id}`);

beforeAll(async () => {
  s = await setup(); await s.give(3, 'QUAN_TRI');
  // Trưởng khoa này được thêm quyền quản lý nhân sự và giao quyền trong khoa mình.
  await s.db.insert(t.grants).values(['people.edit', 'people.account', 'people.grant'].map((permission) => ({ personId: 2, permission, scope: 'HOME' as const, reason: 'nhân sự khoa' })));
  [sieu, quanly, truongkhoa] = (await Promise.all(['quantri', 'duocsi', 'truongkhoa'].map((u) => s.login(u)))).map((x) => x.cookie) as unknown as [Jar, Jar, Jar];
});
afterAll(() => s.close());

describe('thêm, sửa hồ sơ và tài khoản', () => {
  let id = 0, tam = '';
  it('thêm kèm tài khoản: mật khẩu tạm chỉ trả một lần và phải đổi ngay', async () => {
    const r = await s.call(quanly, 'POST', '/people', input({ username: 'nhanvien1' }));
    expect(r.code).toBe(201); ({ id, temporaryPassword: tam } = r.body); expect(tam).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){2}$/);
    const a = await s.login('nhanvien1', tam); expect(a.r.json().mustChangePassword).toBe(true);
    expect((await s.call(a.cookie, 'GET', '/units')).body.message).toMatch(/đổi mật khẩu/);
    expect((await s.call(a.cookie, 'POST', '/auth/password', { currentPassword: tam, newPassword: 'MatKhauRieng#1' })).code).toBe(200);
    expect((await s.login('nhanvien1', 'MatKhauRieng#1')).r.json().mustChangePassword).toBe(false);
    expect((await detail(id)).units).toEqual([{ name: 'Khoa Nội', from: today() }]);
    expect(JSON.stringify(await s.db.select().from(t.activities))).not.toContain(tam);
  });
  it('hồ sơ không cần tài khoản; mở tài khoản và đổi tên đăng nhập sau', async () => {
    const r = await s.call(quanly, 'POST', '/people', input({ fullName: 'Ngô Thị Mận' })); expect(r.body.temporaryPassword).toBeUndefined();
    expect((await detail(r.body.id)).account).toBeNull(); expect((await s.call(quanly, 'GET', '/people?show=no-account')).body.items.map((x: { id: number }) => x.id)).toEqual([r.body.id]);
    expect((await act(quanly, r.body.id, 'lock')).code).toBe(400);
    const mo = await s.call(quanly, 'PUT', `/people/${r.body.id}/account`, { username: 'Man' }); expect((await s.login('man', mo.body.temporaryPassword)).r.statusCode).toBe(200);
    expect((await s.call(quanly, 'PUT', `/people/${r.body.id}/account`, { username: 'NHANVIEN1' })).code).toBe(409);
    expect((await s.call(quanly, 'PUT', `/people/${r.body.id}/account`, { username: 'man2' })).body.temporaryPassword).toBeUndefined(); expect((await s.login('man2', mo.body.temporaryPassword)).r.statusCode).toBe(200);
  });
  it('trùng tên đăng nhập kể cả khác hoa thường, sai định dạng thì báo đúng ô và không để lại hồ sơ dở', async () => {
    const n = await s.count('people'), r = await s.call(quanly, 'POST', '/people', input({ username: ' NhanVien1 ' })); expect(r.code).toBe(409); expect(r.body.fields.username).toBeTruthy(); expect(await s.count('people')).toBe(n);
    expect(Object.keys((await s.call(quanly, 'POST', '/people', input({ username: 'a b', staffCode: 'x y', fullName: ' ', email: 'sai' }))).body.fields).sort()).toEqual(['email', 'fullName', 'staffCode', 'username']);
  });
  it('hai người cùng sửa thì người sau được báo, không ghi đè', async () => {
    const cu = (await detail(id)).updatedAt;
    expect((await edit(quanly, id, { phone: '0900' })).code).toBe(200);
    expect((await edit(quanly, id, { phone: '0911', updatedAt: cu })).code).toBe(409); expect((await detail(id)).phone).toBe('0900');
  });
  it('chức danh bác sĩ tự có phần việc của bác sĩ; mục sai loại hoặc đã ngừng bị từ chối', async () => {
    expect((await detail(id)).access).toEqual({});
    expect((await edit(quanly, id, { professionId: 1, positionIds: [5, 4] })).code).toBe(200);
    expect(await detail(id)).toMatchObject({ access: { 'claim.fix': [] }, positionIds: [4, 5] });
    for (const x of [3, 4, 999]) expect((await edit(quanly, id, { professionId: x })).body.fields.professionId).toBeTruthy();
    expect((await s.call(quanly, 'GET', '/people?q=bac si')).body.items.map((x: { positions: string[] }) => x.positions)).toEqual([['Trưởng khoa', 'Bí thư']]);
  });
  it('chuyển đơn vị ghi thêm mốc, không sửa mốc cũ, không cho lùi trước mốc gần nhất', async () => {
    const mai = today(Date.now() + 86_400_000), kia = today(Date.now() + 2 * 86_400_000);
    expect((await edit(quanly, id, { unitId: 2, unitFrom: '2020-01-01' })).body.fields.unitFrom).toBeTruthy(); expect((await detail(id)).unitId).toBe(1);
    expect((await edit(quanly, id, { unitId: 2, unitFrom: mai })).code).toBe(200);
    expect((await edit(quanly, id, { unitId: 1, unitFrom: mai })).code).toBe(400);
    expect((await edit(quanly, id, { unitId: 1, unitFrom: kia })).code).toBe(200);
    expect((await detail(id)).units.map((h: { from: string }) => h.from)).toEqual([kia, mai, today()]);
    // Người cũ chưa có mốc nào: tạo mốc nền cho đơn vị cũ trước.
    expect((await edit(sieu, 4, { unitId: 1, unitFrom: mai })).code).toBe(200);
    expect((await detail(4)).units).toEqual([{ name: 'Khoa Nội', from: mai }, { name: 'Khoa Dược', from: '1900-01-01' }]);
  });
  it('lưu mà không đổi gì thì không sinh nhật ký; có đổi thì chỉ nêu ô đổi, bằng tên chứ không bằng mã số', async () => {
    const n = await s.count('activities'); await edit(quanly, id, {}); expect(await s.count('activities')).toBe(n);
    await edit(quanly, id, { professionId: 2 });
    const [l] = await s.db.select().from(t.activities).orderBy(desc(t.activities.id)).limit(1); expect(l).toMatchObject({ before: { profession: 'Bác sĩ' }, after: { profession: 'Điều dưỡng' }, actorName: 'Bùi Hữu Nam', area: 'people' });
  });
  it('cấp lại mật khẩu thì phiên cũ dừng; khoá, nghỉ việc, xoá, phục hồi đúng trạng thái', async () => {
    const jar = (await s.login('nhanvien1', 'MatKhauRieng#1')).cookie, r = await act(quanly, id, 'reset-password'); expect(r.body.temporaryPassword).toBeTruthy();
    const vao = async () => (await s.login('nhanvien1', r.body.temporaryPassword)).r.statusCode;
    expect((await s.call(jar, 'GET', '/auth/me')).code).toBe(401); expect((await s.login('nhanvien1', 'MatKhauRieng#1')).r.statusCode).toBe(401); expect(await vao()).toBe(200);
    await act(quanly, id, 'lock'); expect(await vao()).toBe(403); await act(quanly, id, 'open'); expect(await vao()).toBe(200);
    await edit(quanly, id, { active: false }); expect(await vao()).toBe(403); expect((await s.call(quanly, 'GET', '/people?show=left')).body.total).toBe(1); await edit(quanly, id, { active: true }); expect(await vao()).toBe(200);
    expect((await s.call(quanly, 'DELETE', `/people/${id}`)).code).toBe(200); expect(await vao()).toBe(401);
    expect((await s.call(quanly, 'GET', '/people?q=vu minh')).body.total).toBe(0); expect((await s.call(quanly, 'GET', '/people?show=deleted')).body.total).toBe(1);
    // Tên đăng nhập của người đã xoá dùng lại được cho người khác.
    expect((await s.call(quanly, 'POST', '/people', input({ fullName: 'Người Mới', username: 'nhanvien1' }))).code).toBe(201);
    expect((await edit(quanly, id, { phone: '1' })).code).toBe(400); expect((await s.call(quanly, 'POST', `/people/${id}/restore`)).code).toBe(200);
    expect(await detail(id)).toMatchObject({ deleted: false, active: true, account: null, grants: [] });
  });
});

describe('giao quyền và chặn tự nâng quyền', () => {
  it('quản trị giao được việc chuyên môn mình không làm, nhưng không giao được quyền quản trị mình không có', async () => {
    expect((await give(quanly, 4, role('TAI_SAN'))).code).toBe(200); expect((await detail(4)).access['asset.edit']).toBe('ALL');
    expect((await give(quanly, 4, role('SUPER_ADMIN'))).code).toBe(403);
    expect((await give(quanly, 4, { permission: 'backup.restore', scope: 'ALL', reason: 'thử vượt quyền' })).code).toBe(403);
    expect((await drop(quanly, 4, (g) => g.roleId === s.roles.TAI_SAN)).code).toBe(200); expect((await detail(4)).access).toEqual({});
  });
  it('rộng ở việc này không làm rộng việc khác', async () => {
    await give(quanly, 4, role('THU_KY_KHOA', 'HOME')); await give(quanly, 4, { permission: 'report.view', scope: 'ALL', reason: 'tổng hợp báo cáo' }); await give(quanly, 4, { permission: 'time.view', scope: 'UNITS', unitIds: [2], reason: 'theo dõi khoa Dược' });
    expect((await detail(4)).access).toMatchObject({ 'time.edit': [1], 'time.view': [1, 2], 'report.enter': [1], 'report.view': 'ALL' });
  });
  it('kiểm tra ô nhập khi giao: quyền lẻ cần lý do, đơn vị phải có thật, việc toàn viện không giao theo khoa', async () => {
    expect((await give(quanly, 4, { permission: 'asset.view', scope: 'ALL' })).body.fields.reason).toBeTruthy(); expect((await give(quanly, 4, { ...role('XEP_LICH', 'UNITS'), unitIds: [] })).body.fields.unitIds).toBeTruthy();
    expect((await give(quanly, 4, { ...role('XEP_LICH', 'UNITS'), unitIds: [99] })).body.fields.unitIds).toBeTruthy(); expect((await give(quanly, 4, { permission: 'duty.run', scope: 'HOME', reason: 'thử theo khoa' })).body.fields.scope).toBeTruthy();
    expect((await give(quanly, 4, { ...role('XEP_LICH'), permission: 'asset.view' })).code).toBe(400); expect((await give(quanly, 4, { permission: 'khong.co', scope: 'ALL', reason: 'thử quyền lạ' })).code).toBe(400);
    expect((await give(quanly, 4, role('XEP_LICH', 'ALL', { expiresOn: '2020-01-01' }))).body.fields.expiresOn).toBeTruthy();
  });
  it('giao có hạn thì tự hết; giao lại thì thay phạm vi chứ không nhân đôi', async () => {
    expect((await give(quanly, 4, role('XEP_LICH', 'ALL', { expiresOn: today() }))).code).toBe(200); expect((await detail(4)).access['duty.arrange']).toBe('ALL');
    await give(quanly, 4, role('XEP_LICH', 'HOME', { expiresOn: today() })); expect((await detail(4)).access['duty.arrange']).toEqual([1]);
    await s.db.update(t.grants).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(t.grants.roleId, s.roles.XEP_LICH!));
    const d = await detail(4); expect(d.access['duty.arrange']).toBeUndefined(); expect(d.grants.filter((g: { expired: boolean }) => g.expired)).toHaveLength(1);
  });
  it('không tự giao cho mình, không tự đổi đơn vị, không tự khoá, không tự cấp mật khẩu tạm', async () => {
    expect((await give(quanly, 3, role('TAI_SAN'))).code).toBe(403); expect((await edit(quanly, 3, { unitId: 1 })).code).toBe(403); expect((await edit(quanly, 3, { active: false })).code).toBe(400); expect((await edit(quanly, 3, { phone: '1' })).code).toBe(200);
    for (const a of ['lock', 'sign-out', 'reset-password']) expect((await act(quanly, 3, a)).code).toBe(400); expect((await s.call(quanly, 'DELETE', '/people/3')).code).toBe(400);
  });
  it('không đụng được người có quyền quản trị cao hơn, kể cả đổi tên đăng nhập', async () => {
    expect((await edit(quanly, 1, { phone: '1' })).code).toBe(403); expect((await s.call(quanly, 'PUT', '/people/1/account', { username: 'chiem' })).code).toBe(403); expect((await s.call(quanly, 'DELETE', '/people/1')).code).toBe(403); expect((await give(quanly, 1, role('TAI_SAN'))).code).toBe(403);
    for (const a of ['lock', 'reset-password', 'sign-out']) expect((await act(quanly, 1, a)).code).toBe(403);
    expect((await give(sieu, 5, { permission: 'backup.restore', scope: 'ALL', reason: 'thử quyền cao' })).code).toBe(200);
    expect((await act(quanly, 5, 'reset-password')).code).toBe(403); expect((await drop(quanly, 5, (g) => g.permission === 'backup.restore')).code).toBe(403); expect((await drop(sieu, 5, (g) => g.permission === 'backup.restore')).code).toBe(200);
  });
  it('luôn còn một Quản trị tối cao dùng được lâu dài', async () => {
    const goTC = () => drop(sieu, 1, (g) => g.roleId === s.roles.SUPER_ADMIN);
    expect((await goTC()).code).toBe(400);
    expect((await give(sieu, 4, role('SUPER_ADMIN'))).code).toBe(200); expect((await goTC()).code).toBe(400); // tài khoản 4 đang khoá nên không tính
    expect((await give(sieu, 5, role('SUPER_ADMIN', 'ALL', { expiresOn: today() }))).code).toBe(200); expect((await goTC()).code).toBe(400); // giao có hạn cũng không tính
    expect((await give(sieu, 1, role('SUPER_ADMIN', 'ALL', { expiresOn: today() }))).code).toBe(400);
    for (const x of [4, 5]) expect((await drop(sieu, x, (g) => g.roleId === s.roles.SUPER_ADMIN)).code).toBe(200);
  });
  it('người có phạm vi khoa chỉ thao tác trong khoa mình', async () => {
    expect((await s.call(truongkhoa, 'GET', '/people/3')).code).toBe(404); expect((await edit(truongkhoa, 3, { phone: '9' })).code).toBe(404); expect((await act(truongkhoa, 3, 'lock')).code).toBe(404);
    expect((await s.call(truongkhoa, 'POST', '/people', input({ unitId: 2 }))).code).toBe(403); expect((await s.call(truongkhoa, 'POST', '/people', input({ unitId: null }))).body.fields.unitId).toBeTruthy();
    const r = await s.call(truongkhoa, 'POST', '/people', input({ fullName: 'Lê Khoa Nội', username: 'k1' })); expect(r.code).toBe(201);
    expect((await give(truongkhoa, r.body.id, role('THU_KY_KHOA', 'HOME'))).code).toBe(200); expect((await give(truongkhoa, r.body.id, role('THU_KY_KHOA'))).code).toBe(403); expect((await give(truongkhoa, r.body.id, { ...role('THU_KY_KHOA', 'UNITS'), unitIds: [1, 2] })).code).toBe(403);
    expect((await edit(truongkhoa, r.body.id, { unitId: 2 })).code).toBe(403);
  });
  it('nút hiện trên trang đúng với quyền thật', async () => {
    expect((await s.call(quanly, 'GET', '/people/1')).body).toMatchObject({ canEdit: false, canAccount: false, canGrant: false }); expect((await s.call(quanly, 'GET', '/people/3')).body).toMatchObject({ canEdit: true, canGrant: false });
    expect((await s.call(quanly, 'GET', '/people/5')).body).toMatchObject({ canEdit: true, canAccount: true, canGrant: true });
  });
});

describe('khuôn mặt', () => {
  it('lưu dạng mã hoá, gắn với đúng người; người khác xem phải có quyền và để lại nhật ký', async () => {
    const { FaceVault, packVector, similarity, unpackVector } = await import('../src/people/vault.ts'), { loadConfig } = await import('../src/config.ts');
    const v = new FaceVault(loadConfig({}).faceKey), anh = Buffer.from('anh-that-cua-nguoi-5'), vec = Array.from({ length: 512 }, (_, i) => Math.sin(i * 1.7) / 7);
    await s.db.insert(t.faces).values({ personId: 5, photo: v.seal(anh, 5, 'photo'), photoType: 'image/jpeg', vector: v.seal(packVector(vec), 5, 'vector') });
    const [f] = await s.db.select().from(t.faces); expect(f!.photo.includes(anh)).toBe(false); expect(similarity(vec, unpackVector(v.open(f!.vector, 5, 'vector')))).toBeGreaterThan(0.999999);
    expect(() => v.open(f!.photo, 4, 'photo')).toThrow(); expect(() => v.open(f!.photo, 5, 'vector')).toThrow(); expect(() => new FaceVault('khoa-khac-'.repeat(5)).open(f!.photo, 5, 'photo')).toThrow();
    const minh = (await s.login('moi')).cookie, n = await s.count('activities');
    expect((await s.call(minh, 'GET', '/people/5/face')).raw.equals(anh)).toBe(true); expect(await s.count('activities')).toBe(n);
    expect((await s.call(truongkhoa, 'GET', '/people/5/face')).code).toBe(403); expect((await s.call(quanly, 'GET', '/people/5/face')).code).toBe(200); expect(await s.count('activities')).toBe(n + 1);
    expect((await s.call(minh, 'DELETE', '/people/5/face')).code).toBe(403); expect((await s.call(quanly, 'DELETE', '/people/5/face')).code).toBe(200); expect((await s.call(quanly, 'GET', '/people/5/face')).code).toBe(404);
  });
  it('mật khẩu của tài khoản tối cao vẫn nguyên sau mọi thao tác trên', async () => expect((await s.login('quantri', PASSWORD)).r.statusCode).toBe(200));
});
