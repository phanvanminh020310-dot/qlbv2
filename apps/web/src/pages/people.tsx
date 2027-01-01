import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NewPersonInput, PeopleQuery, PersonInput, type PersonDetail, type PersonItem } from '@qlbs/contracts';
import { PEOPLE_COLUMNS, dm, today } from '@qlbs/rules';
import { ServerGrid } from '../components/grid/server.tsx';
import { FormSheet, Sheet } from '../components/sheet.tsx';
import { Split } from '../components/side.tsx';
import { Select } from '../components/select.tsx';
import { Alert, Button, Check, Done, Failed, Field, Loading, PageHeader, Pick, SearchBox, Secret, Segment, Tag, box, cx } from '../components/ui.tsx';
import { catalogQuery, meQuery, moveQuery, peopleQuery, refresh, rolesQuery, unitsQuery } from '../lib/api.ts';
import { can } from '../lib/nav.ts';
import { PersonPanel } from './person-panel.tsx';

/** Chỉ nêu điều khác thường; người bình thường không cần nhãn. */
const State = ({ p }: { p: PersonItem }) => !p.active ? <Tag>Đã nghỉ</Tag> : p.account === 'LOCKED' ? <Tag tone="gap">Khoá</Tag> : p.account === 'PAUSED' ? <Tag tone="canh">Tạm khoá</Tag> : p.account === 'NONE' ? <Tag>Chưa có tài khoản</Tag> : null;

