/** Chọn cột muốn xem, kéo đổi thứ tự, dùng bộ cột dựng sẵn. */
import { useSuspenseQuery } from '@tanstack/react-query';
import { GripVertical, RotateCcw, Users, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { foldVi, type ColumnDef } from '@qlbs/rules';
import { meQuery } from '../../lib/api.ts';
import { can } from '../../lib/nav.ts';
import { Button, Check, SearchBox, cx } from '../ui.tsx';
import type { Layout, Preset } from './layout.ts';

export function ColumnPicker({ defs, layout, presets = [] }: { defs: ColumnDef[]; layout: Layout; presets?: Preset[] }) {
  const me = useSuspenseQuery(meQuery).data!, [find, setFind] = useState(''), [held, setHeld] = useState<string | null>(null), [note, setNote] = useState(''), list = useRef<HTMLUListElement>(null);
  const { keys, cols } = layout, on = new Set(keys), word = foldVi(find.trim()), fits = (d: ColumnDef) => !word || foldVi(`${d.label} ${d.group ?? ''}`).includes(word);
  const groups = useMemo(() => { const m = new Map<string, ColumnDef[]>(); for (const d of defs) m.set(d.group ?? 'Cột', [...(m.get(d.group ?? 'Cột') ?? []), d]); return [...m]; }, [defs]);
  const toggle = (key: string, v: boolean) => { if (!v) { if (keys.length > 1) layout.setCols(keys.filter((k) => k !== key)); return; }
    // Cột mới đứng ngay sau cột gần nó nhất theo thứ tự gốc, để RAM nằm cạnh cấu hình chứ không rơi xuống cuối.
    const order = defs.map((d) => d.key), at = order.indexOf(key), before = keys.filter((k) => order.indexOf(k) < at).at(-1), i = before ? keys.indexOf(before) + 1 : 0; layout.setCols([...keys.slice(0, i), key, ...keys.slice(i)]); };
  const move = (key: string, to: number) => { const l = keys.filter((k) => k !== key); l.splice(Math.max(0, Math.min(l.length, to)), 0, key); if (l.join() !== keys.join()) layout.setCols(l); };
  const drag = (y: number) => { if (!held || !list.current) return; const rows = [...list.current.children] as HTMLElement[], to = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; }); const from = keys.indexOf(held), at = to < 0 ? keys.length - 1 : to > from ? to - 1 : to; if (at !== from) move(held, at); };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2 border-b border-vien p-3"><SearchBox aria-label="Tìm cột" placeholder={`Tìm trong ${defs.length} cột`} value={find} onChange={(e) => setFind(e.target.value)} />
        {presets.length > 0 && !word && <div className="flex flex-wrap gap-1.5">{presets.map((p) => { const c = p.cols.filter((k) => defs.some((d) => d.key === k)), same = c.join() === keys.join(); return <button key={p.label} type="button" aria-pressed={same} onClick={() => layout.setCols(c)} className={cx('min-h-9 rounded-full border px-3 text-sm lg:min-h-7', same ? 'border-chinh bg-chinh-nhat font-semibold text-chinh-chu' : 'border-vien hover:border-vien-o hover:bg-mat2')}>{p.label}</button>; })}</div>}</div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {!word && <><h3 className="px-2 pt-1 pb-1 text-sm font-semibold text-mo">Đang hiện, kéo để đổi chỗ</h3>
          <ul ref={list} className="mb-2">{cols.map((d, i) => <li key={d.key} className={cx('flex min-h-10 items-center rounded lg:min-h-8', held === d.key ? 'bg-chinh-nhat' : 'hover:bg-mat2')}>
            <button type="button" aria-label={`Đổi chỗ cột ${d.label}, đang ở vị trí ${i + 1}. Dùng phím mũi tên lên, xuống`} className="grid h-10 w-9 shrink-0 cursor-grab touch-none place-items-center text-mo active:cursor-grabbing lg:h-8" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setHeld(d.key); }} onPointerMove={(e) => drag(e.clientY)} onPointerUp={() => setHeld(null)} onPointerCancel={() => setHeld(null)} onKeyDown={(e) => { const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (by) { e.preventDefault(); move(d.key, i + by); } }}><GripVertical size={16} aria-hidden /></button>
            <span className="min-w-0 flex-1">{d.label}</span><button type="button" disabled={keys.length < 2} aria-label={`Ẩn cột ${d.label}`} onClick={() => toggle(d.key, false)} className="grid h-10 w-9 shrink-0 place-items-center rounded text-mo hover:bg-chim hover:text-chu disabled:opacity-40 lg:h-8"><X size={16} aria-hidden /></button></li>)}</ul></>}
        {groups.map(([g, l]) => { const seen = l.filter(fits); return seen.length > 0 && <section key={g} aria-label={g}><div className="flex items-center justify-between px-2 pt-2 pb-0.5"><h3 className="text-sm font-semibold text-mo">{g}</h3>{seen.some((d) => !on.has(d.key)) && <button type="button" onClick={() => { const add = new Set(seen.map((d) => d.key)); layout.setCols([...keys, ...defs.map((d) => d.key).filter((k) => add.has(k) && !on.has(k))]); }} className="rounded px-1 text-sm text-chinh-chu hover:underline">Hiện cả nhóm</button>}</div>{seen.map((d) => <Check key={d.key} label={d.label} className="lg:min-h-8 lg:py-1" checked={on.has(d.key)} disabled={on.has(d.key) && keys.length < 2} onChange={(e) => toggle(d.key, e.target.checked)} />)}</section>; })}
        {word && !defs.some(fits) && <p className="p-3 text-mo">Không có cột nào tên như vậy.</p>}
      </div>
      {(note || layout.failed) && <p role="status" className={cx('border-t border-vien px-3 py-2 text-sm', layout.failed && 'text-gap')}>{layout.failed ? 'Chưa lưu được cách bày này lên máy chủ. Tải lại trang sẽ về như cũ.' : note}</p>}
      <div className="flex flex-wrap items-center gap-2 border-t border-vien p-2"><Button kind="quiet" disabled={!layout.custom} onClick={() => { layout.reset(); setNote(''); }}><RotateCcw size={16} aria-hidden />Về mặc định</Button>{can(me, 'settings.edit') && <Button kind="quiet" className="ml-auto" onClick={() => void layout.share().then((r) => setNote(r.message), (e: Error) => setNote(e.message))}><Users size={16} aria-hidden />Đặt cho mọi người</Button>}</div>
    </div>
  );
}
