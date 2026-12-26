/** Đổi mã số và mã trạng thái trong nhật ký thành tên đọc được. */
import { inArray } from 'drizzle-orm';
import { CLAIM_STATES, CONDITIONS, RECORD_STATES, STATUSES } from '@qlbs/rules';
import type { Db } from '../db/client.ts';
import { assetGroups, assetModels, catalogItems, people, places, suppliers, units } from '../db/schema/index.ts';

type Data = Record<string, unknown>;
const TABLES = { unitId: units, toUnitId: units, departmentId: units, placeId: places, toPlaceId: places, groupId: assetGroups, modelId: assetModels, supplierId: suppliers, fundId: catalogItems, professionId: catalogItems, employeeTypeId: catalogItems, holderId: people, assigneeId: people, toHolderId: people, personId: people, requesterId: people } as const;
type Key = keyof typeof TABLES;
const obj = (v: unknown): Data | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Data : null);

export async function readable<T extends { area: string; before: unknown; after: unknown }>(db: Db, rows: T[]): Promise<T[]> {
  const want = new Map<(typeof TABLES)[Key], Set<number>>(), all = rows.flatMap((r) => [obj(r.before), obj(r.after)]).filter((x) => !!x);
  for (const x of all) for (const k of Object.keys(TABLES) as Key[]) if (typeof x[k] === 'number') { const s = want.get(TABLES[k]) ?? new Set(); s.add(x[k]); want.set(TABLES[k], s); }
  const names = new Map(await Promise.all([...want].map(async ([table, ids]) => [table, new Map((await db.select({ id: table.id, name: table === people ? people.fullName : (table as typeof units).name }).from(table as typeof units).where(inArray(table.id, [...ids]))).map((r) => [r.id, r.name]))] as const)));
  const put = (area: string, v: unknown) => { const x = obj(v); return x ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, k in TABLES && typeof y === 'number' ? names.get(TABLES[k as Key])?.get(y) ?? y : typeof y !== 'string' ? y : area === 'claim' && k === 'state' ? CLAIM_STATES[y as keyof typeof CLAIM_STATES] ?? y : area === 'record' && k === 'state' ? RECORD_STATES[y as keyof typeof RECORD_STATES] ?? y : area !== 'asset' ? y : k === 'status' ? STATUSES[y as keyof typeof STATUSES] ?? y : k === 'condition' ? CONDITIONS[y as keyof typeof CONDITIONS] ?? y : y])) : v; };
  return rows.map((r) => ({ ...r, before: put(r.area, r.before), after: put(r.area, r.after) }));
}
