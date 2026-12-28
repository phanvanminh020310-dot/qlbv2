import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { ChevronDown, LogOut, Menu, Moon, Search, Sun, UserRound, X } from 'lucide-react';
import { Dialog, DropdownMenu } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';
import type { Branding, Me } from '@qlbs/contracts';
import { api, brandingQuery, meQuery, queryClient } from '../lib/api.ts';
import { locate, matches, navFor, type NavItem } from '../lib/nav.ts';
import { NoticeBell } from './notices.tsx';
import { cx } from './ui.tsx';

type Mod = ReturnType<typeof navFor>[number];
const icon = 'grid size-11 shrink-0 place-items-center rounded-md hover:bg-chim lg:size-9';

export function toggleTheme() {
  const dark = document.documentElement.classList.toggle('dark');
  try { localStorage.setItem('qlbs-nen', dark ? 'dark' : 'light'); } catch { /* trình duyệt chặn lưu trữ thì chỉ đổi cho lần này */ }
}
export async function logout() {
  await api(null, '/auth/logout', {}).catch(() => {});
  queryClient.clear();
  location.assign('/dang-nhap');
}
export function Brand({ b, compact }: { b: Branding; compact?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <img src={b.logoUrl} alt="" width={40} height={40} className="size-9 shrink-0 rounded-full bg-white lg:size-10" />
      <span className="min-w-0 leading-tight">
        <span className={cx('block truncate font-hep font-semibold', !compact && 'lg:hidden xl:block')}>{b.hospitalName}</span>
        <span className={cx('block truncate text-sm text-mo', !compact && 'lg:hidden xl:block')}>{b.appName}</span>
      </span>
    </span>
  );
}

