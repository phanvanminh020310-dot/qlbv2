import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ClosedDayInput, RoomInput, ShiftInput, type RoomItem, type ShiftItem } from '@qlbs/contracts';
import { FormSheet } from '../../components/sheet.tsx';
import { Alert, Button, Check, Confirm, Failed, Field, Loading, PageHeader, Pick, Segment, Tag, table } from '../../components/ui.tsx';
import { api, refresh, unitsQuery } from '../../lib/api.ts';
import { closedQuery, dayName, roomsQuery, shiftsQuery, today } from '../../lib/duty.ts';

const SPAN = { HALF: 'Một buổi', WHOLE: 'Cả ngày', FREE: 'Riêng, ví dụ ca đêm' };
type Tab = 'phong' | 'ca' | 'dong';
export function DutySetupPage() {
  const [tab, setTab] = useState<Tab>('phong'), [form, setForm] = useState<{ room?: RoomItem; shift?: ShiftItem } | null>(null), [gone, setGone] = useState<{ path: string; name: string } | null>(null);
  const rooms = useQuery(roomsQuery), shifts = useQuery(shiftsQuery), closed = useQuery(closedQuery), q = { phong: rooms, ca: shifts, dong: closed }[tab];
  const del = useMutation({ mutationFn: (p: string) => api(null, p, undefined, 'DELETE') as Promise<{ message: string }>, onSuccess: async () => { setGone(null); setForm(null); await refresh('duty'); } });
  const done = async () => { await refresh('duty'); setForm(null); }, row = (go: () => void) => ({ onClick: go, className: 'cursor-pointer hover:bg-mat2' }), sort = (n: number) => (n + 1) * 10;
  return (
    <>
      <PageHeader title="Phòng và ca"><Segment label="Mục thiết lập" value={tab} onChange={setTab} options={[{ id: 'phong', label: 'Phòng khám' }, { id: 'ca', label: 'Ca khám' }, { id: 'dong', label: 'Ngày đóng cửa' }]} /><Button kind="primary" onClick={() => setForm({})}><Plus size={17} aria-hidden />{{ phong: 'Thêm phòng', ca: 'Thêm ca', dong: 'Thêm ngày' }[tab]}</Button></PageHeader>
      {q.error ? <Failed error={q.error} retry={() => void q.refetch()} /> : q.isPending ? <Loading label="Đang tải" /> : (
        <div className="khoi overflow-x-auto">
          {tab === 'phong' && <table className={table}><thead><tr><th>Mã</th><th>Tên phòng</th><th className="max-sm:hidden">Vị trí</th><th className="max-sm:hidden">Khoa</th><th /></tr></thead><tbody>{rooms.data!.map((r) => <tr key={r.id} {...row(() => setForm({ room: r }))}><td className="font-hep font-semibold"><button type="button" className="text-left max-md:min-h-11 max-md:min-w-11">{r.code}</button></td><td>{r.name}</td><td className="max-sm:hidden">{r.location}</td><td className="max-sm:hidden">{r.unitName}</td><td className="text-right">{!r.active && <Tag>Ngừng dùng</Tag>}</td></tr>)}</tbody></table>}
          {tab === 'ca' && <table className={table}><thead><tr><th>Mã</th><th>Tên ca</th><th>Giờ</th><th className="max-sm:hidden">Loại</th><th /></tr></thead><tbody>{shifts.data!.map((s) => <tr key={s.id} {...row(() => setForm({ shift: s }))}><td className="font-hep font-semibold"><button type="button" className="text-left max-md:min-h-11 max-md:min-w-11">{s.code}</button></td><td>{s.name}</td><td>{s.startTime} đến {s.endTime}{s.night && ', ca đêm'}</td><td className="max-sm:hidden">{SPAN[s.span]}</td><td className="text-right">{!s.active && <Tag>Ngừng dùng</Tag>}</td></tr>)}</tbody></table>}
          {tab === 'dong' && (closed.data!.length ? <table className={table}><tbody>{closed.data!.map((c) => <tr key={c.day}><td className="w-48">{dayName(c.day)}/{c.day.slice(0, 4)}</td><td>{c.name}</td><td className="text-right"><Button kind="quiet" onClick={() => setGone({ path: `/duty/closed-days/${c.day}`, name: `ngày đóng cửa ${dayName(c.day)}` })}>Bỏ</Button></td></tr>)}</tbody></table> : <p className="p-8 text-center text-mo">Chưa có ngày đóng cửa nào. Thêm vào đây thì khi lập tuần mới, ngày đó không mở phòng.</p>)}
        </div>)}
      {form && tab === 'phong' && <RoomForm r={form.room} next={sort(rooms.data?.length ?? 0)} onClose={() => setForm(null)} onSaved={done} onDelete={(r) => setGone({ path: `/duty/rooms/${r.id}`, name: `phòng ${r.code}` })} />}
      {form && tab === 'ca' && <FormSheet title={form.shift ? `Sửa ca ${form.shift.name}` : 'Thêm ca khám'} schema={ShiftInput} path={form.shift ? `/duty/shifts/${form.shift.id}` : '/duty/shifts'} method={form.shift ? 'PUT' : 'POST'} onClose={() => setForm(null)} onSaved={done} initial={form.shift ? { ...form.shift } : { code: '', name: '', startTime: '07:00', endTime: '11:30', span: 'HALF' as ShiftInput['span'], note: '', sortOrder: sort(shifts.data?.length ?? 0), active: true }}>{({ v, set, err }) => <>
        <div className="grid gap-4 sm:grid-cols-[8rem_1fr]"><Field label="Mã ca" value={v.code} onChange={(e) => set({ code: e.target.value })} error={err.code} hint="Hiện trên bảng" /><Field label="Tên ca" value={v.name} onChange={(e) => set({ name: e.target.value })} error={err.name} /></div>
        <div className="grid grid-cols-2 gap-4"><Field label="Từ" type="time" value={v.startTime} onChange={(e) => set({ startTime: e.target.value })} error={err.startTime} /><Field label="Đến" type="time" value={v.endTime} onChange={(e) => set({ endTime: e.target.value })} error={err.endTime} hint={v.endTime <= v.startTime ? 'Sang ngày hôm sau' : undefined} /></div>
        <Pick label="Loại ca" value={v.span} onChange={(e) => set({ span: e.target.value as ShiftInput['span'] })} hint="Phòng mở theo buổi sẽ dùng mọi ca Một buổi; mở cả ngày dùng ca Cả ngày">{Object.entries(SPAN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Pick>
        <Field label="Thứ tự" type="number" value={v.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value) })} error={err.sortOrder} /><Check label="Đang dùng" checked={v.active} onChange={(e) => set({ active: e.target.checked })} className="-mx-2" /></>}</FormSheet>}
      {form && tab === 'dong' && <FormSheet title="Thêm ngày đóng cửa" schema={ClosedDayInput} path="/duty/closed-days" method="POST" onClose={() => setForm(null)} onSaved={done} initial={{ day: today(), name: '' }}>{({ v, set, err }) => <><Field label="Ngày" type="date" value={v.day} onChange={(e) => set({ day: e.target.value })} error={err.day} /><Field label="Lý do" value={v.name} onChange={(e) => set({ name: e.target.value })} error={err.name} placeholder="Ví dụ: Nghỉ Tết Dương lịch" /><p className="text-mo">Chỉ tác động khi lập tuần mới. Tuần đã lập thì đóng phòng ngay trên lịch.</p></>}</FormSheet>}
      {gone && <Confirm open onOpenChange={(v) => { if (!v) { setGone(null); del.reset(); } }} title={`Xoá ${gone.name}?`} text={null} action="Xoá" danger busy={del.isPending} error={del.error?.message} onConfirm={() => del.mutate(gone.path)} />}
      {del.error && !gone && <Alert>{del.error.message}</Alert>}
    </>
  );
}
function RoomForm({ r, next, onClose, onSaved, onDelete }: { r?: RoomItem; next: number; onClose: () => void; onSaved: () => Promise<void>; onDelete: (r: RoomItem) => void }) {
  const { data: units = [] } = useQuery(unitsQuery);
  return <FormSheet title={r ? `Sửa phòng ${r.code}` : 'Thêm phòng khám'} schema={RoomInput} path={r ? `/duty/rooms/${r.id}` : '/duty/rooms'} method={r ? 'PUT' : 'POST'} onClose={onClose} onSaved={onSaved} initial={r ? { code: r.code, name: r.name, unitId: r.unitId, location: r.location, note: r.note, sortOrder: r.sortOrder, active: r.active, updatedAt: r.updatedAt } : { code: '', name: '', unitId: null as number | null, location: '', note: '', sortOrder: next, active: true }}>{({ v, set, err }) => <>
    <div className="grid gap-4 sm:grid-cols-[8rem_1fr]"><Field label="Mã phòng" value={v.code} onChange={(e) => set({ code: e.target.value })} error={err.code} /><Field label="Tên phòng" value={v.name} onChange={(e) => set({ name: e.target.value })} error={err.name} /></div>
    <Field label="Vị trí" value={v.location} onChange={(e) => set({ location: e.target.value })} error={err.location} placeholder="Ví dụ: Tầng 2, nhà A" />
    <Pick label="Phòng riêng của khoa" value={v.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || null })} hint="Để trống thì khoa nào cũng xếp được mà không bị nhắc"><option value="">Dùng chung</option>{units.filter((u) => u.active || u.id === v.unitId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Pick>
    <Field label="Ghi chú" value={v.note} onChange={(e) => set({ note: e.target.value })} error={err.note} /><Field label="Thứ tự" type="number" value={v.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value) })} error={err.sortOrder} />
    <Check label="Đang dùng" checked={v.active} onChange={(e) => set({ active: e.target.checked })} className="-mx-2" />{r && <Button kind="warn" className="self-start" onClick={() => onDelete(r)}><Trash2 size={16} aria-hidden />Xoá phòng</Button>}</>}</FormSheet>;
}
