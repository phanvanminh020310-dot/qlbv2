/** Tài sản: sổ, nhóm, hồ sơ, chứng từ, kiểm kê, hao mòn. Số tiền tính bằng đồng, giữ hai số lẻ vì đơn giá chia từ hoá đơn có thể lẻ. */
import { sql } from 'drizzle-orm';
import { bigserial, boolean, check, date, foreignKey, index, integer, jsonb, numeric, pgTable, primaryKey, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { AssetField } from '@qlbs/contracts';
import type { AssetStatus, CommitteeMember, Condition, CountResult, WearPolicy, WearRule } from '@qlbs/rules';
import { at, catalogItems, folded, lower, now, units, word } from './common.ts';
import { people } from './people.ts';

const vnd = (name: string) => numeric(name, { precision: 18, scale: 2, mode: 'number' }).default(0).notNull();
export type VoucherKind = 'RECEIVE' | 'ISSUE' | 'TRANSFER' | 'RETURN' | 'BREAK' | 'REPAIR' | 'REPAIRED' | 'MAINTAIN' | 'CALIBRATE' | 'UPGRADE' | 'REVALUE' | 'SEAL' | 'UNSEAL' | 'RETIRE_ASK' | 'RETIRE' | 'LOSE';

/** Sổ quản lý. Mỗi sổ có ô thông tin riêng và loại chứng từ riêng, dùng chung mọi việc còn lại. */
export const assetBooks = pgTable('asset_books', {
  id: serial('id').primaryKey(), code: text('code').notNull(), name: text('name').notNull(), shortName: word('short_name'), prefix: text('prefix').notNull(), unitId: integer('unit_id').references(() => units.id),
  fields: jsonb('fields').$type<AssetField[]>().default([]).notNull(), /** Rỗng là dùng mọi loại chứng từ. */ vouchers: text('vouchers').array().$type<VoucherKind[]>().default(sql`'{}'::text[]`).notNull(),
  note: word('note'), sortOrder: integer('sort_order').default(0).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('asset_books_code_uq').on(lower(t.code))]);

export const assetGroups = pgTable('asset_groups', {
  id: serial('id').primaryKey(), bookId: integer('book_id').notNull().references(() => assetBooks.id), parentId: integer('parent_id'), code: text('code').notNull(), name: text('name').notNull(), prefix: word('prefix'),
  /** FIXED tài sản cố định hữu hình · INTANGIBLE vô hình · TOOL công cụ dụng cụ, không tính hao mòn */
  nature: text('nature').$type<'FIXED' | 'INTANGIBLE' | 'TOOL'>().default('FIXED').notNull(), lifeMonths: integer('life_months').default(60).notNull(), rate: numeric('rate', { precision: 6, scale: 3, mode: 'number' }).default(0).notNull(),
  careMonths: integer('care_months').default(0).notNull(), calibrateMonths: integer('calibrate_months').default(0).notNull(),
  note: word('note'), sortOrder: integer('sort_order').default(0).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('asset_groups_code_uq').on(lower(t.code)), index('asset_groups_parent_idx').on(t.parentId), foreignKey({ columns: [t.parentId], foreignColumns: [t.id], name: 'asset_groups_parent_fk' })]);

export const assetModels = pgTable('asset_models', {
  id: serial('id').primaryKey(), bookId: integer('book_id').notNull().references(() => assetBooks.id), groupId: integer('group_id').references(() => assetGroups.id), code: text('code').notNull(), name: text('name').notNull(),
  /** Tên mục trên bảng tổng hợp kiểm kê. */ section: word('section'), unitName: text('unit_name').default('Cái').notNull(), price: vnd('price'),
  note: word('note'), sortOrder: integer('sort_order').default(0).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('asset_models_code_uq').on(t.bookId, lower(t.code)), index('asset_models_group_idx').on(t.groupId)]);

/** Nơi đặt: phòng, kho, toà nhà. */
export const places = pgTable('places', {
  id: serial('id').primaryKey(), unitId: integer('unit_id').references(() => units.id), parentId: integer('parent_id'), code: text('code').notNull(), name: text('name').notNull(), kind: text('kind').$type<'ROOM' | 'STORE' | 'BUILDING' | 'OTHER'>().default('ROOM').notNull(),
  note: word('note'), sortOrder: integer('sort_order').default(0).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'), search: folded(sql`fold_vi(code || ' ' || name)`),
}, (t) => [uniqueIndex('places_code_uq').on(lower(t.code)), index('places_unit_idx').on(t.unitId), index('places_parent_idx').on(t.parentId), foreignKey({ columns: [t.parentId], foreignColumns: [t.id], name: 'places_parent_fk' })]);

export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(), name: text('name').notNull(), taxCode: word('tax_code'), contact: word('contact'), phone: word('phone'), email: word('email'), address: word('address'), note: word('note'),
  active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('suppliers_name_uq').on(lower(t.name))]);

