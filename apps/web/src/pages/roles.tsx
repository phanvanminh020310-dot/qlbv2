import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Copy, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { RoleInput, type PermissionItem, type RoleItem } from '@qlbs/contracts';
import { FormSheet } from '../components/sheet.tsx';
import { Button, Check, Confirm, Dock, Done, Failed, Field, Loading, PageHeader, Pick, Tag, box, cx, table } from '../components/ui.tsx';
import { api, meQuery, permissionsQuery, refresh, rolesQuery } from '../lib/api.ts';
import { SCOPE } from '../lib/labels.ts';
import { can, fold } from '../lib/nav.ts';
import { byGroup } from './user-rights.tsx';

function RoleForm({ role, copy, perms, onClose, onSaved }: { role: RoleItem | null; copy: RoleItem | null; perms: PermissionItem[]; onClose: () => void; onSaved: (m: string) => void }) {
  const me = useSuspenseQuery(meQuery).data!, [q, setQ] = useState(''), from = role ?? copy;
  const initial: RoleInput = { code: role?.code ?? '', name: role?.name ?? '', description: from?.description ?? '', dataScope: from?.dataScope ?? 'OWN', active: role?.active ?? true, permissionIds: from?.permissionIds ?? [], ...(role ? { updatedAt: role.updatedAt } : {}) };
  const locked = role?.code === 'SUPER_ADMIN' ? 'Quản trị tối cao luôn có toàn bộ quyền, không cần và không thể sửa.' : role && !can(me, 'role.update') ? 'Bạn chưa được cấp quyền sửa nên chỉ xem được vai trò này.' : undefined;
  const groups = byGroup(perms.filter((p) => !q.trim() || fold(`${p.name} ${p.code}`).includes(fold(q.trim()))));
  return (
    <FormSheet wide title={role ? role.name : copy ? `Vai trò mới, chép từ ${copy.name}` : 'Thêm vai trò'} note={role ? `${role.userCount} người đang có vai trò này` : undefined} initial={initial} schema={RoleInput} path={role ? `/roles/${role.id}` : '/roles'} method={role ? 'PUT' : 'POST'} save={role ? 'Lưu' : 'Thêm vai trò'} readOnly={locked} onClose={onClose} onSaved={(r) => onSaved(r.message)}>
      {({ v, set, err }) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tên vai trò" value={v.name} error={err.name} onChange={(e) => set({ name: e.target.value })} />
            <Field label="Mã" value={v.code} error={err.code} disabled={role?.isSystem} hint={role?.isSystem ? 'Vai trò có sẵn nên không đổi mã' : 'Chữ không dấu, số, gạch dưới'} onChange={(e) => set({ code: e.target.value.toUpperCase() })} />
            <Pick label="Được xem dữ liệu của" value={v.dataScope} error={err.dataScope} onChange={(e) => set({ dataScope: e.target.value as RoleInput['dataScope'] })}>{Object.entries(SCOPE).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Pick>
            <Field label="Mô tả" value={v.description} error={err.description} onChange={(e) => set({ description: e.target.value })} />
          </div>
          {!role?.isSystem && role && <Check label="Đang dùng" note="Tắt thì mọi người mất các quyền của vai trò này ngay" checked={v.active} onChange={(e) => set({ active: e.target.checked })} />}
          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Quyền ({role?.code === 'SUPER_ADMIN' ? perms.length : v.permissionIds.length} trên {perms.length})</h3><label className={cx(box, 'flex items-center gap-2 max-sm:w-full sm:w-64')}><Search size={16} className="text-mo" aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm quyền" placeholder="Tìm quyền" className="min-w-0 flex-1 bg-transparent outline-none" /></label></div>
            {groups.map((g) => {
              const ids = g.items.filter((p) => v.permissionIds.includes(p.id) || can(me, p.code)).map((p) => p.id), on = ids.filter((id) => v.permissionIds.includes(id)).length;
              return (
                <div key={g.m} className="border-t border-vien pt-2 sm:grid sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-3">
                  <Check className="self-start font-medium" label={g.name} note={`${on} trên ${g.items.length}`} checked={on > 0 && on === ids.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < ids.length; }} onChange={() => set({ permissionIds: on === ids.length ? v.permissionIds.filter((x) => !ids.includes(x)) : [...new Set([...v.permissionIds, ...ids])] })} />
                  <div className="grid sm:grid-cols-2">{g.items.map((p) => <Check key={p.id} label={p.name} checked={role?.code === 'SUPER_ADMIN' || v.permissionIds.includes(p.id)} disabled={!v.permissionIds.includes(p.id) && !can(me, p.code)} onChange={() => set({ permissionIds: v.permissionIds.includes(p.id) ? v.permissionIds.filter((x) => x !== p.id) : [...v.permissionIds, p.id] })} />)}</div>
                </div>);
            })}
            {!groups.length && <p className="text-mo">Không có quyền nào khớp.</p>}
          </section>
        </>)}
    </FormSheet>
  );
}

