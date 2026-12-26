/** Chấm công. Mỗi ký hiệu một dòng, gắn với đơn vị lúc chấm để chuyển khoa về sau không đổi lịch sử. */
import { sql } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, integer, jsonb, numeric, pgTable, primaryKey, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { TimeSheet } from '@qlbs/contracts';
import type { TimeRole } from '@qlbs/rules';
import { at, lower, now, units, word } from './common.ts';
import type { AwayKind } from './duty.ts';
import { people } from './people.ts';

export const timeCodes = pgTable('time_codes', {
  id: serial('id').primaryKey(), code: text('code').notNull(), name: text('name').notNull(), groupName: word('group_name'), color: word('color'),
  /** Mỗi lần chấm được tính là bao nhiêu, ví dụ 1 hoặc 0,5. */
  value: numeric('value', { precision: 8, scale: 2, mode: 'number' }).default(1).notNull(), role: text('role').$type<TimeRole>().default('NONE').notNull(), cutsWorkday: boolean('cuts_workday').default(false).notNull(),
  /** Chấm ký hiệu này nghĩa là vắng vì lý do gì; lịch khám và quân số đọc theo. */
  away: text('away').$type<AwayKind>(), note: word('note'), sortOrder: integer('sort_order').default(0).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('time_codes_code_uq').on(lower(t.code)), check('time_codes_upper', sql`${t.code} = upper(${t.code})`)]);

export const timeMarks = pgTable('time_marks', {
  personId: integer('person_id').notNull().references(() => people.id), day: date('day').notNull(), codeId: integer('code_id').notNull().references(() => timeCodes.id), unitId: integer('unit_id').notNull().references(() => units.id), by: integer('by'), at: now('at'),
}, (t) => [primaryKey({ columns: [t.personId, t.day, t.codeId] }), index('time_marks_unit_idx').on(t.unitId, t.day), index('time_marks_code_idx').on(t.codeId)]);

export const timeNotes = pgTable('time_notes', {
  personId: integer('person_id').notNull().references(() => people.id), day: date('day').notNull(), unitId: integer('unit_id').notNull().references(() => units.id), note: text('note').notNull(), by: integer('by'), at: now('at'),
}, (t) => [primaryKey({ columns: [t.personId, t.day] }), index('time_notes_unit_idx').on(t.unitId, t.day)]);

export type TimeColumnKind = 'GROUP' | 'FORMULA' | 'NUMBER' | 'TEXT';
/** Phần tổng hợp bên phải bảng: cây tiêu đề nhiều tầng do người dùng tự khai. Cột công thức luôn tính lại, không lưu kết quả. */
export const timeColumns = pgTable('time_columns', {
  id: serial('id').primaryKey(), kind: text('kind').$type<TimeColumnKind>().notNull(), parentId: integer('parent_id'), key: word('key'), name: text('name').notNull(), formula: word('formula'), color: word('color'),
  sortOrder: integer('sort_order').default(0).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('time_columns_key_uq').on(lower(t.key)).where(sql`${t.key} <> ''`), foreignKey({ columns: [t.parentId], foreignColumns: [t.id], name: 'time_columns_parent_fk' }), check('time_columns_key', sql`(${t.kind} = 'GROUP') = (${t.key} = '')`)]);

/** Số tự nhập của từng người trong tháng, ví dụ công xếp loại, nhận xét của khoa. */
export const timeValues = pgTable('time_values', {
  unitId: integer('unit_id').notNull().references(() => units.id), month: text('month').notNull(), personId: integer('person_id').notNull().references(() => people.id), columnId: integer('column_id').notNull().references(() => timeColumns.id), value: text('value').notNull(), by: integer('by'), at: now('at'),
}, (t) => [primaryKey({ columns: [t.unitId, t.month, t.personId, t.columnId] }), index('time_values_column_idx').on(t.columnId), index('time_values_person_idx').on(t.personId), check('time_values_month', sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`)]);

/** Điều kiện nhắc khi số tự nhập không khớp, ví dụ [CONG_A] + [CONG_B] == [NGAY_CONG]. */
export const timeChecks = pgTable('time_checks', {
  id: serial('id').primaryKey(), name: text('name').notNull(), expression: text('expression').notNull(), message: word('message'), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
});

export type Frozen = Pick<TimeSheet, 'days' | 'codes' | 'columns' | 'rows'>;
/** Bảng tháng của một đơn vị: đang chấm, đã nộp, đã khoá. Không có dòng nghĩa là đang chấm. */
export const timeMonths = pgTable('time_months', {
  unitId: integer('unit_id').notNull().references(() => units.id), month: text('month').notNull(), state: text('state').$type<'OPEN' | 'SENT' | 'LOCKED'>().notNull(), note: word('note'), by: integer('by'), at: at('at').defaultNow().notNull(),
  /** Bản chụp cả bảng lúc khoá: sửa ký hiệu, công thức hay ngày lễ về sau không làm đổi số đã chốt. */
  frozen: jsonb('frozen').$type<Frozen>(),
}, (t) => [primaryKey({ columns: [t.unitId, t.month] }), check('time_months_frozen', sql`(${t.state} = 'LOCKED') = (${t.frozen} is not null)`)]);
