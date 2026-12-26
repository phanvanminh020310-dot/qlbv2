import { z } from 'zod';
import type { Access } from '@qlbs/rules';
import { Reach } from './base.ts';

export const LoginInput = z.object({ username: z.string().trim().min(1, 'Nhập tên đăng nhập').max(100), password: z.string().min(1, 'Nhập mật khẩu').max(200) });
export type LoginInput = z.infer<typeof LoginInput>;
export const ChangePasswordInput = z.object({
  currentPassword: z.string().min(1, 'Nhập mật khẩu hiện tại').max(200),
  // bcrypt chỉ dùng 72 byte đầu, dài hơn sẽ bị cắt âm thầm.
  newPassword: z.string().min(8, 'Mật khẩu mới cần ít nhất 8 ký tự').refine((v) => new TextEncoder().encode(v).length <= 72, 'Mật khẩu mới quá dài'),
}).refine((v) => v.currentPassword !== v.newPassword, { message: 'Mật khẩu mới phải khác mật khẩu hiện tại', path: ['newPassword'] });
export type ChangePasswordInput = z.infer<typeof ChangePasswordInput>;
export const Branding = z.object({ hospitalName: z.string(), shortName: z.string(), appName: z.string(), address: z.string(), phone: z.string(), website: z.string(), logoUrl: z.string(), version: z.string() });
export type Branding = z.infer<typeof Branding>;
export const Me = z.object({
  id: z.number(), username: z.string(), fullName: z.string(), profession: z.string(), isDoctor: z.boolean(), unitId: z.number().nullable(), unitName: z.string(),
  roles: z.array(z.string()), access: z.record(z.string(), Reach).transform((v) => v as Access), isSuperAdmin: z.boolean(), mustChangePassword: z.boolean(), hasFace: z.boolean(), /** Đang ở trong tổ của một đợt kiểm kê đang chạy. */ counting: z.boolean(),
});
export type Me = z.infer<typeof Me>;
export const SessionItem = z.object({ id: z.number(), current: z.boolean(), ip: z.string(), device: z.string(), createdAt: z.string(), seenAt: z.string() });
export type SessionItem = z.infer<typeof SessionItem>;
