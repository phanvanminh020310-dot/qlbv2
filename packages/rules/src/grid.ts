/** Lọc và sắp xếp theo từng cột như Excel. Máy chủ và trình duyệt dùng chung quy tắc này để hai nơi luôn hiểu giống nhau. */

/** year số năm, viết liền không ngăn hàng nghìn · text chữ tự do · pick chọn trong danh sách có sẵn · list một ô nhiều giá trị · date ngày · time ngày kèm giờ */
export type ColType = 'text' | 'pick' | 'list' | 'number' | 'money' | 'year' | 'date' | 'time';
export const FILTER_OPS = ['has', 'hasNot', 'starts', 'ends', 'eq', 'ne', 'ge', 'le', 'between', 'empty', 'filled'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];
/** `op` là điều kiện; `in` là các giá trị được chọn; `no` là các giá trị bị bỏ ra. Ô trống là chuỗi rỗng. Ngày chọn được cả năm (2024) hoặc cả tháng (2024-03). */
export interface ColFilter { op?: FilterOp; a?: string; b?: string; in?: string[]; no?: string[] }
export type GridFilter = Record<string, ColFilter>;
export type CellValue = string | number | null | undefined | string[];

/** Một cột của danh sách. Khai một lần, dùng cho bảng trên màn hình, bộ lọc ở máy chủ và tệp Excel. */
export interface ColumnDef { key: string; label: string; type: ColType; /** Độ rộng lúc đầu, tính bằng điểm ảnh. */ width: number; /** Lúc đầu không hiện, người dùng tự thêm. */ off?: boolean; /** Tên nhóm trong bảng chọn cột. */ group?: string; /** Tên hiện ra của từng mã, theo thứ tự muốn xếp. */ labels?: Record<string, string>; /** Có dòng cộng ở cuối bảng. */ sum?: boolean; /** Chữ dài, gần như mỗi dòng mỗi khác: chỉ lọc theo điều kiện, không bày danh sách giá trị. */ long?: boolean }

/** Giá trị của một ô. Cột có tên dạng `x.ten` lấy từ phần ô riêng của dòng đó, `a.ten` lấy từ hồ sơ tài sản đi kèm dòng. */
export const cellOf = (row: object, key: string): CellValue => { const r = row as Record<string, unknown>; if (key.startsWith('a.')) return r.asset ? cellOf(r.asset, key.slice(2)) : undefined; return (key.startsWith('x.') ? (r.extra as Record<string, unknown> | undefined)?.[key.slice(2)] : r[key]) as CellValue; };

export const isNumber = (t: ColType) => t === 'number' || t === 'money' || t === 'year';
export const isDay = (t: ColType) => t === 'date' || t === 'time';
const TEXT_OPS: Partial<Record<FilterOp, string>> = { has: 'Có chứa', hasNot: 'Không chứa', starts: 'Bắt đầu bằng', ends: 'Kết thúc bằng', eq: 'Đúng bằng', ne: 'Khác', empty: 'Để trống', filled: 'Có dữ liệu' };
const NUMBER_OPS: Partial<Record<FilterOp, string>> = { ge: 'Từ mức này trở lên', le: 'Đến mức này trở xuống', between: 'Trong khoảng', eq: 'Đúng bằng', ne: 'Khác', empty: 'Để trống', filled: 'Có dữ liệu' };
const DAY_OPS: Partial<Record<FilterOp, string>> = { between: 'Trong khoảng', ge: 'Từ ngày', le: 'Đến ngày', eq: 'Đúng ngày', empty: 'Để trống', filled: 'Có dữ liệu' };
/** Các điều kiện dùng được cho một loại cột, theo thứ tự hiện ra. */
export const opsFor = (t: ColType) => (t === 'pick' ? {} : isNumber(t) ? NUMBER_OPS : isDay(t) ? DAY_OPS : TEXT_OPS);
export const opInputs = (op?: FilterOp) => (!op || op === 'empty' || op === 'filled' ? 0 : op === 'between' ? 2 : 1);
export const sortLabels = (t: ColType): [string, string] => (isNumber(t) ? ['Nhỏ đến lớn', 'Lớn đến nhỏ'] : isDay(t) ? ['Cũ đến mới', 'Mới đến cũ'] : t === 'pick' ? ['Xuôi', 'Ngược'] : ['A đến Z', 'Z đến A']);

const FROM = 'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ', TO = 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd';
/** Bỏ dấu và chữ hoa; phải khớp với hàm `fold_vi` trong cơ sở dữ liệu. */
export const foldVi = (s: string) => s.normalize('NFC').toLowerCase().replace(/./gu, (c) => TO[FROM.indexOf(c)] ?? c);

