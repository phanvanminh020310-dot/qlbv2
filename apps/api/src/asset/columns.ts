/** Giá trị từng cột của danh sách tài sản, viết bằng câu hỏi con để đặt được vào mọi câu hỏi có bảng `assets`. */
import { sql, type SQL } from 'drizzle-orm';
import type { AssetField, Me } from '@qlbs/contracts';
import { ASSET_COLUMNS, MONEY_COLUMNS, foldVi, ownColumns, type ColumnDef } from '@qlbs/rules';
import { assetBooks as b } from '../db/schema/index.ts';
import type { GridCols } from '../lib/grid.ts';
import { seesMoney, type Reader } from './store.ts';

const own = (key: string) => sql`(assets.extra->>${key}::text)`;
/** Thông số kỹ thuật đầy đủ: ô thông số chung ghép với các ô riêng thuộc phần Cấu hình (RAM, ổ cứng, màn hình…), bỏ phần đã ghi sẵn. */
const specsOf = (fields: AssetField[]): SQL => {
  const keys = [...new Set(fields.filter((f) => foldVi(f.section).startsWith('cau hinh')).map((f) => f.key))]; if (!keys.length) return sql`assets.specs`;
  return sql`concat_ws(', ', nullif(btrim(assets.specs), ''), ${sql.join(keys.map((k) => sql`case when position(lower(btrim(${own(k)})) in lower(assets.specs)) = 0 then nullif(btrim(${own(k)}), '') end`), sql`, `)})`;
};
/** Tên hiện ra của tài sản: tên ghép thông số kỹ thuật, ví dụ "Máy tính Core i3-13100, RAM 8GB, SSD 256GB". Ghép lúc đọc nên sửa thông số là tên đổi theo; hồ sơ vẫn giữ tên gốc để gộp dòng ở Bảng tổng hợp kiểm kê.
 *  Thông số đã mở đầu bằng tên ("Laptop Dell…") hoặc tên đã chứa thông số thì không lặp lại. */
export const FULL_NAME = sql<string>`(select case when z.sp = '' or position(lower(z.sp) in lower(z.nm)) > 0 then z.nm when lower(z.sp) like replace(replace(lower(z.nm), '%', '\\%'), '_', '\\_') || ' %' then z.sp else z.nm || ' ' || z.sp end
  from (select btrim(assets.name) nm, btrim(regexp_replace(concat_ws(', ', nullif(btrim(assets.specs), ''), (select string_agg(btrim(assets.extra->>(f.v->>'key')), ', ' order by f.i) from asset_books bk cross join lateral jsonb_array_elements(bk.fields) with ordinality f(v, i)
    where bk.id = assets.book_id and fold_vi(f.v->>'section') like 'cau hinh%' and btrim(assets.extra->>(f.v->>'key')) <> '' and position(lower(btrim(assets.extra->>(f.v->>'key'))) in lower(assets.specs)) = 0)), '\\s+', ' ', 'g')) sp) z)`;
export interface AssetColumns { defs: ColumnDef[]; cols: GridCols; specs: SQL<string> }
export async function assetColumns(db: Reader, me: Me): Promise<AssetColumns> {
  const books = await db.select({ name: b.name, shortName: b.shortName, fields: b.fields }).from(b).orderBy(b.sortOrder, b.id), extra = ownColumns(books.map((x) => ({ name: x.shortName || x.name, fields: x.fields }))), money = seesMoney(me), defs = [...ASSET_COLUMNS, ...extra].filter((c) => money || !MONEY_COLUMNS.includes(c.key)), specs = specsOf(books.flatMap((x) => x.fields));
  const name = (table: string, col: string) => sql.raw(`(select x.name from ${table} x where x.id = assets.${col})`), plain = (col: string) => sql.raw(`assets.${col}`);
  const from: Record<string, SQL> = {
    code: plain('code'), name: FULL_NAME, specs, hostname: plain('hostname'), model: sql`coalesce(${name('asset_models', 'model_id')}, assets.model_name)`, serial: plain('serial'), group: name('asset_groups', 'group_id'), book: name('asset_books', 'book_id'), unitName: plain('unit_name'), quantity: plain('quantity'),
    unit: sql`coalesce(${name('units', 'unit_id')}, case when assets.status = 'STORED' then 'Trong kho' else 'Chưa giao' end)`, place: name('places', 'place_id'), holder: sql`(select x.full_name from people x where x.id = assets.holder_id)`, status: plain('status'), condition: plain('condition'), grade: plain('grade'),
    cost: sql`nullif(assets.cost, 0)`, worn: sql`nullif(assets.worn, 0)`, left: sql`case when assets.cost > 0 then assets.cost - assets.worn end`, rate: plain('rate'), lifeMonths: plain('life_months'), wornYear: sql`nullif(assets.worn_year, 0)`,
    maker: plain('maker'), madeIn: plain('made_in'), madeYear: plain('made_year'), gotOn: plain('got_on'), usedOn: plain('used_on'), fund: name('catalog_items', 'fund_id'), supplier: name('suppliers', 'supplier_id'), papers: plain('papers'),
    dueOn: sql`(select min(x.due_on) from asset_dues x where x.asset_id = assets.id)`, countedAt: plain('counted_at'), note: plain('note'), createdAt: plain('created_at'), updatedAt: plain('updated_at'),
  };
  const cell = (d: ColumnDef): SQL => { if (!d.key.startsWith('x.')) return from[d.key]!; const v = own(d.key.slice(2)); return d.type === 'number' ? sql`case when ${v} ~ '^-?[0-9]+([.][0-9]+)?$' then ${v}::numeric end` : d.type === 'date' ? sql`case when ${v} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then ${v}::date end` : v; };
  return { defs, specs: specs as SQL<string>, cols: Object.fromEntries(defs.map((d) => [d.key, { type: d.type, sql: cell(d), labels: d.labels }])) };
}
