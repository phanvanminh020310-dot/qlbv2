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
  status: z.enum(['active', 'locked', 'all']).default('active'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type UserQuery = z.infer<typeof UserQuery>;

export const UserItem = z.object({
  id: z.number(), manv: z.string(), username: z.string(), fullName: z.string(), title: z.string(), phone: z.string(),
  departmentName: z.string(), employeeType: z.string(), roles: z.array(z.string()), active: z.boolean(), lastLoginAt: z.string().nullable(),
});
export type UserItem = z.infer<typeof UserItem>;
export const UserPage = z.object({ items: z.array(UserItem), total: z.number(), page: z.number(), pageSize: z.number() });
export type UserPage = z.infer<typeof UserPage>;

export const DepartmentItem = z.object({
  id: z.number(), code: z.string(), name: z.string(), kind: z.string(), headName: z.string(), phone: z.string(), active: z.boolean(), userCount: z.number(),
});
export type DepartmentItem = z.infer<typeof DepartmentItem>;

export const ApiError = z.object({ message: z.string(), fields: z.record(z.string(), z.string()).optional() });
export type ApiError = z.infer<typeof ApiError>;
