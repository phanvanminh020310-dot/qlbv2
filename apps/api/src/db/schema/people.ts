/** Người, tài khoản và quyền. Hồ sơ nhân sự tách khỏi tài khoản đăng nhập. */
import { sql } from 'drizzle-orm';
import { bigserial, boolean, check, date, index, integer, jsonb, pgTable, primaryKey, serial, smallint, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { GrantScope } from '@qlbs/rules';
import { at, bytes, catalogItems, folded, lower, now, units, word } from './common.ts';

export const people = pgTable('people', {
  id: serial('id').primaryKey(), staffCode: word('staff_code'), fullName: text('full_name').notNull(),
  professionId: integer('profession_id').references(() => catalogItems.id), employeeTypeId: integer('employee_type_id').references(() => catalogItems.id),
  /** Đơn vị hiện tại; lịch sử nằm ở `person_units`. */
  unitId: integer('unit_id').references(() => units.id), phone: word('phone'), email: word('email'), note: word('note'),
  /** Còn làm việc tại viện. Khác với tài khoản đang mở hay khoá. */
  active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'), deletedAt: at('deleted_at'),
  search: folded(sql`fold_vi(full_name || ' ' || staff_code || ' ' || phone)`),
}, (t) => [index('people_unit_idx').on(t.unitId), index('people_staff_code_idx').on(t.staffCode), index('people_search_idx').using('gin', sql`${t.search} gin_trgm_ops`)]);

/** Đơn vị theo thời gian: chấm công tháng cũ phải ra đúng khoa lúc đó. */
export const personUnits = pgTable('person_units', {
  personId: integer('person_id').notNull().references(() => people.id), fromDay: date('from_day').notNull(), unitId: integer('unit_id').notNull().references(() => units.id), createdBy: integer('created_by'), createdAt: now('created_at'),
}, (t) => [primaryKey({ columns: [t.personId, t.fromDay] }), index('person_units_unit_idx').on(t.unitId, t.fromDay)]);

export const personPositions = pgTable('person_positions', {
  personId: integer('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }), positionId: integer('position_id').notNull().references(() => catalogItems.id),
}, (t) => [primaryKey({ columns: [t.personId, t.positionId] }), index('person_positions_position_idx').on(t.positionId)]);

export const accounts = pgTable('accounts', {
  personId: integer('person_id').primaryKey().references(() => people.id, { onDelete: 'cascade' }), username: text('username').notNull(), passwordHash: text('password_hash').notNull(),
  /** NONE không bắt đổi · ADVISED nên đổi (đánh dấu từ phần mềm cũ) · REQUIRED phải đổi trước khi làm việc */
  passwordChange: text('password_change').$type<'NONE' | 'ADVISED' | 'REQUIRED'>().default('NONE').notNull(),
  active: boolean('active').default(true).notNull(), failedCount: integer('failed_count').default(0).notNull(), lockedUntil: at('locked_until'), lastSignInAt: at('last_sign_in_at'),
  telegramChatId: text('telegram_chat_id'), taskDigest: boolean('task_digest').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('accounts_username_uq').on(lower(t.username))]);

/** Chỉ lưu giá trị băm của mã phiên nên lộ bảng này cũng không đăng nhập được. */
export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(), tokenHash: text('token_hash').notNull(), personId: integer('person_id').notNull().references(() => accounts.personId, { onDelete: 'cascade' }),
  ip: word('ip'), device: word('device'), createdAt: now('created_at'), seenAt: now('seen_at'), expiresAt: at('expires_at').notNull(),
}, (t) => [uniqueIndex('sessions_token_uq').on(t.tokenHash), index('sessions_person_idx').on(t.personId), index('sessions_expires_idx').on(t.expiresAt)]);

export const signIns = pgTable('sign_ins', {
  id: bigserial('id', { mode: 'number' }).primaryKey(), at: now('at'), personId: integer('person_id'), username: text('username').notNull(), ok: boolean('ok').notNull(), reason: word('reason'), ip: word('ip'), device: word('device'),
}, (t) => [index('sign_ins_at_idx').on(t.at.desc().nullsFirst(), t.id.desc().nullsFirst()), index('sign_ins_ip_idx').on(t.ip, t.at), index('sign_ins_person_idx').on(t.personId, t.at)]);

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(), code: text('code').notNull(), name: text('name').notNull(), description: word('description'),
  /** Phạm vi gợi ý lúc giao; phạm vi thật nằm ở từng lần giao. */
  scope: text('scope').$type<GrantScope>().default('HOME').notNull(), permissions: text('permissions').array().default(sql`'{}'`).notNull(),
  builtin: boolean('builtin').default(false).notNull(), active: boolean('active').default(true).notNull(), sortOrder: integer('sort_order').default(100).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('roles_code_uq').on(lower(t.code))]);

/** Một lần giao: một vai trò hoặc một quyền lẻ, kèm phạm vi, hạn dùng và lý do. */
export const grants = pgTable('grants', {
  id: serial('id').primaryKey(), personId: integer('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
  roleId: integer('role_id').references(() => roles.id), permission: text('permission'),
  scope: text('scope').$type<GrantScope>().notNull(), unitIds: integer('unit_ids').array().default(sql`'{}'`).notNull(),
  expiresAt: at('expires_at'), reason: word('reason'), grantedBy: integer('granted_by'), createdAt: now('created_at'),
}, (t) => [
  uniqueIndex('grants_role_uq').on(t.personId, t.roleId).where(sql`${t.roleId} is not null`), uniqueIndex('grants_permission_uq').on(t.personId, t.permission).where(sql`${t.permission} is not null`), index('grants_role_idx').on(t.roleId),
  check('grants_role_or_permission', sql`(${t.roleId} is null) <> (${t.permission} is null)`), check('grants_units', sql`(${t.scope} = 'UNITS') = (cardinality(${t.unitIds}) > 0)`),
]);

/** Ảnh và đặc trưng khuôn mặt, mã hoá bằng khoá riêng không nằm trong cơ sở dữ liệu. */
export const faces = pgTable('faces', {
  personId: integer('person_id').primaryKey().references(() => people.id, { onDelete: 'cascade' }), photo: bytes('photo').notNull(), photoType: text('photo_type').notNull(), vector: bytes('vector').notNull(),
  samples: smallint('samples').default(1).notNull(), enrolledAt: now('enrolled_at'), updatedAt: now('updated_at'),
});

/** Cách bày một bảng: cột nào hiện, thứ tự, độ rộng. Không gắn với người nào là cách bày chung cho cả bệnh viện. */
export const gridLayouts = pgTable('grid_layouts', {
  id: serial('id').primaryKey(), name: text('name').notNull(), personId: integer('person_id').references(() => people.id, { onDelete: 'cascade' }), layout: jsonb('layout').$type<{ cols: string[]; widths: Record<string, number> }>().notNull(), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('grid_layouts_uq').on(t.name, sql`coalesce(${t.personId}, 0)`), index('grid_layouts_person_idx').on(t.personId)]);
