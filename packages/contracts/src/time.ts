import { z } from 'zod';
import { Day, id, need, seen, text } from './base.ts';

export const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng chưa đúng');
const Color = z.string().regex(/^(#[0-9a-fA-F]{6})?$/, 'Màu chưa đúng'), Key = z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{0,31}$/, 'Mã gồm chữ không dấu, số và gạch dưới, bắt đầu bằng chữ');
export const TimeRole = z.enum(['NONE', 'DUTY', 'EXTRA', 'REST']);
const AwayKind = z.enum(['LEAVE', 'SICK', 'STUDY', 'TRIP', 'OTHER']);

export const TimeCodeInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_.-]{1,16}$/, 'Ký hiệu gồm chữ không dấu và số, tối đa 16 ký tự'), name: need('tên ký hiệu', 120), groupName: text(60).default(''), color: Color, value: z.number('Nhập số').min(0, 'Không được âm').max(100, 'Tối đa 100').multipleOf(0.01, 'Tối đa hai chữ số thập phân'),
  role: TimeRole, cutsWorkday: z.boolean(), away: AwayKind.nullable().default(null), note: text(500).default(''), sortOrder: z.number().int().min(0).max(100_000), active: z.boolean(), updatedAt: seen, /** Đã biết là số của các tháng chưa khoá sẽ tính lại. */ anyway: z.boolean().optional(),
});
export type TimeCodeInput = z.infer<typeof TimeCodeInput>;
export const TimeCodeItem = TimeCodeInput.omit({ anyway: true }).extend({ id: z.number(), used: z.number().optional(), updatedAt: z.string() });
export type TimeCodeItem = z.infer<typeof TimeCodeItem>;

export const ColumnKind = z.enum(['GROUP', 'FORMULA', 'NUMBER', 'TEXT']);
export const TimeColumnInput = z.object({
  kind: ColumnKind, parentId: id.nullable(), key: z.union([Key, z.literal('')]).default(''), name: need('tên cột', 120), formula: text(500).default(''), color: Color.default(''), active: z.boolean(), updatedAt: seen,
}).superRefine((v, c) => { if (v.kind !== 'GROUP' && !v.key) c.addIssue({ code: 'custom', path: ['key'], message: 'Nhập mã cột' }); if (v.kind === 'FORMULA' && !v.formula) c.addIssue({ code: 'custom', path: ['formula'], message: 'Nhập công thức' }); });
export type TimeColumnInput = z.infer<typeof TimeColumnInput>;
export const TimeColumnItem = z.object({ id: z.number(), kind: ColumnKind, parentId: z.number().nullable(), key: z.string(), name: z.string(), formula: z.string(), color: z.string(), sortOrder: z.number(), active: z.boolean(), updatedAt: z.string() });
export type TimeColumnItem = z.infer<typeof TimeColumnItem>;
/** Kéo sắp lại cây cột: gửi cả vị trí mới của những mục đã đổi. */
export const TimeColumnOrder = z.object({ items: z.array(z.object({ id, parentId: id.nullable(), sortOrder: z.number().int().min(0).max(1_000_000) })).min(1).max(500) });
export const TimeCheckInput = z.object({ name: need('tên quy tắc', 120), expression: need('điều kiện', 500), message: text(300).default(''), active: z.boolean(), updatedAt: seen });
export type TimeCheckInput = z.infer<typeof TimeCheckInput>;
export const TimeCheckItem = TimeCheckInput.extend({ id: z.number(), updatedAt: z.string() });
export type TimeCheckItem = z.infer<typeof TimeCheckItem>;
export const TimeSetup = z.object({ codes: z.array(TimeCodeItem), columns: z.array(TimeColumnItem), checks: z.array(TimeCheckItem) });
export type TimeSetup = z.infer<typeof TimeSetup>;

export const CalendarKind = z.enum(['HOLIDAY', 'WORKDAY']);
export const CalendarInput = z.object({ day: Day, kind: CalendarKind, name: need('tên ngày', 160), note: text(500).default('') });
export type CalendarInput = z.infer<typeof CalendarInput>;
export const CalendarItem = z.object({ id: z.number(), day: z.string(), kind: CalendarKind, name: z.string(), note: z.string(), auto: z.boolean() });
export type CalendarItem = z.infer<typeof CalendarItem>;
/** Lưu lịch lễ cả năm: thay các ngày sinh tự động của năm đó, giữ nguyên ngày bệnh viện tự khai. */
export const CalendarYearInput = z.object({ year: z.number().int().min(2000).max(2100), days: z.array(z.object({ day: Day, name: need('tên ngày', 160), ruleKey: text(60).min(1) })).max(60) });
export type CalendarYearInput = z.infer<typeof CalendarYearInput>;

