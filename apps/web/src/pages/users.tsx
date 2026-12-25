import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { UserItem, UserQuery } from '@qlbs/contracts';
import { Button, Dock, Failed, Loading, PageHeader, cx, when } from '../components/ui.tsx';
import { departmentsQuery, usersQuery } from '../lib/api.ts';

const State = ({ on }: { on: boolean }) => <span className={cx('rounded px-2 py-0.5 text-sm font-medium whitespace-nowrap', on ? 'bg-tot-nhat text-tot' : 'bg-gap-nhat text-gap')}>{on ? 'Đang dùng' : 'Đã khoá'}</span>;
const box = 'h-11 rounded-[5px] border border-vien-o bg-mat px-3 lg:h-9';

export function UsersPage() {
  const search = useSearch({ from: '/khung/quan-tri/nguoi-dung' });
  const go = useNavigate({ from: '/quan-tri/nguoi-dung' });
  const users = useQuery(usersQuery(search)), deps = useQuery(departmentsQuery);
  const [text, setText] = useState(search.q), [pick, setPick] = useState<UserItem | null>(null);
  const set = (v: Partial<UserQuery>) => { setPick(null); void go({ search: { ...search, page: 1, ...v }, replace: true }); };
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 300); return () => clearTimeout(t); });

  const d = users.data, pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  return (
    <>
      <PageHeader title="Người dùng" note={d && `${d.total.toLocaleString('vi-VN')} người`} />
      <div className="grid grid-cols-2 gap-2 lg:flex">
        <label className={cx(box, 'col-span-2 flex items-center gap-2 lg:w-80')}><Search size={17} className="shrink-0 text-mo" aria-hidden /><input value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm người dùng" placeholder="Tên, mã nhân viên, chức danh" className="min-w-0 flex-1 bg-transparent outline-none" /></label>
        <select aria-label="Khoa phòng" className={cx(box, 'min-w-0')} value={search.departmentId ?? ''} onChange={(e) => set({ departmentId: e.target.value ? Number(e.target.value) : undefined })}><option value="">Mọi khoa phòng</option>{deps.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select aria-label="Trạng thái" className={cx(box, 'min-w-0')} value={search.status} onChange={(e) => set({ status: e.target.value as UserQuery['status'] })}><option value="active">Đang dùng</option><option value="locked">Đã khoá</option><option value="all">Tất cả</option></select>
      </div>
      <div className={cx('border border-vien bg-mat', users.isPlaceholderData && 'opacity-60')} aria-busy={users.isFetching}>
        {users.isPending ? <Loading label="Đang tải người dùng" /> : users.error ? <Failed error={users.error} retry={() => void users.refetch()} />
          : !d?.items.length ? <p className="p-6">Không có người nào khớp. Hãy đổi từ khoá hoặc bộ lọc.</p> : (
            <>
              <ul className="lg:hidden">
                {d.items.map((u) => <li key={u.id} className="border-b border-vien last:border-0"><button type="button" aria-pressed={pick?.id === u.id} onClick={() => setPick(pick?.id === u.id ? null : u)} className={cx('flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left', pick?.id === u.id && 'bg-chinh-nhat')}><span className="min-w-0"><span className="block font-semibold">{u.fullName}</span><span className="block text-mo">{[u.title, u.departmentName].filter(Boolean).join(', ')}</span></span><State on={u.active} /></button></li>)}
              </ul>
              <div className="overflow-x-auto max-lg:hidden">
                <table className="w-full min-w-[60rem] border-separate border-spacing-0 text-left [&_td]:border-b [&_td]:border-vien [&_td]:px-3 [&_td]:py-2 [&_th]:border-b [&_th]:border-vien [&_th]:px-3 [&_th]:py-2.5 [&_th]:font-medium [&_th]:text-mo [&_tr:last-child_td]:border-b-0">
                  <thead><tr><th scope="col">Mã</th><th scope="col">Họ tên</th><th scope="col">Chức danh</th><th scope="col">Khoa phòng</th><th scope="col">Loại nhân viên</th><th scope="col">Vai trò</th><th scope="col">Trạng thái</th></tr></thead>
                  <tbody>{d.items.map((u) => (
                    <tr key={u.id} className={pick?.id === u.id ? 'bg-chinh-nhat' : 'hover:bg-mat2'}>
                      <td>{u.manv}</td><td><button type="button" aria-pressed={pick?.id === u.id} onClick={() => setPick(u)} className="text-left font-semibold hover:text-chinh-chu hover:underline">{u.fullName}</button></td>
                      <td>{u.title}</td><td>{u.departmentName}</td><td>{u.employeeType}</td><td>{u.roles.join(', ')}</td><td><State on={u.active} /></td>
                    </tr>))}</tbody>
                </table>
              </div>
              {pages > 1 && <div className="flex items-center justify-between gap-3 border-t border-vien px-3 py-2 lg:justify-end"><Button disabled={search.page <= 1} onClick={() => set({ page: search.page - 1 })}><ChevronLeft size={17} aria-hidden />Trước</Button><span>Trang {d.page} trên {pages}</span><Button disabled={search.page >= pages} onClick={() => set({ page: search.page + 1 })}>Sau<ChevronRight size={17} aria-hidden /></Button></div>}
            </>)}
      </div>
      {pick && <Dock title={pick.fullName} note={[`Tài khoản ${pick.username}`, pick.roles.join(', ') || 'chưa có vai trò', pick.phone && `điện thoại ${pick.phone}`, `đăng nhập gần nhất: ${when(pick.lastLoginAt).toLowerCase()}`].filter(Boolean).join('; ')}><Button kind="dock" onClick={() => setPick(null)}>Bỏ chọn</Button></Dock>}
    </>
  );
}
