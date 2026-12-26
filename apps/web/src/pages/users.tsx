import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronDown, ChevronLeft, ChevronRight, KeyRound, Pencil, Search, UserPlus } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useEffect, useState } from 'react';
import { UserInput, UserSaved, type UserAction, type UserDetail, type UserItem, type UserQuery } from '@qlbs/contracts';
import { DUTY_STAFF_ROLE, isDoctor } from '@qlbs/rules';
import { FormSheet, Sheet } from '../components/sheet.tsx';
import { Button, Check, Confirm, Dock, Done, Failed, Field, Loading, PageHeader, Pick, Secret, Tag, box, buttonClass, cx, table, when } from '../components/ui.tsx';
import { api, catalogQuery, departmentsQuery, meQuery, refresh, rolesQuery, userQuery, usersQuery } from '../lib/api.ts';
import { SCOPE } from '../lib/labels.ts';
import { can } from '../lib/nav.ts';
import { UserRights } from './user-rights.tsx';

const State = ({ u }: { u: UserItem }) => u.deleted ? <Tag>Đã xoá</Tag> : !u.active ? <Tag tone="gap">Đã khoá</Tag> : u.lockedUntil ? <Tag tone="canh">Tạm khoá</Tag> : <Tag tone="tot">Đang dùng</Tag>;
const ASK: Record<UserAction, { label: string; title: (n: string) => string; text: string; danger?: boolean }> = {
  'reset-password': { label: 'Cấp mật khẩu tạm', title: (n) => `Cấp mật khẩu tạm cho ${n}?`, text: 'Mật khẩu đang dùng sẽ hết hiệu lực và mọi thiết bị của người này bị đăng xuất. Người này phải đặt mật khẩu mới ở lần đăng nhập tới.' },
  lock: { label: 'Khoá tài khoản', title: (n) => `Khoá tài khoản của ${n}?`, text: 'Người này bị đăng xuất ngay và không đăng nhập được cho tới khi mở lại. Dữ liệu cũ giữ nguyên.', danger: true },
  activate: { label: 'Mở lại tài khoản', title: (n) => `Mở lại tài khoản của ${n}?`, text: 'Người này đăng nhập lại được bằng mật khẩu cũ.' },
  unlock: { label: 'Bỏ tạm khoá', title: (n) => `Bỏ tạm khoá cho ${n}?`, text: 'Tài khoản bị tạm khoá do nhập sai mật khẩu nhiều lần. Nếu người này quên mật khẩu, hãy cấp mật khẩu tạm.' },
  logout: { label: 'Đăng xuất mọi thiết bị', title: (n) => `Đăng xuất mọi thiết bị của ${n}?`, text: 'Dùng khi người này mất điện thoại hoặc quên đăng xuất ở máy chung.' },
  delete: { label: 'Xoá tài khoản', title: (n) => `Xoá tài khoản của ${n}?`, text: 'Tài khoản biến khỏi danh sách và không đăng nhập được. Lịch, chấm công và nhật ký cũ của người này vẫn giữ. Có thể phục hồi ở bộ lọc Đã xoá.', danger: true },
  restore: { label: 'Phục hồi tài khoản', title: (n) => `Phục hồi tài khoản của ${n}?`, text: 'Tài khoản trở lại danh sách với vai trò và mật khẩu cũ.' },
};

