import { useMutation } from '@tanstack/react-query';
import { useCallback, useState, type ReactNode } from 'react';
import type { DutyBoard } from '@qlbs/contracts';
import { Area, Confirm, Toast } from '../../components/ui.tsx';
import { HttpError, api, refresh } from '../../lib/api.ts';
import type { BoardIndex } from '../../lib/duty.ts';

export interface Slot { postId: number; personId: number }
export interface Change { remove: Slot[]; add: Slot[] }
/**
 * Mọi thay đổi người trong lịch đi qua đây: lưu ngay, cho hoàn tác.
 * Chỉ hỏi thêm khi thật cần: lịch đã chốt, ca đã qua, hoặc vướng quy định.
 */
export function useDutyEdit(b: DutyBoard | undefined, x: BoardIndex | null): { edit: (c: Change) => void; busy: boolean; ui: ReactNode } {
  const [ask, setAsk] = useState<{ c: Change; why: string; anyway: boolean } | null>(null), [reason, setReason] = useState(''), [done, setDone] = useState<{ text: string; warn: string[]; back?: Change } | null>(null);
  const send = useMutation({
    mutationFn: (v: { c: Change; reason: string; anyway: boolean; undo?: boolean }) => api(null, `/duty/weeks/${b!.week!.id}/people`, { ...v.c, reason: v.reason, anyway: v.anyway }) as Promise<{ message: string; warnings: string[] }>,
    onSuccess: async (r, v) => { setAsk(null); setReason(''); setDone({ text: v.undo ? 'Đã làm lại như cũ' : r.message, warn: r.warnings, ...(v.undo ? {} : { back: { remove: v.c.add, add: v.c.remove } }) }); await refresh('duty'); },
    onError: async (e, v) => { await refresh('duty'); if (e instanceof HttpError && b?.canRun && (e.fields.rule || e.fields.reason)) setAsk({ c: v.c, why: e.message, anyway: !!e.fields.rule }); else { setAsk(null); setDone({ text: e.message, warn: [] }); } },
  });
  const late = (c: Change) => !!b?.week && (b.week.locked || (b.week.state !== 'DRAFT' && [...c.add, ...c.remove].some((s) => (x?.posts.get(s.postId)?.start ?? Infinity) <= Date.now())));
  const edit = (c: Change, undo = false) => { if (!c.add.length && !c.remove.length) return; setDone(null); if (late(c)) setAsk({ c, why: b!.week!.locked ? 'Lịch tuần này đã chốt. Thay đổi sẽ báo ngay cho bác sĩ liên quan.' : 'Ca này đã bắt đầu hoặc đã qua.', anyway: false }); else send.mutate({ c, reason: '', anyway: false, undo }); };
  const close = useCallback(() => setDone(null), []);
  return { edit, busy: send.isPending, ui: <>
    {ask && <Confirm open onOpenChange={(v) => { if (!v) setAsk(null); }} title={ask.anyway ? 'Vướng quy định xếp lịch' : 'Sửa lịch đã chốt'} text={<p>{ask.why}</p>} action={ask.anyway ? 'Vẫn xếp' : 'Lưu thay đổi'} busy={send.isPending} onConfirm={() => { if (reason.trim()) send.mutate({ c: ask.c, reason: reason.trim(), anyway: ask.anyway }); else document.getElementById('ly-do')?.querySelector('textarea')?.focus(); }}><div id="ly-do"><Area label="Lý do thay đổi" value={reason} onChange={(e) => setReason(e.target.value)} hint="Bắt buộc, sẽ ghi vào nhật ký lịch" maxLength={500} autoFocus /></div></Confirm>}
    {done && <Toast onClose={close} {...(done.back ? { action: 'Hoàn tác', onAction: () => edit(done.back!, true) } : {})}><p className="font-medium">{done.text}</p>{done.warn.length > 0 && <p className="text-sm text-thanh-chu">{done.warn.slice(0, 3).join('. ')}</p>}</Toast>}
  </> };
}
