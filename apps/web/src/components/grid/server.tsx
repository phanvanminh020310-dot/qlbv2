/** Bảng của những danh sách do máy chủ lọc và chia trang: nối bộ lọc, trang, lúc đang tải và lúc lỗi vào một chỗ. */
import { GridValues } from '@qlbs/contracts';
import { api, params } from '../../lib/api.ts';
import { Failed, Loading } from '../ui.tsx';
import { Grid, type GridProps, type GridState } from './grid.tsx';

interface Page<T> { items: T[]; page: number; pageSize: number; total: number }
interface Asked<T> { data?: Page<T>; error: Error | null; isPlaceholderData: boolean; refetch: () => unknown }
type Change = GridState & { page?: number; pageSize?: number };
type Props<T extends object> = Omit<GridProps<T>, 'rows' | 'state' | 'onState' | 'ask' | 'busy' | 'pager'> & {
  list: Asked<T>; /** Chữ hiện lúc đang tải, ví dụ "Đang tải chứng từ". */ loading: string; /** Đường dẫn của danh sách, ví dụ "/vouchers". */ path: string; /** Mọi điều kiện đang áp dụng, gồm cả bộ lọc của bảng. */ query: GridState & object; set: (v: Change) => void; /** Khi sang trang mà không muốn bỏ phần đang chọn. */ onPage?: (p: number) => void };
export function ServerGrid<T extends object>({ list, loading, path, query, set, onPage, ...grid }: Props<T>) {
  const d = list.data; if (list.error && !d) return <div className="khoi"><Failed error={list.error} retry={() => void list.refetch()} /></div>; if (!d) return <div className="khoi"><Loading label={loading} /></div>;
  return <Grid {...grid} rows={d.items} busy={list.isPlaceholderData} state={{ filter: query.filter, order: query.order }} onState={(s) => set({ filter: s.filter, order: s.order })}
    ask={(col, find) => api(GridValues, `${path}/values?${params({ ...query, page: undefined, pageSize: undefined, order: undefined, col, find })}`)} pager={{ page: d.page, pageSize: d.pageSize, total: d.total, onPage: onPage ?? ((page) => set({ page })), onSize: (pageSize) => set({ pageSize }) }} />;
}
