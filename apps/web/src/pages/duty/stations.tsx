import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Download, KeyRound, LockOpen, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { KioskBoard, KioskPinInput, KioskReleaseInput, KioskTerminalInput, VisitPage, type KioskRoom, type KioskTerminal } from '@qlbs/contracts';
import { VISIT_COLUMNS, type ColumnDef } from '@qlbs/rules';
import type { GridState } from '../../components/grid/grid.tsx';
import { LocalGrid } from '../../components/grid/local.tsx';
import { ServerGrid } from '../../components/grid/server.tsx';
import { FormSheet } from '../../components/sheet.tsx';
import { Facts } from '../../components/side.tsx';
import { Select } from '../../components/select.tsx';
import { Alert, Button, Check, Confirm, Failed, Field, Loading, PageHeader, SearchBox, Segment, Tag, Toast, box, buttonClass, cx, when } from '../../components/ui.tsx';
import { api, refresh } from '../../lib/api.ts';
import { params } from '../../lib/asset.ts';

const clock = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const nameOf = (t: KioskTerminal) => t.label || `Máy ${t.code.replace(/^term[-_:]?/i, '').slice(0, 6)}`;
const stateOf = (t: KioskTerminal, r: KioskRoom): [string, 'tot' | 'gap' | 'canh' | 'mo'] => !t.online ? ['Mất liên lạc', r.shift && !r.exempt ? 'canh' : 'mo'] : t.free ? ['Miễn quét', 'mo'] : !r.shift ? ['Để mở, không có ca', 'mo'] : r.exempt ? ['Để mở, được miễn quét', 'mo'] : t.open ? [`Mở tới ${clock(t.open.until)}`, 'tot'] : ['Đang khoá', 'canh'];
const ROOM_STATES = { IN: 'Đã có bác sĩ', WAIT: 'Chưa có ai nhận', FREE: 'Không phải quét', NONE: 'Không có ca' };
const roomState = (r: KioskRoom): keyof typeof ROOM_STATES => !r.shift ? 'NONE' : r.exempt ? 'FREE' : r.people.some((p) => p.arrivedAt) ? 'IN' : 'WAIT';
const ROOM_COLUMNS: ColumnDef[] = [{ key: 'code', label: 'Phòng', type: 'text', width: 92 }, { key: 'name', label: 'Tên phòng', type: 'text', width: 190 }, { key: 'shift', label: 'Ca', type: 'text', width: 132 }, { key: 'people', label: 'Bác sĩ', type: 'list', width: 300 }, { key: 'state', label: 'Nhận phòng', type: 'text', labels: ROOM_STATES, width: 150 }, { key: 'machines', label: 'Máy', type: 'list', width: 290 }, { key: 'count', label: 'Số máy', type: 'number', width: 96, off: true }];
export function StationsPage() {
  const q = useSearch({ from: '/khung/lich-kham/may-phong' }), go = useNavigate({ from: '/lich-kham/may-phong' }), past = q.xem === 'LUOT';
  const tabs = <Segment label="Cách xem" value={past ? 'LUOT' : 'MAY'} onChange={(x) => void go({ search: x === 'LUOT' ? { xem: 'LUOT' } : {}, replace: true })} options={[{ id: 'MAY', label: 'Lúc này' }, { id: 'LUOT', label: 'Lượt nhận phòng' }]} />;
  return past ? <Visits tabs={tabs} q={q} set={(v) => void go({ search: { ...q, page: undefined, ...v }, replace: true })} /> : <Now tabs={tabs} />;
}
function Now({ tabs }: { tabs: React.ReactNode }) {
  const { data: d, error, refetch } = useQuery({ queryKey: ['kiosk', 'board'], queryFn: () => api(KioskBoard, '/kiosk/board'), refetchInterval: 10_000, staleTime: 5_000 }), [open, setOpen] = useState<number[] | null>(null), [pin, setPin] = useState(false), [edit, setEdit] = useState<{ t: KioskTerminal; r: KioskRoom } | null>(null), [ask, setAsk] = useState(false), [toast, setToast] = useState('');
  const done = async (r: { message: string }) => { setOpen(null); setPin(false); setEdit(null); setAsk(false); setToast(r.message); await refresh('kiosk', 'duty'); }, stop = useMutation({ mutationFn: () => api(null, '/kiosk/release/stop', {}) as Promise<{ message: string }>, onSuccess: done });
  if (error && !d) return <><PageHeader title="Máy phòng khám">{tabs}</PageHeader><Failed error={error} retry={() => void refetch()} /></>;
  if (!d) return <Loading label="Đang tải máy phòng khám" />;
  const need = d.rooms.filter((r) => r.shift && !r.exempt), released = d.rooms.filter((r) => r.release), rest = d.rooms.filter((r) => !need.includes(r)), here = need.filter((r) => r.people.some((p) => p.arrivedAt && !p.byPin)).length, none = need.flatMap((r) => r.people).filter((p) => !p.hasFace);
  const machines = (r: KioskRoom) => r.terminals.length ? <ul className="-my-1.5 flex flex-col">{r.terminals.map((t) => { const [text, tone] = stateOf(t, r); return <li key={t.id}><button type="button" onClick={() => setEdit({ t, r })} className="flex min-h-9 flex-wrap items-center gap-x-2 text-left hover:underline"><span>{nameOf(t)}</span><Tag tone={tone}>{text}</Tag></button></li>; })}</ul> : null;
  const people = (r: KioskRoom) => <ul>{r.people.map((p) => <li key={p.id} className="flex flex-wrap items-baseline gap-x-2 py-0.5"><span className="font-medium">{p.name}</span><span className={cx('text-sm', p.arrivedAt && !p.byPin ? 'text-tot' : 'text-mo')}>{p.arrivedAt ? `${p.byPin ? 'mở bằng mã' : 'nhận phòng'} ${clock(p.arrivedAt)}` : r.exempt ? 'không phải quét' : 'chưa nhận phòng'}</span>{!p.hasFace && !r.exempt && <Tag tone="canh">Chưa có khuôn mặt</Tag>}</li>)}</ul>;
  const unlock = (r: KioskRoom) => r.shift && !r.exempt && !r.release ? <Button kind="quiet" onClick={() => setOpen([r.id])}>Mở phòng này</Button> : null;
  // Phòng phải quét đứng đầu, rồi tới phòng có máy, cuối cùng là phòng chưa lắp máy.
  const rows = [...need, ...rest.filter((r) => r.terminals.length), ...rest.filter((r) => !r.terminals.length)];
  return <>
    <PageHeader title="Máy phòng khám" note={need.length ? `${here} trên ${need.length} phòng đã có bác sĩ nhận` : 'Lúc này không có phòng nào phải quét mặt'}>{tabs}{d.canPin && <Button onClick={() => setPin(true)}><KeyRound size={16} aria-hidden />{d.pinSet ? 'Đổi mã mở máy' : 'Đặt mã mở máy'}</Button>}{need.length > released.length && <Button kind="warn" onClick={() => setOpen([])}><LockOpen size={16} aria-hidden />Mở khẩn cấp</Button>}</PageHeader>
    {!d.engine && <Alert>Dịch vụ nhận diện khuôn mặt chưa chạy nên bác sĩ chưa quét mặt được. Trong lúc chờ, dùng mã mở máy hoặc Mở khẩn cấp.</Alert>}
    {!d.pinSet && <p className="rounded-md bg-canh-nhat px-3.5 py-2.5 text-canh">Chưa đặt mã mở máy. Mã này để phòng Công nghệ thông tin mở máy ngay tại phòng khám khi có sự cố.</p>}
    {released.length > 0 && <div className="flex flex-wrap items-center gap-3 rounded-md bg-canh-nhat px-3.5 py-2 text-canh"><p className="min-w-0 flex-1 basis-64"><strong>Đang mở khẩn cấp {released.length} phòng</strong>: {released.map((r) => r.code).join(', ')}. {released[0]!.release!.name} mở lúc {clock(released[0]!.release!.at)}, lý do: {released[0]!.release!.reason}</p><Button onClick={() => { stop.reset(); setAsk(true); }}>Dừng mở khẩn cấp</Button></div>}
    {none.length > 0 && <p className="text-mo">{new Set(none.map((p) => p.id)).size} bác sĩ đang có ca mà chưa có khuôn mặt nên chưa quét được. Mở hồ sơ ở <Link to="/quan-tri/nhan-su" className="font-medium text-chinh-chu underline">Nhân sự</Link> để chụp.</p>}
    <LocalGrid name="may-phong" label="Máy phòng khám" rows={rows} size={100} id={(r) => r.id} empty="Chưa có phòng khám nào." defs={ROOM_COLUMNS} value={(r, k) => k === 'code' || k === 'name' ? r[k] : k === 'shift' ? r.shift?.name ?? '' : k === 'people' ? r.people.map((p) => p.name) : k === 'state' ? roomState(r) : k === 'count' ? r.terminals.length : r.terminals.map(nameOf)}
      section={(r) => need.includes(r) ? 'Đang phải quét mặt' : r.terminals.length ? 'Có máy, lúc này không phải quét' : 'Chưa lắp máy'}
      draw={{ code: (r) => <span className="font-semibold">{r.code}</span>, shift: (r) => r.shift ? <>{r.shift.name}<span className="block text-sm text-mo">{r.shift.start} đến {r.shift.end}</span></> : <span className="text-mo">Không có ca</span>, people, machines, state: (r) => { const x = roomState(r); return x === 'NONE' ? null : <Tag tone={{ IN: 'tot', WAIT: 'canh', FREE: 'mo' }[x] as 'tot'}>{ROOM_STATES[x]}</Tag>; } }}
      actions={unlock} actionsWidth={132}
      card={(r) => <span className="flex flex-col gap-1"><span className="flex items-baseline justify-between gap-3"><span><span className="font-semibold">{r.code}</span> <span className="text-sm text-mo">{r.name}</span></span><span className="text-sm text-mo">{r.shift ? `${r.shift.name}, ${r.shift.start} đến ${r.shift.end}` : 'Không có ca'}</span></span>{r.people.length > 0 && people(r)}{r.terminals.length > 0 && machines(r)}</span>} />

    {open && <FormSheet title={open.length ? `Mở máy phòng ${d.rooms.find((r) => r.id === open[0])?.code}` : `Mở khẩn cấp ${need.length} phòng`} schema={KioskReleaseInput} path="/kiosk/release" method="POST" save="Mở máy" initial={{ roomIds: open, reason: '' }} onClose={() => setOpen(null)} onSaved={done}>{({ v, set, err }) => <>
      <p>Mọi máy {open.length ? 'của phòng này' : `của ${need.map((r) => r.code).join(', ')}`} mở ngay và để mở tới hết ca. Máy bật lên sau đó cũng mở. Hết ca hoặc đổi người trực thì máy trở lại quét mặt.</p>
      <Field label="Lý do" value={v.reason} onChange={(e) => set({ reason: e.target.value })} error={err.reason} placeholder="Ví dụ: Mất mạng Wi-Fi khu khám bệnh" hint="Ghi vào nhật ký cùng tên bạn" /></>}</FormSheet>}
    {pin && <FormSheet title={d.pinSet ? 'Đổi mã mở máy' : 'Đặt mã mở máy'} schema={KioskPinInput} path="/kiosk/pin" method="PUT" initial={{ pin: '' }} onClose={() => setPin(false)} onSaved={done}>{({ v, set, err }) => <>
      <Field label="Mã mới" value={v.pin} onChange={(e) => set({ pin: e.target.value.replace(/\D/g, '').slice(0, 12) })} error={err.pin} inputMode="numeric" autoComplete="off" hint="6 đến 12 chữ số" />
      <p className="text-mo">Dùng chung cho mọi phòng, chỉ phòng Công nghệ thông tin nên biết. Lưu xong không xem lại được, chỉ đổi được. Nhập sai 5 lần thì phải chờ 10 phút.</p></>}</FormSheet>}
    {edit && <TerminalForm {...edit} onClose={() => setEdit(null)} onSaved={done} />}
    <Confirm open={ask} onOpenChange={setAsk} title="Dừng mở khẩn cấp?" text="Máy của các phòng chưa có bác sĩ nhận sẽ khoá lại và hiện mã QR. Bác sĩ đã nhận phòng không phải quét lại." action="Dừng mở khẩn cấp" busy={stop.isPending} error={stop.error?.message} onConfirm={() => stop.mutate()} />
    {toast && <Toast onClose={() => setToast('')}>{toast}</Toast>}
  </>;
}
function TerminalForm({ t, r, onClose, onSaved }: { t: KioskTerminal; r: KioskRoom; onClose: () => void; onSaved: (r: { message: string }) => Promise<void> }) {
  const [gone, setGone] = useState(false), del = useMutation({ mutationFn: () => api(null, `/kiosk/terminals/${t.id}`, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: onSaved });
  return <FormSheet title={nameOf(t)} note={`Phòng ${r.code}`} schema={KioskTerminalInput} path={`/kiosk/terminals/${t.id}`} method="PUT" initial={{ label: t.label, free: t.free, updatedAt: t.updatedAt }} onClose={onClose} onSaved={onSaved as never}>{({ v, set, err }) => <>
    <Field label="Tên máy" value={v.label} onChange={(e) => set({ label: e.target.value })} error={err.label} placeholder="Ví dụ: Bàn khám 1" />
    <Check label="Không khoá máy này" note="Máy luôn để mở, không hiện mã QR. Dùng cho máy hỏng hoặc đổi sang việc khác." checked={v.free} onChange={(e) => set({ free: e.target.checked })} className="-mx-2" />
    <Facts rows={[['Đang mở bởi', t.open && `${t.open.name}, từ ${clock(t.open.at)} tới ${clock(t.open.until)}`], ['Liên lạc gần nhất', when(t.lastSeenAt)], ['Dùng từ', when(t.firstSeenAt)], ['Địa chỉ mạng', t.ip], ['Chương trình', t.agent], ['Mã máy', <span key="c" className="font-hep break-all">{t.code}</span>]]} />
    <Button kind="warn" className="self-start" onClick={() => setGone(true)}><Trash2 size={16} aria-hidden />Xoá khỏi danh sách</Button>
    <Confirm open={gone} onOpenChange={setGone} title={`Xoá ${nameOf(t)}?`} text="Dùng khi đã bỏ hoặc thay máy. Nếu máy vẫn đang chạy, nó sẽ tự hiện lại sau vài giây." action="Xoá" danger busy={del.isPending} error={del.error?.message} onConfirm={() => del.mutate()} /></>}</FormSheet>;
}
type Q = { xem?: 'LUOT'; from?: string; to?: string; q?: string; roomId?: number; page?: number; pageSize?: number } & GridState;
function Visits({ tabs, q, set }: { tabs: React.ReactNode; q: Q; set: (v: Q) => void }) {
  const { xem: _, ...f } = q, { data: d, error, refetch, isPlaceholderData } = useQuery({ queryKey: ['kiosk', 'visits', f], queryFn: () => api(VisitPage, `/kiosk/visits?${params(f)}`), placeholderData: keepPreviousData }), [text, setText] = useState(q.q ?? '');
  const day = (iso: string) => new Date(iso).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit' });
  return <>
    <PageHeader title="Máy phòng khám" note={d && `${d.total.toLocaleString('vi-VN')} lượt của ${d.people} bác sĩ, ${d.byFace.toLocaleString('vi-VN')} lượt bằng khuôn mặt`}>{tabs}<a className={buttonClass()} href={`/api/kiosk/visits?${params({ ...f, page: undefined, as: 'xlsx' })}`}><Download size={17} aria-hidden />Tải Excel</a></PageHeader>
    <div className="flex flex-wrap items-end gap-2">
      <form className="w-full sm:w-64" onSubmit={(e) => { e.preventDefault(); set({ q: text.trim() || undefined }); }}><SearchBox aria-label="Tìm bác sĩ" placeholder="Tìm bác sĩ" value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value) set({ q: undefined }); }} /></form>
      <Select aria-label="Phòng" className={cx(box, !q.roomId && 'max-lg:hidden', 'max-sm:w-full')} value={q.roomId ?? ''} onChange={(e) => set({ roomId: Number(e.target.value) || undefined })}><option value="">Mọi phòng</option>{d?.rooms.map((r) => <option key={r.id} value={r.id}>{r.code}, {r.name}</option>)}</Select>
      <div className="flex items-center gap-2 max-sm:w-full"><input type="date" aria-label="Từ ngày" className={cx(box, "min-w-0 max-sm:flex-1 max-sm:px-2")} value={q.from ?? d?.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} /><span className="text-mo">đến</span><input type="date" aria-label="Đến ngày" className={cx(box, "min-w-0 max-sm:flex-1 max-sm:px-2")} value={q.to ?? d?.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} /></div>
    </div>
    <ServerGrid name="nhan-phong" label="Lượt nhận phòng" list={{ data: d && { items: d.rows, page: d.page, pageSize: d.pageSize, total: d.total }, error, refetch, isPlaceholderData }} loading="Đang tải lượt nhận phòng" path="/kiosk/visits" query={f} set={set} defs={VISIT_COLUMNS} id={(v) => v.id} empty={<p>Không có lượt nhận phòng nào trong khoảng ngày này.</p>} narrowed={!!(q.q || q.roomId)} onWiden={() => { setText(''); set({ q: undefined, roomId: undefined, filter: undefined }); }}
      draw={{ at: (v) => <span className="tabular-nums"><strong className="font-semibold">{clock(v.at)}</strong> <span className="text-mo">{day(v.at)}</span></span>, name: (v) => <span className="font-medium">{v.name}</span>, room: (v) => <span className="font-hep font-semibold" title={v.roomName}>{v.room}</span>, method: (v) => v.method === 'FACE' ? 'Khuôn mặt' : <Tag tone="canh">Mã mở máy</Tag> }}
      card={(v) => <span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block font-semibold">{v.name}</span><span className="block truncate text-mo">{[v.unit, v.shift].filter(Boolean).join(', ')}</span>{v.method === 'PIN' && <Tag tone="canh">Mã mở máy</Tag>}</span><span className="shrink-0 text-right"><span className="block font-hep font-semibold">{v.room}</span><span className="block text-sm text-mo">{clock(v.at)}, {day(v.at)}</span></span></span>} />
  </>;
}
