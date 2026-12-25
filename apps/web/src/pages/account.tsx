import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ChangePasswordInput } from '@qlbs/contracts';
import { Alert, Button, Field, PageHeader, when } from '../components/ui.tsx';
import { HttpError, api, meQuery, queryClient, sessionsQuery } from '../lib/api.ts';

const SCOPE = { OWN: 'Chỉ dữ liệu của mình', DEPT: 'Các khoa được giao', ALL: 'Toàn viện' };
const device = (ua: string) => `${/iPhone|iPad/.test(ua) ? 'iPhone, iPad' : /Android/.test(ua) ? 'Điện thoại Android' : /Windows/.test(ua) ? 'Máy tính Windows' : /Mac/.test(ua) ? 'Máy Mac' : 'Thiết bị khác'}`;

export function AccountPage() {
  const me = useSuspenseQuery(meQuery).data!;
  const sessions = useQuery(sessionsQuery);
  const [fields, setFields] = useState<Record<string, string>>({});
  const change = useMutation({
    mutationFn: (v: ChangePasswordInput) => api(null, '/auth/password', v),
    onError: (e) => { if (e instanceof HttpError) setFields(e.fields); },
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: ['me'] }), queryClient.invalidateQueries({ queryKey: ['sessions'] })]),
  });
  const others = useMutation({ mutationFn: () => api(null, '/auth/logout-others', {}), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sessions'] }) });
  const info = [['Tên đăng nhập', me.username], ['Chức danh', me.title], ['Khoa phòng', me.departmentName], ['Vai trò', me.roles.map((r) => r.name).join(', ')], ['Được xem', SCOPE[me.dataScope]]];
  return (
    <>
      <PageHeader title={me.fullName} />
      {me.mustChangePassword && <Alert>Bạn cần đổi mật khẩu trước khi dùng các chức năng khác.</Alert>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="border border-vien bg-mat">
          <dl className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-y-3 p-4">{info.map(([k, v]) => <div key={k} className="contents"><dt className="text-mo">{k}</dt><dd className="font-medium">{v || 'Chưa có'}</dd></div>)}</dl>
          <section className="border-t border-vien p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Thiết bị đang đăng nhập</h2>{(sessions.data?.length ?? 0) > 1 && <Button busy={others.isPending} onClick={() => others.mutate()}>Đăng xuất thiết bị khác</Button>}</div>
            {others.error && <Alert>{others.error.message}</Alert>}
            <ul>{sessions.data?.map((s) => <li key={s.id} className="flex flex-wrap justify-between gap-x-4 border-t border-vien py-2.5 first:border-0"><span>{device(s.userAgent)}{s.current && <strong className="ml-2 font-semibold text-tot">Thiết bị này</strong>}</span><span className="text-mo">{s.ip}, {when(s.lastSeenAt)}</span></li>)}</ul>
          </section>
        </div>
        <form key={change.submittedAt && change.isSuccess ? change.submittedAt : 0} noValidate className="flex flex-col gap-4 border border-vien bg-mat p-4" onSubmit={(e) => {
          e.preventDefault();
          const v = Object.fromEntries(new FormData(e.currentTarget)), r = ChangePasswordInput.safeParse(v);
          const err: Record<string, string> = r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message]));
          if (v.again !== v.newPassword) err.again = 'Hai lần nhập chưa giống nhau';
          setFields(err);
          if (r.success && !err.again) change.mutate(r.data);
        }}>
          <h2 className="text-base font-semibold">Đổi mật khẩu</h2>
          {change.isSuccess && <p role="status" className="rounded-[5px] bg-tot-nhat px-3.5 py-2.5 font-medium text-tot">Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.</p>}
          {change.error && !Object.keys(fields).length && <Alert>{change.error.message}</Alert>}
          <input type="text" name="u" autoComplete="username" value={me.username} readOnly hidden />
          <Field label="Mật khẩu hiện tại" name="currentPassword" type="password" autoComplete="current-password" error={fields.currentPassword} />
          <Field label="Mật khẩu mới" name="newPassword" type="password" autoComplete="new-password" hint="Ít nhất 8 ký tự" error={fields.newPassword} />
          <Field label="Nhập lại mật khẩu mới" name="again" type="password" autoComplete="new-password" error={fields.again} />
          <Button type="submit" kind="primary" busy={change.isPending}>Đổi mật khẩu</Button>
        </form>
      </div>
    </>
  );
}
