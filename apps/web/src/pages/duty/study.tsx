import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { StudyInput, type StudyBoard, type StudyItem } from '@qlbs/contracts';
import { WEEKDAYS, addDays, awayOn, daysBetween, dm, dmyy, monday, weekday } from '@qlbs/rules';
import { PersonPick } from '../../components/person-pick.tsx';
import { FormSheet } from '../../components/sheet.tsx';
import { Select } from '../../components/select.tsx';
import { Area, Button, Check, Confirm, Failed, Field, Loading, PageHeader, SearchBox, Segment, Tag, box, cx } from '../../components/ui.tsx';
import { api, meQuery, refresh } from '../../lib/api.ts';
import { PART, dayName, studyQuery, today, weekTitle } from '../../lib/duty.ts';
import { groupBy } from '../../lib/labels.ts';
import { matches } from '../../lib/nav.ts';

const TONE = 'bg-chinh-nhat text-chinh-chu', SHORT = { DAY: 'H', MORNING: 'S', AFTERNOON: 'C', EVENING: 'T' };
const span = (i: StudyItem) => `${PART[i.part]} ${i.fromDay === i.toDay ? dayName(i.fromDay) : `từ ${dmyy(i.fromDay)} đến ${dmyy(i.toDay)}`}${i.weekdays.length ? `, các ${i.weekdays.map((w) => WEEKDAYS[w]).join(', ')}` : ''}`;
const inline = (i: StudyItem) => { const t = span(i); return t.charAt(0).toLowerCase() + t.slice(1); };
const monthOf = (d: string) => { const a = `${d.slice(0, 7)}-01`; return [a, addDays(`${addDays(a, 32).slice(0, 7)}-01`, -1)] as const; };
type Draft = { personIds: number[]; day: string; item?: StudyItem };
export function StudyPage() {
  const me = useSuspenseQuery(meQuery).data!, [mode, setMode] = useState<'tuan' | 'thang'>('tuan'), [day, setDay] = useState(today()), [unit, setUnit] = useState(0), [q, setQ] = useState(''), find = useDeferredValue(q), [draft, setDraft] = useState<Draft | null>(null), [answer, setAnswer] = useState<{ i: StudyItem; name: string } | null>(null);
  const [from, to] = mode === 'tuan' ? [monday(day), addDays(monday(day), 6)] : monthOf(day), { data: b, error, refetch, isPlaceholderData } = useQuery(studyQuery(from, to, unit || undefined));
  const byPerson = useMemo(() => { const m = new Map<number, StudyItem[]>(); for (const i of b?.items ?? []) { const l = m.get(i.personId); if (l) l.push(i); else m.set(i.personId, [i]); } return m; }, [b]);
  if (error && !b) return <><PageHeader title="Lịch học" /><Failed error={error} retry={() => void refetch()} /></>; if (!b) return <><PageHeader title="Lịch học" /><Loading label="Đang tải lịch học" /></>;
  const step = (n: number) => setDay(mode === 'tuan' ? addDays(from, n * 7) : n > 0 ? addDays(to, 1) : addDays(from, -1)), days = daysBetween(from, to), small = b.units.length <= 1;
  // Chưa chọn khoa và chưa tìm ai thì chỉ hiện người có lịch học, tránh một danh sách vài trăm dòng trống.
  const people = b.people.filter((p) => (find.trim() ? matches(p.name, find) : unit || small || byPerson.has(p.id))), groups = groupBy(people, (p) => p.unit || 'Chưa thuộc đơn vị');
  return (
    <>
      <PageHeader title={`Lịch học, ${mode === 'tuan' ? weekTitle(from).replace(/^T/, 't') : `tháng ${from.slice(5, 7)}/${from.slice(0, 4)}`}`}><Segment label="Khoảng xem" value={mode} onChange={setMode} options={[{ id: 'tuan', label: 'Tuần' }, { id: 'thang', label: 'Tháng' }]} className="max-sm:w-auto" /><div className="flex gap-1.5"><Button onClick={() => step(-1)} aria-label="Trước" className="px-2.5"><ChevronLeft size={18} aria-hidden /></Button>{!days.includes(today()) && <Button onClick={() => setDay(today())}>Hôm nay</Button>}<Button onClick={() => step(1)} aria-label="Sau" className="px-2.5"><ChevronRight size={18} aria-hidden /></Button></div><Button kind="primary" onClick={() => setDraft({ personIds: b.canEdit ? [] : [me.id], day: days.includes(today()) ? today() : from })}><Plus size={17} aria-hidden />{b.canEdit ? 'Đăng ký lịch học' : 'Xin đăng ký học'}</Button></PageHeader>
      {b.waiting.some((w) => w.canDecide) && <section className="khoi"><h2 className="border-b border-vien px-4 py-2.5 font-semibold">Chờ duyệt</h2><ul>{b.waiting.filter((w) => w.canDecide).map((w) => <li key={w.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-vien px-4 py-2.5 last:border-0"><div className="min-w-0 flex-1"><p><span className="font-semibold">{w.person}</span>, {w.unit}</p><p className="text-mo">Học {inline(w)}{w.note && `. ${w.note}`}</p></div><Button kind="primary" onClick={() => setAnswer({ i: w, name: w.person })}>Xem và duyệt</Button></li>)}</ul></section>}
      {!small && <div className="flex flex-wrap items-center gap-2"><SearchBox value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên" aria-label="Tìm tên" className="w-full sm:w-60" /><Select aria-label="Đơn vị" value={unit} onChange={(e) => setUnit(Number(e.target.value))} className={cx(box, 'max-sm:w-full')}><option value={0}>Mọi đơn vị, chỉ người có lịch học</option>{b.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></div>}
      <div className={cx('khoi overflow-x-auto max-lg:hidden', isPlaceholderData && 'opacity-60')}><table className="w-full border-separate border-spacing-0">
        <thead><tr><th scope="col" className="sticky left-0 z-10 w-56 min-w-56 border-b border-vien bg-mat px-3 py-1.5 text-left text-sm font-medium text-mo">Họ tên</th>{days.map((d) => <th key={d} scope="col" aria-current={d === today() ? 'date' : undefined} className={cx('border-b border-l border-vien px-1.5 py-1.5', mode === 'tuan' ? 'text-left' : 'text-center text-sm font-medium', d === today() ? 'border-b-2 border-b-chinh bg-chinh-nhat text-chinh-chu' : weekday(d) > 5 && 'bg-mat2')}>{mode === 'tuan' ? <><span className="font-semibold">{WEEKDAYS[weekday(d)]}</span> <span className="font-hep font-medium">{dm(d)}</span></> : <><span className="block text-xs text-mo">{weekday(d) === 7 ? 'CN' : `T${weekday(d) + 1}`}</span><span className="font-hep">{d.slice(8)}</span></>}</th>)}</tr></thead>
        {groups.map(([g, rows]) => <tbody key={g}>{!small && <tr><th scope="colgroup" colSpan={days.length + 1} className="border-b border-vien bg-mat2 px-3 py-1 text-left text-sm font-semibold">{g}</th></tr>}{rows.map((p) => <tr key={p.id}><th scope="row" className="sticky left-0 z-10 border-b border-vien bg-mat px-3 py-1 text-left font-normal">{p.name}</th>{days.map((d) => { const list = (byPerson.get(p.id) ?? []).filter((i) => awayOn({ from: i.fromDay, to: i.toDay, part: i.part, weekdays: i.weekdays }, d)), may = b.canEdit || p.id === me.id; return <td key={d} className={cx('h-9 border-b border-l border-vien p-0', d === today() ? 'bg-chinh-nhat/35' : weekday(d) > 5 && 'bg-mat2')}><Day list={list} full={mode === 'tuan'} name={p.name} day={d} onItem={(i) => (i.canDecide ? setAnswer({ i, name: p.name }) : i.canEdit && setDraft({ personIds: [p.id], day: d, item: i }))} {...(may ? { onNew: () => setDraft({ personIds: [p.id], day: d }) } : {})} /></td>; })}</tr>)}</tbody>)}
      </table>{!people.length && <p className="p-8 text-center text-mo">Không ai đi học trong khoảng này. Chọn một đơn vị để xem đủ danh sách và đăng ký ngay trên bảng.</p>}</div>
      <ul className="khoi lg:hidden">{(b.items.length ? [...b.items].sort((x, y) => x.fromDay.localeCompare(y.fromDay)) : []).filter((i) => people.some((p) => p.id === i.personId)).map((i) => { const p = b.people.find((y) => y.id === i.personId); return <li key={i.id} className="border-b border-vien last:border-0"><button type="button" disabled={!i.canEdit && !i.canDecide} onClick={() => (i.canDecide ? setAnswer({ i, name: p?.name ?? '' }) : setDraft({ personIds: [i.personId], day: i.fromDay, item: i }))} className="block w-full px-3.5 py-2.5 text-left"><span className="flex flex-wrap items-center gap-2"><span className="font-semibold">{p?.name}</span>{i.state === 'WAIT' && <Tag tone="canh">Chờ duyệt</Tag>}</span><span className="block text-mo">{span(i)}{i.note && `. ${i.note}`}</span></button></li>; })}{!b.items.length && <li className="p-8 text-center text-mo">Không ai đi học trong khoảng này.</li>}</ul>
      {draft && <StudyForm b={b} draft={draft} onClose={() => setDraft(null)} />}
      {answer && <Decide i={answer.i} name={answer.name} onClose={() => setAnswer(null)} />}
    </>
  );
}
function Day({ list, full, name, day, onItem, onNew }: { list: StudyItem[]; full: boolean; name: string; day: string; onItem: (i: StudyItem) => void; onNew?: () => void }) {
  if (!list.length) return onNew ? <button type="button" onClick={onNew} aria-label={`Đăng ký học cho ${name}, ${dayName(day)}`} className="group grid size-full min-h-9 place-items-center hover:bg-chim"><Plus size={14} className="text-mo opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden /></button> : null;
  return <div className="flex flex-col gap-0.5 p-0.5">{list.map((i) => <button key={i.id} type="button" onClick={() => onItem(i)} title={`Học ${inline(i)}${i.note ? `. ${i.note}` : ''}`} className={cx('rounded px-1.5 py-1 leading-tight', full ? 'text-left text-sm' : 'text-center font-hep text-sm font-semibold', TONE, i.state === 'WAIT' && 'border border-dashed border-current')}>{full ? i.note || `Học ${PART[i.part].toLowerCase()}` : SHORT[i.part]}</button>)}</div>;
}

function StudyForm({ b, draft, onClose }: { b: StudyBoard; draft: Draft; onClose: () => void }) {
  const me = useSuspenseQuery(meQuery).data!, i = draft.item, one = !!i || !b.canEdit, [gone, setGone] = useState(false), del = useMutation({ mutationFn: () => api(null, `/study/${i!.id}/decision`, { action: 'cancel' }) as Promise<{ message: string }>, onSuccess: async () => { await refresh('study', 'duty'); onClose(); } });
  const name = (id: number) => b.people.find((p) => p.id === id)?.name ?? (id === me.id ? me.fullName : '');
  return (
    <FormSheet title={i ? `Sửa lịch học của ${name(i.personId)}` : b.canEdit ? 'Đăng ký lịch học' : 'Xin đăng ký học'} schema={StudyInput} path={i ? `/study/${i.id}` : '/study'} method={i ? 'PUT' : 'POST'} save={!b.canEdit && !i ? 'Gửi đơn' : 'Lưu'} onClose={onClose} onSaved={async () => { await refresh('study', 'duty', 'notices'); onClose(); }}
      initial={i ? { personIds: [i.personId], fromDay: i.fromDay, toDay: i.toDay, part: i.part, weekdays: i.weekdays, note: i.note, updatedAt: i.updatedAt } : { personIds: draft.personIds, fromDay: draft.day, toDay: draft.day, part: 'DAY' as StudyInput['part'], weekdays: [] as number[], note: '' }}>
      {({ v, set, err }) => <>
        {!one && <div><PersonPick label="Người học" error={err.personIds} autoFocus={!v.personIds.length} items={b.people.filter((p) => !v.personIds.includes(p.id)).map((p) => ({ id: p.id, name: p.name, note: p.unit }))} onPick={(id) => set({ personIds: [...v.personIds, id] })} placeholder={v.personIds.length ? 'Thêm người khác' : 'Gõ tên, Enter để chọn'} />
          {v.personIds.length > 0 && <ul className="mt-2 flex flex-wrap gap-1.5">{v.personIds.map((id) => <li key={id} className="flex items-center rounded-md bg-chinh-nhat pl-2.5 text-chinh-chu">{name(id)}<button type="button" aria-label={`Bỏ ${name(id)}`} onClick={() => set({ personIds: v.personIds.filter((x) => x !== id) })} className="grid size-9 place-items-center"><X size={15} aria-hidden /></button></li>)}</ul>}</div>}
        <div className="grid grid-cols-2 gap-4"><Field label="Từ ngày" type="date" value={v.fromDay} onChange={(e) => set({ fromDay: e.target.value, ...(e.target.value > v.toDay || v.fromDay === v.toDay ? { toDay: e.target.value } : {}) })} error={err.fromDay} /><Field label="Đến ngày" type="date" value={v.toDay} min={v.fromDay} onChange={(e) => set({ toDay: e.target.value })} error={err.toDay} /></div>
        <div><p className="mb-1.5 font-medium">Buổi</p><Segment label="Buổi" value={v.part} onChange={(part) => set({ part })} options={(['DAY', 'MORNING', 'AFTERNOON', 'EVENING'] as const).map((k) => ({ id: k, label: PART[k] }))} /></div>
        {v.fromDay !== v.toDay && <fieldset><legend className="mb-1 font-medium">Chỉ những thứ này <span className="font-normal text-mo">(bỏ trống là mọi ngày)</span></legend><div className="flex flex-wrap">{[1, 2, 3, 4, 5, 6, 7].map((w) => <Check key={w} label={w === 7 ? 'CN' : `T${w + 1}`} checked={v.weekdays.includes(w)} onChange={(e) => set({ weekdays: e.target.checked ? [...v.weekdays, w].sort() : v.weekdays.filter((x) => x !== w) })} />)}</div></fieldset>}
        <Area label="Ghi chú" value={v.note} onChange={(e) => set({ note: e.target.value })} error={err.note} hint="In trong ngoặc sau tên trên bản lịch, ví dụ: Học buổi sáng" maxLength={300} />
        <p className="text-mo">Lịch học hiện trên lịch khám để người xếp lịch biết. Công của ngày học vẫn chấm ở bảng công.</p>
        {i && <Button kind="warn" className="self-start" onClick={() => setGone(true)}>Bỏ lịch học này</Button>}
        <Confirm open={gone} onOpenChange={setGone} title="Bỏ lịch học này?" text={<p>{i && `${name(i.personId)} sẽ không còn lịch học ${inline(i)}.`}</p>} action="Bỏ lịch học" danger busy={del.isPending} error={del.error?.message} onConfirm={() => del.mutate()} />
      </>}
    </FormSheet>
  );
}
function Decide({ i, name, onClose }: { i: StudyItem; name: string; onClose: () => void }) {
  const [answer, setAnswer] = useState('');
  const send = useMutation({ mutationFn: (action: 'approve' | 'reject') => api(null, `/study/${i.id}/decision`, { action, answer }) as Promise<{ message: string }>, onSuccess: async () => { await refresh('study', 'duty', 'notices'); onClose(); } });
  return <Confirm open onOpenChange={(v) => { if (!v) onClose(); }} title={`${name} xin đăng ký học`} text={<><p>Học {inline(i)}</p>{i.note && <p className="text-mo">{i.note}</p>}</>} action="Duyệt" busy={send.isPending} error={send.error?.message} onConfirm={() => send.mutate('approve')}><Area label="Lời nhắn" hint="Bắt buộc khi từ chối" value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={300} /><Button kind="warn" className="self-start" disabled={send.isPending || !answer.trim()} onClick={() => send.mutate('reject')}>Từ chối đơn này</Button></Confirm>;
}
