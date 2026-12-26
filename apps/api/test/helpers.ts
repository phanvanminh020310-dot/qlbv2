import bcrypt from 'bcryptjs';
import { buildApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { openDb } from '../src/db/client.ts';
import * as t from '../src/db/schema.ts';

export const PASSWORD = 'MatKhau#2026';
export async function setup(env: NodeJS.ProcessEnv = {}, cfg: Partial<Config> = {}) {
  const { db, close } = await openDb('pglite:');
  const h = await bcrypt.hash(PASSWORD, 4);
  await db.insert(t.departments).values([{ id: 1, code: 'NOI', name: 'Khoa Nội' }, { id: 2, code: 'DUOC', name: 'Khoa Dược' }]);
  await db.insert(t.users).values([
    { id: 1, username: 'quantri', fullName: 'Trần Quốc Bảo', passwordHash: h, departmentId: 1 },
    { id: 2, username: 'truongkhoa', fullName: 'Đỗ Lan Anh', passwordHash: h, departmentId: 1 },
    { id: 3, username: 'duocsi', fullName: 'Bùi Hữu Nam', passwordHash: h, departmentId: 2 },
    { id: 4, username: 'nghiviec', fullName: 'Lý Ngọc Diệp', passwordHash: h, departmentId: 2, active: false },
    { id: 5, username: 'moi', fullName: 'Hồ Văn Sơn', passwordHash: h, departmentId: 2, mustChangePassword: true },
  ]);
  await db.insert(t.roles).values([{ id: 1, code: 'SUPER_ADMIN', name: 'Quản trị', dataScope: 'ALL' }, { id: 2, code: 'TK', name: 'Trưởng khoa', dataScope: 'DEPT' }]);
  await db.insert(t.permissions).values([{ id: 1, code: 'user.view', name: 'Xem', module: 'user', action: 'view' }, { id: 2, code: 'role.view', name: 'Xem', module: 'role', action: 'view' }]);
  await db.insert(t.rolePermissions).values([{ roleId: 2, permissionId: 1 }]);
  await db.insert(t.userRoles).values([{ userId: 1, roleId: 1 }, { userId: 2, roleId: 2 }, { userId: 5, roleId: 2 }]);
  const app = await buildApp(db, { ...loadConfig(env), webDist: 'khong-co', ...cfg });
  const login = async (username: string, password = PASSWORD) => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password } });
    return { r, cookie: { qlbs_phien: r.cookies[0]?.value ?? '' } };
  };
  return { db, app, login, close: async () => { await app.close(); await close(); } };
}
