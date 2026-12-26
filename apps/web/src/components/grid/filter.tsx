/** Bộ lọc của một cột: sắp xếp, điều kiện, chọn giá trị, dán cả danh sách mã. Dùng chung cho máy tính (bảng nổi) và điện thoại (tấm trượt). */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDownWideNarrow, ArrowLeft, ArrowRight, ArrowUpNarrowWide, ChevronRight, ClipboardList, EyeOff, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import type { GridValues } from '@qlbs/contracts';
import { addDays, addMonths, compareCells, foldVi, isDay, isNumber, monthDays, monthOf, opInputs, opsFor, readNumber, sortLabels, today, usable, valueLabel, type ColFilter, type ColumnDef, type FilterOp, type GridFilter } from '@qlbs/rules';
import { Select } from '../select.tsx';
import { Button, SearchBox, box, cx } from '../ui.tsx';

export interface GridState { filter?: GridFilter; order?: string }
/** Hỏi các giá trị đang có của một cột. */
export type AskValues = (col: string, find: string) => Promise<GridValues>;
/** Đường dẫn quá dài thì máy chủ không nhận, nên chặn từ lúc chọn. */
const LONGEST = 5500, SHOWN = 300;
interface Ticks { /** no: tất cả trừ những mục này · in: chỉ những mục này */ mode: 'no' | 'in'; set: Set<string> }
const start = (f?: ColFilter): Ticks => (f?.in ? { mode: 'in', set: new Set(f.in) } : { mode: 'no', set: new Set(f?.no) });
const n = (x: number) => x.toLocaleString('vi-VN');

export function withFilter(s: GridState, key: string, f: ColFilter | null): GridState { const { [key]: _, ...rest } = s.filter ?? {}, filter = f ? { ...rest, [key]: f } : rest; return { ...s, filter: Object.keys(filter).length ? filter : undefined }; }
const quick = (): [string, string | undefined, string | undefined][] => { const t = today(), m = monthOf(t), span = (x: string): [string, string] => { const d = monthDays(x); return [d[0]!, d.at(-1)!]; }, y = t.slice(0, 4), last = String(Number(y) - 1); return [['Hôm nay', t, t], ['7 ngày qua', addDays(t, -6), t], ['30 ngày tới', t, addDays(t, 30)], ['Đã qua', undefined, addDays(t, -1)], ['Tháng này', ...span(m)], ['Tháng trước', ...span(addMonths(m, -1))], ['Năm nay', `${y}-01-01`, `${y}-12-31`], ['Năm trước', `${last}-01-01`, `${last}-12-31`]]; };

const Tick = ({ label, count, on, some, onChange, onOnly, child }: { label: ReactNode; count?: number; on: boolean; some?: boolean; onChange: (v: boolean) => void; onOnly?: () => void; child?: boolean }) => (
  <div className={cx('group flex items-center rounded hover:bg-mat2', child && 'ml-6')}>
    <label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-2 py-1 lg:min-h-8"><input type="checkbox" className="size-[1.125rem] shrink-0 accent-chinh" checked={on} ref={(e) => { if (e) e.indeterminate = !!some && !on; }} onChange={(e) => onChange(e.target.checked)} /><span className="min-w-0 flex-1 break-words">{label}</span></label>
    {onOnly && <button type="button" onClick={onOnly} className="mr-1 hidden rounded px-1.5 text-sm text-chinh-chu group-focus-within:block group-hover:block hover:underline">Chỉ mục này</button>}
    {count !== undefined && <span className={cx('pr-2 text-sm text-mo', onOnly && 'group-focus-within:hidden group-hover:hidden')}>{n(count)}</span>}
  </div>
);

