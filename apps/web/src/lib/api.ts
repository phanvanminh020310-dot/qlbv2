import { QueryClient, queryOptions } from '@tanstack/react-query';
import { ActivityPage, ApiError, BackupStatus, Branding, CatalogItem, Me, MovePreview, PeoplePage, PersonDetail, RoleItem, SessionItem, SettingItem, UnitItem, type ActivityQuery, type CatalogName, type PeopleQuery } from '@qlbs/contracts';
import type { z } from 'zod';

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', TTF = 'font/ttf';
export class HttpError extends Error {
  status: number; fields: Record<string, string>;
  constructor(status: number, message: string, fields: Record<string, string> = {}) { super(message); this.status = status; this.fields = fields; }
}
export async function api<T extends z.ZodType>(schema: T | null, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<z.infer<T>> {
  let r: Response;
  try {
    r = await fetch(`/api${path}`, body === undefined ? { method } : body instanceof Blob ? { method, headers: { 'content-type': [XLSX, TTF].includes(body.type) ? body.type : 'application/octet-stream' }, body } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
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
  defaultOptions: { queries: { staleTime: 30_000, gcTime: 600_000, retry: (n, e) => n < 2 && !(e instanceof HttpError && e.status >= 400 && e.status < 500) } },
});
export const brandingQuery = queryOptions({ queryKey: ['branding'], queryFn: () => api(Branding, '/branding'), staleTime: Infinity });
export const meQuery = queryOptions({
  queryKey: ['me'], staleTime: 60_000,
  queryFn: () => api(Me, '/auth/me').catch((e: unknown) => { if (e instanceof HttpError && e.status === 401) return null; throw e; }),
});
export const sessionsQuery = queryOptions({ queryKey: ['sessions'], queryFn: () => api(SessionItem.array(), '/auth/sessions') });
export const unitsQuery = queryOptions({ queryKey: ['units'], queryFn: () => api(UnitItem.array(), '/units') });
/** Tham số trên đường dẫn; bộ lọc cột là đối tượng nên gửi dạng JSON. */
export const params = (q: object) => new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)])).toString();
export const peopleQuery = (q: PeopleQuery) => queryOptions({ queryKey: ['people', q], placeholderData: (old: PeoplePage | undefined) => old, queryFn: () => api(PeoplePage, `/people?${params(q)}`) });
export const personQuery = (id: number) => queryOptions({ queryKey: ['people', 'mot', id], queryFn: () => api(PersonDetail, `/people/${id}`), staleTime: 0 });
export const moveQuery = (id: number, unitId: number, from?: string) => queryOptions({ queryKey: ['people', 'chuyen', id, unitId, from ?? ''], queryFn: () => api(MovePreview, `/people/${id}/move?${params({ unitId, from })}`), staleTime: 0 });
export const rolesQuery = queryOptions({ queryKey: ['roles'], queryFn: () => api(RoleItem.array(), '/roles') });
export const catalogQuery = (name: CatalogName) => queryOptions({ queryKey: ['catalogs', name], queryFn: () => api(CatalogItem.array(), `/catalogs/${name}`) });
export const activitiesQuery = (q: ActivityQuery) => queryOptions({ queryKey: ['activities', q], placeholderData: (old: ActivityPage | undefined) => old, staleTime: 5_000, queryFn: () => api(ActivityPage, `/activities?${params(q)}`) });
export const settingsQuery = queryOptions({ queryKey: ['settings'], queryFn: () => api(SettingItem.array(), '/settings') });
export const backupQuery = queryOptions({ queryKey: ['backups'], staleTime: 0, queryFn: () => api(BackupStatus, '/backups/status'), refetchInterval: (q) => q.state.data?.job ? 1_500 : 60_000 });
/** Làm mới mọi thứ có thể đổi theo sau khi lưu ở trang quản trị. */
export const refresh = (...keys: string[]) => Promise.all(keys.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
