import { z } from 'zod';
import { ABSENTS, formProblems, needDetail, presentOf, type Absent, type FormBody } from '@qlbs/rules';
import { Day, id, need, seen, text } from './base.ts';

const Key = z.string().regex(/^[A-Z][A-Z0-9_]{0,31}$/, 'Mã gồm chữ in, số và gạch dưới'), num = z.coerce.number().int().positive(), opt = num.optional().catch(undefined);
export const RowHow = z.enum(['SUM', 'LAST', 'FIRST', 'AVG', 'MAX', 'MIN']);
export const FormBodyInput = z.object({
  rows: z.array(z.object({ key: Key, label: need('tên dòng', 200), part: text(200).default(''), group: text(120).default(''), how: RowHow.default('SUM'), formula: text(300).default(''), top: z.boolean().default(false), off: z.boolean().default(false) })).min(1, 'Cần ít nhất một dòng').max(150, 'Tối đa 150 dòng'),
  cols: z.array(z.object({ key: Key, label: need('tên cột', 80), group: text(80).default(''), formula: text(300).default(''), main: z.boolean().default(false), off: z.boolean().default(false) })).min(1, 'Cần ít nhất một cột').max(30, 'Tối đa 30 cột'),
});
export const ReportFormInput = z.object({ name: need('tên mẫu', 120), title: need('tiêu đề khi in', 200), note: text(500).default(''), unitIds: z.array(id).max(300).default([]), body: FormBodyInput, active: z.boolean().default(true), updatedAt: seen.optional() }).superRefine((v, ctx) => { for (const [k, message] of Object.entries(formProblems(v.body as FormBody))) ctx.addIssue({ code: 'custom', path: ['body', ...k.split('.')], message }); });
export type ReportFormInput = z.infer<typeof ReportFormInput>;
export const ReportForm = z.object({ id: z.number(), name: z.string(), title: z.string(), note: z.string(), unitIds: z.array(z.number()), body: FormBodyInput, active: z.boolean(), used: z.boolean(), updatedAt: z.string() });
export type ReportForm = z.infer<typeof ReportForm>;

const Unit = z.object({ id: z.number(), name: z.string() });
export const ReportDayQuery = z.object({ formId: opt, unitId: opt, day: Day.optional().catch(undefined) });
export type ReportDayQuery = z.infer<typeof ReportDayQuery>;
const Cells = z.record(z.string(), z.record(z.string(), z.number()));
export const ReportDay = z.object({
  day: Day, forms: z.array(z.object({ id: z.number(), name: z.string(), units: z.array(Unit) })), form: z.object({ id: z.number(), name: z.string(), note: z.string(), body: FormBodyInput }).nullable(), unit: Unit.nullable(),
  cells: Cells, /** Số của ngày nhập gần nhất trước đó. */ before: z.object({ day: Day, cells: Cells }).nullable(), /** Các ngày trong tháng đã nhập. */ filled: z.array(Day), closed: z.object({ from: Day, to: Day, by: z.string(), at: z.string() }).nullable(), future: z.boolean(), by: z.string(), at: z.string().nullable(),
});
export type ReportDay = z.infer<typeof ReportDay>;
export const ReportDayInput = z.object({ formId: id, unitId: id, day: Day, /** Lần sửa gần nhất lúc mở trang; trống là ngày chưa nhập. */ at: z.string().nullable(), cells: z.array(z.object({ row: Key, col: Key, value: z.number('Ghi số').min(0, 'Không ghi số âm').max(1e9, 'Số quá lớn').nullable() })).min(1, 'Chưa sửa ô nào').max(5000) });

export const ReportViewQuery = z.object({ formId: opt, unitId: opt, mode: z.enum(['DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR', 'RANGE']).optional().catch(undefined), day: Day.optional().catch(undefined), to: Day.optional().catch(undefined), as: z.enum(['json', 'xlsx', 'pdf', 'docx']).optional().catch(undefined) });
export type ReportViewQuery = z.infer<typeof ReportViewQuery>;
export const ReportView = z.object({
  forms: z.array(Unit), form: z.object({ id: z.number(), name: z.string(), title: z.string(), body: FormBodyInput }).nullable(), mode: z.enum(['DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR', 'RANGE']), from: Day, to: Day, label: z.string(), unitId: z.number().nullable(), cells: Cells, /** Số ngày cần có số liệu, không tính ngày chưa tới. */ days: z.number(),
  units: z.array(Unit.extend({ filled: z.number(), closing: z.object({ id: z.number(), from: Day, to: Day, by: z.string(), at: z.string() }).nullable(), top: z.record(z.string(), z.number()) })), canClose: z.boolean(),
});
export type ReportView = z.infer<typeof ReportView>;
export const ReportClose = z.object({ formId: id, from: Day, to: Day, unitIds: z.array(id).min(1, 'Chọn khoa').max(300) }).refine((v) => v.from <= v.to, { path: ['to'], message: 'Ngày cuối trước ngày đầu' });
export const ReportOpen = z.object({ ids: z.array(id).min(1).max(300), reason: need('lý do', 500) });

