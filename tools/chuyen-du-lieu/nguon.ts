/**
 * Mỗi bước lấy dữ liệu từ bản cũ bằng một câu truy vấn trả về đúng các cột của bảng mới.
 * Thêm phân hệ mới thì thêm bước vào đây; `cu` là các bảng bản cũ cần chép sang bản sao.
 */
export interface Buoc { bang: string; cu: string[]; lay: string; so?: string }

/** Danh mục nay chung một bảng nên mã số được dời theo loại để không trùng. */
export const DOI = { chucVu: 10_000, loaiNhanVien: 20_000, ngoaiDanhMuc: 30_000 };
const khopChucDanh = `(lower(btrim(j.name)) = lower(btrim(u.title)) or lower(btrim(j.code)) = lower(btrim(u.title)))`;
const LA = `select ${DOI.ngoaiDanhMuc} + dense_rank() over (order by lower(btrim(u.title))) as id, u.id as uid, btrim(u.title) as ten from users u where btrim(u.title) <> '' and not exists (select 1 from job_titles j where ${khopChucDanh})`;
const KHU = `case a.module when 'DUTY' then 'duty' when 'DUTY_ATTENDANCE' then 'time' when 'STAFF_LEARNING' then 'away' when 'KIOSK' then 'kiosk' when 'ASSET' then 'asset' when 'HSBA' then 'record' when 'BHYT' then 'claim' when 'TASK' then 'task'
  when 'REPORT' then 'report' when 'PRINT' then 'print' when 'DAILY_STRENGTH' then 'headcount' when 'AUTH' then 'account' when 'ADMIN' then case when a.entity in ('user', 'users') then 'people' else 'org' end else 'system' end`;

export const BUOC: Buoc[] = [
  { bang: 'units', cu: ['departments'], lay: 'select id, code, name, short_name, kind, parent_id, head_name, phone, email, note, sort_order, active, created_at, updated_at, deleted_at from departments' },
  { bang: 'catalog_items', cu: ['job_titles', 'management_positions', 'employee_types', 'users'], lay: `
    select id, 'PROFESSION' as kind, code, name, note, case when lower(normalize(name, NFC)) ~ '^bác s[ĩỹ]' then '{"doctor": true}'::jsonb else '{}'::jsonb end as flags, sort_order, active, created_at, updated_at from job_titles
    union all select id + ${DOI.chucVu}, 'POSITION', code, name, note, '{}'::jsonb, sort_order, active, created_at, updated_at from management_positions
    union all select id + ${DOI.loaiNhanVien}, 'EMPLOYEE_TYPE', code, name, note, '{}'::jsonb, sort_order, active, created_at, updated_at from employee_types
    union all select id, 'PROFESSION', 'CU' || (id - ${DOI.ngoaiDanhMuc}), min(ten), 'Có trong hồ sơ cũ nhưng không có trong danh mục', '{}'::jsonb, 900, false, timestamptz '2026-01-01 00:00+07', timestamptz '2026-01-01 00:00+07' from (${LA}) la group by id` },
  { bang: 'people', cu: ['users'], lay: `
    select u.id, u.manv as staff_code, u.full_name, coalesce((select min(j.id) from job_titles j where ${khopChucDanh}), (select la.id from (${LA}) la where la.uid = u.id))::int as profession_id,
      u.employee_type_id + ${DOI.loaiNhanVien} as employee_type_id, u.department_id as unit_id, u.phone, u.email, u.note, u.active, u.created_at, u.updated_at, u.deleted_at from users u` },
  { bang: 'person_units', cu: ['duty_attendance_department_assignments'], lay: 'select user_id as person_id, effective_from as from_day, department_id as unit_id, created_by, created_at from duty_attendance_department_assignments' },
  { bang: 'person_positions', cu: ['user_management_positions'], lay: `select user_id as person_id, management_position_id + ${DOI.chucVu} as position_id from user_management_positions` },
  // Người đã xoá không còn tài khoản. Ai từng được bản cũ đánh dấu phải đổi mật khẩu thì chỉ nhắc, chưa bắt.
  { bang: 'accounts', cu: ['users'], lay: `
    select id as person_id, username, password_hash, case when must_change_password then 'ADVISED' else 'NONE' end as password_change, active, 0 as failed_count, null::timestamptz as locked_until, last_login_at as last_sign_in_at,
      telegram_chat_id, task_digest_enabled as task_digest, created_at, updated_at from users where deleted_at is null` },
  { bang: 'sign_ins', cu: ['login_logs'], lay: 'select id, created_at as at, user_id as person_id, username, success as ok, reason, ip, user_agent as device from login_logs' },
  { bang: 'activities', cu: ['audit_logs'], lay: `
    select a.id, a.created_at as at, a.user_id as actor_id, coalesce(nullif(a.full_name, ''), a.username) as actor_name, a.department_id as unit_id, ${KHU} as area, case a.entity when 'user' then 'person' when 'users' then 'person' when 'department' then 'unit' else a.entity end as entity,
      a.entity_id, a.action, a.description as summary, a.before_data as before, a.after_data as after, a.ip, a.user_agent as device, 'audit_logs' as origin from audit_logs a` },
  // Chỉ mang cấu hình bản mới có dùng; cấu hình khác chuyển cùng phân hệ dùng đến nó.
  { bang: 'settings', cu: ['settings'], lay: `select key, value, updated_by, updated_at from settings where key like 'hospital.%' or key like 'app.brand%' or key in ('system.passwordMinLength', 'system.sessionHours', 'backup.keepCount', 'backup.keepDaily', 'backup.keepWeekly', 'backup.keepMonthly')` },
];
/** Bảng cũ cần chép sang bản sao: của các bước trên, của phần quyền và khuôn mặt. */
export const BANG_CU = [...new Set([...BUOC.flatMap((b) => b.cu), 'roles', 'user_roles', 'permissions', 'role_permissions', 'user_department_scopes', 'user_permission_overrides', 'user_scope_overrides', 'user_biometrics'])];
/** Đặt khoá này trong bảng settings của bản mới khi đã dùng thật: công cụ sẽ từ chối ghi đè. */
export const KHOA_VAN_HANH = 'he_thong.da_van_hanh';
