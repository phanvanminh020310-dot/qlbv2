/** Tạo dữ liệu giả để chạy thử trên máy lập trình. Từ chối chạy với cơ sở dữ liệu thật. */
import bcrypt from 'bcryptjs';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db/client.ts';
import * as t from '../src/db/schema.ts';

const cfg = loadConfig();
if (!cfg.databaseUrl.startsWith('pglite:')) throw new Error('Chỉ tạo dữ liệu thử trên cơ sở dữ liệu của máy lập trình');
const { db, close } = await openDb(cfg.databaseUrl);
if ((await db.select().from(t.users).limit(1)).length) { console.log('Đã có dữ liệu, không tạo thêm.'); await close(); process.exit(0); }

export const TAI_KHOAN_THU = { quanTri: 'quantri', truongKhoa: 'truongkhoa', matKhau: 'Thu-nghiem-2026' };
const h = await bcrypt.hash(TAI_KHOAN_THU.matKhau, 10);
const khoa = ['Khoa Khám bệnh', 'Khoa Nội tổng hợp', 'Khoa Ngoại chấn thương', 'Khoa Sản', 'Khoa Nhi', 'Khoa Dược', 'Phòng Kế hoạch tổng hợp', 'Phòng Tài chính', 'Khoa Hồi sức tích cực và Chống độc'];
await db.insert(t.departments).values(khoa.map((name, i) => ({ code: `K${String(i + 1).padStart(2, '0')}`, name, sortOrder: i })));
await db.insert(t.employeeTypes).values([{ code: 'QN', name: 'Quân nhân' }, { code: 'HD', name: 'Nhân viên hợp đồng' }]);
await db.insert(t.roles).values([
  { code: 'SUPER_ADMIN', name: 'Quản trị tối cao', dataScope: 'ALL', priority: 1 }, { code: 'TRUONG_KHOA', name: 'Trưởng khoa', dataScope: 'DEPT', priority: 20 }, { code: 'NHAN_VIEN', name: 'Nhân viên', dataScope: 'OWN', priority: 90 }]);
const quyen = ['user.view', 'department.view', 'role.view', 'duty.view', 'staff-learning.view', 'duty-attendance.view', 'asset.view', 'bhyt.view', 'hsba.request.view'];
await db.insert(t.permissions).values(quyen.map((code) => ({ code, name: code, module: code.split('.')[0]!, action: 'view' })));
await db.insert(t.rolePermissions).values([1, 2, 4, 5, 6, 7].map((permissionId) => ({ roleId: 2, permissionId })).concat([4, 5].map((permissionId) => ({ roleId: 3, permissionId }))));
const ho = ['Trần', 'Lê', 'Phạm', 'Vũ', 'Đỗ', 'Hoàng', 'Ngô', 'Bùi'], dem = ['Quốc', 'Minh', 'Thu', 'Đức', 'Lan', 'Gia', 'Thanh'], ten = ['Bảo', 'Châu', 'Hà', 'Long', 'Anh', 'Huy', 'Mai', 'Nam', 'Vy'], cd = ['Bác sĩ', 'Điều dưỡng', 'Dược sĩ', 'Kỹ thuật viên', 'Hộ lý'];
await db.insert(t.users).values(Array.from({ length: 84 }, (_, i) => ({
  manv: String(1001 + i), username: i === 0 ? TAI_KHOAN_THU.quanTri : i === 1 ? TAI_KHOAN_THU.truongKhoa : `nv${1001 + i}`, passwordHash: h,
  fullName: `${ho[i % 8]} ${dem[i % 7]} ${ten[i % 9]}`, title: cd[i % 5]!, departmentId: (i % khoa.length) + 1, employeeTypeId: (i % 2) + 1, active: i % 17 !== 16,
})));
await db.insert(t.userRoles).values(Array.from({ length: 84 }, (_, i) => ({ userId: i + 1, roleId: i === 0 ? 1 : i === 1 ? 2 : 3 })));
console.log('Đã tạo dữ liệu thử.'); await close();
