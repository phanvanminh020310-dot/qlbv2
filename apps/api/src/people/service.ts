/** Phần dùng chung khi thao tác trên một người: khoá dòng, kiểm tra phạm vi, giữ lại ít nhất một Quản trị tối cao. */
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Me } from '@qlbs/contracts';
import { SUPER_ADMIN, outranks, type Permission } from '@qlbs/rules';
import type { AuthService } from '../auth/service.ts';
import type { Db } from '../db/client.ts';
import * as t from '../db/schema/index.ts';
import type { Tx } from '../lib/db.ts';
import { AppError } from '../lib/errors.ts';
import { canIn } from '../lib/reach.ts';
import { dmy } from '../lib/text.ts';

const { people, accounts, grants, roles } = t;
export const uniq = (v: number[]) => [...new Set(v)].sort((a, b) => a - b);

/** Khoá dòng để hai người không sửa chồng lên nhau. Người có quyền quản trị cao hơn mình thì không đụng được. */
export async function lockPerson(tx: Tx, auth: AuthService, me: Me, id: number, permission: Permission, opt: { deleted?: boolean } = {}) {
  const [p] = await tx.select().from(people).where(eq(people.id, id)).for('update').limit(1);
  if (!p || !canIn(me, permission, p.unitId)) throw new AppError(404, 'Không tìm thấy người này trong phạm vi của bạn');
  if (p.deletedAt && !opt.deleted) throw new AppError(400, 'Hồ sơ này đã xoá. Hãy phục hồi trước.');
  const holder = await auth.holder(id, tx);
  if (id !== me.id && outranks(holder, me)) throw new AppError(403, holder.isSuperAdmin ? 'Chỉ Quản trị tối cao mới được thao tác trên Quản trị tối cao' : 'Người này có quyền quản trị cao hơn bạn');
  return { p, holder };
}
/** Khoá dòng vai trò để hai lần gỡ cùng lúc không lọt. Giao có hạn thì không tính, vì sẽ tự hết. */
export async function keepOneSuper(tx: Tx, exceptId: number) {
  const [r] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.code, SUPER_ADMIN)).for('update');
  const [other] = await tx.select({ id: grants.id }).from(grants).innerJoin(accounts, and(eq(accounts.personId, grants.personId), eq(accounts.active, true))).innerJoin(people, and(eq(people.id, grants.personId), eq(people.active, true), isNull(people.deletedAt)))
    .where(and(eq(grants.roleId, r?.id ?? 0), isNull(grants.expiresAt), ne(grants.personId, exceptId))).limit(1);
  if (!other) throw new AppError(400, 'Đây là Quản trị tối cao cuối cùng còn dùng được nên không thể khoá, xoá hay gỡ vai trò');
}
/** Chuyển đơn vị chỉ ghi thêm mốc, không sửa mốc cũ: chấm công các tháng trước phải giữ nguyên đơn vị. */
export async function moveUnit(tx: Tx, id: number, by: number, from: number | null, to: number, day: string) {
  const h = t.personUnits, rows = await tx.select().from(h).where(eq(h.personId, id)).orderBy(asc(h.fromDay)), last = rows.at(-1);
  const stop = (m: string) => new AppError(400, m, { unitFrom: m });
  if (!last && from) await tx.insert(h).values({ personId: id, unitId: from, fromDay: '1900-01-01', createdBy: by });
  if (last && day < last.fromDay) throw stop(`Ngày chuyển phải sau lần chuyển gần nhất (${dmy(last.fromDay)})`);
  if (last && day === last.fromDay) { if (last.unitId !== to) throw stop('Ngày này đã có một lần chuyển đơn vị khác. Hãy chọn ngày sau đó.'); return; }
  await tx.insert(h).values({ personId: id, unitId: to, fromDay: day, createdBy: by });
}
export async function unitNames(db: Pick<Db, 'select'>, ids: number[]): Promise<Map<number, string>> {
  return new Map(ids.length ? (await db.select({ id: t.units.id, n: sql<string>`coalesce(nullif(${t.units.shortName}, ''), ${t.units.name})` }).from(t.units).where(inArray(t.units.id, uniq(ids)))).map((u) => [u.id, u.n]) : []);
}
