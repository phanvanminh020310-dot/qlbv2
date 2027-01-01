import { BarChart3, Boxes, CalendarDays, Clock, FileHeart, Home, ListTodo, Settings, ShieldPlus, Stethoscope, type LucideIcon } from 'lucide-react';
import type { Me } from '@qlbs/contracts';
import type { Permission } from '@qlbs/rules';

/** `need`: có một trong các quyền là thấy; không khai thì ai cũng thấy. `ready`: đã làm xong. `setup`: mục thiết lập, xếp sau vạch ngăn. */
export interface NavItem { to: string; label: string; need?: Permission[]; /** Được giao việc cụ thể thì thấy dù không có quyền. */ also?: (me: Me) => boolean; ready?: boolean; setup?: boolean }
export interface NavModule { id: string; label: string; icon: LucideIcon; about: string; items: NavItem[] }

export const NAV: NavModule[] = [
  { id: 'hom-nay', label: 'Hôm nay', icon: Home, about: '', items: [{ to: '/', label: 'Hôm nay', ready: true }] },
  { id: 'lich-kham', label: 'Lịch khám', icon: CalendarDays, about: 'Bác sĩ ngồi phòng khám theo tuần, ai đi học', items: [
    { to: '/lich-kham', label: 'Lịch tuần', ready: true },
    { to: '/lich-kham/lich-hoc', label: 'Lịch học', ready: true },
    { to: '/lich-kham/doi-lich', label: 'Đổi lịch', ready: true },
    { to: '/lich-kham/may-phong', label: 'Máy phòng khám', need: ['duty.run', 'settings.edit'], ready: true },
    { to: '/lich-kham/phong-ca', label: 'Phòng và ca', need: ['duty.run'], ready: true, setup: true }] },
  { id: 'cham-cong', label: 'Chấm công', icon: Clock, about: 'Bảng công tháng, trực, nghỉ bù, phép', items: [
    { to: '/cham-cong', label: 'Bảng công tháng', need: ['time.view', 'time.edit'], ready: true },
    { to: '/cham-cong/nhan-vien', label: 'Nhân viên khoa', need: ['staff.report', 'staff.approve'], ready: true },
    { to: '/cham-cong/cua-toi', label: 'Công của tôi', ready: true },
    { to: '/cham-cong/thiet-lap', label: 'Ký hiệu, cột, ngày lễ', need: ['time.setup'], ready: true, setup: true }] },
  { id: 'tai-san', label: 'Tài sản', icon: Boxes, about: 'Sổ tài sản, chứng từ, kiểm kê, bảo dưỡng', items: [
    { to: '/tai-san', label: 'Danh sách', need: ['asset.view'], ready: true },
    { to: '/tai-san/chung-tu', label: 'Chứng từ', need: ['asset.view'], ready: true },
    { to: '/tai-san/kiem-ke', label: 'Kiểm kê', need: ['asset.view', 'asset.count'], also: (me) => me.counting, ready: true },
    { to: '/tai-san/bao-duong', label: 'Bảo dưỡng', need: ['asset.view'], ready: true },
    { to: '/tai-san/hao-mon', label: 'Hao mòn', need: ['asset.finance'], ready: true },
    { to: '/tai-san/bao-cao', label: 'Báo cáo', need: ['asset.edit', 'asset.approve', 'asset.finance'], ready: true },
    { to: '/tai-san/thiet-lap', label: 'Sổ, nhóm, vị trí', need: ['asset.setup'], ready: true, setup: true }] },
  { id: 'bhyt', label: 'BHYT', icon: ShieldPlus, about: 'Lỗi giám định được giao và đối chiếu', items: [
    { to: '/bhyt', label: 'Lỗi cần sửa', need: ['claim.fix', 'claim.run'], ready: true },
    { to: '/bhyt/dot', label: 'Đợt giám định', need: ['claim.run'], ready: true },
    { to: '/bhyt/icd', label: 'Mã bệnh ICD-10', need: ['claim.fix', 'icd.edit'], ready: true }] },
  { id: 'benh-an', label: 'Bệnh án', icon: FileHeart, about: 'Phiếu đề nghị sửa hồ sơ và các bước ký', items: [
    { to: '/benh-an', label: 'Phiếu sửa hồ sơ', ready: true },
    { to: '/benh-an/quy-trinh', label: 'Quy trình ký', need: ['record.setup'], ready: true, setup: true }] },
  { id: 'pttt', label: 'PT/TT', icon: Stethoscope, about: 'Phiếu phẫu thuật, thủ thuật và tiền chia cho ê-kíp', items: [
    { to: '/pttt', label: 'Phiếu PT/TT', need: ['pttt.view', 'pttt.entry', 'pttt.review'], ready: true },
    { to: '/pttt/tong-hop', label: 'Tổng hợp theo khoa', need: ['pttt.view', 'pttt.entry', 'pttt.review'], ready: true },
    { to: '/pttt/duyet', label: 'Duyệt', need: ['pttt.review'], ready: true },
    { to: '/pttt/bang-chi', label: 'Bảng chi', need: ['pttt.pay', 'pttt.close', 'pttt.reopen'], ready: true },
    { to: '/pttt/danh-muc', label: 'Danh mục dịch vụ', need: ['pttt.view', 'pttt.entry', 'pttt.setup'], ready: true },
    { to: '/pttt/ty-le', label: 'Tỷ lệ chia, tính thử', need: ['pttt.view', 'pttt.entry', 'pttt.setup'], ready: true }] },
  { id: 'cong-viec', label: 'Công việc', icon: ListTodo, about: 'Việc được giao và việc mình giao', items: [
    { to: '/cong-viec', label: 'Việc cần làm', ready: true },
    { to: '/cong-viec/bao-cao', label: 'Báo cáo thực hiện', need: ['task.assign'], ready: true }] },
  { id: 'bao-cao', label: 'Báo cáo', icon: BarChart3, about: 'Số liệu chuyên môn của khoa và quân số hằng ngày', items: [
    { to: '/bao-cao', label: 'Nhập báo cáo', need: ['report.enter'], ready: true },
    { to: '/bao-cao/tong-hop', label: 'Tổng hợp', need: ['report.view', 'report.enter', 'report.close'], ready: true },
    { to: '/bao-cao/quan-so', label: 'Quân số', need: ['headcount.enter', 'headcount.close'], ready: true },
    { to: '/bao-cao/mau', label: 'Mẫu báo cáo', need: ['report.setup'], ready: true, setup: true }] },
  { id: 'quan-tri', label: 'Quản trị', icon: Settings, about: 'Nhân sự, tài khoản, đơn vị, sao lưu', items: [
    { to: '/quan-tri/nhan-su', label: 'Nhân sự', need: ['people.view'], ready: true },
    { to: '/quan-tri/don-vi', label: 'Đơn vị', need: ['org.edit', 'people.view'], ready: true },
    { to: '/quan-tri/vai-tro', label: 'Vai trò', need: ['role.edit', 'people.grant'], ready: true },
    { to: '/quan-tri/nhat-ky', label: 'Nhật ký', need: ['audit.view'], ready: true },
    { to: '/quan-tri/mau-in', label: 'Mẫu in', need: ['print.setup'], ready: true, setup: true },
    { to: '/quan-tri/danh-muc', label: 'Danh mục', need: ['org.edit'], ready: true, setup: true },
    { to: '/quan-tri/cau-hinh', label: 'Cấu hình', need: ['settings.edit'], ready: true, setup: true },
    { to: '/quan-tri/sao-luu', label: 'Sao lưu', need: ['backup.run', 'backup.restore'], ready: true, setup: true }] },
];
export const can = (me: Me, p: Permission) => me.access[p] !== undefined;
export const canSee = (me: Me, i: NavItem) => !i.need || i.need.some((p) => can(me, p)) || !!i.also?.(me);
export const navFor = (me: Me) => NAV.map((m) => ({ ...m, items: m.items.filter((i) => canSee(me, i)) })).filter((m) => m.items.length);
/** Trang con như /tai-san/kiem-ke/12 hay /pttt/lap-phieu thuộc mục của trang cha. */
export function locate(path: string) {
  const p = path.replace(/\/+$/, '').replace(/\/(\d+|lap-phieu)(\/.*)?$/, '') || '/';
  for (const module of NAV) for (const item of module.items) if (item.to === p) return { module, item };
  return null;
}
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
/** Mọi từ gõ vào đều phải có, không cần liền nhau. Giống cách máy chủ tìm. */
export const matches = (text: string, q: string) => { const t = fold(text); return fold(q).split(/\s+/).every((w) => t.includes(w)); };
