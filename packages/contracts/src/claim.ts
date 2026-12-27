import { z } from 'zod';
import { id, need, page, paged, seen, text } from './base.ts';
import { gridQuery } from './grid.ts';

export const ClaimState = z.enum(['OPEN', 'CONFIRMED', 'FIXED', 'CLOSED']);
export const ClaimMove = z.enum(['CONFIRM', 'FIX', 'CLOSE', 'BACK']);
export const ClaimQuery = z.object({
  q: z.string().trim().max(100).catch('').default(''), batch: z.coerce.number().int().positive().optional().catch(undefined), state: z.union([ClaimState, z.enum(['TODO', 'ALL'])]).catch('TODO').default('TODO'),
  /** Trống là mọi người; NONE chưa giao; ME của tôi; số là mã người. */ who: z.union([z.enum(['NONE', 'ME']), z.coerce.number().int().positive()]).optional().catch(undefined),
  error: z.string().max(300).optional().catch(undefined), page, pageSize: z.coerce.number().int().min(10).max(200).catch(50).default(50), ...gridQuery,
});
export type ClaimQuery = z.infer<typeof ClaimQuery>;
export const ClaimItem = z.object({ id: z.number(), code: z.string(), batchId: z.number(), batch: z.string(), state: ClaimState, assigneeId: z.number().nullable(), assignee: z.string(), doctor: z.string(), unit: z.string(), issues: z.number(), errors: z.array(z.string()), drugs: z.string(), note: z.string(), updatedAt: z.string() });
export type ClaimItem = z.infer<typeof ClaimItem>;
export const ClaimPage = paged(ClaimItem).extend({ states: z.record(ClaimState, z.number()), free: z.number(), errors: z.array(z.object({ error: z.string(), count: z.number() })) });
export type ClaimPage = z.infer<typeof ClaimPage>;
export const ClaimIssue = z.object({ id: z.number(), error: z.string(), detail: z.string(), drugCode: z.string(), substance: z.string(), drugName: z.string(), dxHave: z.array(z.string()), dxRule: z.array(z.string()), sheet: z.string(), verdict: z.enum(['', 'KEEP']), reason: z.string() });
export type ClaimIssue = z.infer<typeof ClaimIssue>;
export const ClaimDetail = ClaimItem.omit({ issues: true, errors: true, drugs: true }).extend({
  issues: z.array(ClaimIssue), names: z.record(z.string(), z.string()), others: z.array(z.object({ id: z.number(), batch: z.string(), state: ClaimState })),
  steps: z.array(z.object({ label: z.string(), by: z.string(), at: z.string() })), can: z.object({ moves: z.array(ClaimMove), assign: z.boolean(), edit: z.boolean() }),
});
export type ClaimDetail = z.infer<typeof ClaimDetail>;

/** Chọn từng lượt, hoặc mọi lượt khớp bộ lọc đang xem. */
export const ClaimPick = z.object({ ids: z.array(id).max(2000).default([]), all: ClaimQuery.omit({ page: true, pageSize: true }).optional() }).refine((v) => v.ids.length || v.all, 'Chọn ít nhất một lượt khám');
export type ClaimPick = z.input<typeof ClaimPick>;
export const ClaimAssign = ClaimPick.safeExtend({ personId: id.nullable() });
export const ClaimMoveInput = ClaimPick.safeExtend({ move: ClaimMove, note: text(500).default('') });
export const ClaimNote = z.object({ note: text(1000), updatedAt: seen });
export const IssueInput = z.object({ keep: z.boolean(), reason: text(500).default('') }).refine((v) => !v.keep || v.reason, { path: ['reason'], message: 'Ghi lý do không phải lỗi' });

export const BatchItem = z.object({ id: z.number(), name: z.string(), note: z.string(), fileName: z.string(), sheets: z.array(z.string()), by: z.string(), importedAt: z.string(), claims: z.number(), issues: z.number(), free: z.number(), /** Lượt chưa xử lý nhưng đã giao cho bác sĩ. */ given: z.number(), states: z.record(ClaimState, z.number()), updatedAt: z.string(), /** Còn lượt chưa xử lý, hoặc đợt trống. */ canRemove: z.boolean() });
export type BatchItem = z.infer<typeof BatchItem>;
export const BatchInput = z.object({ name: need('tên đợt', 200), note: text(1000).default(''), updatedAt: seen });

const Col = z.string().max(200).optional();
export const ClaimMap = z.object({ code: Col, error: Col, detail: Col, drugCode: Col, substance: Col, drugName: Col, dxHave: Col, dxRule: Col, doctor: Col, unit: Col });
export const ImportSheets = z.array(z.object({ name: z.string().max(200), map: ClaimMap })).max(30);
export const ClaimImport = z.object({
  message: z.string(), batchId: z.number().nullable(), fileName: z.string(),
  sheets: z.array(z.object({ name: z.string(), headers: z.array(z.string()), rows: z.number(), on: z.boolean(), map: ClaimMap, add: z.number(), same: z.number(), bad: z.number(), sample: z.array(z.record(z.string(), z.string())) })),
  claims: z.number(), issues: z.number(), auto: z.number(),
});
export type ClaimImport = z.infer<typeof ClaimImport>;

export const IcdQuery = z.object({ q: z.string().trim().max(100).catch('').default(''), chapter: z.string().max(20).optional().catch(undefined), off: z.union([z.boolean(), z.stringbool()]).optional().catch(undefined), page, pageSize: z.coerce.number().int().min(10).max(200).catch(50).default(50), ...gridQuery });
export type IcdQuery = z.infer<typeof IcdQuery>;
export const IcdItem = z.object({ id: z.number(), code: z.string(), name: z.string(), chapter: z.string(), chapterName: z.string(), parent: z.string(), marker: z.string(), leaf: z.boolean(), active: z.boolean(), updatedAt: z.string() });
export type IcdItem = z.infer<typeof IcdItem>;
export const IcdPage = paged(IcdItem).extend({ chapters: z.array(z.object({ code: z.string(), name: z.string() })) });
export type IcdPage = z.infer<typeof IcdPage>;
export const IcdInput = z.object({ code: need('mã bệnh', 12).regex(/^[A-Za-z]\d{2}(\.?[A-Za-z0-9]{1,4})?[*†]?$/, 'Mã dạng A00, I10 hoặc E11.9'), name: need('tên bệnh', 500), active: z.boolean().default(true), updatedAt: seen });
export const IcdImport = z.object({ message: z.string(), add: z.number(), change: z.number(), same: z.number(), errors: z.array(z.object({ row: z.number(), text: z.string() })) });
export const IcdNames = z.record(z.string(), z.string());
export type IcdImport = z.infer<typeof IcdImport>;
