import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { PtttDetail, PtttPage, PtttPay, PtttReview, PtttRuleItem, PtttServiceDetail, PtttServiceName, PtttServicePage, PtttSum, type PtttQuery, type PtttReviewQuery, type PtttServiceQuery, type PtttSumQuery } from '@qlbs/contracts';
import { api } from './api.ts';
import { params } from './asset.ts';

/** Câu báo kết quả của trang lập phiếu, danh sách hiện ra một lần khi quay về. */
export const said = { text: '' };
export const casesQuery = (q: PtttQuery) => queryOptions({ queryKey: ['pttt', 'list', q], queryFn: () => api(PtttPage, `/pttt/cases?${params(q)}`), placeholderData: keepPreviousData, staleTime: 5_000 });
export const caseQuery = (id: number) => queryOptions({ queryKey: ['pttt', 'one', id], queryFn: () => api(PtttDetail, `/pttt/cases/${id}`), staleTime: 0 });
export const summaryQuery = (q: PtttSumQuery) => queryOptions({ queryKey: ['pttt', 'summary', q], queryFn: () => api(PtttSum, `/pttt/summary?${params(q)}`), placeholderData: keepPreviousData, staleTime: 5_000 });
export const reviewQuery = (q: PtttReviewQuery) => queryOptions({ queryKey: ['pttt', 'review', q], queryFn: () => api(PtttReview, `/pttt/review?${params(q)}`), placeholderData: keepPreviousData, staleTime: 0 });
export const payQuery = (month: string) => queryOptions({ queryKey: ['pttt', 'pay', month], queryFn: () => api(PtttPay, `/pttt/pay?month=${month}`), placeholderData: keepPreviousData, staleTime: 0 });
export const rulesQuery = queryOptions({ queryKey: ['pttt', 'rules'], queryFn: () => api(PtttRuleItem.array(), '/pttt/rules'), staleTime: 5_000 });
export const servicesQuery = (q: PtttServiceQuery) => queryOptions({ queryKey: ['pttt', 'services', q], queryFn: () => api(PtttServicePage, `/pttt/services?${params(q)}`), placeholderData: keepPreviousData });
export const serviceQuery = (id: number) => queryOptions({ queryKey: ['pttt', 'service', id], queryFn: () => api(PtttServiceDetail, `/pttt/services/${id}`), staleTime: 0 });
/** Kỹ thuật khớp chữ đang gõ, kèm giá vào ngày thực hiện. */
export const serviceNamesQuery = (q: string, day: string) => queryOptions({ queryKey: ['pttt', 'names', q, day], queryFn: () => api(PtttServiceName.array(), `/pttt/services/names?${params({ q, day })}`), placeholderData: keepPreviousData });
export const serviceOnQuery = (id: number | null, day: string) => queryOptions({ queryKey: ['pttt', 'service-on', id, day], queryFn: async () => (await api(PtttServiceName.array(), `/pttt/services/names?${params({ id: id ?? '', day })}`))[0] ?? null, enabled: !!id, staleTime: 0 });
