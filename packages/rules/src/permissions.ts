/** Danh mục quyền và vai trò có sẵn. Quyền nằm trong mã nguồn vì chỉ mã nguồn mới biết quyền dùng ở đâu. */
export interface PermissionDef {
  label: string; hint?: string;
  /** Quyền quản trị: chỉ người đang có chính quyền này mới giao được cho người khác. */
  guarded?: true;
  /** Chỉ có nghĩa khi áp dụng toàn viện. */
  wholeOnly?: true;
}
export const PERMISSION_GROUPS = {
  'Lịch khám': {
    'duty.arrange': { label: 'Xếp người vào lịch khám' },
    'duty.run': { label: 'Lập tuần, mở phòng, công bố, chốt lịch', wholeOnly: true },
  },
  'Lịch học': {
    'away.edit': { label: 'Đăng ký lịch học cho người khác' },
  },
  'Chấm công': {
    'time.view': { label: 'Xem bảng chấm công' },
    'time.edit': { label: 'Chấm công' },
    'time.close': { label: 'Khoá, trả bảng chấm công', wholeOnly: true },
    'time.setup': { label: 'Ký hiệu, cột, ngày lễ', hint: 'Chấm được cả ngày cũ đã tự khoá', wholeOnly: true },
  },
  'Khuôn mặt': {
    'face.manage': { label: 'Xem, chụp lại, xoá khuôn mặt', hint: 'Dữ liệu nhạy cảm, mọi lần mở đều ghi nhật ký' },
  },
  'Tài sản': {
    'asset.view': { label: 'Xem tài sản' },
    'asset.edit': { label: 'Ghi sổ, lập chứng từ, in tem' },
    'asset.approve': { label: 'Duyệt chứng từ và biên bản kiểm kê' },
    'asset.count': { label: 'Quét kiểm kê' },
    'asset.finance': { label: 'Nguyên giá, hao mòn', wholeOnly: true },
    'asset.setup': { label: 'Sổ, nhóm, mẫu máy, vị trí', wholeOnly: true },
  },
  'Bảo hiểm y tế': {
    'claim.fix': { label: 'Sửa lỗi được giao cho mình' },
    'claim.run': { label: 'Đưa dữ liệu vào, giao lỗi, đối chiếu', wholeOnly: true },
    'icd.edit': { label: 'Sửa danh mục ICD-10', wholeOnly: true },
  },
  'Sửa hồ sơ bệnh án': {
    'record.view': { label: 'Xem phiếu của người khác' },
    'record.setup': { label: 'Quy trình và người ký', wholeOnly: true, guarded: true },
  },
  'Phẫu thuật, thủ thuật': {
    'pttt.view': { label: 'Xem phiếu, tổng hợp, danh mục, tỷ lệ', hint: 'Chỉ xem, không sửa. Theo khoa thì thấy phiếu của khoa mình và phiếu khoa mình phối hợp' },
    'pttt.entry': { label: 'Lập phiếu, nhập số liệu khoa', hint: 'Lập, sửa, hoàn tất, mở lại phiếu; nhập và xoá số liệu Excel. Đã duyệt thì không sửa được' },
    'pttt.review': { label: 'Duyệt hoặc trả lại', hint: 'Duyệt phiếu và số liệu khoa gửi, hoặc trả lại kèm lý do' },
    'pttt.pay': { label: 'Xem bảng chi toàn viện', hint: 'Tiền từng người, quỹ khoa của phần đã duyệt; tải Excel', wholeOnly: true },
    'pttt.close': { label: 'Chốt tháng', hint: 'Chốt rồi thì số tiền giữ nguyên dù sau này đổi giá hay tỷ lệ. Xem được bảng chi', wholeOnly: true },
    'pttt.reopen': { label: 'Mở lại tháng đã chốt', hint: 'Phải ghi lý do. Chỉ nên giao cho rất ít người', wholeOnly: true },
    'pttt.setup': { label: 'Sửa danh mục, giá, tỷ lệ chia', wholeOnly: true },
  },
  'Công việc': {
    'task.assign': { label: 'Giao việc, theo dõi việc của đơn vị' },
  },
  'Báo cáo tuần': {
    'report.view': { label: 'Xem báo cáo' },
    'report.enter': { label: 'Nhập báo cáo' },
    'report.close': { label: 'Chốt kỳ, mở lại', wholeOnly: true },
    'report.setup': { label: 'Mẫu báo cáo', wholeOnly: true },
  },
  'Quân số': {
    'headcount.enter': { label: 'Nhập quân số ngày' },
    'headcount.close': { label: 'Tổng hợp, chốt ngày', wholeOnly: true },
  },
  'Nhân viên khoa': {
    'staff.report': { label: 'Ghi chuyển khoa, nghỉ việc của khoa' },
    'staff.approve': { label: 'Duyệt, hoàn tác biến động nhân sự', wholeOnly: true },
  },
  'Nhân sự và tài khoản': {
    'people.view': { label: 'Xem hồ sơ nhân sự' },
    'people.edit': { label: 'Thêm, sửa hồ sơ, chuyển khoa', guarded: true },
    'people.account': { label: 'Mở, khoá tài khoản, cấp mật khẩu tạm', guarded: true },
    'people.grant': { label: 'Giao vai trò và quyền', guarded: true },
    'org.edit': { label: 'Đơn vị, chức danh, chức vụ', wholeOnly: true, guarded: true },
    'role.edit': { label: 'Sửa vai trò', wholeOnly: true, guarded: true },
  },
  'Hệ thống': {
    'print.setup': { label: 'Mẫu in', wholeOnly: true },
    'audit.view': { label: 'Xem nhật ký', guarded: true },
    'settings.edit': { label: 'Cấu hình', wholeOnly: true, guarded: true },
    'backup.run': { label: 'Sao lưu, tải về, phục hồi thử', wholeOnly: true, guarded: true },
    'backup.restore': { label: 'Phục hồi dữ liệu thật', wholeOnly: true, guarded: true },
  },
} as const satisfies Record<string, Record<string, PermissionDef>>;

