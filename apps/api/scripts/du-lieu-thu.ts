/** Tạo dữ liệu giả để chạy thử trên máy lập trình. Từ chối chạy với cơ sở dữ liệu thật. */
import bcrypt from 'bcryptjs';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db/client.ts';
import * as t from '../src/db/schema/index.ts';
import { seedRoles } from '../src/org/roles.ts';

const cfg = loadConfig();
if (!cfg.databaseUrl.startsWith('pglite:')) throw new Error('Chỉ tạo dữ liệu thử trên cơ sở dữ liệu của máy lập trình');
const { db, close } = await openDb(cfg.databaseUrl);
if ((await db.select().from(t.people).limit(1)).length) { console.log('Đã có dữ liệu, không tạo thêm.'); await close(); process.exit(0); }

export const TAI_KHOAN_THU = { quanTri: 'quantri', truongKhoa: 'truongkhoa', matKhau: 'Thu-nghiem-2026' };
const h = await bcrypt.hash(TAI_KHOAN_THU.matKhau, 10);
await seedRoles(db);
const role = Object.fromEntries((await db.select().from(t.roles)).map((r) => [r.code, r]));
const [vien] = await db.insert(t.units).values({ code: 'BV', name: 'Bệnh viện', kind: 'VIEN' }).returning();
const khoa: [string, t.UnitKind][] = [['Khoa Khám bệnh', 'KHOA'], ['Khoa Nội tổng hợp', 'KHOA'], ['Khoa Ngoại chấn thương', 'KHOA'], ['Khoa Sản', 'KHOA'], ['Khoa Nhi', 'KHOA'], ['Khoa Dược', 'KHOA'], ['Phòng Kế hoạch tổng hợp', 'PHONG'], ['Phòng Tài chính', 'PHONG'], ['Khoa Hồi sức tích cực và Chống độc', 'KHOA']];
const dv = await db.insert(t.units).values(khoa.map(([name, kind], i) => ({ code: `K${String(i + 1).padStart(2, '0')}`, name, kind, parentId: vien!.id, sortOrder: i + 1 }))).returning();
const muc = async (kind: t.CatalogKind, ma: string, ten: string[]) => db.insert(t.catalogItems).values(ten.map((name, i) => ({ kind, code: `${ma}${i + 1}`, name, sortOrder: i, flags: name === 'Bác sĩ' ? { doctor: true } : {} }))).returning();
const cd = await muc('PROFESSION', 'CD', ['Bác sĩ', 'Điều dưỡng', 'Dược sĩ', 'Kỹ thuật viên', 'Hộ sinh']), cv = await muc('POSITION', 'CV', ['Trưởng khoa', 'Phó trưởng khoa', 'Điều dưỡng trưởng']), loai = await muc('EMPLOYEE_TYPE', 'LNV', ['Quân nhân', 'Nhân viên hợp đồng']);
const ho = ['Trần', 'Lê', 'Phạm', 'Vũ', 'Đỗ', 'Hoàng', 'Ngô', 'Bùi'], dem = ['Quốc', 'Minh', 'Thu', 'Đức', 'Lan', 'Gia', 'Thanh'], ten = ['Bảo', 'Châu', 'Hà', 'Long', 'Anh', 'Huy', 'Mai', 'Nam', 'Vy'];
const nguoi = await db.insert(t.people).values(Array.from({ length: 84 }, (_, i) => ({
  staffCode: String(1001 + i), fullName: `${ho[i % 8]} ${dem[i % 7]} ${ten[i % 9]}`, professionId: cd[i % 5]!.id, unitId: dv[i % dv.length]!.id, employeeTypeId: loai[i % 2]!.id, active: i % 17 !== 16,
}))).returning();
await db.insert(t.personUnits).values(nguoi.map((p) => ({ personId: p.id, unitId: p.unitId!, fromDay: '1900-01-01' })));
await db.insert(t.personPositions).values(nguoi.slice(0, 18).map((p, i) => ({ personId: p.id, positionId: cv[i < 9 ? 0 : 1]!.id })));
await db.insert(t.accounts).values(nguoi.slice(0, 78).map((p, i) => ({ personId: p.id, username: i === 0 ? TAI_KHOAN_THU.quanTri : i === 1 ? TAI_KHOAN_THU.truongKhoa : `nv${p.staffCode}`, passwordHash: h })));
const giao = (i: number, code: string) => ({ personId: nguoi[i]!.id, roleId: role[code]!.id, scope: role[code]!.scope });
await db.insert(t.grants).values([giao(0, 'SUPER_ADMIN'), ...Array.from({ length: 8 }, (_, i) => giao(i + 1, 'TRUONG_KHOA')), ...Array.from({ length: 9 }, (_, i) => giao(i + 9, 'THU_KY_KHOA')), giao(10, 'XEP_LICH'), giao(24, 'KE_HOACH'), giao(25, 'TAI_CHINH'), giao(26, 'BAO_HIEM'), giao(27, 'TAI_SAN')]);
console.log('Đã tạo dữ liệu thử.'); await close();