export function RolesPage() {
  const me = useSuspenseQuery(meQuery).data!, roles = useQuery(rolesQuery), perms = useQuery(permissionsQuery);
  const [pickId, setPick] = useState<number | null>(null), [open, setOpen] = useState<'them' | 'chep' | 'sua' | null>(null), [ask, setAsk] = useState(false), [done, setDone] = useState('');
  const pick = roles.data?.find((r) => r.id === pickId) ?? null;
  const drop = useMutation({ mutationFn: () => api(null, `/roles/${pickId}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: (r) => { setAsk(false); setPick(null); setDone(r.message); void refresh('roles'); } });
  const err = roles.error ?? perms.error, count = (r: RoleItem) => r.code === 'SUPER_ADMIN' ? 'Toàn bộ' : `${r.permissionIds.length}`;
  return (
    <>
      <PageHeader title="Vai trò và quyền" note={roles.data && `${roles.data.length} vai trò`}>{can(me, 'role.create') && <Button kind="primary" onClick={() => { setDone(''); setPick(null); setOpen('them'); }}><Plus size={17} aria-hidden />Thêm vai trò</Button>}</PageHeader>
      {done && <Done>{done}</Done>}
      <div className="border border-vien bg-mat">
        {err ? <Failed error={err} retry={() => { void roles.refetch(); void perms.refetch(); }} /> : !roles.data || !perms.data ? <Loading label="Đang tải vai trò" /> : (
          <>
            <ul className="lg:hidden">{roles.data.map((r) => <li key={r.id} className="border-b border-vien last:border-0"><button type="button" aria-pressed={pickId === r.id} onClick={() => setPick(pickId === r.id ? null : r.id)} className={cx('w-full px-3.5 py-3 text-left', pickId === r.id && 'bg-chinh-nhat')}><span className="flex items-start justify-between gap-3"><span className="font-semibold">{r.name}</span>{!r.active && <Tag tone="gap">Ngừng dùng</Tag>}</span><span className="block text-mo">{SCOPE[r.dataScope]}; {count(r).toLowerCase()} quyền; {r.userCount} người</span></button></li>)}</ul>
            <div className="overflow-x-auto max-lg:hidden"><table className={table}><thead><tr><th scope="col">Vai trò</th><th scope="col">Được xem</th><th scope="col" className="text-right">Quyền</th><th scope="col" className="text-right">Người có</th><th scope="col">Mô tả</th></tr></thead><tbody>{roles.data.map((r) => (
              <tr key={r.id} onClick={() => setPick(r.id)} className={cx('cursor-pointer', pickId === r.id ? 'bg-chinh-nhat' : 'hover:bg-mat2')}><td><button type="button" aria-pressed={pickId === r.id} className="text-left font-semibold">{r.name}</button>{!r.active && <span className="ml-2"><Tag tone="gap">Ngừng dùng</Tag></span>}</td><td className="whitespace-nowrap">{SCOPE[r.dataScope]}</td><td className="text-right">{count(r)}</td><td className="text-right">{r.userCount}</td><td className="text-mo"><span className="line-clamp-2">{r.description}</span></td></tr>))}</tbody></table></div>
          </>)}
      </div>
      {pick && <Dock onClose={() => setPick(null)} title={pick.name} note={`${count(pick)} quyền; ${pick.userCount} người; mã ${pick.code}${pick.isSystem ? '; có sẵn nên không xoá được' : ''}`}>
        <Button kind="dock" onClick={() => setOpen('sua')}>{can(me, 'role.update') && pick.code !== 'SUPER_ADMIN' ? 'Sửa quyền' : 'Xem quyền'}</Button>
        {can(me, 'role.create') && pick.code !== 'SUPER_ADMIN' && <Button kind="dock" onClick={() => setOpen('chep')}><Copy size={16} aria-hidden />Chép thành vai trò mới</Button>}
        {can(me, 'user.view') && <Link to="/quan-tri/nguoi-dung" search={{ q: '', status: 'active', page: 1, pageSize: 25, roleId: pick.id }} className="inline-flex min-h-11 items-center rounded-[5px] border border-white/30 px-3.5 text-white hover:bg-white/15 lg:min-h-9">Xem người có vai trò</Link>}
        {can(me, 'role.delete') && !pick.isSystem && <Button kind="dock" onClick={() => { drop.reset(); setAsk(true); }}>Xoá</Button>}
      </Dock>}
      {open && perms.data && <RoleForm key={`${open}${pickId}`} role={open === 'sua' ? pick : null} copy={open === 'chep' ? pick : null} perms={perms.data} onClose={() => setOpen(null)} onSaved={(m) => { setOpen(null); setDone(m); void refresh('roles', 'users', 'me'); }} />}
      {pick && <Confirm open={ask} onOpenChange={setAsk} title={`Xoá vai trò ${pick.name}?`} text={<p>Chỉ xoá được khi không còn ai có vai trò này. Không phục hồi được sau khi xoá.</p>} action="Xoá vai trò" danger busy={drop.isPending} error={drop.error?.message} onConfirm={() => drop.mutate()} />}
    </>
  );
}
