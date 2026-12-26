import { z } from 'zod';
export const text = (max: number) => z.string().trim().max(max, `Tối đa ${max} ký tự`);
export const need = (label: string, max: number) => text(max).min(1, `Nhập ${label}`);
export const id = z.number().int().positive();
export const Day = z.iso.date('Ngày chưa đúng');
/** Mốc `updatedAt` lúc mở biểu mẫu; khác với máy chủ nghĩa là người khác vừa sửa. */
export const seen = z.iso.datetime().optional();
export const page = z.coerce.number().int().min(1).max(100_000).default(1);
export const paged = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), total: z.number(), page: z.number(), pageSize: z.number() });
export const Ok = z.object({ message: z.string() });
export const ApiError = z.object({ message: z.string(), fields: z.record(z.string(), z.string()).optional() });
export type ApiError = z.infer<typeof ApiError>;
export const Reach = z.union([z.literal('ALL'), z.array(z.number())]);
export const GrantScope = z.enum(['SELF', 'HOME', 'UNITS', 'ALL']);
