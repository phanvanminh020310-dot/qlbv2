/**
 * Cấp lại quyền quản trị từ dòng lệnh, dùng khi cài mới hoặc khi không còn ai đăng nhập được.
 * Chạy: docker compose exec app node apps/api/scripts/quan-tri.ts <tên đăng nhập>
 */
import { eq, sql } from 'drizzle-orm';
import { AccountInput } from '@qlbs/contracts';
import { SUPER_ADMIN } from '@qlbs/rules';
import { hashPassword, temporaryPassword, usernameIs } from '../src/auth/service.ts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db/client.ts';
import * as t from '../src/db/schema/index.ts';
import { seedRoles } from '../src/org/roles.ts';

const name = AccountInput.shape.username.safeParse(process.argv[2] ?? '');
if (!name.success) { console.error('Cần tên đăng nhập hợp lệ, ví dụ: quan-tri.ts quantri'); process.exit(1); }
const { db, close } = await openDb(loadConfig().databaseUrl), password = temporaryPassword(), passwordHash = await hashPassword(password);
const isNew = await db.transaction(async (tx) => {
  await seedRoles(tx);
  const [role] = await tx.select({ id: t.roles.id }).from(t.roles).where(eq(t.roles.code, SUPER_ADMIN)), set = { passwordHash, passwordChange: 'REQUIRED' as const, active: true, failedCount: 0, lockedUntil: null };
  const [old] = await tx.update(t.accounts).set(set).where(usernameIs(name.data)).returning({ id: t.accounts.personId });
  let id = old?.id;
  if (id) await tx.update(t.people).set({ active: true, deletedAt: null }).where(eq(t.people.id, id));
  else {
    id = (await tx.insert(t.people).values({ fullName: 'Quản trị hệ thống' }).returning({ id: t.people.id }))[0]!.id;
    await tx.insert(t.accounts).values({ personId: id, username: name.data, ...set });
  }
  await tx.insert(t.grants).values({ personId: id, roleId: role!.id, scope: 'ALL', reason: 'Cấp từ dòng lệnh máy chủ' }).onConflictDoUpdate({ target: [t.grants.personId, t.grants.roleId], targetWhere: sql`role_id is not null`, set: { scope: 'ALL', unitIds: [], expiresAt: null } });
  await tx.delete(t.sessions).where(eq(t.sessions.personId, id));
  await tx.insert(t.activities).values({ actorName: 'Dòng lệnh máy chủ', area: 'account', action: 'RESET_PASSWORD', entity: 'person', entityId: String(id), summary: `Cấp quyền Quản trị tối cao và mật khẩu tạm cho ${name.data} từ dòng lệnh máy chủ` });
  return !old;
});
await close();
console.log(`${isNew ? 'Đã tạo' : 'Đã cấp lại'} tài khoản ${name.data}. Mật khẩu tạm (chỉ hiện lần này): ${password}`);
