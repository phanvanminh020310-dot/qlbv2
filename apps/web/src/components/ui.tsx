import { Loader2, RotateCw, TriangleAlert } from 'lucide-react';
import { useId, type ComponentProps, type ReactNode } from 'react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const KIND = {
  primary: 'bg-chinh text-white font-semibold hover:bg-chinh-dam',
  plain: 'border border-vien bg-mat hover:bg-mat2',
  quiet: 'hover:bg-chim',
  dock: 'border border-white/30 text-white hover:bg-white/15',
};
export const buttonClass = (kind: keyof typeof KIND = 'plain', extra?: string) =>
  cx('inline-flex min-h-11 items-center justify-center gap-2 rounded-[5px] px-3.5 whitespace-nowrap disabled:opacity-55 lg:min-h-9', KIND[kind], extra);
export function Button({ kind = 'plain', busy, className, children, disabled, type = 'button', ...p }: ComponentProps<'button'> & { kind?: keyof typeof KIND; busy?: boolean }) {
  return <button type={type} disabled={disabled || busy} className={buttonClass(kind, className)} {...p}>{busy && <Loader2 size={17} className="animate-spin" aria-hidden />}{children}</button>;
}
export function Field({ label, error, hint, ...p }: ComponentProps<'input'> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">{label}</label>
      <input id={id} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-n` : undefined}
        className={cx('h-11 w-full rounded-[5px] border bg-mat px-3', error ? 'border-gap' : 'border-vien-o')} {...p} />
      {(error || hint) && <p id={`${id}-n`} className={cx('mt-1.5 text-sm', error ? 'text-gap' : 'text-mo')}>{error ?? hint}</p>}
    </div>
  );
}
export function PageHeader({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
      <h1 className="text-[1.375rem] leading-tight font-semibold tracking-[-.015em] lg:text-2xl">{title}</h1>
      {note && <p className="text-mo">{note}</p>}
      {children && <div className="flex flex-wrap items-center gap-2 lg:ml-auto">{children}</div>}
    </div>
  );
}
export const Alert = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="flex items-start gap-2.5 rounded-[5px] bg-gap-nhat px-3.5 py-2.5 font-medium text-gap"><TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden /><div>{children}</div></div>
);
export const Loading = ({ label }: { label: string }) => (
  <div role="status" className="flex min-h-40 items-center justify-center gap-2.5 text-mo"><Loader2 size={20} className="animate-spin" aria-hidden />{label}</div>
);
export const Failed = ({ error, retry }: { error: Error; retry: () => void }) => (
  <div className="flex min-h-40 flex-col items-center justify-center gap-3 p-6 text-center"><p role="alert">{error.message}</p><Button onClick={retry}><RotateCw size={16} aria-hidden />Tải lại</Button></div>
);
/** Thanh thao tác ở đáy: luôn nói đang chọn gì và làm được gì. */
export function Dock({ title, note, children }: { title: string; note: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label="Mục đang chọn" className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 mt-auto flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-lg bg-thanh py-2.5 pr-3 pl-4 text-thanh-chu lg:bottom-3 lg:min-h-16">
      <div role="status" className="min-w-0"><p className="font-semibold text-white">{title}</p><p className="text-sm break-words">{note}</p></div>
      {children && <div className="flex flex-wrap gap-1.5 lg:ml-auto">{children}</div>}
    </section>
  );
}
export const when = (iso: string | null) => iso ? new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Chưa đăng nhập';
