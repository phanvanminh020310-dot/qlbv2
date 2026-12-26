import { BarChart3, Boxes, CalendarDays, ClipboardList, Clock, FileHeart, Home, ListTodo, Settings, ShieldPlus, type LucideIcon } from 'lucide-react';
import type { Me } from '@qlbs/contracts';

/** `need`: có một trong các quyền là thấy. `ready`: đã làm xong ở bản mới. `setup`: mục thiết lập, xếp sau vạch ngăn. */
export interface NavItem { to: string; label: string; need?: string[]; ready?: boolean; setup?: boolean }
export interface NavModule { id: string; label: string; icon: LucideIcon; about: string; items: NavItem[] }
const BHYT = ['bhyt.view', 'bhyt.manage', 'bhyt.doctor', 'bhyt.assign', 'bhyt.reconcile'];

export const NAV: NavModule[] = [
  { id: 'tong-quan', label: 'Tổng quan', icon: Home, about: '', items: [{ to: '/', label: 'Tổng quan', ready: true }] },
  { id: 'lich-kham', label: 'Lịch khám', icon: CalendarDays, about: 'Xếp bác sĩ, đổi lịch, lịch học cán bộ', items: [
    { to: '/lich-kham', label: 'Lịch bác sĩ khám', need: ['duty.view'] },
    { to: '/lich-kham/cua-toi', label: 'Lịch khám của tôi', need: ['duty.view'] },
    { to: '/lich-kham/lich-hoc', label: 'Lịch học cán bộ', need: ['staff-learning.view'] },
    { to: '/lich-kham/theo-doi', label: 'Theo dõi ca khám', need: ['duty.manage', 'duty.manage-all'] },
    { to: '/lich-kham/yeu-cau', label: 'Yêu cầu đổi lịch', need: ['duty.manage', 'duty.manage-all', 'duty.swap.approve'] },
    { to: '/lich-kham/ky', label: 'Kỳ lịch khám', need: ['duty.period.manage'], setup: true },
    { to: '/lich-kham/danh-muc', label: 'Danh mục', need: ['duty.catalog.manage'], setup: true }] },
  { id: 'cham-cong', label: 'Chấm công', icon: Clock, about: 'Trực, nghỉ bù, phép và công tác theo tháng', items: [
    { to: '/cham-cong', label: 'Bảng chấm công', need: ['duty-attendance.view'] },
    { to: '/cham-cong/khai-bao', label: 'Khai báo, quy ước', need: ['duty-attendance.catalog.manage'], setup: true }] },
  { id: 'tai-san', label: 'Tài sản', icon: Boxes, about: 'Danh sách, chứng từ, kiểm kê, hao mòn', items: [
    { to: '/tai-san', label: 'Danh sách', need: ['asset.view'] },
    { to: '/tai-san/quet-ma', label: 'Quét mã', need: ['asset.view'] },
    { to: '/tai-san/chung-tu', label: 'Chứng từ', need: ['asset.transaction.view'] },
    { to: '/tai-san/kiem-ke', label: 'Kiểm kê', need: ['asset.inventory.view'] },
    { to: '/tai-san/bao-tri', label: 'Bảo trì, kiểm định', need: ['asset.view'] },
    { to: '/tai-san/hao-mon', label: 'Hao mòn', need: ['asset.depreciation.view'] },
    { to: '/tai-san/bao-cao', label: 'Báo cáo', need: ['asset.report.view'] },
    { to: '/tai-san/in-tem', label: 'In tem', need: ['asset.label.print'] },
    { to: '/tai-san/danh-muc', label: 'Danh mục', need: ['asset.catalog.view'], setup: true },
    { to: '/tai-san/so', label: 'Sổ quản lý', need: ['asset.catalog.view'], setup: true }] },
  { id: 'cong-viec', label: 'Công việc', icon: ListTodo, about: 'Giao việc, theo dõi hạn và tiến độ', items: [
    { to: '/cong-viec', label: 'Danh sách' }, { to: '/cong-viec/kanban', label: 'Bảng Kanban' }, { to: '/cong-viec/lich', label: 'Lịch' }, { to: '/cong-viec/du-an', label: 'Dự án' },
    { to: '/cong-viec/khoi-luong', label: 'Khối lượng', need: ['task.assign', 'task.manage', 'task.report'] },
    { to: '/cong-viec/bao-cao', label: 'Hiệu suất', need: ['task.report'] },
    { to: '/cong-viec/mau', label: 'Mẫu công việc', need: ['task.assign'], setup: true }] },
  { id: 'benh-an', label: 'Bệnh án', icon: FileHeart, about: 'Phiếu đề nghị sửa hồ sơ và quy trình ký', items: [
    { to: '/benh-an', label: 'Phiếu đề nghị sửa', need: ['hsba.request.view'] },
    { to: '/benh-an/tao', label: 'Tạo phiếu', need: ['hsba.request.create'] },
    { to: '/benh-an/quy-trinh', label: 'Quy trình ký', need: ['hsba.workflow.view'], setup: true }] },
  { id: 'bhyt', label: 'BHYT', icon: ShieldPlus, about: 'Phiên kiểm tra và danh sách ca bảo hiểm', items: [
    { to: '/bhyt', label: 'Phiên làm việc', need: BHYT }, { to: '/bhyt/ca', label: 'Danh sách ca', need: BHYT }] },
  { id: 'bao-cao', label: 'Báo cáo', icon: BarChart3, about: 'Báo cáo tuần của khoa và quân số hằng ngày', items: [
    { to: '/bao-cao', label: 'Báo cáo tuần', need: ['report.view.view'] },
    { to: '/bao-cao/nhap', label: 'Nhập số liệu', need: ['report.entry.view'] },
    { to: '/bao-cao/tong-hop', label: 'Tổng hợp toàn viện', need: ['report.summary.view'] },
    { to: '/bao-cao/quan-so', label: 'Quân số hằng ngày', need: ['daily-strength.entry.view', 'daily-strength.entry.edit', 'daily-strength.summary.view'] },
    { to: '/bao-cao/mau', label: 'Mẫu báo cáo', need: ['report.template.view'], setup: true }] },
  { id: 'quan-tri', label: 'Quản trị', icon: Settings, about: 'Người dùng, khoa phòng, quyền, sao lưu', items: [
    { to: '/quan-tri/nguoi-dung', label: 'Người dùng', need: ['user.view'], ready: true },
    { to: '/quan-tri/khoa-phong', label: 'Khoa phòng', need: ['department.view'], ready: true },
    { to: '/quan-tri/vai-tro', label: 'Vai trò và quyền', need: ['role.view'], ready: true },
    { to: '/quan-tri/nhat-ky', label: 'Nhật ký', need: ['audit.log.view'], ready: true },
    { to: '/quan-tri/mau-in', label: 'Mẫu in', need: ['print.template.view'] },
    { to: '/quan-tri/danh-muc', label: 'Danh mục chung', need: ['job_title.view', 'management_position.view', 'employee_type.view'], ready: true, setup: true },
    { to: '/quan-tri/sao-luu', label: 'Sao lưu', need: ['backup.view'], ready: true, setup: true },
    { to: '/quan-tri/cau-hinh', label: 'Cấu hình', need: ['setting.view'], ready: true, setup: true }] },
];
export const can = (me: Me, code: string) => me.isSuperAdmin || me.permissions.includes(code);
export const canSee = (me: Me, i: NavItem) => !i.need || me.isSuperAdmin || i.need.some((c) => me.permissions.includes(c));
export const navFor = (me: Me) => NAV.map((m) => ({ ...m, items: m.items.filter((i) => canSee(me, i)) })).filter((m) => m.items.length);
export function locate(path: string) {
  const p = path.replace(/\/+$/, '') || '/';
  for (const module of NAV) for (const item of module.items) if (item.to === p) return { module, item };
  return null;
}
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
