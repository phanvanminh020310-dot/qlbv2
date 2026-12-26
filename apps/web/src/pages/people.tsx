import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NewPersonInput, PersonInput, type PeopleQuery, type PersonDetail, type PersonItem } from '@qlbs/contracts';
import { FormSheet, Sheet } from '../components/sheet.tsx';
import { Split } from '../components/side.tsx';
import { Button, Check, Done, Failed, Field, Loading, PageHeader, Pager, Pick, SearchBox, Secret, Segment, Tag, box, cx, table, when } from '../components/ui.tsx';
import { catalogQuery, meQuery, peopleQuery, refresh, rolesQuery, unitsQuery } from '../lib/api.ts';
import { can } from '../lib/nav.ts';
import { PersonPanel } from './person-panel.tsx';

/** Chỉ nêu điều khác thường; người bình thường không cần nhãn. */
const State = ({ p }: { p: PersonItem }) => !p.active ? <Tag>Đã nghỉ</Tag> : p.account === 'LOCKED' ? <Tag tone="gap">Khoá</Tag> : p.account === 'PAUSED' ? <Tag tone="canh">Tạm khoá</Tag> : p.account === 'NONE' ? <Tag>Chưa có tài khoản</Tag> : null;

function PersonForm({ person, onClose, onSaved }: { person: PersonDetail | null; onClose: () => void; onSaved: (r: { message: string; id?: number; temporaryPassword?: string }) => void }) {
  const me = useSuspenseQuery(meQuery).data!, all = [useQuery(unitsQuery), useQuery(catalogQuery('chuc-danh')), useQuery(catalogQuery('chuc-vu')), useQuery(catalogQuery('loai-nhan-vien'))] as const, bad = all.find((q) => q.error), [units, titles, positions, types] = all.map((q) => q.data) as [typeof all[0]['data'], typeof all[1]['data'], typeof all[2]['data'], typeof all[3]['data']];
  const [account, setAccount] = useState(!person && can(me, 'people.account')), title = person?.fullName ?? 'Thêm người';
  if (bad) return <Sheet title={title} open onClose={onClose}><Failed error={bad.error!} retry={() => all.forEach((q) => void q.refetch())} /></Sheet>;
  if (!units || !titles || !positions || !types) return <Sheet title={title} open onClose={onClose}><Loading label="Đang tải danh mục" /></Sheet>;
  const reach = me.access['people.edit'], allowed = units.filter((u) => u.id === person?.unitId || (u.active && (reach === 'ALL' || reach?.includes(u.id))));
  const initial: PersonInput & { username?: string } = person
    ? { staffCode: person.staffCode, fullName: person.fullName, professionId: person.professionId, employeeTypeId: person.employeeTypeId, unitId: person.unitId, positionIds: person.positionIds, phone: person.phone, email: person.email, note: person.note, active: person.active, updatedAt: person.updatedAt }
    : { staffCode: '', fullName: '', professionId: null, employeeTypeId: null, unitId: reach === 'ALL' ? null : allowed[0]?.id ?? null, positionIds: [], phone: '', email: '', note: '', active: true, username: account ? '' : undefined };
  const num = (v: string) => Number(v) || null, moved = person && person.unitId !== null;
  return (
    <FormSheet title={title} note={person ? undefined : 'Hồ sơ trước, tài khoản và quyền giao sau cũng được'} initial={initial} schema={person ? PersonInput : NewPersonInput} path={person ? `/people/${person.id}` : '/people'} method={person ? 'PUT' : 'POST'} save={person ? 'Lưu' : 'Thêm người'} onClose={onClose} onSaved={onSaved}>
      {({ v, set, err }) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Họ tên" value={v.fullName} onChange={(e) => set({ fullName: e.target.value })} error={err.fullName} autoComplete="off" /></div>
            <Field label="Mã nhân viên" value={v.staffCode} onChange={(e) => set({ staffCode: e.target.value })} error={err.staffCode} autoComplete="off" />
            <Pick label="Chức danh" value={v.professionId ?? ''} onChange={(e) => set({ professionId: num(e.target.value) })} error={err.professionId}><option value="">Chưa khai báo</option>{titles.filter((x) => x.active || x.id === person?.professionId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick>
            <Pick label="Đơn vị" value={v.unitId ?? ''} onChange={(e) => set({ unitId: num(e.target.value), unitFrom: undefined })} error={err.unitId}><option value="">Chưa chọn</option>{allowed.map((u) => <option key={u.id} value={u.id}>{'\u2003'.repeat(u.depth)}{u.name}</option>)}</Pick>
            {v.unitId && v.unitId !== (person?.unitId ?? null) ? <Field label={moved ? 'Làm ở đơn vị mới từ ngày' : 'Bắt đầu làm từ ngày'} type="date" value={v.unitFrom ?? ''} onChange={(e) => set({ unitFrom: e.target.value || undefined })} error={err.unitFrom} hint={moved ? 'Để trống là từ hôm nay. Công trước ngày này vẫn tính cho đơn vị cũ.' : 'Để trống là từ hôm nay'} />
              : <Pick label="Loại nhân viên" value={v.employeeTypeId ?? ''} onChange={(e) => set({ employeeTypeId: num(e.target.value) })} error={err.employeeTypeId}><option value="">Chưa khai báo</option>{types.filter((x) => x.active || x.id === person?.employeeTypeId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick>}
            {v.unitId !== null && v.unitId !== (person?.unitId ?? null) && <Pick label="Loại nhân viên" value={v.employeeTypeId ?? ''} onChange={(e) => set({ employeeTypeId: num(e.target.value) })} error={err.employeeTypeId}><option value="">Chưa khai báo</option>{types.filter((x) => x.active || x.id === person?.employeeTypeId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick>}
            <Field label="Điện thoại" type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} error={err.phone} autoComplete="off" />
            <Field label="Thư điện tử" type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} error={err.email} autoComplete="off" />
            <div className="sm:col-span-2"><Field label="Ghi chú" value={v.note} onChange={(e) => set({ note: e.target.value })} error={err.note} /></div>
          </div>
          {!person && can(me, 'people.account') && <section className="border-t border-vien pt-3"><Check label="Mở tài khoản đăng nhập" note="Phần mềm tự tạo mật khẩu tạm sau khi lưu" checked={account} onChange={(e) => { setAccount(e.target.checked); set({ username: e.target.checked ? v.staffCode : undefined }); }} />{account && <div className="mt-2 sm:w-1/2"><Field label="Tên đăng nhập" value={v.username ?? ''} onChange={(e) => set({ username: e.target.value })} error={err.username} autoComplete="off" autoCapitalize="none" spellCheck={false} /></div>}</section>}
          <details className="border-t border-vien pt-3" open={initial.positionIds.length > 0}><summary className="min-h-9 content-center font-semibold">Chức vụ{v.positionIds.length > 0 && ` (${v.positionIds.length})`}</summary><div className="grid sm:grid-cols-2">{positions.filter((x) => x.active || v.positionIds.includes(x.id)).map((x) => <Check key={x.id} label={x.name} checked={v.positionIds.includes(x.id)} onChange={() => set({ positionIds: v.positionIds.includes(x.id) ? v.positionIds.filter((y) => y !== x.id) : [...v.positionIds, x.id].sort((a, b) => a - b) })} />)}</div></details>
          {person && person.id !== me.id && <Check label="Đang làm việc" note="Tắt khi người này nghỉ việc hoặc chuyển đi: không đăng nhập được, không còn trong danh sách chọn; dữ liệu cũ giữ nguyên" checked={v.active} onChange={(e) => set({ active: e.target.checked })} />}
        </>)}
    </FormSheet>
  );
}

export function PeoplePage() {
  const search = useSearch({ from: '/khung/quan-tri/nhan-su' }), go = useNavigate({ from: '/quan-tri/nhan-su' }), me = useSuspenseQuery(meQuery).data!;
  const { nguoi, ...query } = search, people = useQuery(peopleQuery(query)), units = useQuery(unitsQuery), roles = useQuery(rolesQuery), d = people.data;
  const [text, setText] = useState(search.q), [form, setForm] = useState<PersonDetail | 'new' | null>(null), [done, setDone] = useState<{ message: string; password?: string } | null>(null);
  const set = (v: Partial<PeopleQuery>) => void go({ search: { ...query, page: 1, ...v }, replace: true }), pick = (id?: number) => { setDone(null); void go({ search: { ...query, ...(id ? { nguoi: id } : {}) }, replace: true }); };
  useEffect(() => { if (text.trim() === search.q) return; const t = setTimeout(() => set({ q: text.trim() }), 250); return () => clearTimeout(t); });
  const told = (r: { message: string; temporaryPassword?: string }) => setDone({ message: r.message, password: r.temporaryPassword });
  const SHOW: { id: PeopleQuery['show']; label: string }[] = [{ id: 'working', label: 'Đang làm việc' }, { id: 'no-account', label: 'Chưa có tài khoản' }, { id: 'locked', label: 'Tài khoản khoá' }, { id: 'left', label: 'Đã nghỉ' }, ...(can(me, 'people.edit') ? [{ id: 'deleted' as const, label: 'Đã xoá' }] : [])];
  const one = d?.items.find((x) => x.id === nguoi), sub = one && [one.profession, one.unitName].filter(Boolean).join(', ');
  return (
    <>
      <PageHeader title="Nhân sự" note={d && `${d.total.toLocaleString('vi-VN')} người`}>{can(me, 'people.edit') && <Button kind="primary" onClick={() => { setDone(null); setForm('new'); }}><UserPlus size={17} aria-hidden />Thêm người</Button>}</PageHeader>
      <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap">
        <SearchBox className="col-span-2 lg:w-72" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tìm người" placeholder="Tên, mã, chức danh, điện thoại" />
        <select aria-label="Đơn vị" className={cx(box, 'min-w-0 lg:max-w-60')} value={search.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || undefined })}><option value="">Mọi đơn vị</option>{units.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select aria-label="Vai trò" className={cx(box, 'min-w-0 lg:max-w-52')} value={search.roleId ?? ''} onChange={(e) => set({ roleId: Number(e.target.value) || undefined })}><option value="">Mọi vai trò</option>{roles.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <Segment className="col-span-2 max-w-full lg:ml-auto" label="Tình trạng" value={search.show} options={SHOW} onChange={(show) => set({ show })} />
      </div>
      {done && !done.password && <Done>{done.message}</Done>}
      <Split title={one?.fullName ?? 'Hồ sơ'} note={sub} onClose={() => pick()} side={nguoi ? <PersonPanel key={nguoi} id={nguoi} onEdit={setForm} onDone={(r, gone) => { if (gone) pick(); told(r); }} /> : null}>
        <div className={cx('khoi', people.isPlaceholderData && 'opacity-60')} aria-busy={people.isFetching}>
          {people.isPending ? <Loading label="Đang tải nhân sự" /> : people.error ? <Failed error={people.error} retry={() => void people.refetch()} /> : !d?.items.length ? <p className="p-6">Không có người nào khớp. Hãy đổi từ khoá hoặc bộ lọc.</p> : (
            <>
              <ul className="@3xl:hidden">{d.items.map((p) => <li key={p.id} className="border-b border-vien last:border-0"><button type="button" aria-pressed={nguoi === p.id} onClick={() => pick(p.id)} className={cx('flex min-h-13 w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left', nguoi === p.id && 'bg-chinh-nhat')}><span className="min-w-0"><span className="block font-semibold">{p.fullName}</span><span className="block text-mo">{[p.profession, p.unitName].filter(Boolean).join(', ')}</span></span><State p={p} /></button></li>)}</ul>
              <table className={cx(table, 'hidden @3xl:table')}>
                <thead><tr><th scope="col">Họ tên</th><th scope="col">Chức danh, chức vụ</th><th scope="col">Đơn vị</th><th scope="col" className="hidden @5xl:table-cell">Vai trò</th><th scope="col" className="hidden @6xl:table-cell">Đăng nhập gần nhất</th><th scope="col"><span className="sr-only">Tình trạng</span></th></tr></thead>
                <tbody>{d.items.map((p) => (
                  <tr key={p.id} onClick={() => pick(p.id)} className={cx('cursor-pointer', nguoi === p.id ? 'bg-chinh-nhat' : 'hover:bg-mat2')}>
                    <td><button type="button" aria-pressed={nguoi === p.id} className="text-left font-semibold">{p.fullName}</button><span className="ml-2 font-hep text-sm text-mo">{p.staffCode}</span></td><td>{p.profession}{p.positions.length > 0 && <span className="text-mo">{p.profession && ', '}{p.positions.join(', ')}</span>}</td><td>{p.unitName}</td><td className="hidden @5xl:table-cell">{p.roles.join(', ') || <span className="text-mo">Nhân viên</span>}</td><td className="hidden text-mo @6xl:table-cell">{p.account === 'NONE' ? '' : when(p.lastSignInAt)}</td><td className="text-right"><State p={p} /></td>
                  </tr>))}</tbody>
              </table>
              <Pager page={d.page} pages={Math.ceil(d.total / d.pageSize)} onPage={(page) => set({ page })} />
            </>)}
        </div>
      </Split>
      {form && <PersonForm key={form === 'new' ? 0 : form.id} person={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={(r) => { const isNew = form === 'new'; setForm(null); if (isNew && r.id) pick(r.id); told(r); return refresh('people', 'units', 'me'); }} />}
      {done?.password && <Sheet title="Mật khẩu tạm" note={done.message} open onClose={() => setDone(null)}><div className="flex flex-col gap-3 p-4 sm:p-5"><Secret value={done.password} /><p>Hãy gửi riêng cho đúng người. Mật khẩu này chỉ hiện một lần, đóng lại là không xem được nữa. Người nhận phải đặt mật khẩu mới ở lần đăng nhập đầu.</p><Button kind="primary" onClick={() => setDone(null)}>Đã ghi lại, đóng</Button></div></Sheet>}
    </>
  );
}
