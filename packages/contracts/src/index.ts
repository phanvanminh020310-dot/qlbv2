/** Kiểu dữ liệu trao đổi giữa máy chủ và giao diện: khai một lần, hai bên cùng dùng. */
import { z } from 'zod';

export const DataScope = z.enum(['OWN', 'DEPT', 'ALL']);
export type DataScope = z.infer<typeof DataScope>;

export const LoginInput = z.object({
  username: z.string().trim().min(1, 'Nhập tên đăng nhập').max(100),
  password: z.string().min(1, 'Nhập mật khẩu').max(200),
});
export type LoginInput = z.infer<typeof LoginInput>;

export const ChangePasswordInput = z.object({
  currentPassword: z.string().min(1, 'Nhập mật khẩu hiện tại').max(200),
  // bcrypt chỉ dùng 72 byte đầu, dài hơn sẽ bị cắt âm thầm.
  newPassword: z.string().min(8, 'Mật khẩu mới cần ít nhất 8 ký tự')
    .refine((v) => new TextEncoder().encode(v).length <= 72, 'Mật khẩu mới quá dài'),
}).refine((v) => v.currentPassword !== v.newPassword, { message: 'Mật khẩu mới phải khác mật khẩu hiện tại', path: ['newPassword'] });
export type ChangePasswordInput = z.infer<typeof ChangePasswordInput>;

export const Branding = z.object({
  hospitalName: z.string(), shortName: z.string(), appName: z.string(),
  address: z.string(), phone: z.string(), website: z.string(),
  logoUrl: z.string(), version: z.string(),
});
export type Branding = z.infer<typeof Branding>;

export const Me = z.object({
  id: z.number(), username: z.string(), fullName: z.string(), title: z.string(),
  departmentId: z.number().nullable(), departmentName: z.string(),
  roles: z.array(z.object({ code: z.string(), name: z.string() })),
  permissions: z.array(z.string()), dataScope: DataScope, departmentIds: z.array(z.number()),
  isSuperAdmin: z.boolean(), mustChangePassword: z.boolean(),
});
export type Me = z.infer<typeof Me>;

export const SessionItem = z.object({
  id: z.number(), current: z.boolean(), ip: z.string(), userAgent: z.string(), createdAt: z.string(), lastSeenAt: z.string(),
});
export type SessionItem = z.infer<typeof SessionItem>;

