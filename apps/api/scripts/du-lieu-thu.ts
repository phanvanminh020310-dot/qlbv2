/** Tạo dữ liệu giả để chạy thử trên máy lập trình. Từ chối chạy với cơ sở dữ liệu thật. */
import bcrypt from 'bcryptjs';
import { addDays, addMonths, defaultLockAt, monday, monthDays, monthOf, today, weekday } from '@qlbs/rules';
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
// Lịch khám: tuần trước đã chốt, tuần này đã công bố, tuần sau còn nháp.
const phong = await db.insert(t.clinicRooms).values(Array.from({ length: 28 }, (_, i) => ({ code: `P${i + 1}`, name: `Phòng khám số ${i + 1}`, location: `Tầng ${1 + Math.floor(i / 10)}`, sortOrder: (i + 1) * 10 }))).returning();
const ca = await db.insert(t.dutyShifts).values([{ code: 'S', name: 'Ca sáng', startTime: '06:30', endTime: '11:30', sortOrder: 1 }, { code: 'C', name: 'Ca chiều', startTime: '13:30', endTime: '16:30', sortOrder: 2 }, { code: 'HC', name: 'Hành chính', startTime: '06:30', endTime: '16:30', span: 'WHOLE' as const, sortOrder: 3 }]).returning();
const bs = nguoi.filter((p) => p.professionId === cd[0]!.id && p.active), dau = monday(today());
for (const [k, state] of (['LOCKED', 'OPEN', 'DRAFT'] as const).entries()) {
  const start = addDays(dau, (k - 1) * 7), [w] = await db.insert(t.dutyWeeks).values({ startDay: start, state, lockAt: new Date(Date.parse(defaultLockAt(start)) + (k === 1 ? 8 * 86_400_000 : 0)), createdBy: nguoi[0]!.id }).returning();
  for (let d = 0; d < 7; d++) { const nghi = d === 6, day = addDays(start, d), dung = nghi ? phong.slice(0, 8) : phong.slice(0, 24);
    const o = await db.insert(t.dutyPosts).values(dung.flatMap((r, i) => (i % 3 === 0 ? [ca[2]!] : [ca[0]!, ca[1]!]).map((s) => ({ weekId: w!.id, day, roomId: r.id, shiftId: s.id })))).returning();
    const xep = o.flatMap((p) => { const i = phong.findIndex((r) => r.id === p.roomId); return (i + d + k) % 7 === 0 || (k === 2 && i > 9) ? [] : [{ postId: p.id, personId: bs[(i + d) % bs.length]!.id }]; }); if (xep.length) await db.insert(t.dutyAssignments).values(xep); }
}
await db.insert(t.absences).values(nguoi.slice(2, 30).map((p, i) => ({ personId: p.id, unitId: p.unitId, kind: (['STUDY', 'STUDY', 'LEAVE', 'SICK', 'TRIP'] as const)[i % 5]!, fromDay: addDays(dau, i % 6), toDay: addDays(dau, (i % 6) + (i % 5 === 2 ? 2 : 0)), part: (['MORNING', 'DAY', 'DAY', 'DAY', 'DAY'] as const)[i % 5]!, note: i % 5 === 0 ? 'Học buổi sáng' : '', state: i === 7 ? 'WAIT' as const : 'OK' as const, createdBy: p.id })));
await db.insert(t.notices).values([{ personId: nguoi[0]!.id, area: 'duty', title: 'Chờ duyệt: nhường ca', body: 'P3 ca sáng', link: '/lich-kham/doi-lich', urgent: true }, { personId: nguoi[0]!.id, area: 'duty', title: 'Đã có lịch khám tuần này', body: 'Bạn có 4 ca khám.', link: `/lich-kham?tuan=${dau}` }]);
// Chấm công: tháng trước và tháng này, đủ loại ký hiệu và cột nhiều tầng.
type Ma = [string, string, string, number, 'NONE' | 'DUTY' | 'EXTRA' | 'REST', boolean, string, ('LEAVE' | 'SICK' | 'STUDY' | 'TRIP')?];
const ma: Ma[] = [['T', 'Trực', 'Trực', 1, 'DUTY', false, '#2747c7'], ['NB', 'Nghỉ bù trực', 'Trực', 1, 'REST', false, '#0f8a6a'], ['NB2', 'Nghỉ bù trực nửa ngày', 'Trực', 0.5, 'REST', false, '#4aa88e'], ['TC', 'Tăng cường', 'Tăng cường', 1, 'EXTRA', false, '#7a3fc0'], ['TC2', 'Tăng cường nửa ngày', 'Tăng cường', 0.5, 'EXTRA', false, '#a87bd8'], ['CT', 'Công tác', 'Khác', 1, 'NONE', false, '#1c84a8', 'TRIP'], ['H', 'Đi học', 'Khác', 1, 'NONE', false, '#a86a12', 'STUDY'], ['H2', 'Đi học nửa ngày', 'Khác', 0.5, 'NONE', false, '#c99548', 'STUDY'], ['P', 'Nghỉ phép', 'Nghỉ', 1, 'NONE', true, '#c23b5c', 'LEAVE'], ['O', 'Nghỉ ốm', 'Nghỉ', 1, 'NONE', true, '#d2691e', 'SICK'], ['TS', 'Thai sản', 'Nghỉ', 1, 'NONE', true, '#b04a9a'], ['NK', 'Nghỉ khác', 'Nghỉ', 1, 'NONE', true, '#6b7280'], ['NK2', 'Nghỉ khác nửa ngày', 'Nghỉ', 0.5, 'NONE', true, '#9aa1ad']];
const kh = new Map((await db.insert(t.timeCodes).values(ma.map(([code, name, groupName, value, role, cutsWorkday, color, away], i) => ({ code, name, groupName, value, role, cutsWorkday, color, away: away ?? null, sortOrder: (i + 1) * 10 }))).returning()).map((c) => [c.code, c.id]));
const cot = async (parentId: number | null, sortOrder: number, name: string, key = '', formula = '', kind: t.TimeColumnKind = key ? (formula ? 'FORMULA' : 'NUMBER') : 'GROUP') => (await db.insert(t.timeColumns).values({ parentId, sortOrder, name, key, formula, kind }).returning())[0]!.id;
const xet = await cot(null, 10, 'Khoa xét ngày công'), truc = await cot(null, 20, 'Trực theo quy định'), tang = await cot(null, 30, 'Tăng cường');
await cot(xet, 1, 'Ngày công', 'NGAY_CONG', '[SYS_NGAY_CONG]'); for (const [i, l] of ['A', 'B', 'C'].entries()) await cot(xet, 2 + i, `Công ${l}`, `CONG_${l}`); await cot(xet, 9, 'Nhận xét của khoa', 'NHAN_XET_KHOA', '', 'TEXT');
for (const [i, [ten, m]] of ([['Ngày thường', 'NGAY_THUONG'], ['Ngày nghỉ', 'NGAY_NGHI'], ['Ngày lễ', 'NGAY_LE']] as const).entries()) { const g = await cot(truc, i, ten); await cot(g, 1, 'Trực', `TRUC_${m}`, `[SYS_TRUC_${m}]`); await cot(g, 2, 'Nghỉ bù', `NGHI_TRUC_${m}`, `[SYS_NGHI_BU_TRUC_${m}]`); await cot(g, 3, 'Làm thêm', `LAM_THEM_${m}`, `[SYS_LAM_THEM_${m}]`); await cot(tang, i, ten, `TANG_CUONG_${m}`, `[SYS_TANG_CUONG_${m}]`); }
await db.insert(t.timeChecks).values({ name: 'Đủ ngày công', expression: '[CONG_A] + [CONG_B] + [CONG_C] == [NGAY_CONG]', message: 'Công A, B, C cộng lại chưa bằng ngày công' });
const nay = today(), thang = monthOf(nay), cham: (typeof t.timeMarks.$inferInsert)[] = [], ngay = [...monthDays(addMonths(thang, -1)), ...monthDays(thang).filter((d) => d <= nay)];
for (const [i, p] of nguoi.entries()) { if (!p.active || i % 9 === 8) continue; for (const [k, day] of ngay.entries()) { const them = (c: string) => cham.push({ personId: p.id, day, codeId: kh.get(c)!, unitId: p.unitId!, by: nguoi[i % 9]!.id }), wd = weekday(day), n = (k + i * 3) % 11; if (n === 0) them('T'); else if (n === 1 && wd < 6 && monthOf(ngay[k - 1] ?? day) === monthOf(day)) them('NB'); else if (n === 6 && i % 5 === 1 && wd < 6) them('P'); else if (n === 4 && i % 7 === 2) them('TC'); else if (n === 5 && i % 6 === 3 && wd < 6) them('H2'); } }
await db.insert(t.timeMarks).values(cham); await db.insert(t.timeNotes).values(nguoi.slice(0, 20).filter((p) => p.active).map((p, i) => ({ personId: p.id, unitId: p.unitId!, day: `${thang}-0${(i % 8) + 1}`, note: ['Đổi trực với đồng nghiệp', 'Đi muộn, có báo', 'Tăng cường khoa khác'][i % 3]! })));
await db.insert(t.calendarDays).values({ day: `${thang}-22`, kind: 'HOLIDAY', name: 'Ngày truyền thống' });
console.log('Đã tạo dữ liệu thử.'); await close();
