import { z } from 'zod';
import { Day, id, need, page, paged, seen, text } from './base.ts';
import { gridQuery } from './grid.ts';

export const TaskState = z.enum(['DRAFT', 'NEW', 'DOING', 'PAUSED', 'SENT', 'DECLINED', 'DONE', 'CANCELLED']);
export const TaskLevel = z.enum(['NORMAL', 'HIGH', 'URGENT']);
export const TaskAct = z.enum(['give', 'start', 'decline', 'pause', 'send', 'finish', 'approve', 'back', 'cancel', 'reopen']);
export const TaskShow = z.enum(['MINE', 'REVIEW', 'GIVEN', 'FOLLOW', 'UNIT']);
export type TaskShow = z.infer<typeof TaskShow>;
const flag = z.union([z.boolean(), z.stringbool()]);
export const TaskQuery = z.object({ q: z.string().trim().max(100).catch('').default(''), show: TaskShow.optional().catch(undefined), /** Xem việc đã kết thúc thay cho việc đang mở. */ ended: flag.optional().catch(undefined), unitId: z.coerce.number().int().positive().optional().catch(undefined), personId: z.coerce.number().int().positive().optional().catch(undefined), late: flag.optional().catch(undefined), level: TaskLevel.optional().catch(undefined), label: z.string().max(60).optional().catch(undefined), /** Xem dạng bảng: kèm việc xong trong 14 ngày qua. */ board: flag.optional().catch(undefined), page, pageSize: z.coerce.number().int().min(10).max(200).catch(50).default(50), ...gridQuery });
export type TaskQuery = z.infer<typeof TaskQuery>;
export const TaskItem = z.object({
  id: z.number(), code: z.string(), title: z.string(), state: TaskState, level: TaskLevel, late: z.boolean(), dueAt: z.string().nullable(), sentAt: z.string().nullable(), doneAt: z.string().nullable(), assigneeId: z.number().nullable(), assignee: z.string(), assigner: z.string(), unit: z.string(), progress: z.number(), steps: z.number(), stepsDone: z.number(), subs: z.number(), subsOpen: z.number(), labels: z.array(z.string()), returned: z.boolean(), repeats: z.boolean(), acts: z.array(TaskAct), givenAt: z.string().nullable(), result: z.string(),
});
export type TaskItem = z.infer<typeof TaskItem>;
export const TaskPage = paged(TaskItem).extend({ show: TaskShow, canAssign: z.boolean(), counts: z.object({ MINE: z.number(), REVIEW: z.number(), GIVEN: z.number(), FOLLOW: z.number(), UNIT: z.number(), late: z.number() }), labels: z.array(z.string()) });
export type TaskPage = z.infer<typeof TaskPage>;
export const TaskTurn = z.object({ late: z.number(), today: z.number(), fresh: z.number(), review: z.number(), urgent: z.number() });
export const TaskRepeat = z.object({ every: z.enum(['DAY', 'WEEK', 'MONTH']), step: z.number().int().min(1, 'Từ 1 trở lên').max(60), until: Day.nullable().default(null), dom: z.number().int().min(1).max(31).optional() });
const people = z.array(id).max(60).default([]), base = z.object({
  title: need('tên việc', 300), body: text(10_000).default(''), reviewerId: id.nullable().default(null), helpers: people, followers: people, startOn: Day.nullable().default(null), dueAt: z.iso.datetime({ message: 'Hạn chưa đúng' }).nullable().default(null), level: TaskLevel.default('NORMAL'), labels: z.array(need('nhãn', 40)).max(12).default([]), repeat: TaskRepeat.nullable().default(null),
}), sane = <T extends z.ZodType<{ startOn: string | null; dueAt: string | null; repeat: object | null }>>(x: T) => x.refine((v) => !v.startOn || !v.dueAt || new Date(`${v.startOn}T00:00:00+07:00`) <= new Date(v.dueAt), { path: ['dueAt'], message: 'Hạn trước ngày bắt đầu' }).refine((v) => !v.repeat || v.dueAt, { path: ['dueAt'], message: 'Việc lặp lại cần có hạn' });
export const NewTask = sane(base.extend({ assigneeIds: z.array(id).max(60, 'Tối đa 60 người một lần').default([]), parentId: id.nullable().default(null), steps: z.array(need('bước', 500)).max(60).default([]), draft: z.boolean().default(false) })).refine((v) => v.draft || v.assigneeIds.length, { path: ['assigneeIds'], message: 'Chọn người làm' });
export type NewTask = z.infer<typeof NewTask>;
export const TaskInput = sane(base.extend({ assigneeId: id.nullable(), updatedAt: seen }));
export type TaskInput = z.infer<typeof TaskInput>;
const Person = z.object({ id: z.number(), name: z.string() });
export const TaskDetail = TaskItem.omit({ steps: true, stepsDone: true, subs: true, subsOpen: true, repeats: true }).extend({
  body: z.string(), assignerId: z.number().nullable(), reviewerId: z.number().nullable(), reviewer: z.string(), unitId: z.number().nullable(), startOn: Day.nullable(), helpers: z.array(Person), followers: z.array(Person), following: z.boolean(), returns: z.number(), returnNote: z.string(), reason: z.string(), repeat: TaskRepeat.nullable(), createdAt: z.string(), startedAt: z.string().nullable(), updatedAt: z.string(),
  parent: z.object({ id: z.number(), code: z.string(), title: z.string() }).nullable(), subs: z.array(z.object({ id: z.number(), code: z.string(), title: z.string(), state: TaskState, assignee: z.string(), late: z.boolean() })), steps: z.array(z.object({ id: z.number(), text: z.string(), done: z.boolean(), by: z.string(), at: z.string().nullable() })),
  can: z.object({ edit: z.boolean(), work: z.boolean(), drop: z.boolean(), sub: z.boolean() }), self: z.boolean(), templates: z.array(z.object({ id: z.number(), name: z.string() })), canTemplate: z.boolean(),
});
export type TaskDetail = z.infer<typeof TaskDetail>;
export const TaskDo = z.object({ act: TaskAct, reason: text(1000).default(''), result: text(10_000).default('') });
export const TaskStepInput = z.object({ text: need('bước', 500) });
export const TaskMate = z.object({ id: z.number(), name: z.string(), unit: z.string(), open: z.number(), late: z.number() });
export type TaskMate = z.infer<typeof TaskMate>;
export const TaskReportQuery = z.object({ from: Day.optional().catch(undefined), to: Day.optional().catch(undefined), unitId: z.coerce.number().int().positive().optional().catch(undefined), as: z.enum(['json', 'xlsx', 'pdf', 'docx']).default('json').catch('json') });
export type TaskReportQuery = z.infer<typeof TaskReportQuery>;
const Tally = z.object({ given: z.number(), done: z.number(), onTime: z.number(), dueDone: z.number(), open: z.number(), late: z.number(), sent: z.number(), returned: z.number(), cancelled: z.number(), score: z.number().nullable(), finish: z.number().nullable(), punctual: z.number().nullable() });
export const TaskReport = z.object({ from: Day, to: Day, total: Tally, people: z.array(Tally.extend({ id: z.number(), name: z.string(), unit: z.string() })), units: z.array(Tally.extend({ id: z.number(), name: z.string() })), weeks: z.array(z.object({ from: Day, given: z.number(), done: z.number() })) });
export type TaskReport = z.infer<typeof TaskReport>;
