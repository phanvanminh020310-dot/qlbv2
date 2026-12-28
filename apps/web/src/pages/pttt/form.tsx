import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useBlocker, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PtttInput, type PtttDetail, type PtttQuery, type PtttRuleItem } from '@qlbs/contracts';
import { PTTT_CLASSES, PTTT_METHODS, PTTT_MODES, PTTT_PAID, PTTT_ROLES, allowanceRates, calculate, positionCount, ptttWarnings, requestMoney, ruleOn, today, vnMinute, type PtttMethod, type PtttMode, type PtttPaid } from '@qlbs/rules';
import { HolderPick, NumField, UnitOptions } from '../../components/picks.tsx';
import { Area, Button, Confirm, Dock, Failed, Field, Loading, PageHeader, Pick, Segment } from '../../components/ui.tsx';
import { HttpError, api, meQuery, refresh, unitsQuery } from '../../lib/api.ts';
import { can } from '../../lib/nav.ts';
import { caseQuery, rulesQuery, said, serviceOnQuery } from '../../lib/pttt.ts';
import { Dong, RuleNote, ServicePick, dong } from './parts.tsx';
import { options } from './trial.tsx';

const two = 'grid grid-cols-1 gap-4 sm:grid-cols-2', three = 'grid grid-cols-1 gap-4 sm:grid-cols-3';
/** Không dùng lớp `khoi` vì lớp đó cắt mất danh sách gợi ý thả xuống dưới ô. */
const Card = ({ title, children }: { title: string; children: ReactNode }) => <section aria-label={title} className="flex flex-col gap-4 rounded-[0.625rem] border border-vien bg-mat p-4 lg:p-5"><h2 className="text-lg font-semibold">{title}</h2>{children}</section>;
interface Form { kcb: string; patient: string; birth: string; gender: '' | 'Nam' | 'Nữ'; ref: string; room: string; unitId: number | null; partnerUnitId: number | null; deptCount: 1 | 2; startAt: string; endAt: string | null; mode: PtttMode; method: PtttMethod; serviceId: number | null; klass: string; qty: number; cost: number | null; packagePrice: number; base: number; paid: PtttPaid; note: string; members: { position: number; personId: number | null; amount: number }[]; updatedAt?: string; /** Vị trí người dùng tự gõ tiền phụ cấp; máy không điền đè. */ typed: number[] }
const dayOf = (v: Pick<Form, 'startAt'>) => v.startAt.slice(0, 10) || today();
/** Phụ cấp điền sẵn theo loại PT/TT cho vị trí đã có người, trừ ô người dùng tự gõ. */
function fill(v: Form, rules: PtttRuleItem[]): Form['members'] {
  if (v.mode !== 'PHU_CAP') return v.members; const rule = ruleOn(rules, dayOf(v)), rate = rule && allowanceRates(rule.config, v.klass, v.deptCount);
  return v.members.map((m) => (v.typed.includes(m.position) ? m : { ...m, amount: m.personId ? rate?.[m.position] ?? 0 : 0 }));
}
function start(d: PtttDetail | undefined, unitId: number | null, rules: PtttRuleItem[]): Form {
  const members = PTTT_ROLES.map((_, position) => { const m = d?.members.find((x) => x.position === position); return { position, personId: m?.personId ?? null, amount: d?.mode === 'PHU_CAP' ? m?.amount ?? 0 : 0 }; });
  if (!d) return { kcb: '', patient: '', birth: '', gender: '', ref: '', room: '', unitId, partnerUnitId: null, deptCount: 1, startAt: '', endAt: null, mode: 'GOI', method: 'CHI_TIET', serviceId: null, klass: '', qty: 1, cost: null, packagePrice: 0, base: 0, paid: 'CHO', note: '', members, typed: [] };
  const v: Form = { kcb: d.kcb, patient: d.patient, birth: d.birth, gender: d.gender as Form['gender'], ref: d.ref, room: d.room, unitId: d.unitId, partnerUnitId: d.partnerUnitId, deptCount: d.deptCount === 2 ? 2 : 1, startAt: vnMinute(d.startAt), endAt: d.endAt && vnMinute(d.endAt), mode: d.mode, method: d.method, serviceId: d.serviceId, klass: d.klass, qty: d.qty, cost: d.cost, packagePrice: d.mode === 'GOI' ? d.price : 0, base: d.mode === 'GOI' ? d.base : 0, paid: d.paid, note: d.note, members, updatedAt: d.updatedAt, typed: [] }, auto = fill(v, rules);
  return { ...v, typed: v.mode === 'PHU_CAP' ? members.filter((m, i) => m.amount !== auto[i]!.amount).map((m) => m.position) : [] };
}
type Back = (r?: { message: string; id?: number }) => void;
/** Bộ lọc của danh sách đi theo địa chỉ, để đóng hay lưu xong thì về đúng chỗ đang xem. */
function useBack(search: PtttQuery & { mo?: number }, id?: number): Back {
  const go = useNavigate(); return (r) => { const mo = r?.id ?? id ?? search.mo; if (r) said.text = r.message; void go({ to: '/pttt', search: { ...search, mo }, replace: !!r }); };
}
export function NewCasePage() { const back = useBack(useSearch({ from: '/khung/pttt/lap-phieu' })); return <Gate back={back} />; }
export function EditCasePage() {
  const id = Number(useParams({ from: '/khung/pttt/$id/sua' }).id), back = useBack(useSearch({ from: '/khung/pttt/$id/sua' }), id), q = useQuery(caseQuery(id));
  // Đợi bản mới nhất rồi mới mở, vì ô nhập chỉ lấy số liệu lúc mở trang.
  if (!q.data || !q.isFetchedAfterMount) return q.error ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Loading label="Đang tải phiếu" />; return <Gate key={id} d={q.data} back={back} />;
}
function Gate({ d, back }: { d?: PtttDetail; back: Back }) {
  const me = useSuspenseQuery(meQuery).data!, rules = useQuery(rulesQuery), [first] = useState(d);
  if (first ? !first.can.edit : !can(me, 'pttt.entry')) return <><PageHeader title={first ? `Phiếu ${first.kcb}` : 'Lập phiếu PT/TT'} /><div className="khoi flex flex-col items-start gap-3 p-5"><p>{first ? 'Phiếu này không sửa được. Phiếu đã hoàn tất thì phải mở lại trước.' : 'Bạn chưa có quyền lập phiếu PT/TT.'}</p><Button onClick={() => back()}>Về danh sách phiếu</Button></div></>;
  return rules.data ? <Inner d={first} rules={rules.data} back={back} /> : rules.error ? <Failed error={rules.error} retry={() => void rules.refetch()} /> : <Loading label="Đang tải bộ tỷ lệ" />;
}
function Inner({ d, rules, back }: { d?: PtttDetail; rules: PtttRuleItem[]; back: Back }) {
  const me = useSuspenseQuery(meQuery).data!, units = useQuery(unitsQuery), reach = me.access['pttt.entry'], mine = units.data?.filter((u) => reach === 'ALL' || reach?.includes(u.id)), home = me.unitId && (reach === 'ALL' || reach?.includes(me.unitId)) ? me.unitId : null;
  const [base] = useState(() => start(d, home, rules)), [v, setV] = useState(base), [err, setErr] = useState<Record<string, string>>({}), form = useRef<HTMLFormElement>(null), gone = useRef(false), [miss, setMiss] = useState(0), dirty = JSON.stringify(v) !== JSON.stringify(base);
  const send = useMutation({ mutationFn: (body: unknown) => api(null, d ? `/pttt/cases/${d.id}` : '/pttt/cases', body, d ? 'PUT' : 'POST') as Promise<{ message: string; id?: number }>, onSuccess: async (r) => { gone.current = true; await refresh('pttt', 'talk', 'notices'); back(r); }, onError: (e) => { if (e instanceof HttpError) { setErr(e.fields); setMiss((n) => n + 1); } } });
  const leave = useBlocker({ shouldBlockFn: () => dirty && !gone.current, enableBeforeUnload: () => dirty && !gone.current, withResolver: true });
  const save = () => { if (send.isPending || gone.current) return; const r = PtttInput.safeParse(v); if (!r.success) { send.reset(); setErr(Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message]).reverse())); setMiss((n) => n + 1); return; } setErr({}); send.mutate(r.data); };
  const put = (x: Partial<Form>) => { setV((o) => { const next = { ...o, ...x }; return { ...next, members: fill(next, rules) }; }); setErr((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !(k in x)))); };
  // Chỉ nhảy tới ô sai lúc bấm lưu, không giật con trỏ khi đang gõ sửa từng ô.
  useEffect(() => { if (miss) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [miss]);
  // Khung trang chuyển con trỏ về đầu nội dung khi đổi trang, nên chờ xong mới đặt vào ô đầu tiên.
  useEffect(() => { if (d) return; const t = setTimeout(() => form.current?.querySelector('input')?.focus()); return () => clearTimeout(t); }, [d]);
  useEffect(() => { const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } }; addEventListener('keydown', h); return () => removeEventListener('keydown', h); });
  return <>
    <PageHeader title={d ? `Sửa phiếu ${d.kcb}` : 'Lập phiếu PT/TT'} note="Lưu nháp trước, xem lại số tiền rồi hoàn tất" />
    <form ref={form} noValidate className="flex flex-1 flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Body v={v} err={err} put={put} rules={rules} mine={mine} all={units.data} busy={send.isPending} fail={send.error?.message ?? (Object.keys(err).length ? 'Còn ô chưa đúng, xem phần chữ đỏ.' : '')} dirty={dirty} onClose={() => back()} />
    </form>
    <Confirm open={leave.status === 'blocked'} onOpenChange={(x) => { if (!x) leave.reset?.(); }} title="Rời trang mà không lưu?" text={<p>Những gì vừa nhập trong phiếu này sẽ mất.</p>} action="Bỏ phần vừa nhập" danger onConfirm={() => leave.proceed?.()} />
  </>;
}
type Units = Parameters<typeof UnitOptions>[0]['units'];
function Body({ v, err, put, rules, mine, all, busy, fail, dirty, onClose }: { busy: boolean; fail: string; dirty: boolean; onClose: () => void; v: Form; err: Record<string, string>; put: (p: Partial<Form>) => void; rules: PtttRuleItem[]; mine: Units; all: Units }) {
  const day = dayOf(v), rule = ruleOn(rules, day), s = useQuery(serviceOnQuery(v.serviceId, day)).data, asked = v.mode === 'YEU_CAU', pay = v.mode === 'PHU_CAP', shape = { mode: v.mode, method: asked ? v.method : 'CHI_TIET' as const, deptCount: v.deptCount };
  const money = asked ? requestMoney(v.qty > 0 ? v.qty : 0, s?.request ?? 0, v.cost, v.paid === 'TU_TRA') : { price: v.packagePrice, base: v.mode === 'GOI' ? v.base : 0 }, r = rule && calculate(rule.config, { ...shape, base: money.base, allowances: v.members.map((m) => m.amount) });
  const warn = s ? ptttWarnings({ mode: v.mode, serviceGroup: s.groupName, deptCount: v.deptCount, catalogPrice: s.request, paid: v.paid, cost: v.cost }) : [], person = (i: number, p: Partial<Form['members'][number]>) => v.members.map((m) => (m.position === i ? { ...m, ...p } : m)), unitName = (id: number | null) => all?.find((u) => u.id === id)?.name;
  const sum = (l?: { amount: number }[]) => dong(l?.reduce((n, x) => n + x.amount, 0) ?? 0);
  return <><fieldset disabled={busy} className="grid min-w-0 grid-cols-1 items-start gap-3.5 xl:grid-cols-2 [&_:is(.border-vien-o,.border-gap)]:min-h-11 [&_:is(input,button,textarea)]:scroll-mb-32 [&_:is(input,button,textarea)]:scroll-mt-32"><div className="flex min-w-0 flex-col gap-3.5">
    <Card title="Người bệnh"><div className={two}><Field label="Mã KCB" value={v.kcb} error={err.kcb} onChange={(e) => put({ kcb: e.target.value })} /><Field label="Số phiếu" value={v.ref} error={err.ref} hint="Để trống nếu không có" onChange={(e) => put({ ref: e.target.value })} /></div>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_8rem_auto]"><Field label="Tên người bệnh" value={v.patient} error={err.patient} onChange={(e) => put({ patient: e.target.value })} /><Field label="Năm sinh" value={v.birth} error={err.birth} onChange={(e) => put({ birth: e.target.value })} /><div><p className="mb-1.5 font-medium">Giới tính</p><Segment className="max-w-full" label="Giới tính" value={v.gender} options={[{ id: 'Nam', label: 'Nam' }, { id: 'Nữ', label: 'Nữ' }]} onChange={(gender) => put({ gender })} />{err.gender && <p className="mt-1.5 text-sm text-gap">{err.gender}</p>}</div></div></Card>
    <Card title="Kỹ thuật"><div className={two}><Field type="datetime-local" label="Bắt đầu" value={v.startAt} error={err.startAt} onChange={(e) => put({ startAt: e.target.value })} /><Field type="datetime-local" label="Kết thúc" value={v.endAt ?? ''} error={err.endAt} onChange={(e) => put({ endAt: e.target.value || null })} /></div>
    <ServicePick value={v.serviceId} day={day} error={err.serviceId} onPick={(x) => put({ serviceId: x?.id ?? null, ...(x ? { klass: x.pending ? '' : x.klass } : {}) })} />
    <div className={two}><Pick label="Loại PT/TT" value={v.klass} error={err.klass} hint={s?.pending ? `Danh mục đang chờ xác nhận: ${s.pending}` : undefined} onChange={(e) => put({ klass: e.target.value })}><option value="">Chưa rõ loại</option>{options(PTTT_CLASSES).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Pick><Field label="Phòng" value={v.room} error={err.room} onChange={(e) => put({ room: e.target.value })} /></div></Card>
    <Card title="Số tiền"><div><p className="mb-1.5 font-medium">Hình thức</p><Segment className="max-w-full" label="Hình thức" value={v.mode} options={options(PTTT_MODES)} onChange={(mode) => put({ mode })} /></div>
    {v.mode === 'GOI' && <><div className={three}><Dong label="Tiền chênh lệch đem chia" value={v.base || null} error={err.base} onChange={(n) => put({ base: n ?? 0 })} /><Dong label="Giá thu của gói" value={v.packagePrice || null} error={err.packagePrice} hint="Để đối chiếu, có thể bỏ trống" onChange={(n) => put({ packagePrice: n ?? 0 })} /><Dong label="Chi phí" value={v.cost} error={err.cost} hint="Để đối chiếu, có thể bỏ trống" onChange={(cost) => put({ cost })} /></div><p className="text-mo">Lưu nháp xong thì gắn ảnh minh chứng số tiền chênh lệch ở phiếu.</p></>}
    {asked && <><div className={three}><NumField label="Số lượng" value={v.qty} error={err.qty} min={0} step="any" onChange={(qty) => put({ qty })} /><Dong label="Chi phí" value={v.cost} error={err.cost} hint="Không phát sinh thì nhập 0" onChange={(cost) => put({ cost })} /><Pick label="Người bệnh trả" value={v.paid} error={err.paid} onChange={(e) => put({ paid: e.target.value as PtttPaid })}>{options(PTTT_PAID).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Pick></div>
      <div><p className="mb-1.5 font-medium">Cách chia</p><Segment className="max-w-full" label="Cách chia" value={v.method} options={options(PTTT_METHODS)} onChange={(method) => put({ method })} /></div>
      <p>{s ? <>Giá theo yêu cầu {dong(s.request)}, tiền thu {dong(money.price)}, đem chia <span className="font-semibold">{dong(money.base)}</span></> : <span className="text-mo">Chọn kỹ thuật để lấy giá theo yêu cầu.</span>}</p></>}
    {warn.length > 0 && <ul className="flex flex-col gap-1 rounded-md bg-canh-nhat px-3.5 py-2.5 text-canh">{warn.map((w) => <li key={w}>{w}</li>)}</ul>}</Card>
    <Card title="Ghi chú"><Area label="Nội dung" rows={3} value={v.note} error={err.note} hint="Căn cứ áp dụng, hoặc lý do khi phiếu có điều cần lưu ý" onChange={(e) => put({ note: e.target.value })} /></Card>
    </div><div className="flex min-w-0 flex-col gap-3.5">
    <Card title="Khoa thực hiện"><div><p className="mb-1.5 font-medium">Số khoa</p><Segment className="max-w-full" label="Số khoa" value={String(v.deptCount)} options={[{ id: '1', label: 'Một khoa' }, { id: '2', label: 'Hai khoa phối hợp' }]} onChange={(n) => put({ deptCount: n === '2' ? 2 : 1 })} /></div>
    <div className={two}><Pick label="Khoa chính" value={v.unitId ?? ''} error={err.unitId} onChange={(e) => put({ unitId: Number(e.target.value) || null })}><option value="">Chọn khoa</option><UnitOptions units={mine} keep={v.unitId} /></Pick>{v.deptCount === 2 && <Pick label="Khoa phối hợp" value={v.partnerUnitId ?? ''} error={err.partnerUnitId} onChange={(e) => put({ partnerUnitId: Number(e.target.value) || null })}><option value="">Chọn khoa</option><UnitOptions units={all?.filter((u) => u.id !== v.unitId)} keep={v.partnerUnitId} /></Pick>}</div></Card>
    <Card title={positionCount(shape) ? 'Ê-kíp' : 'Quỹ khoa'}>{err.members && <p role="alert" className="text-gap">{err.members}</p>}
    {r?.people.map((x) => { const m = v.members[x.position]!, side = v.deptCount === 2 && x.position % 3 === 0; return <div key={x.position} className="flex flex-col gap-3">{side && <p className="text-mo">{(x.side ? unitName(v.partnerUnitId) : unitName(v.unitId)) ?? (x.side ? 'Khoa phối hợp' : 'Khoa chính')}</p>}<div className="grid grid-cols-1 items-end gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_12rem]"><HolderPick label={x.role} value={m.personId} name="Người đã chọn" unitId={x.side ? v.partnerUnitId : v.unitId} placeholder="Gõ tên" onChange={(personId) => put({ members: person(x.position, { personId }) })} />
      {pay ? x.position > 0 && <Dong label={`Phụ cấp${v.typed.includes(x.position) ? ', tự nhập' : ''}`} value={m.amount || null} onChange={(n) => put({ typed: [...new Set([...v.typed, x.position])], members: person(x.position, { amount: n ?? 0 }) })} /> : <p className="flex min-h-9 items-center gap-3 tabular-nums sm:justify-end"><span className="text-mo">{x.percent?.toLocaleString('vi-VN')}%</span><span className="font-medium">{dong(x.amount)}</span></p>}</div></div>; })}
    {!!r?.funds.length && <ul className="rounded-md bg-chim px-3.5 py-2">{r.funds.map((x) => <li key={x.side} className="flex justify-between gap-3 py-0.5"><span>Quỹ {(x.side ? unitName(v.partnerUnitId) : unitName(v.unitId)) ?? (x.side ? 'khoa phối hợp' : 'khoa chính')}</span><span className="tabular-nums"><span className="mr-3 text-mo">{x.percent.toLocaleString('vi-VN')}%</span>{dong(x.amount)}</span></li>)}</ul>}
    {rule ? <RuleNote r={rule} /> : <p className="text-canh">Chưa có bộ tỷ lệ áp dụng cho ngày này.</p>}</Card>
    </div></fieldset>
    <Dock title={pay ? `Phụ cấp ${sum(r?.people)}` : `Đem chia ${dong(money.base)}`} note={fail || (pay ? (dirty ? 'Chưa lưu' : 'Chưa sửa gì') : `Cho người ${sum(r?.people)}, vào quỹ khoa ${sum(r?.funds)}${dirty ? '. Chưa lưu' : ''}`)}><Button kind="dock" disabled={busy} onClick={onClose}>Đóng</Button><Button type="submit" kind="primary" busy={busy}>Lưu nháp</Button></Dock>
  </>;
}
