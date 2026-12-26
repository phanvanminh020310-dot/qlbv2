/**
 * Bảng nền: khoa phòng, người dùng, phân quyền, cấu hình, nhật ký.
 * Tên bảng và cột giữ như phần mềm cũ để chuyển dữ liệu không phải dịch nghĩa.
 */
import { boolean, date, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { DataScope } from '@qlbs/contracts';

export const departments = pgTable(
  'departments',
  {
    id: serial('id').primaryKey(),
    /** Mã đơn vị (duy nhất) — dùng trong báo cáo, xuất/nhập dữ liệu */
    code: text('code').notNull(),
    name: text('name').notNull(),
    shortName: text('short_name').default('').notNull(),
    /** Tên bệnh viện hiển thị trên báo cáo/bản in của đơn vị này */
    hospital: text('hospital').default('').notNull(),
    /** Mã báo cáo mặc định (B4, B5…) — cấu hình được */
    reportCode: text('report_code').default('B4').notNull(),
    /** Cấp trên (tự tham chiếu) — null = đơn vị gốc */
    parentId: integer('parent_id'),
    /** Cấp: 1=Viện, 2=Khối, 3=Khoa, 4=Phòng/Tổ… */
    level: integer('level').default(1).notNull(),
    /** Đường dẫn phân cấp, ví dụ /1/4/17/ — phục vụ lọc theo nhánh cây */
    path: text('path').default('').notNull(),
    /** Loại đơn vị: KHOA | PHONG | KHOOI | TRUNG_TAM | BAN — tự do khai báo */
    kind: text('kind').default('KHOA').notNull(),
    phone: text('phone').default('').notNull(),
    email: text('email').default('').notNull(),
    /** Trưởng khoa / người phụ trách */
    headName: text('head_name').default('').notNull(),
    note: text('note').default('').notNull(),
    /** Có nhập báo cáo công tác hay không (một số phòng ban không báo cáo) */
    reportEnabled: boolean('report_enabled').default(true).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    active: boolean('active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('departments_code_uq').on(t.code).where(sql`${t.deletedAt} is null`),
    index('departments_parent_idx').on(t.parentId),
    index('departments_path_idx').on(t.path),
    index('departments_active_idx').on(t.active),
  ],
);

export const jobTitles = pgTable(
  'job_titles',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    active: boolean('active').default(true).notNull(),
    note: text('note').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('job_titles_code_uq').on(t.code),
    uniqueIndex('job_titles_name_uq').on(sql`lower(${t.name})`),
    index('job_titles_sort_idx').on(t.sortOrder, t.name),
  ],
);

export const employeeTypes = pgTable(
  'employee_types',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    active: boolean('active').default(true).notNull(),
    note: text('note').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('employee_types_code_uq').on(t.code),
    uniqueIndex('employee_types_name_uq').on(sql`lower(${t.name})`),
    index('employee_types_sort_idx').on(t.sortOrder, t.name),
  ],
);

