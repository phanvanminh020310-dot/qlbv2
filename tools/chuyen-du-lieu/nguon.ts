/**
 * Mỗi bước lấy dữ liệu từ bản cũ bằng một câu truy vấn trả về đúng các cột của bảng mới.
 * Thêm phân hệ mới thì thêm bước vào đây; `cu` là các bảng bản cũ cần chép sang bản sao.
 */
/** `chan`: câu đếm những dòng bản mới không chứa được; khác 0 thì dừng, không tự bỏ dữ liệu. */
export interface Buoc { bang: string; cu: string[]; lay: string; chan?: { lay: string; loi: string } }

/** Danh mục nay chung một bảng nên mã số được dời theo loại để không trùng. */
export const DOI = { chucVu: 10_000, loaiNhanVien: 20_000, ngoaiDanhMuc: 30_000, nhomCot: 1_000 };
const khopChucDanh = `(lower(btrim(j.name)) = lower(btrim(u.title)) or lower(btrim(j.code)) = lower(btrim(u.title)))`;
const LA = `select ${DOI.ngoaiDanhMuc} + dense_rank() over (order by lower(btrim(u.title))) as id, u.id as uid, btrim(u.title) as ten from users u where btrim(u.title) <> '' and not exists (select 1 from job_titles j where ${khopChucDanh})`;
const KHU = `case a.module when 'DUTY' then 'duty' when 'DUTY_ATTENDANCE' then 'time' when 'STAFF_LEARNING' then 'away' when 'KIOSK' then 'kiosk' when 'ASSET' then 'asset' when 'HSBA' then 'record' when 'BHYT' then 'claim' when 'TASK' then 'task'
  when 'REPORT' then 'report' when 'PRINT' then 'print' when 'DAILY_STRENGTH' then 'headcount' when 'AUTH' then 'account' when 'ADMIN' then case when a.entity in ('user', 'users') then 'people' else 'org' end else 'system' end`;

const CA = `coalesce(d.detail->>'room', '') || ' ' || coalesce(d.detail->>'shift', '') || coalesce(' ngày ' || to_char((d.detail->>'date')::date, 'DD/MM'), '')`;
/** Nhật ký lịch khám cũ chỉ lưu mã; ở đây viết thành câu đọc được. */
const CAU_LICH = `case d.action when 'ASSIGN' then 'Xếp ' || coalesce(n.full_name, '') || ' (' || ${CA} || ')' when 'UNASSIGN' then 'Bỏ ' || coalesce(n.full_name, '') || ' (' || ${CA} || ')' when 'SELF_REGISTER' then coalesce(n.full_name, '') || ' tự nhận ' || ${CA}
  when 'SELF_UNREGISTER' then coalesce(n.full_name, '') || ' tự bỏ ' || ${CA} when 'OVERRIDE' then 'Điều chỉnh ' || ${CA} || ': bỏ ' || coalesce(nullif(d.detail->>'removedName', ''), 'không ai') || ', thêm ' || coalesce(nullif(d.detail->>'addedName', ''), 'không ai')
  when 'DEPARTMENT_CHANGE_REQUEST' then 'Xin đổi người ' || ${CA} || ': ' || coalesce(d.detail->'outgoing'->>'name', '') || ' sang ' || coalesce(d.detail->'replacement'->>'name', '') when 'EXCEPTION' then 'Duyệt đổi người sau khi chốt' when 'REQUEST_REJECTED' then 'Không duyệt yêu cầu đổi người'
  when 'PERIOD_CREATE' then 'Lập lịch khám' when 'PERIOD_UPDATE' then 'Sửa thông tin tuần' when 'PERIOD_DELETE' then 'Xoá lịch khám ' || coalesce(d.detail->>'startDate', '') || ' đến ' || coalesce(d.detail->>'endDate', '') when 'PUBLISH' then 'Công bố lịch khám' when 'LOCK' then 'Chốt lịch khám' when 'UNLOCK' then 'Mở chốt lịch khám'
  when 'SLOTS_GENERATE' then 'Mở ' || coalesce(d.detail->>'created', '0') || ' ô khám' when 'SLOT_CREATE' then 'Mở ' || ${CA} when 'SLOT_DELETE' then 'Đóng ' || ${CA} when 'EXPORT' then 'Xuất lịch khám' when 'ABSENCE_REQUEST' then 'Xin vắng mặt' when 'ABSENCE_APPROVE' then 'Duyệt vắng mặt' when 'ABSENCE_REPLACE' then 'Xếp người thay khi vắng mặt' else d.action end`;
