import { z } from 'zod';
import { Day, page, paged, text } from './base.ts';
import { gridQuery } from './grid.ts';

export const ActivityQuery = z.object({
  kind: z.enum(['thao-tac', 'dang-nhap']).default('thao-tac'), q: z.string().trim().max(100).default(''), area: z.string().max(60).default(''),
  from: Day.optional(), to: Day.optional(), page, pageSize: z.coerce.number().int().min(10).max(200).default(50), ...gridQuery,
});
export type ActivityQuery = z.infer<typeof ActivityQuery>;
export const ActivityItem = z.object({
  id: z.number(), at: z.string(), who: z.string(), area: z.string(), action: z.string(), summary: z.string(), ip: z.string(), device: z.string(), ok: z.boolean(),
  changes: z.array(z.object({ field: z.string(), before: z.string(), after: z.string() })),
});
export type ActivityItem = z.infer<typeof ActivityItem>;
export const ActivityPage = paged(ActivityItem).extend({ areas: z.array(z.string()) });
export type ActivityPage = z.infer<typeof ActivityPage>;

export const SettingItem = z.object({
  key: z.string(), group: z.string(), label: z.string(), hint: z.string(), type: z.enum(['text', 'number', 'boolean', 'time', 'image', 'choice']), options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  value: z.union([z.string(), z.number(), z.boolean()]), min: z.number().optional(), max: z.number().optional(),
});
export type SettingItem = z.infer<typeof SettingItem>;
export const SettingsInput = z.object({ values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])) });

export const BackupKind = z.enum(['tu-dong', 'thu-cong', 'truoc-phuc-hoi', 'tai-len', 'thoi-diem']);
export const BackupItem = z.object({
  name: z.string(), kind: BackupKind, createdAt: z.string(), by: z.string(), note: z.string(), size: z.number(), tables: z.number(), rows: z.number(),
  /** Lúc phục hồi thử gần nhất thành công; null là chưa thử. */
  testedAt: z.string().nullable(), problem: z.string(),
  /** Dữ liệu trong bản này là của lúc nào; khác `createdAt` khi lấy lại dữ liệu ở một thời điểm đã qua. */
  dataAt: z.string(),
  /** Đĩa thật sự tốn thêm khi cất bản này; phần trùng với bản khác không tính. */
  added: z.number(),
});
export type BackupItem = z.infer<typeof BackupItem>;
/** Sao lưu liên tục: lấy lại được dữ liệu ở bất kỳ lúc nào trong khoảng `from` đến `to`. */
export const LiveBackup = z.object({
  from: z.string().nullable(), to: z.string().nullable(), copies: z.number(), bytes: z.number(), lastAt: z.string().nullable(), problem: z.string(), waiting: z.boolean(),
  drill: z.object({ at: z.string(), ok: z.boolean() }).nullable(),
});
export type LiveBackup = z.infer<typeof LiveBackup>;
/** Tình trạng đĩa máy chủ do trien-khai/don-rac.sh ghi vào. */
export const HostSpace = z.object({
  at: z.iso.datetime(), total: z.number(), used: z.number(), images: z.number(), cache: z.number(), freed: z.number(), problem: z.string().max(600).default(''),
});
export type HostSpace = z.infer<typeof HostSpace>;
/** Lần dọn dữ liệu tạm trong phần mềm gần nhất. */
export const CleanRun = z.object({ at: z.string(), ok: z.boolean(), done: z.array(z.string()), problem: z.string() });
export type CleanRun = z.infer<typeof CleanRun>;
export const MomentInput = z.object({ at: z.iso.datetime({ offset: true, error: 'Chọn ngày giờ cần lấy lại' }) });
export const BackupStatus = z.object({
  available: z.boolean(), reason: z.string(), items: z.array(BackupItem),
  job: z.object({ kind: z.enum(['backup', 'test', 'restore', 'upload', 'moment', 'clean']), step: z.string(), startedAt: z.string() }).nullable(),
  last: z.object({ ok: z.boolean(), message: z.string(), at: z.string() }).nullable(),
  auto: z.boolean(), nextAt: z.string().nullable(), overdue: z.boolean(), freeBytes: z.number(), usedBytes: z.number(), databaseBytes: z.number(),
  /** Kho bản hằng ngày có mã hoá hay chưa. */
  sealed: z.boolean(), live: LiveBackup.nullable(), host: HostSpace.nullable(), clean: CleanRun.nullable(),
});
export type BackupStatus = z.infer<typeof BackupStatus>;
export const RESTORE_WORD = 'PHUC HOI';
export const RestoreInput = z.object({ confirm: z.string().trim().refine((v) => v === RESTORE_WORD, `Gõ đúng ${RESTORE_WORD}`), password: z.string().min(1, 'Nhập mật khẩu của bạn').max(200) });
export const BackupInput = z.object({ note: text(200).default('') });