export const assets = pgTable('assets', {
  id: serial('id').primaryKey(), /** In trên tem, không đổi. */ code: text('code').notNull(), bookId: integer('book_id').notNull().references(() => assetBooks.id), groupId: integer('group_id').notNull().references(() => assetGroups.id), modelId: integer('model_id').references(() => assetModels.id),
  name: text('name').notNull(), /** Tên máy bệnh viện đặt, đổi được. */ hostname: word('hostname'), modelName: word('model_name'), serial: word('serial'), maker: word('maker'), madeIn: word('made_in'), madeYear: integer('made_year'), specs: word('specs'),
  extra: jsonb('extra').$type<Record<string, string>>().default({}).notNull(), unitName: text('unit_name').default('Cái').notNull(), quantity: integer('quantity').default(1).notNull(),
  /** Đang ở đâu. Không có khoa nghĩa là trong kho. */ unitId: integer('unit_id').references(() => units.id), placeId: integer('place_id').references(() => places.id), holderId: integer('holder_id').references(() => people.id),
  status: text('status').$type<AssetStatus>().default('STORED').notNull(), condition: text('condition').$type<Condition>().default('GOOD').notNull(), grade: integer('grade'),
  gotOn: date('got_on'), usedOn: date('used_on'), fundId: integer('fund_id').references(() => catalogItems.id), supplierId: integer('supplier_id').references(() => suppliers.id), papers: word('papers'),
  cost: vnd('cost'), /** Trống thì tính hao mòn từ ngày đưa vào sử dụng. */ wearFrom: date('wear_from'), lifeMonths: integer('life_months').default(60).notNull(), rate: numeric('rate', { precision: 6, scale: 3, mode: 'number' }).default(0).notNull(),
  worn: vnd('worn'), /** Năm cuối đã nằm trong số luỹ kế; 0 là chưa tính năm nào. */ wornYear: integer('worn_year').default(0).notNull(), openWorn: vnd('open_worn'), openYear: integer('open_year').default(0).notNull(),
  countedAt: at('counted_at'), note: word('note'), createdBy: integer('created_by'), createdAt: now('created_at'), updatedAt: now('updated_at'), deletedAt: at('deleted_at'),
  search: folded(sql`fold_vi(code || ' ' || name || ' ' || hostname || ' ' || serial || ' ' || model_name || ' ' || maker || ' ' || (jsonb_path_query_array(extra, '$.*'))::text)`),
}, (t) => [
  uniqueIndex('assets_code_uq').on(lower(t.code)).where(sql`${t.deletedAt} is null`), index('assets_unit_idx').on(t.unitId, t.status), index('assets_book_idx').on(t.bookId, t.groupId), index('assets_group_idx').on(t.groupId), index('assets_place_idx').on(t.placeId), index('assets_model_idx').on(t.modelId), index('assets_holder_idx').on(t.holderId),
  index('assets_serial_idx').on(lower(t.serial)).where(sql`${t.serial} <> ''`), index('assets_host_idx').on(lower(t.hostname)).where(sql`${t.hostname} <> ''`), index('assets_search_idx').using('gin', sql`${t.search} gin_trgm_ops`),
  check('assets_money', sql`${t.cost} >= 0 and ${t.worn} >= 0 and ${t.worn} <= ${t.cost}`), check('assets_grade', sql`${t.grade} between 1 and 5`), check('assets_quantity', sql`${t.quantity} >= 1`),
]);

/** Mọi hạn cần nhắc của một tài sản. Một câu truy vấn là ra hết việc sắp đến hạn. */
export type DueKind = 'CARE' | 'CALIBRATE' | 'WARRANTY' | 'LICENSE';
export const assetDues = pgTable('asset_dues', {
  assetId: integer('asset_id').notNull().references(() => assets.id, { onDelete: 'cascade' }), kind: text('kind').$type<DueKind>().notNull(), /** 0 là không lặp lại. */ everyMonths: integer('every_months').default(0).notNull(), lastOn: date('last_on'), dueOn: date('due_on'),
  /** Hạn đã nhắc, để không nhắc lại mỗi ngày. */ toldFor: date('told_for'), toldLate: boolean('told_late').default(false).notNull(),
}, (t) => [primaryKey({ columns: [t.assetId, t.kind] }), index('asset_dues_due_idx').on(t.dueOn)]);

