/** Lọc, sắp xếp theo cột ngay trong cơ sở dữ liệu. Mỗi danh sách chỉ khai các cột của mình; quy tắc lọc nằm ở packages/rules/src/grid.ts. */
import { and, or, sql, type SQL } from 'drizzle-orm';
import { isDay, isNumber, usable, type ColType, type ColumnDef, type GridFilter } from '@qlbs/rules';
import type { GridValues } from '@qlbs/contracts';
import { AppError } from './errors.ts';
import { dayStart, plain } from './text.ts';

export interface GridCol { type: ColType; /** Biểu thức ra giá trị của ô. Cột nhiều giá trị (`list`) thì ra mảng chữ. Dùng tên bảng đầy đủ để đặt được vào mọi câu hỏi. */ sql: SQL; /** Tên hiện ra của từng mã, theo đúng thứ tự muốn xếp. */ labels?: Record<string, string> }
export type GridCols = Record<string, GridCol>;
/** Ghép khai báo cột (dùng chung với giao diện) với cách lấy giá trị trong cơ sở dữ liệu. */
export const gridCols = (defs: ColumnDef[], from: Record<string, SQL>): GridCols => Object.fromEntries(defs.map((d) => { const x = from[d.key]; if (!x) throw new Error(`Chưa khai cách lấy cột ${d.key}`); return [d.key, { type: d.type, sql: x, labels: d.labels }]; }));
/** Tên của một mục ở bảng khác, viết bằng câu hỏi con để khỏi phải ghép bảng. */
export const nameIn = (table: string, key: string, col = 'name') => sql.raw(`(select x.${col} from ${table} x where x.id = ${key})`);
/** Cột có sẵn của bảng, gọi kèm tên bảng. */
export const at = (table: string) => (col: string) => sql.raw(`${table}.${col}`);

const like = (w: string) => w.replace(/[\\%_]/g, '\\$&'), list = (l: string[]) => sql.join(l.map((x) => sql`${x}`), sql`, `);
/** Ngày theo giờ Việt Nam, dạng 2024-03-15. */
const dayText = (c: GridCol) => (c.type === 'time' ? sql`to_char((${c.sql}) at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')` : sql`to_char(${c.sql}, 'YYYY-MM-DD')`);
const text = (c: GridCol) => sql`coalesce((${c.sql})::text, '')`;

