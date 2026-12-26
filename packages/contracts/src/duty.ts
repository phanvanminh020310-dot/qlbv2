import { z } from 'zod';
import { Day, id, need, page, paged, seen, text } from './base.ts';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Nhập giờ dạng 07:30'), order = z.number().int('Nhập số nguyên').min(0).max(9999);
export const RoomInput = z.object({ code: need('mã phòng', 30), name: need('tên phòng', 120), unitId: id.nullable(), location: text(200), note: text(500), sortOrder: order, active: z.boolean(), updatedAt: seen });
export const RoomItem = RoomInput.extend({ id: z.number(), unitName: z.string(), updatedAt: z.string() });
export const ShiftInput = z.object({ code: need('mã ca', 10), name: need('tên ca', 60), startTime: time, endTime: time, span: z.enum(['HALF', 'WHOLE', 'FREE']), note: text(500), sortOrder: order, active: z.boolean(), updatedAt: seen });
export const ShiftItem = ShiftInput.extend({ id: z.number(), night: z.boolean(), updatedAt: z.string() });
export const ClosedDayInput = z.object({ day: Day, name: need('lý do đóng cửa', 120) });
export const ClosedDay = z.object({ day: z.string(), name: z.string() });

export const WeekState = z.enum(['DRAFT', 'OPEN', 'LOCKED']);
export const WeekItem = z.object({ id: z.number(), startDay: z.string(), state: WeekState, locked: z.boolean(), lockAt: z.string(), note: z.string(), posts: z.number(), missing: z.number(), people: z.number(), updatedAt: z.string() });
export const DutyPostItem = z.object({ id: z.number(), day: z.string(), roomId: z.number(), shiftId: z.number(), need: z.number(), note: z.string(), who: z.array(z.object({ id: z.number(), source: z.enum(['ARRANGED', 'SELF', 'SWAP', 'REPLACED', 'ADJUSTED']), note: z.string() })) });
export const DutyLimits = z.object({ perDay: z.number(), perWeek: z.number(), nightPerWeek: z.number(), hoursPerDay: z.number(), hoursPerWeek: z.number(), restHours: z.number(), otherUnit: z.enum(['ALLOW', 'WARN', 'BLOCK']) });
export const AwayPart = z.enum(['DAY', 'MORNING', 'AFTERNOON', 'EVENING']);
/** Người có trong lịch hoặc xếp được vào lịch. `mine`: thuộc phạm vi được xếp của người đang xem. */
export const DutyPerson = z.object({ id: z.number(), name: z.string(), unitId: z.number().nullable(), unit: z.string(), doctor: z.boolean(), active: z.boolean(), mine: z.boolean(), aways: z.array(z.object({ from: z.string(), to: z.string(), part: AwayPart, study: z.boolean(), weekdays: z.array(z.number()) })) });
/** Trọn dữ liệu một tuần cho màn hình lịch, lấy trong một lần gọi. */
export const DutyBoard = z.object({
  startDay: z.string(), week: WeekItem.nullable(), today: z.string(), rooms: z.array(RoomItem.pick({ id: true, code: true, name: true, unitId: true, location: true })), shifts: z.array(ShiftItem.omit({ note: true, updatedAt: true })),
  posts: z.array(DutyPostItem), people: z.array(DutyPerson), closed: z.array(ClosedDay), limits: DutyLimits,
  /** Ca sát trước và sau tuần này, để kiểm khoảng nghỉ. */
  near: z.array(z.object({ personId: z.number(), day: z.string(), roomId: z.number(), shiftId: z.number() })),
  waiting: z.number(), canArrange: z.boolean(), canRun: z.boolean(), canSelf: z.boolean(),
  weeks: z.array(z.object({ id: z.number(), startDay: z.string(), state: WeekState })),
});
export const NewWeekInput = z.object({ startDay: Day, copyFrom: id.nullable(), withPeople: z.boolean() });
export const WeekInput = z.object({ lockAt: z.iso.datetime({ message: 'Chọn mốc chốt' }), note: text(500), updatedAt: seen });
export const WeekAction = z.object({ action: z.enum(['open', 'lock', 'unlock']), reason: text(500).default(''), anyway: z.boolean().default(false), lockAt: z.iso.datetime().optional() });
/** Đổi cách mở phòng ở một hay nhiều ô. */
export const CellsInput = z.object({ cells: z.array(z.object({ day: Day, roomId: id })).min(1).max(400), mode: z.enum(['HALF', 'WHOLE', 'CLOSED']), anyway: z.boolean().default(false), reason: text(500).default('') });
export const PostInput = z.object({ need: z.number().int().min(1, 'Ít nhất 1 người').max(20, 'Nhiều nhất 20 người'), note: text(300), reason: text(500).default('') });
const Slot = z.object({ postId: id, personId: id });
/** Xếp, bỏ, chuyển, đổi chỗ đều là một lần sửa: bỏ những ai, thêm những ai. Hoặc xong hết, hoặc không gì đổi. */
export const DutyEdit = z.object({ remove: z.array(Slot).max(50), add: z.array(Slot).max(50), reason: text(500).default(''), anyway: z.boolean().default(false) }).refine((v) => v.remove.length + v.add.length > 0, 'Chưa có thay đổi nào');
export const DutyEdited = z.object({ message: z.string(), warnings: z.array(z.string()) });

