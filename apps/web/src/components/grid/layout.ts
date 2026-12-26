/** Cách bày một bảng: cột nào hiện, thứ tự, độ rộng. Lưu theo tài khoản nên đổi máy vẫn còn. */
import { queryOptions, useMutation, useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import { GridLayouts, type GridLayout } from '@qlbs/contracts';
import type { ColumnDef } from '@qlbs/rules';
import { api, queryClient } from '../../lib/api.ts';

export const layoutsQuery = queryOptions({ queryKey: ['bay-bang'], queryFn: () => api(GridLayouts, '/layouts'), staleTime: Infinity });
export interface Preset { label: string; cols: string[] }
export interface Layout { ready: boolean; cols: ColumnDef[]; keys: string[]; widths: Record<string, number>; custom: boolean; failed: boolean; setCols: (keys: string[]) => void; setWidth: (key: string, width: number | null) => void; reset: () => void; share: () => Promise<{ message: string }> }

export function useLayout(name: string, defs: ColumnDef[]): Layout {
  const { data, isPending } = useQuery(layoutsQuery), timer = useRef<ReturnType<typeof setTimeout>>(undefined), save = useMutation({ mutationFn: (l: GridLayout | null) => api(null, `/layouts/${name}`, l ?? {}, l ? 'PUT' : 'DELETE') });
  const has = new Set(defs.map((d) => d.key)), normal = defs.filter((d) => !d.off).map((d) => d.key), mine = data?.mine[name], saved = mine ?? data?.shared[name], kept = saved?.cols.filter((k) => has.has(k)) ?? [], keys = kept.length ? kept : normal, widths = saved?.widths ?? {};
  const put = (l: GridLayout) => {
    queryClient.setQueryData(layoutsQuery.queryKey, (o) => ({ shared: o?.shared ?? {}, mine: { ...o?.mine, [name]: l } }));
    clearTimeout(timer.current); timer.current = setTimeout(() => save.mutate(l), 400);
  };
  return {
    ready: !isPending, keys, widths, cols: keys.map((k) => defs.find((d) => d.key === k)!), custom: !!mine, failed: save.isError,
    setCols: (cols) => { if (cols.length) put({ cols, widths }); },
    setWidth: (key, width) => { const { [key]: _, ...rest } = widths; put({ cols: keys, widths: width === null ? rest : { ...rest, [key]: Math.round(Math.min(1200, Math.max(56, width))) } }); },
    reset: () => { clearTimeout(timer.current); queryClient.setQueryData(layoutsQuery.queryKey, (o) => { const { [name]: _, ...rest } = o?.mine ?? {}; return { shared: o?.shared ?? {}, mine: rest }; }); save.mutate(null); },
    share: async () => { const l = { cols: keys, widths }, r = (await api(null, `/layouts/${name}/shared`, l, 'PUT')) as { message: string }; queryClient.setQueryData(layoutsQuery.queryKey, (o) => ({ mine: o?.mine ?? {}, shared: { ...o?.shared, [name]: l } })); return r; },
  };
}
