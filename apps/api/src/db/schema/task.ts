/** Công việc được giao. Trao đổi, tệp và dòng thời gian dùng chung với các phân hệ khác. */
import { sql } from 'drizzle-orm';
import { type AnyPgColumn, boolean, date, index, integer, jsonb, pgTable, primaryKey, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { TaskLevel, TaskRepeat, TaskState } from '@qlbs/rules';
import { at, folded, now, units, word } from './common.ts';
import { people } from './people.ts';

export const tasks = pgTable('tasks', {
  id: serial('id').primaryKey(), code: text('code').notNull(), title: text('title').notNull(), body: word('body'), state: text('state').$type<TaskState>().default('NEW').notNull(), level: text('level').$type<TaskLevel>().default('NORMAL').notNull(),
  parentId: integer('parent_id').references((): AnyPgColumn => tasks.id), unitId: integer('unit_id').references(() => units.id),
  assignerId: integer('assigner_id').references(() => people.id), assigneeId: integer('assignee_id').references(() => people.id), /** Trống là người giao duyệt. */ reviewerId: integer('reviewer_id').references(() => people.id),
  startOn: date('start_on'), dueAt: at('due_at'), /** Phần trăm tự ghi; việc có các bước thì tính theo bước. */ progress: integer('progress').default(0).notNull(), labels: text('labels').array().default(sql`'{}'::text[]`).notNull(),
  result: word('result'), sends: integer('sends').default(0).notNull(), returns: integer('returns').default(0).notNull(), returnNote: word('return_note'), reason: word('reason'),
  givenAt: at('given_at'), startedAt: at('started_at'), sentAt: at('sent_at'), doneAt: at('done_at'), closedBy: integer('closed_by'),
  repeat: jsonb('repeat').$type<TaskRepeat>(), repeatOf: integer('repeat_of'), remindedAt: at('reminded_at'), lateToldAt: at('late_told_at'),
  createdBy: integer('created_by').references(() => people.id), createdAt: now('created_at'), updatedAt: now('updated_at'), deletedAt: at('deleted_at'), search: folded(sql`fold_vi(code || ' ' || title || ' ' || body)`),
}, (t) => [uniqueIndex('tasks_code_uq').on(t.code), index('tasks_assignee_idx').on(t.assigneeId, t.state), index('tasks_assigner_idx').on(t.assignerId, t.state), index('tasks_reviewer_idx').on(t.reviewerId, t.state), index('tasks_unit_idx').on(t.unitId, t.state), index('tasks_parent_idx').on(t.parentId), index('tasks_given_idx').on(t.givenAt),
  index('tasks_due_idx').on(t.dueAt).where(sql`${t.state} in ('NEW', 'DOING', 'PAUSED', 'SENT', 'DECLINED') and ${t.deletedAt} is null`), index('tasks_search_idx').using('gin', sql`${t.search} gin_trgm_ops`)]);
/** HELP cùng làm, FOLLOW chỉ theo dõi. */
export const taskPeople = pgTable('task_people', { taskId: integer('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }), personId: integer('person_id').notNull().references(() => people.id), role: text('role').$type<'HELP' | 'FOLLOW'>().notNull(), createdAt: now('created_at') }, (t) => [primaryKey({ columns: [t.taskId, t.personId] }), index('task_people_person_idx').on(t.personId)]);
export const taskSteps = pgTable('task_steps', { id: serial('id').primaryKey(), taskId: integer('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }), text: text('text').notNull(), done: boolean('done').default(false).notNull(), doneBy: integer('done_by'), doneAt: at('done_at'), position: integer('position').default(0).notNull() }, (t) => [index('task_steps_task_idx').on(t.taskId, t.position)]);