function among(c: GridCol, vals: string[]): SQL {
  if (!vals.length) return sql`false`; const blank = vals.includes(''), rest = vals.filter(Boolean), parts: (SQL | undefined)[] = [];
  if (c.type === 'list') { if (blank) parts.push(sql`coalesce(cardinality(${c.sql}), 0) = 0`); if (rest.length) parts.push(sql`coalesce(${c.sql} && array[${list(rest)}]::text[], false)`); }
  else if (isNumber(c.type)) { const n = rest.map(Number).filter(Number.isFinite); if (blank) parts.push(sql`(${c.sql}) is null`); if (n.length) parts.push(sql`coalesce((${c.sql})::numeric in (${sql.join(n.map((x) => sql`${x}::numeric`), sql`, `)}), false)`); }
  else if (isDay(c.type)) { if (blank) parts.push(sql`(${c.sql}) is null`); for (const size of [4, 7, 10]) { const l = rest.filter((x) => x.length === size); if (l.length) parts.push(sql`coalesce(left(${dayText(c)}, ${sql.raw(String(size))}) in (${list(l)}), false)`); } }
  else parts.push(sql`${text(c)} in (${list(vals)})`);
  return or(...parts) ?? sql`false`;
}
function meets(c: GridCol, op: string, a?: string, b?: string): SQL | undefined {
  const x = c.sql, empty = c.type === 'list' ? sql`coalesce(cardinality(${x}), 0) = 0` : isNumber(c.type) || isDay(c.type) ? sql`(${x}) is null` : sql`${text(c)} = ''`;
  if (op === 'empty') return empty; if (op === 'filled') return sql`not (${empty})`;
  if (isNumber(c.type)) { const n = (v: string) => sql`${Number(v)}::numeric`; return op === 'ge' ? sql`${x} >= ${n(a!)}` : op === 'le' ? sql`${x} <= ${n(a!)}` : op === 'eq' ? sql`${x} = ${n(a!)}` : op === 'ne' ? sql`${x} <> ${n(a!)}` : and(a === undefined ? undefined : sql`${x} >= ${n(a)}`, b === undefined ? undefined : sql`${x} <= ${n(b)}`); }
  if (isDay(c.type)) {
    // So thẳng trên cột ngày để dùng được chỉ mục.
    const from = (v: string) => (c.type === 'time' ? sql`${x} >= ${dayStart(v).toISOString()}::timestamptz` : sql`${x} >= ${v}::date`), to = (v: string) => (c.type === 'time' ? sql`${x} < ${dayStart(v, 1).toISOString()}::timestamptz` : sql`${x} <= ${v}::date`);
    return op === 'ge' ? from(a!) : op === 'le' ? to(a!) : op === 'eq' ? and(from(a!), to(a!)) : and(a === undefined ? undefined : from(a), b === undefined ? undefined : to(b));
  }
  const w = like(plain(a!)), hit = (v: SQL) => (op === 'starts' ? sql`${v} like ${`${w}%`}` : op === 'ends' ? sql`${v} like ${`%${w}`}` : op === 'eq' || op === 'ne' ? sql`${v} = ${plain(a!)}` : sql`${v} like ${`%${w}%`}`), not = op === 'hasNot' || op === 'ne';
  const found = c.type === 'list' ? sql`exists (select 1 from unnest(${x}) as o(v) where ${hit(sql`fold_vi(o.v)`)})` : hit(sql`fold_vi(${text(c)})`);
  return not ? sql`(not (${empty}) and not (${found}))` : found;
}
/** Điều kiện của mọi cột đang lọc; `skip` bỏ qua một cột, dùng khi hỏi các giá trị của chính cột đó. */
export function gridWhere(cols: GridCols, filter: GridFilter | undefined, skip = ''): SQL | undefined {
  return and(...Object.entries(filter ?? {}).filter(([k]) => k !== skip).map(([k, raw]) => {
    const c = Object.hasOwn(cols, k) ? cols[k] : undefined; if (!c) throw new AppError(400, 'Có cột lọc không còn dùng. Hãy bỏ lọc rồi thử lại.'); const f = usable(raw, c.type); if (!f) return undefined;
    return and(f.in ? among(c, f.in) : undefined, f.no ? sql`not (${among(c, f.no)})` : undefined, f.op ? meets(c, f.op, f.a, f.b) : undefined);
  }));
}
/** Thứ tự theo cột người dùng chọn, sau đó mới tới thứ tự sẵn có của danh sách. Ô trống luôn nằm cuối. */
export function gridOrder(cols: GridCols, order: string | undefined, normal: SQL[]): SQL[] {
  const key = order?.replace(/^-/, '') ?? '', c = Object.hasOwn(cols, key) ? cols[key] : undefined; if (!c) return normal; const way = sql.raw(order!.startsWith('-') ? 'desc nulls last' : 'asc nulls last'), codes = Object.keys(c.labels ?? {}).filter(Boolean);
  if (codes.length && c.type !== 'list') return [sql`array_position(array[${list(codes)}]::text[], ${text(c)}) ${way}`, ...normal];
  if (isNumber(c.type) || isDay(c.type)) return [sql`${c.sql} ${way}`, ...normal];
  const s = c.type === 'list' ? sql`nullif(array_to_string(${c.sql}, ', '), '')` : sql`nullif(${text(c)}, '')`; return [sql`fold_vi(${s}) ${way}`, sql`${s} ${way}`, ...normal];
}
const MOST = 1000;
/** Các giá trị đang có của một cột kèm số dòng, sau khi áp dụng mọi bộ lọc khác. `from` mở câu hỏi với đúng các bảng mà điều kiện cần. */
export async function gridValues(cols: GridCols, key: string, find: string, from: (sel: { v: SQL<string>; n: SQL<number> }) => unknown, where: SQL | undefined): Promise<GridValues> {
  const c = Object.hasOwn(cols, key) ? cols[key] : undefined; if (!c) throw new AppError(400, 'Cột này không lọc được'); const w = plain(find.trim());
  const v = isDay(c.type) ? sql<string>`coalesce(left(${dayText(c)}, 7), '')` : c.type === 'list' ? sql<string>`unnest(case when coalesce(cardinality(${c.sql}), 0) = 0 then array['']::text[] else ${c.sql} end)` : sql<string>`${text(c)}`;
  const seek = !w || isDay(c.type) || c.labels ? undefined : c.type === 'list' ? sql`exists (select 1 from unnest(${c.sql}) as o(v) where fold_vi(o.v) like ${`%${like(w)}%`})` : sql`fold_vi(${text(c)}) like ${`%${like(w)}%`}`;
  type Q = { where(w: SQL | undefined): { groupBy(g: SQL): { orderBy(...o: SQL[]): { limit(n: number): Promise<{ v: string | null; n: number }[]> } } } };
  const rows = await (from({ v, n: sql<number>`count(*)::int` }) as Q).where(and(where, seek)).groupBy(sql`1`).orderBy(isDay(c.type) ? sql`1 desc` : sql`2 desc`, sql`1`).limit(MOST + 1);
  const items = rows.slice(0, MOST).map((r) => ({ value: isNumber(c.type) && r.v ? String(Number(r.v)) : r.v ?? '', count: r.n })); return { items: c.type === 'list' && w ? items.filter((x) => plain(x.value).includes(w)) : items, more: rows.length > MOST };
}
