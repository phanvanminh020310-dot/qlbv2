import { useMutation } from '@tanstack/react-query';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { TimeRows, type TimeRow, type TimeSheet } from '@qlbs/contracts';
import { Toast } from '../../components/ui.tsx';
import { HttpError, api, queryClient, refresh } from '../../lib/api.ts';
import { sheetKey } from '../../lib/time.ts';

export interface MarkCell { personId: number; day: string; codes?: string[]; note?: string }
export interface ValueCell { personId: number; columnId: number; key: string; value: string }
type Job = { kind: 'marks'; cells: MarkCell[] } | { kind: 'values'; cells: ValueCell[] };
export interface TimeEdit { marks: (cells: MarkCell[], note?: string) => void; values: (cells: ValueCell[]) => void; undo: () => void; canUndo: boolean; say: (text: string) => void; saving: boolean; failed: boolean }
/**
 * Mọi thay đổi trên bảng công đi qua đây: hiện ngay, lưu ngầm lần lượt, làm lại được bằng Ctrl+Z.
 * Máy chủ từ chối thì ô trở về như cũ và nói rõ vì sao.
 */
export function useTimeEdit(x: TimeSheet | undefined): TimeEdit & { ui: ReactNode } {
  const [toast, setToast] = useState<{ text: string; back?: boolean; bad?: boolean } | null>(null), [failed, setFailed] = useState(false), back = useRef<Job[]>([]), [depth, setDepth] = useState(0), waiting = useRef(0), fresh = useRef(new Map<number, TimeRow>()), key = sheetKey(x?.unit.id ?? 0, x?.month ?? '');
  const put = (change: (r: TimeRow) => TimeRow) => queryClient.setQueryData<TimeSheet>(key, (o) => (o ? { ...o, rows: o.rows.map(change) } : o));
  const send = useMutation({
    scope: { id: 'cham-cong' }, mutationFn: ({ job, was }: { job: Job; was: Map<string, string[]>; undo?: boolean; text?: string }) => job.kind === 'marks'
      ? api(TimeRows, '/time/marks', { unitId: x!.unit.id, cells: job.cells.map((c) => ({ ...c, ...(c.codes ? { was: was.get(`${c.personId}|${c.day}`) } : {}) })) }, 'PUT')
      : api(TimeRows, '/time/values', { unitId: x!.unit.id, month: x!.month, cells: job.cells.map(({ personId, columnId, value }) => ({ personId, columnId, value })) }, 'PUT'),
    onSuccess: (r, v) => { setFailed(false); for (const row of r.rows) fresh.current.set(row.id, row); if (v.text) setToast({ text: v.text, back: !v.undo }); },
    onError: (e, v) => { setFailed(e instanceof HttpError && e.status === 0); if (!v.undo) { back.current.pop(); setDepth(back.current.length); } setToast({ text: e.message, bad: true }); },
    // Chờ mọi lần lưu xong mới lấy số của máy chủ, để lần gõ sau không bị kết quả của lần trước ghi đè.
    onSettled: async (_, e) => { waiting.current--; if (e) { fresh.current.clear(); if (!waiting.current) await refresh('time'); else await queryClient.invalidateQueries({ queryKey: key, refetchType: 'none' }); return; } if (!waiting.current) { const got = new Map(fresh.current); fresh.current.clear(); put((r) => got.get(r.id) ?? r); void queryClient.invalidateQueries({ queryKey: ['time', 'units'] }); if (queryClient.getQueryState(key)?.isInvalidated) await queryClient.refetchQueries({ queryKey: key }); } },
  });
  const run = (job: Job, undo: boolean, text?: string) => {
    if (!x || !job.cells.length) return; const rows = new Map(queryClient.getQueryData<TimeSheet>(key)!.rows.map((r) => [r.id, r])), was = new Map<string, string[]>(); let inverse: Job;
    if (job.kind === 'marks') {
      const cells = job.cells.filter((c) => { const r = rows.get(c.personId); return r && ((c.codes && [...c.codes].sort().join() !== [...(r.marks[c.day] ?? [])].sort().join()) || (c.note !== undefined && c.note !== (r.notes[c.day] ?? ''))); }); if (!cells.length) return; job = { kind: 'marks', cells };
      inverse = { kind: 'marks', cells: cells.map((c) => { const r = rows.get(c.personId)!; was.set(`${c.personId}|${c.day}`, r.marks[c.day] ?? []); return { personId: c.personId, day: c.day, ...(c.codes ? { codes: r.marks[c.day] ?? [] } : {}), ...(c.note !== undefined ? { note: r.notes[c.day] ?? '' } : {}) }; }) };
      put((r) => { const mine = cells.filter((c) => c.personId === r.id); if (!mine.length) return r; const marks = { ...r.marks }, notes = { ...r.notes }; for (const c of mine) { if (c.codes?.length) marks[c.day] = c.codes; else if (c.codes) delete marks[c.day]; if (c.note) notes[c.day] = c.note; else if (c.note === '') delete notes[c.day]; } return { ...r, marks, notes }; });
    } else {
      const cells = job.cells.filter((c) => { const r = rows.get(c.personId); return r && String(r.values[c.key] ?? '') !== c.value.replace(',', '.'); }); if (!cells.length) return; job = { kind: 'values', cells };
      inverse = { kind: 'values', cells: cells.map((c) => ({ ...c, value: String(rows.get(c.personId)!.values[c.key] ?? '') })) }; put((r) => { const mine = cells.filter((c) => c.personId === r.id); return mine.length ? { ...r, values: { ...r.values, ...Object.fromEntries(mine.map((c) => [c.key, c.value])) } } : r; });
    }
    if (!undo) { back.current = [...back.current.slice(-49), inverse]; setDepth(back.current.length); } setToast(null); waiting.current++; send.mutate({ job, was, undo, text });
  };
  const close = useCallback(() => setToast(null), []), undo = () => { const j = back.current.pop(); setDepth(back.current.length); if (j) run(j, true, 'Đã làm lại như cũ'); };
  return { marks: (cells, text) => run({ kind: 'marks', cells }, false, text), values: (cells) => run({ kind: 'values', cells }, false), undo, canUndo: depth > 0, say: (text) => setToast({ text, bad: true }), saving: send.isPending, failed, ui: toast && <Toast onClose={close} {...(toast.back && depth ? { action: 'Hoàn tác', onAction: undo } : {})}><p className="font-medium">{toast.text}</p></Toast> };
}
