import { ChevronRight, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { TimeCodeItem, TimeColumnItem, TimeRow, TimeSheet } from '@qlbs/contracts';
import { dm, weekday } from '@qlbs/rules';
import { Sheet } from '../../components/sheet.tsx';
import { Button, Field, cx } from '../../components/ui.tsx';
import { D2, codeTint, dayName, needsLook, num, summary } from '../../lib/time.ts';
import type { TimeEdit } from './edit.tsx';
import { mayEdit } from './grid.tsx';

export const AWAY = { LEAVE: 'Nghỉ phép', SICK: 'Ốm', STUDY: 'Đi học', TRIP: 'Công tác', OTHER: 'Vắng' };
const CodeTag = ({ codes, by }: { codes: string[]; by: Map<string, TimeCodeItem> }) => <span className="flex gap-1">{codes.map((c) => <span key={c} className="grid min-h-8 min-w-9 place-items-center rounded px-1.5 font-hep font-semibold" style={codeTint(by.get(c), 28)}>{c}</span>)}</span>;

/** Điện thoại: mỗi lần một ngày. Chọn sẵn một ký hiệu rồi chạm vào từng người, hoặc chạm vào người để chọn. */
export function TimeDay({ x, rows, edit }: { x: TimeSheet; rows: TimeRow[]; edit: TimeEdit }) {
  const [at, setAt] = useState(() => (x.days.some((d) => d.day === x.today) ? x.today : x.days[0]!.day)), [open, setOpen] = useState<number | null>(null), strip = useRef<HTMLDivElement>(null), by = new Map(x.codes.map((c) => [c.code, c])), day = x.days.find((d) => d.day === at) ?? x.days[0]!, row = rows.find((r) => r.id === open);
  useEffect(() => { const s = strip.current, el = s?.querySelector<HTMLElement>('[aria-pressed="true"]'); if (s && el) s.scrollLeft = el.offsetLeft - s.clientWidth / 2 + el.offsetWidth / 2; }, [at]);
  const marked = rows.filter((r) => r.marks[day.day]).length;
  return (
    <div className="flex flex-col gap-3">
      <div ref={strip} role="group" aria-label="Chọn ngày" className="cuon-an relative -mx-3 flex gap-1 overflow-x-auto px-3">{x.days.map((d) => <button key={d.day} type="button" aria-pressed={d.day === day.day} aria-label={dayName(d.day)} onClick={() => setAt(d.day)} className={cx('flex min-h-13 w-12 shrink-0 flex-col items-center justify-center rounded-md border', d.day === day.day ? 'border-chinh bg-chinh font-semibold text-white' : d.day === x.today ? 'border-chinh bg-mat text-chinh-chu' : d.type === 'HOLIDAY' ? 'border-vien bg-canh-nhat text-canh' : d.type === 'WEEKEND' ? 'border-vien bg-chim' : 'border-vien bg-mat')}><span className="text-sm">{D2[weekday(d.day)]}</span><span className="font-hep">{Number(d.day.slice(8))}</span></button>)}</div>
      <p className="text-mo">{dayName(day.day)}{day.name && `, ${day.name}`}. {marked ? `${marked} người có ký hiệu` : 'Chưa ai có ký hiệu'}{day.locked && ', đã khoá'}.</p>
      <ul className="khoi">{rows.map((r) => { const m = r.marks[day.day], away = r.away[day.day]; return <li key={r.id} className="border-b border-vien last:border-0"><button type="button" onClick={() => setOpen(r.id)} className="flex min-h-13 w-full items-center gap-3 px-3.5 py-2 text-left"><span className="min-w-0 flex-1"><span className="flex items-center gap-1.5 font-medium">{r.name}{needsLook(r) && <TriangleAlert size={15} className="shrink-0 text-canh" aria-label="Cần xem lại" />}</span><span className="block truncate text-sm text-mo">{r.notes[day.day] ?? r.title}</span></span>{m ? <CodeTag codes={m} by={by} /> : away ? <span className="rounded border border-dashed border-vien-o px-2 text-sm text-mo">{AWAY[away.kind]}</span> : null}<ChevronRight size={17} className="shrink-0 text-mo" aria-hidden /></button></li>; })}{!rows.length && <li className="p-6 text-center text-mo">Không có ai khớp.</li>}</ul>
      {row && <Sheet title={row.name} note={`${dayName(day.day)}${day.name ? `, ${day.name}` : ''}`} open onClose={() => setOpen(null)}><PersonDay key={`${row.id}|${day.day}`} x={x} row={row} day={day} edit={edit} by={by} onDay={setAt} /></Sheet>}
    </div>
  );
}
function PersonDay({ x, row, day, edit, by, onDay }: { x: TimeSheet; row: TimeRow; day: TimeSheet['days'][number]; edit: TimeEdit; by: Map<string, TimeCodeItem>; onDay: (d: string) => void }) {
  const cur = row.marks[day.day] ?? [], ok = mayEdit(x, row, day), [note, setNote] = useState(row.notes[day.day] ?? ''), rest = row.rest[day.day], away = row.away[day.day];
  const tap = (c: string) => edit.marks([{ personId: row.id, day: day.day, codes: cur.includes(c) ? cur.filter((y) => y !== c) : [...cur, c] }]);
  return <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
    {!ok && <p className="rounded-md bg-chim px-3.5 py-2.5">{x.canEdit ? (day.locked ? 'Ngày này đã khoá.' : 'Người này chưa thuộc đơn vị vào ngày này.') : 'Bảng này chỉ để xem.'}</p>}
    {away && <p>Đã khai vắng mặt: {AWAY[away.kind].toLowerCase()}{away.half ? ' nửa ngày' : ''}{away.note && ` (${away.note})`}.</p>}{rest && <p className="text-mo">Còn nghỉ bù được, trừ vào ca trực ngày {dm(rest)}.</p>}
    <div role="group" aria-label="Ký hiệu" className="grid grid-cols-2 gap-1.5">{x.codes.filter((c) => c.active || cur.includes(c.code)).map((c) => <button key={c.id} type="button" disabled={!ok} aria-pressed={cur.includes(c.code)} onClick={() => tap(c.code)} className={cx('flex min-h-12 items-center gap-2.5 rounded-md border px-2.5 text-left disabled:opacity-60', cur.includes(c.code) ? 'border-chinh bg-chinh-nhat' : 'border-vien')}><span className="grid min-h-7 min-w-9 place-items-center rounded px-1 font-hep font-semibold" style={codeTint(c, 28)}>{c.code}</span><span className="text-sm leading-tight">{c.name}</span></button>)}</div>
    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); edit.marks([{ personId: row.id, day: day.day, note: note.trim() }]); }}><div className="flex-1"><Field label="Ghi chú ngày này" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} disabled={!ok} /></div>{note.trim() !== (row.notes[day.day] ?? '') && <Button type="submit" kind="primary">Lưu</Button>}</form>
    <PersonMonth days={x.days} row={row} codes={x.codes} columns={x.columns} today={x.today} at={day.day} onDay={onDay} />
    <Values x={x} row={row} edit={edit} />
  </div>;
}
/** Lịch cả tháng của một người. */
export function PersonMonth({ days, row, codes, columns, today, at, onDay }: { days: TimeSheet['days']; row: TimeRow; codes: TimeCodeItem[]; columns: TimeColumnItem[]; today: string; at?: string; onDay?: (d: string) => void }) {
  const by = new Map(codes.map((c) => [c.code, c])), sum = summary({ codes, columns, rows: [row] }), groups = new Map(columns.map((c) => [c.id, c])), shown = sum.columns.filter((c) => num(row.values[c.key]) !== '');
  return <div className="flex flex-col gap-3"><div className="khoi grid grid-cols-7">{D2.slice(1).map((d) => <span key={d} className="border-b border-vien py-1.5 text-center text-sm text-mo">{d}</span>)}{Array.from({ length: weekday(days[0]!.day) - 1 }, (_, i) => <span key={i} className="border-b border-vien bg-mat2" />)}
    {days.map((d) => { const m = row.marks[d.day], away = row.away[d.day], out = row.member && !row.member.includes(d.day), body = <><span className={cx('font-hep text-sm', d.day === today ? 'grid size-6 place-items-center rounded-full bg-chinh font-semibold text-white' : 'text-mo')}>{Number(d.day.slice(8))}</span>{m ? <CodeTag codes={m} by={by} /> : away && <span className="truncate text-xs text-mo">{AWAY[away.kind]}</span>}{row.notes[d.day] && <span className="line-clamp-2 text-xs break-words text-mo max-sm:hidden">{row.notes[d.day]}</span>}</>, cl = cx('flex min-h-15 min-w-0 flex-col items-center gap-0.5 border-b border-l border-vien px-0.5 py-1 [&:nth-child(7n+1)]:border-l-0', out ? 'opacity-40' : d.type === 'HOLIDAY' ? 'bg-canh-nhat/60' : d.type === 'WEEKEND' && 'bg-chim/60', d.day === at && 'outline-2 -outline-offset-2 outline-chinh'), label = `${dayName(d.day)}${d.name ? `, ${d.name}` : ''}: ${m?.map((c) => by.get(c)?.name ?? c).join(', ') ?? 'không có ký hiệu'}${row.notes[d.day] ? `. ${row.notes[d.day]}` : ''}`;
      return onDay ? <button key={d.day} type="button" aria-label={label} onClick={() => onDay(d.day)} className={cl}>{body}</button> : <div key={d.day} title={label} className={cl}>{body}</div>; })}</div>
    {shown.length > 0 && <dl className="khoi grid sm:grid-cols-2">{shown.map((c) => { const p = c.parentId && c.parentId > 0 ? groups.get(c.parentId)?.name : ''; return <div key={c.id} className="-mb-px flex items-baseline justify-between gap-3 border-b border-vien px-3.5 py-2"><dt className="min-w-0 text-mo">{c.id < 0 ? by.get(c.key)?.name ?? c.name : p ? `${p}, ${c.name.charAt(0).toLowerCase()}${c.name.slice(1)}` : c.name}</dt><dd className="text-right font-semibold">{num(row.values[c.key])}</dd></div>; })}</dl>}
    {row.warnings.length > 0 && <ul className="rounded-md bg-canh-nhat px-3.5 py-2.5 text-canh">{row.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}</div>;
}
function Values({ x, row, edit }: { x: TimeSheet; row: TimeRow; edit: TimeEdit }) {
  const cols = summary(x).columns.filter((c) => c.kind !== 'FORMULA'), ok = x.canEdit && !x.valuesLocked; if (!cols.length) return null;
  return <section className="flex flex-col gap-3"><h3 className="font-semibold">Số liệu tự nhập</h3><div className="grid grid-cols-2 gap-3">{cols.map((c) => <div key={c.id} className={c.kind === 'TEXT' ? 'col-span-2' : ''}><Field label={c.name} defaultValue={String(row.values[c.key] ?? '').replace('.', ',')} inputMode={c.kind === 'NUMBER' ? 'decimal' : undefined} disabled={!ok} error={row.problems[c.key]} onBlur={(e) => edit.values([{ personId: row.id, columnId: c.id, key: c.key, value: e.target.value.trim() }])} /></div>)}</div></section>;
}
