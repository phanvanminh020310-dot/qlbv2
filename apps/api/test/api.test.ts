import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema/index.ts';
import { plain } from '../src/lib/text.ts';
import { PASSWORD, setup } from './helpers.ts';

let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { s = await setup(); });
afterAll(() => s.close());
const get = (url: string, cookies?: Record<string, string>) => s.app.inject({ url, cookies });

describe('đăng nhập', () => {
  it('đúng mật khẩu thì có phiên, cookie không cho mã trên trang đọc, không lộ mã băm', async () => {
    const { r, cookie } = await s.login('quantri');
    expect(r.statusCode).toBe(200); expect(r.cookies[0]).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
    expect(r.body).not.toMatch(/\$2|password_?hash/i);
    expect((await get('/api/auth/me', cookie)).json()).toMatchObject({ isSuperAdmin: true, access: { 'people.edit': 'ALL' } });
    const [row] = await s.db.select().from(t.sessions); expect(row!.tokenHash).not.toBe(cookie.qlbs_phien);
  });
  it('sai mật khẩu và sai tên báo cùng một câu', async () => {
    const a = (await s.login('quantri', 'sai')).r, b = (await s.login('khongco', 'sai')).r;
    expect([a.statusCode, b.statusCode]).toEqual([401, 401]); expect(a.json().message).toBe(b.json().message);
  });
  it('tài khoản đã khoá không vào được', async () => expect((await s.login('nghiviec')).r.statusCode).toBe(403));
  it('sai 8 lần thì tạm khoá, kể cả khi sau đó nhập đúng', async () => {
    for (let i = 0; i < 7; i++) expect((await s.login('duocsi', 'sai')).r.statusCode).toBe(401);
    expect((await s.login('duocsi', 'sai')).r.statusCode).toBe(403);
    expect((await s.login('duocsi')).r.statusCode).toBe(403);
    await s.db.update(t.accounts).set({ lockedUntil: null }).where(eq(t.accounts.personId, 3));
    expect((await s.login('duocsi')).r.statusCode).toBe(200);
  });
  it('đăng xuất thì phiên hết hiệu lực; khoá tài khoản thì phiên đang mở cũng dừng', async () => {
    const { cookie } = await s.login('duocsi');
    await s.app.inject({ method: 'POST', url: '/api/auth/logout', cookies: cookie });
    expect((await get('/api/auth/me', cookie)).statusCode).toBe(401);
    const lan2 = (await s.login('duocsi')).cookie;
    await s.db.update(t.accounts).set({ active: false }).where(eq(t.accounts.personId, 3));
    expect((await get('/api/auth/me', lan2)).statusCode).toBe(401);
    await s.db.update(t.accounts).set({ active: true }).where(eq(t.accounts.personId, 3));
  });
  it('chặn yêu cầu ghi gửi từ trang khác', async () => {
    const r = await s.app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'sec-fetch-site': 'cross-site' }, payload: { username: 'quantri', password: PASSWORD } });
    expect(r.statusCode).toBe(403);
    const r2 = await s.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: 'https://la.example' }, payload: { username: 'quantri', password: PASSWORD } });
    expect(r2.statusCode).toBe(403);
  });
});

describe('phân quyền', () => {
  it('mọi đường dẫn không khai công khai đều đòi đăng nhập', async () => {
    for (const u of ['/api/people', '/api/units', '/api/people/1/face', '/api/auth/me', '/api/auth/sessions']) expect((await get(u)).statusCode, u).toBe(401);
    for (const u of ['/api/health', '/api/branding', '/api/branding/logo']) expect((await get(u)).statusCode, u).toBe(200);
  });
  it('không có quyền thì bị chặn, nói rõ thiếu quyền gì; trưởng khoa chỉ thấy khoa mình', async () => {
    const r = await get('/api/people', (await s.login('duocsi')).cookie); expect(r.statusCode).toBe(403); expect(r.json().message).toMatch(/Xem hồ sơ nhân sự/);
    const { cookie } = await s.login('truongkhoa');
    expect((await get('/api/people', cookie)).json().items.map((u: { id: number }) => u.id).sort()).toEqual([1, 2]);
    expect((await get('/api/people?unitId=2', cookie)).json().total).toBe(0);
  });
  it('thu hồi quyền có hiệu lực ngay ở phiên đang mở', async () => {
    const { cookie } = await s.login('truongkhoa');
    const [old] = await s.db.delete(t.grants).where(eq(t.grants.personId, 2)).returning();
    expect((await get('/api/people', cookie)).statusCode).toBe(403);
    await s.db.insert(t.grants).values(old!);
  });
  it('mặc định chỉ khuyên đổi mật khẩu cũ, không bắt', async () => expect((await get('/api/people', (await s.login('moi')).cookie)).statusCode).toBe(200));
  it('bật bắt buộc thì phải đổi mật khẩu trước khi làm việc; đổi xong thì thiết bị khác bị đăng xuất', async () => {
    const s = await setup(); await s.db.insert(t.settings).values({ key: 'system.forcePasswordChange', value: true }); const get = (url: string, cookies: Record<string, string>) => s.app.inject({ url, cookies });
    const a = (await s.login('moi')).cookie, b = (await s.login('moi')).cookie;
    expect((await get('/api/people', a)).statusCode).toBe(403);
    const doi = (payload: object) => s.app.inject({ method: 'POST', url: '/api/auth/password', cookies: a, payload });
    expect((await doi({ currentPassword: 'sai', newPassword: 'MatKhauMoi#1' })).statusCode).toBe(400);
    expect((await doi({ currentPassword: PASSWORD, newPassword: 'ngan' })).json().fields.newPassword).toMatch(/8 ký tự/);
    expect((await doi({ currentPassword: PASSWORD, newPassword: 'MatKhauMoi#1' })).statusCode).toBe(200);
    expect((await get('/api/people', a)).statusCode).toBe(200); expect((await get('/api/auth/me', b)).statusCode).toBe(401);
    await s.close();
  });
});

describe('danh sách nhân sự', () => {
  it('tìm không dấu, chữ thường; ký tự đặc biệt không phải là ký tự đại diện', async () => {
    const { cookie } = await s.login('quantri');
    const ten = async (q: string) => (await get(`/api/people?q=${encodeURIComponent(q)}`, cookie)).json().items.map((u: { fullName: string }) => u.fullName);
    expect(await ten('do lan')).toEqual(['Đỗ Lan Anh']); expect(await ten('LÝ NGỌC')).toEqual(['Lý Ngọc Diệp']);
    expect(await ten('ly ngoc'.normalize('NFD'))).toEqual(['Lý Ngọc Diệp']); expect(await ten('%')).toEqual([]);
    expect(plain('Đặng Khánh Vỹ ƯỚC Ngữ Thuỷ')).toBe('dang khanh vy uoc ngu thuy');
  });
  it('tham số trang sai thì báo lỗi rõ, không sập', async () =>
    expect((await get('/api/people?pageSize=5000', (await s.login('quantri')).cookie)).statusCode).toBe(400));
});
