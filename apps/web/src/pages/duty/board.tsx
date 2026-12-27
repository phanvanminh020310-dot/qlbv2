import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { memo, useCallback, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { DutyBoard, DutyPostItem } from '@qlbs/contracts';
import { WEEKDAYS, addDays, daysBetween, dm, monday, weekday, type SessionRow } from '@qlbs/rules';
import { Split, useWide } from '../../components/side.tsx';
import { Button, Failed, Loading, PageHeader, SearchBox, Segment, cx, when } from '../../components/ui.tsx';
import { meQuery } from '../../lib/api.ts';
import { boardQuery, dayName, indexBoard, liveQuery, today, weekTitle, type BoardIndex } from '../../lib/duty.ts';
import { matches } from '../../lib/nav.ts';
import { CellPanel } from './cell.tsx';
import { useDutyEdit, type Slot } from './edit.tsx';
import { NewWeek, StateTag, WeekActions } from './week-bar.tsx';

interface Drag { personId: number; roomId: number; day: string; posts: DutyPostItem[] }
/** Chọn một ô; `hit` là các ca nằm trong ô vừa bấm, bỏ trống khi bấm cả phòng (điện thoại). */
type Pick = (roomId: number, day: string, hit?: DutyPostItem[]) => void;
export function DutyBoardPage() {
  const me = useSuspenseQuery(meQuery).data!, { tuan } = useSearch({ from: '/khung/lich-kham' }), go = useNavigate(), wide = useWide('(min-width: 64rem)');
  const day = tuan ?? today(), { data: b, error, refetch, isPlaceholderData } = useQuery(boardQuery(day)), x = useMemo(() => (b ? indexBoard(b) : null), [b]);
  const [at, setAt] = useState<string | null>(null), [part, setPart] = useState(0), [q, setQ] = useState(''), [gaps, setGaps] = useState(false), [closed, setClosed] = useState(false), [view, setView] = useState<'tuan' | 'nay'>('tuan'), [phoneDay, setPhoneDay] = useState(today());
  const { edit, busy, ui } = useDutyEdit(b, x), drag = useRef<Drag | null>(null), close = useCallback(() => setAt(null), []);
  const step = (n: number) => { setAt(null); void go({ to: '/lich-kham', search: { tuan: addDays(monday(day), n * 7) } }); };
  if (error && !b) return <><PageHeader title="Lịch khám" /><Failed error={error} retry={() => void refetch()} /></>;
  if (!b || !x) return <><PageHeader title="Lịch khám" /><Loading label="Đang tải lịch khám" /></>;

  const days = daysBetween(b.startDay, addDays(b.startDay, 6)), used = new Set(b.posts.map((p) => p.roomId)), thisWeek = monday(b.today) === b.startDay;
  const short = (p: DutyPostItem) => p.who.length < p.need;
  const rooms = b.rooms.filter((r) => (used.has(r.id) || closed) && (!gaps || b.posts.some((p) => p.roomId === r.id && short(p))) && (!q.trim() || matches(`${r.code} ${r.name}`, q) || b.posts.some((p) => p.roomId === r.id && p.who.some((w) => matches(x.person.get(w.id)?.name ?? '', q))))), idle = b.rooms.length - used.size;
  const [selRoom, selDay] = at ? [Number(at.split('|')[0]), at.split('|')[1]!] : [0, ''], room = x.room.get(selRoom);
  // Hai buổi đang cùng người (hoặc cùng trống) thì xếp cho cả ngày; đang khác nhau thì chỉ đụng tới buổi vừa bấm, hoặc buổi còn thiếu.
  const pick: Pick = (roomId, d, hit = []) => { const k = `${roomId}|${d}`, all = x.cells.get(k) ?? [], who = (p: DutyPostItem) => p.who.map((w) => w.id).sort().join(), alike = all.every((p) => who(p) === who(all[0]!)), one = hit.length === 1 ? hit : all.filter(short); setAt(k); setPart(!alike && one.length === 1 ? one[0]!.id : 0); };
  /** Kéo ô nào thì chuyển đúng ô đó. Ca cả ngày không tách buổi được nên khi dính tới nó thì tính trọn ngày. */
  const onDrop = (roomId: number, d: string, hit: DutyPostItem[]) => {
    const from = drag.current; drag.current = null; if (!from) return;
    const whole = [...from.posts, ...hit].some((p) => x.shift.get(p.shiftId)!.span === 'WHOLE'), has = (p: DutyPostItem) => p.who.some((w) => w.id === from.personId);
    const src = (whole ? x.cells.get(`${from.roomId}|${from.day}`) ?? [] : from.posts).filter(has), to = (whole ? x.cells.get(`${roomId}|${d}`) ?? [] : hit).filter((p) => !has(p)); if (!to.length) return;
    // Ô đích đã đủ và chỉ có một người: hiểu là đổi chỗ hai người cho nhau.
    const other = to.every((p) => !short(p) && p.who.length === 1 && p.who[0]!.id === to[0]!.who[0]!.id) ? to[0]!.who[0]!.id : 0, f = (l: DutyPostItem[], personId: number): Slot[] => l.map((p) => ({ postId: p.id, personId }));
    edit({ remove: [...f(src, from.personId), ...(other ? f(to, other) : [])], add: [...f(to, from.personId), ...(other ? f(src.filter((p) => !p.who.some((w) => w.id === other)), other) : [])] });
  };
  const board = !b.week ? <NewWeek key={b.startDay} b={b} /> : view === 'nay' ? <Live /> : wide
    ? <Grid b={b} x={x} rooms={rooms} days={days} at={at} part={part} q={q} onPick={pick} drag={drag} onDrop={onDrop} />
    : <DayList b={b} x={x} rooms={rooms} days={days} day={days.includes(phoneDay) ? phoneDay : days[0]!} onDay={setPhoneDay} q={q} onPick={pick} />;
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
      <div className={cx(isPlaceholderData && 'opacity-60')}><Split title={room ? `${room.code}, ${dayName(selDay)}` : ''} note={room ? [room.name, room.location].filter(Boolean).join(', ') : ''} onClose={close} side={room && b.week && days.includes(selDay) ? <CellPanel key={at} b={b} x={x} me={me} part={part} setPart={setPart} roomId={selRoom} day={selDay} edit={edit} busy={busy} days={days} /> : null}>{board}</Split></div>
      {ui}
    </>
  );
}