/** Nói trước điều sẽ xảy ra với bảng chấm công, để người chuyển biết ngày nào đi theo và vì sao có lúc chưa chuyển được. */
function MoveNote({ id, unitId, from }: { id: number; unitId: number; from?: string }) {
  const q = useQuery(moveQuery(id, unitId, from)), x = q.data;
  if (q.error) return <Alert>{q.error.message}</Alert>; if (!x) return <p role="status" className="text-mo">Đang xem bảng chấm công…</p>; if (x.blocked) return <Alert>{x.blocked}</Alert>; if (!x.days.length) return null;
  const places = [...new Set(x.days.map((d) => d.unit))].join(', ');
  return (
    <div role="status" className="rounded-md bg-chim px-3.5 py-2.5">
      <p><span className="font-semibold">{x.days.length} ngày đã chấm ở {places}</span> sẽ chuyển sang {x.to} khi lưu.</p>
      <ul className="mt-2 flex flex-wrap gap-1.5">{x.days.map((d) => <li key={`${d.day}${d.unit}`} title={d.note || undefined} className="rounded border border-vien bg-mat px-2 py-0.5"><span className="text-mo">{dm(d.day)}</span> <b className="font-semibold">{d.codes.join(' + ') || 'Ghi chú'}</b></li>)}</ul>
      {x.duty && <p className="mt-2 text-mo">Có ngày trực xếp ở nơi cũ. Phần mềm sẽ nhắc người chấm công của nơi mới xem lại.</p>}
    </div>
  );
}
function PersonForm({ person, onClose, onSaved }: { person: PersonDetail | null; onClose: () => void; onSaved: (r: { message: string; id?: number; temporaryPassword?: string }) => void }) {
  const me = useSuspenseQuery(meQuery).data!, all = [useQuery(unitsQuery), useQuery(catalogQuery('chuc-danh')), useQuery(catalogQuery('chuc-vu')), useQuery(catalogQuery('loai-nhan-vien'))] as const, bad = all.find((q) => q.error), [units, titles, positions, types] = all.map((q) => q.data) as [typeof all[0]['data'], typeof all[1]['data'], typeof all[2]['data'], typeof all[3]['data']];
  const [account, setAccount] = useState(!person && can(me, 'people.account')), title = person?.fullName ?? 'Thêm người';
  if (bad) return <Sheet title={title} open onClose={onClose}><Failed error={bad.error!} retry={() => all.forEach((q) => void q.refetch())} /></Sheet>;
  if (!units || !titles || !positions || !types) return <Sheet title={title} open onClose={onClose}><Loading label="Đang tải danh mục" /></Sheet>;
  const reach = me.access['people.edit'], allowed = units.filter((u) => u.id === person?.unitId || (u.active && (reach === 'ALL' || reach?.includes(u.id))));
  const initial: PersonInput & { username?: string } = person
    ? { staffCode: person.staffCode, fullName: person.fullName, professionId: person.professionId, employeeTypeId: person.employeeTypeId, unitId: person.unitId, positionIds: person.positionIds, phone: person.phone, email: person.email, note: person.note, active: person.active, unitFrom: person.startedOn ?? undefined, updatedAt: person.updatedAt }
    : { staffCode: '', fullName: '', professionId: null, employeeTypeId: null, unitId: reach === 'ALL' ? null : allowed[0]?.id ?? null, positionIds: [], phone: '', email: '', note: '', active: true, unitFrom: today(), username: account ? '' : undefined };
  const num = (v: string) => Number(v) || null, moved = person && person.unitId !== null;
  return (
    <FormSheet title={title} note={person ? undefined : 'Hồ sơ trước, tài khoản và quyền giao sau cũng được'} initial={initial} schema={person ? PersonInput : NewPersonInput} path={person ? `/people/${person.id}` : '/people'} method={person ? 'PUT' : 'POST'} save={person ? 'Lưu' : 'Thêm người'} onClose={onClose} onSaved={onSaved}>
      {({ v, set, err }) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Họ tên" value={v.fullName} onChange={(e) => set({ fullName: e.target.value })} error={err.fullName} autoComplete="off" /></div>
            <Field label="Mã nhân viên" value={v.staffCode} onChange={(e) => set({ staffCode: e.target.value })} error={err.staffCode} autoComplete="off" />
            <Pick label="Chức danh" value={v.professionId ?? ''} onChange={(e) => set({ professionId: num(e.target.value) })} error={err.professionId}><option value="">Chưa khai báo</option>{titles.filter((x) => x.active || x.id === person?.professionId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick>
            <Pick label="Đơn vị" value={v.unitId ?? ''} onChange={(e) => { const unitId = num(e.target.value); set({ unitId, unitFrom: !person ? v.unitFrom : unitId === person.unitId ? person.startedOn ?? undefined : undefined }); }} error={err.unitId}><option value="">Chưa chọn</option>{allowed.map((u) => <option key={u.id} value={u.id}>{'\u2003'.repeat(u.depth)}{u.name}</option>)}</Pick>
            <Field label={person && moved && v.unitId !== person.unitId ? 'Làm ở đơn vị mới từ ngày' : 'Ngày bắt đầu làm việc'} type="date" value={v.unitFrom ?? ''} onChange={(e) => set({ unitFrom: e.target.value || undefined })} error={err.unitFrom} hint={person && moved && v.unitId !== person.unitId ? 'Để trống là từ hôm nay. Công trước ngày này vẫn tính cho đơn vị cũ.' : person && !person.startedOn ? 'Chưa ghi ngày bắt đầu. Nhập ngày để chấm công chỉ tính từ ngày này; để trống thì tính từ đầu như cũ' : 'Chấm công tính từ ngày này; ngày trước đó không tính công và không chấm được'} />
            <Pick label="Loại nhân viên" value={v.employeeTypeId ?? ''} onChange={(e) => set({ employeeTypeId: num(e.target.value) })} error={err.employeeTypeId}><option value="">Chưa khai báo</option>{types.filter((x) => x.active || x.id === person?.employeeTypeId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick>
            {person && v.unitId !== null && v.unitId !== person.unitId && <div className="empty:hidden sm:col-span-2"><MoveNote id={person.id} unitId={v.unitId} from={v.unitFrom} /></div>}
            <Field label="Điện thoại" type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} error={err.phone} autoComplete="off" />
            <Field label="Thư điện tử" type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} error={err.email} autoComplete="off" />
            <div className="sm:col-span-2"><Field label="Ghi chú" value={v.note} onChange={(e) => set({ note: e.target.value })} error={err.note} /></div>
          </div>
          {!person && can(me, 'people.account') && <section className="border-t border-vien pt-3"><Check label="Mở tài khoản đăng nhập" note="Phần mềm tự tạo mật khẩu tạm sau khi lưu" checked={account} onChange={(e) => { setAccount(e.target.checked); set({ username: e.target.checked ? v.staffCode : undefined }); }} />{account && <div className="mt-2 sm:w-1/2"><Field label="Tên đăng nhập" value={v.username ?? ''} onChange={(e) => set({ username: e.target.value })} error={err.username} autoComplete="off" autoCapitalize="none" spellCheck={false} /></div>}</section>}
          <details className="border-t border-vien pt-3" open={initial.positionIds.length > 0}><summary className="min-h-9 content-center font-semibold">Chức vụ{v.positionIds.length > 0 && ` (${v.positionIds.length})`}</summary><div className="grid sm:grid-cols-2">{positions.filter((x) => x.active || v.positionIds.includes(x.id)).map((x) => <Check key={x.id} label={x.name} checked={v.positionIds.includes(x.id)} onChange={() => set({ positionIds: v.positionIds.includes(x.id) ? v.positionIds.filter((y) => y !== x.id) : [...v.positionIds, x.id].sort((a, b) => a - b) })} />)}</div></details>
          {person && person.id !== me.id && <Check label="Đang làm việc" note="Tắt khi người này nghỉ việc hoặc chuyển đi: không đăng nhập được, không còn trong danh sách chọn; dữ liệu cũ giữ nguyên" checked={v.active} onChange={(e) => set({ active: e.target.checked, leftOn: e.target.checked ? undefined : today() })} />}
          {person && person.active && !v.active && <Field label="Ngày làm việc cuối" type="date" value={v.leftOn ?? ''} onChange={(e) => set({ leftOn: e.target.value || undefined })} error={err.leftOn} hint="Bảng công tính đến hết ngày này. Tài khoản khoá sau ngày đó." />}
        </>)}
    </FormSheet>
  );
}

const PRESETS = [{ label: 'Thường dùng', cols: PEOPLE_COLUMNS.filter((c) => !c.off).map((c) => c.key) }, { label: 'Danh bạ', cols: ['fullName', 'profession', 'positions', 'unitName', 'phone', 'email'] }, { label: 'Tài khoản', cols: ['fullName', 'unitName', 'username', 'account', 'roles', 'lastSignInAt', 'hasFace'] }];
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
        <Select aria-label="Đơn vị" className={cx(box, 'min-w-0 lg:max-w-60', !search.unitId && 'max-lg:hidden')} value={search.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || undefined })}><option value="">Mọi đơn vị</option>{units.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        <Select aria-label="Vai trò" className={cx(box, 'min-w-0 lg:max-w-52', !search.roleId && 'max-lg:hidden')} value={search.roleId ?? ''} onChange={(e) => set({ roleId: Number(e.target.value) || undefined })}><option value="">Mọi vai trò</option>{roles.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        <Segment className="col-span-2 max-w-full lg:ml-auto" label="Tình trạng" value={search.show} options={SHOW} onChange={(show) => set({ show })} />
      </div>
      {done && !done.password && <Done>{done.message}</Done>}
      <Split title={one?.fullName ?? 'Hồ sơ'} note={sub} onClose={() => pick()} side={nguoi ? <PersonPanel key={nguoi} id={nguoi} onEdit={setForm} onDone={(r, gone) => { if (gone) pick(); told(r); }} /> : null}>
        <ServerGrid name="nhan-su" label="Danh sách nhân sự" list={people} loading="Đang tải nhân sự" path="/people" query={query} set={set} defs={PEOPLE_COLUMNS} id={(p) => p.id} openId={nguoi} onOpen={(p) => pick(p.id)} presets={PRESETS}
          narrowed={!!(search.q || search.unitId || search.roleId || search.show !== 'working')} onWiden={() => { setText(''); void go({ search: { ...PeopleQuery.parse({}), pageSize: search.pageSize, order: search.order }, replace: true }); }} empty={<p>Chưa có ai trong danh sách này.</p>}
          draw={{ staffCode: (p) => <span className="font-hep">{p.staffCode}</span>, fullName: (p) => <span className="font-semibold">{p.fullName}{!p.active && <span className="ml-2"><Tag>Đã nghỉ</Tag></span>}</span>, username: (p) => <span className="font-hep">{p.username}</span>, roles: (p) => p.roles.length ? <span className="line-clamp-2" title={p.roles.join(', ')}>{p.roles.join(', ')}</span> : p.username && <span className="text-mo">Nhân viên</span>, account: (p) => p.account === 'LOCKED' ? <Tag tone="gap">Đã khoá</Tag> : p.account === 'PAUSED' ? <Tag tone="canh">Tạm khoá</Tag> : p.account === 'NONE' ? <span className="text-mo">Chưa có</span> : 'Đang mở' }}
          card={(p) => <span className="flex items-center justify-between gap-3"><span className="min-w-0"><span className="block font-semibold">{p.fullName}</span><span className="block text-mo">{[p.profession, p.unitName].filter(Boolean).join(', ')}</span></span><State p={p} /></span>} />
      </Split>
      {form && <PersonForm key={form === 'new' ? 0 : form.id} person={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={(r) => { const isNew = form === 'new'; setForm(null); if (isNew && r.id) pick(r.id); told(r); return refresh('people', 'units', 'me', 'time'); }} />}
      {done?.password && <Sheet title="Mật khẩu tạm" note={done.message} open onClose={() => setDone(null)}><div className="flex flex-col gap-3 p-4 sm:p-5"><Secret value={done.password} /><p>Hãy gửi riêng cho đúng người. Mật khẩu này chỉ hiện một lần, đóng lại là không xem được nữa. Người nhận phải đặt mật khẩu mới ở lần đăng nhập đầu.</p><Button kind="primary" onClick={() => setDone(null)}>Đã ghi lại, đóng</Button></div></Sheet>}
    </>
  );
}
