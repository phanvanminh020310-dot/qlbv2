/** Nhận phòng khám bằng khuôn mặt: màn hình phòng khám, trang quét trên điện thoại, theo dõi và mở khẩn cấp. */
import { z } from 'zod';
import { Day, id, need } from './base.ts';
import { gridQuery } from './grid.ts';

/** Ảnh do trang quét chụp từ camera: JPEG, từ 1 KB đến 600 KB. */
const Frame = z.string().max(820_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/);

/** Trang quét vừa mở. `done` có khi người này đã nhận phòng xong. */
export const FaceScanOpen = z.object({ room: z.string(), roomName: z.string(), nonce: z.string(), seconds: z.number(), done: z.object({ name: z.string(), shift: z.string() }).nullable() });
export type FaceScanOpen = z.infer<typeof FaceScanOpen>;
export const FaceScanInput = z.object({ nonce: z.string().max(100), frames: z.array(Frame).min(3).max(5), times: z.array(z.number()).min(3).max(5), width: z.number().min(64), height: z.number().min(64) });
export type FaceScanInput = z.infer<typeof FaceScanInput>;
/** AGAIN quét tiếp · RENEW quét mã mới · STOP không nhận được phòng · DONE xong */
export const FaceScanResult = z.object({ state: z.enum(['AGAIN', 'RENEW', 'STOP', 'DONE']), message: z.string(), done: z.object({ name: z.string(), shift: z.string() }).nullable() });
export type FaceScanResult = z.infer<typeof FaceScanResult>;

export const UnlockMethod = z.enum(['FACE', 'PIN', 'RELEASE']);
export type UnlockMethod = z.infer<typeof UnlockMethod>;
const Opened = z.object({ method: UnlockMethod, name: z.string(), at: z.string(), until: z.string() });
export const KioskTerminal = z.object({ id: z.number(), label: z.string(), code: z.string(), ip: z.string(), agent: z.string(), firstSeenAt: z.string(), lastSeenAt: z.string(), online: z.boolean(), free: z.boolean(), open: Opened.nullable(), updatedAt: z.string() });
export type KioskTerminal = z.infer<typeof KioskTerminal>;
export const KioskRoom = z.object({
  id: z.number(), code: z.string(), name: z.string(), shift: z.object({ name: z.string(), start: z.string(), end: z.string() }).nullable(),
  people: z.array(z.object({ id: z.number(), name: z.string(), hasFace: z.boolean(), arrivedAt: z.string().nullable(), byPin: z.boolean() })),
  /** Ca này không phải quét mặt (cuối tuần theo cấu hình). */
  exempt: z.boolean(), release: z.object({ name: z.string(), at: z.string(), until: z.string(), reason: z.string() }).nullable(), terminals: z.array(KioskTerminal),
});
export type KioskRoom = z.infer<typeof KioskRoom>;
export const KioskBoard = z.object({ now: z.string(), engine: z.boolean(), pinSet: z.boolean(), canPin: z.boolean(), rooms: z.array(KioskRoom) });
export type KioskBoard = z.infer<typeof KioskBoard>;

export const KioskReleaseInput = z.object({ roomIds: z.array(id).max(300).default([]), reason: need('lý do', 300) });
export const KioskStopInput = z.object({ roomIds: z.array(id).max(300).default([]) });
export const KioskTerminalInput = z.object({ label: z.string().trim().max(80, 'Tối đa 80 ký tự').default(''), free: z.boolean(), updatedAt: z.string() });
export const KioskPinInput = z.object({ pin: z.string().regex(/^\d{6,12}$/, 'Mã gồm 6 đến 12 chữ số').refine((v) => new Set(v).size > 2 && !'01234567890123'.includes(v) && !'98765432109876'.includes(v), 'Mã này dễ đoán, hãy chọn mã khác') });
export const FaceInput = z.object({ image: z.string().max(4_200_000, 'Ảnh quá lớn').regex(/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/, 'Chỉ nhận ảnh JPEG hoặc PNG') });

export const VisitQuery = z.object({ from: Day.optional().catch(undefined), to: Day.optional().catch(undefined), q: z.string().trim().max(100).optional().catch(undefined), roomId: z.coerce.number().int().positive().optional().catch(undefined), page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined), pageSize: z.coerce.number().int().min(10).max(200).catch(50).default(50), ...gridQuery, as: z.enum(['json', 'xlsx']).optional().catch(undefined) });
export type VisitQuery = z.infer<typeof VisitQuery>;
export const VisitItem = z.object({ id: z.number(), at: z.string(), name: z.string(), unit: z.string(), room: z.string(), roomName: z.string(), day: z.string().nullable(), shift: z.string(), start: z.string(), method: z.enum(['FACE', 'PIN']) });
export type VisitItem = z.infer<typeof VisitItem>;
export const VisitPage = z.object({ from: Day, to: Day, total: z.number(), byFace: z.number(), people: z.number(), page: z.number(), pageSize: z.number(), rows: z.array(VisitItem), rooms: z.array(z.object({ id: z.number(), code: z.string(), name: z.string() })) });
export type VisitPage = z.infer<typeof VisitPage>;
