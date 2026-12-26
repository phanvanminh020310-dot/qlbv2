import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { DocTemplate, FlowItem, RecordDetail, RecordPage, SameRecord, Talk, TimelineItem, type RecordQuery } from '@qlbs/contracts';
import type { RecordState } from '@qlbs/rules';
import { api } from './api.ts';
import { params } from './asset.ts';

export const recordsQuery = (q: RecordQuery) => queryOptions({ queryKey: ['record', 'list', q], queryFn: () => api(RecordPage, `/records?${params(q)}`), placeholderData: keepPreviousData, staleTime: 5_000 });
export const recordQuery = (id: number) => queryOptions({ queryKey: ['record', 'one', id], queryFn: () => api(RecordDetail, `/records/${id}`), staleTime: 0 });
export const recordTurnQuery = queryOptions({ queryKey: ['record', 'turn'], queryFn: () => api(z.object({ count: z.number(), urgent: z.number() }), '/records/turn'), staleTime: 30_000 });
export const sameQuery = (visitCode: string, cardNo: string, not = 0) => queryOptions({ queryKey: ['record', 'same', visitCode, cardNo, not], queryFn: () => api(SameRecord.array(), `/records/same?${params({ visitCode, cardNo, not })}`), enabled: visitCode.length > 2 || cardNo.length > 5, staleTime: 10_000 });
export const flowsQuery = queryOptions({ queryKey: ['record', 'flows'], queryFn: () => api(FlowItem.array(), '/record-flows') });
export const flowRolesQuery = queryOptions({ queryKey: ['record', 'flow-roles'], queryFn: () => api(z.array(z.object({ code: z.string(), name: z.string(), holders: z.number() })), '/record-flows/roles') });
export const talkQuery = (entity: string, id: number) => queryOptions({ queryKey: ['talk', entity, id], queryFn: () => api(Talk, `/talk/${entity}/${id}`), staleTime: 0 });
export const trailQuery = (entity: string, id: number) => queryOptions({ queryKey: ['talk', entity, id, 'history'], queryFn: () => api(TimelineItem.array(), `/talk/${entity}/${id}/history`), staleTime: 0 });
export const docTemplatesQuery = queryOptions({ queryKey: ['doc-templates'], queryFn: () => api(DocTemplate.array(), '/doc-templates') });
export const RTONE: Record<RecordState, 'tot' | 'gap' | 'canh' | 'mo'> = { WAIT: 'canh', RETURNED: 'gap', DONE: 'tot', CANCELLED: 'mo' };
