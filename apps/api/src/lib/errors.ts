import type { z } from 'zod';
/** Lỗi có câu chữ dành cho người dùng. Mọi lỗi khác chỉ trả câu chung và ghi nhật ký. */
export class AppError extends Error {
  readonly status: number; readonly fields?: Record<string, string>;
  constructor(status: number, message: string, fields?: Record<string, string>) { super(message); this.status = status; this.fields = fields; }
}
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const i of r.error.issues) fields[i.path.join('.') || '_'] ??= i.message;
  throw new AppError(400, Object.values(fields)[0] ?? 'Dữ liệu chưa đúng', fields);
}
