import { eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Me } from '@qlbs/contracts';
import { covers, type Permission, type Reach } from '@qlbs/rules';

export const reachOf = (me: Me, p: Permission): Reach | undefined => me.access[p];
export const can = (me: Me, p: Permission) => me.access[p] !== undefined;
/** Được làm việc này với dữ liệu của đơn vị đó không. Người chưa thuộc đơn vị nào thì cần phạm vi toàn viện. */
export const canIn = (me: Me, p: Permission, unitId: number | null) => covers(me.access[p], unitId === null ? 'ALL' : [unitId]);
/** Điều kiện lọc theo phạm vi; `own` là điều kiện "của chính mình", luôn được xem. */
export function within(reach: Reach | undefined, unit: AnyPgColumn | SQL<number | null>, own?: { col: AnyPgColumn; id: number }): SQL | undefined {
  if (reach === 'ALL') return undefined;
  const units = reach?.length ? inArray(unit as AnyPgColumn, reach) : undefined, mine = own ? eq(own.col, own.id) : undefined;
  return units || mine ? or(units, mine) : sql`false`;
}
