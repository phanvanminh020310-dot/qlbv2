/**
 * Cấp lại quyền quản trị từ dòng lệnh, dùng khi cài mới hoặc khi không còn ai đăng nhập được.
 * Chạy: docker compose exec app node apps/api/scripts/quan-tri.ts <tên đăng nhập>
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { UserInput } from '@qlbs/contracts';
import { hashPassword, temporaryPassword } from '../src/auth/service.ts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db/client.ts';
import * as t from '../src/db/schema.ts';

const name = UserInput.shape.username.safeParse(process.argv[2] ?? '');
if (!name.success) { console.error('Cần tên đăng nhập hợp lệ, ví dụ: quan-tri.ts quantri'); process.exit(1); }
const { db, close } = await openDb(loadConfig().databaseUrl), password = temporaryPassword(), passwordHash = await hashPassword(password);
const isNew = await db.transaction(async (tx) => {
  const [role] = await tx.insert(t.roles).values({ code: 'SUPER_ADMIN', name: 'Quản trị tối cao', dataScope: 'ALL', isSystem: true, priority: 1 }).onConflictDoNothing().returning();
  const roleId = role?.id ?? (await tx.select({ id: t.roles.id }).from(t.roles).where(eq(t.roles.code, 'SUPER_ADMIN')))[0]!.id;
  const set = { passwordHash, tempPassword: true, active: true, failedLoginCount: 0, lockedUntil: null };
  let [u] = await tx.update(t.users).set(set).where(and(eq(sql`lower(${t.users.username})`, name.data.toLowerCase()), isNull(t.users.deletedAt))).returning({ id: t.users.id });
  const added = !u; if (!u) [u] = await tx.insert(t.users).values({ ...set, manv: name.data, username: name.data, fullName: 'Quản trị hệ thống' }).returning({ id: t.users.id });
  await tx.insert(t.userRoles).values({ userId: u!.id, roleId }).onConflictDoNothing();
  await tx.delete(t.sessions).where(eq(t.sessions.userId, u!.id));
  await tx.insert(t.auditLogs).values({ action: 'RESET_PASSWORD', module: 'ADMIN', entity: 'user', entityId: String(u!.id), username: 'may-chu', fullName: 'Dòng lệnh máy chủ', description: `Cấp quyền Quản trị tối cao và mật khẩu tạm cho ${name.data} từ dòng lệnh máy chủ` });
  return added;
});
await close();
console.log(`${isNew ? 'Đã tạo' : 'Đã cấp lại'} tài khoản ${name.data}. Mật khẩu tạm (chỉ hiện lần này): ${password}`);
