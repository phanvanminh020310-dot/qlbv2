import { z } from 'zod';
import { Day, id, need, text } from './base.ts';

export const StaffKind = z.enum(['MOVE', 'LEAVE', 'NEW', 'RETURN']);
export type StaffKind = z.infer<typeof StaffKind>;
export const StaffInput = z.object({
  kind: StaffKind, personId: id.nullable().default(null), unitId: id.nullable().default(null),
  /** MOVE: ngày đầu ở khoa mới · LEAVE: ngày làm việc cuối · NEW, RETURN: ngày bắt đầu */
  day: Day, note: text(300).default(''), fullName: text(150).default(''), professionId: id.nullable().default(null),
}).superRefine((v, c) => {
  const miss = (path: string, message: string) => c.addIssue({ code: 'custom', path: [path], message });
  if (v.kind === 'NEW') { if (!need('họ tên', 150).safeParse(v.fullName).success) miss('fullName', 'Nhập họ tên'); } else if (!v.personId) miss('personId', 'Chọn nhân viên');
  if (v.kind !== 'LEAVE' && !v.unitId) miss('unitId', v.kind === 'MOVE' ? 'Chọn khoa chuyển đến' : 'Chọn khoa');
});
export type StaffInput = z.infer<typeof StaffInput>;
export const StaffDecision = z.object({ action: z.enum(['confirm', 'reject', 'cancel', 'undo']), answer: text(300).default('') });
export const StaffItem = z.object({
  id: z.number(), kind: StaffKind, personId: z.number().nullable(), name: z.string(), fromUnit: z.string(), toUnit: z.string(), day: z.string(), note: z.string(), answer: z.string(),
  state: z.enum(['WAIT', 'DONE', 'REJECTED', 'CANCELLED', 'UNDONE']), by: z.string(), at: z.string(), decidedBy: z.string(), waitUnit: z.string(),
  canConfirm: z.boolean(), canCancel: z.boolean(), canUndo: z.boolean(),
});
export type StaffItem = z.infer<typeof StaffItem>;
export const StaffMember = z.object({ id: z.number(), name: z.string(), staffCode: z.string(), profession: z.string(), /** Đã báo trước một biến động chưa tới ngày. */ soon: z.string(), locked: z.string() });
export type StaffMember = z.infer<typeof StaffMember>;
export const StaffBoard = z.object({
  units: z.array(z.object({ id: z.number(), name: z.string() })), unitId: z.number().nullable(), members: z.array(StaffMember), waiting: z.array(StaffItem), recent: z.array(StaffItem), approver: z.boolean(),
  /** Mọi khoa, để chọn khoa chuyển đến. */ allUnits: z.array(z.object({ id: z.number(), name: z.string() })),
  others: z.array(z.object({ id: z.number(), name: z.string(), unit: z.string(), left: z.boolean() })), professions: z.array(z.object({ id: z.number(), name: z.string() })),
});
export type StaffBoard = z.infer<typeof StaffBoard>;
/** Điều sẽ xảy ra khi ghi, để người ghi thấy trước. */
export const StaffCheck = z.object({ blocked: z.string(), notes: z.array(z.string()) });
export type StaffCheck = z.infer<typeof StaffCheck>;
