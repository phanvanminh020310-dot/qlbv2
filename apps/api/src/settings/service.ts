import type { SettingItem } from '@qlbs/contracts';
import { REMARK_WORDS } from '@qlbs/rules';
import type { Db } from '../db/client.ts';
import { settings } from '../db/schema/index.ts';

/** Chỉ khai cấu hình mà phần mềm thật sự dùng. Giá trị trong bảng sai kiểu hoặc ngoài khoảng thì dùng giá trị an toàn gần nhất. */
type Def = Omit<SettingItem, 'value'> & { value: string | number | boolean };
const def = (group: string, key: string, type: Def['type'], label: string, value: Def['value'], extra: Partial<Pick<Def, 'hint' | 'min' | 'max' | 'options'>> = {}): Def => ({ key, group, label, hint: '', type, value, ...extra });
export const DEFS: Def[] = [
  def('Bệnh viện', 'hospital.logo', 'image', 'Logo', '', { hint: 'Ảnh PNG, JPEG hoặc WebP, tối đa 512 KB' }),
  def('Bệnh viện', 'hospital.name', 'text', 'Tên bệnh viện', 'BỆNH VIỆN QUÂN Y 4', { min: 1, max: 200 }),
  def('Bệnh viện', 'hospital.shortName', 'text', 'Tên viết tắt', 'BVQY4', { min: 1, max: 40 }),
  def('Bệnh viện', 'app.brandSubtitle', 'text', 'Tên phần mềm', 'Quản lý bệnh viện', { min: 1, max: 100 }),
  def('Bệnh viện', 'hospital.address', 'text', 'Địa chỉ', '', { max: 300, hint: 'Hiện ở chân trang' }),
  def('Bệnh viện', 'hospital.phone', 'text', 'Điện thoại', '', { max: 60, hint: 'Hiện ở chân trang' }),
  def('Bệnh viện', 'hospital.website', 'text', 'Trang web', '', { max: 200 }),
  def('Bệnh viện', 'hospital.parentName', 'text', 'Cơ quan cấp trên', 'CỤC HẬU CẦN - KỸ THUẬT QĐ34', { max: 200, hint: 'Dòng đầu trên bản in' }),
  def('Bệnh viện', 'hospital.place', 'text', 'Địa danh', 'Thành phố Hồ Chí Minh', { max: 100, hint: 'Đứng trước ngày tháng trên bản in' }),
  def('Bệnh viện', 'hospital.director', 'text', 'Thủ trưởng đơn vị', '', { max: 100, hint: 'Tên ký trên biên bản khi chưa có người duyệt' }),
  def('Lịch khám', 'duty.fullBeforeOpen', 'boolean', 'Nhắc khi công bố lịch còn chỗ trống', true),
  def('Lịch khám', 'duty.otherUnit', 'choice', 'Bác sĩ khác khoa với phòng', 'WARN', { options: [{ value: 'ALLOW', label: 'Cho xếp' }, { value: 'WARN', label: 'Cho xếp, có nhắc' }, { value: 'BLOCK', label: 'Không cho xếp' }] }),
  def('Lịch khám', 'duty.perDay', 'number', 'Số ca nhiều nhất một ngày', 0, { min: 0, max: 10, hint: '0 là không giới hạn' }),
  def('Lịch khám', 'duty.perWeek', 'number', 'Số ca nhiều nhất một tuần', 0, { min: 0, max: 100, hint: '0 là không giới hạn' }),
  def('Lịch khám', 'duty.nightPerWeek', 'number', 'Số ca đêm nhiều nhất một tuần', 0, { min: 0, max: 50, hint: '0 là không giới hạn' }),
  def('Lịch khám', 'duty.hoursPerDay', 'number', 'Số giờ khám nhiều nhất một ngày', 0, { min: 0, max: 24, hint: '0 là không giới hạn' }),
  def('Lịch khám', 'duty.hoursPerWeek', 'number', 'Số giờ khám nhiều nhất một tuần', 0, { min: 0, max: 168, hint: '0 là không giới hạn' }),
  def('Lịch khám', 'duty.restHours', 'number', 'Số giờ nghỉ giữa hai ca', 0, { min: 0, max: 72, hint: '0 là không bắt buộc' }),
  def('Nhận phòng khám', 'kiosk.freeDays', 'choice', 'Ngày không phải quét mặt', 'SAT_SUN', { hint: 'Máy phòng khám để mở trong những ngày này', options: [{ value: 'NONE', label: 'Ngày nào cũng quét' }, { value: 'SUN', label: 'Chủ nhật' }, { value: 'SAT_SUN', label: 'Thứ Bảy và Chủ nhật' }] }),
  def('Nhận phòng khám', 'kiosk.qrSeconds', 'number', 'Mã QR đổi sau, số giây', 30, { min: 10, max: 600 }),
  def('Nhận phòng khám', 'kiosk.scanSeconds', 'number', 'Thời gian nhìn camera sau khi quét, số giây', 30, { min: 10, max: 300 }),
  def('Nhận phòng khám', 'kiosk.networks', 'text', 'Mạng của máy phòng khám', '', { max: 300, hint: 'Phần đầu địa chỉ, cách nhau bằng dấu phẩy, ví dụ 172.16., 10.0. Chỉ máy trong các mạng này được hiện mã QR. Để trống thì không giới hạn.' }),
  def('Bản in lịch khám', 'print.dutyScheduleTitle', 'text', 'Tiêu đề', 'Bác sĩ ngồi khám bệnh tại khu vực phòng khám', { min: 1, max: 200 }),
  def('Bản in lịch khám', 'print.dutyScheduleDocNo', 'text', 'Ký hiệu văn bản', '/DS-BV4', { max: 60 }),
  def('Bản in lịch khám', 'print.dutyScheduleSignerTitle', 'text', 'Chức vụ người ký', 'GIÁM ĐỐC', { max: 100 }),
  def('Bản in lịch khám', 'print.dutyScheduleSignerName', 'text', 'Họ tên người ký', '', { max: 100, hint: 'Để trống thì chừa chỗ ký tay' }),
  def('Chấm công', 'time.lock', 'choice', 'Tự khoá ngày đã qua', 'MONTHLY', { hint: 'Không khoá: thư ký chấm được ngày cũ, bảng đã nộp hoặc KHTH khoá vẫn không sửa được. Các mức còn lại: người có quyền sửa ký hiệu, ngày lễ vẫn chấm được ngày cũ', options: [{ value: 'NONE', label: 'Không khoá' }, { value: 'DAILY', label: 'Hết ngày' }, { value: 'WEEKLY', label: 'Hết tuần' }, { value: 'MONTHLY', label: 'Hết tháng' }, { value: 'YEARLY', label: 'Hết năm' }] }),
  def('Chấm công', 'time.restExpiry', 'choice', 'Hạn nghỉ bù cho ca trực', 'MONTH_BRIDGE', { options: [{ value: 'MONTH_BRIDGE', label: 'Trong tháng, ca cuối tháng bù đầu tháng sau' }, { value: 'NEXT_MONTH', label: 'Đến hết tháng sau' }, { value: 'NONE', label: 'Không giới hạn' }] }),
  def('Chấm công', 'time.order', 'choice', 'Thứ tự nhân viên', 'POSITION', { options: [{ value: 'POSITION', label: 'Chức vụ rồi chức danh' }, { value: 'PROFESSION', label: 'Chức danh' }] }),
  def('Chấm công', 'time.showType', 'boolean', 'Hiện loại nhân viên', false),
  def('Chấm công', 'time.countTitle', 'text', 'Tên phần đếm ký hiệu', 'Số lần chấm', { max: 80, hint: 'Để trống thì ẩn phần này' }),
  def('Chấm công', 'time.remarkColumn', 'text', 'Cột nhận xét tự điền', 'NHAN_XET_KHOA', { max: 32, hint: 'Mã của cột nhập chữ. Để trống thì không tự điền' }),
  def('Chấm công', 'time.remarkWords', 'text', 'Lời ghi theo ký hiệu', REMARK_WORDS, { max: 1000, hint: 'Dạng: P = Đi phép; O = Nghỉ ốm. Ký hiệu không có ở đây thì không tự điền' }),
  def('Bản in chấm công', 'print.timeTitle', 'text', 'Tiêu đề', 'BẢNG CHẤM CÔNG', { min: 1, max: 200 }),
  def('Bản in chấm công', 'print.timeSigners', 'text', 'Những người ký', 'Người chấm công; Trưởng khoa; Phòng Kế hoạch tổng hợp; Giám đốc', { max: 300, hint: 'Cách nhau bằng dấu chấm phẩy' }),
  def('Tài sản', 'asset.selfApprove', 'boolean', 'Người lập được tự duyệt chứng từ của mình', false, { hint: 'Tắt thì phải có người khác duyệt. Quản trị tối cao luôn duyệt được.' }),
  def('Tài sản', 'print.stocktakeHead', 'boolean', 'In cơ quan cấp trên và địa danh trên mẫu kiểm kê', false, { hint: 'Tắt thì để trống như mẫu đang dùng' }),
  def('Tài sản', 'asset.remindDays', 'number', 'Nhắc trước hạn, số ngày', 30, { min: 0, max: 365, hint: 'Bảo dưỡng, kiểm định, hết bảo hành, hết bản quyền' }),
  def('Công việc', 'task.remindHours', 'number', 'Nhắc trước hạn, số giờ', 24, { min: 0, max: 240, hint: 'Đặt 0 nếu không cần nhắc trước' }),
  def('Công việc', 'task.lateNotice', 'boolean', 'Báo khi việc quá hạn', true),
  def('Đăng nhập', 'system.passwordMinLength', 'number', 'Độ dài mật khẩu tối thiểu', 8, { min: 8, max: 64, hint: 'Áp dụng khi đặt mật khẩu mới' }),
  def('Đăng nhập', 'system.sessionHours', 'number', 'Số giờ giữ đăng nhập', 12, { min: 1, max: 168, hint: 'Áp dụng từ lần đăng nhập sau' }),
  def('Đăng nhập', 'system.forcePasswordChange', 'boolean', 'Bắt buộc đổi mật khẩu với tài khoản đã đánh dấu', false, { hint: 'Tài khoản được đánh dấu ở phần mềm cũ phải đổi mật khẩu ở lần dùng tới' }),
  def('Sao lưu', 'backup.auto', 'boolean', 'Tự sao lưu hằng ngày', true),
  def('Sao lưu', 'backup.time', 'time', 'Giờ sao lưu', '23:30', { hint: 'Giờ Việt Nam' }),
  def('Sao lưu', 'backup.keepCount', 'number', 'Số bản mới nhất luôn giữ', 8, { min: 1, max: 60 }),
  def('Sao lưu', 'backup.keepDaily', 'number', 'Giữ mỗi ngày một bản, số ngày', 7, { min: 0, max: 90 }),
  def('Sao lưu', 'backup.keepWeekly', 'number', 'Giữ mỗi tuần một bản, số tuần', 4, { min: 0, max: 52 }),
  def('Sao lưu', 'backup.keepMonthly', 'number', 'Giữ mỗi tháng một bản, số tháng', 6, { min: 0, max: 60 }),
  def('Dọn dẹp', 'clean.signInMonths', 'number', 'Giữ lịch sử đăng nhập, số tháng', 24, { min: 6, max: 120, hint: 'Nhật ký thao tác luôn được giữ, không tự xoá' }),
  def('Dọn dẹp', 'clean.noticeMonths', 'number', 'Giữ thông báo đã đọc, số tháng', 6, { min: 1, max: 60 }),
];

