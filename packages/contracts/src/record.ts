import { z } from 'zod';
import { Day, id, need, page, paged, seen, text } from './base.ts';
import { gridQuery } from './grid.ts';

export const RecordState = z.enum(['WAIT', 'RETURNED', 'DONE', 'CANCELLED']);
export const SignStep = z.object({ key: z.string().regex(/^[A-Z0-9_]{1,40}$/), name: need('tên bước', 100), title: need('chức danh dưới ô ký', 100), ask: text(300).default(''), who: z.enum(['REQUESTER', 'SIGNERS']), roles: z.array(z.string().max(60)).max(30).default([]), people: z.array(id).max(50).default([]), canReturn: z.boolean().default(true), needNote: z.boolean().default(false) });
export const FlowInput = z.object({ name: need('tên quy trình', 150), note: text(500).default(''), unitIds: z.array(id).max(200).default([]), isDefault: z.boolean().default(false), active: z.boolean().default(true), steps: z.array(SignStep).min(1, 'Cần ít nhất một bước').max(12), updatedAt: seen });
export type FlowInput = z.infer<typeof FlowInput>;
export const FlowItem = z.object({ id: z.number(), name: z.string(), note: z.string(), unitIds: z.array(z.number()), isDefault: z.boolean(), active: z.boolean(), steps: z.array(SignStep), updatedAt: z.string(), open: z.number(), used: z.number(), /** Bước chưa có ai ký được. */ empty: z.array(z.string()) });
export type FlowItem = z.infer<typeof FlowItem>;

export const RecordQuery = z.object({ q: z.string().trim().max(100).catch('').default(''), show: z.enum(['TURN', 'MINE', 'OPEN', 'DONE', 'ALL']).optional().catch(undefined), unitId: z.coerce.number().int().positive().optional().catch(undefined), step: z.string().max(40).optional().catch(undefined), from: Day.optional().catch(undefined), to: Day.optional().catch(undefined), page, pageSize: z.coerce.number().int().min(10).max(200).catch(50).default(50), ...gridQuery });
export type RecordQuery = z.infer<typeof RecordQuery>;
export const RecordItem = z.object({ id: z.number(), code: z.string(), state: RecordState, step: z.number(), steps: z.number(), stepName: z.string(), since: z.string(), urgent: z.boolean(), returns: z.number(), patient: z.string(), birth: z.string(), visitCode: z.string(), content: z.string(), requester: z.string(), unit: z.string(), createdAt: z.string(), myTurn: z.boolean(), gender: z.string(), cardNo: z.string(), inOn: Day.nullable(), outOn: Day.nullable(), reason: z.string(), doneAt: z.string().nullable() });
export type RecordItem = z.infer<typeof RecordItem>;
export const RecordPage = paged(RecordItem).extend({ show: z.enum(['TURN', 'MINE', 'OPEN', 'DONE', 'ALL']), canSeeAll: z.boolean(), counts: z.object({ TURN: z.number(), MINE: z.number(), OPEN: z.number(), DONE: z.number(), ALL: z.number() }), waiting: z.array(z.object({ key: z.string(), name: z.string(), count: z.number() })) });
export type RecordPage = z.infer<typeof RecordPage>;
export const RecordInput = z.object({
  requesterId: id, requesterTitle: text(150).default(''), unitId: id.nullable(), flowId: id.nullable().default(null), patient: need('tên người bệnh', 150), birth: text(20).default(''), gender: text(20).default(''), visitCode: text(60).default(''), cardNo: text(40).default(''), inOn: Day.nullable().default(null), outOn: Day.nullable().default(null), payer: text(60).default(''),
  reason: need('lý do sai', 2000), content: need('nội dung cần sửa', 4000), amount: text(30).default(''), urgent: z.boolean().default(false), updatedAt: seen,
}).refine((v) => !v.inOn || !v.outOn || v.outOn >= v.inOn, { path: ['outOn'], message: 'Ngày ra trước ngày vào' });
export type RecordInput = z.infer<typeof RecordInput>;
export const SameRecord = z.object({ id: z.number(), code: z.string(), patient: z.string(), requester: z.string(), at: z.string() });
export type SameRecord = z.infer<typeof SameRecord>;
export const NewRecord = RecordInput.safeExtend({ sign: z.boolean().default(false), anyway: z.boolean().default(false) });
export const RecordDetail = RecordItem.omit({ steps: true, unit: true, requester: true }).extend({
  requesterId: z.number(), requester: z.string(), requesterTitle: z.string(), creator: z.string(), unitId: z.number().nullable(), unit: z.string(), flowId: z.number(), flow: z.string(), payer: z.string(), amount: z.string(), returnNote: z.string(), returnedBy: z.string(), closeNote: z.string(), updatedAt: z.string(),
  steps: z.array(z.object({ key: z.string(), name: z.string(), title: z.string(), ask: z.string(), needNote: z.boolean(), state: z.enum(['DONE', 'NOW', 'NEXT']), by: z.string(), at: z.string(), note: z.string(), /** Nội dung có đúng như lúc ký không. */ intact: z.boolean().nullable(), signers: z.array(z.string()) })),
  can: z.object({ sign: z.boolean(), back: z.boolean(), edit: z.boolean(), recall: z.boolean(), cancel: z.boolean() }), templates: z.array(z.object({ id: z.number(), name: z.string() })), canTemplate: z.boolean(),
});
export type RecordDetail = z.infer<typeof RecordDetail>;
export const RecordSign = z.object({ note: text(1000).default('') });
export const RecordSignMany = z.object({ ids: z.array(id).min(1).max(200), note: text(1000).default('') });
export const Reason = z.object({ reason: need('lý do', 1000) });

