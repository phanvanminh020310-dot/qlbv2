/** Lịch khám, lịch học, nhận phòng và thông báo. */
import { sql } from 'drizzle-orm';
import { bigserial, boolean, check, date, index, integer, pgTable, real, serial, smallint, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { AwayPart, ShiftSpan, WeekState } from '@qlbs/rules';
import { at, lower, now, units, word } from './common.ts';
import { people } from './people.ts';

export const clinicRooms = pgTable('clinic_rooms', {
  id: serial('id').primaryKey(), code: text('code').notNull(), name: text('name').notNull(), unitId: integer('unit_id').references(() => units.id), location: word('location'), note: word('note'),
  sortOrder: integer('sort_order').default(0).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('clinic_rooms_code_uq').on(lower(t.code))]);

export const dutyShifts = pgTable('duty_shifts', {
  id: serial('id').primaryKey(), code: text('code').notNull(), name: text('name').notNull(), startTime: text('start_time').notNull(), endTime: text('end_time').notNull(),
  /** HALF một buổi · WHOLE cả ngày, thay cho các buổi · FREE đứng riêng, ví dụ ca đêm */
  span: text('span').$type<ShiftSpan>().default('HALF').notNull(), night: boolean('night').default(false).notNull(), color: word('color'), note: word('note'),
  sortOrder: integer('sort_order').default(0).notNull(), active: boolean('active').default(true).notNull(), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('duty_shifts_code_uq').on(lower(t.code))]);

/** Mỗi tuần một dòng, luôn bắt đầu từ Thứ Hai. */
export const dutyWeeks = pgTable('duty_weeks', {
  id: serial('id').primaryKey(), startDay: date('start_day').notNull(), state: text('state').$type<WeekState>().default('DRAFT').notNull(), lockAt: at('lock_at').notNull(), openedAt: at('opened_at'), lockedAt: at('locked_at'),
  note: word('note'), createdBy: integer('created_by'), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [uniqueIndex('duty_weeks_start_uq').on(t.startDay), check('duty_weeks_monday', sql`extract(isodow from ${t.startDay}) = 1`)]);

/** Một phòng mở cửa trong một ca của một ngày. */
export const dutyPosts = pgTable('duty_posts', {
  id: serial('id').primaryKey(), weekId: integer('week_id').notNull().references(() => dutyWeeks.id, { onDelete: 'cascade' }), day: date('day').notNull(),
  roomId: integer('room_id').notNull().references(() => clinicRooms.id), shiftId: integer('shift_id').notNull().references(() => dutyShifts.id), need: smallint('need').default(1).notNull(), note: word('note'),
}, (t) => [uniqueIndex('duty_posts_uq').on(t.day, t.roomId, t.shiftId), index('duty_posts_week_idx').on(t.weekId)]);

export type DutySource = 'ARRANGED' | 'SELF' | 'SWAP' | 'REPLACED' | 'ADJUSTED';
export const dutyAssignments = pgTable('duty_assignments', {
  id: serial('id').primaryKey(), postId: integer('post_id').notNull().references(() => dutyPosts.id, { onDelete: 'cascade' }), personId: integer('person_id').notNull().references(() => people.id),
  source: text('source').$type<DutySource>().default('ARRANGED').notNull(), note: word('note'), createdBy: integer('created_by'), createdAt: now('created_at'),
}, (t) => [uniqueIndex('duty_assignments_uq').on(t.postId, t.personId), index('duty_assignments_person_idx').on(t.personId)]);

/** Xin đổi bác sĩ trong lịch. Nay chỉ còn REPLACE (xếp người thay); GIVE, SWAP là yêu cầu cũ chuyển sang, chỉ để xem lại. */
export const dutyChanges = pgTable('duty_changes', {
  id: serial('id').primaryKey(), weekId: integer('week_id').notNull().references(() => dutyWeeks.id, { onDelete: 'cascade' }), postId: integer('post_id').notNull().references(() => dutyPosts.id, { onDelete: 'cascade' }),
  kind: text('kind').$type<'REPLACE' | 'GIVE' | 'SWAP'>().notNull(),
  /** UNIT chờ khoa chọn người thay · REVIEW chờ người điều hành lịch duyệt */
  state: text('state').$type<'UNIT' | 'REVIEW' | 'DONE' | 'REJECTED' | 'CANCELLED'>().notNull(),
  askerId: integer('asker_id').notNull().references(() => people.id), outId: integer('out_id').notNull().references(() => people.id), inId: integer('in_id').references(() => people.id), otherPostId: integer('other_post_id').references(() => dutyPosts.id, { onDelete: 'cascade' }),
  urgent: boolean('urgent').default(false).notNull(), reason: word('reason'), answer: word('answer'), peerAt: at('peer_at'), /** Người của khoa đã chọn người thay. */ pickedBy: integer('picked_by'), decidedBy: integer('decided_by'), decidedAt: at('decided_at'), createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [index('duty_changes_state_idx').on(t.state, t.createdAt), index('duty_changes_asker_idx').on(t.askerId), index('duty_changes_in_idx').on(t.inId)]);

/** Bác sĩ nhận phòng bằng khuôn mặt, hoặc máy được mở khẩn cấp bằng mã của phòng Công nghệ thông tin. */
export const roomVisits = pgTable('room_visits', {
  id: serial('id').primaryKey(), personId: integer('person_id').notNull().references(() => people.id), postId: integer('post_id').references(() => dutyPosts.id, { onDelete: 'set null' }), roomId: integer('room_id').references(() => clinicRooms.id, { onDelete: 'set null' }),
  roomCode: word('room_code'), shiftCode: word('shift_code'), personName: word('person_name'), arrivedAt: at('arrived_at').notNull(), leftAt: at('left_at'),
  method: text('method').$type<'FACE' | 'PIN'>().notNull(), late: boolean('late').default(false).notNull(), score: real('score'), device: word('device'), origin: word('origin'),
}, (t) => [index('room_visits_post_idx').on(t.postId), index('room_visits_person_idx').on(t.personId, t.arrivedAt), index('room_visits_at_idx').on(t.arrivedAt)]);

export type AwayKind = 'LEAVE' | 'SICK' | 'STUDY' | 'TRIP' | 'OTHER';
/** Mọi lý do vắng nằm chung một bảng: nghỉ, ốm, học, công tác. Lịch khám, chấm công và quân số cùng đọc. */
/** Giao diện hiện chỉ dùng loại STUDY (lịch học). Các loại khác giữ lại cho dữ liệu cũ và để sau này làm trang báo vắng riêng. */
export const absences = pgTable('absences', {
  id: serial('id').primaryKey(), personId: integer('person_id').notNull().references(() => people.id),
  /** Đơn vị lúc khai: chuyển khoa về sau không làm đổi lịch sử. */
  unitId: integer('unit_id').references(() => units.id), kind: text('kind').$type<AwayKind>().notNull(), fromDay: date('from_day').notNull(), toDay: date('to_day').notNull(),
  part: text('part').$type<AwayPart>().default('DAY').notNull(), /** Chỉ những thứ này trong khoảng ngày; rỗng là mọi ngày. */ weekdays: smallint('weekdays').array().default(sql`'{}'`).notNull(),
  note: word('note'), state: text('state').$type<'WAIT' | 'OK' | 'REJECTED' | 'CANCELLED'>().default('OK').notNull(), answer: word('answer'), decidedBy: integer('decided_by'), decidedAt: at('decided_at'),
  createdBy: integer('created_by'), createdAt: now('created_at'), updatedAt: now('updated_at'), origin: word('origin'),
}, (t) => [index('absences_person_idx').on(t.personId, t.fromDay, t.toDay), index('absences_unit_idx').on(t.unitId, t.fromDay), index('absences_days_idx').on(t.fromDay, t.toDay), index('absences_wait_idx').on(t.createdAt).where(sql`${t.state} = 'WAIT'`), check('absences_days', sql`${t.fromDay} <= ${t.toDay}`)]);

export const notices = pgTable('notices', {
  id: bigserial('id', { mode: 'number' }).primaryKey(), personId: integer('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }), area: text('area').notNull(), title: text('title').notNull(), body: word('body'), link: word('link'),
  urgent: boolean('urgent').default(false).notNull(), createdAt: now('created_at'), readAt: at('read_at'),
}, (t) => [index('notices_person_idx').on(t.personId, t.id.desc().nullsFirst()), index('notices_unread_idx').on(t.personId).where(sql`${t.readAt} is null`)]);
