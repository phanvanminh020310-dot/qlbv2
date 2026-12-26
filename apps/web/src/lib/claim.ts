import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { BatchItem, ClaimDetail, ClaimPage, IcdItem, IcdPage, type ClaimQuery, type IcdQuery } from '@qlbs/contracts';
import type { ClaimState } from '@qlbs/rules';
import { api } from './api.ts';
import { params } from './asset.ts';

export const claimsQuery = (q: ClaimQuery) => queryOptions({ queryKey: ['claim', 'list', q], queryFn: () => api(ClaimPage, `/claims?${params(q)}`), placeholderData: keepPreviousData, staleTime: 5_000 });
export const claimQuery = (id: number) => queryOptions({ queryKey: ['claim', 'one', id], queryFn: () => api(ClaimDetail, `/claims/${id}`), staleTime: 0 });
export const fixersQuery = queryOptions({ queryKey: ['claim', 'people'], queryFn: () => api(z.array(z.object({ id: z.number(), name: z.string(), unit: z.string(), held: z.number() })), '/claims/people') });
export const batchesQuery = queryOptions({ queryKey: ['claim', 'batches'], queryFn: () => api(BatchItem.array(), '/claim-batches'), staleTime: 5_000 });
export const icdListQuery = (q: IcdQuery) => queryOptions({ queryKey: ['claim', 'icd', q], queryFn: () => api(IcdPage, `/icd?${params(q)}`), placeholderData: keepPreviousData });
export const icdQuery = (id: number) => queryOptions({ queryKey: ['claim', 'icd-one', id], queryFn: () => api(IcdItem.extend({ kids: z.array(z.object({ id: z.number(), code: z.string(), name: z.string() })) }), `/icd/${id}`), staleTime: 0 });
export const CTONE: Record<ClaimState, 'tot' | 'gap' | 'canh' | 'mo'> = { OPEN: 'mo', CONFIRMED: 'canh', FIXED: 'canh', CLOSED: 'tot' };
