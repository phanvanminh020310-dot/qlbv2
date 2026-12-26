import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Check as Tick, Copy, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { RoleInput, type RoleItem } from '@qlbs/contracts';
import { PERMISSIONS, PERMISSION_GROUPS, SUPER_ADMIN, type Permission, type PermissionDef } from '@qlbs/rules';
import { FormSheet } from '../components/sheet.tsx';
import { Part, Split, useWide } from '../components/side.tsx';
import { Button, Check, Confirm, Done, Failed, Field, Loading, PageHeader, Pick, Tag, buttonClass, cx } from '../components/ui.tsx';
import { api, meQuery, refresh, rolesQuery } from '../lib/api.ts';
import { SCOPE } from '../lib/labels.ts';
import { can } from '../lib/nav.ts';

const GROUPS = Object.entries(PERMISSION_GROUPS).map(([name, items]) => ({ name, items: Object.entries(items) as [Permission, PermissionDef][] }));

function RoleForm({ role, copy, onClose, onSaved }: { role: RoleItem | null; copy: RoleItem | null; onClose: () => void; onSaved: (m: string) => void }) {
  const me = useSuspenseQuery(meQuery).data!, from = role ?? copy;
  const initial: RoleInput = { name: role?.name ?? '', description: from?.description ?? '', scope: from?.scope ?? 'HOME', permissions: from?.permissions ?? [], active: role?.active ?? true, ...(role ? { updatedAt: role.updatedAt } : {}) };
  return (
    <FormSheet title={role ? role.name : copy ? `Vai trò mới, chép từ ${copy.name}` : 'Thêm vai trò'} note={role && role.people > 0 ? `${role.people} người đang giữ, đổi là có hiệu lực ngay` : undefined} initial={initial} schema={RoleInput} path={role ? `/roles/${role.id}` : '/roles'} method={role ? 'PUT' : 'POST'} save={role ? 'Lưu' : 'Thêm vai trò'} onClose={onClose} onSaved={(r) => onSaved(r.message)}>
      {({ v, set, err }) => (
        <>
          <Field label="Tên vai trò" value={v.name} error={err.name} onChange={(e) => set({ name: e.target.value })} />
          <Field label="Dùng cho ai, làm việc gì" value={v.description} error={err.description} onChange={(e) => set({ description: e.target.value })} />
          <Pick label="Thường áp dụng cho" value={v.scope} error={err.scope} hint="Chỉ là gợi ý lúc giao, vẫn đổi được cho từng người" onChange={(e) => { const scope = e.target.value as RoleInput['scope']; set({ scope, permissions: scope === 'ALL' ? v.permissions : v.permissions.filter((p) => !PERMISSIONS[p as Permission]?.wholeOnly) }); }}>{(['HOME', 'ALL'] as const).map((k) => <option key={k} value={k}>{SCOPE[k]}</option>)}</Pick>
          {err.permissions && <p className="text-sm text-gap">{err.permissions}</p>}
          {GROUPS.map((g) => <fieldset key={g.name} className="border-t border-vien pt-2"><legend className="float-left mb-1 w-full font-semibold">{g.name}</legend><div className="clear-left">{g.items.map(([c, d]) => {
            const on = v.permissions.includes(c), off = !!d.guarded && !can(me, c), whole = !!d.wholeOnly && v.scope !== 'ALL';
            return <Check key={c} label={d.label} note={whole ? 'Chỉ dùng được với vai trò toàn viện' : off ? 'Bạn chưa có quyền này nên không thêm được' : d.hint} checked={on} disabled={!on && (off || whole)} onChange={() => set({ permissions: on ? v.permissions.filter((x) => x !== c) : [...v.permissions, c] })} />;
          })}</div></fieldset>)}
          {role && !role.builtin && <Check className="border-t border-vien" label="Đang dùng" note="Tắt thì mọi người mất các quyền của vai trò này ngay" checked={v.active} onChange={(e) => set({ active: e.target.checked })} />}
        </>)}
    </FormSheet>
  );
}

