import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Camera, Eye, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { AccountInput, GrantInput, PersonSaved, type AccountAction, type GrantItem, type PersonDetail } from '@qlbs/contracts';
import { PERMISSIONS, PERMISSION_GROUPS, SUPER_ADMIN, type GrantScope, type Permission } from '@qlbs/rules';
import { FaceCapture } from '../components/face-capture.tsx';
import { FormSheet } from '../components/sheet.tsx';
import { Facts, Part } from '../components/side.tsx';
import { Alert, Button, Check, Confirm, Failed, Field, Loading, Pick, Segment, Tag, when } from '../components/ui.tsx';
import { api, catalogQuery, meQuery, personQuery, refresh, rolesQuery, unitsQuery } from '../lib/api.ts';
import { SCOPE, dmy, reachText } from '../lib/labels.ts';

type Saved = { message: string; temporaryPassword?: string };
type Ask = AccountAction | 'delete' | 'restore' | 'drop-face';
const ASK: Record<Ask, { label: string; title: (n: string) => string; text: string; danger?: boolean }> = {
  'reset-password': { label: 'Cấp mật khẩu tạm', title: (n) => `Cấp mật khẩu tạm cho ${n}?`, text: 'Mật khẩu đang dùng hết hiệu lực và mọi thiết bị của người này bị đăng xuất. Lần đăng nhập tới phải đặt mật khẩu mới.' },
  lock: { label: 'Khoá tài khoản', title: (n) => `Khoá tài khoản của ${n}?`, text: 'Người này bị đăng xuất ngay và không đăng nhập được cho tới khi mở lại. Hồ sơ, lịch và chấm công giữ nguyên.', danger: true },
  open: { label: 'Mở lại tài khoản', title: (n) => `Mở lại tài khoản của ${n}?`, text: 'Người này đăng nhập lại được bằng mật khẩu cũ.' },
  unpause: { label: 'Bỏ tạm khoá', title: (n) => `Bỏ tạm khoá cho ${n}?`, text: 'Tài khoản bị tạm khoá do nhập sai mật khẩu nhiều lần. Nếu quên mật khẩu, hãy cấp mật khẩu tạm.' },
  'sign-out': { label: 'Đăng xuất mọi thiết bị', title: (n) => `Đăng xuất mọi thiết bị của ${n}?`, text: 'Dùng khi người này mất điện thoại hoặc quên đăng xuất ở máy chung.' },
  delete: { label: 'Xoá hồ sơ', title: (n) => `Xoá hồ sơ của ${n}?`, text: 'Dùng khi nhập nhầm hoặc trùng. Hồ sơ biến khỏi danh sách, tài khoản và các quyền bị gỡ. Lịch, chấm công và nhật ký cũ vẫn giữ tên người này. Nếu người này nghỉ việc, hãy sửa hồ sơ và tắt Đang làm việc.', danger: true },
  restore: { label: 'Phục hồi hồ sơ', title: (n) => `Phục hồi hồ sơ của ${n}?`, text: 'Hồ sơ trở lại danh sách. Tài khoản và quyền phải mở lại.' },
  'drop-face': { label: 'Xoá khuôn mặt', title: (n) => `Xoá khuôn mặt của ${n}?`, text: 'Người này phải chụp lại mới nhận phòng khám bằng khuôn mặt được. Không lấy lại được ảnh đã xoá.', danger: true },
};
const grantScope = (g: GrantItem) => g.scope === 'UNITS' ? g.units.join(', ') : SCOPE[g.scope];

