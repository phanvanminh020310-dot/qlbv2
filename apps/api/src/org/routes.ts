import type { FastifyInstance } from 'fastify';
import { and, asc, count, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { UserQuery, type DepartmentItem, type Me, type UserPage } from '@qlbs/contracts';
import { need, sessionOf } from '../auth/plugin.ts';
import type { Db } from '../db/client.ts';
import { departments, employeeTypes, roles, userRoles, users } from '../db/schema.ts';
import { parse } from '../lib/errors.ts';

const FROM = 'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ';
const TO = 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd';
export const plain = (s: string) => s.normalize('NFC').toLowerCase().replace(/./gu, (c) => TO[FROM.indexOf(c)] ?? c);
/** Tìm không phân biệt dấu và chữ hoa. */
const has = (col: AnyPgColumn, q: string) => sql`position(${plain(q)} in translate(lower(normalize(${col}, NFC)), ${FROM}, ${TO})) > 0`;

const userScope = (me: Me) => me.dataScope === 'ALL' ? undefined
  : me.dataScope === 'DEPT' && me.departmentIds.length ? inArray(users.departmentId, me.departmentIds) : eq(users.id, me.id);

export function registerOrg(app: FastifyInstance, db: Db) {
  app.get('/api/users', { preHandler: need('user.view') }, async (req): Promise<UserPage> => {
    const q = parse(UserQuery, req.query), { me } = sessionOf(req);
    const where = and(isNull(users.deletedAt), userScope(me),
      q.status === 'all' ? undefined : eq(users.active, q.status === 'active'),
      q.departmentId ? eq(users.departmentId, q.departmentId) : undefined,
      q.q ? or(has(users.fullName, q.q), has(users.username, q.q), has(users.manv, q.q), has(users.title, q.q)) : undefined);
    const [total] = await db.select({ n: count() }).from(users).where(where);
    const rows = await db.select({
      id: users.id, manv: users.manv, username: users.username, fullName: users.fullName, title: users.title, phone: users.phone, active: users.active,
      lastLoginAt: users.lastLoginAt, departmentName: departments.name, employeeType: employeeTypes.name,
    }).from(users).leftJoin(departments, eq(departments.id, users.departmentId)).leftJoin(employeeTypes, eq(employeeTypes.id, users.employeeTypeId))
      .where(where).orderBy(asc(departments.sortOrder), asc(departments.name), asc(users.fullName), asc(users.id)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
    const own = rows.length ? await db.select({ userId: userRoles.userId, name: roles.name }).from(userRoles).innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(inArray(userRoles.userId, rows.map((r) => r.id))).orderBy(roles.priority) : [];
    return {
      total: total?.n ?? 0, page: q.page, pageSize: q.pageSize,
      items: rows.map((r) => ({ ...r, departmentName: r.departmentName ?? '', employeeType: r.employeeType ?? '', lastLoginAt: r.lastLoginAt?.toISOString() ?? null, roles: own.filter((o) => o.userId === r.id).map((o) => o.name) })),
    };
  });

  app.get('/api/departments', { preHandler: need('department.view', 'user.view') }, async (req): Promise<DepartmentItem[]> => {
    const { me } = sessionOf(req);
    const mine = me.dataScope === 'ALL' ? undefined : inArray(departments.id, me.departmentIds.length ? me.departmentIds : [-1]);
    return db.select({
      id: departments.id, code: departments.code, name: departments.name, kind: departments.kind, headName: departments.headName, phone: departments.phone, active: departments.active,
      userCount: count(users.id),
    }).from(departments).leftJoin(users, and(eq(users.departmentId, departments.id), eq(users.active, true), isNull(users.deletedAt)))
      .where(and(isNull(departments.deletedAt), mine)).groupBy(departments.id).orderBy(asc(departments.sortOrder), asc(departments.name));
  });
}