type Room = DutyBoard['rooms'][number];
/** Các ô của một phòng trong một ngày, mỗi dòng buổi một ô; null là ô đã gộp vào ô cả ngày phía trên. */
function slots(rows: SessionRow[], posts: DutyPostItem[], x: BoardIndex): ({ posts: DutyPostItem[]; span: number } | null)[] {
  const whole = (p: DutyPostItem) => x.shift.get(p.shiftId)!.span === 'WHOLE', n = rows.filter((r) => r.whole).length, day = posts.filter((p) => whole(p) || rows.some((r) => r.whole && r.shift.id === p.shiftId)), join = n > 1 && day.every(whole);
  return rows.map((r, i) => (!r.whole ? { posts: posts.filter((p) => p.shiftId === r.shift.id), span: 1 } : !join ? { posts: day.filter((p) => p.shiftId === r.shift.id || whole(p)), span: 1 } : i ? null : { posts: day, span: n }));
}
function Names({ post, x, q, me, onDragStart }: { post: DutyPostItem; x: BoardIndex; q: string; me?: number; onDragStart?: (e: DragEvent, id: number) => void }) {
  return <>{post.who.map(({ id }) => { const u = x.person.get(id), hit = q.trim() && matches(u?.name ?? '', q), movable = onDragStart && u?.mine; return <span key={id} draggable={!!movable} onDragStart={movable ? (e) => onDragStart(e, id) : undefined} className={cx('block rounded-sm', movable && 'cursor-grab', hit ? 'bg-canh-nhat font-semibold text-canh' : id === me && 'font-semibold text-chinh-chu')}>{u?.name ?? 'Người đã xoá'}</span>; })}{post.who.length < post.need && <span className="block rounded-sm border border-dashed border-vien-o px-1.5 text-sm text-mo">{post.who.length ? 'thiếu người' : 'trống'}</span>}</>;
}
const Cell = memo(function Cell({ posts, x, q, on, run, me, label, spot, onPick, onDragStart, onDrop }: { posts: DutyPostItem[]; x: BoardIndex; q: string; on: boolean; run: boolean; me: number; label: string; spot: [number, number]; onPick: () => void; onDragStart?: (e: DragEvent, id: number) => void; onDrop?: () => void }) {
  const [over, setOver] = useState(false), open = posts.length > 0;
  if (!open && !run) return <span className="block h-full min-h-7.5 bg-mat2" />;
  // Dùng div vì Firefox không cho kéo phần tử nằm trong nút bấm.
  return <div role="button" tabIndex={0} data-o={spot.join('-')} aria-label={label} aria-pressed={on} onClick={onPick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } }} onDragOver={onDrop && open ? (e) => { e.preventDefault(); if (!over) setOver(true); } : undefined} onDragLeave={() => setOver(false)} onDrop={onDrop ? (e) => { e.preventDefault(); setOver(false); onDrop(); } : undefined}
    className={cx('group flex h-full min-h-7.5 w-full cursor-pointer flex-col justify-center px-1.5 py-1 text-center leading-5 outline-offset-[-2px]', on ? 'bg-chinh-nhat' : over ? 'bg-chinh-nhat/60' : open ? 'hover:bg-mat2' : 'bg-mat2 hover:bg-chim')}>{open ? posts.map((p) => <Names key={p.id} post={p} x={x} q={q} me={me} onDragStart={onDragStart} />) : <Plus size={15} className="m-auto text-mo opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />}</div>;
});
/** Cả tuần trên máy tính: mỗi phòng chia dòng theo buổi, cột Buổi đứng ngay sau cột Phòng như bản in. */
function Grid({ b, x, rooms, days, at, part, q, onPick, drag, onDrop }: { b: DutyBoard; x: BoardIndex; rooms: Room[]; days: string[]; at: string | null; part: number; q: string; onPick: Pick; drag: React.RefObject<Drag | null>; onDrop: (roomId: number, day: string, posts: DutyPostItem[]) => void }) {
  const me = useSuspenseQuery(meQuery).data!, closed = new Map(b.closed.map((c) => [c.day, c.name])), can = b.canArrange && (!b.week!.locked || b.canRun);
  // Phím mũi tên đi theo dòng và ngày. Gặp ô gộp cả ngày: đi dọc thì bước tiếp qua, đi ngang thì tìm lên dòng đầu của ô gộp.
  const keys = (e: KeyboardEvent<HTMLTableElement>) => { const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key], from = (e.target as HTMLElement).dataset.o?.split('-').map(Number); if (!d || !from) return; e.preventDefault(); for (let i = 0; i < 4; i++) { const n = e.currentTarget.querySelector<HTMLElement>(`[data-o="${from[0]! + d[0]! * (i + 1) - (d[1] ? i : 0)}-${from[1]! + d[1]!}"]`); if (n) { n.focus(); return; } } };
  const head = 'sticky top-[6.75rem] z-10 border-b border-vien bg-mat px-1 py-1.5 text-center text-sm font-medium text-mo'; let line = 0;
  return (
    <div className="khoi overflow-visible!"><table onKeyDown={keys} className="w-full table-fixed border-separate border-spacing-0">
      <thead><tr><th scope="col" className={cx(head, 'w-14 rounded-tl-[0.6rem]')}>Phòng</th><th scope="col" className={cx(head, 'w-12 border-l')}>Buổi</th>
        {days.map((d) => { const now = d === b.today; return <th key={d} scope="col" aria-current={now ? 'date' : undefined} className={cx('sticky top-[6.75rem] z-10 border-b border-l border-vien px-2 py-1.5 text-center last:rounded-tr-[0.6rem]', now ? 'border-b-2 border-b-chinh bg-chinh-nhat text-chinh-chu' : 'bg-mat')}><span className="font-semibold">{WEEKDAYS[weekday(d)]}</span> <span className={cx('font-hep', !now && 'text-mo')}>{dm(d)}</span>{closed.has(d) && <span className="block text-sm font-normal text-canh">{closed.get(d)}</span>}</th>; })}</tr></thead>
      {rooms.map((r) => { const rows = x.rows(r.id), first = line, cols = days.map((d) => slots(rows, x.cells.get(`${r.id}|${d}`) ?? [], x)), foot = (last: boolean) => (last ? 'border-b border-b-vien-o/55' : 'border-b border-b-vien'); line += rows.length; return (
        <tbody key={r.id}>{rows.map((s, i) => <tr key={s.shift.id} className="h-px">
          {i === 0 && <th scope="rowgroup" rowSpan={rows.length} title={[r.name, r.location].filter(Boolean).join(', ')} className={cx('px-1 text-center align-middle font-hep font-semibold', foot(true))}>{r.code}</th>}
          <th scope="row" title={`${s.shift.name}, từ ${s.shift.startTime}`} className={cx('h-7.5 border-l border-l-vien px-1 text-center align-middle font-hep font-medium text-mo', foot(i === rows.length - 1))}>{s.shift.code}</th>
          {days.map((d, c) => { const o = cols[c]![i]; if (!o) return null; const k = `${r.id}|${d}`; return <td key={d} rowSpan={o.span} className={cx('h-[inherit] border-l border-l-vien p-0 align-top', foot(i + o.span === rows.length), d === b.today && 'bg-chinh-nhat/35', d < b.today && 'text-mo')}><Cell posts={o.posts} x={x} q={q} on={at === k && (!part || o.posts.some((p) => p.id === part))} run={b.canRun} me={me.id} spot={[first + i, c]} label={`${r.code}, ${o.span > 1 ? 'cả ngày' : s.shift.name.toLowerCase()}, ${dayName(d)}`} onPick={() => onPick(r.id, d, o.posts)} {...(can ? { onDragStart: (e: DragEvent, personId: number) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(personId)); drag.current = { personId, roomId: r.id, day: d, posts: o.posts }; }, onDrop: () => onDrop(r.id, d, o.posts) } : {})} /></td>; })}</tr>)}</tbody>); })}
    </table>{!rooms.length && <p className="p-6 text-center text-mo">Không có phòng nào khớp. Hãy bỏ bớt điều kiện lọc.</p>}</div>
  );
}
/** Điện thoại: mỗi lần một ngày, vuốt chọn ngày ở trên. */
function DayList({ b, x, rooms, days, day, onDay, q, onPick }: { b: DutyBoard; x: BoardIndex; rooms: Room[]; days: string[]; day: string; onDay: (d: string) => void; q: string; onPick: Pick }) {
  const me = useSuspenseQuery(meQuery).data!, list = rooms.filter((r) => x.cells.has(`${r.id}|${day}`) || b.canRun), closed = b.closed.find((c) => c.day === day);
  return (
    <div className="flex flex-col gap-3"><div role="group" aria-label="Chọn ngày" className="grid grid-cols-7 gap-1">{days.map((d) => { const n = b.posts.filter((p) => p.day === d && p.who.length < p.need).length; return <button key={d} type="button" aria-pressed={d === day} aria-label={`${dayName(d)}${n ? `, còn ${n} ô chưa đủ người` : ''}`} onClick={() => onDay(d)} className={cx('flex min-h-13 flex-col items-center justify-center rounded-md border', d === day ? 'border-chinh bg-chinh font-semibold text-white' : d === b.today ? 'border-chinh bg-mat text-chinh-chu' : 'border-vien bg-mat')}><span className="text-sm">{weekday(d) === 7 ? 'CN' : `T${weekday(d) + 1}`}</span><span className="font-hep">{d.slice(8)}</span><span aria-hidden className={cx('size-1 rounded-full', n ? 'bg-canh' : 'bg-transparent')} /></button>; })}</div>
      {closed && <p className="rounded-md bg-canh-nhat px-3.5 py-2.5 text-canh">Đóng cửa: {closed.name}</p>}
      <ul className="khoi"><li aria-hidden className="flex gap-3 border-b border-vien px-3.5 py-1.5 text-sm font-medium text-mo"><span className="w-10 shrink-0">Phòng</span><span className="w-6 shrink-0 text-center">Buổi</span><span>Bác sĩ</span></li>{list.map((r) => { const posts = x.cells.get(`${r.id}|${day}`); return <li key={r.id} className="border-b border-vien last:border-0"><button type="button" onClick={() => onPick(r.id, day)} className="flex min-h-13 w-full items-center gap-3 px-3.5 py-2 text-left"><span className="w-10 shrink-0 font-hep font-semibold">{r.code}</span><span className="min-w-0 flex-1">{posts ? posts.map((p) => <span key={p.id} className="flex items-start gap-3 border-t border-vien py-1 first:border-0"><span className="w-6 shrink-0 text-center font-hep font-medium text-mo">{x.shift.get(p.shiftId)!.code}</span><span className="min-w-0 flex-1"><Names post={p} x={x} q={q} me={me.id} /></span></span>) : <span className="text-mo">Không mở</span>}</span><ChevronRight size={17} className="shrink-0 text-mo" aria-hidden /></button></li>; })}{!list.length && <li className="p-6 text-center text-mo">Không có phòng nào.</li>}</ul></div>
  );
}
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
function Live() {
  const { data, error, refetch } = useQuery(liveQuery);
  if (error && !data) return <Failed error={error} retry={() => void refetch()} />; if (!data) return <Loading label="Đang tải tình hình hôm nay" />;
  const all = data.flatMap((r) => r.people), here = all.filter((p) => p.arrivedAt).length;
  return <div className="flex flex-col gap-3"><p><span className="font-semibold">{here}</span> trên {all.length} lượt đã nhận phòng.</p><ul className="khoi grid sm:grid-cols-2 xl:grid-cols-3">{data.map((r) => <li key={`${r.roomId}|${r.shift}`} className="-mr-px -mb-px flex gap-3 border-r border-b border-vien px-3.5 py-2.5"><span className="w-10 shrink-0 font-hep font-semibold">{r.room}</span><div className="min-w-0 flex-1"><p className="text-sm text-mo">{r.shift}, {r.start} đến {r.end}</p>{r.people.map((p) => <p key={p.id} className="flex justify-between gap-2"><span className={cx(p.away && 'text-gap')}>{p.name}{p.away && ', bảng công chấm vắng'}</span><span className={cx('text-sm whitespace-nowrap', p.arrivedAt ? 'text-tot' : 'text-mo')}>{p.arrivedAt ? `nhận ${hhmm(p.arrivedAt)}` : 'chưa nhận'}</span></p>)}{r.people.length < r.need && <p className="text-canh">Thiếu {r.need - r.people.length} người</p>}</div></li>)}</ul>{!data.length && <p className="text-mo">Hôm nay không có phòng nào mở.</p>}</div>;
}
