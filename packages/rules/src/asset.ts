/** Vòng đời tài sản: loại chứng từ nào dùng được lúc nào và làm thay đổi gì. Hàm thuần. */
import { addDays } from './time.ts';
import type { AssetStatus, Condition, CountResult } from './stocktake.ts';

export const STATUSES: Record<AssetStatus, string> = { STORED: 'Trong kho', USED: 'Đang dùng', REPAIR: 'Đang sửa', BROKEN: 'Hỏng', RETIRING: 'Chờ thanh lý', SEALED: 'Niêm cất', RETIRED: 'Đã thanh lý', LOST: 'Mất' };
/** Còn phải theo dõi, kiểm kê và tính hao mòn. */
export const TRACKED: AssetStatus[] = ['STORED', 'USED', 'REPAIR', 'BROKEN', 'RETIRING', 'SEALED'];
export const DUES = { CARE: 'Bảo dưỡng', CALIBRATE: 'Kiểm định', WARRANTY: 'Hết bảo hành', LICENSE: 'Hết bản quyền' } as const;
export type VoucherCode = 'RECEIVE' | 'ISSUE' | 'TRANSFER' | 'RETURN' | 'BREAK' | 'REPAIR' | 'REPAIRED' | 'MAINTAIN' | 'CALIBRATE' | 'UPGRADE' | 'REVALUE' | 'SEAL' | 'UNSEAL' | 'RETIRE_ASK' | 'RETIRE' | 'LOSE';
/** `to`: có nơi nhận. `amount`: tên cột tiền. `hint`: khi nào dùng. */
export interface VoucherRule { label: string; prefix: string; from: AssetStatus[]; to?: 'MUST' | 'MAY' | 'PLACE'; amount?: string; condition?: boolean; supplier?: string; hint: string }
export const VOUCHERS: Record<VoucherCode, VoucherRule> = {
  RECEIVE: { label: 'Ghi tăng', prefix: 'GT', from: ['STORED'], to: 'MAY', supplier: 'Nhà cung cấp', hint: 'Mua, được cấp hoặc được tặng' },
  ISSUE: { label: 'Cấp phát', prefix: 'CP', from: ['STORED'], to: 'MUST', condition: true, hint: 'Từ kho giao cho khoa dùng' },
  TRANSFER: { label: 'Điều chuyển', prefix: 'DC', from: ['USED', 'BROKEN', 'STORED'], to: 'MUST', condition: true, hint: 'Đổi khoa, đổi phòng hoặc đổi người giữ' },
  RETURN: { label: 'Thu hồi về kho', prefix: 'TH', from: ['USED', 'BROKEN'], to: 'PLACE', condition: true, hint: 'Khoa trả lại kho' },
  BREAK: { label: 'Báo hỏng', prefix: 'BH', from: ['USED', 'STORED'], condition: true, hint: 'Không dùng được, chờ sửa hoặc thanh lý' },
  REPAIR: { label: 'Đưa đi sửa', prefix: 'SC', from: ['BROKEN', 'USED', 'STORED'], amount: 'Chi phí dự kiến', supplier: 'Nơi sửa', hint: 'Gửi sửa trong viện hoặc bên ngoài' },
  REPAIRED: { label: 'Sửa xong', prefix: 'HS', from: ['REPAIR'], amount: 'Chi phí thực tế', condition: true, supplier: 'Nơi sửa', hint: 'Nhận lại sau khi sửa' },
  MAINTAIN: { label: 'Bảo dưỡng', prefix: 'BD', from: ['USED', 'STORED', 'BROKEN', 'REPAIR', 'SEALED'], amount: 'Chi phí', condition: true, supplier: 'Nơi làm', hint: 'Đã bảo dưỡng; tự tính lần sau' },
  CALIBRATE: { label: 'Kiểm định', prefix: 'KD', from: ['USED', 'STORED', 'BROKEN', 'REPAIR', 'SEALED'], amount: 'Chi phí', condition: true, supplier: 'Nơi kiểm định', hint: 'Đã kiểm định, hiệu chuẩn; tự tính lần sau' },
  UPGRADE: { label: 'Nâng cấp', prefix: 'NC', from: ['USED', 'STORED', 'REPAIR', 'BROKEN'], amount: 'Giá trị cộng vào nguyên giá', condition: true, supplier: 'Nơi làm', hint: 'Thay linh kiện, tăng cấu hình' },
  REVALUE: { label: 'Đánh giá lại', prefix: 'DG', from: ['STORED', 'USED', 'REPAIR', 'BROKEN', 'RETIRING', 'SEALED'], amount: 'Nguyên giá mới', hint: 'Đổi nguyên giá theo quyết định' },
  SEAL: { label: 'Niêm cất', prefix: 'NM', from: ['STORED', 'USED', 'BROKEN'], to: 'PLACE', condition: true, hint: 'Bảo quản dài hạn, vẫn kiểm kê' },
  UNSEAL: { label: 'Mở niêm cất', prefix: 'MN', from: ['SEALED'], to: 'MAY', condition: true, hint: 'Đưa ra dùng lại hoặc về kho' },
  RETIRE_ASK: { label: 'Đề nghị thanh lý', prefix: 'DT', from: ['BROKEN', 'STORED', 'USED', 'SEALED'], condition: true, hint: 'Chờ hội đồng thanh lý' },
  RETIRE: { label: 'Thanh lý', prefix: 'TL', from: ['RETIRING', 'BROKEN', 'STORED', 'LOST'], amount: 'Tiền thu về', hint: 'Ghi giảm khỏi sổ' },
  LOSE: { label: 'Báo mất', prefix: 'BM', from: ['STORED', 'USED', 'REPAIR', 'BROKEN', 'RETIRING', 'SEALED'], hint: 'Không còn, chờ xử lý trách nhiệm' },
};
export interface Movable { status: AssetStatus; condition: Condition; unitId: number | null; placeId: number | null; holderId: number | null; supplierId: number | null; gotOn: string | null; usedOn: string | null; wearFrom: string | null; cost: number; specs: string }
export interface Move { kind: VoucherCode; day: string; toUnitId: number | null; toPlaceId: number | null; toHolderId: number | null; supplierId: number | null }
export interface MoveLine { amount: number; condition: Condition | null; note: string }
/** Những ô của hồ sơ thay đổi khi chứng từ được duyệt. */
export function effect(v: Move, l: MoveLine, a: Movable): Partial<Movable> {
  const cond = l.condition ? { condition: l.condition } : {};
  const target = (): Partial<Movable> => ({ ...(v.toUnitId ? { unitId: v.toUnitId } : {}), ...(v.toPlaceId ? { placeId: v.toPlaceId } : v.toUnitId && v.toUnitId !== a.unitId ? { placeId: null } : {}),
    ...(v.toHolderId ? { holderId: v.toHolderId } : v.toUnitId && v.toUnitId !== a.unitId ? { holderId: null } : {}) });
  switch (v.kind) {
    case 'RECEIVE': return { gotOn: a.gotOn ?? v.day, ...target(), ...(v.supplierId ? { supplierId: v.supplierId } : {}), ...(v.toUnitId ? { status: 'USED', usedOn: a.usedOn ?? v.day } : {}) };
    case 'ISSUE': return { status: 'USED', usedOn: a.usedOn ?? v.day, wearFrom: a.wearFrom ?? a.usedOn ?? v.day, ...target(), ...cond };
    case 'TRANSFER': return { ...target(), ...cond };
    case 'RETURN': return { status: 'STORED', unitId: null, holderId: null, placeId: v.toPlaceId, ...cond };
    case 'BREAK': return { status: 'BROKEN', condition: l.condition ?? 'BROKEN' };
    case 'REPAIR': return { status: 'REPAIR' };
    case 'REPAIRED': return { status: l.condition === 'BROKEN' ? 'BROKEN' : a.unitId ? 'USED' : 'STORED', condition: l.condition ?? 'GOOD' };
    case 'MAINTAIN': case 'CALIBRATE': return cond;
    case 'UPGRADE': return { ...(l.amount > 0 ? { cost: a.cost + l.amount } : {}), ...(l.note ? { specs: [a.specs, `[${v.day}] Nâng cấp: ${l.note}`].filter(Boolean).join('\n') } : {}), ...cond };
    case 'REVALUE': return { cost: l.amount };
    case 'SEAL': return { status: 'SEALED', ...(v.toPlaceId ? { placeId: v.toPlaceId } : {}), ...cond };
    case 'UNSEAL': return { status: v.toUnitId || a.unitId ? 'USED' : 'STORED', ...target(), ...cond };
    case 'RETIRE_ASK': return { status: 'RETIRING', ...cond };
    case 'RETIRE': return { status: 'RETIRED', holderId: null };
    case 'LOSE': return { status: 'LOST' };
  }
}
/** Cộng tháng, giữ ngày cuối tháng: 31/01 thêm một tháng là 28/02. */
export function plusMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number], i = y * 12 + m - 1 + n, ym = `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, next = `${Math.floor((i + 1) / 12)}-${String(((i + 1) % 12) + 1).padStart(2, '0')}-01`, last = Number(addDays(next, -1).slice(8));
  return `${ym}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
export interface Counted { assetId: number | null; expected: boolean; state: 'WAIT' | 'SEEN' | 'ABSENT'; unitId: number | null; bookUnitId: number | null; placeId: number | null; bookPlaceId: number | null; condition: string; bookCondition: string }
/** So thực tế với sổ cho một dòng kiểm kê. */
export function countResult(l: Counted): CountResult {
  if (!l.expected) return l.assetId ? 'EXTRA' : 'UNKNOWN';
  if (l.state === 'WAIT') return ''; if (l.state === 'ABSENT') return 'MISSING';
  if (l.unitId !== l.bookUnitId || (l.placeId && l.bookPlaceId && l.placeId !== l.bookPlaceId)) return 'MOVED';
  return l.condition && l.bookCondition && l.condition !== l.bookCondition ? 'WORN' : 'MATCH';
}
/** Mã trong tem: tem cũ in địa chỉ có đuôi /ts/<mã>, tem mới in thẳng mã. */
export const codeInTag = (raw: string) => { const s = raw.trim(), m = /\/ts\/([^/?#\s]+)/.exec(s); if (!m) return s.slice(0, 120); try { return decodeURIComponent(m[1]!).slice(0, 120); } catch { return m[1]!.slice(0, 120); } };