export function FilterPanel({ name, def, state, onState, ask, onClose, onHide, onMove }: { name: string; def: ColumnDef; state: GridState; onState: (s: GridState) => void; ask: AskValues; onClose: () => void; onHide?: () => void; onMove?: (by: -1 | 1) => void }) {
  const cur = state.filter?.[def.key], type = def.type, long = !!def.long, day = isDay(type), num = isNumber(type), ops = Object.entries(opsFor(type)) as [FilterOp, string][], others = withFilter(state, def.key, null).filter;
  const [op, setOp] = useState<FilterOp | ''>(cur?.op ?? (long && !cur ? 'has' : '')), typed = (v?: string) => (v ? (num ? n(Number(v)) : v) : ''), [a, setA] = useState(typed(cur?.a)), [b, setB] = useState(typed(cur?.b)), [ticks, setTicks] = useState(() => start(cur)), [find, setFind] = useState(''), [offs, setOffs] = useState<Set<string>>(new Set()), [add, setAdd] = useState(false), [open, setOpen] = useState<Set<string>>(new Set()), [paste, setPaste] = useState<string | null>(null), [note, setNote] = useState(''), [slow, setSlow] = useState('');
  const first = useQuery({ queryKey: ['cot', name, def.key, '', others], queryFn: () => ask(def.key, ''), staleTime: 10_000, enabled: !long }), far = !!first.data?.more && !!slow;
  // Danh sách ngắn thì tìm ngay tại chỗ; dài quá mới nhờ máy chủ tìm.
  const more = useQuery({ queryKey: ['cot', name, def.key, slow, others], queryFn: () => ask(def.key, slow), staleTime: 10_000, enabled: far, placeholderData: keepPreviousData }), data = far ? more.data ?? first.data : first.data;
  useEffect(() => { const t = setTimeout(() => setSlow(find.trim()), 250); return () => clearTimeout(t); }, [find]);
  const head = useRef<HTMLInputElement>(null); useEffect(() => { if (matchMedia('(min-width: 64rem)').matches) head.current?.focus(); }, []);

  const text = (v: string) => valueLabel(v, type, def.labels), items = useMemo(() => {
    const l = data?.items ?? [], got = new Set(l.map((x) => x.value)), codes = def.labels && Object.keys(def.labels);
    // Mục đang chọn mà nay không còn dòng nào vẫn phải hiện ra để bỏ được.
    const lost = day ? [] : [...(cur?.in ?? []), ...(cur?.no ?? [])].filter((v) => !got.has(v)).map((value) => ({ value, count: 0 }));
    return [...l, ...lost].sort((x, y) => compareCells(x.value, y.value, day ? 'date' : type === 'list' ? 'text' : type, day, codes));
  }, [data, def, day, type, cur]);
  const word = foldVi(find.trim()), searching = !!word && !day, shown = searching ? items.filter((x) => foldVi(text(x.value)).includes(word) || (num && x.value.includes(word.replace(/\./g, '')))) : items;
  const has = (s: Set<string>, v: string) => s.has(v) || (day && v.length > 4 && s.has(v.slice(0, 4))), on = (v: string) => (searching ? !offs.has(v) : ticks.mode === 'in' ? has(ticks.set, v) : !has(ticks.set, v));
  const flip = (vals: string[], yes: boolean) => {
    setNote(''); if (searching) { setOffs((o) => { const s = new Set(o); for (const v of vals) if (yes) s.delete(v); else s.add(v); return s; }); return; }
    setTicks((t) => { const s = new Set<string>(); for (const v of t.set) if (day && v.length === 4) items.filter((x) => x.value.startsWith(v)).forEach((x) => s.add(x.value)); else s.add(v); for (const v of vals) if (yes === (t.mode === 'in')) s.add(v); else s.delete(v); return { mode: t.mode, set: s }; });
  };
  const all = shown.length > 0 && shown.every((x) => on(x.value)), some = shown.some((x) => on(x.value)), years = useMemo(() => { const m = new Map<string, { value: string; count: number }[]>(); if (day) for (const x of items) if (x.value) m.set(x.value.slice(0, 4), [...(m.get(x.value.slice(0, 4)) ?? []), x]); return [...m]; }, [items, day]), blank = day ? items.find((x) => !x.value) : undefined;

  const send = (f: ColFilter | null) => {
    const ok = f && usable(f, type), keep = ok ? { ...ok, ...(ok.op && num ? { a: ok.a, b: ok.b } : {}) } : null, next = withFilter(state, def.key, keep && (JSON.parse(JSON.stringify(keep)) as ColFilter));
    if (encodeURIComponent(JSON.stringify(next.filter ?? {})).length > LONGEST) { setNote('Chọn quá nhiều giá trị cùng lúc. Hãy chọn ít hơn, hoặc dùng phần điều kiện.'); return; } onState(next); onClose();
  };
  const apply = () => {
    if (long && op === 'has' && !a.trim() && !ticks.set.size) return send(null);
    const cond: ColFilter = op ? { op, ...(a ? { a } : {}), ...(b ? { b } : {}) } : {};
    if (op && opInputs(op) && !usable(cond, type)) { setNote(num ? 'Nhập số cho điều kiện, ví dụ 5.000.000 hoặc 5tr.' : 'Nhập giá trị cho điều kiện, hoặc chọn lại Không đặt điều kiện.'); return; }
    if (searching) {
      const yes = shown.filter((x) => !offs.has(x.value)).map((x) => x.value), no = [...offs];
      if (add) return send({ ...cond, in: [...new Set([...ticks.set, ...yes])] });
      if (type === 'text' && !def.labels && !op && (!no.length || yes.length > no.length)) return send({ op: 'has', a: find.trim(), ...(no.length ? { no } : {}) });
      return send({ ...cond, in: yes });
    }
    const whole = (l: string[]) => { if (!day) return l; const s = new Set(l); for (const [y, m] of years) if (m.every((x) => s.has(x.value))) { m.forEach((x) => s.delete(x.value)); s.add(y); } return [...s]; };
    const set = [...ticks.set], rest = items.filter((x) => !on(x.value)).map((x) => x.value), yes = items.filter((x) => on(x.value)).map((x) => x.value), full = !!data && !data.more;
    if (ticks.mode === 'no') return send({ ...cond, ...(set.length ? (full && yes.length < rest.length ? { in: whole(yes) } : { no: whole(set) }) : {}) });
    if (full && !rest.length) return send(cond); return send({ ...cond, ...(full && set.length && rest.length < yes.length && !cur?.in ? { no: whole(rest) } : { in: whole(set) }) });
  };
  /** Chọn đúng các giá trị vừa dán, không cần đúng chữ hoa hay dấu. */
  const take = (raw: string) => {
    const l = [...new Set(raw.split(/[\r\n\t;]+/).map((x) => x.trim()).filter(Boolean))]; if (!l.length) return; const by = new Map<string, string>(); for (const x of first.data?.items ?? []) { by.set(foldVi(text(x.value)), x.value); by.set(foldVi(x.value), x.value); }
    const got: string[] = [], lost: string[] = []; for (const x of l) { const v = by.get(foldVi(x)) ?? (num && readNumber(x) !== null ? by.get(String(readNumber(x))) : undefined); if (v !== undefined) got.push(v); else if (first.data?.more) got.push(x); else lost.push(x); }
    setTicks({ mode: 'in', set: new Set(got) }); setFind(''); setPaste(null); setNote(`Đã chọn ${n(got.length)} trong ${n(l.length)} giá trị vừa dán.${lost.length ? ` Không có trong cột này: ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ` và ${n(lost.length - 5)} giá trị khác` : ''}.` : ''}`);
  };
  const onPaste = (e: ClipboardEvent) => { const t = e.clipboardData.getData('text'); if (/[\r\n\t;]/.test(t.trim())) { e.preventDefault(); take(t); } };
  const [up, down] = sortLabels(type), order = (o: string) => { onState({ ...state, order: state.order === o ? undefined : o }); onClose(); }, sorter = (o: string, icon: ReactNode, label: string) => <button type="button" aria-pressed={state.order === o} onClick={() => order(o)} className={cx('flex min-h-10 items-center gap-2 rounded-md px-2 text-left lg:min-h-8', state.order === o ? 'bg-chinh-nhat font-semibold text-chinh-chu' : 'hover:bg-mat2')}>{icon}{label}</button>;
  const input = (v: string, set: (x: string) => void, label: string) => <input ref={long && set === setA ? head : undefined} aria-label={label} type={day ? 'date' : 'text'} inputMode={num ? 'decimal' : undefined} className={cx(box, 'min-w-0 flex-1')} value={v} placeholder={day ? undefined : num ? 'ví dụ 5tr' : label} onChange={(e) => { set(e.target.value); setNote(''); }} />, bad = num && [a, b].some((v, i) => i < opInputs(op || undefined) && v && readNumber(v) === null);
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); apply(); }}>
      <div className="border-b border-vien p-2">
        <div className="grid grid-cols-2 gap-1">{sorter(def.key, <ArrowUpNarrowWide size={17} aria-hidden />, up)}{sorter(`-${def.key}`, <ArrowDownWideNarrow size={17} aria-hidden />, down)}</div>
        {(onHide || onMove) && <div className="mt-1 flex gap-1 text-mo">{onMove && <button type="button" onClick={() => onMove(-1)} className="flex min-h-8 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-mat2"><ArrowLeft size={15} aria-hidden />Sang trái</button>}{onMove && <button type="button" onClick={() => onMove(1)} className="flex min-h-8 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-mat2"><ArrowRight size={15} aria-hidden />Sang phải</button>}{onHide && <button type="button" onClick={onHide} className="ml-auto flex min-h-8 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-mat2"><EyeOff size={15} aria-hidden />Ẩn cột</button>}</div>}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
        {day && <div className="flex shrink-0 flex-wrap gap-1">{quick().map(([l, x, y]) => <button key={l} type="button" onClick={() => send({ op: 'between', ...(x ? { a: x } : {}), ...(y ? { b: y } : {}) })} className="min-h-9 rounded-full border border-vien px-2.5 text-sm hover:border-vien-o hover:bg-mat2 lg:min-h-7">{l}</button>)}</div>}
        {ops.length > 0 && <div className="flex shrink-0 flex-col gap-1.5"><Select aria-label="Điều kiện" className={box} value={op} onChange={(e) => { setOp(e.target.value as FilterOp | ''); setNote(''); }}><option value="">{day || num ? 'Đặt khoảng, điều kiện…' : 'Đặt điều kiện…'}</option>{ops.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          {opInputs(op || undefined) > 0 && <div className="flex items-center gap-1.5">{input(a, setA, op === 'between' ? 'Từ' : 'Giá trị')}{op === 'between' && <><span className="text-mo">đến</span>{input(b, setB, 'Đến')}</>}</div>}
          {num && !bad && opInputs(op || undefined) > 0 && (a || b) && <p className="text-sm text-mo">Hiểu là {[a, b].slice(0, opInputs(op || undefined)).map((v) => (v ? n(readNumber(v)!) : '…')).join(' đến ')}</p>}{bad && <p className="text-sm text-gap">Chưa đọc được số. Gõ ví dụ 5.000.000, 5tr, 1,2 tỷ.</p>}</div>}
        {paste !== null ? <div className="flex flex-col gap-2"><label htmlFor="dan-nhieu" className="font-medium">Dán danh sách, mỗi dòng một giá trị</label><textarea id="dan-nhieu" autoFocus rows={7} className="w-full rounded-md border border-vien-o bg-mat px-3 py-2 font-hep" value={paste} onChange={(e) => setPaste(e.target.value)} /><div className="flex justify-end gap-2"><Button onClick={() => setPaste(null)}>Quay lại</Button><Button kind="primary" disabled={!paste.trim()} onClick={() => take(paste)}>Chọn các giá trị này</Button></div></div>
          : <>
            {!day && !long && <div className="flex shrink-0 gap-1.5"><label className="sr-only" htmlFor="tim-gia-tri">Tìm giá trị</label><SearchBox id="tim-gia-tri" ref={head} className="min-w-0 flex-1" value={find} onChange={(e) => { setFind(e.target.value); setOffs(new Set()); setNote(''); }} onPaste={onPaste} placeholder="Tìm trong cột" autoComplete="off" />{type !== 'pick' && <button type="button" onClick={() => setPaste('')} title="Dán nhiều giá trị một lần" aria-label="Dán nhiều giá trị một lần" className={cx(box, 'grid w-11 shrink-0 place-items-center px-0! hover:bg-mat2 lg:w-9')}><ClipboardList size={17} aria-hidden /></button>}</div>}
            {long && !shown.length ? <p className="text-sm text-mo">Cột này là chữ dài nên lọc theo từ có trong ô. Không cần gõ dấu.</p> : !long && first.isPending ? <p role="status" className="flex items-center gap-2 py-4 text-mo"><Loader2 size={17} className="animate-spin" aria-hidden />Đang tải giá trị</p> : first.error ? <p role="alert" className="py-2 text-gap">{first.error.message}</p> : !shown.length ? <p className="py-3 text-mo">{more.isFetching ? 'Đang tìm…' : 'Không có giá trị nào khớp.'}</p> : (
              <div className="-mx-1">
                <Tick label={<span className="font-medium">{searching ? `Chọn cả ${n(shown.length)}${data?.more ? '+' : ''} kết quả` : 'Chọn tất cả'}</span>} on={all} some={some} onChange={(v) => { if (searching) flip(shown.map((x) => x.value), v); else { setNote(''); setTicks({ mode: v ? 'no' : 'in', set: new Set() }); } }} />
                {day ? <>{years.map(([y, m]) => { const yes = m.filter((x) => on(x.value)).length; return <div key={y}><div className="flex items-center"><button type="button" aria-expanded={open.has(y)} aria-label={`Các tháng của năm ${y}`} onClick={() => setOpen((o) => { const s = new Set(o); if (!s.delete(y)) s.add(y); return s; })} className="grid size-8 shrink-0 place-items-center rounded hover:bg-chim"><ChevronRight size={16} className={cx(open.has(y) && 'rotate-90')} aria-hidden /></button><div className="min-w-0 flex-1"><Tick label={`Năm ${y}`} count={m.reduce((s, x) => s + x.count, 0)} on={yes === m.length} some={yes > 0} onChange={(v) => flip(m.map((x) => x.value), v)} onOnly={() => send({ in: [y] })} /></div></div>{open.has(y) && <div className="ml-8">{m.map((x) => <Tick key={x.value} label={`Tháng ${Number(x.value.slice(5))}`} count={x.count} on={on(x.value)} onChange={(v) => flip([x.value], v)} onOnly={() => send({ in: [x.value] })} />)}</div>}</div>; })}{blank && <Tick label={<span className="text-mo">Trống</span>} count={blank.count} on={on('')} onChange={(v) => flip([''], v)} onOnly={() => send({ in: [''] })} />}</>
                  : shown.slice(0, SHOWN).map((x) => <Tick key={x.value} label={x.value ? text(x.value) : <span className="text-mo">Trống</span>} count={x.count} on={on(x.value)} onChange={(v) => flip([x.value], v)} onOnly={() => send({ in: [x.value] })} />)}
                {!day && (shown.length > SHOWN || data?.more) && <p className="px-2 py-2 text-sm text-mo">Còn nhiều giá trị khác, gõ vào ô tìm để thấy.</p>}
              </div>)}
            {searching && ticks.mode === 'in' && ticks.set.size > 0 && <label className="flex min-h-9 shrink-0 cursor-pointer items-center gap-2.5 px-1"><input type="checkbox" className="size-[1.125rem] accent-chinh" checked={add} onChange={(e) => setAdd(e.target.checked)} />Cộng thêm vào {n(ticks.set.size)} mục đã chọn</label>}
          </>}
      </div>
      {note && <p role="status" className="border-t border-vien px-3 py-2 text-sm">{note}</p>}
      <div className="flex items-center justify-between gap-2 border-t border-vien p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"><Button kind="quiet" disabled={!cur} onClick={() => send(null)}>Bỏ lọc cột này</Button><Button type="submit" kind="primary" disabled={paste !== null || (!op && !searching && ticks.mode === 'in' && !ticks.set.size)}>Áp dụng</Button></div>
    </form>
  );
}
