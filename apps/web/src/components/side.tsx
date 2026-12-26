import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Sheet } from './sheet.tsx';

export function useWide(query = '(min-width: 80rem)') {
  const [wide, set] = useState(() => matchMedia(query).matches);
  useEffect(() => { const m = matchMedia(query), h = () => set(m.matches); m.addEventListener('change', h); return () => m.removeEventListener('change', h); }, [query]);
  return wide;
}
/** Danh sách bên trái, chi tiết bên phải. Màn hình hẹp thì chi tiết phủ lên danh sách. */
export function Split({ children, side, title, note, onClose }: { children: ReactNode; side: ReactNode | null; title: string; note?: ReactNode; onClose: () => void }) {
  const wide = useWide(), box = useRef<HTMLElement>(null);
  useEffect(() => { if (!side || !wide) return; const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')) onClose(); }; addEventListener('keydown', h); return () => removeEventListener('keydown', h); }, [side, wide, onClose]);
  if (!wide) return <><div className="@container min-w-0">{children}</div>{side && <Sheet title={title} note={note} open onClose={onClose}><div className="min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]">{side}</div></Sheet>}</>;
  return (
    <div className={side ? 'grid grid-cols-[minmax(0,1fr)_26rem] items-start gap-4' : ''}>
      <div className="@container min-w-0">{children}</div>
      {side && <aside ref={box} aria-label={title} className="khoi vao-nhe sticky top-[7.75rem] flex max-h-[calc(100dvh-8.75rem)] flex-col">
        <div className="flex items-start gap-3 border-b border-vien py-3 pr-2 pl-4"><div className="min-w-0 flex-1"><h2 className="text-lg leading-snug font-semibold">{title}</h2>{note && <p className="text-mo">{note}</p>}</div><button type="button" onClick={onClose} aria-label="Đóng" className="grid size-9 place-items-center rounded-md hover:bg-chim"><X size={18} aria-hidden /></button></div>
        <div className="min-h-0 flex-1 overflow-y-auto">{side}</div>
      </aside>}
    </div>
  );
}
export const Part = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => <section className="border-b border-vien px-4 py-3.5 last:border-0"><div className="mb-2 flex min-h-8 items-center justify-between gap-3"><h3 className="font-semibold">{title}</h3>{action}</div>{children}</section>;
export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-2">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-mo">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>;
