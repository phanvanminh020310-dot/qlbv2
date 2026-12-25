import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LoginInput, Me } from '@qlbs/contracts';
import { Alert, Button, Field } from '../components/ui.tsx';
import { api, brandingQuery, meQuery, queryClient } from '../lib/api.ts';

export function LoginPage() {
  const { data: b } = useSuspenseQuery(brandingQuery);
  const { ve } = useSearch({ from: '/dang-nhap' });
  const go = useNavigate();
  const [show, setShow] = useState(false), [fields, setFields] = useState<Record<string, string>>({});
  useEffect(() => { document.title = `Đăng nhập | ${b.shortName}`; }, [b.shortName]);
  const login = useMutation({
    mutationFn: (v: LoginInput) => api(Me, '/auth/login', v),
    onSuccess: async (me) => { queryClient.setQueryData(meQuery.queryKey, me); await go({ to: me.mustChangePassword ? '/tai-khoan' : ve ?? '/' }); },
  });
  return (
    <div className="flex min-h-dvh flex-col">
      <main className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,32rem)]">
        <div className="flex flex-col items-center justify-center gap-4 bg-thanh px-6 py-7 text-center text-white lg:gap-7">
          <span className="rounded-full bg-white p-1.5"><img src={b.logoUrl} alt="" width={256} height={256} className="size-20 lg:size-56" /></span>
          <div><p className="text-xl font-semibold lg:text-[2rem]">{b.hospitalName}</p><p className="mt-1 text-thanh-chu lg:text-lg">{b.appName}</p></div>
        </div>
        <div className="flex items-start justify-center bg-mat px-5 py-8 lg:items-center lg:px-14">
          <form noValidate className="flex w-full max-w-sm flex-col gap-5" onSubmit={(e) => {
            e.preventDefault();
            const r = LoginInput.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
            setFields(r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message])));
            if (r.success) login.mutate(r.data);
          }}>
            <h1 className="text-2xl font-semibold">Đăng nhập</h1>
            {login.error && <Alert>{login.error.message}</Alert>}
            <Field label="Tên đăng nhập" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus error={fields.username} />
            <div className="relative">
              <Field label="Mật khẩu" name="password" type={show ? 'text' : 'password'} autoComplete="current-password" error={fields.password} style={{ paddingRight: 48 }} />
              <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} aria-pressed={show} className="absolute top-[1.8rem] right-0 grid size-11 place-items-center text-mo">{show ? <EyeOff size={19} /> : <Eye size={19} />}</button>
            </div>
            <Button type="submit" kind="primary" busy={login.isPending} className="min-h-12 lg:min-h-11">Đăng nhập</Button>
            <p className="text-sm text-mo">Dùng tài khoản và mật khẩu đang có ở phần mềm cũ. Quên mật khẩu thì liên hệ quản trị phần mềm để đặt lại.</p>
          </form>
        </div>
      </main>
      <footer className="border-t border-vien bg-mat px-5 py-3 text-center text-sm text-mo">{b.hospitalName}, phiên bản {b.version}</footer>
    </div>
  );
}
