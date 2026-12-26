import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { HeadcountInput, type HeadcountDay, type HeadcountEntry, type HeadcountRow } from '@qlbs/contracts';
import { ABSENT, ABSENTS, dm, dmyy, needDetail, presentOf, type Absent } from '@qlbs/rules';
import { PersonPick } from '../../components/person-pick.tsx';
import { NumField } from '../../components/picks.tsx';
import { FormSheet, Sheet } from '../../components/sheet.tsx';
import { Select } from '../../components/select.tsx';
import { Area, Button, Check, Failed, Loading, box, cx } from '../../components/ui.tsx';
import { headcountEntryQuery, showNumber } from '../../lib/report.ts';

interface Props { d: HeadcountDay; u: HeadcountRow; onClose: () => void; onSaved: (m: string) => Promise<void> }
export function HeadcountForm(p: Props) {
  const { data, error, refetch } = useQuery(headcountEntryQuery(p.d.day, p.u.id));
  return data ? <Ready {...p} e={data} /> : <Sheet open title={`Quân số ${p.u.label}`} onClose={p.onClose}>{error ? <Failed error={error} retry={() => void refetch()} /> : <Loading label="Đang tải quân số" />}</Sheet>;
}
type Away = { personId: number; reason: Absent; detail: string };
function Ready({ d, u, e, onClose, onSaved }: Props & { e: HeadcountEntry }) {
  const first = u.state === 'NONE', from = first ? e.before?.types ?? e.roster.types : u.types, strip = (l: HeadcountRow['aways']): Away[] => l.map(({ personId, reason, detail }) => ({ personId, reason, detail })), names = new Map([...e.people.map((x) => [x.id, x.name] as const), ...u.aways.map((x) => [x.personId, x.name] as const)]), past = d.locked && !d.openUntil;
  const initial = { day: d.day, unitId: u.id, types: d.types.map((t) => ({ id: t.id, n: from.find((x) => x.id === t.id)?.n ?? 0 })), aways: first ? strip(e.suggest) : strip(u.aways), note: u.note, reason: '', sign: true, updatedAt: u.updatedAt };
  return <FormSheet title={`Quân số ${u.label}`} note={`${u.name}, ngày ${dmyy(d.day)}`} initial={initial} schema={HeadcountInput} path="/headcount/entry" method="PUT" saveClean save={(v) => (v.sign ? 'Ký quân số' : 'Lưu, chưa ký')} onClose={onClose} onSaved={(r) => onSaved(r.message)}>{({ v, set, err }) => {
    const total = v.types.reduce((n, t) => n + (t.n || 0), 0), put = (i: number, p: Partial<Away>) => set({ aways: v.aways.map((a, n) => (n === i ? { ...a, ...p } : a)) }), more = (l: Away[]) => l.filter((a) => names.has(a.personId) && !v.aways.some((x) => x.personId === a.personId)), old = more(strip(e.before?.aways ?? [])), told = more(strip(e.suggest));
    return <>
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 rounded-md bg-chim px-3.5 py-2.5"><span>Quân số <b className="text-lg font-semibold">{total}</b></span><span>Có mặt <b className="text-lg font-semibold">{showNumber(presentOf(total, v.aways))}</b></span><span>Vắng <b className="text-lg font-semibold">{v.aways.length}</b></span>{total !== e.roster.total && <span className="text-sm text-mo">Danh sách nhân sự của khoa có {e.roster.total} người</span>}</div>
      <fieldset><legend className="mb-2 font-semibold">Theo loại nhân viên{first && e.before && <span className="font-normal text-mo">, lấy sẵn từ ngày {dm(e.before.day)}</span>}</legend>{d.types.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{d.types.map((t, i) => <NumField key={t.id} label={t.name} min={0} step="1" value={v.types[i]!.n} error={err[`types.${i}.n`]} onChange={(n) => set({ types: v.types.map((x, k) => (k === i ? { ...x, n } : x)) })} />)}</div> : <p className="text-mo">Chưa có loại nhân viên nào. Thêm trong Quản trị, Danh mục.</p>}{err.types && <p className="mt-1.5 text-gap">{err.types}</p>}</fieldset>
      <section><h3 className="mb-2 font-semibold">Người vắng</h3><PersonPick hideLabel label="Thêm người vắng" placeholder="Gõ tên người vắng, Enter để thêm" items={e.people.filter((x) => !v.aways.some((a) => a.personId === x.id)).map((x) => ({ id: x.id, name: x.name, note: x.title }))} onPick={(id) => set({ aways: [...v.aways, { personId: id, reason: 'LEAVE', detail: '' }] })} />
        {(told.length > 0 || old.length > 0) && <div className="mt-2 flex flex-wrap gap-2">{told.length > 0 && <Button onClick={() => set({ aways: [...v.aways, ...told] })}>Thêm {told.length} người theo bảng công, lịch học</Button>}{old.length > 0 && <Button onClick={() => set({ aways: [...v.aways, ...old] })}>Thêm {old.length} người vắng ngày {dm(e.before!.day)}</Button>}</div>}
        {v.aways.length > 0 && <ul className="mt-3 rounded-md border border-vien">{v.aways.map((a, i) => { const name = names.get(a.personId) ?? 'Người này', bad = err[`aways.${i}.detail`] ?? err[`aways.${i}.personId`]; return <li key={a.personId} className="border-b border-vien px-3 py-2 last:border-0"><div className="flex items-center gap-2"><span className="min-w-0 flex-1 font-medium">{name}</span><Select aria-label={`Lý do vắng của ${name}`} className={cx(box, 'w-36 shrink-0 px-2')} value={a.reason} onChange={(ev) => put(i, { reason: ev.target.value as Absent })}>{ABSENTS.map((r) => <option key={r} value={r}>{ABSENT[r].label}</option>)}</Select><button type="button" aria-label={`Bỏ ${name}`} onClick={() => set({ aways: v.aways.filter((_, n) => n !== i) })} className="grid size-11 place-items-center rounded-md hover:bg-chim lg:size-9"><X size={17} aria-hidden /></button></div>
          {(needDetail(a.reason) || a.detail) && <input aria-label={`Chi tiết của ${name}`} aria-invalid={!!bad} placeholder={a.reason === 'OTHER' ? 'Lý do' : 'Nơi đi, thời gian'} className={cx(box, 'mt-2 w-full', bad && 'border-gap')} value={a.detail} onChange={(ev) => put(i, { detail: ev.target.value })} />}{bad && <p className="mt-1 text-sm text-gap">{bad}</p>}</li>; })}</ul>}</section>
      <Area label="Ghi chú" value={v.note} error={err.note} onChange={(ev) => set({ note: ev.target.value })} />
      {past && <Area label="Lý do sửa ngày đã khoá" value={v.reason} error={err.reason} onChange={(ev) => set({ reason: ev.target.value })} />}
      <Check label="Ký xác nhận luôn" note={u.state === 'SIGNED' ? 'Đã ký trước đó, sửa số thì phải ký lại' : 'Bỏ chọn để lưu tạm, ký sau'} checked={v.sign} onChange={(ev) => set({ sign: ev.target.checked })} />
    </>;
  }}</FormSheet>;
}
