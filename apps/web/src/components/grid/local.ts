/** Lọc, xếp, chia trang ngay trong trình duyệt, cho những danh sách đã tải hết. */
import { useCallback, useMemo, useState } from 'react';
import { applyGrid, cellOf, columnValues, type CellValue, type ColumnDef } from '@qlbs/rules';
import type { AskValues, GridState } from './filter.tsx';

export function useLocalGrid<T extends object>(rows: T[] | undefined, defs: ColumnDef[], { value = cellOf, size: first = 50, start = {} }: { value?: (r: T, key: string) => CellValue; size?: number; start?: GridState } = {}) {
  const [state, setState] = useState<GridState>(start), [page, setPage] = useState(1), [size, setSize] = useState(first), list = useMemo(() => rows ?? [], [rows]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- hàm `value` chỉ đọc từ dòng nên không cần theo dõi
  const all = useMemo(() => applyGrid(list, defs, state.filter, state.order, value), [list, defs, state]), pages = Math.max(1, Math.ceil(all.length / size)), at = Math.min(page, pages);
  const ask: AskValues = useCallback((col) => { const d = defs.find((c) => c.key === col); return Promise.resolve({ items: d ? columnValues(applyGrid(list, defs, state.filter, undefined, value, col), d, value) : [], more: false }); }, [list, defs, state]); // eslint-disable-line react-hooks/exhaustive-deps
  const totals = useMemo(() => Object.fromEntries(defs.filter((d) => d.sum).map((d) => [d.key, all.reduce((n, r) => n + Number(value(r, d.key) || 0), 0)])), [all, defs]); // eslint-disable-line react-hooks/exhaustive-deps
  return { all, rows: all.slice((at - 1) * size, at * size), state, onState: (s: GridState) => { setState(s); setPage(1); }, ask, totals, pager: { page: at, pageSize: size, total: all.length, onPage: setPage, onSize: (n: number) => { setSize(n); setPage(1); } } };
}