export const Talk = z.object({ write: z.boolean(), comments: z.array(z.object({ id: z.number(), by: z.string(), byId: z.number().nullable(), body: z.string(), at: z.string(), can: z.boolean() })), files: z.array(z.object({ id: z.number(), name: z.string(), type: z.string(), size: z.number(), by: z.string(), at: z.string(), can: z.boolean() })) });
export type Talk = z.infer<typeof Talk>;
export const CommentInput = z.object({ body: need('nội dung', 4000) });
export const TimelineItem = z.object({ id: z.number(), at: z.string(), by: z.string(), action: z.string(), text: z.string() });
export type TimelineItem = z.infer<typeof TimelineItem>;

export const DocKind = z.enum(['record', 'task']);
export const DocTemplateInput = z.object({ kind: DocKind, name: need('tên mẫu', 150), body: need('nội dung mẫu', 30_000), landscape: z.boolean().default(false), fontSize: z.number().min(9).max(16).default(13), isDefault: z.boolean().default(true), active: z.boolean().default(true), updatedAt: seen });
export type DocTemplateInput = z.infer<typeof DocTemplateInput>;
export const DocTemplate = z.object({ id: z.number(), kind: DocKind, name: z.string(), body: z.string(), landscape: z.boolean(), fontSize: z.number(), isDefault: z.boolean(), active: z.boolean(), updatedAt: z.string(), by: z.string() });
export type DocTemplate = z.infer<typeof DocTemplate>;
/** Bốn kiểu chữ của phông dùng cho mọi bản in. */
export const FONT_FACES = { regular: 'Thường', bold: 'Đậm', italic: 'Nghiêng', boldItalic: 'Đậm nghiêng' } as const;
export type FontFace = keyof typeof FONT_FACES;
export const PrintFont = z.object({ face: z.enum(['regular', 'bold', 'italic', 'boldItalic']), /** Đang dùng tệp gốc bệnh viện đã tải lên. */ original: z.boolean(), updatedAt: z.string().nullable(), by: z.string() });
export type PrintFont = z.infer<typeof PrintFont>;
