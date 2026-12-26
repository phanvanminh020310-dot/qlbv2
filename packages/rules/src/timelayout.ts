/** Cây tiêu đề nhiều tầng của phần tổng hợp. Màn hình, Excel và PDF cùng dùng nên luôn giống nhau. */
export interface TreeItem { id: number; kind: string; parentId: number | null; name: string; color: string; sortOrder: number; active: boolean }
export const MAX_DEPTH = 4;
/** Nhóm chứa một mục, từ ngoài vào trong. */
export function pathOf<T extends TreeItem>(x: T, by: ReadonlyMap<number, T>): T[] {
  const l: T[] = []; for (let p = x.parentId ? by.get(x.parentId) : undefined; p && !l.includes(p); p = p.parentId ? by.get(p.parentId) : undefined) l.unshift(p);
  return l;
}
/** Các cột theo đúng thứ tự trên bảng. Ẩn một nhóm là ẩn mọi thứ bên trong. */
export function leaves<T extends TreeItem>(items: T[], all = false): T[] {
  const kids = new Map<number, T[]>(), out: T[] = [], seen = new Set<number>(), has = new Set(items.map((x) => x.id));
  for (const x of items) { if (!all && !x.active) continue; const k = x.parentId && has.has(x.parentId) ? x.parentId : 0, l = kids.get(k); if (l) l.push(x); else kids.set(k, [x]); }
  const walk = (k: number) => { for (const x of (kids.get(k) ?? []).sort((a, b) => a.sortOrder - b.sortOrder || Number(b.kind === 'GROUP') - Number(a.kind === 'GROUP') || a.id - b.id)) if (!seen.has(x.id)) { seen.add(x.id); if (x.kind === 'GROUP') walk(x.id); else out.push(x); } };
  walk(0); return out;
}
export interface HeadCell<T> { row: number; col: number; rows: number; cols: number; item: T }
/** Ô tiêu đề đã gộp: hàng 0 là nhóm ngoài cùng, tên cột kéo xuống hàng cuối. */
export function headCells<T extends TreeItem>(items: T[]): { rows: number; cells: HeadCell<T>[]; columns: T[] } {
  const by = new Map(items.map((x) => [x.id, x])), columns = leaves(items), paths = columns.map((c) => pathOf(c, by)), rows = Math.max(0, ...paths.map((p) => p.length)) + 1, cells: HeadCell<T>[] = [];
  for (let r = 0; r < rows - 1; r++) for (let i = 0; i < columns.length;) { const g = paths[i]![r]; let j = i + 1; if (g) { while (j < columns.length && paths[j]![r]?.id === g.id) j++; cells.push({ row: r, col: i, rows: 1, cols: j - i, item: g }); } i = j; }
  columns.forEach((c, i) => { const r = paths[i]!.length; cells.push({ row: r, col: i, rows: rows - r, cols: 1, item: c }); });
  return { rows, cells: cells.sort((a, b) => a.row - b.row || a.col - b.col), columns };
}