export const managementPositions = pgTable(
  'management_positions',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    /** Thứ tự hiển thị và thứ tự ưu tiên khi cấu hình bảng chấm công ưu tiên chức vụ. */
    sortOrder: integer('sort_order').default(0).notNull(),
    active: boolean('active').default(true).notNull(),
    note: text('note').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('management_positions_code_uq').on(t.code),
    uniqueIndex('management_positions_name_uq').on(sql`lower(${t.name})`),
    index('management_positions_sort_idx').on(t.sortOrder, t.name),
  ],
);

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    /** Mã nhân viên liên thông; dữ liệu cũ được sinh từ 4 ký tự đầu tên đăng nhập. */
    manv: text('manv').default('').notNull(),
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    fullName: text('full_name').notNull(),
    /** Chức danh chuyên môn: Bác sĩ, Điều dưỡng, Kế toán… Dùng để xét điều kiện vai trò khám. */
    title: text('title').default('').notNull(),
    /** Chuỗi hiển thị tương thích các chức vụ kiêm nhiệm; dữ liệu chuẩn nằm ở userManagementPositions. */
    managementPosition: text('management_position').default('').notNull(),
    /** Loại nhân viên (Quân nhân, Nhân viên hợp đồng…) — trống với hồ sơ chưa khai báo. */
    employeeTypeId: integer('employee_type_id').references(() => employeeTypes.id, { onDelete: 'set null' }),
    email: text('email').default('').notNull(),
    phone: text('phone').default('').notNull(),
    /** Khoa công tác chính */
    departmentId: integer('department_id'),
    /** Ảnh đại diện (đường dẫn tương đối trong storage) */
    avatar: text('avatar').default('').notNull(),
    /** Chữ ký số dạng ảnh (base64/đường dẫn) để chèn vào bản in */
    signatureImage: text('signature_image').default('').notNull(),
    /** Bắt buộc đổi mật khẩu ở lần đăng nhập kế tiếp */
    mustChangePassword: boolean('must_change_password').default(false).notNull(),
    /** Mật khẩu do quản trị cấp ở bản mới: luôn phải đổi trước khi làm việc. */
    tempPassword: boolean('temp_password').default(false).notNull(),
    /** Xác thực 2 lớp (TOTP) — bật/tắt theo người dùng */
    twoFactorEnabled: boolean('two_factor_enabled').default(false).notNull(),
    twoFactorSecret: text('two_factor_secret').default('').notNull(),
    /** Giới hạn số lần đăng nhập sai liên tiếp */
    failedLoginCount: integer('failed_login_count').default(0).notNull(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    /** Mã chat Telegram đã liên kết — kênh nhận thông báo tức thời */
    telegramChatId: text('telegram_chat_id'),
    /** Nhận bản tổng hợp công việc hàng tuần (web + Telegram) */
    taskDigestEnabled: boolean('task_digest_enabled').default(true).notNull(),
    /** Lần gởi tổng hợp công việc gần nhất — chống gởi trùng */
    taskDigestSentAt: timestamp('task_digest_sent_at', { withTimezone: true }),
    active: boolean('active').default(true).notNull(),
    note: text('note').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('users_username_uq').on(t.username).where(sql`${t.deletedAt} is null`),
    // Không unique: dữ liệu lịch sử phải giữ đúng quy tắc lấy 4 ký tự đầu username, kể cả khi trùng.
    index('users_manv_idx').on(t.manv),
    index('users_department_idx').on(t.departmentId),
    index('users_active_idx').on(t.active),
  ],
);

export const roles = pgTable(
  'roles',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    description: text('description').default('').notNull(),
    /** Phạm vi dữ liệu mặc định của vai trò: OWN | DEPT | ALL */
    dataScope: text('data_scope').$type<DataScope>().default('OWN').notNull(),
    /** Vai trò hệ thống: không cho xóa, chỉ sửa mô tả/quyền */
    isSystem: boolean('is_system').default(false).notNull(),
    /** Thứ tự ưu tiên khi hợp nhất nhiều vai trò của một người */
    priority: integer('priority').default(100).notNull(),
    color: text('color').default('#0ea5e9').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    active: boolean('active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('roles_code_uq').on(t.code), index('roles_active_idx').on(t.active)],
);

export const permissions = pgTable(
  'permissions',
  {
    id: serial('id').primaryKey(),
    /** Mã quyền dạng module.action: hsba.request.create */
    code: text('code').notNull(),
    name: text('name').notNull(),
    /** Nhóm nghiệp vụ: hsba | report | admin | system | print … */
    module: text('module').notNull(),
    /** Thao tác: view | create | update | delete | approve | sign | export | admin */
    action: text('action').notNull(),
    description: text('description').default('').notNull(),
    /** Quyền hệ thống: không cho xóa khỏi danh mục */
    isSystem: boolean('is_system').default(true).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('permissions_code_uq').on(t.code),
    index('permissions_module_idx').on(t.module),
  ],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: integer('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: integer('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionId] }),
    index('role_permissions_perm_idx').on(t.permissionId),
  ],
);