/** Đọc số người dùng gõ: 1.250.000 · 12,5 · 5tr · 1,2 tỷ. Không đọc được thì trả null. */
export function readNumber(raw: string): number | null {
  const m = /^(-?[\d.,\s]+)\s*(k|nghin|ngan|tr|trieu|ty|ti)?$/.exec(foldVi(raw.trim()).replace(/[₫%]|\bdong\b/g, '').trim()); if (!m) return null;
  let s = m[1]!.replace(/\s/g, '');
  // Dấu chấm ngăn hàng nghìn, dấu phẩy là phần lẻ. Riêng 12.5 (một dấu chấm, không đủ ba số sau) hiểu là phần lẻ.
  s = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  const n = Number(s); return s === '' || !Number.isFinite(n) ? null : n * ({ k: 1e3, nghin: 1e3, ngan: 1e3, tr: 1e6, trieu: 1e6, ty: 1e9, ti: 1e9 }[m[2] ?? ''] ?? 1);
}

/** Ngày theo giờ Việt Nam của một mốc thời gian. */
export const dayOfTime = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 10);
/** Bộ lọc thật sự có tác dụng; điều kiện còn thiếu giá trị thì coi như chưa lọc. */
export function usable(f: ColFilter | undefined, type: ColType): ColFilter | null {
  if (!f) return null; const out: ColFilter = {}, day = (x?: string) => (x && /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x)) ? x : undefined), val = (x?: string) => (isNumber(type) ? (x === undefined || readNumber(x) === null ? undefined : String(readNumber(x))) : isDay(type) ? day(x) : x?.trim() || undefined);
  if (f.op && f.op in opsFor(type)) { const n = opInputs(f.op), a = val(f.a), b = val(f.b); if (n === 0) out.op = f.op; else if (n === 1 && a !== undefined) Object.assign(out, { op: f.op, a }); else if (n === 2 && (a !== undefined || b !== undefined)) Object.assign(out, { op: f.op, ...(a !== undefined ? { a } : {}), ...(b !== undefined ? { b } : {}) }); }
  if (f.in) out.in = f.in; if (f.no?.length) out.no = f.no;
  return out.op || out.in || out.no ? out : null;
}
const dayOf = (v: string, type: ColType) => (type === 'time' && v.length > 10 ? dayOfTime(v) : v.slice(0, 10));

/** Một ô có qua được bộ lọc không. Ô trống chỉ khớp khi chọn đúng mục trống. */
export function passes(value: CellValue, raw: ColFilter | undefined, type: ColType): boolean {
  const f = usable(raw, type); if (!f) return true;
  const cells = (Array.isArray(value) ? value : [value]).map((x) => (x === null || x === undefined ? '' : String(x))).filter(Boolean), blank = !cells.length, vals = isDay(type) ? cells.map((c) => dayOf(c, type)) : cells;
  const among = (l: string[]) => { const s = new Set(l); return blank ? s.has('') : vals.some((v) => s.has(v) || (isDay(type) && (s.has(v.slice(0, 4)) || s.has(v.slice(0, 7))))); };
  if (f.in && !among(f.in)) return false; if (f.no && among(f.no)) return false;
  if (!f.op) return true; if (f.op === 'empty') return blank; if (f.op === 'filled') return !blank; if (blank) return false;
  if (isNumber(type)) { const n = Number(vals[0]), a = f.a === undefined ? -Infinity : Number(f.a), b = f.b === undefined ? Infinity : Number(f.b); return f.op === 'ge' ? n >= a : f.op === 'le' ? n <= a : f.op === 'eq' ? n === a : f.op === 'ne' ? n !== a : n >= a && n <= b; }
  if (isDay(type)) { const d = vals[0]!; return f.op === 'ge' ? d >= f.a! : f.op === 'le' ? d <= f.a! : f.op === 'eq' ? d === f.a : d >= (f.a ?? '') && d <= (f.b ?? '9999'); }
  const w = foldVi(f.a!), t = vals.map(foldVi);
  return f.op === 'has' ? t.some((x) => x.includes(w)) : f.op === 'hasNot' ? !t.some((x) => x.includes(w)) : f.op === 'starts' ? t.some((x) => x.startsWith(w)) : f.op === 'ends' ? t.some((x) => x.endsWith(w)) : f.op === 'eq' ? t.some((x) => x === w) : !t.some((x) => x === w);
}
const vi = new Intl.Collator('vi', { numeric: true, sensitivity: 'accent' });
/** So hai ô để sắp xếp. Ô trống luôn nằm cuối, dù xếp xuôi hay ngược. `order` là thứ tự có sẵn của cột chọn trong danh sách. */
export function compareCells(x: CellValue, y: CellValue, type: ColType, down = false, order?: string[]): number {
  const flat = (v: CellValue) => (Array.isArray(v) ? v.join(', ') : v === null || v === undefined ? '' : v), a = flat(x), b = flat(y); if (a === '' || b === '') return a === b ? 0 : a === '' ? 1 : -1;
  const at = (v: string | number) => { const i = order!.indexOf(String(v)); return i < 0 ? order!.length : i; }, n = order ? at(a) - at(b) : isNumber(type) ? Number(a) - Number(b) : isDay(type) ? (a < b ? -1 : a > b ? 1 : 0) : vi.compare(String(a), String(b));
  return down ? -n : n;
}

