/** Ô chọn dùng chung. Điện thoại dùng bảng chọn có sẵn của máy; máy tính mở bảng riêng, gõ là tìm (không cần dấu).
 *  Bên trong vẫn là <select> thật nên nhãn, bàn phím và trình đọc màn hình hoạt động như thường. */
import { Check, Search } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useId, useRef, useState, type ComponentProps, type KeyboardEvent } from 'react';
import { foldVi } from '@qlbs/rules';

interface Opt { at: number; text: string; group: string; off: boolean }
/** Từ chừng này mục trở lên mới cần ô tìm. */
const MANY = 9;
const read = (el: HTMLSelectElement): Opt[] => [...el.options].flatMap((o, at) => (o.hidden ? [] : [{ at, text: o.text, group: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : '', off: o.disabled }]));
const own = () => matchMedia('(min-width: 64rem) and (hover: hover)').matches;

export function Select({ children, onMouseDown, onKeyDown, ...p }: ComponentProps<'select'>) {
  const id = useId(), el = useRef<HTMLSelectElement>(null), list = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false), [all, setAll] = useState<Opt[]>([]), [q, setQ] = useState(''), [now, setNow] = useState(0), [inBox, setInBox] = useState(false);
  const word = foldVi(q.trim()), shown = word ? all.filter((o) => foldVi(o.text).includes(word) || foldVi(o.group).includes(word)) : all, many = all.length >= MANY, at = Math.min(now, shown.length - 1);
  const show = (typed = '') => {
    const s = el.current; if (!s || s.disabled) return; const l = read(s); if (!l.length) return;
    setAll(l); setQ(typed); setNow(typed ? 0 : Math.max(0, l.findIndex((o) => o.at === s.selectedIndex))); setInBox(!!s.closest('[role=dialog],[role=alertdialog]')); setOpen(true);
  };
  const pick = (o: Opt | undefined) => {
    const s = el.current; if (!s || !o || o.off) return; setOpen(false);
    if (s.selectedIndex !== o.at) { s.selectedIndex = o.at; s.dispatchEvent(new Event('change', { bubbles: true })); }
  };
  const step = (d: number) => { let n = at; do n += d; while (shown[n]?.off); if (!shown[n]) return; setNow(n); list.current?.querySelector(`[data-n="${n}"]`)?.scrollIntoView({ block: 'nearest' }); };
  const keys = (e: KeyboardEvent) => {
    const k = e.key; e.stopPropagation();
    if (k === 'ArrowDown') step(1); else if (k === 'ArrowUp') step(-1); else if (k === 'PageDown') for (let i = 0; i < 8; i++) step(1); else if (k === 'Enter' || (k === ' ' && !many)) pick(shown[at]); else if (k === 'Tab') setOpen(false);
    else if (!many && k.length === 1) { const n = [...shown.keys()].map((i) => (at + 1 + i) % shown.length).find((i) => foldVi(shown[i]!.text.trim()).startsWith(foldVi(k))); if (n !== undefined) setNow(n); return; } else return;
    if (k !== 'Tab') e.preventDefault();
  };
  return <Popover.Root open={open} onOpenChange={setOpen} modal={inBox}>
    <Popover.Anchor asChild><select {...p} ref={el} data-mo={open || undefined}
      onMouseDown={(e) => { onMouseDown?.(e); if (e.button || e.defaultPrevented || !own()) return; e.preventDefault(); el.current?.focus(); if (open) setOpen(false); else show(); }}
      onKeyDown={(e) => { onKeyDown?.(e); if (e.defaultPrevented || e.ctrlKey || e.metaKey || !own()) return; const text = e.key.length === 1 && e.key !== ' '; if (text || [' ', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key)) { e.preventDefault(); show(text && (el.current?.options.length ?? 0) >= MANY ? e.key : ''); } }}>{children}</select></Popover.Anchor>
    <Popover.Portal><Popover.Content align="start" sideOffset={4} collisionPadding={8} aria-label={p['aria-label'] ?? 'Chọn một mục'} onKeyDown={keys}
      onOpenAutoFocus={(e) => { e.preventDefault(); (list.current?.parentElement?.querySelector('input') ?? list.current)?.focus(); list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'center' }); }}
      onCloseAutoFocus={(e) => { e.preventDefault(); el.current?.focus(); }} onPointerDownOutside={(e) => { if (e.target === el.current) e.preventDefault(); }}
      className="z-[60] flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-max min-w-[max(11rem,var(--radix-popover-trigger-width))] max-w-[min(28rem,calc(100vw-1rem))] flex-col rounded-[0.625rem] border border-vien bg-mat shadow-xl outline-none">
      {many && <label className="flex h-10 shrink-0 items-center gap-2 border-b border-vien px-3"><Search size={16} className="shrink-0 text-mo" aria-hidden /><input value={q} onChange={(e) => { setQ(e.target.value); setNow(0); }} role="combobox" aria-expanded aria-controls={`${id}-l`} aria-activedescendant={shown[at] ? `${id}-${shown[at].at}` : undefined} aria-label="Gõ để tìm" placeholder="Gõ để tìm" autoComplete="off" className="min-w-0 flex-1 bg-transparent outline-none" /></label>}
      <div ref={list} id={`${id}-l`} role="listbox" aria-label={p['aria-label'] ?? 'Các mục'} tabIndex={many ? undefined : 0} aria-activedescendant={shown[at] ? `${id}-${shown[at].at}` : undefined} className="min-h-0 overflow-y-auto overscroll-contain p-1 outline-none">
        {shown.map((o, n) => { const on = o.at === el.current?.selectedIndex; return <div key={o.at}>{o.group && o.group !== shown[n - 1]?.group && <p className="px-2.5 pt-2.5 pb-1 text-sm font-semibold text-mo">{o.group}</p>}
          <div id={`${id}-${o.at}`} data-n={n} role="option" aria-selected={on} aria-disabled={o.off || undefined} onMouseMove={() => { if (n !== at) setNow(n); }} onClick={() => pick(o)} className={`flex min-h-8 items-center gap-3 rounded px-2.5 py-1 ${o.off ? 'cursor-not-allowed text-mo opacity-60' : 'cursor-pointer'} ${n === at ? 'bg-chim' : ''} ${on ? 'font-semibold text-chinh-chu' : ''}`}><span className="min-w-0 flex-1 break-words">{word ? o.text.trim() : o.text || 'Để trống'}</span><Check size={16} className={on ? 'shrink-0' : 'invisible shrink-0'} aria-hidden /></div></div>; })}
        {!shown.length && <p className="px-2.5 py-3 text-mo">Không có mục nào khớp với "{q}"</p>}
      </div>
    </Popover.Content></Popover.Portal>
  </Popover.Root>;
}
