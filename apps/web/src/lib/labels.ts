import type { Reach } from '@qlbs/rules';

export const SCOPE = { ALL: 'Toàn viện', HOME: 'Đơn vị của người đó', UNITS: 'Các đơn vị được chọn', SELF: 'Phần của chính mình' };
export const KIND = { VIEN: 'Bệnh viện', KHOI: 'Khối', KHOA: 'Khoa', PHONG: 'Phòng', BAN: 'Ban', TRUNG_TAM: 'Trung tâm', TO: 'Tổ' };
export const reachText = (r: Reach, names?: Map<number, string>) => r === 'ALL' ? 'toàn viện' : !r.length ? 'của mình' : r.map((u) => names?.get(u) ?? `đơn vị số ${u}`).join(', ');
const AREA: Record<string, string> = { people: 'Nhân sự', org: 'Đơn vị, danh mục', account: 'Tài khoản, quyền', system: 'Hệ thống', face: 'Khuôn mặt', duty: 'Lịch khám', away: 'Vắng mặt, lịch học', time: 'Chấm công', kiosk: 'Máy phòng khám', asset: 'Tài sản', record: 'Bệnh án', claim: 'BHYT', task: 'Công việc', report: 'Báo cáo', headcount: 'Quân số', print: 'Mẫu in' };
export const areaName = (m: string) => AREA[m] ?? m;
const FIELD: Record<string, string> = {
  staffCode: 'Mã nhân viên', manv: 'Mã nhân viên', username: 'Tên đăng nhập', fullName: 'Họ tên', profession: 'Chức danh', title: 'Chức danh', employeeType: 'Loại nhân viên', unit: 'Đơn vị', positions: 'Chức vụ', working: 'Còn làm việc', phone: 'Điện thoại', email: 'Thư điện tử', note: 'Ghi chú',
  code: 'Mã', name: 'Tên', shortName: 'Tên ngắn', description: 'Mô tả', scope: 'Phạm vi', permissions: 'Quyền', active: 'Đang dùng', sortOrder: 'Thứ tự', headName: 'Phụ trách', kind: 'Loại', doctor: 'Là bác sĩ', roles: 'Vai trò', parentId: 'Cấp trên (mã số)',
  unitId: 'Khoa, phòng', toUnitId: 'Khoa nhận', placeId: 'Vị trí', toPlaceId: 'Vị trí mới', holderId: 'Người giữ', toHolderId: 'Người nhận', groupId: 'Nhóm', modelId: 'Mẫu máy', supplierId: 'Nhà cung cấp', fundId: 'Nguồn vốn', status: 'Trạng thái', condition: 'Tình trạng', cost: 'Nguyên giá', worn: 'Hao mòn luỹ kế', gotOn: 'Ngày nhận', usedOn: 'Ngày sử dụng', wearFrom: 'Tính hao mòn từ', grade: 'Phân cấp chất lượng', specs: 'Cấu hình', modelName: 'Kiểu máy', serial: 'Số máy', hostname: 'Tên máy', maker: 'Hãng', madeIn: 'Nước sản xuất', madeYear: 'Năm sản xuất', extra: 'Thông tin riêng', unitName: 'Đơn vị tính', quantity: 'Số lượng', lifeMonths: 'Số tháng sử dụng', rate: 'Tỉ lệ hao mòn', papers: 'Hoá đơn, hợp đồng', openWorn: 'Hao mòn đầu kỳ', openYear: 'Năm đầu kỳ', dues: 'Lịch bảo dưỡng, kiểm định',
  departmentId: 'Khoa phòng (mã số)', roleIds: 'Vai trò (mã số)', positionIds: 'Chức vụ (mã số)', employeeTypeId: 'Loại nhân viên (mã số)',
};
/** Cùng tên ô nhưng ở công việc mang nghĩa khác. */
const TASK: Record<string, string> = { title: 'Tên việc', body: 'Nội dung', assigneeId: 'Người làm', reviewerId: 'Người duyệt', helpers: 'Phối hợp', followers: 'Theo dõi', startOn: 'Bắt đầu từ', dueAt: 'Hạn', level: 'Mức độ', labels: 'Nhãn', repeat: 'Lặp lại', state: 'Trạng thái' };
export const fieldName = (f: string, area = '') => (area === 'task' ? TASK[f] : undefined) ?? FIELD[f] ?? f;
/** Gom nhóm, giữ thứ tự gặp trước. Không dùng Map.groupBy vì trình duyệt đời cũ chưa có. */
export function groupBy<T>(list: T[], key: (x: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const x of list) { const k = key(x), g = m.get(k); if (g) g.push(x); else m.set(k, [x]); }
  return [...m];
}
export const dmy = (day: string) => day.slice(0, 10).split('-').reverse().join('/');
