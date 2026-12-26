/** Báo cáo số liệu theo ngày của khoa và quân số hằng ngày. */
import { sql } from 'drizzle-orm';
import { boolean, check, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { Absent, FormBody } from '@qlbs/rules';
import { at, now, units, word } from './common.ts';
import { people } from './people.ts';

/** Một mẫu dùng cho nhiều khoa. Dòng, cột ngừng dùng chỉ đánh dấu để số cũ còn đọc được. */
export const reportForms = pgTable('report_forms', { id: serial('id').primaryKey(), name: text('name').notNull(), title: text('title').notNull(), note: word('note'), unitIds: integer('unit_ids').array().default(sql`'{}'::int[]`).notNull(), body: jsonb('body').$type<FormBody>().notNull(), active: boolean('active').default(true).notNull(), createdBy: integer('created_by'), createdAt: now('created_at'), updatedAt: now('updated_at'), deletedAt: at('deleted_at') });
const formId = () => integer('form_id').notNull().references(() => reportForms.id), unitId = () => integer('unit_id').notNull().references(() => units.id);
/** Có dòng ở đây nghĩa là ngày đó đã nhập, kể cả nhập toàn số 0. */
export const reportDays = pgTable('report_days', { formId: formId(), unitId: unitId(), day: date('day').notNull(), updatedBy: integer('updated_by'), updatedAt: now('updated_at') }, (t) => [primaryKey({ columns: [t.formId, t.unitId, t.day] }), index('report_days_day_idx').on(t.formId, t.day)]);
export const reportValues = pgTable('report_values', { formId: formId(), unitId: unitId(), day: date('day').notNull(), rowKey: text('row_key').notNull(), colKey: text('col_key').notNull(), value: doublePrecision('value').notNull() }, (t) => [primaryKey({ columns: [t.formId, t.unitId, t.day, t.rowKey, t.colKey] }), index('report_values_day_idx').on(t.formId, t.day)]);
/** Khoảng ngày đã chốt của một khoa; mở lại thì ghi người mở và lý do chứ không xoá. */
export const reportClosings = pgTable('report_closings', { id: serial('id').primaryKey(), formId: formId(), unitId: unitId(), fromDay: date('from_day').notNull(), toDay: date('to_day').notNull(), closedBy: integer('closed_by'), closedAt: now('closed_at'), openedBy: integer('opened_by'), openedAt: at('opened_at'), reason: word('reason') }, (t) => [index('report_closings_unit_idx').on(t.formId, t.unitId, t.fromDay).where(sql`${t.openedAt} is null`), check('report_closings_days', sql`${t.fromDay} <= ${t.toDay}`)]);

/** Đơn vị phải báo quân số, theo thứ tự trên bảng tổng hợp. */
export const headcountUnits = pgTable('headcount_units', { unitId: integer('unit_id').primaryKey().references(() => units.id), label: word('label'), position: integer('position').default(0).notNull() });
export const headcounts = pgTable('headcounts', {
  id: serial('id').primaryKey(), day: date('day').notNull(), unitId: unitId(), total: integer('total').notNull(), /** Số người theo loại nhân viên lúc nhập. */ types: jsonb('types').$type<{ id: number; name: string; n: number }[]>().default([]).notNull(), note: word('note'),
  signedBy: integer('signed_by'), signedName: word('signed_name'), signedAt: at('signed_at'), hash: word('hash'), /** Đã sửa sau khi ký nên chữ ký cũ hết hiệu lực. */ changed: boolean('changed').default(false).notNull(), updatedBy: integer('updated_by'), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('headcounts_day_unit_uq').on(t.day, t.unitId), check('headcounts_total', sql`${t.total} >= 0`)]);
export const headcountAways = pgTable('headcount_aways', { headcountId: integer('headcount_id').notNull().references(() => headcounts.id, { onDelete: 'cascade' }), personId: integer('person_id').notNull().references(() => people.id), reason: text('reason').$type<Absent>().notNull(), detail: word('detail') }, (t) => [primaryKey({ columns: [t.headcountId, t.personId] }), index('headcount_aways_person_idx').on(t.personId)]);
export const headcountDays = pgTable('headcount_days', { day: date('day').primaryKey(), confirmedBy: integer('confirmed_by'), confirmedAt: at('confirmed_at'), openUntil: at('open_until'), openUnits: integer('open_units').array().default(sql`'{}'::int[]`).notNull(), openReason: word('open_reason') });