export function readImage(v: string): { type: string; data: Buffer } | null {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(v);
  if (!m) return null;
  const data = Buffer.from(m[2]!, 'base64'), hex = data.subarray(0, 12).toString('hex');
  const real = hex.startsWith('89504e470d0a1a0a') ? 'image/png' : hex.startsWith('ffd8ff') ? 'image/jpeg' : /^52494646.{8}57454250/.test(hex) ? 'image/webp' : '';
  return real === m[1] && data.length <= 512 * 1024 ? { type: real, data } : null;
}
/** Trả về lời báo lỗi, hoặc null nếu dùng được. */
export function problem(d: Def, v: unknown): string | null {
  if (typeof v !== typeof d.value) return `${d.label}: giá trị chưa đúng`;
  if (d.type === 'number') return Number.isInteger(v) && (v as number) >= d.min! && (v as number) <= d.max! ? null : `${d.label}: nhập số từ ${d.min} đến ${d.max}`;
  if (d.type === 'time') return /^([01]\d|2[0-3]):[0-5]\d$/.test(v as string) ? null : `${d.label}: nhập giờ dạng 23:30`;
  if (d.type === 'choice') return d.options!.some((o) => o.value === v) ? null : `${d.label}: chọn lại`;
  if (d.type === 'image') return v === '' || readImage(v as string) ? null : `${d.label}: chỉ nhận ảnh PNG, JPEG hoặc WebP, tối đa 512 KB`;
  if (d.type === 'text') { const n = (v as string).trim().length; return n < (d.min ?? 0) ? `Nhập ${d.label.toLowerCase()}` : n > d.max! ? `${d.label}: tối đa ${d.max} ký tự` : null; }
  return null;
}

export class Settings {
  private readonly db: Db; private cache: { at: number; map: Map<string, unknown> } | null = null;
  constructor(db: Db) { this.db = db; }
  clear() { this.cache = null; }
  private async map() {
    if (!this.cache || Date.now() - this.cache.at > 10_000) this.cache = { at: Date.now(), map: new Map((await this.db.select({ k: settings.key, v: settings.value }).from(settings)).map((r) => [r.k, r.v])) };
    return this.cache.map;
  }
  async all(): Promise<SettingItem[]> {
    const map = await this.map();
    return DEFS.map((d) => {
      const raw = map.get(d.key), v = typeof raw === 'string' ? raw.trim() : raw;
      if (v === undefined || !problem(d, v)) return { ...d, value: (v ?? d.value) as Def['value'] };
      return { ...d, value: d.type === 'number' && typeof v === 'number' && Number.isFinite(v) ? Math.min(d.max!, Math.max(d.min!, Math.round(v))) : d.value };
    });
  }
  async get<T extends string | number | boolean>(key: string): Promise<T> { return (await this.all()).find((s) => s.key === key)!.value as T; }
}