export const ChangeKind = z.enum(['REPLACE', 'GIVE', 'SWAP']);
export const ChangeInput = z.object({ kind: ChangeKind, postId: id, outId: id, inId: id.nullable(), otherPostId: id.nullable(), urgent: z.boolean(), reason: need('lý do', 500) });
export const ChangeAnswer = z.object({ action: z.enum(['accept', 'decline', 'approve', 'reject', 'cancel']), inId: id.nullable().optional(), answer: text(500).default(''), anyway: z.boolean().default(false) });
export const Doctor = z.object({ id: z.number(), name: z.string(), unit: z.string() });
export type Doctor = z.infer<typeof Doctor>;
export const SlotRef = z.object({ postId: z.number(), day: z.string(), room: z.string(), shift: z.string() });
export const ChangeItem = z.object({ id: z.number(), kind: ChangeKind, state: z.enum(['PEER', 'REVIEW', 'DONE', 'REJECTED', 'CANCELLED']), slot: SlotRef, other: SlotRef.nullable(), asker: z.string(), outId: z.number(), out: z.string(), inId: z.number().nullable(), in: z.string(), urgent: z.boolean(), reason: z.string(), answer: z.string(), at: z.string(), decidedAt: z.string().nullable(), decidedBy: z.string(), can: z.array(z.enum(['accept', 'decline', 'approve', 'reject', 'cancel'])) });
export const ChangeQuery = z.object({ show: z.enum(['open', 'done']).default('open'), page });
export const ChangePage = paged(ChangeItem);
export const DutyLogItem = z.object({ id: z.number(), at: z.string(), who: z.string(), action: z.string(), summary: z.string(), reason: z.string() });
export const MyDuty = z.object({ postId: z.number(), day: z.string(), room: z.string(), roomName: z.string(), shift: z.string(), start: z.string(), end: z.string(), location: z.string(), state: WeekState, locked: z.boolean(), self: z.boolean(), waiting: z.boolean() });
export const LiveRoom = z.object({ roomId: z.number(), room: z.string(), name: z.string(), shift: z.string(), start: z.string(), end: z.string(), need: z.number(), people: z.array(z.object({ id: z.number(), name: z.string(), unit: z.string(), away: z.boolean(), arrivedAt: z.string().nullable(), byPin: z.boolean() })) });

export const AwayKind = z.enum(['LEAVE', 'SICK', 'STUDY', 'TRIP', 'OTHER']);
export const AwayInput = z.object({ personIds: z.array(id).min(1, 'Chọn người').max(100), kind: AwayKind, fromDay: Day, toDay: Day, part: AwayPart, weekdays: z.array(z.number().int().min(1).max(7)).max(7), note: text(300), updatedAt: seen,
  /** Người thay ở từng ca khám bị ảnh hưởng; `null` là để trống, xếp sau. */
  replace: z.array(z.object({ postId: id, personId: id, byId: id.nullable() })).max(200).optional() }).refine((v) => v.fromDay <= v.toDay, { path: ['toDay'], message: 'Ngày cuối phải từ ngày đầu trở đi' });
export const AwayDecision = z.object({ action: z.enum(['approve', 'reject', 'cancel']), answer: text(300).default(''), replace: AwayInput.shape.replace });
export const AwayItem = z.object({ id: z.number(), personId: z.number(), unitId: z.number().nullable(), kind: AwayKind, fromDay: z.string(), toDay: z.string(), part: AwayPart, weekdays: z.array(z.number()), note: z.string(), state: z.enum(['WAIT', 'OK', 'REJECTED', 'CANCELLED']), answer: z.string(), by: z.string(), canEdit: z.boolean(), canDecide: z.boolean(), updatedAt: z.string() });
export const AwayQuery = z.object({ from: Day, to: Day, unitId: z.coerce.number().int().positive().optional() });
export const AwayBoard = z.object({ people: z.array(z.object({ id: z.number(), name: z.string(), profession: z.string(), unitId: z.number(), unit: z.string() })), items: z.array(AwayItem), units: z.array(z.object({ id: z.number(), name: z.string() })), waiting: z.array(AwayItem.extend({ person: z.string(), unit: z.string() })), canEdit: z.boolean() });
export const AwayClash = z.object({ postId: z.number(), personId: z.number(), person: z.string(), day: z.string(), room: z.string(), shift: z.string(), locked: z.boolean() });

export const NoticeItem = z.object({ id: z.number(), area: z.string(), title: z.string(), body: z.string(), link: z.string(), urgent: z.boolean(), at: z.string(), read: z.boolean() });
export const NoticeList = z.object({ unread: z.number(), items: z.array(NoticeItem) });

export type SlotRef = z.infer<typeof SlotRef>;
export type RoomInput = z.infer<typeof RoomInput>; export type RoomItem = z.infer<typeof RoomItem>; export type ShiftInput = z.infer<typeof ShiftInput>; export type ShiftItem = z.infer<typeof ShiftItem>; export type ClosedDay = z.infer<typeof ClosedDay>;
export type WeekItem = z.infer<typeof WeekItem>; export type DutyPostItem = z.infer<typeof DutyPostItem>; export type DutyPerson = z.infer<typeof DutyPerson>; export type DutyBoard = z.infer<typeof DutyBoard>; export type DutyEdit = z.infer<typeof DutyEdit>;
export type ChangeInput = z.infer<typeof ChangeInput>; export type ChangeItem = z.infer<typeof ChangeItem>; export type ChangeAnswer = z.infer<typeof ChangeAnswer>; export type ChangePage = z.infer<typeof ChangePage>; export type MyDuty = z.infer<typeof MyDuty>; export type LiveRoom = z.infer<typeof LiveRoom>; export type DutyLogItem = z.infer<typeof DutyLogItem>;
export type AwayInput = z.infer<typeof AwayInput>; export type AwayItem = z.infer<typeof AwayItem>; export type AwayBoard = z.infer<typeof AwayBoard>; export type AwayClash = z.infer<typeof AwayClash>; export type AwayKind = z.infer<typeof AwayKind>; export type NoticeList = z.infer<typeof NoticeList>;
