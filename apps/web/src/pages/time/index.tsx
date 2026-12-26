import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowLeft, ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { useState } from 'react';
import type { Me, TimeSheet } from '@qlbs/contracts';
import { addMonths, monthOf, today } from '@qlbs/rules';
import { useWide } from '../../components/side.tsx';
import { Button, Dock, Failed, Loading, PageHeader, SearchBox, Segment, cx, table, when } from '../../components/ui.tsx';
import { meQuery } from '../../lib/api.ts';
import { matches } from '../../lib/nav.ts';
import { awayFill, monthTitle, needsLook, num, sheetQuery, summary, timeUnitsQuery } from '../../lib/time.ts';
import { ExportMenu, MonthTag, SheetActions, useMonthAction } from './actions.tsx';
import { useTimeEdit } from './edit.tsx';
import { TimeGrid } from './grid.tsx';
import { PersonMonth, TimeDay } from './phone.tsx';
import { Sheet } from '../../components/sheet.tsx';

export function MonthStep({ month, onMonth }: { month: string; onMonth: (m: string) => void }) {
  const cur = monthOf(today());
  return <div className="flex gap-1.5"><Button onClick={() => onMonth(addMonths(month, -1))} aria-label="Tháng trước" className="px-2.5"><ChevronLeft size={18} aria-hidden /></Button>{month !== cur && <Button onClick={() => onMonth(cur)}>Tháng này</Button>}<Button onClick={() => onMonth(addMonths(month, 1))} aria-label="Tháng sau" className="px-2.5"><ChevronRight size={18} aria-hidden /></Button></div>;
}
export function TimePage() {
  const me = useSuspenseQuery(meQuery).data!, { thang, donvi } = useSearch({ from: '/khung/cham-cong' }), go = useNavigate(), month = thang ?? monthOf(today()), { data: units, error, refetch, isPlaceholderData } = useQuery(timeUnitsQuery(month)), only = units?.length === 1 ? units[0]!.id : 0, unitId = donvi ?? only;
  const to = (v: { thang?: string; donvi?: number }) => void go({ to: '/cham-cong', search: { ...(v.thang && v.thang !== monthOf(today()) ? { thang: v.thang } : {}), ...(v.donvi ? { donvi: v.donvi } : {}) } });
  if (unitId) return <Unit key={`${unitId}|${month}`} me={me} unitId={unitId} month={month} units={units ?? []} onMonth={(m) => to({ thang: m, donvi })} onUnit={(u) => to({ thang: month, donvi: u })} many={!only} />;
  if (error && !units) return <><PageHeader title="Chấm công" /><Failed error={error} retry={() => void refetch()} /></>;
  return <><PageHeader title={`Chấm công ${monthTitle(month).toLowerCase()}`}><MonthStep month={month} onMonth={(m) => to({ thang: m })} /></PageHeader>{!units ? <Loading label="Đang tải tình hình chấm công" /> : <div className={cx('flex min-h-0 flex-1 flex-col gap-3', isPlaceholderData && 'opacity-60')}><Overview key={month} units={units} month={month} me={me} onUnit={(u) => to({ thang: month, donvi: u })} /></div>}</>;
}
function Overview({ units, month, me, onUnit }: { units: import('@qlbs/contracts').TimeUnit[]; month: string; me: Me; onUnit: (id: number) => void }) {
  const [q, setQ] = useState(''), [show, setShow] = useState<'all' | 'OPEN' | 'SENT' | 'LOCKED'>('all'), [pick, setPick] = useState<Set<number>>(new Set()), setup = me.access['time.setup'] !== undefined, { start, ui } = useMonthAction(month, [...pick]);
  const list = units.filter((u) => (show === 'all' || u.state === show) && (!q.trim() || matches(u.name, q))), n = (s: string) => units.filter((u) => u.state === s).length, all = list.length > 0 && list.every((u) => pick.has(u.id)), flip = (id: number) => setPick((o) => { const s = new Set(o); if (!s.delete(id)) s.add(id); return s; });
  if (!units.length) return <p className="khoi p-8 text-center text-mo">Bạn chưa được giao xem bảng công của đơn vị nào.</p>;
  return <>
    <div className="flex flex-wrap items-center gap-2"><Segment label="Trạng thái" value={show} onChange={setShow} options={[{ id: 'all', label: `Tất cả ${units.length}` }, { id: 'OPEN', label: `Đang chấm ${n('OPEN')}` }, { id: 'SENT', label: `Đã nộp ${n('SENT')}` }, { id: 'LOCKED', label: `Đã khoá ${n('LOCKED')}` }]} /><SearchBox value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm đơn vị" aria-label="Tìm đơn vị" className="w-full sm:w-64" /></div>
    <div className="khoi"><table className={table}><thead><tr><th className="w-10 pr-0! max-sm:hidden"><input type="checkbox" aria-label="Chọn tất cả" checked={all} onChange={() => setPick(all ? new Set() : new Set(list.map((u) => u.id)))} className="size-[1.125rem] align-middle accent-chinh" /></th><th>Đơn vị</th><th className="text-right!">Người có ký hiệu</th><th className="max-md:hidden">Lần chấm gần nhất</th><th className="w-32">Trạng thái</th></tr></thead>
      <tbody>{list.map((u) => <tr key={u.id} onClick={() => onUnit(u.id)} className={cx('cursor-pointer hover:bg-mat2', pick.has(u.id) && 'bg-chinh-nhat hover:bg-chinh-nhat')}><td className="pr-0! max-sm:hidden" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Chọn ${u.name}`} checked={pick.has(u.id)} onChange={() => flip(u.id)} className="size-[1.125rem] align-middle accent-chinh" /></td><td><button type="button" className="min-h-9 text-left font-medium lg:min-h-0">{u.name}</button></td><td className={cx('text-right whitespace-nowrap', !u.marked && u.people > 0 && 'text-canh')}>{u.marked ? `${u.marked} trên ${u.people}` : u.people ? `chưa chấm, ${u.people} người` : ''}</td><td className="text-mo max-md:hidden">{u.lastAt ? `${when(u.lastAt)}${u.lastBy ? `, ${u.lastBy}` : ''}` : ''}</td><td><MonthTag state={u.state} /></td></tr>)}</tbody></table>{!list.length && <p className="p-8 text-center text-mo">Không có đơn vị nào khớp.</p>}</div>
    {pick.size > 0 && <Dock title={`${pick.size} đơn vị`} note={monthTitle(month)} onClose={() => setPick(new Set())}><div className="text-chu"><ExportMenu month={month} unitIds={[...pick]} me={me} /></div>{setup && <Button kind="dock" onClick={() => start('lock')}><Lock size={17} aria-hidden />Khoá các bảng này</Button>}</Dock>}{ui}
  </>;
}
function Unit({ me, unitId, month, units, onMonth, onUnit, many }: { me: Me; unitId: number; month: string; units: import('@qlbs/contracts').TimeUnit[]; onMonth: (m: string) => void; onUnit: (id?: number) => void; many: boolean }) {
  const wide = useWide('(min-width: 64rem)'), { data: x, error, refetch } = useQuery(sheetQuery(unitId, month)), edit = useTimeEdit(x), [q, setQ] = useState(''), [look, setLook] = useState(false), [view, setView] = useState<'ngay' | 'tong'>('ngay');
  const head = (note?: React.ReactNode, more?: React.ReactNode) => <PageHeader title={`${x?.unit.name ?? units.find((u) => u.id === unitId)?.name ?? 'Bảng công'}, ${monthTitle(month).toLowerCase()}`} note={note}><MonthStep month={month} onMonth={onMonth} />{more}</PageHeader>;
  if (error && !x) return <>{head()}<Failed error={error} retry={() => void refetch()} /></>; if (!x) return <>{head()}<Loading label="Đang tải bảng công" /></>;
  const rows = x.rows.filter((r) => (!look || needsLook(r)) && (!q.trim() || matches(`${r.name} ${r.staffCode} ${r.title}`, q))), bad = x.rows.filter(needsLook).length, fill = x.canEdit ? awayFill(x) : [];
  return (
    <>
      {head(<span className="flex flex-wrap items-center gap-2"><MonthTag state={x.state} />{x.stateAt && x.state !== 'OPEN' && <span>{x.stateBy}, {when(x.stateAt)}</span>}{x.state === 'OPEN' && x.stateNote && <span className="text-canh">Trả lại: {x.stateNote}</span>}</span>, <SheetActions x={x} me={me} />)}
      <div className="flex flex-wrap items-center gap-2">
        {many && <Button kind="quiet" onClick={() => onUnit()} className="px-2.5"><ArrowLeft size={17} aria-hidden />Các đơn vị</Button>}
        <SearchBox value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm người" aria-label="Tìm người" className="min-w-0 flex-1 sm:w-60 sm:flex-none" />
        {!wide && <Segment label="Cách xem" value={view} onChange={setView} options={[{ id: 'ngay', label: 'Theo ngày' }, { id: 'tong', label: 'Theo người' }]} />}
        {bad > 0 && <button type="button" aria-pressed={look} onClick={() => setLook(!look)} className={cx('min-h-11 rounded-md border px-3 lg:min-h-9', look ? 'border-canh bg-canh-nhat font-semibold text-canh' : 'border-dashed border-vien-o hover:bg-mat')}>{bad} người cần xem lại</button>}
        {fill.length > 0 && <Button onClick={() => edit.marks(fill.map((f) => ({ personId: f.personId, day: f.day, codes: [f.code] })), `Đã điền ${fill.length} ngày từ phần vắng mặt`)}>Điền {fill.length} ngày đã khai vắng</Button>}
        <p role="status" className="text-sm text-mo lg:ml-auto">{edit.failed ? 'Chưa lưu được, kiểm tra mạng' : edit.saving ? 'Đang lưu' : edit.canUndo ? 'Đã lưu' : ''}</p>
      </div>
      {!x.rows.length ? <p className="khoi p-8 text-center text-mo">Đơn vị này chưa có ai trong {monthTitle(month).toLowerCase()}.</p> : wide ? <TimeGrid x={x} rows={rows} edit={edit} /> : view === 'ngay' ? <TimeDay x={x} rows={rows} edit={edit} /> : <PeopleList x={x} rows={rows} />}
      {edit.ui}
    </>
  );
}
function PeopleList({ x, rows }: { x: TimeSheet; rows: TimeSheet['rows'] }) {
  const [open, setOpen] = useState<number | null>(null), row = rows.find((r) => r.id === open), first = summary(x).columns.filter((c) => c.id > 0 && c.kind === 'FORMULA')[0];
  return <><ul className="khoi">{rows.map((r) => <li key={r.id} className="border-b border-vien last:border-0"><button type="button" onClick={() => setOpen(r.id)} className="flex min-h-13 w-full items-center gap-3 px-3.5 py-2 text-left"><span className="min-w-0 flex-1"><span className="block font-medium">{r.name}</span><span className={cx('block truncate text-sm', needsLook(r) ? 'text-canh' : 'text-mo')}>{needsLook(r) ? (r.warnings[0] ?? Object.values(r.problems)[0]) : r.title}</span></span>{first && <span className="shrink-0 text-right"><span className="block font-semibold">{num(r.values[first.key]) || '0'}</span><span className="block max-w-24 truncate text-xs text-mo">{first.name}</span></span>}<ChevronRight size={17} className="shrink-0 text-mo" aria-hidden /></button></li>)}{!rows.length && <li className="p-6 text-center text-mo">Không có ai khớp.</li>}</ul>
    {row && <Sheet title={row.name} note={monthTitle(x.month)} open onClose={() => setOpen(null)}><div className="min-h-0 flex-1 overflow-y-auto p-4"><PersonMonth days={x.days} row={row} codes={x.codes} columns={x.columns} today={x.today} /></div></Sheet>}</>;
}
