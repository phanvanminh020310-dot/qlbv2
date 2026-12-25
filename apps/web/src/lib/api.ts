import { QueryClient, queryOptions } from '@tanstack/react-query';
import { ApiError, Branding, DepartmentItem, Me, SessionItem, UserPage, type UserQuery } from '@qlbs/contracts';
import type { z } from 'zod';

export class HttpError extends Error {
  status: number; fields: Record<string, string>;
  constructor(status: number, message: string, fields: Record<string, string> = {}) { super(message); this.status = status; this.fields = fields; }
}
export async function api<T extends z.ZodType>(schema: T | null, path: string, body?: unknown): Promise<z.infer<T>> {
  let r: Response;
  try {
    r = await fetch(`/api${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new HttpError(0, 'Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.'); }
  const data: unknown = await r.json().catch(() => null);
  if (!r.ok) {
    const e = ApiError.safeParse(data);
    if (r.status === 401 && path !== '/auth/login') queryClient.setQueryData(meQuery.queryKey, null);
    throw new HttpError(r.status, e.data?.message ?? 'Máy chủ đang bận. Hãy thử lại sau ít phút.', e.data?.fields);
  }
  return schema ? schema.parse(data) : (data as z.infer<T>);
}
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: (n, e) => n < 2 && !(e instanceof HttpError && e.status >= 400 && e.status < 500) } },
});
export const brandingQuery = queryOptions({ queryKey: ['branding'], queryFn: () => api(Branding, '/branding'), staleTime: Infinity });
export const meQuery = queryOptions({
  queryKey: ['me'], staleTime: 60_000,
  queryFn: () => api(Me, '/auth/me').catch((e: unknown) => { if (e instanceof HttpError && e.status === 401) return null; throw e; }),
});
export const sessionsQuery = queryOptions({ queryKey: ['sessions'], queryFn: () => api(SessionItem.array(), '/auth/sessions') });
export const departmentsQuery = queryOptions({ queryKey: ['departments'], queryFn: () => api(DepartmentItem.array(), '/departments') });
export const usersQuery = (q: UserQuery) => queryOptions({
  queryKey: ['users', q], placeholderData: (old: UserPage | undefined) => old,
  queryFn: () => api(UserPage, `/users?${new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))}`),
});