export const userRoles = pgTable(
  'user_roles',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: integer('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    /** Người gán quyền */
    grantedBy: integer('granted_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.roleId] }),
    index('user_roles_role_idx').on(t.roleId),
  ],
);

export const userDepartmentScopes = pgTable(
  'user_department_scopes',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    departmentId: integer('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.departmentId] }),
    index('user_dept_scopes_dept_idx').on(t.departmentId),
  ],
);

export const userPermissionOverrides = pgTable(
  'user_permission_overrides',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    permissionId: integer('permission_id').notNull().references(() => permissions.id, { onDelete: 'cascade' }),
    effect: text('effect').$type<'GRANT' | 'DENY'>().notNull(),
    reason: text('reason').default('').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    grantedBy: integer('granted_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('user_perm_override_uq').on(t.userId, t.permissionId),
    index('user_perm_override_user_idx').on(t.userId),
    index('user_perm_override_expires_idx').on(t.expiresAt),
  ],
);

export const userScopeOverrides = pgTable(
  'user_scope_overrides',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    scope: text('scope').$type<DataScope>().notNull(),
    /** Khoa áp dụng khi scope=DEPT; mảng rỗng = giữ danh sách khoa nền */
    departmentIds: jsonb('department_ids').$type<number[]>().default([]).notNull(),
    reason: text('reason').default('').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    grantedBy: integer('granted_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('user_scope_override_user_uq').on(t.userId),
    index('user_scope_override_expires_idx').on(t.expiresAt),
  ],
);

export const userManagementPositions = pgTable(
  'user_management_positions',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    managementPositionId: integer('management_position_id')
      .notNull()
      .references(() => managementPositions.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.managementPositionId] }),
    index('user_management_positions_position_idx').on(t.managementPositionId),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id'),
    username: text('username').default('').notNull(),
    fullName: text('full_name').default('').notNull(),
    /** Hành động: LOGIN | CREATE | UPDATE | DELETE | APPROVE | EXPORT | IMPORT | ADMIN … */
    action: text('action').notNull(),
    /** Phân hệ: AUTH | HSBA | REPORT | ADMIN | PRINT | UTILITY | SYSTEM */
    module: text('module').notNull(),
    /** Bảng/đối tượng bị tác động */
    entity: text('entity').default('').notNull(),
    entityId: text('entity_id').default('').notNull(),
    /** Mô tả ngắn hiển thị cho người dùng */
    description: text('description').default('').notNull(),
    /** Giá trị trước/sau khi sửa */
    beforeData: jsonb('before_data'),
    afterData: jsonb('after_data'),
    departmentId: integer('department_id'),
    ip: text('ip').default('').notNull(),
    userAgent: text('user_agent').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('audit_logs_created_idx').on(t.createdAt),
    index('audit_logs_user_idx').on(t.userId),
    index('audit_logs_module_idx').on(t.module),
    index('audit_logs_entity_idx').on(t.entity, t.entityId),
    // Trang nhật ký lọc theo phân hệ/thao tác rồi xem mới nhất trước
    index('audit_logs_module_created_idx').on(t.module, t.createdAt),
    index('audit_logs_action_created_idx').on(t.action, t.createdAt),
  ],
);

export const loginLogs = pgTable(
  'login_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id'),
    username: text('username').notNull(),
    success: boolean('success').notNull(),
    reason: text('reason').default('').notNull(),
    ip: text('ip').default('').notNull(),
    userAgent: text('user_agent').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('login_logs_user_idx').on(t.userId),
    index('login_logs_created_idx').on(t.createdAt),
  ],
);

export const settings = pgTable(
  'settings',
  {
    key: text('key').primaryKey(),
    value: jsonb('value').notNull(),
    group: text('group').default('general').notNull(),
    label: text('label').default('').notNull(),
    description: text('description').default('').notNull(),
    /** Kiểu dữ liệu để giao diện render ô nhập: string | number | boolean | json */
    valueType: text('value_type').default('string').notNull(),
    isPublic: boolean('is_public').default(false).notNull(),
    updatedBy: integer('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('settings_group_idx').on(t.group)],
);

/** Phiên đăng nhập. Chỉ lưu giá trị băm của mã phiên nên lộ bảng này cũng không đăng nhập được. */
export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(),
  tokenHash: text('token_hash').notNull(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  ip: text('ip').default('').notNull(),
  userAgent: text('user_agent').default('').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [uniqueIndex('sessions_token_uq').on(t.tokenHash), index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)]);

/** Lịch sử khoa công tác. Chấm công đọc bảng này để biết ngày nào thuộc khoa nào. */
export const departmentHistory = pgTable('duty_attendance_department_assignments', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  departmentId: integer('department_id').notNull().references(() => departments.id, { onDelete: 'restrict' }),
  effectiveFrom: date('effective_from').notNull(),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('duty_attendance_department_assignments_user_from_uq').on(t.userId, t.effectiveFrom),
  index('duty_attendance_department_assignments_department_from_idx').on(t.departmentId, t.effectiveFrom),
]);
