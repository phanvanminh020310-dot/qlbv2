/** Danh sách bảng được chuyển, theo thứ tự phụ thuộc. Thêm phân hệ mới thì thêm bảng vào đây. */
export interface Bang { ten: string; khoa: string[]; loc?: string }
export const BANG: Bang[] = [
  { ten: 'departments', khoa: ['id'] },
  { ten: 'job_titles', khoa: ['id'] },
  { ten: 'employee_types', khoa: ['id'] },
  { ten: 'management_positions', khoa: ['id'] },
  { ten: 'users', khoa: ['id'] },
  { ten: 'roles', khoa: ['id'] },
  { ten: 'permissions', khoa: ['id'] },
  { ten: 'role_permissions', khoa: ['role_id', 'permission_id'] },
  { ten: 'user_roles', khoa: ['user_id', 'role_id'] },
  { ten: 'user_department_scopes', khoa: ['user_id', 'department_id'] },
  { ten: 'user_permission_overrides', khoa: ['id'] },
  { ten: 'user_scope_overrides', khoa: ['id'] },
  { ten: 'user_management_positions', khoa: ['user_id', 'management_position_id'] },
  // Chỉ mang cấu hình nhận diện bệnh viện; cấu hình khác chuyển cùng phân hệ dùng đến nó.
  { ten: 'settings', khoa: ['key'], loc: "key like 'hospital.%' or key like 'app.brand%'" },
];
/** Đặt khoá này trong bảng settings của bản mới khi đã dùng thật: công cụ sẽ từ chối ghi đè. */
export const KHOA_VAN_HANH = 'he_thong.da_van_hanh';
