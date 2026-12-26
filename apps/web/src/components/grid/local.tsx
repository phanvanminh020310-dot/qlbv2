/** Bảng cho những danh sách đã tải hết: lọc, xếp, chia trang ngay trong trình duyệt. */
import type { ReactNode } from 'react';
import { Grid, type GridProps, type GridState } from './grid.tsx';
import { useLocalGrid } from './local.ts';

type Draw<T> = Partial<Record<string, (r: T) => ReactNode>>;
type Props<T extends object> = Omit<GridProps<T>, 'state' | 'onState' | 'ask' | 'pager' | 'draw'> & {
  /** Mỗi trang mấy dòng lúc đầu. */ size?: number; start?: GridState; /** Nhận `true` khi chưa lọc, chưa xếp gì: lúc đó mới thụt dòng theo cây được. */ draw?: Draw<T> | ((plain: boolean) => Draw<T>) };
/** Các dòng cộng tính theo phần đang lọc; `totals` đưa vào chỉ dùng khi chưa lọc. */
export function LocalGrid<T extends object>({ rows, value, size, start, draw, totals, ...grid }: Props<T>) {
  const g = useLocalGrid(rows, grid.defs, { ...(value ? { value } : {}), ...(size ? { size } : {}), ...(start ? { start } : {}) }), plain = !g.state.filter && !g.state.order;
  return <Grid {...grid} {...(value ? { value } : {})} rows={g.rows} state={g.state} onState={g.onState} ask={g.ask} pager={g.pager} totals={!g.state.filter && totals ? totals : g.totals} draw={typeof draw === 'function' ? draw(plain) : draw} />;
}