const Reason = z.enum(ABSENTS as [Absent, ...Absent[]]), State = z.enum(['NONE', 'SAVED', 'SIGNED']);
const Away = z.object({ personId: z.number(), name: z.string(), title: z.string(), reason: Reason, detail: z.string() });
export const HeadcountQuery = z.object({ day: Day.optional().catch(undefined), as: z.enum(['json', 'xlsx', 'pdf', 'docx']).optional().catch(undefined) });
export const HeadcountRow = z.object({ id: z.number(), label: z.string(), name: z.string(), state: State, total: z.number(), types: z.array(z.object({ id: z.number(), n: z.number() })), aways: z.array(Away), signedBy: z.string(), signedAt: z.string().nullable(), changed: z.boolean(), note: z.string(), canEdit: z.boolean(), updatedAt: z.string().nullable() });
export type HeadcountRow = z.infer<typeof HeadcountRow>;
export const HeadcountDay = z.object({ day: Day, today: Day, locked: z.boolean(), openUntil: z.string().nullable(), openReason: z.string(), confirmed: z.object({ by: z.string(), at: z.string() }).nullable(), canClose: z.boolean(), types: z.array(z.object({ id: z.number(), code: z.string(), name: z.string() })), units: z.array(HeadcountRow) });
export type HeadcountDay = z.infer<typeof HeadcountDay>;
export const HeadcountEntry = z.object({ people: z.array(z.object({ id: z.number(), name: z.string(), title: z.string() })), before: z.object({ day: Day, types: z.array(z.object({ id: z.number(), n: z.number() })), aways: z.array(Away) }).nullable(), roster: z.object({ total: z.number(), types: z.array(z.object({ id: z.number(), n: z.number() })) }), suggest: z.array(Away) });
export type HeadcountEntry = z.infer<typeof HeadcountEntry>;
export const HeadcountInput = z.object({
  day: Day, unitId: id, types: z.array(z.object({ id, n: z.number('Ghi số').int('Ghi số nguyên').min(0, 'Không ghi số âm').max(5000) })).max(40), aways: z.array(z.object({ personId: id, reason: Reason, detail: text(200).default('') })).max(500), note: text(500).default(''), /** Bắt buộc khi sửa ngày đã khoá. */ reason: text(500).default(''), sign: z.boolean().default(false), updatedAt: z.string().nullable().default(null),
}).superRefine((v, ctx) => {
  const e = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message }), seenP = new Set<number>(); v.aways.forEach((a, i) => { if (seenP.has(a.personId)) e(['aways', i, 'personId'], 'Một người chỉ ghi một lý do vắng'); seenP.add(a.personId); if (needDetail(a.reason) && !a.detail) e(['aways', i, 'detail'], 'Ghi nơi đi hoặc lý do'); });
  if (new Set(v.types.map((t) => t.id)).size !== v.types.length) e(['types'], 'Loại nhân viên bị trùng'); const total = v.types.reduce((n, t) => n + t.n, 0); if (!total) e(['types'], 'Ghi quân số của khoa'); else if (presentOf(total, v.aways) < 0) e(['types'], 'Số người vắng nhiều hơn quân số');
});
export type HeadcountInput = z.infer<typeof HeadcountInput>;
export const HeadcountOpen = z.object({ day: Day, hours: z.number().int().min(1).max(72), unitIds: z.array(id).max(300).default([]), reason: need('lý do', 500) });
export const HeadcountRange = z.object({ from: Day.optional().catch(undefined), to: Day.optional().catch(undefined), as: z.enum(['json', 'xlsx']).optional().catch(undefined) });
export const HeadcountHistory = z.object({ from: Day, to: Day, days: z.array(Day), confirmed: z.array(Day), units: z.array(z.object({ id: z.number(), label: z.string(), name: z.string(), cells: z.record(z.string(), z.object({ total: z.number(), present: z.number(), signed: z.boolean() })) })), people: z.array(z.object({ id: z.number(), name: z.string(), unit: z.string(), days: z.number(), reasons: z.record(z.string(), z.number()) })) });
export type HeadcountHistory = z.infer<typeof HeadcountHistory>;
export const HeadcountUnits = z.object({ units: z.array(z.object({ unitId: id, label: text(20).default('') })).min(1, 'Chọn ít nhất một đơn vị').max(300) });
export const ReportTurn = z.object({ headcount: z.array(z.string()) });
