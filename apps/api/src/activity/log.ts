import type { FastifyRequest } from 'fastify';
import type { Db } from '../db/client.ts';
import { activities } from '../db/schema/index.ts';

export type Area = 'people' | 'org' | 'account' | 'system' | 'duty' | 'away' | 'face' | 'time' | 'asset' | 'claim' | 'record' | 'pttt' | 'task' | 'report' | 'headcount' | 'print' | 'kiosk';
export interface Entry { area: Area; action: string; entity: string; entityId?: string | number; summary: string; before?: Record<string, unknown>; after?: Record<string, unknown>; unitId?: number | null; /** Người thật sự làm khi yêu cầu không qua đăng nhập, ví dụ nhận phòng bằng khuôn mặt. */ by?: { id: number; name: string } }

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Chỉ giữ những ô thật sự đổi. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>) {
  const keys = Object.keys(after).filter((k) => !same(before[k], after[k]));
  const pick = (o: Record<string, unknown>) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
  return { changed: keys.length > 0, before: pick(before), after: pick(after) };
}
const short = (o?: Record<string, unknown>) => o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && v.length > 2000 ? `${v.slice(0, 40)}…` : v])) : null;
/** Ghi trong cùng giao dịch với việc sửa: không có chuyện sửa được mà mất nhật ký. */
export async function record(db: Pick<Db, 'insert'>, req: FastifyRequest, ...list: Entry[]) {
  const me = req.session?.me, who = { actorId: me?.id ?? null, actorName: me?.fullName ?? '', ip: req.ip.slice(0, 64), device: (req.headers['user-agent'] ?? '').slice(0, 400) };
  for (let i = 0; i < list.length; i += 500) await db.insert(activities).values(list.slice(i, i + 500).map((e) => ({
    ...who, ...(e.by ? { actorId: e.by.id, actorName: e.by.name } : {}), unitId: e.unitId ?? null, area: e.area, entity: e.entity, entityId: String(e.entityId ?? ''), action: e.action, summary: e.summary.slice(0, 1000), before: short(e.before), after: short(e.after),
  })));
}
