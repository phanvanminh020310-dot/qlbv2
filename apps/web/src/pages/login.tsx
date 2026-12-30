import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Eye, EyeOff, Lock, User } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LoginInput, Me } from '@qlbs/contracts';
import { Alert, Button } from '../components/ui.tsx';
import { api, brandingQuery, meQuery, queryClient } from '../lib/api.ts';

const oNhap = 'h-12 w-full rounded-lg border bg-mat pr-11 pl-11 text-chu placeholder:text-mo';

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
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[linear-gradient(135deg,#f4f8f9_0%,#eef4f6_45%,#e6eff3_100%)] dark:bg-[linear-gradient(135deg,#10162a_0%,#14203a_55%,#10303a_100%)]">
      <svg aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[42dvh] w-full text-[#0f766e]" viewBox="0 0 1440 420" preserveAspectRatio="none">
        <path d="M0 250 C240 150 420 330 720 250 C1020 170 1200 300 1440 210 L1440 420 L0 420 Z" fill="currentColor" opacity="0.055" />
        <path d="M0 330 C260 240 520 400 820 320 C1080 250 1240 350 1440 300 L1440 420 L0 420 Z" fill="currentColor" opacity="0.045" />
      </svg>
      <svg aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[30dvh] w-full text-[#2747c7]" viewBox="0 0 1440 300" preserveAspectRatio="none">
        <path d="M0 0 L1440 0 L1440 70 C1150 170 900 30 620 105 C360 175 160 90 0 150 Z" fill="currentColor" opacity="0.04" />
      </svg>
      <main className="relative flex flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <form noValidate className="w-full max-w-[26rem] rounded-2xl border border-vien bg-mat px-6 py-9 shadow-[0_18px_50px_-12px_rgb(24_33_58/0.18)] sm:px-10 sm:py-11" onSubmit={(e) => {
          e.preventDefault();
          const r = LoginInput.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
          setFields(r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message])));
          if (r.success) login.mutate(r.data);
        }}>
          <div className="mb-8 flex flex-col items-center text-center">
            <img src={b.logoUrl} alt="" width={256} height={256} className="size-24 object-contain sm:size-28" />
            <h1 className="sr-only">Đăng nhập</h1>
            <p className="mt-5 text-xl font-bold tracking-wide text-chu uppercase sm:text-2xl">{b.hospitalName}</p>
            <p className="mt-1 text-sm text-mo">{b.appName}</p>
          </div>
          <div className="flex flex-col gap-4">
            {login.error && <Alert>{login.error.message}</Alert>}
            <div>
              <label htmlFor="ten-dang-nhap" className="sr-only">Tên đăng nhập</label>
              <div className="relative">
                <User size={19} aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-mo" />
                <input id="ten-dang-nhap" name="username" placeholder="Tên đăng nhập" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus aria-invalid={!!fields.username} className={`${oNhap} ${fields.username ? 'border-gap' : 'border-vien-o'}`} />
              </div>
              {fields.username && <p className="mt-1.5 text-sm text-gap">{fields.username}</p>}
            </div>
            <div>
              <label htmlFor="mat-khau" className="sr-only">Mật khẩu</label>
              <div className="relative">
                <Lock size={19} aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-mo" />
                <input id="mat-khau" name="password" type={show ? 'text' : 'password'} placeholder="Mật khẩu" autoComplete="current-password" aria-invalid={!!fields.password} className={`${oNhap} ${fields.password ? 'border-gap' : 'border-vien-o'}`} />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} aria-pressed={show} className="absolute top-1/2 right-0 grid size-11 -translate-y-1/2 place-items-center text-mo">{show ? <EyeOff size={19} /> : <Eye size={19} />}</button>
              </div>
              {fields.password && <p className="mt-1.5 text-sm text-gap">{fields.password}</p>}
            </div>
            <Button type="submit" kind="primary" busy={login.isPending} className="mt-1 min-h-12 w-full rounded-lg bg-[#0f766e]! hover:bg-[#115e59]!">Đăng nhập</Button>
            <p className="text-center text-sm text-mo">Dùng tài khoản và mật khẩu đang có ở phần mềm cũ. Quên mật khẩu thì liên hệ quản trị phần mềm để đặt lại.</p>
          </div>
        </form>
      </main>
      <footer className="relative px-5 pb-4 text-center text-sm text-mo">{b.hospitalName}, phiên bản {b.version}</footer>
    </div>
  );
}
