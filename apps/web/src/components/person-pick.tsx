import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { matches } from '../lib/nav.ts';
import { cx } from './ui.tsx';

export interface PickItem { id: number; name: string; note?: ReactNode; tone?: 'canh' | 'gap'; off?: boolean }
/** Gõ vài chữ của tên (không cần dấu), Enter là chọn. Mũi tên lên xuống để đổi mục. */
export function PersonPick({ label, items, onPick, placeholder = 'Gõ tên, Enter để chọn', autoFocus, error, hideLabel, keepOpen, disabled }: { label: string; items: PickItem[]; onPick: (id: number) => void; placeholder?: string; autoFocus?: boolean; error?: string; hideLabel?: boolean; keepOpen?: boolean; disabled?: boolean }) {
  const id = useId(), [q, setQ] = useState(''), [at, setAt] = useState(0), [open, setOpen] = useState(false), box = useRef<HTMLUListElement>(null);
  const list = useMemo(() => (q.trim() ? items.filter((i) => matches(i.name, q)) : items).slice(0, 60), [items, q]), shown = open || keepOpen, now = Math.min(at, list.length - 1);
  const pick = (i: PickItem | undefined) => { if (!i || i.off) return; onPick(i.id); setQ(''); setAt(0); if (!keepOpen) setOpen(false); };
  const move = (d: number) => { const n = Math.max(0, Math.min(list.length - 1, now + d)); setAt(n); box.current?.children[n]?.scrollIntoView({ block: 'nearest' }); };
  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'mb-1.5 block font-medium'}>{label}</label>
      <input id={id} role="combobox" autoComplete="off" autoFocus={autoFocus} disabled={disabled} aria-expanded={shown} aria-controls={`${id}-l`} aria-activedescendant={shown && list[now] ? `${id}-${list[now].id}` : undefined} aria-invalid={!!error} value={q} placeholder={placeholder}
        onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); if (shown) move(1); else setOpen(true); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); } else if (e.key === 'Enter') { e.preventDefault(); if (shown) pick(list[now]); } else if (e.key === 'Escape' && open && !keepOpen) { e.preventDefault(); e.stopPropagation(); setOpen(false); } }}
        className={cx('h-11 w-full rounded-md border bg-mat px-3 lg:h-9', error ? 'border-gap' : 'border-vien-o')} />
      {error && <p className="mt-1.5 text-sm text-gap">{error}</p>}
      {shown && <ul ref={box} id={`${id}-l`} role="listbox" aria-label={label} className={cx('overflow-y-auto overscroll-contain', keepOpen ? 'mt-1.5 max-h-72' : 'absolute inset-x-0 top-full z-30 mt-1 max-h-64 rounded-md border border-vien bg-mat p-1 shadow-xl')}>
        {list.map((i, n) => <li key={i.id} id={`${id}-${i.id}`} role="option" aria-selected={n === now} aria-disabled={i.off} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)} onMouseMove={() => setAt(n)}
          className={cx('flex min-h-11 items-center justify-between gap-3 rounded px-2.5 py-1 lg:min-h-8', n === now && 'bg-chim', i.off ? 'cursor-not-allowed' : 'cursor-pointer')}><span className={cx('min-w-0 truncate', i.off && 'text-mo')}>{i.name}</span>{i.note && <span className={cx('max-w-[60%] text-right text-sm', i.tone === 'gap' ? 'text-gap' : i.tone === 'canh' ? 'text-canh' : 'text-mo')}>{i.note}</span>}</li>)}
        {!list.length && <li className="px-2.5 py-3 text-mo">Không có ai khớp với "{q}"</li>}
      </ul>}
    </div>
  );
}