const dmy = (d: string) => d.split('-').reverse().join('/'), vn = (n: string) => Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
/** Tên hiện ra của một giá trị trong danh sách lọc. */
export const valueLabel = (v: string, type: ColType, labels?: Record<string, string>) => (v === '' ? 'Trống' : labels?.[v] ?? (type === 'year' ? v : isNumber(type) ? vn(v) : isDay(type) ? (v.length === 4 ? `Năm ${v}` : v.length === 7 ? `Tháng ${dmy(v)}` : dmy(v)) : v));
/** Nói lại bộ lọc bằng lời, để hiện trên thẻ phía trên bảng. */
export function describeFilter(raw: ColFilter, type: ColType, labels?: Record<string, string>, most = 2): string {
  const f = usable(raw, type); if (!f) return ''; const v = (x: string) => (type === 'year' ? x : isNumber(type) ? vn(x) : isDay(type) ? dmy(x) : `"${x}"`), out: string[] = [], some = (l: string[]) => { const s = l.slice(0, most).map((x) => valueLabel(x, type, labels)).join(', '); return l.length > most ? `${s} và ${l.length - most} mục khác` : s; };
  if (f.op) out.push(f.op === 'empty' ? 'để trống' : f.op === 'filled' ? 'có dữ liệu' : f.op === 'between' ? (f.a === undefined ? `đến ${v(f.b!)}` : f.b === undefined ? `từ ${v(f.a)}` : `từ ${v(f.a)} đến ${v(f.b)}`) : `${{ has: 'chứa', hasNot: 'không chứa', starts: 'bắt đầu bằng', ends: 'kết thúc bằng', eq: '=', ne: 'khác', ge: 'từ', le: 'đến' }[f.op]} ${v(f.a!)}`);
  if (f.in) out.push(f.in.length ? some(f.in) : 'không chọn mục nào'); if (f.no) out.push(`trừ ${some(f.no)}`); return out.join('; ');
}
/** Nói lại cả bộ lọc của một bảng, để ghi trên bản in và nút in. */
export const filterText = (defs: ColumnDef[], filter: GridFilter | undefined, most = 6): string => Object.entries(filter ?? {}).flatMap(([k, f]) => { const d = defs.find((c) => c.key === k), s = d && describeFilter(f, d.type, d.labels, most); return s ? [`${d.label}: ${s}`] : []; }).join('; ');

/** Lọc và xếp một danh sách đã tải hết về trình duyệt. Cho cùng kết quả như máy chủ làm với danh sách lớn. */
export function applyGrid<T extends object>(rows: T[], defs: ColumnDef[], filter: GridFilter | undefined, order?: string, value: (r: T, key: string) => CellValue = cellOf, skip = ''): T[] {
  const on = Object.entries(filter ?? {}).flatMap(([k, f]) => { const d = k === skip ? undefined : defs.find((c) => c.key === k), u = d && usable(f, d.type); return d && u ? [{ k, u, t: d.type }] : []; }), out = on.length ? rows.filter((r) => on.every((f) => passes(value(r, f.k), f.u, f.t))) : [...rows];
  const down = !!order?.startsWith('-'), d = defs.find((c) => c.key === order?.replace(/^-/, '')); if (!d) return out; const codes = d.labels && d.type !== 'list' ? Object.keys(d.labels) : undefined;
  return out.map((r, i) => ({ r, i, v: value(r, d.key) })).sort((a, b) => compareCells(a.v, b.v, d.type, down, codes) || a.i - b.i).map((x) => x.r);
}
/** Các giá trị đang có của một cột kèm số dòng, tính ngay trong trình duyệt. */
export function columnValues<T extends object>(rows: T[], def: ColumnDef, value: (r: T, key: string) => CellValue = cellOf): { value: string; count: number }[] {
  const n = new Map<string, number>(), put = (v: string) => n.set(v, (n.get(v) ?? 0) + 1);
  for (const r of rows) { const v = value(r, def.key), l = (Array.isArray(v) ? v : [v]).map((x) => (x === null || x === undefined ? '' : String(x))); if (!l.length || (l.length === 1 && !l[0])) put(''); else for (const x of l) put(isDay(def.type) ? dayOf(x, def.type).slice(0, 7) : x); }
  return [...n].map(([v, count]) => ({ value: v, count })).sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : 1));
}