export const UserQuery = z.object({
  q: z.string().trim().max(100).default(''),
  departmentId: z.coerce.number().int().positive().optional(),
  roleId: z.coerce.number().int().positive().optional(),
  status: z.enum(['active', 'locked', 'all', 'deleted']).default('active'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type UserQuery = z.infer<typeof UserQuery>;

export const UserItem = z.object({
  id: z.number(), manv: z.string(), username: z.string(), fullName: z.string(), title: z.string(), phone: z.string(),
  departmentName: z.string(), employeeType: z.string(), roles: z.array(z.string()), active: z.boolean(), deleted: z.boolean(), lockedUntil: z.string().nullable(), lastLoginAt: z.string().nullable(),
});
export type UserItem = z.infer<typeof UserItem>;
export const UserPage = z.object({ items: z.array(UserItem), total: z.number(), page: z.number(), pageSize: z.number() });
export type UserPage = z.infer<typeof UserPage>;

export const DepartmentItem = z.object({
  id: z.number(), code: z.string(), name: z.string(), shortName: z.string(), kind: z.string(), parentId: z.number().nullable(), level: z.number(), path: z.string(),
  headName: z.string(), phone: z.string(), email: z.string(), note: z.string(), reportEnabled: z.boolean(), sortOrder: z.number(), active: z.boolean(), userCount: z.number(), updatedAt: z.string(),
});
export type DepartmentItem = z.infer<typeof DepartmentItem>;

export const ApiError = z.object({ message: z.string(), fields: z.record(z.string(), z.string()).optional() });
export type ApiError = z.infer<typeof ApiError>;

const text = (max: number) => z.string().trim().max(max, `Tối đa ${max} ký tự`);
const need = (label: string, max: number) => text(max).min(1, `Nhập ${label}`);
const id = z.number().int().positive();
export const Day = z.iso.date('Ngày chưa đúng');
/** Mốc `updatedAt` lúc mở biểu mẫu; khác với máy chủ nghĩa là người khác vừa sửa. */
const seen = z.iso.datetime().optional();
export const Ok = z.object({ message: z.string() });

export const UserInput = z.object({
  manv: need('mã nhân viên', 64).regex(/^[A-Za-z0-9._-]*$/, 'Chỉ gồm chữ, số, dấu chấm, gạch ngang hoặc gạch dưới'),
  username: need('tên đăng nhập', 64).toLowerCase().regex(/^\S*$/, 'Tên đăng nhập không có khoảng trắng'),
  fullName: need('họ tên', 150), title: text(150), phone: text(50),
  email: text(150).refine((v) => !v || z.email().safeParse(v).success, 'Thư điện tử chưa đúng'), note: text(1000),
  employeeTypeId: id.nullable(), departmentId: id.nullable(), positionIds: z.array(id).max(50), roleIds: z.array(id).max(50), scopeDepartmentIds: z.array(id).max(200),
  /** Ngày bắt đầu làm ở khoa mới; chỉ dùng khi đổi khoa. */
  departmentFrom: Day.optional(), updatedAt: seen,
});
export type UserInput = z.infer<typeof UserInput>;
export const PermissionException = z.object({ permissionId: z.number(), code: z.string(), name: z.string(), effect: z.enum(['GRANT', 'DENY']), reason: z.string(), expiresAt: z.string().nullable(), expired: z.boolean() });
export type PermissionException = z.infer<typeof PermissionException>;
export const UserDetail = z.object({
  id: z.number(), manv: z.string(), username: z.string(), fullName: z.string(), title: z.string(), phone: z.string(), email: z.string(), note: z.string(),
  employeeTypeId: z.number().nullable(), departmentId: z.number().nullable(), departmentName: z.string(), positionIds: z.array(z.number()), roleIds: z.array(z.number()), scopeDepartmentIds: z.array(z.number()),
  active: z.boolean(), deleted: z.boolean(), lockedUntil: z.string().nullable(), lastLoginAt: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(),
  isSuperAdmin: z.boolean(), dataScope: DataScope, permissions: z.array(z.string()), exceptions: z.array(PermissionException), sessions: z.number(),
  history: z.array(z.object({ departmentName: z.string(), from: z.string() })),
});
export type UserDetail = z.infer<typeof UserDetail>;
export const UserSaved = z.object({ id: z.number(), message: z.string(), temporaryPassword: z.string().optional() });
export const UserAction = z.object({ action: z.enum(['lock', 'activate', 'unlock', 'delete', 'restore', 'reset-password', 'logout']) });
export type UserAction = z.infer<typeof UserAction>['action'];
export const ExceptionInput = z.object({
  permissionId: id, effect: z.enum(['GRANT', 'DENY']), reason: text(500).min(5, 'Ghi rõ lý do, ít nhất 5 ký tự'),
  expiresAt: Day.nullable().default(null),
});
export type ExceptionInput = z.infer<typeof ExceptionInput>;

export const PermissionItem = z.object({ id: z.number(), code: z.string(), name: z.string(), module: z.string(), description: z.string() });
export type PermissionItem = z.infer<typeof PermissionItem>;
export const RoleItem = z.object({
  id: z.number(), code: z.string(), name: z.string(), description: z.string(), dataScope: DataScope, isSystem: z.boolean(), active: z.boolean(), priority: z.number(),
  permissionIds: z.array(z.number()), userCount: z.number(), updatedAt: z.string(),
});
export type RoleItem = z.infer<typeof RoleItem>;
export const RoleInput = z.object({
  code: need('mã vai trò', 60).toUpperCase().regex(/^[A-Z0-9_]*$/, 'Mã chỉ gồm chữ không dấu, số và gạch dưới'), name: need('tên vai trò', 150), description: text(500),
  dataScope: DataScope, active: z.boolean(), permissionIds: z.array(id).max(1000), updatedAt: seen,
});
export type RoleInput = z.infer<typeof RoleInput>;

export const DepartmentInput = z.object({
  code: need('mã đơn vị', 50), name: need('tên đơn vị', 200), shortName: text(100), kind: z.enum(['VIEN', 'KHOI', 'KHOA', 'PHONG', 'BAN', 'TRUNG_TAM', 'TO']), parentId: id.nullable(),
  headName: text(150), phone: text(50), email: text(150), note: text(1000), reportEnabled: z.boolean(), sortOrder: z.number().int().min(0).max(100_000), active: z.boolean(), updatedAt: seen,
});
export type DepartmentInput = z.infer<typeof DepartmentInput>;

export const CatalogName = z.enum(['chuc-danh', 'chuc-vu', 'loai-nhan-vien']);
export type CatalogName = z.infer<typeof CatalogName>;
export const CatalogItem = z.object({ id: z.number(), code: z.string(), name: z.string(), note: z.string(), sortOrder: z.number(), active: z.boolean(), userCount: z.number(), updatedAt: z.string() });
export type CatalogItem = z.infer<typeof CatalogItem>;
export const CatalogInput = z.object({ code: need('mã', 50), name: need('tên', 150), note: text(500), sortOrder: z.number().int().min(0).max(100_000), active: z.boolean(), updatedAt: seen });
export type CatalogInput = z.infer<typeof CatalogInput>;

export const AuditQuery = z.object({
  kind: z.enum(['thao-tac', 'dang-nhap']).default('thao-tac'), q: z.string().trim().max(100).default(''), module: z.string().max(60).default(''),
  from: Day.optional(), to: Day.optional(), page: z.coerce.number().int().min(1).max(100_000).default(1),
});
export type AuditQuery = z.infer<typeof AuditQuery>;
export const AuditItem = z.object({
  id: z.number(), at: z.string(), who: z.string(), username: z.string(), module: z.string(), action: z.string(), description: z.string(), ip: z.string(), userAgent: z.string(),
  ok: z.boolean(), changes: z.array(z.object({ field: z.string(), before: z.string(), after: z.string() })),
});
export type AuditItem = z.infer<typeof AuditItem>;
export const AuditPage = z.object({ items: z.array(AuditItem), total: z.number(), page: z.number(), pageSize: z.number(), modules: z.array(z.string()) });
export type AuditPage = z.infer<typeof AuditPage>;

export const SettingItem = z.object({
  key: z.string(), group: z.string(), label: z.string(), hint: z.string(), type: z.enum(['text', 'number', 'boolean', 'time', 'image']),
  value: z.union([z.string(), z.number(), z.boolean()]), min: z.number().optional(), max: z.number().optional(),
});
export type SettingItem = z.infer<typeof SettingItem>;
export const SettingsInput = z.object({ values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])) });

