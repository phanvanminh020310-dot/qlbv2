import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { z } from 'zod';
import { HttpError, api } from '../lib/api.ts';
import { Alert, Button, Confirm } from './ui.tsx';

/** Tấm trượt bên phải trên máy tính, cả màn hình trên điện thoại. */
export function Sheet({ title, note, open, onClose, children, foot, wide, center }: { title: string; note?: ReactNode; open: boolean; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean; /** Nằm giữa màn hình thay vì trượt bên phải; điện thoại vẫn cả màn hình. */ center?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/45" />
        <Dialog.Content aria-describedby={undefined} onInteractOutside={(e) => e.preventDefault()} className={center ? `fixed inset-0 z-40 flex w-full flex-col bg-mat shadow-2xl outline-none sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[92dvh] sm:w-[calc(100vw-2rem)] sm:-translate-1/2 sm:overflow-hidden sm:rounded-[0.875rem] ${wide ? 'sm:max-w-[72rem]' : 'sm:max-w-[44rem]'}` : `fixed inset-y-0 right-0 z-40 flex w-full flex-col bg-mat shadow-2xl outline-none ${wide ? 'sm:max-w-[56rem]' : 'sm:max-w-[36rem]'}`}>
          <div className={`flex gap-3 border-b border-vien px-4 py-3 sm:px-5 ${note ? 'items-start' : 'items-center'}`}><div className="min-w-0 flex-1"><Dialog.Title className="text-lg leading-snug font-semibold">{title}</Dialog.Title>{note && <p className="text-mo">{note}</p>}</div><Dialog.Close aria-label="Đóng" className="-mr-2 flex size-11 items-center justify-center rounded-md hover:bg-chim"><X size={20} /></Dialog.Close></div>
          {children}{foot}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export interface FormState<T> { v: T; set: (p: Partial<T>) => void; err: Record<string, string> }
/** Biểu mẫu thêm, sửa: kiểm tra bằng đúng quy tắc của máy chủ, báo lỗi tại ô, hỏi lại khi đóng mà chưa lưu. */
export function FormSheet<T extends object>({ title, note, initial, schema, path, method, save = 'Lưu', onClose, onSaved, children, wide, center, readOnly, saveClean }: {
  title: string; note?: ReactNode; initial: T; schema: z.ZodType; path: string; method: 'POST' | 'PUT'; save?: string | ((v: T) => string); onClose: () => void; onSaved: (r: { message: string; id?: number; temporaryPassword?: string }) => void | Promise<unknown>; children: (f: FormState<T>) => ReactNode; wide?: boolean; center?: boolean; readOnly?: string; /** Cho lưu cả khi chưa sửa gì. */ saveClean?: boolean;
}) {
  const [base] = useState(initial), [v, setV] = useState(initial), [err, setErr] = useState<Record<string, string>>({}), [leave, setLeave] = useState(false), form = useRef<HTMLFormElement>(null);
  const dirty = JSON.stringify(v) !== JSON.stringify(base);
  const send = useMutation({
    mutationFn: (body: unknown) => api(null, path, body, method) as Promise<{ message: string; id?: number; temporaryPassword?: string }>,
    onSuccess: (r) => onSaved(r), onError: (e) => { if (e instanceof HttpError) setErr(e.fields); },
  });
  useEffect(() => { if (Object.keys(err).length) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [err]);
  useEffect(() => { if (!dirty) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h); }, [dirty]);
  const close = () => { if (send.isPending) return; if (dirty && !send.isSuccess) setLeave(true); else onClose(); };
  return (
    <Sheet title={title} note={note} open onClose={close} wide={wide} center={center}>
      <form ref={form} noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => {
        e.preventDefault(); if (readOnly) return;
        const r = schema.safeParse(v);
        if (!r.success) { setErr(Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message]).reverse())); return; }
        setErr({}); send.mutate(r.data);
      }}>
        {/* Khung giữa cao theo nội dung; fieldset không tự cuộn được khi chiều cao chưa cố định nên cuộn ở lớp bọc. */}
        <div className={center ? 'min-h-0 flex-1 overflow-y-auto' : 'contents'}><fieldset disabled={!!readOnly || send.isPending} className={`flex flex-col gap-4 p-4 *:shrink-0 sm:p-5 ${center ? 'min-w-0' : 'min-h-0 flex-1 overflow-y-auto'}`}>
          {readOnly && <p className="rounded-md bg-chim px-3.5 py-2.5">{readOnly}</p>}
          {children({ v, set: (p) => { setV((o) => ({ ...o, ...p })); setErr((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !(k in p)))); }, err })}
        </fieldset></div>
        <div className="flex flex-col gap-2.5 border-t border-vien px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
          {send.error && <Alert>{send.error.message}</Alert>}
          {!send.error && Object.keys(err).length > 0 && <Alert>Còn ô chưa đúng, xem phần chữ đỏ phía trên.</Alert>}
          <div className="flex justify-end gap-2"><Button onClick={close}>Đóng</Button>{!readOnly && <Button type="submit" kind="primary" busy={send.isPending} disabled={method === 'PUT' && !dirty && !saveClean}>{typeof save === 'function' ? save(v) : save}</Button>}</div>
        </div>
      </form>
      <Confirm open={leave} onOpenChange={setLeave} title="Đóng mà không lưu?" text={<p>Những gì vừa sửa trong biểu mẫu này sẽ mất.</p>} action="Bỏ phần vừa sửa" danger onConfirm={onClose} />
    </Sheet>
  );
}