const BUOI = `case when l.note ~* 'sáng' then 'MORNING' when l.note ~* 'chiều' then 'AFTERNOON' when l.note ~* 'tối' then 'EVENING' else 'DAY' end`;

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
  { bang: 'activities', cu: ['audit_logs', 'duty_logs', 'users'], lay: `
    select a.id, a.created_at as at, a.user_id as actor_id, coalesce(nullif(a.full_name, ''), a.username) as actor_name, a.department_id as unit_id, ${KHU} as area, case a.entity when 'user' then 'person' when 'users' then 'person' when 'department' then 'unit' else a.entity end as entity,
      a.entity_id, a.action, a.description as summary, a.before_data as before, a.after_data as after, a.ip, a.user_agent as device, 'audit_logs' as origin from audit_logs a
    union all select (select coalesce(max(id), 0) from audit_logs) + d.id, d.created_at, d.actor_id, coalesce(k.full_name, ''), k.department_id, 'duty', 'duty_week', coalesce(d.period_id::text, ''), d.action, ${CAU_LICH} || case when d.reason <> '' then '. Lý do: ' || d.reason else '' end, null::jsonb, d.detail, '', '', 'duty_logs'
      from duty_logs d left join users k on k.id = d.actor_id left join users n on n.id = d.user_id` },
  // Chỉ mang cấu hình bản mới có dùng; cấu hình khác chuyển cùng phân hệ dùng đến nó. Chấm công: mục chưa đặt thì ghi rõ mặc định của bản cũ, vì mặc định bản mới khác.
  { bang: 'settings', cu: ['settings', 'duty_attendance_sections'], lay: `
    select m.moi as key, case m.moi when 'time.order' then case when s.value = '"PROFESSIONAL"'::jsonb then '"PROFESSION"'::jsonb else '"POSITION"'::jsonb end else coalesce(s.value, m.mac_dinh) end as value, s.updated_by, coalesce(s.updated_at, timestamptz '2026-01-01 00:00+07') as updated_at
      from (values ('time.lock', 'dutyAttendance.lockPolicy', '"DAILY"'::jsonb), ('time.order', 'dutyAttendance.staffOrderMode', null), ('time.restExpiry', 'dutyAttendance.restExpiry', '"MONTH_BRIDGE"'), ('time.showType', 'dutyAttendance.showEmployeeType', 'true')) m(moi, cu, mac_dinh) left join settings s on s.key = m.cu
    union all select 'time.countTitle', to_jsonb(case when bool_or(active) then min(name) filter (where active) else '' end), null, max(updated_at) from duty_attendance_sections where kind = 'SYMBOLS' having count(*) > 0
    union all select key, value, updated_by, updated_at from settings where value <> '""'::jsonb and (key like 'hospital.%' or key like 'app.brand%' or key like 'print.dutySchedule%' or key in ('system.passwordMinLength', 'system.sessionHours', 'backup.keepCount', 'backup.keepDaily', 'backup.keepWeekly', 'backup.keepMonthly'))` },

  // Lịch khám
  { bang: 'clinic_rooms', cu: ['duty_rooms'], lay: 'select id, code, name, department_id as unit_id, location, note, sort_order, active, created_at, updated_at from duty_rooms' },
  { bang: 'duty_shifts', cu: ['duty_shift_types'], lay: `select id, code, name, start_time, end_time, case schedule_mode when 'CA_NGAY' then 'WHOLE' when 'DOC_LAP' then 'FREE' else 'HALF' end as span, is_night as night, color, note, sort_order, active, created_at, updated_at from duty_shift_types`,
    chan: { lay: 'select 1 from duty_shift_types where crosses_midnight <> (end_time <= start_time)', loi: 'ca khám ghi qua đêm không khớp với giờ' } },
  { bang: 'duty_weeks', cu: ['duty_periods'], lay: `select id, start_date as start_day, case status when 'NHAP' then 'DRAFT' when 'CONG_BO' then 'OPEN' else 'LOCKED' end as state, lock_at, published_at as opened_at, locked_at, note, created_by, created_at, updated_at from duty_periods`,
    chan: { lay: 'select 1 from duty_periods where extract(isodow from start_date) <> 1 or end_date - start_date <> 6', loi: 'kỳ lịch không trọn một tuần từ Thứ Hai đến Chủ nhật' } },
  { bang: 'duty_posts', cu: ['duty_slots', 'duty_roles'], lay: 'select id, period_id as week_id, duty_date as day, room_id, shift_id, required_count as need, note from duty_slots',
    chan: { lay: `select 1 from duty_slots s join duty_roles r on r.id = s.role_id where lower(normalize(r.required_title, NFC)) !~ '^bác s[ĩỹ]'`, loi: 'ô lịch dành cho người không phải bác sĩ' } },
  { bang: 'duty_assignments', cu: ['duty_assignments'], lay: `select id, slot_id as post_id, user_id as person_id, case source when 'DANG_KY' then 'SELF' when 'NHUONG' then 'SWAP' when 'DOI' then 'SWAP' when 'NGOAI_LE' then 'REPLACED' when 'DIEU_CHINH' then 'ADJUSTED' else 'ARRANGED' end as source, note, created_by, created_at from duty_assignments` },
  { bang: 'duty_changes', cu: ['duty_requests'], lay: `select id, period_id as week_id, slot_id as post_id, case type when 'NHUONG' then 'GIVE' when 'DOI' then 'SWAP' else 'REPLACE' end as kind, case status when 'CHO_NGUOI_NHAN' then 'PEER' when 'CHO_DUYET' then 'REVIEW' when 'DA_DUYET' then 'DONE' when 'TU_CHOI' then 'REJECTED' else 'CANCELLED' end as state,
      requester_id as asker_id, case when type = 'NGOAI_LE' then coalesce(target_user_id, requester_id) else requester_id end as out_id, case when type = 'NGOAI_LE' then replacement_user_id else target_user_id end as in_id, target_slot_id as other_post_id, urgent, reason, response_note as answer, target_responded_at as peer_at, resolved_by as decided_by, resolved_at as decided_at, created_at, updated_at from duty_requests` },
  { bang: 'room_visits', cu: ['duty_attendance', 'duty_slots', 'duty_rooms'], lay: `select (row_number() over (order by v.checkin_time, v.id))::int as id, v.user_id as person_id, s.id as post_id, r.id as room_id, v.room_code, v.shift_code, v.full_name as person_name, v.checkin_time as arrived_at, v.checkout_time as left_at,
      case v.method when 'IT_EMERGENCY_PIN' then 'PIN' else 'FACE' end as method, v.status = 'LATE' as late, v.confidence_score as score, coalesce(v.device_info, '') as device, v.id as origin from duty_attendance v left join duty_slots s on s.id = v.slot_id left join duty_rooms r on r.id = v.room_id`,
    chan: { lay: `select 1 from duty_attendance where method not in ('IT_EMERGENCY_PIN', 'AI_FACIAL_BIOMETRICS')`, loi: 'lượt nhận phòng bằng cách lạ' } },
  // Nghỉ phép, đơn xin nghỉ và lịch học nay chung một bảng. Đơn đã duyệt thì đã có dòng nghỉ tương ứng.
  { bang: 'absences', cu: ['duty_absences', 'duty_absence_requests', 'staff_learning_registrations', 'users'], lay: `select (row_number() over (order by x.created_at, x.origin))::int as id, x.* from (
      select a.user_id as person_id, u.department_id as unit_id, 'LEAVE' as kind, a.start_date as from_day, a.end_date as to_day, 'DAY' as part, concat_ws('. ', nullif(a.reason, ''), nullif(a.note, '')) as note, 'OK' as state, '' as answer, null::int as decided_by, null::timestamptz as decided_at, a.created_by, a.created_at, a.created_at as updated_at, 'duty_absences:' || a.id as origin from duty_absences a join users u on u.id = a.user_id
      union all select q.user_id, u.department_id, 'LEAVE', q.start_date, q.end_date, 'DAY', concat_ws('. ', nullif(q.reason, ''), nullif(q.note, '')), case q.status when 'CHO_DUYET' then 'WAIT' when 'TU_CHOI' then 'REJECTED' else 'CANCELLED' end, q.response_note, q.resolved_by, q.resolved_at, q.created_by, q.created_at, coalesce(q.resolved_at, q.created_at), 'duty_absence_requests:' || q.id from duty_absence_requests q join users u on u.id = q.user_id where q.approved_absence_id is null
      union all select l.user_id, l.department_id, 'STUDY', l.study_date, l.study_date, ${BUOI}, l.note, 'OK', '', null, null, null, l.created_at, l.updated_at, 'staff_learning_registrations:' || l.id from staff_learning_registrations l) x` },
  { bang: 'calendar_days', cu: ['duty_closed_days', 'duty_attendance_holidays', 'duty_attendance_workday_overrides'], lay: `select (row_number() over (order by x.day, x.kind))::int as id, x.* from (
      select date as day, 'CLINIC_CLOSED' as kind, name, note, '' as rule_key, null::int as created_by, created_at from duty_closed_days
      union all select holiday_date, 'HOLIDAY', name, note, case when source = 'HOSPITAL' then '' else coalesce(nullif(rule_key, ''), 'LICH_MAU') end, created_by, created_at from duty_attendance_holidays
      union all select work_date, 'WORKDAY', name, note, case when source = 'HOSPITAL' then '' else coalesce(nullif(rule_key, ''), 'LICH_MAU') end, created_by, created_at from duty_attendance_workday_overrides) x` },

  // Chấm công. Ký hiệu từng ngày lấy ở bảng nhiều ký hiệu; bảng một ký hiệu của bản cũ chỉ là bản sao để tương thích.
  { bang: 'time_codes', cu: ['duty_attendance_codes', 'duty_attendance_code_groups'], lay: `select c.id, c.code, c.name, coalesce((select g.name from duty_attendance_code_groups g where g.code = c."group"), '') as group_name, c.color, c.count_value as value, case c.calculation_role when 'REINFORCEMENT' then 'EXTRA' else c.calculation_role end as role,
      c.deducts_workday as cuts_workday, case c.code when 'P' then 'LEAVE' when 'O' then 'SICK' when 'CT' then 'TRIP' end as away, c.note, c.sort_order, c.active, c.created_at, c.updated_at from duty_attendance_codes c`,
    chan: { lay: `select 1 from duty_attendance_codes where code <> upper(code) or calculation_role not in ('NONE', 'DUTY', 'REINFORCEMENT', 'REST')`, loi: 'ký hiệu viết thường hoặc có vai trò lạ' } },
  { bang: 'time_marks', cu: ['duty_attendance_entry_codes', 'duty_attendance_entries'], lay: 'select user_id as person_id, work_date as day, code_id, department_id as unit_id, updated_by as by, updated_at as at from duty_attendance_entry_codes',
    chan: { lay: 'select 1 from duty_attendance_entries e where not exists (select 1 from duty_attendance_entry_codes c where c.user_id = e.user_id and c.work_date = e.work_date and c.code_id = e.code_id)', loi: 'ngày công chỉ có ở bảng một ký hiệu' } },
  { bang: 'time_notes', cu: ['duty_attendance_daily_notes', 'duty_attendance_entries'], lay: `select user_id as person_id, work_date as day, department_id as unit_id, note, updated_by as by, updated_at as at from duty_attendance_daily_notes where btrim(note) <> ''`,
    chan: { lay: `select 1 from duty_attendance_entries e where btrim(e.note) <> '' and not exists (select 1 from duty_attendance_daily_notes n where n.user_id = e.user_id and n.work_date = e.work_date and btrim(n.note) = btrim(e.note))`, loi: 'ghi chú chỉ có ở bảng một ký hiệu' } },
  // Nhóm tiêu đề và cột nay cùng một cây, nên mã số nhóm được dời đi.
  { bang: 'time_columns', cu: ['duty_attendance_columns', 'duty_attendance_column_groups', 'duty_attendance_sections'], lay: `
    select id + ${DOI.nhomCot} as id, 'GROUP' as kind, parent_id + ${DOI.nhomCot} as parent_id, '' as key, name, '' as formula, color, sort_order, active, created_at, updated_at from duty_attendance_column_groups
    union all select id, case when column_type = 'FORMULA' then 'FORMULA' else data_type end, group_id + ${DOI.nhomCot}, key, name, case when column_type = 'FORMULA' then formula else '' end, '', sort_order, active, created_at, updated_at from duty_attendance_columns`,
    chan: { lay: `select 1 from (select section_id from duty_attendance_columns union all select section_id from duty_attendance_column_groups) c join duty_attendance_sections s on s.id = c.section_id where s.kind <> 'REPORT' or not s.active or (select count(*) from duty_attendance_sections where kind = 'REPORT') > 1 union all select 1 from duty_attendance_columns where id >= ${DOI.nhomCot}`, loi: 'cột nằm ngoài phần Báo cáo' } },
  { bang: 'time_values', cu: ['duty_attendance_manual_values'], lay: `select department_id as unit_id, month, user_id as person_id, column_id, value, updated_by as by, updated_at as at from duty_attendance_manual_values where btrim(value) <> ''` },
  { bang: 'time_checks', cu: ['duty_attendance_validations'], lay: 'select id, name, expression, message, active, created_at, updated_at from duty_attendance_validations' },
];
/** Bảng cũ cần chép sang bản sao: của các bước trên, của phần quyền và khuôn mặt. */
export const BANG_CU = [...new Set([...BUOC.flatMap((b) => b.cu), 'roles', 'user_roles', 'permissions', 'role_permissions', 'user_department_scopes', 'user_permission_overrides', 'user_scope_overrides', 'user_biometrics'])];
/** Đặt khoá này trong bảng settings của bản mới khi đã dùng thật: công cụ sẽ từ chối ghi đè. */
export const KHOA_VAN_HANH = 'he_thong.da_van_hanh';
