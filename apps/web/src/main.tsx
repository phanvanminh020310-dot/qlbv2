import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Outlet, RouterProvider, createRootRoute, createRoute, createRouter, lazyRouteComponent, redirect, useRouterState } from '@tanstack/react-router';
import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { ActivityQuery, AssetQuery, CatalogName, ClaimQuery, Day, IcdQuery, Month, PeopleQuery, PtttPayQuery, PtttQuery, PtttReviewQuery, PtttSumQuery, PtttServiceQuery, RecordQuery, ReportDayQuery, ReportViewQuery, TaskQuery, TaskReportQuery, VisitQuery, VoucherQuery } from '@qlbs/contracts';
import { Shell } from './components/shell.tsx';
import { Failed, Loading } from './components/ui.tsx';
import { brandingQuery, meQuery, queryClient } from './lib/api.ts';
import { canSee, locate } from './lib/nav.ts';
import { HomePage } from './pages/home.tsx';
import { LoginPage } from './pages/login.tsx';
import { PendingPage } from './pages/pending.tsx';
import { newPath } from './lib/old-paths.ts';
import './styles.css';

const AccountPage = lazyRouteComponent(() => import('./pages/account.tsx'), 'AccountPage');
const PeoplePage = lazyRouteComponent(() => import('./pages/people.tsx'), 'PeoplePage');
const UnitsPage = lazyRouteComponent(() => import('./pages/units.tsx'), 'UnitsPage');
const RolesPage = lazyRouteComponent(() => import('./pages/roles.tsx'), 'RolesPage');
const CatalogsPage = lazyRouteComponent(() => import('./pages/catalogs.tsx'), 'CatalogsPage');
const ActivitiesPage = lazyRouteComponent(() => import('./pages/activities.tsx'), 'ActivitiesPage');
const SettingsPage = lazyRouteComponent(() => import('./pages/settings.tsx'), 'SettingsPage');
const BackupsPage = lazyRouteComponent(() => import('./pages/backups.tsx'), 'BackupsPage');
const DutyBoardPage = lazyRouteComponent(() => import('./pages/duty/board.tsx'), 'DutyBoardPage');
const StaffPage = lazyRouteComponent(() => import('./pages/time/staff.tsx'), 'StaffPage');
const StudyPage = lazyRouteComponent(() => import('./pages/duty/study.tsx'), 'StudyPage');
const ChangesPage = lazyRouteComponent(() => import('./pages/duty/changes.tsx'), 'ChangesPage');
const StationsPage = lazyRouteComponent(() => import('./pages/duty/stations.tsx'), 'StationsPage');
const ScanFacePage = lazyRouteComponent(() => import('./pages/scan-face.tsx'), 'ScanFacePage');
const DutySetupPage = lazyRouteComponent(() => import('./pages/duty/setup.tsx'), 'DutySetupPage');
const TimePage = lazyRouteComponent(() => import('./pages/time/index.tsx'), 'TimePage');
const MyTimePage = lazyRouteComponent(() => import('./pages/time/mine.tsx'), 'MyTimePage');
const TimeSetupPage = lazyRouteComponent(() => import('./pages/time/setup.tsx'), 'TimeSetupPage');
const AssetsPage = lazyRouteComponent(() => import('./pages/asset/list.tsx'), 'AssetsPage');
const VouchersPage = lazyRouteComponent(() => import('./pages/asset/vouchers.tsx'), 'VouchersPage');
const TakesPage = lazyRouteComponent(() => import('./pages/asset/takes.tsx'), 'TakesPage');
const TakePage = lazyRouteComponent(() => import('./pages/asset/take.tsx'), 'TakePage');
const ScanPage = lazyRouteComponent(() => import('./pages/asset/scan.tsx'), 'ScanPage');
const DuesPage = lazyRouteComponent(() => import('./pages/asset/dues.tsx'), 'DuesPage');
const WearPage = lazyRouteComponent(() => import('./pages/asset/wear.tsx'), 'WearPage');
const AssetReportsPage = lazyRouteComponent(() => import('./pages/asset/reports.tsx'), 'AssetReportsPage');
const AssetSetupPage = lazyRouteComponent(() => import('./pages/asset/setup.tsx'), 'AssetSetupPage');
const TagPage = lazyRouteComponent(() => import('./pages/asset/tag.tsx'), 'TagPage');
const ClaimsPage = lazyRouteComponent(() => import('./pages/claim/list.tsx'), 'ClaimsPage');
const BatchesPage = lazyRouteComponent(() => import('./pages/claim/batches.tsx'), 'BatchesPage');
const IcdPage = lazyRouteComponent(() => import('./pages/claim/icd.tsx'), 'IcdPage');
const RecordsPage = lazyRouteComponent(() => import('./pages/record/list.tsx'), 'RecordsPage');
const FlowsPage = lazyRouteComponent(() => import('./pages/record/flows.tsx'), 'FlowsPage');
const PtttPage = lazyRouteComponent(() => import('./pages/pttt/list.tsx'), 'PtttPage');
const NewCasePage = lazyRouteComponent(() => import('./pages/pttt/form.tsx'), 'NewCasePage');
const EditCasePage = lazyRouteComponent(() => import('./pages/pttt/form.tsx'), 'EditCasePage');
const PtttSummaryPage = lazyRouteComponent(() => import('./pages/pttt/summary.tsx'), 'PtttSummaryPage');
const PtttReviewPage = lazyRouteComponent(() => import('./pages/pttt/review.tsx'), 'PtttReviewPage');
const PtttPayPage = lazyRouteComponent(() => import('./pages/pttt/pay.tsx'), 'PtttPayPage');
const PtttServicesPage = lazyRouteComponent(() => import('./pages/pttt/services.tsx'), 'PtttServicesPage');
const PtttRulesPage = lazyRouteComponent(() => import('./pages/pttt/rules.tsx'), 'PtttRulesPage');
const TasksPage = lazyRouteComponent(() => import('./pages/task/list.tsx'), 'TasksPage');
const TaskReportPage = lazyRouteComponent(() => import('./pages/task/report.tsx'), 'TaskReportPage');
const ReportEntryPage = lazyRouteComponent(() => import('./pages/report/entry.tsx'), 'ReportEntryPage');
const ReportViewPage = lazyRouteComponent(() => import('./pages/report/view.tsx'), 'ReportViewPage');
const ReportFormsPage = lazyRouteComponent(() => import('./pages/report/forms.tsx'), 'ReportFormsPage');
const HeadcountPage = lazyRouteComponent(() => import('./pages/report/headcount.tsx'), 'HeadcountPage');
const DocTemplatesPage = lazyRouteComponent(() => import('./pages/doc-templates.tsx'), 'DocTemplatesPage');
/** Hồ sơ đang mở trong khung bên, nằm trên địa chỉ để gửi cho người khác được. */
const opened = (s: Record<string, unknown>): { mo?: number } => { const n = Number(s.mo); return Number.isInteger(n) && n > 0 ? { mo: n } : {}; };
const casesSearch = (s: Record<string, unknown>): PtttQuery & { mo?: number } => ({ ...PtttQuery.catch(PtttQuery.parse({})).parse(s), ...opened(s) });
/** Vào thẳng địa chỉ mà chưa có quyền thì hiện lời giải thích thay vì trang lỗi. */
const guard = (Page: ComponentType) => function Guarded() { const { data: me } = useQuery(meQuery), here = locate(useRouterState({ select: (x) => x.location.pathname })); return !me ? null : here && !canSee(me, here.item) ? <PendingPage /> : <Page />; };

