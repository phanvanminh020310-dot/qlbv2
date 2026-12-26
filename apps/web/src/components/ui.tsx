import { ChevronLeft, ChevronRight, Loader2, RotateCw, Search, TriangleAlert, X } from 'lucide-react';
import { AlertDialog } from 'radix-ui';
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Select } from './select.tsx';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const KIND = {
  primary: 'bg-chinh text-white font-semibold hover:bg-chinh-dam',
  plain: 'border border-vien bg-mat hover:bg-mat2',
  quiet: 'hover:bg-chim',
  danger: 'bg-gap font-semibold text-mat hover:opacity-90',
  warn: 'border border-vien bg-mat text-gap hover:bg-gap-nhat',
  dock: 'border border-white/30 text-white hover:bg-white/15',
};
export const buttonClass = (kind: keyof typeof KIND = 'plain', extra?: string) =>
  cx('inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3.5 whitespace-nowrap disabled:opacity-55 lg:min-h-9', KIND[kind], extra);
export function Button({ kind = 'plain', busy, className, children, disabled, type = 'button', ...p }: ComponentProps<'button'> & { kind?: keyof typeof KIND; busy?: boolean }) {
  return <button type={type} disabled={disabled || busy} className={buttonClass(kind, className)} {...p}>{busy && <Loader2 size={17} className="animate-spin" aria-hidden />}{children}</button>;
}
export function Field({ label, error, hint, ...p }: ComponentProps<'input'> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">{label}</label>
      <input id={id} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-n` : undefined}
        className={cx('h-11 w-full lg:h-9 rounded-md border bg-mat px-3', error ? 'border-gap' : 'border-vien-o')} {...p} />
      {(error || hint) && <p id={`${id}-n`} className={cx('mt-1.5 text-sm', error ? 'text-gap' : 'text-mo')}>{error ?? hint}</p>}
    </div>
  );
}
export const box = 'h-11 rounded-md border border-vien-o bg-mat px-3 lg:h-9';
export function Pick({ label, error, hint, children, ...p }: ComponentProps<'select'> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">{label}</label>
      <Select id={id} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-n` : undefined} className={cx('h-11 w-full lg:h-9 rounded-md border bg-mat px-2.5', error ? 'border-gap' : 'border-vien-o')} {...p}>{children}</Select>
      {(error || hint) && <p id={`${id}-n`} className={cx('mt-1.5 text-sm', error ? 'text-gap' : 'text-mo')}>{error ?? hint}</p>}
    </div>
  );
}
/** Chọn một trong vài mục, thấy hết các mục cùng lúc. */
export function Segment<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: { id: T; label: ReactNode }[]; onChange: (v: T) => void; className?: string }) {
  return <div role="group" aria-label={label} className={cx('cuon-an flex gap-1 self-start overflow-x-auto rounded-md bg-chim p-1 max-sm:w-full', className)}>{options.map((o) => <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)} className={cx('min-h-10 rounded px-3 whitespace-nowrap max-sm:flex-1 lg:min-h-7', o.id === value ? 'bg-mat font-semibold' : 'text-mo hover:text-chu')}>{o.label}</button>)}</div>;
}
export function Pager({ page, pages, onPage, back = 'Trước', next = 'Sau' }: { page: number; pages: number; onPage: (p: number) => void; back?: string; next?: string }) {
  return pages < 2 ? null : <div className="flex items-center justify-between gap-3 border-t border-vien px-3 py-2 lg:justify-end"><Button disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={17} aria-hidden />{back}</Button><span>Trang {page.toLocaleString('vi-VN')} trên {pages.toLocaleString('vi-VN')}</span><Button disabled={page >= pages} onClick={() => onPage(page + 1)}>{next}<ChevronRight size={17} aria-hidden /></Button></div>;
}
export const SearchBox = ({ className, ...p }: Omit<ComponentProps<'input'>, 'type'>) => <label className={cx(box, 'flex items-center gap-2 focus-within:outline-2 focus-within:outline-chinh', className)}><Search size={17} className="shrink-0 text-mo" aria-hidden /><input {...p} className="min-w-0 flex-1 bg-transparent outline-none" /></label>;
export const Check = ({ label, note, className, ...p }: Omit<ComponentProps<'input'>, 'type'> & { label: ReactNode; note?: ReactNode }) => (
  <label className={cx('flex min-h-11 items-start gap-2.5 rounded-md px-2 py-2 lg:min-h-9 lg:py-1.5', p.disabled ? 'opacity-60' : 'cursor-pointer hover:bg-mat2', className)}>
    <input type="checkbox" className="mt-0.5 size-[1.125rem] shrink-0 accent-chinh" {...p} /><span className="min-w-0"><span className="block">{label}</span>{note && <span className="block text-sm text-mo">{note}</span>}</span>
  </label>
);
/** Hỏi lại trước việc khó quay lui. Nút xác nhận gọi đúng tên việc sẽ làm. */
export function Confirm({ title, text, action, danger, busy, error, open, onOpenChange, onConfirm, children }: { title: string; text: ReactNode; action: string; danger?: boolean; busy?: boolean; error?: string; open: boolean; onOpenChange: (v: boolean) => void; onConfirm: () => void; children?: ReactNode }) {
  return (
    <AlertDialog.Root open={open} onOpenChange={(v) => { if (!busy) onOpenChange(v); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/45" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[min(30rem,calc(100vw-1.5rem))] -translate-1/2 flex-col gap-3.5 overflow-y-auto rounded-[0.875rem] bg-mat p-5 shadow-2xl">
          <AlertDialog.Title className="text-lg font-semibold">{title}</AlertDialog.Title>
          <AlertDialog.Description asChild><div className="flex flex-col gap-2">{text}</div></AlertDialog.Description>
          {children}{error && <Alert>{error}</Alert>}
          <div className="mt-1 flex flex-wrap justify-end gap-2 max-sm:flex-col-reverse"><AlertDialog.Cancel asChild><Button disabled={busy}>Không làm</Button></AlertDialog.Cancel><Button kind={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>{action}</Button></div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
/** Mật khẩu tạm chỉ hiện một lần. */
export function Secret({ value }: { value: string }) {
  const [ok, setOk] = useState(false);
  // Trang mở bằng http thì trình duyệt không cho chép tự động; khi đó bôi đen để chép tay.
  const copy = navigator.clipboard ? () => void navigator.clipboard.writeText(value).then(() => setOk(true)) : null;
  return <div className="flex flex-wrap items-center gap-2 rounded-md bg-chim px-3 py-2"><code className="flex-1 text-lg font-semibold tracking-wide select-all">{value}</code>{copy && <Button onClick={copy}>{ok ? 'Đã chép' : 'Chép'}</Button>}</div>;
}
export const Done = ({ children }: { children: ReactNode }) => <p role="status" className="rounded-md bg-tot-nhat px-3.5 py-2.5 font-medium text-tot">{children}</p>;
/** Còn dùng thì chỉ ghi nhạt, ngừng dùng mới cần chú ý. */
export const InUse = ({ on }: { on: boolean }) => on ? <span className="text-mo">Đang dùng</span> : <Tag>Ngừng dùng</Tag>;
export const Tag = ({ tone = 'mo', children }: { tone?: 'tot' | 'gap' | 'canh' | 'mo'; children: ReactNode }) => <span className={cx('rounded px-2 py-0.5 text-sm font-medium whitespace-nowrap', { tot: 'bg-tot-nhat text-tot', gap: 'bg-gap-nhat text-gap', canh: 'bg-canh-nhat text-canh', mo: 'bg-chim text-mo' }[tone])}>{children}</span>;
export const table = 'w-full border-separate border-spacing-0 text-left [&_td]:border-b [&_td]:border-vien [&_td]:px-3 [&_td]:h-10 [&_td]:py-1.5 [&_th]:border-b [&_th]:border-vien [&_th]:px-3 [&_th]:h-9 [&_th]:text-sm [&_th]:font-medium [&_th]:whitespace-nowrap [&_th]:text-mo [&_tr:last-child_td]:border-b-0';
export const bytes = (n: number) => n >= 1e9 ? `${(n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} GB` : n >= 1e6 ? `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1e3)).toLocaleString('vi-VN')} KB`;
export function PageHeader({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
      <h1 className="text-xl leading-tight font-semibold tracking-[-.01em]">{title}</h1>
      {note && <p className="text-mo">{note}</p>}
      {children && <div className="flex flex-wrap items-center gap-2 lg:ml-auto">{children}</div>}
    </div>
  );
}
export const Alert = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="flex items-start gap-2.5 rounded-md bg-gap-nhat px-3.5 py-2.5 font-medium text-gap"><TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden /><div>{children}</div></div>
);
export const Loading = ({ label }: { label: string }) => (
  <div role="status" className="flex min-h-40 items-center justify-center gap-2.5 text-mo"><Loader2 size={20} className="animate-spin" aria-hidden />{label}</div>
);
export const Failed = ({ error, retry }: { error: Error; retry: () => void }) => (
  <div className="flex min-h-40 flex-col items-center justify-center gap-3 p-6 text-center"><p role="alert">{error.message}</p><Button onClick={retry}><RotateCw size={16} aria-hidden />Tải lại</Button></div>
);
/** Thanh thao tác ở đáy: luôn nói đang chọn gì và làm được gì. */
export function Dock({ title, note, children, onClose }: { title: string; note: ReactNode; children?: ReactNode; onClose?: () => void }) {
  const el = useRef<HTMLElement>(null);
  // Báo chiều cao để dòng thông báo nằm phía trên, không che các nút.
  useEffect(() => { const root = document.documentElement.style, o = new ResizeObserver(() => root.setProperty('--dock', `${el.current?.offsetHeight ?? 0}px`)); o.observe(el.current!); return () => { o.disconnect(); root.removeProperty('--dock'); }; }, []);
  return (
    <section ref={el} aria-label="Mục đang chọn" className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 mt-auto flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-[0.875rem] bg-thanh py-2.5 pr-3 pl-4 text-thanh-chu lg:bottom-3 lg:min-h-16">
      <div role="status" className={cx('min-w-0', onClose && 'max-lg:pr-10')}><p className="font-semibold text-white">{title}</p><p className="text-sm break-words">{note}</p></div>
      {children && <div className="flex flex-wrap gap-1.5 lg:ml-auto">{children}</div>}
      {onClose && <button type="button" onClick={onClose} aria-label="Bỏ chọn" className="grid size-11 place-items-center rounded-md text-white hover:bg-white/15 max-lg:absolute max-lg:top-1 max-lg:right-1 lg:size-9"><X size={18} aria-hidden /></button>}
    </section>
  );
}
export const when = (iso: string | null) => iso ? new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Chưa đăng nhập';
/** Kết quả vừa làm, kèm nút làm lại như cũ. Tự ẩn, nhưng dừng lại khi đang trỏ vào. */
export function Toast({ children, action, onAction, onClose }: { children: ReactNode; action?: string; onAction?: () => void; onClose: () => void }) {
  const [hold, setHold] = useState(false);
  useEffect(() => { if (hold) return; const t = setTimeout(onClose, 8_000); return () => clearTimeout(t); }, [hold, onClose, children]);
  return <div role="status" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)} className="fixed inset-x-3 bottom-[calc(4.75rem+var(--dock,0px)+env(safe-area-inset-bottom))] z-50 mx-auto flex w-fit max-w-xl items-center gap-2 rounded-[0.875rem] bg-thanh py-2 pr-2 pl-4 text-white shadow-2xl lg:bottom-[calc(1.25rem+var(--dock,0px))]"><div className="min-w-0 py-1">{children}</div>{action && <Button kind="dock" onClick={onAction}>{action}</Button>}<button type="button" onClick={onClose} aria-label="Đóng thông báo" className="grid size-9 shrink-0 place-items-center rounded-md hover:bg-white/15"><X size={17} aria-hidden /></button></div>;
}
export function Area({ label, error, hint, ...p }: ComponentProps<'textarea'> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  return <div><label htmlFor={id} className="mb-1.5 block font-medium">{label}</label><textarea id={id} rows={2} aria-invalid={!!error} className={cx('w-full rounded-md border bg-mat px-3 py-2', error ? 'border-gap' : 'border-vien-o')} {...p} />{(error || hint) && <p className={cx('mt-1 text-sm', error ? 'text-gap' : 'text-mo')}>{error ?? hint}</p>}</div>;
}
export const menuRow = 'flex min-h-11 cursor-pointer items-center gap-2.5 rounded px-2.5 outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-chim lg:min-h-9';
export const menuBox = 'z-50 min-w-56 rounded-md border border-vien bg-mat p-1.5 shadow-xl';