export const vouchers = pgTable('vouchers', {
  id: serial('id').primaryKey(), code: text('code').notNull(), kind: text('kind').$type<VoucherKind>().notNull(), state: text('state').$type<'DRAFT' | 'SENT' | 'DONE' | 'REJECTED' | 'CANCELLED'>().default('DRAFT').notNull(), day: date('day').notNull(), bookId: integer('book_id').notNull().references(() => assetBooks.id),
  toUnitId: integer('to_unit_id').references(() => units.id), toPlaceId: integer('to_place_id').references(() => places.id), toHolderId: integer('to_holder_id').references(() => people.id), supplierId: integer('supplier_id').references(() => suppliers.id), decisionNo: word('decision_no'), reason: word('reason'), note: word('note'),
  stocktakeId: integer('stocktake_id'), createdBy: integer('created_by'), createdAt: now('created_at'), sentAt: at('sent_at'), decidedBy: integer('decided_by'), decidedAt: at('decided_at'), decision: word('decision'), updatedAt: now('updated_at'), search: folded(sql`fold_vi(code || ' ' || reason || ' ' || decision_no || ' ' || note)`),
}, (t) => [uniqueIndex('vouchers_code_uq').on(lower(t.code)), index('vouchers_state_idx').on(t.state, t.day.desc().nullsFirst()), index('vouchers_day_idx').on(t.day.desc().nullsFirst(), t.id.desc().nullsFirst()), index('vouchers_unit_idx').on(t.toUnitId)]);
export const voucherLines = pgTable('voucher_lines', {
  voucherId: integer('voucher_id').notNull().references(() => vouchers.id, { onDelete: 'cascade' }), assetId: integer('asset_id').notNull().references(() => assets.id), position: integer('position').default(0).notNull(), amount: vnd('amount'), condition: text('condition').$type<Condition>(), note: word('note'),
  /** Giá trị các ô trước và sau khi duyệt, để huỷ chứng từ trả về đúng như cũ. */ before: jsonb('before').$type<Record<string, unknown>>(), after: jsonb('after').$type<Record<string, unknown>>(),
}, (t) => [primaryKey({ columns: [t.voucherId, t.assetId] }), index('voucher_lines_asset_idx').on(t.assetId)]);

export interface CountScope { bookIds: number[]; groupIds: number[]; unitIds: number[]; placeIds: number[]; /** Gồm cả tài sản trong kho. */ store: boolean }
export const stocktakes = pgTable('stocktakes', {
  id: serial('id').primaryKey(), code: text('code').notNull(), name: text('name').notNull(), state: text('state').$type<'DRAFT' | 'COUNTING' | 'REVIEW' | 'DONE' | 'CANCELLED'>().default('DRAFT').notNull(), scope: jsonb('scope').$type<CountScope>().notNull(), plannedOn: date('planned_on'),
  /** Người đi quét không thấy số theo sổ. */ blind: boolean('blind').default(false).notNull(), committee: jsonb('committee').$type<CommitteeMember[]>().default([]).notNull(), memberIds: integer('member_ids').array().default(sql`'{}'::int[]`).notNull(), decisionNo: word('decision_no'), conclusion: word('conclusion'), note: word('note'),
  startedAt: at('started_at'), finishedAt: at('finished_at'), completedAt: at('completed_at'), createdBy: integer('created_by'), approvedBy: integer('approved_by'), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('stocktakes_code_uq').on(lower(t.code)), index('stocktakes_state_idx').on(t.state)]);
