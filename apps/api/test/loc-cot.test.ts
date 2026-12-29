import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { ASSET_COLUMNS, cellOf, columnValues, ownColumns, passes, type ColFilter, type ColumnDef, type GridFilter } from '@qlbs/rules';
import type { AssetField } from '@qlbs/contracts';
import * as t from '../src/db/schema/index.ts';
import { setup, type Jar } from './helpers.ts';

type Item = { id: number; code: string } & Record<string, unknown>;
let x: Awaited<ReturnType<typeof setup>>, boss: Jar, head: Jar, defs: ColumnDef[], all: Item[];
const url = (path: string, q: Record<string, unknown>) => `${path}?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]))}`;
const list = async (filter: GridFilter, more: object = {}, who = boss) => { const r = await x.call(who, 'GET', url('/assets', { filter, pageSize: 200, ...more })); expect(r.code, JSON.stringify(r.body).slice(0, 300)).toBe(200); return r.body as { items: Item[]; total: number; cost: number | null; quantity: number }; };
const values = async (col: string, more: object = {}, who = boss) => (await x.call(who, 'GET', url('/assets/values', { col, ...more }))).body as { items: { value: string; count: number }[]; more: boolean };

beforeAll(async () => {
  x = await setup(); const { db } = x, fields: AssetField[] = [{ key: 'ram', label: 'RAM', type: 'text', options: [], section: 'Cấu hình', inList: true, aliases: [] }, { key: 'ports', label: 'Số cổng', type: 'number', options: [], section: 'Mạng', inList: false, aliases: [] }, { key: 'lease', label: 'Hết hạn thuê', type: 'date', options: [], section: 'Khác', inList: false, aliases: [] }];
  await db.insert(t.assetBooks).values([{ id: 1, code: 'CNTT', name: 'Công nghệ thông tin', prefix: 'CNTT', fields }, { id: 2, code: 'DUOC', name: 'Dược', prefix: 'D', fields: [] }]);
  await db.insert(t.assetGroups).values([{ id: 1, bookId: 1, code: 'MT', name: 'Máy tính', prefix: 'MT' }, { id: 2, bookId: 1, code: 'MI', name: 'Máy in', prefix: 'MI' }, { id: 3, bookId: 2, code: 'TB', name: 'Thiết bị', prefix: 'TB' }]);
  await db.insert(t.places).values([{ id: 1, unitId: 1, code: 'P1', name: 'Phòng hành chính' }]); await db.insert(t.suppliers).values([{ id: 1, name: 'Công ty Ánh Dương' }]);
  const names = ['Máy tính để bàn', 'máy in Canon', 'Bộ phát wifi 100%', 'MÁY QUÉT_1', 'Đầu đọc thẻ'], specs = ['', 'RAM 8GB, SSD', 'Core i5', 'core I5', '100% mới'], status = ['USED', 'STORED', 'BROKEN', 'REPAIR'] as const;
  await db.insert(t.assets).values(Array.from({ length: 60 }, (_, i) => ({ bookId: i % 7 === 0 ? 2 : 1, groupId: i % 7 === 0 ? 3 : 1 + (i % 2), code: `TS-${i + 1}`, name: names[i % 5]!, specs: specs[(i * 3) % 5]!, serial: i % 4 ? `SN${i}` : '', unitId: i % 5 === 0 ? null : 1 + (i % 2), placeId: i % 6 === 1 ? 1 : null, holderId: i % 9 === 0 ? 2 : null, status: status[i % 4]!, cost: i % 3 ? i * 1_500_000 + 0.5 * (i % 2) : 0, worn: i % 3 ? i * 100_000 : 0,
    supplierId: i % 8 === 0 ? 1 : null, madeYear: i % 5 ? 2015 + (i % 8) : null, gotOn: i % 4 ? `20${18 + (i % 7)}-0${1 + (i % 9)}-15` : null, quantity: 1 + (i % 3), unitName: 'Cái', extra: i % 7 ? { ...(i % 3 ? { ram: i % 2 ? 'RAM 8GB' : '16GB' } : {}), ...(i % 4 ? { ports: String(i) } : {}), ...(i % 5 ? { lease: `2027-0${1 + (i % 9)}-01` } : {}) } : {}, countedAt: i % 6 ? new Date(Date.UTC(2026, i % 12, 10, 15 + (i % 6))) : null })) as (typeof t.assets.$inferInsert)[]);
  boss = (await x.login('quantri')).cookie; head = (await x.login('truongkhoa')).cookie; defs = [...ASSET_COLUMNS, ...ownColumns([{ name: 'CNTT', fields }])]; all = (await list({})).items;
}, 60_000);
afterAll(() => x.close());

