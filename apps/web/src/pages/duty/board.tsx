import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { memo, useCallback, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { DutyBoard, DutyPostItem } from '@qlbs/contracts';
import { WEEKDAYS, addDays, daysBetween, dm, monday, weekday } from '@qlbs/rules';
import { Split, useWide } from '../../components/side.tsx';
import { Button, Failed, Loading, PageHeader, SearchBox, Segment, cx, when } from '../../components/ui.tsx';
import { meQuery } from '../../lib/api.ts';
import { boardQuery, dayName, indexBoard, liveQuery, today, weekTitle, type BoardIndex } from '../../lib/duty.ts';
import { matches } from '../../lib/nav.ts';
import { CellPanel } from './cell.tsx';
import { useDutyEdit, type Slot } from './edit.tsx';
import { NewWeek, StateTag, WeekActions } from './week-bar.tsx';

interface Drag { personId: number; roomId: number; day: string }
export function DutyBoardPage() {
  const me = useSuspenseQuery(meQuery).data!, { tuan } = useSearch({ from: '/khung/lich-kham' }), go = useNavigate(), wide = useWide('(min-width: 64rem)');
  const day = tuan ?? today(), { data: b, error, refetch, isPlaceholderData } = useQuery(boardQuery(day)), x = useMemo(() => (b ? indexBoard(b) : null), [b]);
  const [at, setAt] = useState<string | null>(null), [q, setQ] = useState(''), [gaps, setGaps] = useState(false), [closed, setClosed] = useState(false), [view, setView] = useState<'tuan' | 'nay'>('tuan'), [phoneDay, setPhoneDay] = useState(today());
  const { edit, busy, ui } = useDutyEdit(b, x), drag = useRef<Drag | null>(null), close = useCallback(() => setAt(null), []);
  const step = (n: number) => { setAt(null); void go({ to: '/lich-kham', search: { tuan: addDays(monday(day), n * 7) } }); };
  if (error && !b) return <><PageHeader title="Lịch khám" /><Failed error={error} retry={() => void refetch()} /></>;
  if (!b || !x) return <><PageHeader title="Lịch khám" /><Loading label="Đang tải lịch khám" /></>;

  const days = daysBetween(b.startDay, addDays(b.startDay, 6)), used = new Set(b.posts.map((p) => p.roomId)), thisWeek = monday(b.today) === b.startDay;
  const short = (p: DutyPostItem) => p.who.length < p.need;
  const rooms = b.rooms.filter((r) => (used.has(r.id) || closed) && (!gaps || b.posts.some((p) => p.roomId === r.id && short(p))) && (!q.trim() || matches(`${r.code} ${r.name}`, q) || b.posts.some((p) => p.roomId === r.id && p.who.some((w) => matches(x.person.get(w.id)?.name ?? '', q))))), idle = b.rooms.length - used.size;
  const [selRoom, selDay] = at ? [Number(at.split('|')[0]), at.split('|')[1]!] : [0, ''], room = x.room.get(selRoom);
  const onDrop = (roomId: number, d: string) => {
    const from = drag.current; drag.current = null; if (!from || (from.roomId === roomId && from.day === d)) return;
    const src = (x.cells.get(`${from.roomId}|${from.day}`) ?? []).filter((p) => p.who.some((w) => w.id === from.personId)), all = x.cells.get(`${roomId}|${d}`) ?? [], ids = new Set(src.map((p) => p.shiftId)), same = all.filter((p) => ids.has(p.shiftId)), to = (same.length ? same : all).filter((p) => !p.who.some((w) => w.id === from.personId)); if (!to.length) return;
    // Ô đích đã đủ và chỉ có một người: hiểu là đổi chỗ hai người cho nhau.
    const other = to.every((p) => !short(p) && p.who.length === 1 && p.who[0]!.id === to[0]!.who[0]!.id) ? to[0]!.who[0]!.id : 0, f = (l: DutyPostItem[], personId: number): Slot[] => l.map((p) => ({ postId: p.id, personId }));
    edit({ remove: [...f(src, from.personId), ...(other ? f(to, other) : [])], add: [...f(to, from.personId), ...(other ? f(src.filter((p) => !p.who.some((w) => w.id === other)), other) : [])] });
  };
  const board = !b.week ? <NewWeek key={b.startDay} b={b} /> : view === 'nay' ? <Live /> : wide
    ? <Grid b={b} x={x} rooms={rooms} days={days} at={at} q={q} onPick={setAt} drag={drag} onDrop={onDrop} />
    : <DayList b={b} x={x} rooms={rooms} days={days} day={days.includes(phoneDay) ? phoneDay : days[0]!} onDay={setPhoneDay} q={q} onPick={setAt} />;
  return (
    <>
      <PageHeader title={weekTitle(b.startDay)} note={b.week ? <span className="flex flex-wrap items-center gap-2"><StateTag week={b.week} />{b.week.state === 'OPEN' && !b.week.locked && <span>chốt lúc {when(b.week.lockAt)}</span>}</span> : undefined}>
        <div className="flex gap-1.5"><Button onClick={() => step(-1)} aria-label="Tuần trước" className="px-2.5"><ChevronLeft size={18} aria-hidden /></Button>{!thisWeek && <Button onClick={() => { setAt(null); void go({ to: '/lich-kham', search: {} }); }}>Tuần này</Button>}<Button onClick={() => step(1)} aria-label="Tuần sau" className="px-2.5"><ChevronRight size={18} aria-hidden /></Button></div>
        {b.week && <WeekActions b={b} me={me} onGone={() => setAt(null)} />}
      </PageHeader>
      {b.week && <div className="flex flex-wrap items-center gap-2">
        {thisWeek && b.week.state !== 'DRAFT' && <Segment label="Cách xem" value={view} onChange={setView} options={[{ id: 'tuan', label: 'Cả tuần' }, { id: 'nay', label: 'Hôm nay' }]} className="max-sm:w-auto" />}
        {view === 'tuan' && <><SearchBox value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm bác sĩ hoặc phòng" aria-label="Tìm bác sĩ hoặc phòng" className="w-full sm:w-64" />
          {b.week.missing > 0 && <button type="button" aria-pressed={gaps} onClick={() => setGaps(!gaps)} className={cx('min-h-11 rounded-md border px-3 lg:min-h-9', gaps ? 'border-canh bg-canh-nhat font-semibold text-canh' : 'border-dashed border-vien-o hover:bg-mat')}>{gaps ? 'Đang lọc ' : 'Còn '}{b.week.missing} ô chưa đủ người</button>}
          {b.canRun && idle > 0 && <Button kind="quiet" className="max-lg:hidden" onClick={() => setClosed(!closed)}>{closed ? 'Ẩn' : 'Hiện'} {idle} phòng chưa mở</Button>}
          <p className="text-mo max-sm:hidden lg:ml-auto">{used.size} phòng, {b.week.people} bác sĩ</p></>}
      </div>}
      <div className={cx(isPlaceholderData && 'opacity-60')}><Split title={room ? `${room.code}, ${dayName(selDay)}` : ''} note={room ? [room.name, room.location].filter(Boolean).join(', ') : ''} onClose={close} side={room && b.week && days.includes(selDay) ? <CellPanel key={at} b={b} x={x} me={me} roomId={selRoom} day={selDay} edit={edit} busy={busy} days={days} /> : null}>{board}</Split></div>
      {ui}
    </>
  );
}

type Room = DutyBoard['rooms'][number];
interface Line { key: string; codes: string[]; who: number[]; short: boolean; ids: number[] }
/** Các buổi có cùng người thì gộp thành một dòng cho dễ đọc. */
function lines(posts: DutyPostItem[], x: BoardIndex): Line[] {
  const l = posts.map((p) => ({ key: String(p.id), codes: [x.shift.get(p.shiftId)!.code], who: p.who.map((w) => w.id), short: p.who.length < p.need, ids: [p.id] })), a = l[0];
  return l.length > 1 && a && l.every((y) => y.who.length === a.who.length && y.who.every((w, i) => w === a.who[i])) ? [{ ...a, codes: l.flatMap((y) => y.codes), short: l.some((y) => y.short), ids: l.flatMap((y) => y.ids) }] : l;
}
function Lines({ posts, x, q, me, onDragStart }: { posts: DutyPostItem[]; x: BoardIndex; q: string; me?: number; onDragStart?: (e: DragEvent, id: number) => void }) {
  return <>{lines(posts, x).map((l) => (
    <span key={l.key} className="flex gap-1.5"><span className="min-w-7 shrink-0 pt-px font-hep text-sm whitespace-nowrap text-mo">{l.codes.join(' ')}</span>
      <span className="min-w-0 flex-1">{l.who.map((id) => { const u = x.person.get(id), hit = q.trim() && matches(u?.name ?? '', q), movable = onDragStart && u?.mine; return <span key={id} draggable={!!movable} onDragStart={movable ? (e) => onDragStart(e, id) : undefined} className={cx('block rounded-sm', movable && 'cursor-grab', hit ? 'bg-canh-nhat font-semibold text-canh' : id === me && 'font-semibold text-chinh-chu')}>{u?.name ?? 'Người đã xoá'}</span>; })}{l.short && <span className="block rounded-sm border border-dashed border-vien-o px-1.5 text-sm text-mo">{l.who.length ? 'thiếu người' : 'trống'}</span>}</span></span>))}</>;
}
const Cell = memo(function Cell({ posts, x, q, on, run, me, label, onPick, onDragStart, onDrop }: { posts: DutyPostItem[] | undefined; x: BoardIndex; q: string; on: boolean; run: boolean; me: number; label: string; onPick: () => void; onDragStart?: (e: DragEvent, id: number) => void; onDrop?: () => void }) {
  const [over, setOver] = useState(false);
  if (!posts && !run) return <span className="block h-full min-h-8 bg-mat2" />;
  // Dùng div vì Firefox không cho kéo phần tử nằm trong nút bấm.
  return <div role="button" tabIndex={0} data-o aria-label={label} aria-pressed={on} onClick={onPick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } }} onDragOver={onDrop && posts ? (e) => { e.preventDefault(); if (!over) setOver(true); } : undefined} onDragLeave={() => setOver(false)} onDrop={onDrop ? (e) => { e.preventDefault(); setOver(false); onDrop(); } : undefined}
    className={cx('group flex h-full min-h-8 w-full cursor-pointer flex-col px-1.5 py-1 text-left leading-5 outline-offset-[-2px]', on ? 'bg-chinh-nhat' : over ? 'bg-chinh-nhat/60' : posts ? 'hover:bg-mat2' : 'bg-mat2 hover:bg-chim')}>{posts ? <Lines posts={posts} x={x} q={q} me={me} onDragStart={onDragStart} /> : <Plus size={15} className="m-auto text-mo opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />}</div>;
});
function Grid({ b, x, rooms, days, at, q, onPick, drag, onDrop }: { b: DutyBoard; x: BoardIndex; rooms: Room[]; days: string[]; at: string | null; q: string; onPick: (k: string) => void; drag: React.RefObject<Drag | null>; onDrop: (roomId: number, day: string) => void }) {
  const me = useSuspenseQuery(meQuery).data!, closed = new Map(b.closed.map((c) => [c.day, c.name])), can = b.canArrange && (!b.week!.locked || b.canRun);
  const keys = (e: KeyboardEvent<HTMLTableElement>) => { const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; if (!d) return; const td = (e.target as HTMLElement).closest('td'), tr = td?.parentElement as HTMLTableRowElement | null; if (!td || !tr) return; const n = e.currentTarget.rows[tr.rowIndex + d[0]!]?.cells[td.cellIndex + d[1]!]?.querySelector<HTMLElement>('[data-o]'); if (n) { e.preventDefault(); n.focus(); } };
  return (
    <div className="khoi overflow-visible!"><table onKeyDown={keys} className="w-full table-fixed border-separate border-spacing-0">
      <thead><tr><th scope="col" className="sticky top-[6.75rem] z-10 w-16 rounded-tl-[0.6rem] border-b border-vien bg-mat px-2 py-1.5 text-left text-sm font-medium text-mo">Phòng</th>
        {days.map((d) => { const now = d === b.today; return <th key={d} scope="col" aria-current={now ? 'date' : undefined} className={cx('sticky top-[6.75rem] z-10 border-b border-l border-vien px-2 py-1.5 text-left last:rounded-tr-[0.6rem]', now ? 'border-b-2 border-b-chinh bg-chinh-nhat text-chinh-chu' : 'bg-mat')}><span className="font-semibold">{WEEKDAYS[weekday(d)]}</span> <span className={cx('font-hep', !now && 'text-mo')}>{dm(d)}</span>{closed.has(d) && <span className="block text-sm font-normal text-canh">{closed.get(d)}</span>}</th>; })}</tr></thead>
      <tbody>{rooms.map((r) => <tr key={r.id} className="h-px"><th scope="row" title={[r.name, r.location].filter(Boolean).join(', ')} className="border-b border-vien px-2 py-1 text-left align-top font-hep font-semibold">{r.code}</th>
        {days.map((d) => { const k = `${r.id}|${d}`, posts = x.cells.get(k); return <td key={d} className={cx('h-[inherit] border-b border-l border-vien p-0 align-top', d === b.today && 'bg-chinh-nhat/35', d < b.today && 'text-mo')}><Cell posts={posts} x={x} q={q} on={at === k} run={b.canRun} me={me.id} label={`${r.code} ${dayName(d)}`} onPick={() => onPick(k)} {...(can ? { onDragStart: (e: DragEvent, personId: number) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(personId)); drag.current = { personId, roomId: r.id, day: d }; }, onDrop: () => onDrop(r.id, d) } : {})} /></td>; })}</tr>)}</tbody>
    </table>{!rooms.length && <p className="p-6 text-center text-mo">Không có phòng nào khớp. Hãy bỏ bớt điều kiện lọc.</p>}</div>
  );
}
/** Điện thoại: mỗi lần một ngày, vuốt chọn ngày ở trên. */
function DayList({ b, x, rooms, days, day, onDay, q, onPick }: { b: DutyBoard; x: BoardIndex; rooms: Room[]; days: string[]; day: string; onDay: (d: string) => void; q: string; onPick: (k: string) => void }) {
  const me = useSuspenseQuery(meQuery).data!, list = rooms.filter((r) => x.cells.has(`${r.id}|${day}`) || b.canRun), closed = b.closed.find((c) => c.day === day);
  return (
    <div className="flex flex-col gap-3"><div role="group" aria-label="Chọn ngày" className="grid grid-cols-7 gap-1">{days.map((d) => { const n = b.posts.filter((p) => p.day === d && p.who.length < p.need).length; return <button key={d} type="button" aria-pressed={d === day} aria-label={`${dayName(d)}${n ? `, còn ${n} ô chưa đủ người` : ''}`} onClick={() => onDay(d)} className={cx('flex min-h-13 flex-col items-center justify-center rounded-md border', d === day ? 'border-chinh bg-chinh font-semibold text-white' : d === b.today ? 'border-chinh bg-mat text-chinh-chu' : 'border-vien bg-mat')}><span className="text-sm">{weekday(d) === 7 ? 'CN' : `T${weekday(d) + 1}`}</span><span className="font-hep">{d.slice(8)}</span><span aria-hidden className={cx('size-1 rounded-full', n ? 'bg-canh' : 'bg-transparent')} /></button>; })}</div>
      {closed && <p className="rounded-md bg-canh-nhat px-3.5 py-2.5 text-canh">Đóng cửa: {closed.name}</p>}
      <ul className="khoi">{list.map((r) => { const posts = x.cells.get(`${r.id}|${day}`); return <li key={r.id} className="border-b border-vien last:border-0"><button type="button" onClick={() => onPick(`${r.id}|${day}`)} className="flex min-h-13 w-full items-start gap-3 px-3.5 py-2.5 text-left"><span className="w-10 shrink-0 font-hep font-semibold">{r.code}</span><span className="min-w-0 flex-1">{posts ? <Lines posts={posts} x={x} q={q} me={me.id} /> : <span className="text-mo">Không mở</span>}</span><ChevronRight size={17} className="mt-0.5 shrink-0 text-mo" aria-hidden /></button></li>; })}{!list.length && <li className="p-6 text-center text-mo">Không có phòng nào.</li>}</ul></div>
  );
}
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
function Live() {
  const { data, error, refetch } = useQuery(liveQuery);
  if (error && !data) return <Failed error={error} retry={() => void refetch()} />; if (!data) return <Loading label="Đang tải tình hình hôm nay" />;
  const all = data.flatMap((r) => r.people), here = all.filter((p) => p.arrivedAt).length;
  return <div className="flex flex-col gap-3"><p><span className="font-semibold">{here}</span> trên {all.length} lượt đã nhận phòng.</p><ul className="khoi grid sm:grid-cols-2 xl:grid-cols-3">{data.map((r) => <li key={`${r.roomId}|${r.shift}`} className="-mr-px -mb-px flex gap-3 border-r border-b border-vien px-3.5 py-2.5"><span className="w-10 shrink-0 font-hep font-semibold">{r.room}</span><div className="min-w-0 flex-1"><p className="text-sm text-mo">{r.shift}, {r.start} đến {r.end}</p>{r.people.map((p) => <p key={p.id} className="flex justify-between gap-2"><span className={cx(p.away && 'text-gap')}>{p.name}{p.away && ', bảng công chấm vắng'}</span><span className={cx('text-sm whitespace-nowrap', p.arrivedAt ? 'text-tot' : 'text-mo')}>{p.arrivedAt ? `nhận ${hhmm(p.arrivedAt)}` : 'chưa nhận'}</span></p>)}{r.people.length < r.need && <p className="text-canh">Thiếu {r.need - r.people.length} người</p>}</div></li>)}</ul>{!data.length && <p className="text-mo">Hôm nay không có phòng nào mở.</p>}</div>;
}
