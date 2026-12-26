import { MessageSquareText, Undo2 } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent } from 'react';
import type { TimeColumnItem, TimeRow, TimeSheet } from '@qlbs/contracts';
import { dm, weekday, type HeadCell } from '@qlbs/rules';
import { Button, cx } from '../../components/ui.tsx';
import { fold } from '../../lib/nav.ts';
import { D2, codeTint, dayName, needsLook, num, summary } from '../../lib/time.ts';
import { AWAY } from './phone.tsx';
import type { MarkCell, TimeEdit, ValueCell } from './edit.tsx';

type Day = TimeSheet['days'][number];
type Col = { kind: 'day'; day: Day } | { kind: 'value'; col: TimeColumnItem };
interface Sel { r: number; c: number; r0: number; c0: number }
interface Box { left: number; top: number; width: number; height: number; text: string }
export const mayEdit = (x: TimeSheet, r: TimeRow, d: Day) => x.canEdit && !d.locked && (!r.member || r.member.includes(d.day) || !!r.marks[d.day]);
const LEFT = 'sticky left-0 z-10 bg-mat', wide = (c: TimeColumnItem) => (c.kind === 'TEXT' ? 'min-w-44' : c.id < 0 ? 'min-w-9' : 'min-w-15');

/** Bảng công kiểu bảng tính: di chuyển bằng mũi tên, gõ thẳng ký hiệu, quét nhiều ô, chép dán được với Excel. */
export function TimeGrid({ x, rows, edit }: { x: TimeSheet; rows: TimeRow[]; edit: TimeEdit }) {
  const sum = useMemo(() => summary(x), [x]), cols = useMemo<Col[]>(() => [...x.days.map((day) => ({ kind: 'day' as const, day })), ...sum.columns.map((col) => ({ kind: 'value' as const, col }))], [x.days, sum.columns]);
  const [sel, setSel] = useState<Sel | null>(null), [box, setBox] = useState<Box | null>(null), [noting, setNoting] = useState(false), scroll = useRef<HTMLDivElement>(null), byCode = useMemo(() => new Map(x.codes.map((c) => [c.code, c])), [x.codes]), headRows = Math.max(2, sum.rows);
  const at = sel && rows[sel.r] && cols[sel.c] ? { row: rows[sel.r]!, col: cols[sel.c]! } : null, range = sel && at ? { r1: Math.min(sel.r, sel.r0), r2: Math.min(rows.length - 1, Math.max(sel.r, sel.r0)), c1: Math.min(sel.c, sel.c0), c2: Math.max(sel.c, sel.c0) } : null;
  const cellEl = (r: number, c: number) => scroll.current?.querySelector<HTMLElement>(`[data-r="${r}"][data-c="${c}"]`);
  useEffect(() => { const s = scroll.current; if (!sel || !s) return; const el = cellEl(sel.r, sel.c); if (!el) return; const head = s.querySelector('thead')!.offsetHeight, left = s.querySelector<HTMLElement>('tbody th')?.offsetWidth ?? 0; if (el.offsetTop - head < s.scrollTop) s.scrollTop = el.offsetTop - head; else if (el.offsetTop + el.offsetHeight > s.scrollTop + s.clientHeight) s.scrollTop = el.offsetTop + el.offsetHeight - s.clientHeight; if (el.offsetLeft - left < s.scrollLeft) s.scrollLeft = el.offsetLeft - left; else if (el.offsetLeft + el.offsetWidth > s.scrollLeft + s.clientWidth) s.scrollLeft = el.offsetLeft + el.offsetWidth - s.clientWidth; }, [sel]);
  const inRange = () => { const l: { row: TimeRow; col: Col }[] = []; if (range) for (let r = range.r1; r <= range.r2; r++) for (let c = range.c1; c <= range.c2; c++) l.push({ row: rows[r]!, col: cols[c]! }); return l; };
  const skip = (n: number) => { if (n) edit.say(`Đã bỏ qua ${n} ô đã khoá hoặc không thuộc đơn vị`); };
  const paint = (codes: string[], add = false) => {
    const l = inRange().filter((y) => y.col.kind === 'day') as { row: TimeRow; col: Extract<Col, { kind: 'day' }> }[], ok = l.filter((y) => mayEdit(x, y.row, y.col.day)); if (!l.length) return edit.say('Hãy chọn ô ngày rồi chấm'); if (!ok.length) return edit.say(x.canEdit ? 'Ô này đã khoá hoặc người này chưa thuộc đơn vị' : 'Bảng này chỉ để xem');
    edit.marks(ok.map((y) => ({ personId: y.row.id, day: y.col.day.day, codes: add ? [...new Set([...(y.row.marks[y.col.day.day] ?? []), ...codes])] : codes })), ok.length > 1 ? `${codes.length ? `Đã chấm ${codes.join(', ')}` : 'Đã xoá'} ${ok.length} ô` : undefined); skip(l.length - ok.length);
  };
  /** Chữ gõ vào ô thành danh sách ký hiệu; báo ngay nếu gõ sai. */
  const read = (text: string): string[] | null => { const l = [...new Set(fold(text).toUpperCase().split(/[\s,+;]+/).filter(Boolean))], bad = l.find((c) => !byCode.has(c)); if (bad) { edit.say(`Không có ký hiệu ${bad}`); return null; } return l; };
  const move = (dr: number, dc: number, more = false) => setSel((s) => { if (!s) return { r: 0, c: 0, r0: 0, c0: 0 }; const r = Math.max(0, Math.min(rows.length - 1, s.r + dr)), c = Math.max(0, Math.min(cols.length - 1, s.c + dc)); return more ? { ...s, r, c } : { r, c, r0: r, c0: c }; });
  const open = (text: string) => { if (!at || !sel) return; const typed = at.col.kind === 'value' ? at.col.col.kind !== 'FORMULA' && x.canEdit && !x.valuesLocked : mayEdit(x, at.row, at.col.day); if (!typed) return edit.say(at.col.kind === 'value' && at.col.col.kind === 'FORMULA' ? 'Cột này tự tính' : x.canEdit ? 'Ô này đã khoá hoặc người này chưa thuộc đơn vị' : 'Bảng này chỉ để xem'); const el = cellEl(sel.r, sel.c); if (el) setBox({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight, text }); };
  const now = () => (!at ? '' : at.col.kind === 'day' ? (at.row.marks[at.col.day.day] ?? []).join(' ') : String(at.row.values[at.col.col.key] ?? '').replace('.', ','));
  const commit = (text: string, dr: number, dc: number) => {
    if (!at || !box) return; const back = () => { setBox(null); scroll.current?.focus({ preventScroll: true }); };
    if (at.col.kind === 'day') { const l = read(text); if (!l) return; if (range && (range.r1 !== range.r2 || range.c1 !== range.c2)) paint(l); else edit.marks([{ personId: at.row.id, day: at.col.day.day, codes: l }]); }
    else { const c = at.col.col; if (c.kind === 'NUMBER' && text.trim() && !/^\d{1,6}([.,]\d{1,4})?$/.test(text.trim())) return edit.say(`${c.name} chỉ nhận số`); edit.values([{ personId: at.row.id, columnId: c.id, key: c.key, value: text.trim() }]); }
    back(); move(dr, dc);
  };
  const keys = (e: KeyboardEvent) => {
    if (box || noting || e.target !== scroll.current) return; const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key], ctrl = e.ctrlKey || e.metaKey;
    if (d) { e.preventDefault(); return move(d[0]! * (ctrl ? 999 : 1), d[1]! * (ctrl ? 999 : 1), e.shiftKey); }
    if (e.key === 'Tab' && at) { const next = sel!.c + (e.shiftKey ? -1 : 1); if (next >= 0 && next < cols.length) { e.preventDefault(); move(0, e.shiftKey ? -1 : 1); } return; } if (e.key === 'Escape') return setSel(null); if (e.key === 'Home') { e.preventDefault(); return move(0, -999, e.shiftKey); } if (e.key === 'End') { e.preventDefault(); return move(0, 999, e.shiftKey); }
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); return edit.undo(); } if (ctrl || e.altKey || !at) return;
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); return open(now()); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); const l = inRange().filter((y) => y.col.kind === 'value' && y.col.col.kind !== 'FORMULA'); if (at.col.kind === 'day') paint([]); else if (l.length && x.canEdit && !x.valuesLocked) edit.values(l.map((y) => { const c = (y.col as Extract<Col, { kind: 'value' }>).col; return { personId: y.row.id, columnId: c.id, key: c.key, value: '' }; })); return; }
    if (e.key.length === 1 && e.key !== ' ') { e.preventDefault(); open(at.col.kind === 'day' ? e.key.toUpperCase() : e.key); }
  };
  const copy = (e: ClipboardEvent) => { if (box || !range) return; e.preventDefault(); const lines: string[] = []; for (let r = range.r1; r <= range.r2; r++) lines.push(cols.slice(range.c1, range.c2 + 1).map((c) => (c.kind === 'day' ? (rows[r]!.marks[c.day.day] ?? []).join(' ') : String(rows[r]!.values[c.col.key] ?? '').replace('.', ','))).join('\t')); e.clipboardData.setData('text/plain', lines.join('\n')); };
  const paste = (e: ClipboardEvent) => {
    if (box || !range) return; e.preventDefault(); const src = e.clipboardData.getData('text/plain').replace(/\r?\n$/, '').split(/\r?\n/).map((l) => l.split('\t')), h = Math.max(src.length, range.r2 - range.r1 + 1), w = Math.max(src[0]!.length, range.c2 - range.c1 + 1), marks: MarkCell[] = [], vals: ValueCell[] = []; let missed = 0;
    for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) { const row = rows[range.r1 + i], col = cols[range.c1 + j], line = src[i % src.length]!, text = line[j % line.length] ?? ''; if (!row || !col) continue; if (col.kind === 'day') { const l = read(text); if (!l) return; if (mayEdit(x, row, col.day)) marks.push({ personId: row.id, day: col.day.day, codes: l }); else missed++; } else if (col.col.kind === 'FORMULA' || !x.canEdit || x.valuesLocked) missed++; else vals.push({ personId: row.id, columnId: col.col.id, key: col.col.key, value: text.trim() }); }
    if (marks.length) edit.marks(marks, `Đã dán ${marks.length} ô`); if (vals.length) edit.values(vals); skip(missed);
  };
  const point = (e: PointerEvent): [number, number] | null => { const el = (e.target as HTMLElement).closest<HTMLElement>('[data-c]'); return el ? [Number(el.dataset.r), Number(el.dataset.c)] : null; };
  const hover = (c: string | undefined) => { const s = scroll.current; if (!s) return; for (const el of s.querySelectorAll('[data-cot-tro]')) el.removeAttribute('data-cot-tro'); if (c !== undefined) for (const el of s.querySelectorAll(`[data-h="${c}"], [data-r="${rows.length - 1}"][data-c="${c}"]`)) el.setAttribute('data-cot-tro', ''); };
  return (
    <>
      <div ref={scroll} role="grid" aria-label={`Bảng công ${x.unit.name}`} aria-rowcount={rows.length} aria-colcount={cols.length} aria-activedescendant={sel ? `o-${sel.r}-${sel.c}` : undefined} tabIndex={0} onKeyDown={keys} onCopy={copy} onPaste={paste} onFocus={(e) => { if (e.target === scroll.current && !sel && e.target.matches(':focus-visible')) move(0, 0); }}
        onPointerDown={(e) => { if (e.button !== 0 || (e.target as HTMLElement).closest('[data-go]')) return; const p = point(e); if (!p) return; setBox(null); setNoting(false); setSel((s) => (e.shiftKey && s ? { ...s, r: p[0], c: p[1] } : { r: p[0], c: p[1], r0: p[0], c0: p[1] })); }} onPointerOver={(e) => { const p = point(e); hover(p ? String(p[1]) : undefined); if (p && e.buttons === 1 && e.pointerType === 'mouse' && sel && !box) setSel({ ...sel, r: p[0], c: p[1] }); }} onPointerLeave={() => hover(undefined)} onDoubleClick={() => open(now())}
        className={cx('bang-cong khoi relative max-h-[calc(100dvh-20rem)] min-h-72 overflow-auto! select-none', sel ? 'outline-none' : 'focus-visible:outline-offset-0')}>
        <table className="border-separate border-spacing-0"><thead>{Array.from({ length: headRows }, (_, r) => <tr key={r} className="h-8">
          {r === 0 && <th scope="col" rowSpan={headRows} className={cx(LEFT, 'top-0 z-30 min-w-60 border-r border-b border-vien px-3 text-left text-sm font-medium text-mo')}>{rows.length} người</th>}
          {r < 2 && x.days.map((d, c) => { const today = d.day === x.today; return <th key={d.day} scope="col" data-h={r === 0 ? c : undefined} rowSpan={r === 1 ? headRows - 1 : 1} title={d.name || undefined} style={{ top: r * 32 }} className={cx('sticky z-20 w-9 min-w-9 border-l border-vien px-0 text-center font-hep', r === 1 && 'border-b text-sm font-medium', today ? 'bg-chinh text-white' : d.type === 'HOLIDAY' ? 'bg-canh-nhat text-canh' : d.type === 'WEEKEND' ? 'bg-chim' : 'bg-mat', r === 1 && !today && d.type !== 'HOLIDAY' && 'text-mo')}>{r === 0 ? Number(d.day.slice(8)) : D2[weekday(d.day)]}</th>; })}
          {sum.cells.filter((c) => c.row === r).map((c) => <SumHead key={c.item.id} c={c} rows={headRows} from={x.days.length} last={sum.rows} />)}</tr>)}</thead>
          <tbody>{rows.map((row, r) => <Row key={row.id} row={row} r={r} x={x} cols={cols} byCode={byCode} c1={range && r >= range.r1 && r <= range.r2 ? range.c1 : -1} c2={range && r >= range.r1 && r <= range.r2 ? range.c2 : -1} on={sel?.r === r ? sel.c : -1} />)}</tbody></table>
        {!rows.length && <p className="p-8 text-center text-mo">Không có ai khớp. Hãy bỏ bớt điều kiện lọc.</p>}
        {box && <Editor key={`${sel!.r}-${sel!.c}`} box={box} list={at?.col.kind === 'day' ? x.codes.filter((c) => c.active).map((c) => [c.code, c.name] as const) : null} onDone={commit} onCancel={() => { setBox(null); scroll.current?.focus({ preventScroll: true }); }} />}
      </div>
      {(x.canEdit || at) && <Palette x={x} at={at} n={range ? (range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1) : 0} edit={edit} paint={(c, add) => { paint(c, add); scroll.current?.focus({ preventScroll: true }); }} noting={noting} setNoting={(v) => { setNoting(v); if (!v) scroll.current?.focus({ preventScroll: true }); }} />}
    </>
  );
}
/** Tầng 1 và 2 dính theo hai hàng ngày; tầng sâu hơn dính tiếp bên dưới. */
function SumHead({ c, rows, from, last }: { c: HeadCell<TimeColumnItem>; rows: number; from: number; last: number }) {
  const leaf = c.item.kind !== 'GROUP', bottom = c.row + c.rows === last;
  return <th scope={leaf ? 'col' : 'colgroup'} data-h={leaf ? from + c.col : undefined} rowSpan={bottom ? c.rows + rows - last : c.rows} colSpan={c.cols} title={c.item.name} style={{ top: c.row * 32 }} className={cx('sticky z-20 border-b border-l border-vien bg-mat px-1.5 text-center text-sm leading-tight font-medium', leaf ? cx(wide(c.item), c.item.id < 0 ? 'font-hep font-semibold' : 'text-mo') : 'text-chu', c.col === 0 && 'border-l-vien-o')}>{leaf ? <span className="line-clamp-3">{c.item.name}</span> : c.item.name}</th>;
}
const Row = memo(function Row({ row, r, x, cols, byCode, c1, c2, on }: { row: TimeRow; r: number; x: TimeSheet; cols: Col[]; byCode: Map<string, TimeSheet['codes'][number]>; c1: number; c2: number; on: number }) {
  const look = needsLook(row), hint = [...row.warnings, ...Object.values(row.problems)].join('\n');
  return (
    <tr className="h-8"><th scope="row" title={[row.staffCode, row.title, hint].filter(Boolean).join('\n')} className={cx(LEFT, 'max-w-60 min-w-60 border-r border-b border-vien px-3 text-left font-normal')}><span className="flex items-baseline gap-2"><span className="shrink-0 font-medium">{row.name}</span>{look && <span className="size-2 shrink-0 self-center rounded-full bg-canh"><span className="sr-only">Cần xem lại</span></span>}<span className="truncate text-sm text-mo">{row.title}</span></span></th>
      {cols.map((c, i) => {
        const pick = i >= c1 && i <= c2, active = i === on, base = cx('relative border-b border-l border-vien p-0 text-center font-hep', pick && 'bg-chinh-nhat!', active && 'z-[1] outline-2 -outline-offset-1 outline-chinh');
        if (c.kind === 'value') { const v = row.values[c.col.key], bad = row.problems[c.col.key]; return <td key={c.col.id} id={`o-${r}-${i}`} role="gridcell" data-r={r} data-c={i} title={bad || (c.col.kind === 'TEXT' ? String(v ?? '') : undefined)} className={cx(base, 'px-1.5', i === x.days.length && 'border-l-vien-o', c.col.kind === 'TEXT' && 'max-w-44 truncate text-left font-sans', c.col.kind === 'NUMBER' && 'bg-mat2', bad && 'text-canh underline decoration-dotted')}>{num(v)}</td>; }
        const d = c.day, marks = row.marks[d.day], out = row.member && !row.member.includes(d.day), away = !marks && row.away[d.day];
        return <td key={d.day} id={`o-${r}-${i}`} role="gridcell" data-r={r} data-c={i} aria-label={`${row.name}, ${dm(d.day)}: ${marks?.join(', ') || (away ? AWAY[away.kind] : 'trống')}`} className={cx(base, out && !marks ? 'bg-[repeating-linear-gradient(135deg,var(--chim)_0_3px,transparent_3px_7px)]' : d.type === 'HOLIDAY' ? 'bg-canh-nhat/60' : d.type === 'WEEKEND' ? 'bg-chim/70' : d.day === x.today && 'bg-chinh-nhat/35', d.locked && 'text-mo')}>
          {marks ? <span className="flex h-full min-h-7 items-center justify-center text-sm font-semibold" style={codeTint(byCode.get(marks[0]!))}>{marks.join(' ')}</span> : away ? <span className="mx-0.5 block rounded-sm border border-dashed border-vien-o text-sm text-mo">{AWAY[away.kind].slice(0, 2)}</span> : null}
          {row.notes[d.day] && <span title={row.notes[d.day]} className="absolute top-0 right-0 border-t-8 border-l-8 border-t-chinh border-l-transparent" />}</td>;
      })}</tr>
  );
});
function Editor({ box, list, onDone, onCancel }: { box: Box; list: (readonly [string, string])[] | null; onDone: (text: string, dr: number, dc: number) => void; onCancel: () => void }) {
  const [v, setV] = useState(box.text), last = v.split(/[\s,+;]+/).at(-1) ?? '', hit = list && last ? [...list.filter(([c]) => c.startsWith(fold(last).toUpperCase())), ...(last.length > 1 ? list.filter(([c, n]) => !c.startsWith(fold(last).toUpperCase()) && fold(n).includes(fold(last))) : [])].slice(0, 7) : [], done = useRef(false), finish = (dr: number, dc: number, text = v) => onDone(text, dr, dc);
  return <div className="absolute z-20" style={{ left: box.left, top: box.top }}><input autoFocus value={v} aria-label="Nội dung ô" onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.setSelectionRange(v.length, v.length)} style={{ width: Math.max(box.width, list ? 72 : 120), height: box.height }} className={cx('rounded-sm border-2 border-chinh bg-mat px-1.5 outline-none', list && 'font-hep font-semibold uppercase')}
    onKeyDown={(e) => { e.stopPropagation(); const go = { Enter: [1, 0], Tab: [0, e.shiftKey ? -1 : 1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key]; if (go) { e.preventDefault(); done.current = true; finish(go[0]!, go[1]!); done.current = false; } else if (e.key === 'Escape') { e.preventDefault(); done.current = true; onCancel(); } }} onBlur={() => { if (!done.current) finish(0, 0); }} />
    {hit.length > 0 && <ul className="mt-1 w-56 rounded-md border border-vien bg-mat p-1 shadow-xl">{hit.map(([c, n]) => <li key={c}><button type="button" tabIndex={-1} onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); done.current = true; finish(1, 0, [...v.split(/[\s,+;]+/).slice(0, -1), c].join(' ')); }} className="flex w-full gap-2.5 rounded px-2 py-1 text-left hover:bg-chim"><span className="w-10 shrink-0 font-hep font-semibold">{c}</span><span className="truncate">{n}</span></button></li>)}</ul>}</div>;
}
function Palette({ x, at, n, edit, paint, noting, setNoting }: { x: TimeSheet; at: { row: TimeRow; col: Col } | null; n: number; edit: TimeEdit; paint: (codes: string[], add: boolean) => void; noting: boolean; setNoting: (v: boolean) => void }) {
  const d = at?.col.kind === 'day' ? at.col.day : null, away = d && at!.row.away[d.day], rest = d && at!.row.rest[d.day], can = !!d && (n > 1 ? x.canEdit : mayEdit(x, at!.row, d)), note = d ? at!.row.notes[d.day] ?? '' : '', bad = at && (at.col.kind === 'value' ? at.row.problems[at.col.col.key] : at.row.warnings.find((w) => w.startsWith(dm(d!.day))));
  const text = !at ? (x.canEdit ? 'Chọn ô rồi gõ ký hiệu. Kéo chuột hoặc giữ Shift để chọn nhiều ô.' : x.state === 'LOCKED' ? 'Bảng đã khoá, chỉ để xem.' : 'Bạn đang xem bảng này.') : bad ? bad : n > 1 ? `${n} ô, bấm ký hiệu để chấm một lượt` : [d?.name, away && `${AWAY[away.kind]}${away.half ? ' nửa ngày' : ''}${away.note ? `: ${away.note}` : ''}`, note && `Ghi chú: ${note}`, rest && `Nghỉ bù được, trừ ca trực ${dm(rest)}`, d?.locked && 'Ngày này đã khoá'].filter(Boolean).join('. ') || (at.col.kind === 'value' ? at.col.col.name : at.row.title);
  return (
    <section aria-label="Chấm công ô đang chọn" className="sticky bottom-3 z-20 flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 rounded-[0.875rem] bg-thanh py-2 pr-3 pl-4 text-thanh-chu">
      <div role="status" className="w-72 min-w-0 flex-1"><p className="truncate font-semibold text-white">{at ? `${at.row.name}${d ? `, ${dayName(d.day)}` : ''}` : monthHint(x)}</p><p className={cx('line-clamp-2 text-sm', bad && 'text-white')}>{text}</p></div>
      {noting && d ? <form className="flex flex-1 gap-1.5" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get('n') ?? '').trim(); edit.marks([{ personId: at!.row.id, day: d.day, note: v }]); setNoting(false); }}><input name="n" autoFocus defaultValue={note} maxLength={300} aria-label="Ghi chú ngày này" placeholder="Ghi chú ngày này" onKeyDown={(e) => { if (e.key === 'Escape') setNoting(false); }} className="h-9 min-w-0 flex-1 rounded-md border border-white/40 bg-transparent px-3 text-white placeholder:text-thanh-chu" /><Button kind="dock" type="submit">Lưu ghi chú</Button><Button kind="dock" onClick={() => setNoting(false)}>Thôi</Button></form>
        : x.canEdit && <div role="group" aria-label="Ký hiệu" className="flex flex-wrap justify-end gap-1">{x.codes.filter((c) => c.active).map((c) => <button key={c.id} type="button" disabled={!can} title={`${c.name}${c.value !== 1 ? ` (${num(c.value)})` : ''}. Giữ Shift để chấm thêm bên cạnh ký hiệu đang có`} onMouseDown={(e) => e.preventDefault()} onClick={(e) => paint([c.code], e.shiftKey)} className="relative min-h-9 min-w-9 rounded-md border border-white/25 px-1.5 font-hep font-semibold text-white hover:bg-white/15 disabled:opacity-40"><span aria-hidden className="absolute inset-x-1.5 bottom-0.5 h-0.5 rounded-full" style={{ background: c.color || 'transparent' }} />{c.code}</button>)}
          <button type="button" disabled={!can || (n === 1 && !at!.row.marks[d!.day])} onMouseDown={(e) => e.preventDefault()} onClick={() => paint([], false)} className="min-h-9 rounded-md px-2.5 text-white hover:bg-white/15 disabled:opacity-40">Xoá</button>
          <button type="button" disabled={!can || n > 1} aria-label="Ghi chú" title="Ghi chú ngày này" onClick={() => setNoting(true)} className="grid size-9 place-items-center rounded-md text-white hover:bg-white/15 disabled:opacity-40"><MessageSquareText size={17} aria-hidden /></button>
          <button type="button" disabled={!edit.canUndo} aria-label="Hoàn tác" title="Hoàn tác (Ctrl+Z)" onClick={edit.undo} className="grid size-9 place-items-center rounded-md text-white hover:bg-white/15 disabled:opacity-40"><Undo2 size={17} aria-hidden /></button></div>}
    </section>
  );
}
const monthHint = (x: TimeSheet) => (x.canEdit ? 'Chưa chọn ô nào' : x.unit.name);
