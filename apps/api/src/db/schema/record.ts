/** Phiếu sửa hồ sơ bệnh án, cùng trao đổi, tệp đính kèm và mẫu văn bản dùng chung cho mọi phân hệ. */
import { sql } from 'drizzle-orm';
import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { FontFace } from '@qlbs/contracts';
import type { DocKind, RecordState, SignStep } from '@qlbs/rules';
import { at, bytes, files, folded, now, units, word } from './common.ts';
import { people } from './people.ts';

export const recordFlows = pgTable('record_flows', {
  id: serial('id').primaryKey(), name: text('name').notNull(), note: word('note'), steps: jsonb('steps').$type<SignStep[]>().notNull(),
  /** Khoa dùng riêng quy trình này; trống là chỉ dùng khi được chọn hoặc là mặc định. */ unitIds: integer('unit_ids').array().default(sql`'{}'::int[]`).notNull(),
  /** Đổi các bước thì ra bản mới, phiếu đang ký vẫn theo bản cũ. `family` là mã số của bản đầu tiên. */
  family: integer('family').default(0).notNull(), current: boolean('current').default(true).notNull(),
  isDefault: boolean('is_default').default(false).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('record_flows_default_uq').on(t.isDefault).where(sql`${t.isDefault}`)]);

export const recordRequests = pgTable('record_requests', {
  id: serial('id').primaryKey(), code: text('code').notNull(), state: text('state').$type<RecordState>().default('WAIT').notNull(), flowId: integer('flow_id').notNull().references(() => recordFlows.id),
  /** Bước đang chờ ký, tính từ 0; bằng số bước khi đã xong. `since` là lúc phiếu tới bước này. */ step: integer('step').default(0).notNull(), stepKey: word('step_key'), since: now('since'), urgent: boolean('urgent').default(false).notNull(),
  createdBy: integer('created_by').references(() => people.id), requesterId: integer('requester_id').notNull().references(() => people.id), requesterName: text('requester_name').notNull(), requesterTitle: word('requester_title'), unitId: integer('unit_id').references(() => units.id), unitName: word('unit_name'),
  patient: text('patient').notNull(), birth: word('birth'), gender: word('gender'), visitCode: word('visit_code'), cardNo: word('card_no'), inOn: date('in_on'), outOn: date('out_on'), payer: word('payer'), reason: text('reason').notNull(), content: text('content').notNull(), amount: word('amount'),
  returns: integer('returns').default(0).notNull(), returnNote: word('return_note'), returnedBy: integer('returned_by'), returnedAt: at('returned_at'), closeNote: word('close_note'), doneAt: at('done_at'), createdAt: now('created_at'), updatedAt: now('updated_at'),
  search: folded(sql`fold_vi(code || ' ' || patient || ' ' || visit_code || ' ' || card_no || ' ' || requester_name || ' ' || unit_name || ' ' || content || ' ' || reason)`),
}, (t) => [uniqueIndex('record_requests_code_uq').on(t.code), index('record_requests_state_idx').on(t.state, t.stepKey), index('record_requests_unit_idx').on(t.unitId, t.createdAt), index('record_requests_requester_idx').on(t.requesterId), index('record_requests_creator_idx').on(t.createdBy), index('record_requests_at_idx').on(t.createdAt), index('record_requests_visit_idx').on(sql`upper(${t.visitCode})`), index('record_requests_search_idx').using('gin', sql`${t.search} gin_trgm_ops`)]);

export const recordSigns = pgTable('record_signs', {
  id: serial('id').primaryKey(), requestId: integer('request_id').notNull().references(() => recordRequests.id, { onDelete: 'cascade' }), stepKey: text('step_key').notNull(), stepName: word('step_name'), title: word('title'),
  personId: integer('person_id').notNull().references(() => people.id), name: text('name').notNull(), note: word('note'), /** Dấu vân tay nội dung lúc ký. */ hash: word('hash'), ip: word('ip'), device: word('device'), at: now('at'),
}, (t) => [uniqueIndex('record_signs_uq').on(t.requestId, t.stepKey), index('record_signs_person_idx').on(t.personId)]);

/** Trao đổi trên một đối tượng bất kỳ (phiếu, việc…). */
export const comments = pgTable('comments', { id: serial('id').primaryKey(), entity: text('entity').notNull(), entityId: integer('entity_id').notNull(), personId: integer('person_id').references(() => people.id), body: text('body').notNull(), createdAt: now('created_at'), deletedAt: at('deleted_at') }, (t) => [index('comments_entity_idx').on(t.entity, t.entityId, t.id)]);
/** Tệp phông gốc cho bản in; kiểu nào chưa có thì dùng phông đi kèm phần mềm. */
export const printFonts = pgTable('print_fonts', { face: text('face').$type<FontFace>().primaryKey(), name: text('name').notNull(), sha256: text('sha256').notNull(), data: bytes('data').notNull(), updatedBy: integer('updated_by').references(() => people.id), updatedAt: now('updated_at') });
/** Nội dung tệp nằm trong cơ sở dữ liệu nên bản sao lưu luôn đủ cả tệp. */
export const fileData = pgTable('file_data', { fileId: integer('file_id').primaryKey().references(() => files.id, { onDelete: 'cascade' }), data: bytes('data').notNull() });

export const docTemplates = pgTable('doc_templates', {
  id: serial('id').primaryKey(), kind: text('kind').$type<DocKind>().notNull(), name: text('name').notNull(), body: text('body').notNull(), landscape: boolean('landscape').default(false).notNull(), fontSize: doublePrecision('font_size').default(13).notNull(),
  isDefault: boolean('is_default').default(false).notNull(), active: boolean('active').default(true).notNull(), updatedBy: integer('updated_by'), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('doc_templates_default_uq').on(t.kind).where(sql`${t.isDefault}`), index('doc_templates_kind_idx').on(t.kind)]);
