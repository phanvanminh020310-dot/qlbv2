import { useMutation } from '@tanstack/react-query';
import { Paperclip, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { TASK_ACTS, type TaskAct } from '@qlbs/rules';
import { ACCEPT, upload } from '../../components/talk.tsx';
import { Area, Button, Confirm } from '../../components/ui.tsx';
import { HttpError, api } from '../../lib/api.ts';

/** Những bước làm ngay không cần hỏi thêm. */
export const quick = (a: TaskAct) => a === 'start' || a === 'give' || a === 'approve';
const TEXT: Partial<Record<TaskAct, string>> = { send: 'Người giao sẽ được báo để duyệt.', finish: 'Ghi lại kết quả nếu cần xem về sau.', back: 'Việc trở lại người làm kèm yêu cầu của bạn.', decline: 'Việc trở lại người giao để giao người khác.', pause: 'Việc vẫn nằm trong danh sách, làm tiếp lúc nào cũng được.', cancel: 'Việc dừng hẳn. Những người liên quan được báo.', reopen: 'Việc trở lại trạng thái đang làm.' };
export function FilePick({ files, onChange, label = 'Đính kèm tệp' }: { files: File[]; onChange: (l: File[]) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return <div><input ref={ref} type="file" multiple hidden accept={ACCEPT} onChange={(e) => { onChange([...files, ...(e.target.files ?? [])]); e.target.value = ''; }} /><Button onClick={() => ref.current?.click()}><Paperclip size={16} aria-hidden />{label}</Button>{files.length > 0 && <ul className="mt-2">{files.map((f, i) => <li key={`${f.name}${i}`} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{f.name}</span><button type="button" aria-label={`Bỏ ${f.name}`} onClick={() => onChange(files.filter((_, k) => k !== i))} className="grid size-11 place-items-center rounded-md hover:bg-chim lg:size-9"><X size={16} aria-hidden /></button></li>)}</ul>}</div>;
}
export const doAct = (id: number, act: TaskAct, p: { reason?: string; result?: string } = {}) => api(null, `/tasks/${id}/act`, { act, ...p }) as Promise<{ message: string }>;
export function ActDialog({ task, act, onClose, onDone }: { task: { id: number; code: string; title: string }; act: TaskAct; onClose: () => void; onDone: (m: string) => void }) {
  const [text, setText] = useState(''), [files, setFiles] = useState<File[]>([]), rule = TASK_ACTS[act], result = act === 'send' || act === 'finish';
  const go = useMutation({ mutationFn: async () => { if (files.length) { await upload('task', task.id, files); setFiles([]); } return doAct(task.id, act, result ? { result: text } : { reason: text }); }, onSuccess: (r) => onDone(r.message) }), field = go.error instanceof HttpError ? go.error.fields.reason ?? go.error.fields.result : undefined;
  return <Confirm open onOpenChange={(v) => { if (!v && !go.isPending) onClose(); }} title={rule.label} text={<><p className="font-medium">{task.title}</p><p>{TEXT[act]}</p></>} action={rule.label} danger={act === 'cancel'} busy={go.isPending} error={field ? undefined : go.error?.message} onConfirm={() => go.mutate()}>
    <Area label={result ? 'Kết quả' : act === 'back' ? 'Cần làm lại gì' : 'Lý do'} rows={result ? 5 : 3} value={text} error={field} maxLength={result ? 10_000 : 1000} autoFocus onChange={(e) => setText(e.target.value)} />{result && <FilePick files={files} onChange={setFiles} label="Đính kèm tệp kết quả" />}</Confirm>;
}