it('dữ liệu thử đủ dòng', () => expect(all).toHaveLength(60));
describe('cơ sở dữ liệu lọc ra đúng những dòng mà quy tắc chung cho qua', () => {
  const text: ColFilter[] = [{ op: 'has', a: 'may' }, { op: 'has', a: '100%' }, { op: 'has', a: '_1' }, { op: 'hasNot', a: 'core' }, { op: 'starts', a: 'MÁY' }, { op: 'ends', a: 'gb' }, { op: 'eq', a: 'core i5' }, { op: 'ne', a: 'core i5' }, { op: 'empty' }, { op: 'filled' }], number: ColFilter[] = [{ op: 'ge', a: '20' }, { op: 'le', a: '15tr' }, { op: 'between', a: '3', b: '30' }, { op: 'between', b: '2018' }, { op: 'eq', a: '3' }, { op: 'ne', a: '3' }, { op: 'empty' }, { op: 'filled' }],
    day: ColFilter[] = [{ op: 'ge', a: '2022-03-15' }, { op: 'le', a: '2026-06-11' }, { op: 'eq', a: '2026-04-11' }, { op: 'between', a: '2021-01-01', b: '2026-12-31' }, { op: 'empty' }, { op: 'filled' }, { in: ['2022', '2026-03'] }, { no: ['2026', '2023-06'] }, { in: ['', '2024'] }];
  it.each(['code', 'name', 'specs', 'serial', 'group', 'book', 'unit', 'place', 'holder', 'status', 'condition', 'supplier', 'cost', 'worn', 'left', 'quantity', 'madeYear', 'gotOn', 'countedAt', 'dueOn', 'x.ram', 'x.ports', 'x.lease'])('cột %s', async (key) => {
    const d = defs.find((c) => c.key === key)!, kind = d.type, own = [...new Set(all.map((r) => { const v = cellOf(r, key); return v === null || v === undefined ? '' : String(v); }))], some = kind === 'time' ? [] : own.filter((_, i) => i % 3 === 0);
    const tries: ColFilter[] = [...(kind === 'text' ? text : kind === 'number' || kind === 'money' ? number : kind === 'date' || kind === 'time' ? day : []), ...(some.length ? [{ in: some }, { no: some }, { in: [...some, ''] }] : []), { in: [] }];
    for (const f of tries) expect((await list({ [key]: f })).items.map((r) => r.id).sort((a, b) => a - b), `${key} ${JSON.stringify(f)}`).toEqual(all.filter((r) => passes(kind === 'money' && cellOf(r, key) === 0 ? null : cellOf(r, key), f, kind)).map((r) => r.id).sort((a, b) => a - b));
  });
  it('nhiều cột cùng lúc, tổng tính theo đúng phần đã lọc', async () => {
    const f: GridFilter = { name: { op: 'has', a: 'may' }, cost: { op: 'ge', a: '10tr' }, status: { no: ['BROKEN'] } }, r = await list(f), want = all.filter((i) => Object.entries(f).every(([k, v]) => passes(cellOf(i, k), v, defs.find((c) => c.key === k)!.type)));
    expect(want.length).toBeGreaterThan(3); expect(r.total).toBe(want.length); expect(r.cost).toBeCloseTo(want.reduce((n, i) => n + Number(i.cost), 0), 2); expect(r.quantity).toBe(want.reduce((n, i) => n + Number(i.quantity), 0));
  });
});
describe('sắp xếp', () => {
  it.each(['specs', 'cost', 'gotOn', 'x.ports', 'holder'])('%s: ô trống luôn nằm cuối ở cả hai chiều', async (key) => {
    for (const order of [key, `-${key}`]) { const v = (await list({}, { order })).items.map((r) => cellOf(r, key)).map((y) => (key === 'cost' && y === 0) || y === null || y === undefined || y === ''), first = v.indexOf(true); expect(first).toBeGreaterThan(0); expect(v.slice(first).every(Boolean)).toBe(true); }
  });
  it('trạng thái xếp theo vòng đời, không theo bảng chữ cái', async () => { const v = [...new Set((await list({}, { order: 'status' })).items.map((r) => r.status))]; expect(v).toEqual(['STORED', 'USED', 'REPAIR', 'BROKEN']); });
  it('tiền xếp ngược', async () => { const v = (await list({}, { order: '-cost' })).items.map((r) => Number(r.cost)); expect(v).toEqual([...v].sort((a, b) => b - a)); });
});
describe('giá trị để chọn', () => {
  it('đếm đúng số dòng, bỏ qua bộ lọc của chính cột đó, theo các cột còn lại', async () => {
    const f: GridFilter = { status: { in: ['USED'] }, unit: { in: ['Khoa Nội'] } }, v = await values('status', { filter: f }), want = new Map<string, number>(); for (const r of all.filter((i) => i.unit === 'Khoa Nội')) want.set(String(r.status), (want.get(String(r.status)) ?? 0) + 1);
    expect(new Map(v.items.map((i) => [i.value, i.count]))).toEqual(want);
  });
  it('tìm không cần gõ dấu', async () => expect((await values('name', { find: 'may' })).items.map((i) => i.value).sort()).toEqual([...new Set(all.map((i) => String(i.name)).filter((n) => /^máy /i.test(n)))].sort()));
  it.each(['name', 'specs', 'status', 'gotOn', 'countedAt', 'madeYear', 'x.ram', 'x.lease'])('%s: trình duyệt tự đếm ra giống máy chủ', async (key) => { const d = defs.find((c) => c.key === key)!, flat = (l: { value: string; count: number }[]) => l.map((i) => `${i.value}=${i.count}`).sort(); expect(flat((await values(key)).items)).toEqual(flat(columnValues(all, d))); });
  it('ngày gom theo tháng, số bỏ số 0 thừa', async () => { expect((await values('gotOn')).items.every((i) => i.value === '' || /^\d{4}-\d\d$/.test(i.value))).toBe(true); expect((await values('cost')).items.map((i) => i.value)).toContain('1500000.5'); });
});
describe('chặn', () => {
  it('người xem theo khoa chỉ thấy giá trị có trong danh sách của mình và không dò được nguyên giá', async () => {
    const mine = (await list({}, {}, head)).items; expect(mine.length).toBeLessThan(all.length); expect((await values('code', {}, head)).items.map((i) => i.value).sort()).toEqual(mine.map((i) => i.code).sort()); for (const path of [url('/assets', { filter: { cost: { op: 'ge', a: '1' } } }), url('/assets/values', { col: 'cost' })]) expect((await x.call(head, 'GET', path)).code).toBe(400); expect((await list({}, { order: '-cost' }, head)).items.length).toBeGreaterThan(0); });
  it('cột lạ, bộ lọc hỏng', async () => { expect((await x.call(boss, 'GET', url('/assets', { filter: { constructor: { op: 'empty' } } }))).code).toBe(400); expect((await x.call(boss, 'GET', '/assets?filter=%7Bhong')).code).toBe(400); expect((await x.call(boss, 'GET', url('/assets/values', { col: "code'--" }))).code).toBe(400); });
});
it('Excel ra đúng các cột đang xem, đúng thứ tự, đúng phần đã lọc', async () => {
  const r = await x.app.inject({ method: 'GET', url: `/api${url('/assets/export', { cols: 'code,x.ram,cost,status', filter: { name: { op: 'has', a: 'canon' } } })}`, cookies: boss }); expect(r.statusCode).toBe(200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.rawPayload as never); const rows: string[][] = []; wb.worksheets[0]!.eachRow((w) => { rows.push((w.values as unknown[]).slice(1).map((v) => String(v ?? ''))); }); const top = rows.findIndex((w) => w[0] === 'Mã');
  expect(rows[top]).toEqual(['Mã', 'RAM', 'Nguyên giá', 'Trạng thái']); expect(rows.length - top - 2).toBe(all.filter((i) => String(i.name).startsWith('máy in Canon')).length); expect(rows.at(-1)![0]).toBe('Cộng');
});
describe('cách bày bảng', () => {
  it('mỗi người một kiểu, về mặc định được, người có quyền đặt kiểu chung', async () => {
    const mine = { cols: ['code', 'specs'], widths: { specs: 320 } }; expect((await x.call(head, 'PUT', '/layouts/tai-san', mine)).code).toBe(200); await x.call(head, 'PUT', '/layouts/tai-san', { ...mine, cols: ['code'] });
    expect((await x.call(head, 'GET', '/layouts')).body).toEqual({ mine: { 'tai-san': { cols: ['code'], widths: { specs: 320 } } }, shared: {} }); expect((await x.call(boss, 'GET', '/layouts')).body.mine).toEqual({});
    expect((await x.call(head, 'PUT', '/layouts/tai-san/shared', mine)).code).toBe(403); expect((await x.call(boss, 'PUT', '/layouts/tai-san/shared', mine)).code).toBe(200); await x.call(boss, 'PUT', '/layouts/tai-san/shared', { ...mine, cols: ['name'] });
    await x.call(head, 'DELETE', '/layouts/tai-san'); expect((await x.call(head, 'GET', '/layouts')).body).toEqual({ mine: {}, shared: { 'tai-san': { cols: ['name'], widths: { specs: 320 } } } }); expect((await x.call(head, 'PUT', '/layouts/tai-san', { cols: [] })).code).toBe(400);
  });
});
