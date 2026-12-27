/** Đổi vai trò cũ sang vai trò mới, rồi so quyền từng người để không ai thiếu việc đang làm. */
import { DEFAULT_ROLES, DOCTOR_PERMISSIONS, PERMISSIONS, resolveAccess, type GrantScope, type Permission, type Reach } from '../../packages/rules/src/index.ts';
import type { Khach } from './chuyen.ts';

interface Giao { vaiTro?: string; quyen?: Permission; phamVi: GrantScope; lyDo?: string }
const le = (phamVi: GrantScope, lyDo: string, ...q: Permission[]): Giao[] => q.map((quyen) => ({ quyen, phamVi, lyDo }));
const vt = (vaiTro: string, phamVi: GrantScope = 'ALL'): Giao[] => [{ vaiTro, phamVi }];
/** Vai trò cũ không có ở đây thì công cụ dừng lại, không đoán. */
export const DOI_VAI_TRO: Record<string, Giao[]> = {
  SUPER_ADMIN: vt('SUPER_ADMIN'), ADMIN: vt('DIEU_HANH'), LANH_DAO: vt('BAN_GIAM_DOC'), KHTB: vt('KE_HOACH'), DIEU_PHOI_TRUC: le('ALL', 'Đang điều phối lịch khám ở bản cũ', 'duty.arrange', 'duty.run'), TAI_CHINH: vt('TAI_CHINH'), KE_TOAN_TAI_SAN: vt('KE_TOAN_TAI_SAN'),
  QL_TAI_SAN: [...vt('TAI_SAN'), ...le('ALL', 'Đang chạy hao mòn ở bản cũ', 'asset.finance')], BAO_HIEM: vt('BAO_HIEM'), BHYT: vt('BAO_HIEM'), TRUONG_KHOA: vt('TRUONG_KHOA', 'HOME'),
  NGUOI_XEP_LICH_TRUC_KHOA: vt('XEP_LICH', 'HOME'), NHAP_CHAM_CONG_TRUC_KHOA: vt('THU_KY_KHOA', 'HOME'), NHAP_BAO_CAO: vt('THU_KY_KHOA', 'HOME'),
  DANG_KY_LICH_HOC_CAN_BO_NHAN_VIEN: le('HOME', 'Đang khai lịch học cho khoa ở bản cũ', 'away.edit'), XEM_BAO_CAO: le('HOME', 'Đang xem báo cáo khoa ở bản cũ', 'report.view'), QUAN_LY_CONG_VIEC: le('HOME', 'Đang quản lý công việc khoa ở bản cũ', 'task.assign'),
  DIEU_PHOI_CHAM_CONG: le('ALL', 'Đang điều phối chấm công toàn viện ở bản cũ', 'time.view', 'time.edit'), DIEU_PHOI_NHAP_BAO_CAO: le('ALL', 'Đang điều phối báo cáo toàn viện ở bản cũ', 'report.view', 'report.enter', 'report.close'),
  QL_TAI_SAN_THEO_KHOA: [...vt('TAI_SAN', 'HOME'), ...le('ALL', 'Đang sửa danh mục và chạy hao mòn ở bản cũ', 'asset.setup', 'asset.finance')],
  // Ai cũng có sẵn, hoặc có theo chức danh bác sĩ.
  NHAP_LIEU: [], NHAN_VIEN_TRUC: [], BHYT_BS: [],
};
/** Bản cũ giao việc xếp lịch của khoa cho hầu hết bác sĩ. Bệnh viện chốt chỉ thư ký khoa giữ việc này, nên ai không có vai trò thư ký thì không mang sang. */
const XEP_LICH_CU = 'NGUOI_XEP_LICH_TRUC_KHOA', THU_KY_CU = ['NHAP_CHAM_CONG_TRUC_KHOA', 'NHAP_BAO_CAO'];
/** Quyền cũ tương ứng với việc nào ở bản mới. Quyền không nêu là việc ai cũng làm được, việc nằm trong quy trình ký, hoặc chức năng đã bỏ. */
export const DOI_QUYEN: Record<string, Permission> = {
  'duty.manage': 'duty.arrange', 'duty.swap.approve': 'duty.arrange', 'duty.manage-all': 'duty.run', 'duty.period.manage': 'duty.run', 'duty.catalog.manage': 'duty.run', 'duty.exception.resolve': 'duty.run', 'staff-learning.register': 'away.edit',
  'duty-attendance.view': 'time.view', 'duty-attendance.export': 'time.view', 'duty-attendance.update': 'time.edit', 'duty-attendance.catalog.manage': 'time.setup',
  'asset.view': 'asset.view', 'asset.create': 'asset.edit', 'asset.update': 'asset.edit', 'asset.delete': 'asset.edit', 'asset.import': 'asset.edit', 'asset.label.print': 'asset.edit', 'asset.transaction.create': 'asset.edit', 'asset.transaction.approve': 'asset.approve', 'asset.inventory.approve': 'asset.approve', 'asset.inventory.manage': 'asset.count', 'asset.inventory.scan': 'asset.count', 'asset.depreciation.run': 'asset.finance', 'asset.catalog.manage': 'asset.setup',
  'bhyt.doctor': 'claim.fix', 'bhyt.manage': 'claim.run', 'bhyt.assign': 'claim.run', 'bhyt.reconcile': 'claim.run', 'bhyt.icd10.manage': 'icd.edit', 'hsba.request.view-all': 'record.view', 'hsba.workflow.update': 'record.setup', 'task.manage': 'task.assign', 'task.assign': 'task.assign',
  'report.view.view': 'report.view', 'report.entry.view': 'report.view', 'report.entry.update': 'report.enter', 'report.snapshot.lock': 'report.close', 'report.snapshot.approve': 'report.close', 'report.template.update': 'report.setup', 'daily-strength.entry.edit': 'headcount.enter', 'daily-strength.day.confirm': 'headcount.close', 'daily-strength.summary.edit': 'headcount.close',
  'user.view': 'people.view', 'user.create': 'people.edit', 'user.update': 'people.edit', 'user.delete': 'people.edit', 'user.reset-password': 'people.account', 'user.assign-role': 'people.grant', 'role.update': 'role.edit', 'department.update': 'org.edit', 'job_title.update': 'org.edit',
  'print.template.update': 'print.setup', 'audit.log.view': 'audit.view', 'setting.update': 'settings.edit', 'backup.create': 'backup.run', 'backup.restore': 'backup.restore',
};
/** `rong`: việc được giữ phạm vi toàn viện vì bản cũ đang cho như vậy, nên xem lại. */
export interface SoQuyen { nguoi: number; ten: string; thieu: string[]; rong: string[]; them: string[] }
const noi = (r: Reach) => (r === 'ALL' ? 'toàn viện' : r.length ? `${r.length} khoa` : 'của mình');