const root = createRootRoute({ component: Outlet, loader: () => queryClient.ensureQueryData(brandingQuery) });
const login = createRoute({
  getParentRoute: () => root, path: '/dang-nhap', component: LoginPage,
  // Chỉ quay về đường dẫn trong phần mềm, không nhận địa chỉ trang khác.
  validateSearch: (s: Record<string, unknown>): { ve?: string } => (typeof s.ve === 'string' && /^\/(?![/\\])/.test(s.ve) && !s.ve.startsWith('/dang-nhap') ? { ve: s.ve } : {}),
  beforeLoad: async () => { if (await queryClient.ensureQueryData(meQuery)) throw redirect({ to: '/' }); },
});
/** Trang quét mặt mở từ mã QR trên màn hình phòng khám, không qua đăng nhập. Địa chỉ này cố định trong chương trình đang cài trên máy phòng khám. */
const scanFace = createRoute({ getParentRoute: () => root, path: '/scan/$id', component: ScanFacePage });
const shell = createRoute({
  getParentRoute: () => root, id: 'khung', component: Shell,
  beforeLoad: async ({ location }) => {
    const me = await queryClient.ensureQueryData(meQuery);
    if (!me) throw redirect({ to: '/dang-nhap', search: location.pathname === '/' ? {} : { ve: location.pathname } });
    if (me.mustChangePassword && location.pathname !== '/tai-khoan') throw redirect({ to: '/tai-khoan' });
  },
});
const routes = root.addChildren([login, scanFace, shell.addChildren([
  createRoute({ getParentRoute: () => shell, path: '/', component: HomePage }),
  createRoute({ getParentRoute: () => shell, path: '/tai-khoan', component: AccountPage }),
  createRoute({ getParentRoute: () => shell, path: '/lich-kham', component: DutyBoardPage, validateSearch: (s: Record<string, unknown>): { tuan?: string } => { const d = Day.safeParse(s.tuan); return d.success ? { tuan: d.data } : {}; } }),
  createRoute({ getParentRoute: () => shell, path: '/lich-kham/lich-hoc', component: StudyPage }),
  // Thông báo cũ còn trỏ tới địa chỉ này.
  createRoute({ getParentRoute: () => shell, path: '/lich-kham/vang-mat', beforeLoad: () => { throw redirect({ to: '/lich-kham/lich-hoc' }); } }),
  createRoute({ getParentRoute: () => shell, path: '/lich-kham/doi-lich', component: ChangesPage, validateSearch: (s: Record<string, unknown>): { id?: number } => (Number.isInteger(s.id) ? { id: Number(s.id) } : {}) }),
  createRoute({ getParentRoute: () => shell, path: '/lich-kham/phong-ca', component: guard(DutySetupPage) }),
  createRoute({ getParentRoute: () => shell, path: '/lich-kham/may-phong', component: guard(StationsPage), validateSearch: (s: Record<string, unknown>): { xem?: 'LUOT'; from?: string; to?: string; q?: string; roomId?: number; page?: number; pageSize?: number; filter?: VisitQuery['filter']; order?: string } => { const { as: _, ...y } = VisitQuery.parse(s); return { ...(s.xem === 'LUOT' ? { xem: 'LUOT' as const } : {}), ...y }; } }),
  createRoute({ getParentRoute: () => shell, path: '/cham-cong', component: guard(TimePage), validateSearch: (s: Record<string, unknown>): { thang?: string; donvi?: number } => { const m = Month.safeParse(s.thang), u = Number(s.donvi); return { ...(m.success ? { thang: m.data } : {}), ...(Number.isInteger(u) && u > 0 ? { donvi: u } : {}) }; } }),
  createRoute({ getParentRoute: () => shell, path: '/cham-cong/nhan-vien', component: guard(StaffPage) }),
  createRoute({ getParentRoute: () => shell, path: '/cham-cong/cua-toi', component: MyTimePage }),
  createRoute({ getParentRoute: () => shell, path: '/cham-cong/thiet-lap', component: guard(TimeSetupPage) }),
  createRoute({ getParentRoute: () => shell, path: '/tai-san', component: guard(AssetsPage), validateSearch: (s: Record<string, unknown>): AssetQuery & { mo?: number } => ({ ...AssetQuery.catch(AssetQuery.parse({})).parse(s), ...opened(s) }) }),
  createRoute({ getParentRoute: () => shell, path: '/tai-san/chung-tu', component: guard(VouchersPage), validateSearch: (s: Record<string, unknown>): VoucherQuery & { mo?: number } => ({ ...VoucherQuery.catch(VoucherQuery.parse({})).parse(s), ...opened(s) }) }),
  // Người trong tổ kiểm kê không cần quyền tài sản; máy chủ tự lọc đợt nào thấy được.
  createRoute({ getParentRoute: () => shell, path: '/bhyt', component: guard(ClaimsPage), validateSearch: (s: Record<string, unknown>): ClaimQuery & { mo?: number } => ({ ...ClaimQuery.catch(ClaimQuery.parse({})).parse(s), ...opened(s) }) }),
  createRoute({ getParentRoute: () => shell, path: '/bhyt/dot', component: guard(BatchesPage) }),
  createRoute({ getParentRoute: () => shell, path: '/bhyt/icd', component: guard(IcdPage), validateSearch: (s: Record<string, unknown>): IcdQuery & { mo?: number } => ({ ...IcdQuery.catch(IcdQuery.parse({})).parse(s), ...opened(s) }) }),
  createRoute({ getParentRoute: () => shell, path: '/benh-an', component: guard(RecordsPage), validateSearch: (s: Record<string, unknown>): RecordQuery & { mo?: number } => ({ ...RecordQuery.catch(RecordQuery.parse({})).parse(s), ...opened(s) }) }),
  createRoute({ getParentRoute: () => shell, path: '/benh-an/quy-trinh', component: guard(FlowsPage) }),
  createRoute({ getParentRoute: () => shell, path: '/pttt', component: guard(PtttPage), validateSearch: casesSearch }),
  createRoute({ getParentRoute: () => shell, path: '/pttt/lap-phieu', component: guard(NewCasePage), validateSearch: casesSearch }),
  createRoute({ getParentRoute: () => shell, path: '/pttt/$id/sua', component: guard(EditCasePage), validateSearch: casesSearch }),
  createRoute({ getParentRoute: () => shell, path: '/pttt/tong-hop', component: guard(PtttSummaryPage), validateSearch: (s: Record<string, unknown>): PtttSumQuery => PtttSumQuery.parse(s) }),
  createRoute({ getParentRoute: () => shell, path: '/pttt/duyet', component: guard(PtttReviewPage), validateSearch: (s: Record<string, unknown>): PtttReviewQuery => PtttReviewQuery.parse(s) }),
  createRoute({ getParentRoute: () => shell, path: '/pttt/bang-chi', component: guard(PtttPayPage), validateSearch: (s: Record<string, unknown>): PtttPayQuery => PtttPayQuery.parse(s) }),
  createRoute({ getParentRoute: () => shell, path: '/pttt/tinh-thu', beforeLoad: () => { throw redirect({ to: '/pttt/ty-le', search: { xem: 'thu' } }); } }),
  createRoute({ getParentRoute: () => shell, path: '/pttt/danh-muc', component: guard(PtttServicesPage), validateSearch: (s: Record<string, unknown>): PtttServiceQuery & { mo?: number } => ({ ...PtttServiceQuery.catch(PtttServiceQuery.parse({})).parse(s), ...opened(s) }) }),
  createRoute({ getParentRoute: () => shell, path: '/pttt/ty-le', component: guard(PtttRulesPage), validateSearch: (s: Record<string, unknown>): { bo?: number; xem?: 'khoan' | 'thu' } => ({ ...(Number(s.bo) > 0 ? { bo: Number(s.bo) } : {}), ...(s.xem === 'khoan' || s.xem === 'thu' ? { xem: s.xem } : {}) }) }),
  createRoute({ getParentRoute: () => shell, path: '/cong-viec', component: guard(TasksPage), validateSearch: (s: Record<string, unknown>): TaskQuery & { mo?: number } => ({ ...TaskQuery.catch(TaskQuery.parse({})).parse(s), ...opened(s) }) }),
  createRoute({ getParentRoute: () => shell, path: '/bao-cao', component: guard(ReportEntryPage), validateSearch: (s: Record<string, unknown>): ReportDayQuery => ReportDayQuery.parse(s) }),
  createRoute({ getParentRoute: () => shell, path: '/bao-cao/tong-hop', component: guard(ReportViewPage), validateSearch: (s: Record<string, unknown>): Omit<ReportViewQuery, 'as'> => { const { as: _, ...y } = ReportViewQuery.parse(s); return y; } }),
  createRoute({ getParentRoute: () => shell, path: '/bao-cao/mau', component: guard(ReportFormsPage) }),
  createRoute({ getParentRoute: () => shell, path: '/bao-cao/quan-so', component: guard(HeadcountPage), validateSearch: (s: Record<string, unknown>): { day?: string; xem?: 'KY'; from?: string; to?: string } => { const d = (v: unknown) => Day.optional().catch(undefined).parse(v); return { day: d(s.day), xem: s.xem === 'KY' ? 'KY' : undefined, from: d(s.from), to: d(s.to) }; } }),
  createRoute({ getParentRoute: () => shell, path: '/cong-viec/bao-cao', component: guard(TaskReportPage), validateSearch: (s: Record<string, unknown>): Pick<TaskReportQuery, 'from' | 'to' | 'unitId'> => { const { as: _, ...y } = TaskReportQuery.parse(s); return y; } }),
  createRoute({ getParentRoute: () => shell, path: '/quan-tri/mau-in', component: guard(DocTemplatesPage), validateSearch: (s: Record<string, unknown>): { loai?: string } => (typeof s.loai === 'string' ? { loai: s.loai } : {}) }),
  createRoute({ getParentRoute: () => shell, path: '/tai-san/kiem-ke', component: TakesPage }),
  createRoute({ getParentRoute: () => shell, path: '/tai-san/kiem-ke/$id', component: TakePage }),
  createRoute({ getParentRoute: () => shell, path: '/tai-san/kiem-ke/$id/quet', component: ScanPage }),
  createRoute({ getParentRoute: () => shell, path: '/tai-san/bao-duong', component: guard(DuesPage) }),
  createRoute({ getParentRoute: () => shell, path: '/tai-san/hao-mon', component: guard(WearPage) }),
  createRoute({ getParentRoute: () => shell, path: '/tai-san/bao-cao', component: guard(AssetReportsPage) }),
  createRoute({ getParentRoute: () => shell, path: '/tai-san/thiet-lap', component: guard(AssetSetupPage) }),
  createRoute({ getParentRoute: () => shell, path: '/ts/$code', component: TagPage }),
  createRoute({ getParentRoute: () => shell, path: '/quan-tri/nhan-su', component: guard(PeoplePage), validateSearch: (s: Record<string, unknown>): PeopleQuery & { nguoi?: number } => ({ ...PeopleQuery.catch(PeopleQuery.parse({})).parse(s), ...(Number.isInteger(s.nguoi) && Number(s.nguoi) > 0 ? { nguoi: Number(s.nguoi) } : {}) }) }),
  createRoute({ getParentRoute: () => shell, path: '/quan-tri/don-vi', component: guard(UnitsPage) }),
  createRoute({ getParentRoute: () => shell, path: '/quan-tri/vai-tro', component: guard(RolesPage) }),
  createRoute({ getParentRoute: () => shell, path: '/quan-tri/danh-muc', component: guard(CatalogsPage), validateSearch: (s: Record<string, unknown>): { muc?: CatalogName } => { const m = CatalogName.safeParse(s.muc); return m.success ? { muc: m.data } : {}; } }),
  createRoute({ getParentRoute: () => shell, path: '/quan-tri/nhat-ky', component: guard(ActivitiesPage), validateSearch: (s: Record<string, unknown>): ActivityQuery => ActivityQuery.catch(ActivityQuery.parse({})).parse(s) }),
  createRoute({ getParentRoute: () => shell, path: '/quan-tri/cau-hinh', component: guard(SettingsPage) }),
  createRoute({ getParentRoute: () => shell, path: '/quan-tri/sao-luu', component: guard(BackupsPage) }),
  createRoute({ getParentRoute: () => shell, path: '$', component: PendingPage, beforeLoad: ({ location }) => { const to = newPath(location.pathname); if (to) throw redirect({ to }); } }),
])]);
const router = createRouter({
  routeTree: routes, scrollRestoration: true, defaultPendingMs: 300,
  defaultPendingComponent: () => <Loading label="Đang tải" />,
  defaultErrorComponent: ({ error }) => <Failed error={error instanceof Error ? error : new Error('Trang gặp lỗi')} retry={() => location.reload()} />,
});
declare module '@tanstack/react-router' { interface Register { router: typeof router } }

createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></StrictMode>);