export function RolesPage() {
  const me = useSuspenseQuery(meQuery).data!, { data: roles, error, refetch } = useQuery(rolesQuery), wide = useWide('(min-width: 64rem)'), edit = can(me, 'role.edit');
  const [pickId, setPick] = useState<number | null>(null), [open, setOpen] = useState<'them' | 'chep' | 'sua' | null>(null), [ask, setAsk] = useState(false), [done, setDone] = useState('');
  const pick = roles?.find((r) => r.id === pickId) ?? null;
  const drop = useMutation({ mutationFn: () => api(null, `/roles/${pickId}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => { setAsk(false); setPick(null); setDone(r.message); void refresh('roles'); } });
  return (
    <>
      <PageHeader title="Vai trò" note="Ai cũng có sẵn phần việc của nhân viên; bác sĩ tự có phần của bác sĩ">{edit && <Button kind="primary" onClick={() => { setDone(''); setPick(null); setOpen('them'); }}><Plus size={17} aria-hidden />Thêm vai trò</Button>}</PageHeader>
      {done && <Done>{done}</Done>}
      <Split title={pick?.name ?? ''} note={pick && `${SCOPE[pick.scope]}${pick.builtin ? '; có sẵn trong phần mềm' : ''}`} onClose={() => setPick(null)} side={pick && (
        <>
          <Part title={`${pick.people} người đang giữ`} action={can(me, 'people.view') && pick.people > 0 && <Link to="/quan-tri/nhan-su" search={{ q: '', show: 'working', page: 1, pageSize: 25, roleId: pick.id }} className={buttonClass()}>Xem danh sách</Link>}><p className="text-mo">{pick.description}</p></Part>
          <Part title="Làm được" action={edit && pick.code !== SUPER_ADMIN && <Button onClick={() => setOpen('sua')}><Pencil size={15} aria-hidden />Sửa</Button>}>{pick.code === SUPER_ADMIN ? <p>Mọi việc trong phần mềm, không giới hạn. Vai trò này không sửa được.</p> : GROUPS.map((g) => ({ ...g, items: g.items.filter(([c]) => pick.permissions.includes(c)) })).filter((g) => g.items.length).map((g) => <div key={g.name} className="mb-2.5"><p className="text-sm text-mo">{g.name}</p><ul>{g.items.map(([c, d]) => <li key={c}>{d.label}</li>)}</ul></div>)}</Part>
          {edit && pick.code !== SUPER_ADMIN && <div className="flex flex-wrap gap-2 px-4 py-3"><Button onClick={() => setOpen('chep')}><Copy size={15} aria-hidden />Chép thành vai trò mới</Button>{!pick.builtin && <Button kind="warn" onClick={() => { drop.reset(); setAsk(true); }}>Xoá</Button>}</div>}
        </>)}>
        <div className="khoi">
          {error ? <Failed error={error} retry={() => void refetch()} /> : !roles ? <Loading label="Đang tải vai trò" /> : !wide ? (
            <ul>{roles.map((r) => <li key={r.id} className="border-b border-vien last:border-0"><button type="button" aria-pressed={pickId === r.id} onClick={() => setPick(r.id)} className="w-full px-3.5 py-3 text-left"><span className="flex items-start justify-between gap-3"><span className="font-semibold">{r.name}</span><span className="whitespace-nowrap text-mo">{r.people} người</span></span><span className="block text-mo">{r.description}</span>{!r.active && <Tag tone="gap">Ngừng dùng</Tag>}</button></li>)}</ul>
          ) : (
            <div className="max-h-[calc(100dvh-12rem)] overflow-auto">
              <table className="border-separate border-spacing-0 text-left">
                <thead><tr><th scope="col" className="sticky top-0 left-0 z-20 min-w-80 border-r border-b border-vien bg-mat px-3 align-bottom text-sm font-medium text-mo">Việc trong phần mềm</th>{roles.map((r) => <th key={r.id} scope="col" className={cx('sticky top-0 z-10 border-b border-vien p-0 align-bottom font-normal', pickId === r.id ? 'bg-chinh-nhat' : 'bg-mat')}><button type="button" aria-pressed={pickId === r.id} onClick={() => setPick(pickId === r.id ? null : r.id)} className="flex h-20 w-20 flex-col justify-end gap-0.5 px-1.5 pb-2 text-center font-hep text-sm leading-tight font-semibold hover:bg-chim">{r.name}<span className={cx('font-medium', r.active ? 'text-mo' : 'text-gap')}>{r.active ? `${r.people} người` : 'ngừng dùng'}</span></button></th>)}<th className="sticky top-0 z-10 w-full border-b border-vien bg-mat" /></tr></thead>
                {GROUPS.map((g) => (
                  <tbody key={g.name}>
                    <tr><th scope="rowgroup" className="sticky left-0 z-10 border-r border-vien bg-mat2 px-3 pt-3 pb-1 text-sm font-semibold">{g.name}</th><td colSpan={roles.length + 1} className="bg-mat2" /></tr>
                    {g.items.map(([c, d]) => <tr key={c} className="group"><th scope="row" className="sticky left-0 z-10 h-8 border-r border-vien bg-mat px-3 font-normal group-hover:bg-mat2">{d.label}</th>{roles.map((r) => <td key={r.id} className={cx('text-center group-hover:bg-mat2', pickId === r.id && 'bg-chinh-nhat group-hover:bg-chinh-nhat')}>{r.permissions.includes(c) && <Tick size={17} strokeWidth={2.5} aria-label="có" className={cx('mx-auto', r.active ? 'text-chinh-chu' : 'text-mo opacity-50')} />}</td>)}<td className="group-hover:bg-mat2" /></tr>)}
                  </tbody>))}
              </table>
            </div>)}
        </div>
      </Split>
      {open && <RoleForm key={`${open}${pickId}`} role={open === 'sua' ? pick : null} copy={open === 'chep' ? pick : null} onClose={() => setOpen(null)} onSaved={(m) => { setOpen(null); setDone(m); void refresh('roles', 'people', 'me'); }} />}
      {pick && <Confirm open={ask} onOpenChange={setAsk} title={`Xoá vai trò ${pick.name}?`} text={<p>Chỉ xoá được khi không còn ai giữ vai trò này. Không phục hồi được sau khi xoá.</p>} action="Xoá vai trò" danger busy={drop.isPending} error={drop.error?.message} onConfirm={() => drop.mutate()} />}
    </>
  );
}