export const MonthState = z.enum(['OPEN', 'SENT', 'LOCKED']);
export type MonthState = z.infer<typeof MonthState>;
export const TimeRow = z.object({
  id: z.number(), name: z.string(), staffCode: z.string(), title: z.string(), employeeType: z.string(), /** Những ngày thuộc đơn vị; null là cả tháng. */ member: z.array(z.string()).nullable(),
  marks: z.record(z.string(), z.array(z.string())), notes: z.record(z.string(), z.string()), values: z.record(z.string(), z.union([z.number(), z.string()])), warnings: z.array(z.string()), problems: z.record(z.string(), z.string()),
  /** Phần chữ máy tự điền theo ký hiệu đã chấm, theo mã cột. Bảng khoá từ trước không có. */ auto: z.record(z.string(), z.string()).optional(),
  /** Ngày còn nhập được nghỉ bù, kèm ca trực sẽ bị trừ. */ rest: z.record(z.string(), z.string()),
});
export type TimeRow = z.infer<typeof TimeRow>;
export const TimeSheet = z.object({
  month: z.string(), unit: z.object({ id: z.number(), name: z.string() }), today: z.string(), days: z.array(z.object({ day: z.string(), type: z.enum(['WORK', 'WEEKEND', 'HOLIDAY']), name: z.string(), locked: z.boolean() })),
  codes: z.array(TimeCodeItem), columns: z.array(TimeColumnItem), rows: z.array(TimeRow), state: MonthState, stateBy: z.string(), stateAt: z.string().nullable(), stateNote: z.string(), showType: z.boolean(), countTitle: z.string(),
  canEdit: z.boolean(), canClose: z.boolean(), valuesLocked: z.boolean(),
});
export type TimeSheet = z.infer<typeof TimeSheet>;
export const TimeRows = z.object({ message: z.string(), rows: z.array(TimeRow) });
export type TimeRows = z.infer<typeof TimeRows>;

const Codes = z.array(z.string().trim().toUpperCase().max(16)).max(10, 'Tối đa 10 ký hiệu một ngày').refine((l) => new Set(l).size === l.length, 'Ký hiệu bị trùng');
export const MarksInput = z.object({ unitId: id, cells: z.array(z.object({ personId: id, day: Day, codes: Codes.optional(), /** Ký hiệu đang thấy trên màn hình; khác với máy chủ thì có người vừa sửa. */ was: Codes.optional(), note: text(300).optional() })).min(1).max(5000) });
export type MarksInput = z.infer<typeof MarksInput>;
export const ValuesInput = z.object({ unitId: id, month: Month, cells: z.array(z.object({ personId: id, columnId: id, value: text(200) })).min(1).max(5000) });
export type ValuesInput = z.infer<typeof ValuesInput>;
export const MonthAction = z.object({ month: Month, unitIds: z.array(id).min(1, 'Chọn đơn vị').max(500), action: z.enum(['send', 'withdraw', 'return', 'lock', 'unlock']), reason: text(500).default('') });
export type MonthAction = z.infer<typeof MonthAction>;
export const TimeUnit = z.object({ id: z.number(), name: z.string(), people: z.number(), /** Số người đã có ký hiệu trong tháng. */ marked: z.number(), marks: z.number(), lastAt: z.string().nullable(), lastBy: z.string(), state: MonthState, canEdit: z.boolean() });
export type TimeUnit = z.infer<typeof TimeUnit>;
export const MyMonth = z.object({ month: z.string(), days: TimeSheet.shape.days, codes: z.array(TimeCodeItem), columns: z.array(TimeColumnItem), parts: z.array(z.object({ unit: z.string(), state: MonthState, row: TimeRow })) });
export type MyMonth = z.infer<typeof MyMonth>;
export const TimeLogItem = z.object({ id: z.number(), at: z.string(), who: z.string(), summary: z.string() });
export type TimeLogItem = z.infer<typeof TimeLogItem>;
export const ExportQuery = z.object({
  month: Month, unitIds: z.string().regex(/^\d{1,9}(,\d{1,9}){0,199}$/, 'Chọn đơn vị').transform((v) => [...new Set(v.split(',').map(Number))]), as: z.enum(['pdf', 'docx', 'xlsx']).default('pdf'),
  from: z.coerce.number().int().min(1).max(31).default(1), to: z.coerce.number().int().min(1).max(31).default(31), notes: z.enum(['0', '1']).default('0'), paper: z.enum(['A4', 'A3']).default('A4'),
}).refine((v) => v.from <= v.to, 'Ngày đầu phải trước ngày cuối');
