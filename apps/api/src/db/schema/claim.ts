/** Lỗi giám định BHYT. Một lượt khám có nhiều dòng lỗi; giao việc và theo dõi theo lượt, không theo dòng. */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { ClaimMap, ClaimState } from '@qlbs/rules';
import { at, folded, now, word } from './common.ts';
import { people } from './people.ts';

/** Mỗi đợt là một lần nhận tệp cảnh báo từ HIS. */
export const claimBatches = pgTable('claim_batches', {
  id: serial('id').primaryKey(), name: text('name').notNull(), note: word('note'), fileName: word('file_name'), sheets: text('sheets').array().default(sql`'{}'::text[]`).notNull(),
  importedAt: now('imported_at'), createdBy: integer('created_by').references(() => people.id), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [index('claim_batches_at_idx').on(t.importedAt)]);

export const claims = pgTable('claims', {
  id: serial('id').primaryKey(), batchId: integer('batch_id').notNull().references(() => claimBatches.id, { onDelete: 'cascade' }), code: text('code').notNull(), state: text('state').$type<ClaimState>().default('OPEN').notNull(),
  /** Tên trong tệp HIS, giữ nguyên chữ để giao việc theo đó. */ doctor: word('doctor'), unit: word('unit'),
  assigneeId: integer('assignee_id').references(() => people.id), assignedBy: integer('assigned_by'), assignedAt: at('assigned_at'),
  confirmedBy: integer('confirmed_by'), confirmedAt: at('confirmed_at'), fixedBy: integer('fixed_by'), fixedAt: at('fixed_at'), closedBy: integer('closed_by'), closedAt: at('closed_at'),
  note: word('note'), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('claims_batch_code_uq').on(t.batchId, t.code), index('claims_code_idx').on(t.code), index('claims_assignee_idx').on(t.assigneeId, t.state), index('claims_state_idx').on(t.state, t.batchId)]);

export const claimIssues = pgTable('claim_issues', {
  id: serial('id').primaryKey(), claimId: integer('claim_id').notNull().references(() => claims.id, { onDelete: 'cascade' }), error: word('error'), detail: word('detail'),
  drugCode: word('drug_code'), substance: word('substance'), drugName: word('drug_name'), dxHave: word('dx_have'), dxRule: word('dx_rule'), sheet: word('sheet'),
  /** KEEP: bác sĩ cho rằng không phải lỗi, kèm lý do. */ verdict: text('verdict').$type<'' | 'KEEP'>().default('').notNull(), reason: word('reason'),
  search: folded(sql`fold_vi(error || ' ' || detail || ' ' || drug_code || ' ' || substance || ' ' || drug_name || ' ' || dx_have)`),
}, (t) => [index('claim_issues_claim_idx').on(t.claimId), index('claim_issues_error_idx').on(t.error), index('claim_issues_search_idx').using('gin', sql`${t.search} gin_trgm_ops`)]);

/** Cách ghép cột lần gần nhất của từng trang tính, để lần sau khỏi chọn lại. */
export const claimSheets = pgTable('claim_sheets', { name: text('name').primaryKey(), map: jsonb('map').$type<ClaimMap>().notNull(), updatedBy: integer('updated_by'), updatedAt: now('updated_at') });

export const icdCodes = pgTable('icd_codes', {
  id: serial('id').primaryKey(), code: text('code').notNull(), /** Mã bỏ dấu chấm, dấu sao: E119. */ key: text('key').notNull(), name: text('name').notNull(), chapter: word('chapter'), chapterName: word('chapter_name'), block: word('block'), parent: word('parent'),
  level: integer('level').default(1).notNull(), leaf: boolean('leaf').default(true).notNull(), marker: word('marker'), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
  search: folded(sql`fold_vi(code || ' ' || key || ' ' || name)`),
}, (t) => [uniqueIndex('icd_codes_key_uq').on(t.key), index('icd_codes_chapter_idx').on(t.chapter, t.key), index('icd_codes_search_idx').using('gin', sql`${t.search} gin_trgm_ops`)]);