export const BackupKind = z.enum(['tu-dong', 'thu-cong', 'truoc-phuc-hoi', 'tai-len']);
export const BackupItem = z.object({
  name: z.string(), kind: BackupKind, createdAt: z.string(), by: z.string(), note: z.string(), size: z.number(), tables: z.number(), rows: z.number(),
  /** Lúc phục hồi thử gần nhất thành công; null là chưa thử. */
  testedAt: z.string().nullable(), problem: z.string(),
});
export type BackupItem = z.infer<typeof BackupItem>;
export const BackupStatus = z.object({
  available: z.boolean(), reason: z.string(), items: z.array(BackupItem),
  job: z.object({ kind: z.enum(['backup', 'test', 'restore', 'upload']), step: z.string(), startedAt: z.string() }).nullable(),
  last: z.object({ ok: z.boolean(), message: z.string(), at: z.string() }).nullable(),
  auto: z.boolean(), nextAt: z.string().nullable(), overdue: z.boolean(), freeBytes: z.number(), usedBytes: z.number(), databaseBytes: z.number(),
});
export type BackupStatus = z.infer<typeof BackupStatus>;
export const RESTORE_WORD = 'PHUC HOI';
export const RestoreInput = z.object({ confirm: z.string().trim().refine((v) => v === RESTORE_WORD, `Gõ đúng ${RESTORE_WORD}`), password: z.string().min(1, 'Nhập mật khẩu của bạn').max(200) });
export const BackupInput = z.object({ note: text(200).default('') });
