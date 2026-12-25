import { QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { UserQuery } from '@qlbs/contracts';
import { Shell } from './components/shell.tsx';
import { Failed, Loading } from './components/ui.tsx';
import { brandingQuery, meQuery, queryClient } from './lib/api.ts';
import { AccountPage } from './pages/account.tsx';
import { DepartmentsPage } from './pages/departments.tsx';
import { HomePage } from './pages/home.tsx';
import { LoginPage } from './pages/login.tsx';
import { PendingPage } from './pages/pending.tsx';
import { UsersPage } from './pages/users.tsx';
import './styles.css';

const root = createRootRoute({ component: Outlet, loader: () => queryClient.ensureQueryData(brandingQuery) });
const login = createRoute({
  getParentRoute: () => root, path: '/dang-nhap', component: LoginPage,
  // Chỉ quay về đường dẫn trong phần mềm, không nhận địa chỉ trang khác.
  validateSearch: (s: Record<string, unknown>): { ve?: string } => (typeof s.ve === 'string' && /^\/(?![/\\])/.test(s.ve) && !s.ve.startsWith('/dang-nhap') ? { ve: s.ve } : {}),
  beforeLoad: async () => { if (await queryClient.ensureQueryData(meQuery)) throw redirect({ to: '/' }); },
});
const shell = createRoute({
  getParentRoute: () => root, id: 'khung', component: Shell,
  beforeLoad: async ({ location }) => {
    const me = await queryClient.ensureQueryData(meQuery);
    if (!me) throw redirect({ to: '/dang-nhap', search: location.pathname === '/' ? {} : { ve: location.pathname } });
    if (me.mustChangePassword && location.pathname !== '/tai-khoan') throw redirect({ to: '/tai-khoan' });
  },
});
const routes = root.addChildren([login, shell.addChildren([
  createRoute({ getParentRoute: () => shell, path: '/', component: HomePage }),
  createRoute({ getParentRoute: () => shell, path: '/tai-khoan', component: AccountPage }),
  createRoute({ getParentRoute: () => shell, path: '/quan-tri/nguoi-dung', component: UsersPage, validateSearch: (s: Record<string, unknown>): UserQuery => UserQuery.catch(UserQuery.parse({})).parse(s) }),
  createRoute({ getParentRoute: () => shell, path: '/quan-tri/khoa-phong', component: DepartmentsPage }),
  createRoute({ getParentRoute: () => shell, path: '$', component: PendingPage }),
])]);
const router = createRouter({
  routeTree: routes, scrollRestoration: true, defaultPendingMs: 300,
  defaultPendingComponent: () => <Loading label="Đang tải" />,
  defaultErrorComponent: ({ error }) => <Failed error={error instanceof Error ? error : new Error('Trang gặp lỗi')} retry={() => location.reload()} />,
});
declare module '@tanstack/react-router' { interface Register { router: typeof router } }

createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></StrictMode>);