function UserForm({ user, onClose, onSaved, readOnly }: { user: UserDetail | null; onClose: () => void; onSaved: (r: { message: string; temporaryPassword?: string }) => void; readOnly?: string }) {
  const me = useSuspenseQuery(meQuery).data!;
  const deps = useQuery(departmentsQuery), roles = useQuery(rolesQuery), titles = useQuery(catalogQuery('chuc-danh')), positions = useQuery(catalogQuery('chuc-vu')), types = useQuery(catalogQuery('loai-nhan-vien'));
  const all = [deps, roles, titles, positions, types], bad = all.find((q) => q.error);
  if (bad) return <Sheet title="Người dùng" open onClose={onClose}><Failed error={bad.error!} retry={() => all.forEach((q) => void q.refetch())} /></Sheet>;
  if (!deps.data || !roles.data || !titles.data || !positions.data || !types.data) return <Sheet title="Người dùng" open onClose={onClose}><Loading label="Đang tải danh mục" /></Sheet>;
  const initial: UserInput = user
    ? { manv: user.manv, username: user.username, fullName: user.fullName, title: user.title, phone: user.phone, email: user.email, note: user.note, employeeTypeId: user.employeeTypeId, departmentId: user.departmentId, positionIds: user.positionIds, roleIds: user.roleIds, scopeDepartmentIds: user.scopeDepartmentIds, updatedAt: user.updatedAt }
    : { manv: '', username: '', fullName: '', title: '', phone: '', email: '', note: '', employeeTypeId: null, departmentId: me.dataScope === 'ALL' ? null : me.departmentId, positionIds: [], roleIds: [], scopeDepartmentIds: [] };
  const assign = can(me, 'user.assign-role'), flip = (list: number[], id: number) => list.includes(id) ? list.filter((x) => x !== id) : [...list, id].sort((a, b) => a - b);
  const duty = roles.data.find((r) => r.code === DUTY_STAFF_ROLE)?.id;
  return (
    <FormSheet title={user ? user.fullName : 'Thêm người dùng'} note={user ? `Đăng nhập gần nhất: ${when(user.lastLoginAt).toLowerCase()}` : 'Phần mềm tự tạo mật khẩu tạm sau khi lưu'} initial={initial} schema={UserInput} path={user ? `/users/${user.id}` : '/users'} method={user ? 'PUT' : 'POST'} save={user ? 'Lưu' : 'Thêm người dùng'} onClose={onClose} onSaved={onSaved} readOnly={readOnly}>
      {({ v, set, err }) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Họ tên" value={v.fullName} onChange={(e) => set({ fullName: e.target.value })} error={err.fullName} autoComplete="off" /></div>
            <Field label="Mã nhân viên" value={v.manv} onChange={(e) => set({ manv: e.target.value })} error={err.manv} autoComplete="off" />
            <Field label="Tên đăng nhập" value={v.username} onChange={(e) => set({ username: e.target.value })} error={err.username} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            <Pick label="Khoa phòng" value={v.departmentId ?? ''} onChange={(e) => set({ departmentId: Number(e.target.value) || null, departmentFrom: undefined })} error={err.departmentId}><option value="">Chưa gắn khoa</option>{deps.data.filter((d) => d.active || d.id === user?.departmentId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Pick>
            {user && v.departmentId && v.departmentId !== user.departmentId
              ? <Field label="Làm ở khoa mới từ ngày" type="date" value={v.departmentFrom ?? ''} onChange={(e) => set({ departmentFrom: e.target.value || undefined })} error={err.departmentFrom} hint="Để trống là từ hôm nay. Chấm công trước ngày này vẫn thuộc khoa cũ." />
              : !user && v.departmentId ? <Field label="Bắt đầu làm từ ngày" type="date" value={v.departmentFrom ?? ''} onChange={(e) => set({ departmentFrom: e.target.value || undefined })} error={err.departmentFrom} hint="Để trống là từ hôm nay" /> : <div className="max-sm:hidden" />}
            <Pick label="Chức danh" value={v.title} onChange={(e) => set({ title: e.target.value })} error={err.title}><option value="">Chưa khai báo</option>{v.title && !titles.data.some((x) => x.name === v.title) && <option value={v.title}>{v.title} (ngoài danh mục)</option>}{titles.data.filter((x) => x.active || x.name === user?.title).map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}</Pick>
            <Pick label="Loại nhân viên" value={v.employeeTypeId ?? ''} onChange={(e) => set({ employeeTypeId: Number(e.target.value) || null })} error={err.employeeTypeId}><option value="">Chưa khai báo</option>{types.data.filter((x) => x.active || x.id === user?.employeeTypeId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick>
            <Field label="Điện thoại" type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} error={err.phone} autoComplete="off" />
            <Field label="Thư điện tử" type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} error={err.email} autoComplete="off" />
            <div className="sm:col-span-2"><Field label="Ghi chú" value={v.note} onChange={(e) => set({ note: e.target.value })} error={err.note} /></div>
          </div>
          <section><h3 className="mb-1 font-semibold">Vai trò</h3>
            {!assign && <p className="mb-1 text-sm text-mo">Bạn chưa được cấp quyền gán vai trò nên phần này chỉ xem.</p>}
            {err.roleIds && <p className="mb-1 text-sm text-gap">{err.roleIds}</p>}
            <div className="grid sm:grid-cols-2">{roles.data.filter((r) => r.active || v.roleIds.includes(r.id)).map((r) => {
              const auto = r.id === duty && isDoctor(v.title);
              return <Check key={r.id} label={r.name} note={auto ? 'Tự có với chức danh Bác sĩ' : SCOPE[r.dataScope]} checked={auto || v.roleIds.includes(r.id)} disabled={!assign || auto || (r.code === 'SUPER_ADMIN' && !me.isSuperAdmin)} onChange={() => set({ roleIds: flip(v.roleIds, r.id) })} />;
            })}</div>
          </section>
          <details className="border-t border-vien pt-3" open={initial.scopeDepartmentIds.length > 0}><summary className="min-h-9 font-semibold">Giao thêm khoa khác{v.scopeDepartmentIds.length > 0 && ` (${v.scopeDepartmentIds.length})`}</summary><p className="mb-1 text-sm text-mo">Dành cho người có vai trò theo khoa mà phụ trách nhiều khoa.</p><div className="grid sm:grid-cols-2">{deps.data.filter((d) => d.id !== v.departmentId && (d.active || v.scopeDepartmentIds.includes(d.id))).map((d) => <Check key={d.id} label={d.name} checked={v.scopeDepartmentIds.includes(d.id)} disabled={!assign} onChange={() => set({ scopeDepartmentIds: flip(v.scopeDepartmentIds, d.id) })} />)}</div></details>
          <details className="border-t border-vien pt-3" open={initial.positionIds.length > 0}><summary className="min-h-9 font-semibold">Chức vụ{v.positionIds.length > 0 && ` (${v.positionIds.length})`}</summary><div className="grid sm:grid-cols-2">{positions.data.filter((p) => p.active || v.positionIds.includes(p.id)).map((p) => <Check key={p.id} label={p.name} checked={v.positionIds.includes(p.id)} onChange={() => set({ positionIds: flip(v.positionIds, p.id) })} />)}</div></details>
          {user && user.history.length > 1 && <section className="border-t border-vien pt-3"><h3 className="mb-1 font-semibold">Lịch sử khoa công tác</h3><ul>{user.history.map((h) => <li key={h.from} className="flex justify-between gap-3 py-1"><span>{h.departmentName}</span><span className="text-mo">{h.from === '1900-01-01' ? 'từ đầu' : `từ ${h.from.split('-').reverse().join('/')}`}</span></li>)}</ul></section>}
        </>)}
    </FormSheet>
  );
}

export function UsersPage() {
  const search = useSearch({ from: '/khung/quan-tri/nguoi-dung' }), go = useNavigate({ from: '/quan-tri/nguoi-dung' });
  const me = useSuspenseQuery(meQuery).data!;
  const users = useQuery(usersQuery(search)), deps = useQuery(departmentsQuery), roles = useQuery(rolesQuery);
  const [text, setText] = useState(search.q), [pickId, setPick] = useState<number | null>(null);
  const [open, setOpen] = useState<'them' | 'sua' | 'quyen' | null>(null), [ask, setAsk] = useState<UserAction | null>(null), [done, setDone] = useState<{ message: string; password?: string } | null>(null);
  const one = useQuery({ ...userQuery(pickId ?? 0), enabled: pickId !== null && (open === 'sua' || open === 'quyen') });
  const set = (v: Partial<UserQuery>) => { setPick(null); void go({ search: { ...search, page: 1, ...v }, replace: true }); };
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 300); return () => clearTimeout(t); });
  const act = useMutation({ mutationFn: (action: UserAction) => api(UserSaved, `/users/${pickId}/action`, { action }), onSuccess: (r) => { setAsk(null); setDone({ message: r.message, password: r.temporaryPassword }); void refresh('users', 'departments'); } });

  const d = users.data, pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1, pick = d?.items.find((u) => u.id === pickId) ?? null;
  const self = pick?.id === me.id, edit = can(me, 'user.update');
  const more: UserAction[] = !pick ? [] : pick.deleted ? (can(me, 'user.delete') ? ['restore'] : []) : self ? [] : [
    ...(edit ? [...(pick.lockedUntil ? ['unlock' as const] : []), pick.active ? 'lock' as const : 'activate' as const, 'logout' as const] : []), ...(can(me, 'user.delete') ? ['delete' as const] : [])];
  const saved = (r: { message: string; temporaryPassword?: string }) => { setOpen(null); setDone({ message: r.message, password: r.temporaryPassword }); return refresh('users', 'departments', 'roles', 'me'); };
  return (
    <>
      <PageHeader title="Người dùng" note={d && `${d.total.toLocaleString('vi-VN')} người`}>{can(me, 'user.create') && <Button kind="primary" onClick={() => { setDone(null); setPick(null); setOpen('them'); }}><UserPlus size={17} aria-hidden />Thêm người dùng</Button>}</PageHeader>
      {done && !done.password && <Done>{done.message}</Done>}
      <div className="grid grid-cols-2 gap-2 lg:flex">
        <label className={cx(box, 'col-span-2 flex items-center gap-2 lg:w-80')}><Search size={17} className="shrink-0 text-mo" aria-hidden /><input value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm người dùng" placeholder="Tên, mã, chức danh, điện thoại" className="min-w-0 flex-1 bg-transparent outline-none" /></label>
        <select aria-label="Khoa phòng" className={cx(box, 'min-w-0 lg:max-w-64')} value={search.departmentId ?? ''} onChange={(e) => set({ departmentId: Number(e.target.value) || undefined })}><option value="">Mọi khoa phòng</option>{deps.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select aria-label="Vai trò" className={cx(box, 'min-w-0 lg:max-w-56')} value={search.roleId ?? ''} onChange={(e) => set({ roleId: Number(e.target.value) || undefined })}><option value="">Mọi vai trò</option>{roles.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select aria-label="Trạng thái" className={cx(box, 'min-w-0 max-lg:col-span-2')} value={search.status} onChange={(e) => set({ status: e.target.value as UserQuery['status'] })}><option value="active">Đang dùng</option><option value="locked">Đã khoá</option><option value="all">Đang dùng và đã khoá</option>{can(me, 'user.delete') && <option value="deleted">Đã xoá</option>}</select>
      </div>
      <div className={cx('border border-vien bg-mat', users.isPlaceholderData && 'opacity-60')} aria-busy={users.isFetching}>
        {users.isPending ? <Loading label="Đang tải người dùng" /> : users.error ? <Failed error={users.error} retry={() => void users.refetch()} />
          : !d?.items.length ? <p className="p-6">Không có người nào khớp. Hãy đổi từ khoá hoặc bộ lọc.</p> : (
            <>
              <ul className="lg:hidden">
                {d.items.map((u) => <li key={u.id} className="border-b border-vien last:border-0"><button type="button" aria-pressed={pickId === u.id} onClick={() => setPick(pickId === u.id ? null : u.id)} className={cx('flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left', pickId === u.id && 'bg-chinh-nhat')}><span className="min-w-0"><span className="block font-semibold">{u.fullName}</span><span className="block text-mo">{[u.title, u.departmentName].filter(Boolean).join(', ')}</span></span><State u={u} /></button></li>)}
              </ul>
              <div className="overflow-x-auto max-lg:hidden">
                <table className={cx(table, 'min-w-[60rem]')}>
                  <thead><tr><th scope="col">Mã</th><th scope="col">Họ tên</th><th scope="col">Chức danh</th><th scope="col">Khoa phòng</th><th scope="col">Loại nhân viên</th><th scope="col">Vai trò</th><th scope="col">Trạng thái</th></tr></thead>
                  <tbody>{d.items.map((u) => (
                    <tr key={u.id} onClick={() => setPick(u.id)} className={cx('cursor-pointer', pickId === u.id ? 'bg-chinh-nhat' : 'hover:bg-mat2')}>
                      <td>{u.manv}</td><td><button type="button" aria-pressed={pickId === u.id} className="text-left font-semibold">{u.fullName}</button></td>
                      <td>{u.title}</td><td>{u.departmentName}</td><td>{u.employeeType}</td><td><span className="line-clamp-2" title={u.roles.join(', ')}>{u.roles.join(', ')}</span></td><td><State u={u} /></td>
                    </tr>))}</tbody>
                </table>
              </div>
              {pages > 1 && <div className="flex items-center justify-between gap-3 border-t border-vien px-3 py-2 lg:justify-end"><Button disabled={search.page <= 1} onClick={() => set({ page: search.page - 1 })}><ChevronLeft size={17} aria-hidden />Trước</Button><span>Trang {d.page} trên {pages}</span><Button disabled={search.page >= pages} onClick={() => set({ page: search.page + 1 })}>Sau<ChevronRight size={17} aria-hidden /></Button></div>}
            </>)}
      </div>
      {pick && <Dock onClose={() => setPick(null)} title={pick.fullName} note={[`Tài khoản ${pick.username}`, pick.phone && `điện thoại ${pick.phone}`, `đăng nhập gần nhất: ${when(pick.lastLoginAt).toLowerCase()}`].filter(Boolean).join('; ')}>
        {!pick.deleted && <Button kind="dock" onClick={() => setOpen('sua')}><Pencil size={16} aria-hidden />{edit ? 'Sửa' : 'Xem hồ sơ'}</Button>}
        {!pick.deleted && <Button kind="dock" onClick={() => setOpen('quyen')}>Quyền</Button>}
        {!pick.deleted && !self && can(me, 'user.reset-password') && <Button kind="dock" onClick={() => { act.reset(); setAsk('reset-password'); }}><KeyRound size={16} aria-hidden /><span className="max-sm:hidden">Cấp mật khẩu tạm</span><span className="sm:hidden">Mật khẩu</span></Button>}
        {more.length > 0 && <DropdownMenu.Root><DropdownMenu.Trigger className={buttonClass('dock')}><span className="max-sm:sr-only">Thao tác khác</span><ChevronDown size={16} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content side="top" align="end" sideOffset={6} className="z-50 min-w-60 rounded-[6px] border border-vien bg-mat p-1.5 shadow-xl">{more.map((a) => <DropdownMenu.Item key={a} onSelect={() => { act.reset(); setAsk(a); }} className={cx('flex min-h-11 cursor-pointer items-center rounded px-2.5 outline-none data-highlighted:bg-chim lg:min-h-9', ASK[a].danger && 'text-gap')}>{ASK[a].label}</DropdownMenu.Item>)}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>}
      </Dock>}

      {open === 'them' && <UserForm user={null} onClose={() => setOpen(null)} onSaved={saved} />}
      {(open === 'sua' || open === 'quyen') && (one.error ? <Sheet title="Người dùng" open onClose={() => setOpen(null)}><Failed error={one.error} retry={() => void one.refetch()} /></Sheet>
        : !one.data || (open === 'sua' && one.isFetching && !one.isFetchedAfterMount) ? <Sheet title={pick?.fullName ?? 'Người dùng'} open onClose={() => setOpen(null)}><Loading label="Đang tải hồ sơ" /></Sheet>
          : open === 'sua' ? <UserForm key={one.data.id} user={one.data} onClose={() => setOpen(null)} onSaved={saved} readOnly={!edit ? 'Bạn chưa được cấp quyền sửa nên chỉ xem được hồ sơ này.' : one.data.isSuperAdmin && !me.isSuperAdmin ? 'Chỉ Quản trị tối cao mới sửa được tài khoản này.' : undefined} />
            : <UserRights user={one.data} self={self} onClose={() => setOpen(null)} />)}
      {ask && pick && <Confirm open onOpenChange={(v) => { if (!v) setAsk(null); }} title={ASK[ask].title(pick.fullName)} text={<p>{ASK[ask].text}</p>} action={ASK[ask].label} danger={ASK[ask].danger} busy={act.isPending} error={act.error?.message} onConfirm={() => act.mutate(ask)} />}
      {done?.password && <Sheet title="Mật khẩu tạm" note={done.message} open onClose={() => setDone(null)}><div className="flex flex-col gap-3 p-4 sm:p-5"><Secret value={done.password} /><p>Hãy gửi riêng cho đúng người. Mật khẩu này chỉ hiện một lần, đóng lại là không xem được nữa. Người nhận phải đặt mật khẩu mới ở lần đăng nhập đầu.</p><Button kind="primary" onClick={() => setDone(null)}>Đã ghi lại, đóng</Button></div></Sheet>}
    </>
  );
}
