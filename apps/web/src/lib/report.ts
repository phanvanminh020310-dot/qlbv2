import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { HeadcountDay, HeadcountEntry, HeadcountHistory, ReportDay, ReportForm, ReportTurn, ReportView, type ReportDayQuery, type ReportViewQuery } from '@qlbs/contracts';
import { api } from './api.ts';
import { params } from './asset.ts';

export const reportDayQuery = (q: ReportDayQuery) => queryOptions({ queryKey: ['report', 'day', q], queryFn: () => api(ReportDay, `/reports/day?${params(q)}`), placeholderData: keepPreviousData, staleTime: 0 });
export const reportViewQuery = (q: Omit<ReportViewQuery, 'as'>) => queryOptions({ queryKey: ['report', 'view', q], queryFn: () => api(ReportView, `/reports/view?${params(q)}`), placeholderData: keepPreviousData, staleTime: 5_000 });
export const reportFormsQuery = queryOptions({ queryKey: ['report', 'forms'], queryFn: () => api(ReportForm.array(), '/reports/forms') });
export const reportTurnQuery = queryOptions({ queryKey: ['headcount', 'turn'], queryFn: () => api(ReportTurn, '/reports/turn'), staleTime: 60_000 });
export const headcountQuery = (day?: string) => queryOptions({ queryKey: ['headcount', 'day', day], queryFn: () => api(HeadcountDay, `/headcount?${params({ day })}`), placeholderData: keepPreviousData, staleTime: 5_000 });
export const headcountEntryQuery = (day: string, unitId: number) => queryOptions({ queryKey: ['headcount', 'entry', day, unitId], queryFn: () => api(HeadcountEntry, `/headcount/entry?${params({ day, unitId })}`), staleTime: 0, gcTime: 0 });
export const headcountHistoryQuery = (from?: string, to?: string) => queryOptions({ queryKey: ['headcount', 'history', from, to], queryFn: () => api(HeadcountHistory, `/headcount/history?${params({ from, to })}`), placeholderData: keepPreviousData });
export const headcountUnitsQuery = queryOptions({ queryKey: ['headcount', 'units'], queryFn: () => api(z.array(z.object({ unitId: z.number(), label: z.string() })), '/headcount/units') });
/** Số người gõ: 1.200 là một nghìn hai trăm, 1,5 hay 1.5 là một rưỡi. Trả null khi trống, undefined khi không đọc được. */
export function readNumber(s: string): number | null | undefined {
  const t = s.trim(); if (!t) return null; const plain = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replaceAll('.', '') : t; return /^\d+([.,]\d+)?$/.test(plain) ? Number(plain.replace(',', '.')) : undefined;
}
export const showNumber = (n: number | undefined) => (n === undefined ? '' : n.toLocaleString('vi-VN', { maximumFractionDigits: 2 }));
