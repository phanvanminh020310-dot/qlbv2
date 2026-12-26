/** Phần mọi phân hệ dùng chung: cột thường gặp, đơn vị, danh mục, dòng thời gian, tệp, cấu hình. */
import { sql, type SQL } from 'drizzle-orm';
import { type AnyPgColumn, bigserial, boolean, check, customType, date, foreignKey, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

export const at = (name: string) => timestamp(name, { withTimezone: true });
export const now = (name: string) => at(name).defaultNow().notNull();
export const word = (name: string) => text(name).default('').notNull();
export const bytes = customType<{ data: Buffer; driverData: Uint8Array }>({ dataType: () => 'bytea', fromDriver: (v) => Buffer.from(v) });
/** Chữ đã bỏ dấu để tìm kiếm. Do cơ sở dữ liệu tự tính nên không bao giờ lệch với nội dung. */
export const folded = (from: SQL) => text('search').generatedAlwaysAs(from).notNull();
export const lower = (c: AnyPgColumn) => sql`lower(btrim(${c}))`;

export type UnitKind = 'VIEN' | 'KHOI' | 'KHOA' | 'PHONG' | 'BAN' | 'TRUNG_TAM' | 'TO';
export const units = pgTable('units', {
  id: serial('id').primaryKey(), code: text('code').notNull(), name: text('name').notNull(), shortName: word('short_name'), kind: text('kind').$type<UnitKind>().default('KHOA').notNull(),
  parentId: integer('parent_id'), headName: word('head_name'), phone: word('phone'), email: word('email'), note: word('note'),
  sortOrder: integer('sort_order').default(0).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'), deletedAt: at('deleted_at'),
}, (t) => [
  uniqueIndex('units_code_uq').on(lower(t.code)).where(sql`${t.deletedAt} is null`), index('units_parent_idx').on(t.parentId),
  foreignKey({ columns: [t.parentId], foreignColumns: [t.id], name: 'units_parent_fk' }), check('units_not_own_parent', sql`${t.parentId} <> ${t.id}`),
]);

/** Mọi danh mục ngắn (chức danh, chức vụ, loại nhân viên…) nằm chung một bảng, phân biệt bằng `kind`. */
export type CatalogKind = 'PROFESSION' | 'POSITION' | 'EMPLOYEE_TYPE' | 'FUND';
export interface CatalogFlags { doctor?: boolean }
export const catalogItems = pgTable('catalog_items', {
  id: serial('id').primaryKey(), kind: text('kind').$type<CatalogKind>().notNull(), code: text('code').notNull(), name: text('name').notNull(), note: word('note'),
  flags: jsonb('flags').$type<CatalogFlags>().default({}).notNull(), sortOrder: integer('sort_order').default(0).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('catalog_items_code_uq').on(t.kind, lower(t.code)), uniqueIndex('catalog_items_name_uq').on(t.kind, lower(t.name))]);

/** Lịch chung của bệnh viện. Lịch khám và chấm công đọc cùng một nơi. */
export const calendarDays = pgTable('calendar_days', {
  id: serial('id').primaryKey(), day: date('day').notNull(),
  /** HOLIDAY lễ · OFF ngày nghỉ hoán đổi · WORKDAY ngày làm bù · CLINIC_CLOSED phòng khám đóng cửa */
  kind: text('kind').$type<'HOLIDAY' | 'OFF' | 'WORKDAY' | 'CLINIC_CLOSED'>().notNull(),
  name: word('name'), note: word('note'), ruleKey: word('rule_key'), createdBy: integer('created_by'), createdAt: now('created_at'),
}, (t) => [uniqueIndex('calendar_days_uq').on(t.day, t.kind)]);

/** Dòng thời gian của mọi đối tượng: ai làm gì, lúc nào, ô nào đổi. Chỉ ghi thêm. */
export const activities = pgTable('activities', {
  id: bigserial('id', { mode: 'number' }).primaryKey(), at: now('at'), actorId: integer('actor_id'), actorName: word('actor_name'), unitId: integer('unit_id'),
  /** Khu vực của phần mềm (people, duty, asset…) và đối tượng cụ thể trong khu vực đó. */
  area: text('area').notNull(), entity: word('entity'), entityId: word('entity_id'), action: text('action').notNull(), summary: word('summary'),
  before: jsonb('before'), after: jsonb('after'), ip: word('ip'), device: word('device'),
  /** Bảng của phần mềm cũ, chỉ có ở dòng chuyển sang. */
  origin: word('origin'), search: folded(sql`fold_vi(summary || ' ' || actor_name)`),
}, (t) => [index('activities_at_idx').on(t.at.desc().nullsFirst(), t.id.desc().nullsFirst()), index('activities_entity_idx').on(t.entity, t.entityId, t.id), index('activities_actor_idx').on(t.actorId, t.at), index('activities_area_idx').on(t.area, t.at), index('activities_search_idx').using('gin', sql`${t.search} gin_trgm_ops`)]);

export const files = pgTable('files', {
  id: serial('id').primaryKey(), entity: text('entity').notNull(), entityId: integer('entity_id').notNull(), kind: word('kind'), name: text('name').notNull(), type: word('type'), size: integer('size').notNull(),
  path: word('path'), sha256: word('sha256'), uploadedBy: integer('uploaded_by'), createdAt: now('created_at'), deletedAt: at('deleted_at'),
}, (t) => [index('files_entity_idx').on(t.entity, t.entityId)]);

export const settings = pgTable('settings', { key: text('key').primaryKey(), value: jsonb('value').notNull(), updatedBy: integer('updated_by'), updatedAt: now('updated_at') });
