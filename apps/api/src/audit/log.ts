import type { FastifyRequest } from 'fastify';
import type { Db } from '../db/client.ts';
import { auditLogs } from '../db/schema.ts';

export interface Entry { action: string; module?: string; entity: string; entityId?: string | number; description: string; before?: Record<string, unknown>; after?: Record<string, unknown>; departmentId?: number | null }

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Chỉ giữ những ô thật sự đổi. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>) {
  const keys = Object.keys(after).filter((k) => !same(before[k], after[k]));
  const pick = (o: Record<string, unknown>) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
  return { changed: keys.length > 0, before: pick(before), after: pick(after) };
}
const short = (o?: Record<string, unknown>) => o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && v.length > 2000 ? `${v.slice(0, 40)}…` : v])) : null;
/** Ghi trong cùng giao dịch với việc sửa: không có chuyện sửa được mà mất nhật ký. */
export async function writeAudit(db: Pick<Db, 'insert'>, req: FastifyRequest, e: Entry) {
  const me = req.session?.me;
  await db.insert(auditLogs).values({
    userId: me?.id ?? null, username: me?.username ?? '', fullName: me?.fullName ?? '', action: e.action, module: e.module ?? 'ADMIN', entity: e.entity, entityId: String(e.entityId ?? ''),
    description: e.description.slice(0, 1000), beforeData: short(e.before), afterData: short(e.after), departmentId: e.departmentId ?? null, ip: req.ip.slice(0, 64), userAgent: (req.headers['user-agent'] ?? '').slice(0, 400),
  });
}