type Groups = typeof PERMISSION_GROUPS;
type KeysOf<T> = T extends unknown ? keyof T : never;
export type Permission = KeysOf<Groups[keyof Groups]> & string;
export const PERMISSIONS = Object.assign({}, ...Object.values(PERMISSION_GROUPS)) as Record<Permission, PermissionDef>;
export const isPermission = (code: string): code is Permission => Object.hasOwn(PERMISSIONS, code);

export const SUPER_ADMIN = 'SUPER_ADMIN';
export type GrantScope = 'SELF' | 'HOME' | 'UNITS' | 'ALL';
export interface RoleDef { code: string; name: string; description: string; scope: GrantScope; permissions: Permission[] }
const allPermissions = Object.keys(PERMISSIONS) as Permission[];
/** Người có chức danh bác sĩ tự có các quyền này, không phải giao từng người. */
export const DOCTOR_PERMISSIONS: Permission[] = ['claim.fix'];
/** Mọi người đi làm đều có sẵn phần việc của nhân viên nên không có vai trò "Nhân viên" để giao. */
export const DEFAULT_ROLES: RoleDef[] = [
  { code: SUPER_ADMIN, name: 'Quản trị tối cao', description: 'Mọi việc, kể cả phục hồi dữ liệu', scope: 'ALL', permissions: allPermissions },
  { code: 'QUAN_TRI', name: 'Quản trị phần mềm', description: 'Nhân sự, tài khoản, danh mục, cấu hình, sao lưu', scope: 'ALL',
    permissions: ['people.view', 'people.edit', 'people.account', 'people.grant', 'org.edit', 'role.edit', 'face.manage', 'print.setup', 'audit.view', 'settings.edit', 'backup.run', 'record.setup', 'icd.edit', 'staff.report', 'staff.approve'] },
  { code: 'DIEU_HANH', name: 'Điều hành chuyên môn', description: 'Mọi phân hệ chuyên môn toàn viện, không quản trị tài khoản', scope: 'ALL',
    permissions: allPermissions.filter((p) => !/^(people|role|face|audit|settings|backup)\./.test(p)) },
  { code: 'BAN_GIAM_DOC', name: 'Ban Giám đốc', description: 'Xem toàn viện, duyệt tài sản, giao việc', scope: 'ALL',
    permissions: ['time.view', 'asset.view', 'asset.approve', 'record.view', 'task.assign', 'report.view', 'people.view'] },
  { code: 'KE_HOACH', name: 'Kế hoạch tổng hợp', description: 'Lập tuần khám, công bố, chốt; tổng hợp báo cáo và quân số', scope: 'ALL',
    permissions: ['duty.arrange', 'duty.run', 'away.edit', 'record.view', 'report.view', 'report.enter', 'report.close', 'report.setup', 'headcount.enter', 'headcount.close', 'people.view'] },
  { code: 'TRUONG_KHOA', name: 'Trưởng khoa', description: 'Xem mọi việc của khoa, giao việc, kiểm kê', scope: 'HOME',
    permissions: ['duty.arrange', 'away.edit', 'time.view', 'asset.view', 'asset.count', 'record.view', 'task.assign', 'report.view', 'report.enter', 'headcount.enter', 'people.view', 'staff.report'] },
  { code: 'THU_KY_KHOA', name: 'Thư ký khoa', description: 'Chấm công, lịch học, báo cáo tuần, quân số', scope: 'HOME',
    permissions: ['time.view', 'time.edit', 'away.edit', 'report.view', 'report.enter', 'headcount.enter', 'staff.report'] },
  { code: 'XEP_LICH', name: 'Xếp lịch khám', description: 'Xếp bác sĩ vào phòng khám, đăng ký lịch học', scope: 'HOME', permissions: ['duty.arrange', 'away.edit'] },
  { code: 'BAO_HIEM', name: 'Bảo hiểm y tế', description: 'Đợt giám định, giao lỗi, đối chiếu', scope: 'ALL', permissions: ['claim.fix', 'claim.run', 'icd.edit', 'record.view'] },
  { code: 'TAI_CHINH', name: 'Tài chính', description: 'Phần thanh toán của hồ sơ bệnh án, xem báo cáo', scope: 'ALL', permissions: ['record.view', 'report.view'] },
  { code: 'KE_TOAN_TAI_SAN', name: 'Kế toán tài sản', description: 'Nguyên giá, hao mòn, xem sổ tài sản', scope: 'ALL', permissions: ['asset.view', 'asset.finance'] },
  { code: 'TAI_SAN', name: 'Quản lý tài sản', description: 'Sổ tài sản, chứng từ, kiểm kê, bảo dưỡng', scope: 'ALL', permissions: ['asset.view', 'asset.edit', 'asset.approve', 'asset.count', 'asset.setup'] },
  { code: 'PTTT_KHOA', name: 'Phiếu PT/TT của khoa', description: 'Lập và hoàn tất phiếu phẫu thuật, thủ thuật của khoa', scope: 'HOME', permissions: ['pttt.view', 'pttt.entry'] },
  { code: 'PTTT_KHTH', name: 'Quản lý PT/TT', description: 'Xem phiếu toàn viện; danh mục kỹ thuật, giá, tỷ lệ chia', scope: 'ALL', permissions: ['pttt.view', 'pttt.setup'] },
];
