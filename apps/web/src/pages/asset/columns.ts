/** Mọi cột của hồ sơ tài sản mà người đang dùng được xem, kể cả ô riêng của từng sổ. */
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { ASSET_COLUMNS, MONEY_COLUMNS, attachedColumns, ownColumns, type ColumnDef } from '@qlbs/rules';
import { meQuery } from '../../lib/api.ts';
import { optionsQuery } from '../../lib/asset.ts';
import { can } from '../../lib/nav.ts';

export function useAssetColumns(): ColumnDef[] {
  const me = useSuspenseQuery(meQuery).data!, o = useQuery(optionsQuery).data, money = can(me, 'asset.edit') || can(me, 'asset.approve') || can(me, 'asset.finance');
  return useMemo(() => [...ASSET_COLUMNS, ...ownColumns((o?.books ?? []).map((b) => ({ name: b.shortName || b.name, fields: b.fields })))].filter((c) => money || !MONEY_COLUMNS.includes(c.key)), [o, money]);
}
/** Các cột riêng của một bảng, nối thêm mọi cột hồ sơ còn thiếu. `base` và `skip` phải là hằng khai ngoài trang. */
export function useAttached(base: ColumnDef[], skip: string[], on = true): ColumnDef[] { const all = useAssetColumns(); return useMemo(() => (on ? [...base, ...attachedColumns(base, all, skip)] : base), [all, base, skip, on]); }