/** Tìm chức năng theo tên, gõ không dấu cũng được. */
function Finder({ mods, open, onOpenChange }: { mods: Mod[]; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [q, setQ] = useState('');
  const go = useNavigate();
  const found = mods.flatMap((m) => m.items.map((i) => ({ ...i, module: m.label }))).filter((i) => matches(`${i.module} ${i.label}`, q.trim())).slice(0, 12);
  const open1 = (i: NavItem) => { onOpenChange(false); setQ(''); void go({ to: i.to }); };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/45" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-x-3 top-3 z-50 mx-auto max-w-xl rounded-[0.875rem] bg-mat shadow-2xl lg:top-24">
          <Dialog.Title className="sr-only">Tìm chức năng</Dialog.Title>
          <form className="flex items-center gap-2 border-b border-vien px-4" onSubmit={(e) => { e.preventDefault(); if (found[0]) open1(found[0]); }}>
            <Search size={18} className="text-mo" aria-hidden />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tên chức năng" placeholder="Gõ tên chức năng, ví dụ: kiem ke" className="h-13 min-w-0 flex-1 bg-transparent outline-none" />
            <Dialog.Close className={icon} aria-label="Đóng"><X size={18} /></Dialog.Close>
          </form>
          <ul className="max-h-[60dvh] overflow-y-auto p-1.5">
            {found.map((i) => <li key={i.to}><button type="button" onClick={() => open1(i)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-3 text-left hover:bg-chim focus-visible:bg-chim"><span>{i.label}</span><span className="text-sm text-mo">{i.module}</span></button></li>)}
            {!found.length && <li className="px-3 py-5 text-mo">Không có chức năng nào khớp. Hãy thử từ khác.</li>}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Toàn bộ menu cho điện thoại và máy tính bảng. */
function MobileMenu({ mods, me, b, path, open, onOpenChange }: { mods: Mod[]; me: Me; b: Branding; path: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const current = locate(path)?.module.id, at = locate(path)?.item.to;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/45" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 flex w-[min(21rem,88vw)] flex-col bg-mat pb-[env(safe-area-inset-bottom)]">
          <Dialog.Title className="sr-only">Menu</Dialog.Title>
          <div className="flex items-center justify-between gap-2 border-b border-vien py-2 pr-2 pl-4"><Brand b={b} compact /><Dialog.Close className={icon} aria-label="Đóng menu"><X size={20} /></Dialog.Close></div>
          <nav aria-label="Tất cả chức năng" className="flex-1 overflow-y-auto p-2">
            {mods.map((m) => m.items.length === 1 && m.id === 'hom-nay'
              ? <Link key={m.id} to="/" onClick={() => onOpenChange(false)} className={cx('flex min-h-12 items-center gap-3 rounded-md px-3 font-medium', path === '/' && 'bg-chinh-nhat text-chinh-chu')}><m.icon size={20} aria-hidden />{m.label}</Link>
              : (
                <details key={m.id} name="menu" open={m.id === current} className="group">
                  <summary className="flex min-h-12 list-none items-center gap-3 rounded-md px-3 font-medium hover:bg-mat2 [&::-webkit-details-marker]:hidden"><m.icon size={20} aria-hidden /><span className="flex-1">{m.label}</span><ChevronDown size={18} className="text-mo group-open:rotate-180" aria-hidden /></summary>
                  <div className="mb-1.5 ml-[1.35rem] border-l border-vien pl-3">
                    {m.items.map((i) => <Link key={i.to} to={i.to} onClick={() => onOpenChange(false)} aria-current={i.to === path ? 'page' : i.to === at ? 'true' : undefined} className={cx('flex min-h-11 items-center rounded-md px-3', i.to === at ? 'bg-chinh-nhat font-semibold text-chinh-chu' : 'hover:bg-mat2')}>{i.label}</Link>)}
                  </div>
                </details>))}
          </nav>
          <div className="border-t border-vien p-2">
            <Link to="/tai-khoan" onClick={() => onOpenChange(false)} className="flex min-h-12 items-center gap-3 rounded-md px-3 hover:bg-mat2"><UserRound size={20} aria-hidden /><span className="min-w-0"><span className="block truncate font-medium">{me.fullName}</span><span className="block truncate text-sm text-mo">{me.unitName}</span></span></Link>
            <button type="button" onClick={toggleTheme} className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 hover:bg-mat2"><Moon size={20} className="dark:hidden" aria-hidden /><Sun size={20} className="not-dark:hidden" aria-hidden />Đổi nền sáng, tối</button>
            <button type="button" onClick={() => void logout()} className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 hover:bg-mat2"><LogOut size={20} aria-hidden />Đăng xuất</button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function UserMenu({ me }: { me: Me }) {
  const row = 'flex min-h-10 cursor-pointer items-center gap-2.5 rounded px-2.5 outline-none data-[highlighted]:bg-chim';
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger aria-label={`Tài khoản ${me.fullName}`} className="flex h-10 items-center gap-2 rounded-md pr-1.5 pl-2.5 hover:bg-chim"><span className="max-w-28 truncate font-medium min-[1360px]:max-w-36">{me.fullName}</span><ChevronDown size={16} aria-hidden /></DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 w-64 rounded-md border border-vien bg-mat p-1.5 shadow-xl">
          <div className="px-2.5 py-2 text-sm text-mo"><p>{me.unitName || 'Chưa thuộc đơn vị nào'}</p><p>{me.roles.join(', ') || 'Nhân viên'}</p></div>
          <DropdownMenu.Separator className="my-1 h-px bg-vien" />
          <DropdownMenu.Item asChild className={row}><Link to="/tai-khoan"><UserRound size={17} aria-hidden />Tài khoản của tôi</Link></DropdownMenu.Item>
          <DropdownMenu.Item className={row} onSelect={() => void logout()}><LogOut size={17} aria-hidden />Đăng xuất</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function Shell() {
  const { data: b } = useSuspenseQuery(brandingQuery);
  const { data: me } = useQuery(meQuery);
  const path = useRouterState({ select: (s) => s.location.pathname.replace(/\/+$/, '') || '/' });
  const [menu, setMenu] = useState(false), [finder, setFinder] = useState(false);
  const main = useRef<HTMLElement>(null), tabsRef = useRef<HTMLElement>(null), first = useRef(true);
  const go = useNavigate();
  const here = locate(path), at = here?.item.to;

  useEffect(() => { document.title = `${here?.item.label ?? (path === '/tai-khoan' ? 'Tài khoản' : 'Không tìm thấy')} | ${b.shortName}`; if (first.current) first.current = false; else main.current?.focus({ preventScroll: true }); }, [path, b.shortName, here]);
  // Trên điện thoại hàng mục dài hơn màn hình: mục đang mở luôn nằm trong tầm nhìn.
  useEffect(() => { const n = tabsRef.current, on = n?.querySelector<HTMLElement>('[aria-current]'); if (n && on) n.scrollLeft = on.offsetLeft - n.offsetLeft - (n.clientWidth - on.offsetWidth) / 2; }, [at]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setFinder(true); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, []);
  // Hết phiên giữa chừng: về trang đăng nhập, đăng nhập xong quay lại đúng chỗ.
  useEffect(() => { if (me === null) void go({ to: '/dang-nhap', search: { ve: path } }); }, [me, go, path]);
  if (!me) return null;

  const mods = navFor(me), mod = mods.find((m) => m.id === here?.module.id);
  const tabs = mods.slice(0, 4);
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#noi-dung" className="sr-only z-50 rounded bg-chinh px-4 py-3 text-white focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Tới nội dung chính</a>
      <header className="sticky top-0 z-30 border-b border-vien bg-mat">
        <div className="le-trang flex h-14 items-center gap-1.5 lg:h-16 lg:gap-4">
          <button type="button" className={cx(icon, '-ml-2 lg:hidden')} aria-label="Mở menu" onClick={() => setMenu(true)}><Menu size={22} /></button>
          <Link to="/" aria-label={`${b.hospitalName}, về trang Hôm nay`} className="min-w-0 max-lg:flex-1 lg:shrink-0"><Brand b={b} /></Link>
          <nav aria-label="Phân hệ" className="cuon-an hidden min-w-0 flex-1 self-stretch overflow-x-auto lg:flex">
            {mods.map((m) => <Link key={m.id} to={m.items[0]!.to} aria-current={m.id === mod?.id ? 'true' : undefined} className={cx('flex items-center border-b-[3px] px-1 pt-[3px] text-sm whitespace-nowrap min-[1100px]:px-2 min-[1360px]:text-base min-[1400px]:px-3', m.id === mod?.id ? 'border-chinh font-semibold' : 'border-transparent text-mo hover:bg-mat2 hover:text-chu')}>{m.label}</Link>)}
          </nav>
          <button type="button" className={icon} aria-label="Tìm chức năng" title="Tìm chức năng (Ctrl K)" onClick={() => setFinder(true)}><Search size={20} /></button>
          <NoticeBell />
          <div className="hidden items-center gap-1 lg:flex">
            <button type="button" className={icon} aria-label="Đổi nền sáng, tối" onClick={toggleTheme}><Moon size={19} className="dark:hidden" /><Sun size={19} className="not-dark:hidden" /></button>
            <UserMenu me={me} />
          </div>
        </div>
        {mod && mod.items.length > 1 && (
          <nav ref={tabsRef} aria-label={mod.label} className="le-trang cuon-an flex h-12 items-center gap-0.5 overflow-x-auto border-t border-vien lg:h-11">
            {mod.items.map((i, n) => (
              <span key={i.to} className="contents">
                {i.setup && n > 0 && !mod.items[n - 1]!.setup && <span aria-hidden className="mx-2 h-4 w-px shrink-0 bg-vien" />}
                <Link to={i.to} aria-current={i.to === path ? 'page' : i.to === at ? 'true' : undefined} className={cx('flex min-h-10 items-center rounded-md px-3 whitespace-nowrap lg:min-h-8', i.to === at ? 'bg-chinh-nhat font-semibold text-chinh-chu' : 'hover:bg-mat2')}>{i.label}</Link>
              </span>))}
          </nav>)}
      </header>
      <main id="noi-dung" ref={main} tabIndex={-1} className="le-trang flex flex-1 flex-col gap-3.5 py-4 outline-none"><Outlet /></main>
      <footer className="border-t border-vien bg-mat text-sm text-mo max-lg:mb-[calc(3.75rem+env(safe-area-inset-bottom))]">
        <div className="le-trang flex flex-wrap gap-x-6 gap-y-1 py-3.5">
          <p className="font-medium text-chu">{b.hospitalName}</p>
          {b.address && <p>{b.address}</p>}{b.phone && <p>Điện thoại {b.phone}</p>}
          <p className="lg:ml-auto">{b.appName}, phiên bản {b.version}</p>
        </div>
      </footer>
      <nav aria-label="Truy cập nhanh" className="fixed inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col border-t border-vien bg-mat pb-[env(safe-area-inset-bottom)] lg:hidden">
        {tabs.map((m) => <Link key={m.id} to={m.items[0]!.to} aria-current={m.id === mod?.id ? 'true' : undefined} className={cx('flex h-15 flex-col items-center justify-center gap-0.5 text-sm', m.id === mod?.id ? 'font-semibold text-chinh-chu' : 'text-mo')}><m.icon size={21} aria-hidden />{m.label}</Link>)}
        <button type="button" onClick={() => setMenu(true)} className="flex h-15 flex-col items-center justify-center gap-0.5 text-sm text-mo"><Menu size={21} aria-hidden />Tất cả</button>
      </nav>
      <MobileMenu mods={mods} me={me} b={b} path={path} open={menu} onOpenChange={setMenu} />
      <Finder mods={mods} open={finder} onOpenChange={setFinder} />
    </div>
  );
}
