import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { AssetDetail, AssetEvent, AssetOptions, AssetPage, AssetReport, AssetSetup, DueItem, LinePage, PersonName, StocktakeDetail, StocktakeItem, VoucherDetail, VoucherPage, WearLine, WearPolicyItem, WearPreview, WearRunItem, type AssetQuery, type LineQuery, type ReportQuery, type StocktakeState, type VoucherKind, type VoucherQuery, type VoucherState } from '@qlbs/contracts';
import { CONDITIONS, STATUSES, VOUCHERS, type AssetStatus } from '@qlbs/rules';
import { z } from 'zod';
import { api } from './api.ts';

export const params = (q: object) => new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();
export const assetsQuery = (q: AssetQuery) => queryOptions({ queryKey: ['asset', 'list', q], queryFn: () => api(AssetPage, `/assets?${params(q)}`), placeholderData: keepPreviousData });
export const assetQuery = (id: number) => queryOptions({ queryKey: ['asset', 'one', id], queryFn: () => api(AssetDetail, `/assets/${id}`), staleTime: 0 });
export const historyQuery = (id: number) => queryOptions({ queryKey: ['asset', 'history', id], queryFn: () => api(AssetEvent.array(), `/assets/${id}/history`), staleTime: 0 });
export const optionsQuery = queryOptions({ queryKey: ['asset', 'options'], queryFn: () => api(AssetOptions, '/assets/options'), staleTime: 300_000 });
export const setupQuery = queryOptions({ queryKey: ['asset', 'setup'], queryFn: () => api(AssetSetup, '/assets/setup') });
export const duesQuery = (days: number) => queryOptions({ queryKey: ['asset', 'dues', days], queryFn: () => api(DueItem.array(), `/assets/dues?days=${days}`), placeholderData: keepPreviousData });
export const vouchersQuery = (q: VoucherQuery) => queryOptions({ queryKey: ['asset', 'vouchers', q], queryFn: () => api(VoucherPage, `/vouchers?${params(q)}`), placeholderData: keepPreviousData, staleTime: 5_000 });
export const voucherQuery = (id: number) => queryOptions({ queryKey: ['asset', 'voucher', id], queryFn: () => api(VoucherDetail, `/vouchers/${id}`), staleTime: 0 });
/** Nhiều người cùng quét nên số liệu tự cập nhật đều. */
export const takesQuery = queryOptions({ queryKey: ['asset', 'takes'], queryFn: () => api(StocktakeItem.array(), '/stocktakes'), staleTime: 5_000 });
export const takeQuery = (id: number) => queryOptions({ queryKey: ['asset', 'take', id], queryFn: () => api(StocktakeDetail, `/stocktakes/${id}`), staleTime: 3_000, refetchInterval: (q) => q.state.data?.state === 'COUNTING' ? 15_000 : false });
export const linesQuery = (id: number, q: LineQuery) => queryOptions({ queryKey: ['asset', 'lines', id, q], queryFn: () => api(LinePage, `/stocktakes/${id}/lines?${params(q)}`), placeholderData: keepPreviousData, staleTime: 3_000 });
export const wearQuery = (year: number, bookId?: number) => queryOptions({ queryKey: ['asset', 'wear', year, bookId ?? 0], queryFn: () => api(WearPreview, `/wear?${params({ year, bookId })}`), placeholderData: keepPreviousData });
export const wearRunQuery = (id: number) => queryOptions({ queryKey: ['asset', 'wear-run', id], queryFn: () => api(z.object({ run: WearRunItem, lines: WearLine.array() }), `/wear/runs/${id}`) });
export const policiesQuery = queryOptions({ queryKey: ['asset', 'policies'], queryFn: () => api(WearPolicyItem.array(), '/wear/policies') });
export const reportQuery = (q: ReportQuery) => queryOptions({ queryKey: ['asset', 'report', q], queryFn: () => api(AssetReport, `/assets/report?${params({ ...q, as: 'json' })}`), placeholderData: keepPreviousData });
export const namesQuery = queryOptions({ queryKey: ['people', 'names'], queryFn: () => api(PersonName.array(), '/people/names'), staleTime: 300_000 });

export const vnd = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
export const count = (n: number) => n.toLocaleString('vi-VN');
/** Số tiền lớn viết gọn cho dòng tóm tắt; số đầy đủ luôn có ở bảng. */
export const short = (n: number) => n >= 1e9 ? `${(n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tỷ` : n >= 1e6 ? `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} triệu` : `${vnd(n)} đồng`;
export const STATUS_TONE: Record<AssetStatus, 'tot' | 'gap' | 'canh' | 'mo'> = { STORED: 'mo', USED: 'tot', REPAIR: 'canh', BROKEN: 'gap', RETIRING: 'canh', SEALED: 'mo', RETIRED: 'mo', LOST: 'gap' };
export const VSTATE: Record<VoucherState, { label: string; tone: 'tot' | 'gap' | 'canh' | 'mo' }> = { DRAFT: { label: 'Nháp', tone: 'mo' }, SENT: { label: 'Chờ duyệt', tone: 'canh' }, DONE: { label: 'Đã duyệt', tone: 'tot' }, REJECTED: { label: 'Không duyệt', tone: 'gap' }, CANCELLED: { label: 'Đã huỷ', tone: 'mo' } };
export const TSTATE: Record<StocktakeState, { label: string; tone: 'tot' | 'gap' | 'canh' | 'mo' }> = { DRAFT: { label: 'Chưa bắt đầu', tone: 'mo' }, COUNTING: { label: 'Đang kiểm', tone: 'canh' }, REVIEW: { label: 'Chờ xử lý, duyệt', tone: 'canh' }, DONE: { label: 'Đã hoàn tất', tone: 'tot' }, CANCELLED: { label: 'Đã huỷ', tone: 'mo' } };
export const RESULT = { '': { label: 'Chưa kiểm', tone: 'mo' }, MATCH: { label: 'Khớp', tone: 'tot' }, MOVED: { label: 'Sai vị trí', tone: 'canh' }, WORN: { label: 'Khác tình trạng', tone: 'canh' }, MISSING: { label: 'Không thấy', tone: 'gap' }, EXTRA: { label: 'Thừa so với sổ', tone: 'gap' }, UNKNOWN: { label: 'Mã lạ', tone: 'gap' } } as const;
export const condition = (c: string) => CONDITIONS[c as keyof typeof CONDITIONS] ?? '';
export const status = (s: AssetStatus) => STATUSES[s];
export const VOUCHER_KINDS = Object.keys(VOUCHERS) as VoucherKind[];
/** Loại chứng từ dùng được cho mọi tài sản đang chọn. */
export const kindsFor = (list: { status: AssetStatus; bookId: number }[], books: AssetOptions['books']) => VOUCHER_KINDS.filter((k) => list.every((a) => { const own = books.find((b) => b.id === a.bookId)?.vouchers ?? []; return VOUCHERS[k].from.includes(a.status) && (!own.length || own.includes(k)); }));
