/** Nhân viên khoa: khoa tự ghi chuyển khoa, nghỉ việc, người mới; bên kia hoặc phòng Điều hành xác nhận. */
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, LogOut, UserCheck, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { StaffBoard, StaffCheck, StaffInput, type StaffItem, type StaffKind, type StaffMember } from '@qlbs/contracts';
import { dmyy, today } from '@qlbs/rules';
import { PersonPick } from '../../components/person-pick.tsx';
import { Select } from '../../components/select.tsx';
import { FormSheet } from '../../components/sheet.tsx';
import { Alert, Area, Button, Confirm, Done, Failed, Field, Loading, PageHeader, Pick, SearchBox, Tag, box, cx } from '../../components/ui.tsx';
import { api, refresh } from '../../lib/api.ts';
import { matches } from '../../lib/nav.ts';

const KIND: Record<StaffKind, string> = { MOVE: 'Chuyển khoa', LEAVE: 'Nghỉ việc', NEW: 'Nhân viên mới', RETURN: 'Đi làm lại' };
const STATE = { WAIT: ['canh', 'Chờ xác nhận'], DONE: ['tot', 'Đã ghi'], REJECTED: ['gap', 'Không đồng ý'], CANCELLED: ['mo', 'Đã rút'], UNDONE: ['mo', 'Đã hoàn tác'] } as const;
type Draft = { kind: StaffKind; person?: StaffMember };
type Action = 'confirm' | 'reject' | 'cancel' | 'undo';
const line = (i: StaffItem) => i.kind === 'MOVE' ? `${i.fromUnit} sang ${i.toUnit}, từ ${dmyy(i.day)}` : i.kind === 'LEAVE' ? `${i.fromUnit}, làm đến hết ${dmyy(i.day)}` : `${i.toUnit}, từ ${dmyy(i.day)}`;

