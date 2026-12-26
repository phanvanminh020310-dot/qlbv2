import { eq, inArray, type SQL } from 'drizzle-orm';
import type { Me } from '@qlbs/contracts';
import { users } from '../db/schema.ts';

export const can = (me: Me, code: string) => me.isSuperAdmin || me.permissions.includes(code);
/** Điều kiện lọc người dùng theo phạm vi của người đang xem. */
export const userScope = (me: Me): SQL | undefined => me.dataScope === 'ALL' ? undefined
  : me.dataScope === 'DEPT' && me.departmentIds.length ? inArray(users.departmentId, me.departmentIds) : eq(users.id, me.id);