export async function chuyenQuyen(cu: Khach, moi: Khach): Promise<{ giao: number; so: SoQuyen[]; thoiXepLich: string[] }> {
  const q = async <T>(k: Khach, sql: string) => (await k.query(sql)).rows as T[];
  const rieng = await q<{ n: number }>(cu, 'select ((select count(*) from user_permission_overrides) + (select count(*) from user_scope_overrides))::int as n');
  if (rieng[0]!.n) throw new Error('Bản cũ có quyền hoặc phạm vi đặt riêng cho từng người; cần thêm cách chuyển trước khi chạy');
  const nguoi = await q<{ id: number; ten: string; khoa: number | null; bs: boolean }>(moi, `select p.id, p.full_name as ten, p.unit_id as khoa, coalesce(c.flags->>'doctor', '') = 'true' as bs from people p left join catalog_items c on c.id = p.profession_id where p.deleted_at is null order by p.id`);
  const vai = await q<{ id: number; ma: string; pv: string; q: string[] | null }>(cu, `select ur.user_id as id, r.code as ma, r.data_scope as pv, (select json_agg(p.code) from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = r.id) as q from user_roles ur join roles r on r.id = ur.role_id where r.active order by r.id`);
  const themKhoa = await q<{ id: number; k: number }>(cu, 'select user_id as id, department_id as k from user_department_scopes');
  const vaiMoi = new Map((await q<{ id: number; code: string }>(moi, 'select id, code from roles')).map((r) => [r.code, r.id])), quyenCua = new Map(DEFAULT_ROLES.map((r) => [r.code, r.permissions as string[]]));
  const so: SoQuyen[] = [], thoiXepLich: string[] = []; let giao = 0;
  for (const p of nguoi) {
    const het = vai.filter((v) => v.id === p.id), cua = het.some((v) => THU_KY_CU.includes(v.ma)) ? het : het.filter((v) => v.ma !== XEP_LICH_CU); if (cua.length < het.length) thoiXepLich.push(p.ten);
    const khoa = [...new Set([...(p.khoa ? [p.khoa] : []), ...themKhoa.filter((x) => x.id === p.id).map((x) => x.k)])].sort((a, b) => a - b), nhieu = khoa.length > (p.khoa ? 1 : 0), moiGiao = new Map<string, Giao>();
    for (const v of cua) {
      const g = DOI_VAI_TRO[v.ma]; if (!g) throw new Error(`Chưa biết đổi vai trò cũ ${v.ma} thành gì`);
      for (const x of v.ma === 'BHYT_BS' && !p.bs ? le('SELF', 'Đang sửa lỗi BHYT của mình ở bản cũ, không có chức danh bác sĩ', 'claim.fix') : g) { const k = x.vaiTro ?? x.quyen!, cu0 = moiGiao.get(k); if (!cu0 || x.phamVi === 'ALL') moiGiao.set(k, x); }
    }
    // Quyền lẻ mà vai trò đã bao trùm thì bỏ cho gọn.
    for (const [k, x] of moiGiao) if (x.quyen && [...moiGiao.values()].some((y) => y.vaiTro && quyenCua.get(y.vaiTro)!.includes(x.quyen!) && (y.phamVi === 'ALL' || y.phamVi === x.phamVi))) moiGiao.delete(k);
    const quyen: { permissions: string[]; scope: GrantScope; unitIds: number[] }[] = [];
    const ghi = async (x: Giao, phamVi: GrantScope, ids: number[]) => {
      await moi.query(`insert into grants (person_id, role_id, permission, scope, unit_ids, reason) values ($1, $2, $3, $4, $5::int[], $6) on conflict (person_id, permission) where permission is not null do update set scope = excluded.scope, unit_ids = excluded.unit_ids, reason = excluded.reason`, [p.id, x.vaiTro ? vaiMoi.get(x.vaiTro) : null, x.quyen ?? null, phamVi, `{${ids.join(',')}}`, x.lyDo ?? 'Chuyển từ phần mềm cũ']);
      quyen.push({ permissions: x.vaiTro ? quyenCua.get(x.vaiTro)! : [x.quyen!], scope: phamVi, unitIds: ids }); giao++;
    };
    for (const x of moiGiao.values()) {
      const phamVi: GrantScope = x.phamVi === 'HOME' && nhieu ? 'UNITS' : x.phamVi;
      if (phamVi !== 'HOME' || p.khoa) await ghi(x, phamVi, phamVi === 'UNITS' ? khoa : []);
    }
    if (p.bs) quyen.push({ permissions: DOCTOR_PERMISSIONS, scope: 'SELF', unitIds: [] });
    let co = resolveAccess(quyen, p.khoa); const truoc = new Map<Permission, string>(), rongNhat = cua.some((v) => v.pv === 'ALL') ? 'ALL' : cua.some((v) => v.pv === 'DEPT') ? 'DEPT' : 'OWN';
    for (const v of cua) for (const c of v.q ?? []) { const m = DOI_QUYEN[c]; if (m) truoc.set(m, rongNhat); }
    const thieu: string[] = [], rong: string[] = [], them: string[] = [];
    // Bản cũ lấy phạm vi rộng nhất cho mọi việc. Giữ đúng phạm vi đó bằng quyền lẻ, kèm lý do, để bệnh viện xem lại sau.
    for (const [m, pv] of truoc) if (pv === 'ALL' && co[m] !== undefined && co[m] !== 'ALL' && m !== 'claim.fix') { await ghi({ quyen: m, phamVi: 'ALL', lyDo: 'Bản cũ đang cho toàn viện, cần xem lại' }, 'ALL', []); rong.push(PERMISSIONS[m].label); }
    co = resolveAccess(quyen, p.khoa);
    for (const [m, pv] of truoc) if (co[m] === undefined || (pv === 'ALL' && co[m] !== 'ALL' && m !== 'claim.fix')) thieu.push(PERMISSIONS[m].label);
    for (const [m, r] of Object.entries(co) as [Permission, Reach][]) if (!truoc.has(m)) them.push(`${PERMISSIONS[m].label} (${noi(r)})`);
    if (thieu.length || rong.length || them.length) so.push({ nguoi: p.id, ten: p.ten, thieu, rong, them });
  }
  return { giao, so, thoiXepLich };
}