function StaffForm({ b, draft, onClose, onSaved }: { b: StaffBoard; draft: Draft; onClose: () => void; onSaved: (message: string) => void }) {
  const { kind, person } = draft;
  const initial: StaffInput = { kind, personId: person?.id ?? null, unitId: kind === 'MOVE' ? null : b.unitId, day: today(), note: '', fullName: '', professionId: null };
  return (
    <FormSheet title={person ? `${KIND[kind]}: ${person.name}` : KIND[kind]} note={b.units.find((u) => u.id === b.unitId)?.name} initial={initial} schema={StaffInput} path="/staff" method="POST" save={kind === 'LEAVE' ? 'Ghi nghỉ việc' : 'Ghi'} onClose={onClose} onSaved={(r) => onSaved(r.message)}>
      {({ v, set, err }) => <>
        {kind === 'RETURN' || (kind === 'MOVE' && !person) ? <div>
          <PersonPick label={kind === 'RETURN' ? 'Người đã nghỉ việc' : 'Người chuyển về khoa'} error={err.personId} autoFocus items={b.others.filter((x) => x.left === (kind === 'RETURN')).map((x) => ({ id: x.id, name: x.name, note: x.unit }))} onPick={(id) => set({ personId: id, ...(kind === 'MOVE' ? { unitId: b.unitId } : {}) })} />
          {v.personId !== null && <p className="mt-2 font-semibold">{b.others.find((x) => x.id === v.personId)?.name}<span className="font-normal text-mo"> {b.others.find((x) => x.id === v.personId)?.unit}</span></p>}
        </div> : null}
        {kind === 'NEW' && <><Field label="Họ tên" value={v.fullName} onChange={(e) => set({ fullName: e.target.value })} error={err.fullName} autoComplete="off" autoFocus />
          <Pick label="Chức danh" value={v.professionId ?? ''} onChange={(e) => set({ professionId: Number(e.target.value) || null })}><option value="">Chưa khai báo</option>{b.professions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Pick></>}
        {kind === 'MOVE' && person && <Pick label="Chuyển đến khoa" value={v.unitId ?? ''} onChange={(e) => set({ unitId: Number(e.target.value) || null })} error={err.unitId}><option value="">Chọn khoa</option>{b.allUnits.filter((u) => u.id !== b.unitId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Pick>}
        <Field label={kind === 'LEAVE' ? 'Ngày làm việc cuối' : kind === 'MOVE' ? 'Làm ở khoa mới từ ngày' : 'Bắt đầu từ ngày'} type="date" value={v.day} onChange={(e) => set({ day: e.target.value })} error={err.day} hint={kind === 'LEAVE' ? 'Bảng công tính đến hết ngày này' : kind === 'MOVE' ? 'Công trước ngày này vẫn tính cho khoa cũ' : undefined} />
        <Area label="Ghi chú" value={v.note} onChange={(e) => set({ note: e.target.value })} error={err.note} hint="Ví dụ số quyết định" maxLength={300} />
        <Preview v={v} />
      </>}
    </FormSheet>
  );
}
/** Cho biết trước vì sao chưa ghi được và việc gì cần làm thêm. */
function Preview({ v }: { v: StaffInput }) {
  const ready = StaffInput.safeParse(v).success;
  const q = useQuery({ queryKey: ['staff', 'xem', v.kind, v.personId, v.unitId, v.day, v.fullName], enabled: ready, retry: false, staleTime: 0, queryFn: () => api(StaffCheck, '/staff/check', v) });
  if (!ready) return null; if (q.error) return <Alert>{q.error.message}</Alert>; if (!q.data) return null;
  if (q.data.blocked) return <Alert>{q.data.blocked}</Alert>;
  if (!q.data.notes.length) return null;
  return <ul role="status" className="rounded-md bg-chim px-3.5 py-2.5">{q.data.notes.map((n) => <li key={n} className="py-0.5">{n}</li>)}</ul>;
}

function Row({ i, children }: { i: StaffItem; children?: React.ReactNode }) {
  const [tone, label] = STATE[i.state];
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-vien px-4 py-2.5 last:border-0">
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{i.name}</span><span>{KIND[i.kind]}</span><Tag tone={tone}>{label}</Tag></p>
        <p className="text-mo">{line(i)}{i.note && `. ${i.note}`}</p>
        <p className="text-sm text-mo">{i.by} ghi{i.state === 'WAIT' ? `, chờ ${i.waitUnit || 'phòng Điều hành'} xác nhận` : i.decidedBy && i.decidedBy !== i.by ? `, ${i.decidedBy} xử lý` : ''}{i.answer && `: ${i.answer}`}</p>
      </div>
      {children}
    </li>);
}

export function StaffPage() {
  const [unit, setUnit] = useState(0), [q, setQ] = useState(''), [draft, setDraft] = useState<Draft | null>(null), [ask, setAsk] = useState<{ i: StaffItem; action: Action } | null>(null), [answer, setAnswer] = useState(''), [said, setSaid] = useState('');
  const board = useQuery({ queryKey: ['staff', unit], placeholderData: (old: StaffBoard | undefined) => old, queryFn: () => api(StaffBoard, `/staff${unit ? `?unitId=${unit}` : ''}`) }), b = board.data;
  const saved = async (message: string) => { setDraft(null); setAsk(null); setAnswer(''); setSaid(message); await refresh('staff', 'people', 'time', 'notices'); };
  const send = useMutation({ mutationFn: (x: { i: StaffItem; action: Action }) => api(null, `/staff/${x.i.id}/decision`, { action: x.action, answer }) as Promise<{ message: string }>, onSuccess: (r) => saved(r.message) });
  const open = (i: StaffItem, action: Action) => { send.reset(); setAnswer(''); setAsk({ i, action }); };
  if (board.error && !b) return <><PageHeader title="Nhân viên khoa" /><Failed error={board.error} retry={() => void board.refetch()} /></>;
  if (!b) return <><PageHeader title="Nhân viên khoa" /><Loading label="Đang tải nhân viên khoa" /></>;
  const shown = b.members.filter((m) => !q.trim() || matches(m.name, q)), VERB = { confirm: 'Xác nhận', reject: 'Không đồng ý', cancel: 'Rút phiếu', undo: 'Hoàn tác' };
  return (
    <>
      <PageHeader title="Nhân viên khoa" note={`${b.members.length} người đang làm việc`}>
        <Button onClick={() => setDraft({ kind: 'RETURN' })}><UserCheck size={17} aria-hidden />Đi làm lại</Button>
        <Button onClick={() => setDraft({ kind: 'MOVE' })}><ArrowRightLeft size={17} aria-hidden />Nhận người về khoa</Button>
        <Button kind="primary" onClick={() => setDraft({ kind: 'NEW' })}><UserPlus size={17} aria-hidden />Thêm người mới</Button>
      </PageHeader>
      {said && <Done>{said}</Done>}
      {b.waiting.length > 0 && <section className="khoi"><h2 className="border-b border-vien px-4 py-2.5 font-semibold">Chờ xác nhận ({b.waiting.length})</h2><ul>{b.waiting.map((i) => <Row key={i.id} i={i}>
        <div className="flex gap-2">{i.canConfirm && <><Button kind="primary" onClick={() => open(i, 'confirm')}>Xác nhận</Button><Button onClick={() => open(i, 'reject')}>Không đồng ý</Button></>}{i.canCancel && <Button kind="quiet" onClick={() => open(i, 'cancel')}>Rút</Button>}</div></Row>)}</ul></section>}
      <div className="flex flex-wrap items-center gap-2">
        {b.units.length > 1 && <Select aria-label="Khoa" value={b.unitId ?? ''} onChange={(e) => { setUnit(Number(e.target.value)); setSaid(''); }} className={cx(box, 'max-sm:w-full')}>{b.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}
        <SearchBox value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên" aria-label="Tìm tên" className="w-full sm:w-60" />
      </div>
      <ul className={cx('khoi', board.isPlaceholderData && 'opacity-60')}>{shown.map((m) => <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-vien px-4 py-2 last:border-0">
        <div className="min-w-0 flex-1 basis-56"><p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{m.name}</span>{m.soon && <Tag tone="canh">{m.soon}</Tag>}{m.locked && <Tag>{m.locked}</Tag>}</p><p className="text-sm text-mo">{[m.profession, m.staffCode].filter(Boolean).join(', ') || 'Chưa khai chức danh'}</p></div>
        {!m.locked && <div className="flex gap-2"><Button onClick={() => setDraft({ kind: 'MOVE', person: m })}><ArrowRightLeft size={15} aria-hidden />Chuyển khoa</Button><Button onClick={() => setDraft({ kind: 'LEAVE', person: m })}><LogOut size={15} aria-hidden />Nghỉ việc</Button></div>}
      </li>)}{!shown.length && <li className="p-8 text-center text-mo">{b.members.length ? `Không ai khớp với "${q}"` : 'Khoa này chưa có ai'}</li>}</ul>
      {b.recent.length > 0 && <section className="khoi"><h2 className="border-b border-vien px-4 py-2.5 font-semibold">Đã ghi gần đây</h2><ul>{b.recent.map((i) => <Row key={i.id} i={i}>{i.canUndo && <Button kind="quiet" onClick={() => open(i, 'undo')}>Hoàn tác</Button>}</Row>)}</ul></section>}
      {draft && <StaffForm b={b} draft={draft} onClose={() => setDraft(null)} onSaved={(m) => void saved(m)} />}
      {ask && <Confirm open onOpenChange={() => setAsk(null)} title={`${VERB[ask.action]}: ${KIND[ask.i.kind].toLowerCase()} của ${ask.i.name}?`} text={<p>{line(ask.i)}</p>} action={VERB[ask.action]} danger={ask.action !== 'confirm'} busy={send.isPending} error={send.error?.message} onConfirm={() => send.mutate(ask)}>
        {ask.action === 'reject' && <Area label="Lý do" value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={300} />}
      </Confirm>}
    </>
  );
}
