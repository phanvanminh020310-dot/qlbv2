import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ExceptionInput, type PermissionItem, type UserDetail } from '@qlbs/contracts';
import { Sheet } from '../components/sheet.tsx';
import { Alert, Button, Failed, Field, Loading, Pick, Tag } from '../components/ui.tsx';
import { HttpError, api, departmentsQuery, meQuery, permissionsQuery, refresh } from '../lib/api.ts';
import { SCOPE, groupBy, groupName } from '../lib/labels.ts';
import { can } from '../lib/nav.ts';

/** Xem, thêm, sửa, xoá, rồi mới tới các việc riêng. */
const ORDER = ['view', 'create', 'update', 'delete'], rank = (p: PermissionItem) => { const i = ORDER.indexOf(p.code.slice(p.module.length + 1)); return i < 0 ? ORDER.length : i; };
export const byGroup = (list: PermissionItem[]) => groupBy([...list].sort((a, b) => rank(a) - rank(b)), (p) => p.module).map(([m, items]) => ({ m, name: groupName(m), items })).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

/** Người này làm được gì: quyền cuối cùng sau khi cộng vai trò và quyền riêng. */
export function UserRights({ user, self, onClose }: { user: UserDetail; self: boolean; onClose: () => void }) {
  const me = useSuspenseQuery(meQuery).data!, perms = useQuery({ ...permissionsQuery, enabled: can(me, 'role.view') || can(me, 'user.assign-role') }), deps = useQuery(departmentsQuery);
  const edit = can(me, 'user.assign-role') && !user.isSuperAdmin && (!self || me.isSuperAdmin);
  const [add, setAdd] = useState(false), [v, setV] = useState({ permissionId: 0, effect: 'GRANT' as const as 'GRANT' | 'DENY', reason: '', expiresAt: '' }), [err, setErr] = useState<Record<string, string>>({});
  const ok = () => { setAdd(false); setV({ permissionId: 0, effect: 'GRANT', reason: '', expiresAt: '' }); setErr({}); return refresh('users', 'me'); };
  const save = useMutation({ mutationFn: (b: ExceptionInput) => api(null, `/users/${user.id}/exceptions`, b), onSuccess: ok, onError: (e) => { if (e instanceof HttpError) setErr(e.fields); } });
  const drop = useMutation({ mutationFn: (id: number) => api(null, `/users/${user.id}/exceptions/${id}`, undefined, 'DELETE'), onSuccess: ok });
  const mine = perms.data?.filter((p) => user.permissions.includes(p.code)) ?? [];
  const extra = user.scopeDepartmentIds.map((id) => deps.data?.find((d) => d.id === id)?.name).filter(Boolean);
  return (
    <Sheet title={`Quyền của ${user.fullName}`} note={`Được xem: ${SCOPE[user.dataScope].toLowerCase()}${user.dataScope === 'DEPT' ? ` (${[user.departmentName, ...extra].filter(Boolean).join(', ') || 'chưa gắn khoa'})` : ''}`} open onClose={onClose}>
      <div className="flex min-h-0 flex-1 flex-col gap-5 *:shrink-0 overflow-y-auto p-4 sm:p-5">
        {user.isSuperAdmin ? <p>Quản trị tối cao có toàn bộ quyền, không cần cấp riêng.</p> : (
          <section className="flex flex-col gap-3"><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Quyền riêng của người này</h3>{edit && !add && <Button onClick={() => setAdd(true)}>Thêm quyền riêng</Button>}</div>
            {!user.exceptions.length && !add && <p className="text-mo">Không có. Quyền lấy hoàn toàn theo vai trò.</p>}
            {drop.error && <Alert>{drop.error.message}</Alert>}
            <ul>{user.exceptions.map((x) => <li key={x.permissionId} className="flex items-start justify-between gap-3 border-t border-vien py-2.5"><div className="min-w-0"><p><Tag tone={x.expired ? 'mo' : x.effect === 'GRANT' ? 'tot' : 'gap'}>{x.expired ? 'Hết hạn' : x.effect === 'GRANT' ? 'Cấp thêm' : 'Thu hồi'}</Tag> <span className="font-medium">{x.name}</span></p><p className="mt-0.5 text-sm text-mo">{x.reason}{x.expiresAt && `, đến hết ${new Date(Date.parse(x.expiresAt) - 1).toLocaleDateString('vi-VN')}`}</p></div>{edit && <Button busy={drop.isPending && drop.variables === x.permissionId} onClick={() => drop.mutate(x.permissionId)}>Bỏ</Button>}</li>)}</ul>
            {add && <form noValidate className="flex flex-col gap-3.5 rounded-[5px] border border-vien p-3.5" onSubmit={(e) => { e.preventDefault(); const r = ExceptionInput.safeParse({ ...v, expiresAt: v.expiresAt || null }); if (!r.success) { setErr(Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.path[0] === 'permissionId' ? 'Chọn quyền' : i.message]))); return; } setErr({}); save.mutate(r.data); }}>
              <Pick label="Việc cần làm" value={v.effect} onChange={(e) => setV({ ...v, effect: e.target.value as 'GRANT' | 'DENY', permissionId: 0 })}><option value="GRANT">Cấp thêm quyền ngoài vai trò</option><option value="DENY">Thu hồi quyền đang có từ vai trò</option></Pick>
              <Pick label="Quyền" value={v.permissionId} error={err.permissionId} onChange={(e) => setV({ ...v, permissionId: Number(e.target.value) })}><option value={0}>Chọn quyền</option>{byGroup(perms.data?.filter((p) => (v.effect === 'DENY') === user.permissions.includes(p.code) && (v.effect === 'DENY' || can(me, p.code))) ?? []).map((g) => <optgroup key={g.m} label={g.name}>{g.items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}</Pick>
              <Field label="Lý do" value={v.reason} error={err.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
              <Field label="Đến hết ngày" type="date" value={v.expiresAt} error={err.expiresAt} hint="Để trống là không có hạn" onChange={(e) => setV({ ...v, expiresAt: e.target.value })} />
              {save.error && !Object.keys(err).length && <Alert>{save.error.message}</Alert>}
              <div className="flex justify-end gap-2"><Button onClick={() => { setAdd(false); setErr({}); }}>Thôi</Button><Button type="submit" kind="primary" busy={save.isPending}>Lưu quyền riêng</Button></div>
            </form>}
          </section>)}
        <section><h3 className="mb-2 font-semibold">Làm được {user.permissions.length} việc</h3>
          {perms.error ? <Failed error={perms.error} retry={() => void perms.refetch()} /> : perms.isLoading ? <Loading label="Đang tải quyền" /> : byGroup(mine).map((g) => <div key={g.m} className="border-t border-vien py-2 sm:grid sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-3"><p className="font-medium">{g.name}</p><p className="text-mo">{g.items.map((p) => p.name).join('; ')}</p></div>)}
        </section>
      </div>
    </Sheet>
  );
}
