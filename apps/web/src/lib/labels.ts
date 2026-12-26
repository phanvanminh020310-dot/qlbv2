export const SCOPE = { OWN: 'Chỉ dữ liệu của mình', DEPT: 'Các khoa được giao', ALL: 'Toàn viện' };
export const KIND = { VIEN: 'Bệnh viện', KHOI: 'Khối', KHOA: 'Khoa', PHONG: 'Phòng', BAN: 'Ban', TRUNG_TAM: 'Trung tâm', TO: 'Tổ' };
const GROUP: Record<string, string> = {
  user: 'Người dùng', role: 'Vai trò và quyền', department: 'Khoa phòng', job_title: 'Chức danh', management_position: 'Chức vụ', employee_type: 'Loại nhân viên', 'audit.log': 'Nhật ký', backup: 'Sao lưu', setting: 'Cấu hình', system: 'Hệ thống', job: 'Việc chạy nền',
  duty: 'Lịch khám', 'staff-learning': 'Lịch học cán bộ', 'duty-attendance': 'Chấm công', asset: 'Tài sản', 'asset.catalog': 'Tài sản: danh mục', 'asset.depreciation': 'Tài sản: hao mòn', 'asset.inventory': 'Tài sản: kiểm kê', 'asset.label': 'Tài sản: in tem', 'asset.report': 'Tài sản: báo cáo', 'asset.transaction': 'Tài sản: chứng từ',
  bhyt: 'BHYT', 'bhyt.icd10': 'BHYT: mã bệnh ICD-10', 'hsba.request': 'Bệnh án: phiếu đề nghị sửa', 'hsba.workflow': 'Bệnh án: quy trình ký', task: 'Công việc', dashboard: 'Tổng quan', file: 'Tệp đính kèm', utility: 'Tiện ích',
  'daily-strength': 'Quân số', 'daily-strength.config': 'Quân số: thiết lập', 'daily-strength.day': 'Quân số: khoá ngày', 'daily-strength.entry': 'Quân số: nhập liệu', 'daily-strength.summary': 'Quân số: tổng hợp',
  'report.entry': 'Báo cáo: nhập số liệu', 'report.export': 'Báo cáo: kết xuất', 'report.snapshot': 'Báo cáo: chốt số liệu', 'report.summary': 'Báo cáo: tổng hợp', 'report.template': 'Báo cáo: mẫu', 'report.view': 'Báo cáo: xem',
  'print.datasource': 'Mẫu in: nguồn dữ liệu', 'print.render': 'Mẫu in: in ấn', 'print.template': 'Mẫu in: thiết kế', 'studio.dashboard': 'Báo cáo tuỳ biến: bảng', 'studio.report': 'Báo cáo tuỳ biến: báo cáo', data: 'Nhập, xuất dữ liệu', 'data-tools': 'Công cụ dữ liệu',
};
export const groupName = (m: string) => GROUP[m] ?? m;
const AUDIT: Record<string, string> = { ADMIN: 'Quản trị', AUTH: 'Đăng nhập, tài khoản', SYSTEM: 'Hệ thống', DUTY: 'Lịch khám', DUTY_ATTENDANCE: 'Chấm công', STAFF_LEARNING: 'Lịch học', KIOSK: 'Kiosk khuôn mặt', ASSET: 'Tài sản', HSBA: 'Bệnh án', BHYT: 'BHYT', TASK: 'Công việc', REPORT: 'Báo cáo', PRINT: 'Mẫu in', SQL_CONSOLE: 'SQL Console', DAILY_STRENGTH: 'Quân số', UTILITY: 'Tiện ích', BACKUP: 'Sao lưu (bản cũ)' };
export const auditName = (m: string) => AUDIT[m] ?? m;
const FIELD: Record<string, string> = { manv: 'Mã nhân viên', username: 'Tên đăng nhập', fullName: 'Họ tên', title: 'Chức danh', phone: 'Điện thoại', email: 'Thư điện tử', note: 'Ghi chú', employeeTypeId: 'Loại nhân viên (mã số)', departmentId: 'Khoa phòng (mã số)', roleIds: 'Vai trò (mã số)', positionIds: 'Chức vụ (mã số)', scopeDepartmentIds: 'Khoa giao thêm (mã số)', code: 'Mã', name: 'Tên', description: 'Mô tả', dataScope: 'Phạm vi', active: 'Đang dùng', sortOrder: 'Thứ tự', parentId: 'Cấp trên (mã số)', headName: 'Phụ trách', kind: 'Loại', shortName: 'Tên ngắn', reportEnabled: 'Có báo cáo', quyenThem: 'Quyền thêm', quyenBo: 'Quyền bỏ' };
export const fieldName = (f: string) => FIELD[f] ?? f;
/** Gom nhóm, giữ thứ tự gặp trước. Không dùng Map.groupBy vì trình duyệt đời cũ chưa có. */
export function groupBy<T>(list: T[], key: (x: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const x of list) { const k = key(x), g = m.get(k); if (g) g.push(x); else m.set(k, [x]); }
  return [...m];
}
