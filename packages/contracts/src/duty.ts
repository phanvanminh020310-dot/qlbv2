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
export const DutyPerson = z.object({ id: z.number(), name: z.string(), unitId: z.number().nullable(), unit: z.string(), doctor: z.boolean(), active: z.boolean(), mine: z.boolean(), aways: z.array(z.object({ from: z.string(), to: z.string(), part: AwayPart, weekdays: z.array(z.number()).optional(), /** Tên ký hiệu trên bảng công; không có thì là lịch học. */ mark: z.string().optional() })) });
/** Trọn dữ liệu một tuần cho màn hình lịch, lấy trong một lần gọi. */
export const DutyBoard = z.object({
  startDay: z.string(), week: WeekItem.nullable(), today: z.string(), rooms: z.array(RoomItem.pick({ id: true, code: true, name: true, unitId: true, location: true })), shifts: z.array(ShiftItem.omit({ note: true, updatedAt: true })),
  posts: z.array(DutyPostItem), people: z.array(DutyPerson), closed: z.array(ClosedDay), limits: DutyLimits,
  /** Ca sát trước và sau tuần này, để kiểm khoảng nghỉ. */
  near: z.array(z.object({ personId: z.number(), day: z.string(), roomId: z.number(), shiftId: z.number() })),
  canArrange: z.boolean(), canRun: z.boolean(),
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

/** Lịch đã chốt thì khoa chọn người thay (`inId`) rồi gửi duyệt. Bác sĩ nhờ đổi ca của mình thì để trống, khoa sẽ chọn. */
export const ChangeInput = z.object({ postId: id, outId: id, inId: id.nullable(), urgent: z.boolean(), reason: need('lý do', 500) });
/** `assign` khoa chọn người thay · `approve` điều hành duyệt. */
export const ChangeAnswer = z.object({ action: z.enum(['assign', 'approve', 'reject', 'cancel']), inId: id.nullable().optional(), answer: text(500).default(''), anyway: z.boolean().default(false) });
/** Một người có thể vào thay. `near`: cùng khoa với người được thay; `shifts`: số ca đang có trong tuần đó. */
export const StandIn = z.object({ id: z.number(), name: z.string(), unit: z.string(), near: z.boolean(), state: z.enum(['ok', 'warn', 'stop']), note: z.string(), shifts: z.number() });
export type StandIn = z.infer<typeof StandIn>;
export const SlotRef = z.object({ postId: z.number(), day: z.string(), room: z.string(), shift: z.string() });
export const ChangeItem = z.object({ id: z.number(), /** GIVE, SWAP là yêu cầu cũ, chỉ để xem lại. */ kind: z.enum(['REPLACE', 'GIVE', 'SWAP']), state: z.enum(['UNIT', 'REVIEW', 'DONE', 'REJECTED', 'CANCELLED']), slot: SlotRef, other: SlotRef.nullable(), asker: z.string(), /** Người của khoa đã chọn người thay, nếu khác người gửi. */ picker: z.string(), outId: z.number(), out: z.string(), inId: z.number().nullable(), in: z.string(), urgent: z.boolean(), reason: z.string(), answer: z.string(), at: z.string(), decidedAt: z.string().nullable(), decidedBy: z.string(), can: z.array(z.enum(['assign', 'approve', 'reject', 'cancel'])), /** Đang chờ chính người xem xử lý. */ turn: z.boolean() });
export const ChangeQuery = z.object({ show: z.enum(['open', 'done']).default('open'), page });
export const ChangePage = paged(ChangeItem);
export const DutyLogItem = z.object({ id: z.number(), at: z.string(), who: z.string(), action: z.string(), summary: z.string(), reason: z.string() });
export const MyDuty = z.object({ postId: z.number(), day: z.string(), room: z.string(), roomName: z.string(), shift: z.string(), start: z.string(), end: z.string(), location: z.string(), state: WeekState, locked: z.boolean(), waiting: z.boolean() });
export const LiveRoom = z.object({ roomId: z.number(), room: z.string(), name: z.string(), shift: z.string(), start: z.string(), end: z.string(), need: z.number(), people: z.array(z.object({ id: z.number(), name: z.string(), unit: z.string(), away: z.boolean(), arrivedAt: z.string().nullable(), byPin: z.boolean() })) });

export const StudyInput = z.object({ personIds: z.array(id).min(1, 'Chọn người').max(100), fromDay: Day, toDay: Day, part: AwayPart, weekdays: z.array(z.number().int().min(1).max(7)).max(7), note: text(300), updatedAt: seen }).refine((v) => v.fromDay <= v.toDay, { path: ['toDay'], message: 'Ngày cuối phải từ ngày đầu trở đi' });
export const StudyDecision = z.object({ action: z.enum(['approve', 'reject', 'cancel']), answer: text(300).default('') });
export const StudyItem = z.object({ id: z.number(), personId: z.number(), unitId: z.number().nullable(), fromDay: z.string(), toDay: z.string(), part: AwayPart, weekdays: z.array(z.number()), note: z.string(), state: z.enum(['WAIT', 'OK', 'REJECTED', 'CANCELLED']), answer: z.string(), by: z.string(), canEdit: z.boolean(), canDecide: z.boolean(), updatedAt: z.string() });
export const StudyQuery = z.object({ from: Day, to: Day, unitId: z.coerce.number().int().positive().optional() });
export const StudyBoard = z.object({ people: z.array(z.object({ id: z.number(), name: z.string(), profession: z.string(), unitId: z.number(), unit: z.string() })), items: z.array(StudyItem), units: z.array(z.object({ id: z.number(), name: z.string() })), waiting: z.array(StudyItem.extend({ person: z.string(), unit: z.string() })), canEdit: z.boolean() });

export const NoticeItem = z.object({ id: z.number(), area: z.string(), title: z.string(), body: z.string(), link: z.string(), urgent: z.boolean(), at: z.string(), read: z.boolean() });
export const NoticeList = z.object({ unread: z.number(), items: z.array(NoticeItem) });

export type SlotRef = z.infer<typeof SlotRef>;
export type RoomInput = z.infer<typeof RoomInput>; export type RoomItem = z.infer<typeof RoomItem>; export type ShiftInput = z.infer<typeof ShiftInput>; export type ShiftItem = z.infer<typeof ShiftItem>; export type ClosedDay = z.infer<typeof ClosedDay>;
export type WeekItem = z.infer<typeof WeekItem>; export type DutyPostItem = z.infer<typeof DutyPostItem>; export type DutyPerson = z.infer<typeof DutyPerson>; export type DutyBoard = z.infer<typeof DutyBoard>; export type DutyEdit = z.infer<typeof DutyEdit>;
export type ChangeInput = z.infer<typeof ChangeInput>; export type ChangeItem = z.infer<typeof ChangeItem>; export type ChangeAnswer = z.infer<typeof ChangeAnswer>; export type ChangePage = z.infer<typeof ChangePage>; export type MyDuty = z.infer<typeof MyDuty>; export type LiveRoom = z.infer<typeof LiveRoom>; export type DutyLogItem = z.infer<typeof DutyLogItem>;
export type StudyInput = z.infer<typeof StudyInput>; export type StudyItem = z.infer<typeof StudyItem>; export type StudyBoard = z.infer<typeof StudyBoard>; export type NoticeList = z.infer<typeof NoticeList>;
