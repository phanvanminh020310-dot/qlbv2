/** Các cột và điều kiện lọc của bảng dòng kiểm kê; danh sách trên màn hình, tệp Excel và bản in cùng dùng nên luôn ra đúng một tập dòng. */
import { and, eq, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import type { LineQuery, Me } from '@qlbs/contracts';
import { LINE_COLUMNS, LINE_HAS, LINE_SHOWS, attachedColumns, codeInTag, filterText, type ColumnDef } from '@qlbs/rules';
import { assets as a, stocktakeLines as sl } from '../db/schema/index.ts';
import { at, gridCols, gridWhere, nameIn, type GridCols } from '../lib/grid.ts';
import { has } from '../lib/text.ts';
import { FULL_NAME, assetColumns } from './columns.ts';
import { counted, type Reader } from './store.ts';

const own1 = at('stocktake_lines'), asset = (col: string) => sql.raw(`(select x.${col} from assets x where x.id = stocktake_lines.asset_id)`);
const LINE_COLS = gridCols(LINE_COLUMNS, { code: sql`coalesce(${asset('code')}, stocktake_lines.code)`, name: sql`coalesce(${asset('name')}, 'Chưa có hồ sơ')`, specs: asset('specs'), serial: asset('serial'), hostname: asset('hostname'), bookUnit: sql`coalesce(${nameIn('units', 'stocktake_lines.book_unit_id')}, case when stocktake_lines.expected then 'Trong kho' end)`, bookPlace: nameIn('places', 'stocktake_lines.book_place_id'), bookCondition: own1('book_condition'),
  unit: sql`case when stocktake_lines.state = 'SEEN' then coalesce(${nameIn('units', 'stocktake_lines.unit_id')}, 'Trong kho') end`, place: nameIn('places', 'stocktake_lines.place_id'), condition: own1('condition'), result: own1('result'), by: nameIn('people', 'stocktake_lines."by"', 'full_name'), at: own1('at'), note: own1('note'), settle: own1('settle'), voucher: nameIn('vouchers', 'stocktake_lines.voucher_id', 'code') });
/** Dòng thuộc khoa nào: theo sổ, hoặc nơi quét thấy nếu là tài sản thừa. */
export const lineUnit = sql<number | null>`case when ${sl.expected} then ${sl.bookUnitId} else ${sl.unitId} end`;

export interface LineGrid { defs: ColumnDef[]; cols: GridCols; specs: SQL<string>; /** Cùng các cột đó nhưng đọc thẳng từ hồ sơ, cho tài sản đã rời sổ nên không có dòng kiểm kê. */ gone: GridCols }
/** `open`: được xem số theo sổ. `full`: được xem mọi ô của hồ sơ. Không được xem cột nào thì cũng không lọc được theo cột đó. */
export async function lineGrid(db: Reader, me: Me, open: boolean, full: boolean): Promise<LineGrid> {
  const own = await assetColumns(db, me), base = LINE_COLUMNS.filter((c) => open || !c.book), extra = open && full ? attachedColumns(LINE_COLUMNS, own.defs, LINE_HAS) : [], from = (k: string) => own.cols[k.slice(2)]!, name = (table: string, col: string) => nameIn(table, `assets.${col}`);
  const same = Object.fromEntries(LINE_HAS.map((k) => [k, own.cols[k]!])), book: GridCols = { bookUnit: { type: 'text', sql: sql`coalesce(${name('units', 'unit_id')}, 'Trong kho')` }, bookPlace: { type: 'text', sql: name('places', 'place_id') }, bookCondition: own.cols.condition! };
  return { defs: [...base, ...extra], specs: own.specs, gone: { ...same, ...book, ...Object.fromEntries(extra.map((c) => [c.key, from(c.key)])) },
    cols: { ...Object.fromEntries(base.map((c) => [c.key, LINE_COLS[c.key]!])), name: { type: 'text', sql: sql`case when ${isNotNull(a.id)} then ${FULL_NAME} else 'Chưa có hồ sơ' end` }, specs: { type: 'text', sql: sql`case when ${isNotNull(a.id)} then ${own.specs} end` }, ...Object.fromEntries(extra.map((c) => [c.key, { ...from(c.key), sql: sql`case when ${isNotNull(a.id)} then ${from(c.key).sql} end` }])) } };
}
/** Câu hỏi phải có sẵn bảng `assets` ghép theo dòng. */
export function lineFilter(q: Pick<LineQuery, 'q' | 'show' | 'unitId' | 'placeId' | 'filter'>, cols: GridCols, skip = ''): SQL | undefined {
  const show: Record<LineQuery['show'], SQL | undefined> = { ALL: undefined, WAIT: eq(sl.state, 'WAIT'), SEEN: eq(sl.state, 'SEEN'), DIFF: sql`${sl.result} not in ('', 'MATCH')`, MATCH: eq(sl.result, 'MATCH'), MOVED: eq(sl.result, 'MOVED'), WORN: eq(sl.result, 'WORN'), MISSING: eq(sl.result, 'MISSING'), EXTRA: eq(sl.result, 'EXTRA'), UNKNOWN: eq(sl.result, 'UNKNOWN'), CHANGED: sql`${sl.sync} <> ''` }, code = codeInTag(q.q);
  return and(q.show === 'CHANGED' ? undefined : counted, show[q.show], q.unitId === undefined ? undefined : q.unitId ? sql`${lineUnit} = ${q.unitId}` : sql`${lineUnit} is null`, q.placeId ? sql`case when ${sl.expected} then ${sl.bookPlaceId} else ${sl.placeId} end = ${q.placeId}` : undefined, code ? or(has(a.search, code), sql`fold_vi(${sl.code}) like ${`%${code.toLowerCase()}%`}`) : undefined, gridWhere(cols, q.filter, skip));
}
/** Nói lại phần đang lọc bằng lời, để ghi trên bản in. Trống là không lọc gì. */
export const lineSaid = (q: Pick<LineQuery, 'q' | 'show' | 'filter'>, defs: ColumnDef[]) => [LINE_SHOWS[q.show] && `Chỉ ${LINE_SHOWS[q.show]}`, q.q && `Tìm "${q.q}"`, filterText(defs, q.filter)].filter(Boolean).join('; ');
