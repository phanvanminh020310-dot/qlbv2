import { sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { FastifyRequest } from 'fastify';
import type { Db } from '../db/client.ts';
import { AppError } from './errors.ts';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export function idOf(req: FastifyRequest): number {
  const n = Number((req.params as { id?: string }).id);
  if (!Number.isInteger(n) || n < 1 || n > 2_147_483_647) throw new AppError(404, 'Không tìm thấy');
  return n;
}
/** Bên gọi phải khoá dòng (`for update`) trước khi so mốc sửa. */
export function assertFresh(row: { updatedAt: Date }, seen: string | undefined) {
  if (seen && row.updatedAt.getTime() !== new Date(seen).getTime()) throw new AppError(409, 'Người khác vừa sửa mục này. Hãy đóng lại, mở lại để xem bản mới rồi sửa tiếp.');
}
export const sameText = (col: AnyPgColumn, v: string): SQL => sql`lower(btrim(${col})) = lower(btrim(${v}))`;
/** Mã lỗi của PostgreSQL, kể cả khi thư viện bọc lại lỗi gốc. */
export const pgCode = (e: unknown): string | undefined => {
  for (let x = e as { code?: unknown; cause?: unknown } | undefined; x; x = x.cause as typeof x) if (typeof x.code === 'string' && /^[0-9A-Z]{5}$/.test(x.code)) return x.code;
  return undefined;
};
