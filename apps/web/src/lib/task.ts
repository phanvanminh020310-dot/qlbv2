import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { TaskDetail, TaskMate, TaskPage, TaskReport, TaskTurn, type TaskQuery, type TaskReportQuery } from '@qlbs/contracts';
import { addDays, today, type TaskState } from '@qlbs/rules';
import { api } from './api.ts';
import { params } from './asset.ts';

export const tasksQuery = (q: TaskQuery) => queryOptions({ queryKey: ['task', 'list', q], queryFn: () => api(TaskPage, `/tasks?${params(q)}`), placeholderData: keepPreviousData, staleTime: 5_000 });
export const taskQuery = (id: number) => queryOptions({ queryKey: ['task', 'one', id], queryFn: () => api(TaskDetail, `/tasks/${id}`), staleTime: 0 });
export const taskTurnQuery = queryOptions({ queryKey: ['task', 'turn'], queryFn: () => api(TaskTurn, '/tasks/turn'), staleTime: 30_000 });
export const matesQuery = queryOptions({ queryKey: ['task', 'mates'], queryFn: () => api(TaskMate.array(), '/tasks/mates'), staleTime: 30_000 });
export const taskReportQuery = (q: Omit<TaskReportQuery, 'as'>) => queryOptions({ queryKey: ['task', 'report', q], queryFn: () => api(TaskReport, `/tasks/report?${params(q)}`), placeholderData: keepPreviousData });
export const TTONE: Record<TaskState, 'tot' | 'gap' | 'canh' | 'mo'> = { DRAFT: 'mo', NEW: 'canh', DOING: 'mo', PAUSED: 'mo', SENT: 'canh', DECLINED: 'gap', DONE: 'tot', CANCELLED: 'mo' };
const VN = 7 * 3_600_000;
export const vnDay = (iso: string) => today(new Date(iso).getTime());
/** Ô ngày giờ của trình duyệt không kèm múi giờ; phần mềm luôn hiểu là giờ Việt Nam. */
export const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + VN).toISOString().slice(0, 16) : ''), fromLocal = (v: string) => (v ? new Date(`${v}:00+07:00`).toISOString() : null);
/** Hạn viết gọn: gần thì ghi hôm nay, ngày mai; khác năm mới ghi năm. */
export function dueText(iso: string) {
  const l = toLocal(iso), d = l.slice(0, 10), now = today(), time = l.slice(11), day = d === now ? 'Hôm nay' : d === addDays(now, 1) ? 'Ngày mai' : d === addDays(now, -1) ? 'Hôm qua' : `${d.slice(8)}/${d.slice(5, 7)}${d.slice(0, 4) === now.slice(0, 4) ? '' : `/${d.slice(0, 4)}`}`; return time === '23:59' ? day : `${day}, ${time}`;
}