export const stocktakeLines = pgTable('stocktake_lines', {
  id: serial('id').primaryKey(), stocktakeId: integer('stocktake_id').notNull().references(() => stocktakes.id, { onDelete: 'cascade' }), assetId: integer('asset_id').references(() => assets.id), /** Mã đã quét, khi tài sản chưa có hồ sơ hoặc hồ sơ đã xoá. */ code: word('code'), expected: boolean('expected').default(true).notNull(),
  bookUnitId: integer('book_unit_id').references(() => units.id), bookPlaceId: integer('book_place_id').references(() => places.id), bookStatus: text('book_status').$type<AssetStatus | ''>().default('').notNull(), bookCondition: text('book_condition').$type<Condition | ''>().default('').notNull(), bookCost: vnd('book_cost'), bookLeft: vnd('book_left'),
  state: text('state').$type<'WAIT' | 'SEEN' | 'ABSENT'>().default('WAIT').notNull(), unitId: integer('unit_id').references(() => units.id), placeId: integer('place_id').references(() => places.id), condition: text('condition').$type<Condition | ''>().default('').notNull(), result: text('result').$type<CountResult>().default('').notNull(),
  /** Máy ghi vắng lúc khoá sổ; mở lại thì trả về chưa kiểm. */ auto: boolean('auto').default(false).notNull(), scans: integer('scans').default(0).notNull(), by: integer('by'), at: at('at'), note: word('note'),
  settle: text('settle').$type<'' | 'MOVE' | 'LOST' | 'BROKEN' | 'ACCEPT'>().default('').notNull(), voucherId: integer('voucher_id').references(() => vouchers.id, { onDelete: 'set null' }),
  /** ADDED bổ sung trong đợt · DELETED hồ sơ đã xoá · OUT ra khỏi phạm vi. Hai loại sau không tính vào số liệu. */ sync: text('sync').$type<'' | 'ADDED' | 'DELETED' | 'OUT'>().default('').notNull(), /** Số liệu sổ lúc chốt, giữ lại từ lần hồ sơ đổi đầu tiên. */ first: jsonb('first').$type<Record<string, unknown>>(),
}, (t) => [uniqueIndex('stocktake_lines_asset_uq').on(t.stocktakeId, t.assetId), uniqueIndex('stocktake_lines_code_uq').on(t.stocktakeId, lower(t.code)).where(sql`${t.assetId} is null`), index('stocktake_lines_unit_idx').on(t.stocktakeId, t.bookUnitId), index('stocktake_lines_asset_idx').on(t.assetId), check('stocktake_lines_what', sql`${t.assetId} is not null or ${t.code} <> ''`)]);
export const stocktakeScans = pgTable('stocktake_scans', {
  id: bigserial('id', { mode: 'number' }).primaryKey(), stocktakeId: integer('stocktake_id').notNull().references(() => stocktakes.id, { onDelete: 'cascade' }), /** Do điện thoại sinh; gửi lại khi mất mạng không bị ghi hai lần. */ clientId: text('client_id').notNull(), code: text('code').notNull(), lineId: integer('line_id').references(() => stocktakeLines.id, { onDelete: 'set null' }),
  outcome: text('outcome').$type<'FOUND' | 'AGAIN' | 'EXTRA' | 'UNKNOWN'>().notNull(), by: integer('by'), at: at('at').notNull(), savedAt: now('saved_at'),
}, (t) => [uniqueIndex('stocktake_scans_client_uq').on(t.stocktakeId, t.clientId), index('stocktake_scans_line_idx').on(t.lineId)]);

export const wearPolicies = pgTable('wear_policies', {
  id: serial('id').primaryKey(), name: text('name').notNull(), basis: word('basis'), fromYear: integer('from_year').notNull(), bookIds: integer('book_ids').array().default(sql`'{}'::int[]`).notNull(), threshold: vnd('threshold'), firstYear: text('first_year').$type<'FULL' | 'MONTHLY'>().default('FULL').notNull(),
  useAssetRate: boolean('use_asset_rate').default(false).notNull(), spread: boolean('spread').default(true).notNull(), rules: jsonb('rules').$type<WearRule[]>().default([]).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
});
export const wearRuns = pgTable('wear_runs', {
  id: serial('id').primaryKey(), year: integer('year').notNull(), bookId: integer('book_id').references(() => assetBooks.id), state: text('state').$type<'DONE' | 'CANCELLED'>().default('DONE').notNull(), count: integer('count').notNull(), total: vnd('total'), catchUp: vnd('catch_up'),
  /** Quy định đã áp dụng, chụp lại lúc chốt. */ policies: jsonb('policies').$type<WearPolicy[]>().default([]).notNull(), note: word('note'), by: integer('by'), at: now('at'), cancelledBy: integer('cancelled_by'), cancelledAt: at('cancelled_at'),
}, (t) => [index('wear_runs_year_idx').on(t.year)]);
export const wearLines = pgTable('wear_lines', {
  runId: integer('run_id').notNull().references(() => wearRuns.id, { onDelete: 'cascade' }), assetId: integer('asset_id').notNull().references(() => assets.id), unitId: integer('unit_id'), groupId: integer('group_id'), cost: vnd('cost'), before: vnd('before'), amount: vnd('amount'), catchUp: vnd('catch_up'), after: vnd('after'), beforeYear: integer('before_year').default(0).notNull(),
  rule: word('rule'), rate: numeric('rate', { precision: 8, scale: 3, mode: 'number' }).default(0).notNull(),
}, (t) => [primaryKey({ columns: [t.runId, t.assetId] }), index('wear_lines_asset_idx').on(t.assetId)]);
