import bcrypt from 'bcryptjs';
import { sql } from 'drizzle-orm';
import { buildApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { openDb } from '../src/db/client.ts';
import * as t from '../src/db/schema/index.ts';
import { seedRoles } from '../src/org/roles.ts';

export const PASSWORD = 'MatKhau#2026';
export const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);
export type Jar = Record<string, string>;
/** Hai khoa, năm người: 1 tối cao, 2 trưởng khoa Nội, 3 nhân viên khoa Dược, 4 tài khoản khoá, 5 trưởng khoa Dược nên đổi mật khẩu. */
export async function setup(env: NodeJS.ProcessEnv = {}, cfg: Partial<Config> = {}) {
  const { db, close } = await openDb('pglite:'), passwordHash = PASSWORD_HASH;
  await db.insert(t.units).values([{ id: 1, code: 'NOI', name: 'Khoa Nội' }, { id: 2, code: 'DUOC', name: 'Khoa Dược' }]);
  await db.insert(t.catalogItems).values([
    { id: 1, kind: 'PROFESSION', code: 'BS', name: 'Bác sĩ', flags: { doctor: true } }, { id: 2, kind: 'PROFESSION', code: 'DD', name: 'Điều dưỡng' }, { id: 3, kind: 'PROFESSION', code: 'CU', name: 'Y tá', active: false },
    { id: 4, kind: 'POSITION', code: 'TK', name: 'Trưởng khoa', sortOrder: 1 }, { id: 5, kind: 'POSITION', code: 'BT', name: 'Bí thư', sortOrder: 2 }, { id: 6, kind: 'EMPLOYEE_TYPE', code: 'QN', name: 'Quân nhân' }]);
  await db.insert(t.people).values([{ id: 1, fullName: 'Trần Quốc Bảo', unitId: 1 }, { id: 2, fullName: 'Đỗ Lan Anh', unitId: 1 }, { id: 3, fullName: 'Bùi Hữu Nam', unitId: 2 }, { id: 4, fullName: 'Lý Ngọc Diệp', unitId: 2 }, { id: 5, fullName: 'Hồ Văn Sơn', unitId: 2 }]);
  await db.insert(t.accounts).values([{ personId: 1, username: 'quantri', passwordHash }, { personId: 2, username: 'truongkhoa', passwordHash }, { personId: 3, username: 'duocsi', passwordHash }, { personId: 4, username: 'nghiviec', passwordHash, active: false }, { personId: 5, username: 'moi', passwordHash, passwordChange: 'ADVISED' }]);
  await seedRoles(db);
  for (const b of ['units', 'catalog_items', 'people']) await db.execute(`select setval(pg_get_serial_sequence('${b}','id'), (select max(id) from ${b}))`);
  const roles = Object.fromEntries((await db.select().from(t.roles)).map((r) => [r.code, r.id]));
  const give = (personId: number, role: string, scope: 'HOME' | 'ALL' = 'ALL') => db.insert(t.grants).values({ personId, roleId: roles[role]!, scope });
  await give(1, 'SUPER_ADMIN'); await give(2, 'TRUONG_KHOA', 'HOME'); await give(5, 'TRUONG_KHOA', 'HOME');
  const app = await buildApp(db, { ...loadConfig(env), webDist: 'khong-co', ...cfg });
  const login = async (username: string, password = PASSWORD) => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password } });
    return { r, cookie: { qlbs_phien: r.cookies[0]?.value ?? '' } };
  };
  const call = async (cookies: Jar, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => { const r = await app.inject({ method, url: `/api${url}`, cookies, ...(payload ? { payload } : {}) }); return { code: r.statusCode, body: r.headers['content-type']?.toString().includes('json') ? r.json() : null, text: r.body, raw: r.rawPayload }; };
  return { db, app, login, call, roles, give, count: async (b: string) => Number((await db.execute(sql.raw(`select count(*) n from ${b}`)) as unknown as { rows: { n: string }[] }).rows[0]!.n), close: async () => { await app.close(); await close(); } };
}