function GrantForm({ p, g, onClose, onSaved }: { p: PersonDetail; g: GrantItem | null; onClose: () => void; onSaved: (r: Saved) => void }) {
  const me = useSuspenseQuery(meQuery).data!, roles = useQuery(rolesQuery), units = useQuery(unitsQuery), [kind, setKind] = useState<'role' | 'one'>(g?.permission ? 'one' : 'role');
  const list = (roles.data ?? []).filter((r) => r.active && (r.code !== SUPER_ADMIN || me.isSuperAdmin) && (g ? r.id === g.roleId : !p.grants.some((x) => x.roleId === r.id)));
  const initial: GrantInput = g ? { roleId: g.roleId, permission: g.permission, scope: g.scope, unitIds: g.unitIds, expiresOn: g.expiresAt ? new Date(Date.parse(g.expiresAt) - 1).toLocaleDateString('sv-SE') : null, reason: g.reason } : { roleId: null, permission: null, scope: 'HOME', unitIds: [], expiresOn: null, reason: '' };
  return (
    <FormSheet title={g ? `Đổi phạm vi: ${g.name}` : 'Giao thêm quyền'} note={p.fullName} initial={initial} schema={GrantInput} path={`/people/${p.id}/grants`} method="POST" save={g ? 'Lưu' : 'Giao'} onClose={onClose} onSaved={onSaved}>
      {({ v, set, err }) => {
        const role = roles.data?.find((r) => r.id === v.roleId), codes = role ? role.permissions : v.permission ? [v.permission] : [], whole = codes.length > 0 && codes.every((c) => PERMISSIONS[c as Permission]?.wholeOnly);
        return (
          <>
            {!g && <Segment label="Cách giao" value={kind} options={[{ id: 'role', label: 'Theo vai trò' }, { id: 'one', label: 'Một quyền lẻ' }]} onChange={(k) => { setKind(k); set({ roleId: null, permission: null }); }} />}
            {kind === 'role'
              ? <Pick label="Vai trò" value={v.roleId ?? ''} error={err.roleId} disabled={!!g} hint={role?.description} onChange={(e) => { const r = roles.data?.find((x) => x.id === Number(e.target.value)); set({ roleId: r?.id ?? null, scope: r?.scope ?? 'HOME' }); }}><option value="">Chọn vai trò</option>{list.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Pick>
              : <Pick label="Quyền" value={v.permission ?? ''} error={err.permission ?? err.roleId} disabled={!!g} hint="Dùng cho trường hợp đặc biệt. Việc lặp lại ở nhiều người thì nên có vai trò." onChange={(e) => set({ permission: e.target.value || null, scope: PERMISSIONS[e.target.value as Permission]?.wholeOnly ? 'ALL' : v.scope })}><option value="">Chọn quyền</option>{Object.entries(PERMISSION_GROUPS).map(([group, items]) => <optgroup key={group} label={group}>{Object.entries(items).map(([c, d]) => <option key={c} value={c}>{d.label}</option>)}</optgroup>)}</Pick>}
            <Pick label="Áp dụng cho" value={v.scope} error={err.scope} onChange={(e) => set({ scope: e.target.value as GrantScope })}>{(['HOME', 'UNITS', 'ALL', 'SELF'] as const).map((k) => <option key={k} value={k} disabled={whole && k !== 'ALL'}>{k === 'HOME' && p.unitName ? `${SCOPE.HOME} (${p.unitName})` : SCOPE[k]}</option>)}</Pick>
            {v.scope === 'UNITS' && <div><p className="mb-1 font-medium">Đơn vị {v.unitIds.length > 0 && <span className="font-normal text-mo">đã chọn {v.unitIds.length}</span>}</p>{err.unitIds && <p className="mb-1 text-sm text-gap">{err.unitIds}</p>}<div className="khoi grid max-h-64 overflow-y-auto p-1 sm:grid-cols-2">{units.data?.filter((u) => u.active || v.unitIds.includes(u.id)).map((u) => <Check key={u.id} label={u.name} checked={v.unitIds.includes(u.id)} onChange={() => set({ unitIds: v.unitIds.includes(u.id) ? v.unitIds.filter((x) => x !== u.id) : [...v.unitIds, u.id] })} />)}</div></div>}
            <Field label="Dùng đến hết ngày" type="date" value={v.expiresOn ?? ''} error={err.expiresOn} hint="Để trống là không hết hạn" onChange={(e) => set({ expiresOn: e.target.value || null })} />
            <Field label={kind === 'one' ? 'Lý do' : 'Lý do (không bắt buộc)'} value={v.reason} error={err.reason} onChange={(e) => set({ reason: e.target.value })} />
            {role && <div><p className="mb-1 font-medium">Vai trò này làm được</p><ul className="columns-2 gap-4 text-mo max-sm:columns-1">{role.permissions.map((c) => <li key={c} className="break-inside-avoid py-0.5">{PERMISSIONS[c as Permission]?.label ?? c}</li>)}</ul></div>}
          </>);
      }}
    </FormSheet>
  );
}

export function PersonPanel({ id, onEdit, onDone }: { id: number; onEdit: (p: PersonDetail) => void; onDone: (r: Saved, gone?: boolean) => void }) {
  const me = useSuspenseQuery(meQuery).data!, q = useQuery(personQuery(id)), units = useQuery(unitsQuery), names = new Map(units.data?.map((u) => [u.id, u.shortName || u.name]));
  const cat = [useQuery(catalogQuery('chuc-danh')).data, useQuery(catalogQuery('chuc-vu')).data, useQuery(catalogQuery('loai-nhan-vien')).data], nameOf = (i: number, x: number | null) => cat[i]?.find((c) => c.id === x)?.name ?? '';
  const [ask, setAsk] = useState<Ask | null>(null), [grant, setGrant] = useState<GrantItem | 'new' | null>(null), [drop, setDrop] = useState<GrantItem | null>(null), [account, setAccount] = useState(false), [face, setFace] = useState(false), [shoot, setShoot] = useState(false);
  const saved = (r: Saved, gone?: boolean) => { setAsk(null); setGrant(null); setDrop(null); setAccount(false); setFace(false); setShoot(false); onDone(r, gone); return refresh('people', 'roles', 'units', 'me'); };
  const act = useMutation({
    mutationFn: async (a: Ask): Promise<Saved> => a === 'delete' ? await api(PersonSaved, `/people/${id}`, undefined, 'DELETE') : a === 'restore' ? await api(PersonSaved, `/people/${id}/restore`, {}) : a === 'drop-face' ? await api(null, `/people/${id}/face`, undefined, 'DELETE') as Saved : await api(PersonSaved, `/people/${id}/account`, { action: a }),
    onSuccess: (r, a) => saved(r, a === 'delete' || a === 'restore'),
  });
  const revoke = useMutation({ mutationFn: (g: GrantItem) => api(null, `/people/${id}/grants/${g.id}`, undefined, 'DELETE') as Promise<Saved>, onSuccess: (r) => saved(r) });
  if (q.error) return <Failed error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading label="Đang tải hồ sơ" />;
  const p = q.data, a = p.account, self = id === me.id, open = (x: Ask) => { act.reset(); setAsk(x); };
  const real = Object.entries(PERMISSION_GROUPS).map(([group, items]) => [group, Object.keys(items).filter((c) => p.access[c] !== undefined)] as const).filter(([, l]) => l.length);
  if (p.deleted) return <div className="flex flex-col gap-3 p-4"><p>Hồ sơ này đã xoá. Lịch, chấm công và nhật ký cũ vẫn giữ.</p>{p.canEdit && <Button className="self-start" onClick={() => open('restore')}>Phục hồi hồ sơ</Button>}{ask && <Confirm open onOpenChange={() => setAsk(null)} title={ASK[ask].title(p.fullName)} text={<p>{ASK[ask].text}</p>} action={ASK[ask].label} busy={act.isPending} error={act.error?.message} onConfirm={() => act.mutate(ask)} />}</div>;
  return (
    <>
      <Part title="Hồ sơ" action={p.canEdit && <Button onClick={() => onEdit(p)}><Pencil size={15} aria-hidden />Sửa</Button>}>
        <Facts rows={[['Mã nhân viên', p.staffCode], ['Đơn vị', p.unitName || 'Chưa có'], ['Bắt đầu làm việc', p.startedOn && dmy(p.startedOn)], ['Chức danh', nameOf(0, p.professionId)], ['Chức vụ', p.positionIds.map((x) => nameOf(1, x)).filter(Boolean).join(', ')], ['Loại nhân viên', nameOf(2, p.employeeTypeId)], ['Điện thoại', p.phone && <a className="text-chinh-chu underline-offset-2 hover:underline" href={`tel:${p.phone}`}>{p.phone}</a>], ['Thư điện tử', p.email], ['Ghi chú', p.note], ['Tình trạng', !p.active && <Tag tone="gap">Đã nghỉ việc</Tag>],
          ['Từng ở', p.units.length > 1 && <ul>{p.units.map((u) => <li key={u.from}>{u.name} <span className="text-mo">{u.from === '1900-01-01' ? 'từ đầu' : `từ ${dmy(u.from)}`}</span></li>)}</ul>]]} />
      </Part>
      <Part title="Quyền" action={p.canGrant && <Button onClick={() => setGrant('new')}><Plus size={15} aria-hidden />Giao thêm</Button>}>
        {!p.grants.length && <p className="text-mo">{Object.keys(p.access).length ? 'Phần việc của nhân viên và bác sĩ, tự có theo chức danh.' : 'Phần việc của nhân viên: xem lịch, công của mình, phiếu của mình, việc được giao.'}</p>}
        <ul className="flex flex-col">{p.grants.map((g) => (
          <li key={g.id} className="flex items-start gap-3 border-b border-vien py-2 last:border-0">
            <div className="min-w-0 flex-1"><p className="font-medium">{g.name}{g.permission && <span className="ml-2 text-sm font-normal text-mo">quyền lẻ</span>}</p><p className="text-sm text-mo">{grantScope(g)}{g.reason && `. ${g.reason}`}</p>{g.expiresAt && <p className={`text-sm ${g.expired ? 'text-gap' : 'text-canh'}`}>{g.expired ? 'Đã hết hạn' : `Đến hết ${dmy(new Date(Date.parse(g.expiresAt) - 1).toLocaleDateString('sv-SE'))}`}</p>}</div>
            {p.canGrant && <div className="flex shrink-0 gap-1"><Button kind="quiet" className="px-2.5" aria-label={`Đổi ${g.name}`} onClick={() => setGrant(g)}>Đổi</Button><Button kind="quiet" className="px-2.5 text-gap" aria-label={`Gỡ ${g.name}`} onClick={() => { revoke.reset(); setDrop(g); }}>Gỡ</Button></div>}
          </li>))}</ul>
        {real.length > 0 && <details className="mt-1"><summary className="min-h-8 content-center text-chinh-chu">Người này thật sự làm được gì</summary><dl className="mt-1 flex flex-col gap-2 text-sm">{real.map(([group, l]) => <div key={group}><dt className="font-medium">{group}</dt>{l.map((c) => <dd key={c} className="flex justify-between gap-3 text-mo"><span>{PERMISSIONS[c as Permission].label}</span><span className="text-right">{reachText(p.access[c]!, names)}</span></dd>)}</div>)}</dl></details>}
      </Part>
      <Part title="Tài khoản" action={p.canAccount && !a && p.active && <Button onClick={() => setAccount(true)}>Mở tài khoản</Button>}>
        {!a ? <p className="text-mo">Chưa có tài khoản nên chưa đăng nhập được.</p> : (
          <>
            <Facts rows={[['Tên đăng nhập', <span key="u" className="flex items-center justify-between gap-2">{a.username}{p.canAccount && <button type="button" className="min-h-8 text-chinh-chu hover:underline" onClick={() => setAccount(true)}>Đổi</button>}</span>], ['Trạng thái', a.state === 'OPEN' ? <Tag key="t" tone="tot">Đang mở</Tag> : a.state === 'LOCKED' ? <Tag key="t" tone="gap">Đã khoá</Tag> : <Tag key="t" tone="canh">Tạm khoá đến {when(a.lockedUntil)}</Tag>], ['Đăng nhập gần nhất', when(a.lastSignInAt)], ['Đang mở ở', a.sessions ? `${a.sessions} thiết bị` : 'không thiết bị nào'], ['Mật khẩu', a.passwordChange === 'REQUIRED' ? 'Phải đổi ở lần đăng nhập tới' : a.passwordChange === 'ADVISED' ? 'Nên đổi, vẫn là mật khẩu được cấp' : '']]} />
            {p.canAccount && !self && <div className="mt-3 flex flex-wrap gap-2"><Button onClick={() => open('reset-password')}>Cấp mật khẩu tạm</Button>{a.state === 'PAUSED' && <Button onClick={() => open('unpause')}>Bỏ tạm khoá</Button>}{a.sessions > 0 && <Button onClick={() => open('sign-out')}>Đăng xuất hết</Button>}{a.state === 'LOCKED' ? <Button onClick={() => open('open')}>Mở lại</Button> : <Button kind="warn" onClick={() => open('lock')}>Khoá</Button>}</div>}
          </>)}
      </Part>
      <Part title="Khuôn mặt">
        {!p.face ? <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-mo">Chưa chụp. Chưa có khuôn mặt thì không nhận phòng khám bằng điện thoại được.</p>{p.canFace && <Button onClick={() => setShoot(true)}><Camera size={16} aria-hidden />Chụp khuôn mặt</Button>}</div> : (
          <div className="flex items-start gap-3.5">{face && <img src={`/api/people/${id}/face`} alt={`Khuôn mặt của ${p.fullName}`} className="h-32 w-24 rounded-md bg-chim object-cover" />}
            <div><p>Chụp ngày {dmy(p.face.enrolledAt)}</p>{(p.canFace || self) && <div className="mt-2 flex flex-wrap gap-2">{!face && <Button onClick={() => setFace(true)}><Eye size={15} aria-hidden />Xem ảnh</Button>}{p.canFace && <><Button onClick={() => setShoot(true)}><Camera size={15} aria-hidden />Chụp lại</Button><Button kind="warn" onClick={() => open('drop-face')}>Xoá</Button></>}</div>}{p.canFace && !self && !face && <p className="mt-1.5 text-sm text-mo">Mỗi lần xem ảnh đều ghi nhật ký.</p>}</div></div>)}
      </Part>
      {p.canEdit && !self && <div className="px-4 py-3"><button type="button" onClick={() => open('delete')} className="min-h-9 text-gap hover:underline">Xoá hồ sơ nhập nhầm</button></div>}

      {shoot && <FaceCapture id={id} name={p.fullName} again={!!p.face} onClose={() => setShoot(false)} onSaved={(r) => void saved(r)} />}
      {grant && <GrantForm p={p} g={grant === 'new' ? null : grant} onClose={() => setGrant(null)} onSaved={(r) => void saved(r)} />}
      {account && <FormSheet title={a ? 'Đổi tên đăng nhập' : 'Mở tài khoản'} note={p.fullName} initial={{ username: a?.username ?? p.staffCode }} schema={AccountInput} path={`/people/${id}/account`} method="PUT" save={a ? 'Lưu' : 'Mở tài khoản'} saveClean={!a} onClose={() => setAccount(false)} onSaved={(r) => saved(r)}>{({ v, set, err }) => <Field label="Tên đăng nhập" value={v.username} error={err.username} autoComplete="off" autoCapitalize="none" spellCheck={false} hint={a ? 'Mật khẩu giữ nguyên' : 'Phần mềm tự tạo mật khẩu tạm sau khi mở'} onChange={(e) => set({ username: e.target.value })} />}</FormSheet>}
      {drop && <Confirm open onOpenChange={() => setDrop(null)} title={`Gỡ ${drop.name}?`} text={<p>{p.fullName} mất ngay các việc của phần này, kể cả khi đang đăng nhập.</p>} action="Gỡ" danger busy={revoke.isPending} error={revoke.error?.message} onConfirm={() => revoke.mutate(drop)} />}
      {ask && <Confirm open onOpenChange={() => setAsk(null)} title={ASK[ask].title(p.fullName)} text={<p>{ASK[ask].text}</p>} action={ASK[ask].label} danger={ASK[ask].danger} busy={act.isPending} error={act.error?.message} onConfirm={() => act.mutate(ask)} />}
      {q.isError && <Alert>Chưa tải lại được hồ sơ.</Alert>}
    </>
  );
}
